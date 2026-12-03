//! RustDesk 远控集成：使用安装包内置的 RustDesk 完成静默安装、服务器配置、
//! 永久密码设置，并把本机 ID / 密码 / 二维码信息提供给前端。
//!
//! 只走 P2P：hbbs 负责牵线，服务器不部署 hbbr，relay 留空。

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const SERVER_HOST: &str = "193.112.75.202";
const SERVER_KEY: &str = "daOnXI7RZbypIbx6vVY3V1Y1PruG+RyvQWO5aaiPdXI=";
const RUSTDESK_DIR: &str = "RustDesk";
const WAIT_TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteControlInfo {
    pub installed: bool,
    pub running: bool,
    pub id: Option<String>,
    pub password: Option<String>,
    pub server: String,
    pub key: String,
    pub qr_payload: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct StoredState {
    password: String,
}

fn data_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("FatFish")
}

fn state_file() -> PathBuf {
    data_dir().join("remote_control.json")
}

fn read_state() -> StoredState {
    std::fs::read_to_string(state_file())
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn write_state(state: &StoredState) -> Result<(), String> {
    std::fs::create_dir_all(data_dir()).map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    std::fs::write(state_file(), text).map_err(|e| e.to_string())
}

fn bundled_exe(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(dir) = app.path().resource_dir() {
        let path = dir.join("rustdesk").join("rustdesk.exe");
        if path.is_file() {
            return Some(path);
        }
    }
    // 开发环境兜底：仓库里的 vendor 目录
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("installer")
        .join("vendor")
        .join("rustdesk")
        .join("rustdesk.exe");
    dev.is_file().then_some(dev)
}

fn installed_exe() -> Option<PathBuf> {
    let program_files = std::env::var("ProgramFiles").unwrap_or_else(|_| "C:\\Program Files".into());
    let path = Path::new(&program_files)
        .join(RUSTDESK_DIR)
        .join("rustdesk.exe");
    path.is_file().then_some(path)
}

fn run(exe: &Path, args: &[&str]) -> Result<String, String> {
    let mut command = Command::new(exe);
    command
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("无法启动 RustDesk: {e}"))?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() > WAIT_TIMEOUT => {
                let _ = child.kill();
                return Err("RustDesk 命令超时".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(format!("等待 RustDesk 失败: {e}")),
        }
    }
    let output = child
        .wait_with_output()
        .map_err(|e| format!("读取 RustDesk 输出失败: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if output.status.success() {
        Ok(if stdout.is_empty() { stderr } else { stdout })
    } else {
        Err(if stderr.is_empty() { stdout } else { stderr })
    }
}

/// 写入服务器配置；保留用户其它 RustDesk 设置，只更新 options 里的三项。
fn write_server_config() -> Result<(), String> {
    let appdata = std::env::var("APPDATA").map_err(|_| "找不到 APPDATA".to_string())?;
    let dir = Path::new(&appdata)
        .join(RUSTDESK_DIR)
        .join("config");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join("RustDesk_local.toml");
    let mut text = std::fs::read_to_string(&file).unwrap_or_default();
    if text.trim().is_empty() {
        text = "remote_id = ''\nkb_layout_type = ''\nsize = [\n    0,\n    0,\n    0,\n    0,\n]\nfav = []\n\n[options]\n".into();
    }
    // 移除旧的 [options] 段，避免 TOML 重复键
    if let Some(index) = text.find("[options]") {
        text.truncate(index);
    }
    let base = text.trim_end();
    let next = format!(
        "{base}\n\n[options]\ncustom-rendezvous-server = '{SERVER_HOST}'\nrelay-server = ''\nkey = '{SERVER_KEY}'\n"
    );
    std::fs::write(&file, next).map_err(|e| e.to_string())
}

fn generate_password() -> String {
    let raw = uuid::Uuid::new_v4().simple().to_string();
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(12)
        .collect()
}

fn parse_id(output: &str) -> Option<String> {
    output
        .lines()
        .map(str::trim)
        .find(|line| {
            line.len() >= 6
                && line.len() <= 12
                && line.chars().all(|c| c.is_ascii_digit())
        })
        .map(str::to_string)
}

fn current_id(exe: &Path) -> Option<String> {
    run(exe, &["--get-id"]).ok().and_then(|out| parse_id(&out))
}

fn build_qr_payload(id: &str, password: Option<&str>) -> String {
    format!(
        "fatfish-remote://connect?id={id}&pwd={}&server={SERVER_HOST}&key={}",
        password.unwrap_or(""),
        urlencode(SERVER_KEY)
    )
}

/// 已安装但没有本地密码记录时（例如旧版本或手动安装过 RustDesk），补生成一个并写入 RustDesk。
fn ensure_password(exe: &Path) -> Option<String> {
    let mut state = read_state();
    if !state.password.is_empty() {
        return Some(state.password);
    }
    let password = generate_password();
    if run(exe, &["--password", &password]).is_err() {
        return None;
    }
    state.password = password.clone();
    write_state(&state).ok()?;
    Some(password)
}

fn build_info(installed: bool, error: Option<String>) -> RemoteControlInfo {
    let exe = installed_exe();
    let id = exe.as_deref().and_then(current_id);
    let state = read_state();
    let password = (!state.password.is_empty()).then_some(state.password);
    let qr = id
        .as_ref()
        .map(|id| build_qr_payload(id, password.as_deref()));
    RemoteControlInfo {
        installed,
        running: id.is_some(),
        id,
        password,
        server: SERVER_HOST.to_string(),
        key: SERVER_KEY.to_string(),
        qr_payload: qr,
        error,
    }
}

fn urlencode(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// 返回当前状态；已安装但没有密码记录时顺带补生成永久密码。
#[tauri::command]
pub async fn rustdesk_remote_info() -> RemoteControlInfo {
    let installed = installed_exe();
    let mut info = build_info(installed.is_some(), None);
    if info.installed && info.password.is_none() {
        if let Some(exe) = installed.as_deref() {
            if let Some(password) = ensure_password(exe) {
                info.password = Some(password);
                if let Some(id) = info.id.as_deref() {
                    info.qr_payload = Some(build_qr_payload(id, info.password.as_deref()));
                }
            }
        }
    }
    info
}

/// 首次启用：安装内置 RustDesk、写服务器配置、安装/刷新服务、设置永久密码。
#[tauri::command]
pub async fn rustdesk_remote_enable(app: AppHandle) -> Result<RemoteControlInfo, String> {
    let installed = installed_exe();
    let exe = match installed {
        Some(exe) => exe,
        None => {
            let bundled = bundled_exe(&app).ok_or("安装包内未找到 RustDesk")?;
            run(&bundled, &["--silent-install"])?;
            std::thread::sleep(Duration::from_secs(3));
            installed_exe().ok_or("RustDesk 安装失败：未找到安装目录")?
        }
    };

    write_server_config()?;
    // 重新安装服务会导入上面的服务器配置
    run(&exe, &["--install-service"])?;

    let mut state = read_state();
    if state.password.is_empty() {
        state.password = generate_password();
        write_state(&state)?;
    }
    run(&exe, &["--password", &state.password])?;

    // 服务刚启动时注册 ID 需要一点时间，轮询等待
    for _ in 0..10 {
        if current_id(&exe).is_some() {
            break;
        }
        std::thread::sleep(Duration::from_secs(1));
    }
    let info = build_info(true, None);
    if info.id.is_none() {
        return Err("RustDesk 已安装，但未获取到 ID；请确认服务器 21115/21116 已放行".into());
    }
    Ok(info)
}

/// 重新生成永久密码并写回 RustDesk。
#[tauri::command]
pub async fn rustdesk_remote_reset_password() -> Result<RemoteControlInfo, String> {
    let exe = installed_exe().ok_or("RustDesk 尚未安装")?;
    let mut state = read_state();
    state.password = generate_password();
    write_state(&state)?;
    run(&exe, &["--password", &state.password])?;
    Ok(build_info(true, None))
}
