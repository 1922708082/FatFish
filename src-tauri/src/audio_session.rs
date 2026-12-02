//! 音乐播放器系统音频会话注册。
//!
//! WebView2 的音频由 `msedgewebview2.exe` 子进程输出，Windows 音量合成器默认
//! 不会把它归到「小肥鱼」名下，导致无法单独调节本软件的音乐音量。
//! 这里在默认渲染设备上枚举音频会话，把 WebView2 的会话重命名为「小肥鱼」，
//! 使其在音量合成器中以独立条目出现，可单独调节。

use windows::core::{HSTRING, Interface};
use windows::Win32::Foundation::{CloseHandle, MAX_PATH};
use windows::Win32::Media::Audio::{
    eConsole, eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
    MMDeviceEnumerator,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
};
use windows::Win32::System::ProcessStatus::GetModuleBaseNameW;
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_VM_READ,
};

const TARGET_PROCESS: &str = "msedgewebview2.exe";
const DISPLAY_NAME: &str = "小肥鱼";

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
                if control2.SetDisplayName(&display, std::ptr::null()).is_ok() {
                    renamed += 1;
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
