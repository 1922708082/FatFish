//! 音乐播放器系统音频会话注册。
//!
//! WebView2 的音频由 `msedgewebview2.exe` 子进程输出，Windows 音量合成器默认
//! 不会把它归到「小肥鱼」名下，导致无法单独调节本软件的音乐音量。
//! 这里在默认渲染设备上枚举音频会话，把 WebView2 的会话重命名为「小肥鱼」，
//! 使其在音量合成器中以独立条目出现，可单独调节。

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use windows::core::{HSTRING, Interface};
use windows::Win32::Foundation::{CloseHandle, MAX_PATH};
use windows::Win32::Media::Audio::{
    eConsole, eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
    MMDeviceEnumerator,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::ProcessStatus::GetModuleBaseNameW;
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_VM_READ,
};

const TARGET_PROCESS: &str = "msedgewebview2.exe";
const DISPLAY_NAME: &str = "小肥鱼";
const ICON_FILE_NAME: &str = "app-icon.ico";
/// 音量合成器的会话图标：写入用户数据目录，供 IAudioSessionControl::SetIconPath 读取
const ICON_BYTES: &[u8] = include_bytes!("../icons/icon.ico");

/// 首次调用时把内嵌图标落到 %LOCALAPPDATA%\FatFish\app-icon.ico
fn session_icon_path() -> Option<&'static Path> {
    static PATH: OnceLock<Option<PathBuf>> = OnceLock::new();
    PATH.get_or_init(|| {
        let dir = dirs::data_local_dir()?.join("FatFish");
        std::fs::create_dir_all(&dir).ok()?;
        let path = dir.join(ICON_FILE_NAME);
        std::fs::write(&path, ICON_BYTES).ok()?;
        Some(path)
    })
    .as_deref()
}

/// 构建「进程 PID → 父进程 PID」映射，用于判断 WebView2 是否由本程序拉起，
/// 避免把其它应用（同样是 msedgewebview2.exe）的音频会话也改了名字和图标。
fn process_parents() -> HashMap<u32, u32> {
    let mut parents = HashMap::new();
    unsafe {
        if let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            if Process32FirstW(snapshot, &mut entry).is_ok() {
                loop {
                    parents.insert(entry.th32ProcessID, entry.th32ParentProcessID);
                    if Process32NextW(snapshot, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snapshot);
        }
    }
    parents
}

fn is_descendant(pid: u32, ancestor: u32, parents: &HashMap<u32, u32>) -> bool {
    let mut current = pid;
    for _ in 0..8 {
        let Some(parent) = parents.get(&current).copied() else {
            return false;
        };
        if parent == 0 || parent == current {
            return false;
        }
        if parent == ancestor {
            return true;
        }
        current = parent;
    }
    false
}

/// 读取指定进程的映像名（如 msedgewebview2.exe），失败返回 None。
fn process_name(pid: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, pid).ok()?;
        let mut buffer = [0u16; MAX_PATH as usize];
        let len = GetModuleBaseNameW(handle, None, &mut buffer);
        let _ = CloseHandle(handle);
        if len == 0 {
            return None;
        }
        Some(String::from_utf16_lossy(&buffer[..len as usize]))
    }
}

/// 枚举默认渲染设备上的音频会话，把 WebView2 会话重命名为「小肥鱼」。
/// 返回本次成功重命名的会话数量。
pub fn register_music_session() -> Result<u32, String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let result = (|| -> Result<u32, String> {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("创建音频设备枚举器失败: {e}"))?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .map_err(|e| format!("获取默认音频设备失败: {e}"))?;
            let manager: IAudioSessionManager2 = device
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| format!("获取音频会话管理器失败: {e}"))?;
            let sessions = manager
                .GetSessionEnumerator()
                .map_err(|e| format!("枚举音频会话失败: {e}"))?;
            let count = sessions
                .GetCount()
                .map_err(|e| format!("读取音频会话数量失败: {e}"))?;

            let display = HSTRING::from(DISPLAY_NAME);
            let icon = session_icon_path().map(|path| HSTRING::from(path.as_os_str()));
            let self_pid = std::process::id();
            let parents = process_parents();
            let mut renamed = 0u32;
            for index in 0..count {
                let control = match sessions.GetSession(index) {
                    Ok(control) => control,
                    Err(_) => continue,
                };
                let control2: IAudioSessionControl2 = match control.cast() {
                    Ok(control2) => control2,
                    Err(_) => continue,
                };
                let pid = match control2.GetProcessId() {
                    Ok(pid) => pid,
                    Err(_) => continue,
                };
                let name = match process_name(pid) {
                    Some(name) => name,
                    None => continue,
                };
                if !name.eq_ignore_ascii_case(TARGET_PROCESS) {
                    continue;
                }
                if !is_descendant(pid, self_pid, &parents) {
                    continue;
                }
                if control2.SetDisplayName(&display, std::ptr::null()).is_ok() {
                    renamed += 1;
                }
                if let Some(icon) = &icon {
                    let _ = control.SetIconPath(icon, std::ptr::null());
                }
            }
            Ok(renamed)
        })();
        CoUninitialize();
        result
    }
}

/// 后台守护线程：音频会话只在播放时创建，持续扫描并重命名。
pub fn start_session_watcher() {
    std::thread::spawn(|| loop {
        let _ = register_music_session();
        std::thread::sleep(std::time::Duration::from_secs(3));
    });
}
