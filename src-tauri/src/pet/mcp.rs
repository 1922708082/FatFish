//! 桌宠 MCP（Control 管道）客户端。
//!
//! Control 管道由运行时在启用 Agent 后创建，名称带随机后缀，因此需要枚举
//! `\\.\pipe\BigBlueFish.Control.*`。该管道使用 `CurrentUserOnly`，FatFish
//! 与运行时同为当前用户，可直接连接。
//!
//! 这里只暴露设置读取/写入和“让本地模型说一句”，用于设置页的状态展示与测试。

use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, BufWriter};
use tokio::net::windows::named_pipe::{ClientOptions, NamedPipeClient};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const CALL_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_LINE_BYTES: usize = 1024 * 1024;

struct McpConnection {
    reader: BufReader<tokio::io::ReadHalf<NamedPipeClient>>,
    writer: BufWriter<tokio::io::WriteHalf<NamedPipeClient>>,
    next_id: u64,
}

#[cfg(windows)]
fn control_pipe() -> Result<String, String> {
    use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
    use windows_sys::Win32::Storage::FileSystem::{
        FindClose, FindFirstFileW, FindNextFileW, WIN32_FIND_DATAW,
    };

    let pattern: Vec<u16> = "\\\\.\\pipe\\BigBlueFish.Control.*"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let mut data: WIN32_FIND_DATAW = unsafe { std::mem::zeroed() };
    let handle = unsafe { FindFirstFileW(pattern.as_ptr(), &mut data) };
    if handle == INVALID_HANDLE_VALUE {
        return Err("MCP 服务未运行：请先在 Agent 页启用 Agent".to_string());
    }

    let mut found = None;
    loop {
        let end = data
            .cFileName
            .iter()
            .position(|value| *value == 0)
            .unwrap_or(data.cFileName.len());
        let name = String::from_utf16_lossy(&data.cFileName[..end]);
        if name.starts_with("BigBlueFish.Control.") {
            found = Some(name);
            break;
        }
        if unsafe { FindNextFileW(handle, &mut data) } == 0 {
            break;
        }
    }
    unsafe {
        FindClose(handle);
    }

    found.ok_or_else(|| "MCP 服务未运行：请先在 Agent 页启用 Agent".to_string())
}

#[cfg(not(windows))]
fn control_pipe() -> Result<String, String> {
    Err("MCP 仅支持 Windows".to_string())
}

async fn open() -> Result<McpConnection, String> {
    let name = control_pipe()?;
    let path = format!(r"\\.\pipe\{name}");
    let deadline = Instant::now() + CONNECT_TIMEOUT;
    let client = loop {
        match ClientOptions::new().open(&path) {
            Ok(client) => break client,
            Err(error) => {
                if Instant::now() >= deadline {
                    return Err(format!("连接桌宠 MCP 失败：{error}"));
                }
                tokio::time::sleep(Duration::from_millis(80)).await;
            }
        }
    };

    let (read_half, write_half) = tokio::io::split(client);
    let mut connection = McpConnection {
        reader: BufReader::new(read_half),
        writer: BufWriter::new(write_half),
        next_id: 1,
    };

    connection
        .request(
            "initialize",
            json!({
                "protocolVersion": "2025-03-26",
                "capabilities": {},
                "clientInfo": { "name": "FatFish", "version": env!("CARGO_PKG_VERSION") }
            }),
        )
        .await?;
    connection.notify("notifications/initialized").await?;
    Ok(connection)
}

impl McpConnection {
    async fn notify(&mut self, method: &str) -> Result<(), String> {
        let line = json!({ "jsonrpc": "2.0", "method": method }).to_string();
        self.writer
            .write_all(line.as_bytes())
            .await
            .map_err(|error| format!("写入桌宠 MCP 失败：{error}"))?;
        self.writer
            .write_all(b"\n")
            .await
            .map_err(|error| format!("写入桌宠 MCP 失败：{error}"))?;
        self.writer
            .flush()
            .await
            .map_err(|error| format!("刷新桌宠 MCP 失败：{error}"))
    }

    async fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        let line = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })
            .to_string();
        self.writer
            .write_all(line.as_bytes())
            .await
            .map_err(|error| format!("写入桌宠 MCP 失败：{error}"))?;
        self.writer
            .write_all(b"\n")
            .await
            .map_err(|error| format!("写入桌宠 MCP 失败：{error}"))?;
        self.writer
            .flush()
            .await
            .map_err(|error| format!("刷新桌宠 MCP 失败：{error}"))?;

        let deadline = Instant::now() + CALL_TIMEOUT;
        loop {
            let mut response = String::new();
            let remaining = deadline.saturating_duration_since(Instant::now());
            let read = tokio::time::timeout(remaining, self.reader.read_line(&mut response))
                .await
                .map_err(|_| format!("等待桌宠 MCP 响应超时（{method}）"))?
                .map_err(|error| format!("读取桌宠 MCP 失败：{error}"))?;
            if read == 0 {
                return Err("桌宠 MCP 管道已关闭".to_string());
            }
            if response.len() > MAX_LINE_BYTES {
                continue;
            }
            let value: Value = match serde_json::from_str(&response) {
                Ok(value) => value,
                Err(_) => continue,
            };
            if value.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            if let Some(error) = value.get("error") {
                let message = error
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("桌宠 MCP 调用失败");
                return Err(message.to_string());
            }
            return Ok(value.get("result").cloned().unwrap_or(Value::Null));
        }
    }

    async fn call_tool(&mut self, name: &str, arguments: Value) -> Result<Value, String> {
        let result = self
            .request("tools/call", json!({ "name": name, "arguments": arguments }))
            .await?;
        if result.get("isError").and_then(Value::as_bool) == Some(true) {
            let message = result["content"][0]["text"]
                .as_str()
                .unwrap_or("桌宠 MCP 工具执行失败");
            return Err(message.to_string());
        }
        if let Some(text) = result["content"][0]["text"].as_str() {
            return Ok(serde_json::from_str(text)
                .unwrap_or_else(|_| Value::String(text.to_string())));
        }
        Ok(result)
    }
}

#[tauri::command]
pub async fn pet_mcp_probe() -> Result<Value, String> {
    let mut connection = open().await?;
    let tools = connection.request("tools/list", json!({})).await?;
    Ok(json!({
        "connected": true,
        "tools": tools.get("tools").cloned().unwrap_or_else(|| json!([])),
    }))
}

#[tauri::command]
pub async fn pet_mcp_get_settings() -> Result<Value, String> {
    let mut connection = open().await?;
    connection.call_tool("get_settings", json!({})).await
}

#[tauri::command]
pub async fn pet_mcp_update_settings(settings: Value) -> Result<Value, String> {
    let mut connection = open().await?;
    connection
        .call_tool("update_settings", json!({ "settings": settings }))
        .await
}

#[tauri::command]
pub async fn pet_mcp_request_speech() -> Result<Value, String> {
    let mut connection = open().await?;
    connection.call_tool("request_local_speech", json!({})).await
}

/// 天气播报：读取运行时天气缓存，整理成短句后通过 `say` 显示。
#[tauri::command]
pub async fn pet_speak_weather(
    app: tauri::AppHandle,
    runtime_path: Option<String>,
) -> Result<Value, String> {
    let text = crate::pet::weather::brief(runtime_path.as_deref(), &app)?;
    let mut connection = open().await?;
    let result = connection.call_tool("say", json!({ "text": text })).await?;
    Ok(json!({ "text": text, "result": result }))
}
