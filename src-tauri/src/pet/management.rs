//! 桌宠管理管道客户端。
//!
//! 协议：Windows 命名管道 + 逐行 JSON-RPC 2.0。
//! Phase 1 只实现握手与 `app.status`，后续阶段在同一连接层上扩展模型、Agent 等方法。

use serde::Serialize;
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, BufWriter};
use tokio::net::windows::named_pipe::{ClientOptions, NamedPipeClient};

const PROTOCOL_VERSION: u64 = 1;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const CALL_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_LINE_BYTES: usize = 1024 * 1024;

/// 桌宠运行时握手与状态。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagementStatus {
    pub protocol_version: u64,
    pub app_version: String,
    pub edition: String,
    pub capabilities: Vec<String>,
    pub status: Value,
}

struct Connection {
    reader: BufReader<tokio::io::ReadHalf<NamedPipeClient>>,
    writer: BufWriter<tokio::io::WriteHalf<NamedPipeClient>>,
    next_id: u64,
    hello: Value,
}

fn pipe_path(name: &str) -> String {
    if name.starts_with(r"\\.\pipe\") {
        name.to_string()
    } else {
        format!(r"\\.\pipe\{}", name.trim_start_matches('\\'))
    }
}

async fn open(pipe_name: &str, token: &str) -> Result<Connection, String> {
    let path = pipe_path(pipe_name);
    let deadline = Instant::now() + CONNECT_TIMEOUT;

    let client = loop {
        match ClientOptions::new().open(&path) {
            Ok(client) => break client,
            Err(error) => {
                if Instant::now() >= deadline {
                    return Err(format!("无法连接桌宠管理管道 {path}: {error}"));
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        }
    };

    let (read_half, write_half) = tokio::io::split(client);
    let mut connection = Connection {
        reader: BufReader::new(read_half),
        writer: BufWriter::new(write_half),
        next_id: 1,
        hello: Value::Null,
    };

    let hello = connection
        .request(
            "management.hello",
            json!({
                "token": token,
                "client": "FatFish",
                "protocol": PROTOCOL_VERSION,
            }),
        )
        .await?;

    if hello.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err("桌宠管理管道握手被拒绝".to_string());
    }

    let protocol = hello
        .get("protocolVersion")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    if protocol != PROTOCOL_VERSION {
        return Err(format!(
            "桌宠管理协议版本不匹配：FatFish 期望 {PROTOCOL_VERSION}，运行时返回 {protocol}"
        ));
    }

    connection.hello = hello;
    Ok(connection)
}

impl Connection {
    async fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;

        let payload = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        });
        let mut line = serde_json::to_string(&payload)
            .map_err(|error| format!("序列化管理请求失败: {error}"))?;
        line.push('\n');

        self.writer
            .write_all(line.as_bytes())
            .await
            .map_err(|error| format!("写入桌宠管理管道失败: {error}"))?;
        self.writer
            .flush()
            .await
            .map_err(|error| format!("刷新桌宠管理管道失败: {error}"))?;

        loop {
            let mut response_line = String::new();
            let read = tokio::time::timeout(
                CALL_TIMEOUT,
                self.reader.read_line(&mut response_line),
            )
            .await
            .map_err(|_| format!("等待桌宠响应超时（{method}）"))?
            .map_err(|error| format!("读取桌宠管理管道失败: {error}"))?;

            if read == 0 {
                return Err("桌宠管理管道已关闭".to_string());
            }
            if response_line.len() > MAX_LINE_BYTES {
                return Err("桌宠管理响应过大".to_string());
            }

            let response: Value = serde_json::from_str(response_line.trim())
                .map_err(|error| format!("解析桌宠响应失败: {error}"))?;

            // 事件通知没有 id，Phase 1 直接跳过。
            let response_id = response.get("id").and_then(Value::as_u64);
            if response_id != Some(id) {
                continue;
            }

            if let Some(error) = response.get("error") {
                let code = error.get("code").and_then(Value::as_i64).unwrap_or(0);
                let message = error
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("未知错误");
                return Err(format!("桌宠返回错误 {code}: {message}"));
            }

            return Ok(response.get("result").cloned().unwrap_or(Value::Null));
        }
    }
}

/// 连接桌宠管理管道并读取 `app.status`。
pub async fn probe(pipe_name: &str, token: &str) -> Result<ManagementStatus, String> {
    let mut connection = open(pipe_name, token).await?;
    let status = connection.request("app.status", json!({})).await?;
    let hello = connection.hello;

    Ok(ManagementStatus {
        protocol_version: hello
            .get("protocolVersion")
            .and_then(Value::as_u64)
            .unwrap_or(0),
        app_version: hello
            .get("appVersion")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        edition: hello
            .get("edition")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        capabilities: hello
            .get("capabilities")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default(),
        status,
    })
}

/// 执行一次管理方法调用（每次新建连接，Phase 1 够用）。
pub async fn call_once(
    pipe_name: &str,
    token: &str,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    let mut connection = open(pipe_name, token).await?;
    connection.request(method, params).await
}

/// 常驻监听管理管道上的事件通知（无 `id` 的 JSON-RPC 消息）。
///
/// `is_current` 返回 false 时立即退出，用于运行时重启/停止时取消旧监听。
pub async fn run_event_loop<F>(
    app: AppHandle,
    pipe_name: String,
    token: String,
    is_current: F,
) -> Result<(), String>
where
    F: Fn() -> bool,
{
    let mut connection = open(&pipe_name, &token).await?;
    log::info!("[Pet] 事件通道已连接");

    loop {
        if !is_current() {
            return Ok(());
        }

        let mut line = String::new();
        let read = tokio::select! {
            result = connection.reader.read_line(&mut line) => result,
            _ = tokio::time::sleep(Duration::from_millis(400)) => continue,
        }
        .map_err(|error| format!("读取桌宠事件失败: {error}"))?;

        if read == 0 {
            return Ok(());
        }
        if line.len() > MAX_LINE_BYTES || line.trim().is_empty() {
            continue;
        }

        let Ok(value) = serde_json::from_str::<Value>(line.trim()) else {
            continue;
        };

        // 带 id 的是某个请求的响应；事件连接不发起请求，直接忽略。
        if value.get("id").is_some() {
            continue;
        }

        let Some(method) = value.get("method").and_then(Value::as_str) else {
            continue;
        };
        let params = value.get("params").cloned().unwrap_or(Value::Null);

        if method == "app.contextMenuRequested" {
            let x = params.get("screenX").and_then(Value::as_i64).unwrap_or(0) as i32;
            let y = params.get("screenY").and_then(Value::as_i64).unwrap_or(0) as i32;
            log::info!("[Pet] 收到右键菜单请求 x={x} y={y}");
            if let Err(error) = crate::pet::menu::show(&app, x, y) {
                log::warn!("[Pet] 创建菜单窗口失败: {error}");
            }
        }

        let _ = app.emit("pet-event", json!({ "method": method, "params": params }));
    }
}

#[tauri::command]
pub async fn pet_management_probe(    pipe_name: String,
    token: String,
) -> Result<ManagementStatus, String> {
    probe(&pipe_name, &token).await
}

#[tauri::command]
pub async fn pet_management_call(
    pipe_name: String,
    token: String,
    method: String,
    params: Option<Value>,
) -> Result<Value, String> {
    call_once(&pipe_name, &token, &method, params.unwrap_or_else(|| json!({}))).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::windows::named_pipe::ServerOptions;

    async fn read_json(
        reader: &mut BufReader<tokio::io::ReadHalf<tokio::net::windows::named_pipe::NamedPipeServer>>,
    ) -> Value {
        let mut line = String::new();
        reader.read_line(&mut line).await.expect("read request");
        serde_json::from_str(line.trim()).expect("parse request")
    }

    async fn write_json(
        writer: &mut BufWriter<tokio::io::WriteHalf<tokio::net::windows::named_pipe::NamedPipeServer>>,
        value: Value,
    ) {
        let mut line = serde_json::to_string(&value).expect("serialize response");
        line.push('\n');
        writer
            .write_all(line.as_bytes())
            .await
            .expect("write response");
        writer.flush().await.expect("flush response");
    }

    #[tokio::test]
    async fn handshake_and_app_status() {
        let pipe_name = format!("FatFish.Test.{}", uuid::Uuid::new_v4().simple());
        let full_path = pipe_path(&pipe_name);

        let server = ServerOptions::new()
            .first_pipe_instance(true)
            .create(&full_path)
            .expect("create test pipe");

        let server_task = tokio::spawn(async move {
            server.connect().await.expect("client connect");
            let (read_half, write_half) = tokio::io::split(server);
            let mut reader = BufReader::new(read_half);
            let mut writer = BufWriter::new(write_half);

            let hello = read_json(&mut reader).await;
            assert_eq!(hello["method"], "management.hello");
            assert_eq!(hello["params"]["token"], "test-token");
            write_json(
                &mut writer,
                json!({
                    "jsonrpc": "2.0",
                    "id": hello["id"],
                    "result": {
                        "ok": true,
                        "protocolVersion": 1,
                        "appVersion": "1.1.5",
                        "edition": "standard",
                        "capabilities": ["app"]
                    }
                }),
            )
            .await;

            let status = read_json(&mut reader).await;
            assert_eq!(status["method"], "app.status");
            write_json(
                &mut writer,
                json!({
                    "jsonrpc": "2.0",
                    "id": status["id"],
                    "result": {
                        "version": "1.1.5",
                        "model": { "enabled": true, "available": false },
                        "agent": { "enabled": false, "connected": false },
                        "batteryPaused": false,
                        "hidden": false,
                        "puppetMode": false
                    }
                }),
            )
            .await;
        });

        let status = probe(&pipe_name, "test-token").await.expect("probe");
        assert_eq!(status.protocol_version, 1);
        assert_eq!(status.app_version, "1.1.5");
        assert_eq!(status.edition, "standard");
        assert!(status.capabilities.contains(&"app".to_string()));
        assert_eq!(status.status["version"], "1.1.5");
        assert_eq!(status.status["agent"]["connected"], false);

        server_task.await.expect("server task");
    }

    /// 跨语言冒烟测试：设置 FATFISH_PET_TEST_PIPE / FATFISH_PET_TEST_TOKEN 后，
    /// 连接外部（C#）管理服务端并读取 app.status。
    #[tokio::test]
    async fn external_management_server_smoke() {
        let Ok(pipe_name) = std::env::var("FATFISH_PET_TEST_PIPE") else {
            return;
        };
        let Ok(token) = std::env::var("FATFISH_PET_TEST_TOKEN") else {
            return;
        };

        let status = probe(&pipe_name, &token)
            .await
            .expect("external management server probe");
        assert_eq!(status.protocol_version, 1);
        assert_eq!(status.app_version, "1.1.5");
        assert!(status.status.get("version").is_some());
    }
}
