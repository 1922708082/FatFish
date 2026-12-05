//! 桌宠运行时进程管理：启动/停止 `FatFishPet.exe`、退出清理。
//!
//! 新版桌宠是小肥鱼自己的 Electron 应用（FatFishPet），自带托盘、设置面板与模型配置，
//! 不再走旧版 BigBlueFish 的管理管道协议；这里只负责拉起与收尾。

use serde::Serialize;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::Manager;
use tokio::time::sleep;

/// 启动后观察窗口：进程在这段时间内退出视为启动失败。
const START_GRACE: Duration = Duration::from_millis(1500);

static RUNTIME: OnceLock<Mutex<Option<ManagedRuntime>>> = OnceLock::new();
static START_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

struct ManagedRuntime {
    child: Child,
    runtime_path: PathBuf,
    /// Windows Job Object 句柄。FatFish 崩溃/退出时句柄关闭，系统会连带结束桌宠进程。
    job: Option<isize>,
}

impl Drop for ManagedRuntime {
    fn drop(&mut self) {
        if let Some(job) = self.job.take() {
            close_job(job);
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetRuntimeStatus {
    pub running: bool,
    pub pipe_name: String,
    pub token: String,
    pub runtime_path: String,
    pub pid: Option<u32>,
}

fn runtime_slot() -> &'static Mutex<Option<ManagedRuntime>> {
    RUNTIME.get_or_init(|| Mutex::new(None))
}

fn start_lock() -> &'static tokio::sync::Mutex<()> {
    START_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

/// 默认运行时位置：%LOCALAPPDATA%/FatFish/pet-runtime/FatFishPet.exe
pub fn default_runtime_path() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("FatFish")
        .join("pet-runtime")
        .join("FatFishPet.exe")
}

/// 优先本地运行时目录，其次安装包资源目录。
pub fn resolve_runtime_path(app: Option<&tauri::AppHandle>) -> PathBuf {
    let local = default_runtime_path();
    if local.is_file() {
        return local;
    }

    if let Some(app) = app {
        if let Ok(resource) = app.path().resource_dir() {
            let bundled = resource.join("pet-runtime").join("FatFishPet.exe");
            if bundled.is_file() {
                return bundled;
            }
        }
    }

    local
}

fn status_from(runtime: &ManagedRuntime) -> PetRuntimeStatus {
    PetRuntimeStatus {
        running: true,
        pipe_name: String::new(),
        token: String::new(),
        runtime_path: runtime.runtime_path.to_string_lossy().into_owned(),
        pid: Some(runtime.child.id()),
    }
}

fn empty_status() -> PetRuntimeStatus {
    PetRuntimeStatus {
        running: false,
        pipe_name: String::new(),
        token: String::new(),
        runtime_path: default_runtime_path().to_string_lossy().into_owned(),
        pid: None,
    }
}

/// 启动指定运行时；进程在观察窗口内退出视为失败。
pub async fn start_path(path: PathBuf) -> Result<PetRuntimeStatus, String> {
    if !path.is_file() {
        return Err(format!("未找到桌宠运行时：{}", path.display()));
    }

    let _start_guard = start_lock().lock().await;

    {
        let mut slot = runtime_slot().lock().map_err(|_| "运行时状态锁失败")?;
        if let Some(runtime) = slot.as_mut() {
            match runtime.child.try_wait() {
                Ok(None) => return Ok(status_from(runtime)),
                _ => *slot = None,
            }
        }
    }

    let mut command = Command::new(&path);
    // 后台启动：只出桌宠和托盘，不主动弹设置窗口（面板由 FatFish 内嵌）
    command.arg("--background");
    // 桌宠需要知道主程序在哪：右键「设置」时用它把 FatFish 拉起来
    if let Ok(exe) = std::env::current_exe() {
        command.env("FATFISH_APP_EXE", exe);
    }
    if let Some(parent) = path.parent() {
        command.current_dir(parent);
    }
    command.stdout(Stdio::null()).stderr(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command
        .spawn()
        .map_err(|error| format!("启动桌宠运行时失败：{error}"))?;

    #[cfg(windows)]
    let job = assign_to_job(&child);
    #[cfg(not(windows))]
    let job: Option<isize> = None;

    sleep(START_GRACE).await;
    if let Ok(Some(exit)) = child.try_wait() {
        if let Some(job) = job {
            close_job(job);
        }
        return Err(format!(
            "桌宠启动后立即退出（退出码 {}），请查看桌宠日志",
            exit.code().unwrap_or(-1)
        ));
    }

    let mut slot = runtime_slot().lock().map_err(|_| "运行时状态锁失败")?;
    *slot = Some(ManagedRuntime {
        child,
        runtime_path: path,
        job,
    });

    let runtime = slot.as_ref().ok_or("运行时状态写入失败")?;
    Ok(status_from(runtime))
}

/// 读取当前运行时状态，自动清理已退出的进程。
pub fn status() -> PetRuntimeStatus {
    let mut slot = match runtime_slot().lock() {
        Ok(slot) => slot,
        Err(_) => return empty_status(),
    };

    if let Some(runtime) = slot.as_mut() {
        match runtime.child.try_wait() {
            Ok(None) => return status_from(runtime),
            _ => *slot = None,
        }
    }

    empty_status()
}

/// 停止运行时；Windows 上同时结束子进程树。
pub fn stop() -> Result<(), String> {
    let runtime = runtime_slot()
        .lock()
        .map_err(|_| "运行时状态锁失败")?
        .take();

    if let Some(mut runtime) = runtime {
        kill_process_tree(runtime.child.id());
        let _ = runtime.child.wait();
    }

    Ok(())
}

pub fn shutdown() {
    let _ = stop();
}

/// 把桌宠进程加入带 KILL_ON_JOB_CLOSE 的 Job Object。
/// FatFish 正常退出或崩溃时句柄关闭，系统会连带结束桌宠，避免残留进程。
#[cfg(windows)]
fn assign_to_job(child: &Child) -> Option<isize> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            log::warn!("[Pet] 创建 Job Object 失败，崩溃兜底不可用");
            return None;
        }

        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let configured = SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const core::ffi::c_void,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        );
        if configured == 0 {
            log::warn!("[Pet] 配置 Job Object 失败，跳过崩溃兜底");
            CloseHandle(job);
            return None;
        }

        let process = child.as_raw_handle() as windows_sys::Win32::Foundation::HANDLE;
        if AssignProcessToJobObject(job, process) == 0 {
            log::warn!("[Pet] 将桌宠加入 Job Object 失败，跳过崩溃兜底");
            CloseHandle(job);
            return None;
        }

        log::info!("[Pet] 已将桌宠运行时加入 Job Object");
        Some(job as isize)
    }
}

#[cfg(not(windows))]
fn assign_to_job(_child: &Child) -> Option<isize> {
    None
}

fn close_job(handle: isize) {
    #[cfg(windows)]
    unsafe {
        windows_sys::Win32::Foundation::CloseHandle(
            handle as windows_sys::Win32::Foundation::HANDLE,
        );
    }
    #[cfg(not(windows))]
    let _ = handle;
}

fn kill_process_tree(pid: u32) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let mut command = Command::new("taskkill");
        command
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW);
        let _ = command.status();
    }

    #[cfg(not(windows))]
    {
        let _ = pid;
    }
}

#[tauri::command]
pub async fn pet_runtime_status() -> PetRuntimeStatus {
    status()
}

#[tauri::command]
pub async fn pet_runtime_default_path(app: tauri::AppHandle) -> String {
    resolve_runtime_path(Some(&app))
        .to_string_lossy()
        .into_owned()
}

#[tauri::command]
pub async fn pet_runtime_start(
    app: tauri::AppHandle,
    runtime_path: Option<String>,
) -> Result<PetRuntimeStatus, String> {
    let path = runtime_path
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| resolve_runtime_path(Some(&app)));

    let status = start_path(path).await?;
    Ok(status)
}

#[tauri::command]
pub async fn pet_runtime_stop() -> Result<(), String> {
    crate::pet::events::stop();
    stop()
}

/// 桌宠数据目录：先读安装记录，再退回运行时目录旁的 data。
fn pet_data_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    let record = base
        .join("FatFish")
        .join("pet")
        .join("data-location.json");
    if let Ok(text) = std::fs::read_to_string(&record) {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
            if let Some(data) = value.get("data").and_then(|item| item.as_str()) {
                return PathBuf::from(data);
            }
        }
    }
    default_runtime_path()
        .parent()
        .map(|dir| dir.join("data"))
        .unwrap_or_else(|| base.join("FatFish").join("pet"))
}

/// 桌宠控制台桥端口：桌宠把设置面板和 Core API 转发到一个独立 loopback 端口，并写入 console-bridge.json。
fn bridge_port() -> Option<u16> {
    let file = pet_data_dir().join("console-bridge.json");
    let text = std::fs::read_to_string(file).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    value
        .get("port")
        .and_then(|port| port.as_u64())
        .and_then(|port| u16::try_from(port).ok())
}

/// 原生设置面板调用桌宠 WebUI 的通用代理：WebView 直接请求会跨域，统一走 Rust。
/// 桌宠控制台桥端口，供前端直连 WebSocket（桥会改写 Origin）。
#[tauri::command]
pub async fn pet_bridge_port() -> Option<u16> {
    bridge_port()
}

#[tauri::command]
pub async fn pet_webui_request(
    method: String,
    path: String,
    body: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let port = bridge_port().ok_or("桌宠控制台还没就绪")?;
    let url = format!("http://127.0.0.1:{port}{path}");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| format!("创建请求失败：{error}"))?;
    let verb = method.to_uppercase();
    let mut request = match verb.as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        "PATCH" => client.patch(&url),
        "PUT" => client.put(&url),
        "DELETE" => client.delete(&url),
        _ => return Err(format!("不支持的方法：{method}")),
    };
    if let Some(value) = body {
        request = request.json(&value);
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("请求桌宠失败：{error}"))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| format!("读取桌宠响应失败：{error}"))?;
    if !status.is_success() {
        return Err(format!("桌宠返回 {status}：{text}"));
    }
    Ok(serde_json::from_str(&text).unwrap_or(serde_json::Value::String(text)))
}

/// 探测桌宠控制台地址；桌宠没起来或桥还没就绪时返回 null。
#[tauri::command]
pub async fn pet_console_url() -> Option<String> {
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_millis(800))
        .build()
    else {
        return None;
    };
    let candidates: Vec<u16> = bridge_port().into_iter().chain(17790..17800).collect();
    for port in candidates {
        let url = format!("http://127.0.0.1:{port}/coopanion/");
        if let Ok(response) = client.get(&url).send().await {
            if response.status().is_success() {
                return Some(url);
            }
        }
    }
    None
}

/// 原生面板调用桌宠世界服务（装扮页等）的代理；只允许本机回环地址。
#[tauri::command]
pub async fn pet_world_request(
    origin: String,
    method: String,
    path: String,
    body: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let allowed = origin.starts_with("http://127.0.0.1:")
        || origin.starts_with("http://localhost:")
        || origin.starts_with("http://[::1]:");
    if !allowed {
        return Err("只允许访问本机桌宠服务".to_string());
    }
    let url = format!("{origin}{path}");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| format!("创建请求失败：{error}"))?;
    let verb = method.to_uppercase();
    let mut request = match verb.as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        "PUT" => client.put(&url),
        "DELETE" => client.delete(&url),
        _ => return Err(format!("不支持的方法：{method}")),
    };
    if let Some(value) = body {
        request = request.json(&value);
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("请求桌宠服务失败：{error}"))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| format!("读取桌宠响应失败：{error}"))?;
    if !status.is_success() {
        return Err(format!("桌宠返回 {status}：{text}"));
    }
    Ok(serde_json::from_str(&text).unwrap_or(serde_json::Value::String(text)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn starts_external_runtime() {
        let Ok(path) = std::env::var("FATFISH_PET_MOCK_RUNTIME") else {
            return;
        };

        let status = start_path(PathBuf::from(path)).await.expect("start runtime");
        assert!(status.running);

        stop().expect("stop runtime");
    }
}
