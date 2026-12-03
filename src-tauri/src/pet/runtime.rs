//! 桌宠运行时进程管理：生成管理管道、启动/停止 `BigBlueFish.exe`、退出清理。

use serde::Serialize;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::Manager;
use tokio::time::sleep;

const PIPE_PREFIX: &str = "BigBlueFish.Management.";
const START_TIMEOUT: Duration = Duration::from_secs(20);

static RUNTIME: OnceLock<Mutex<Option<ManagedRuntime>>> = OnceLock::new();
static START_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

struct ManagedRuntime {
    child: Child,
    pipe_name: String,
    token: String,
    runtime_path: PathBuf,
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

/// 默认运行时位置：%LOCALAPPDATA%/FatFish/pet-runtime/BigBlueFish.exe
pub fn default_runtime_path() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("FatFish")
        .join("pet-runtime")
        .join("BigBlueFish.exe")
}

/// 优先本地运行时目录，其次安装包资源目录。
pub fn resolve_runtime_path(app: Option<&tauri::AppHandle>) -> PathBuf {
    let local = default_runtime_path();
    if local.is_file() {
        return local;
    }

    if let Some(app) = app {
        if let Ok(resource) = app.path().resource_dir() {
            let bundled = resource.join("pet-runtime").join("BigBlueFish.exe");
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
        pipe_name: runtime.pipe_name.clone(),
        token: runtime.token.clone(),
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

/// 启动指定运行时并等待管理管道握手。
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

    let pipe_name = format!("{PIPE_PREFIX}{}", uuid::Uuid::new_v4().simple());
    let token = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );

    let mut command = Command::new(&path);
    command.args([
        "--management-mode",
        "--management-pipe",
        &pipe_name,
        "--management-token",
        &token,
    ]);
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

    let child = command
        .spawn()
        .map_err(|error| format!("启动桌宠运行时失败：{error}"))?;

    let started = Instant::now();

    loop {
        match crate::pet::management::probe(&pipe_name, &token).await {
            Ok(_) => break,
            Err(error) => {
                if started.elapsed() >= START_TIMEOUT {
                    kill_process_tree(child.id());
                    return Err(format!("桌宠运行时未响应管理管道：{error}"));
                }
                sleep(Duration::from_millis(250)).await;
            }
        }
    }

    let mut slot = runtime_slot().lock().map_err(|_| "运行时状态锁失败")?;
    *slot = Some(ManagedRuntime {
        child,
        pipe_name,
        token,
        runtime_path: path,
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
    crate::pet::events::restart(app, status.pipe_name.clone(), status.token.clone());
    Ok(status)
}

#[tauri::command]
pub async fn pet_runtime_stop() -> Result<(), String> {
    crate::pet::events::stop();
    stop()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn starts_external_mock_runtime() {
        let Ok(path) = std::env::var("FATFISH_PET_MOCK_RUNTIME") else {
            return;
        };

        let status = start_path(PathBuf::from(path)).await.expect("start runtime");
        assert!(status.running);
        assert!(!status.pipe_name.is_empty());

        let hello = crate::pet::management::probe(&status.pipe_name, &status.token)
            .await
            .expect("probe runtime");
        assert_eq!(hello.app_version, "1.1.5");

        stop().expect("stop runtime");
    }
}
