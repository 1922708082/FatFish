//! 桌宠右键菜单：一个透明小窗口，在鼠标位置弹出，失焦即销毁。
//!
//! 菜单内容由前端页面 `/pet-menu` 渲染；本模块只负责建窗、定位与执行菜单动作。
//! 每次右键都重建窗口，保证菜单能读到最新的主题与主题色。

use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::window::Color;
use tauri::{Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

/// 窗口标签，同时也是前端路由 `/pet-menu`
pub const MENU_LABEL: &str = "pet-menu";
const MENU_TITLE: &str = "FatFish Pet Menu";

/// 菜单窗口的逻辑尺寸（8 个菜单项 + 内边距）
const MENU_WIDTH: f64 = 212.0;
const MENU_HEIGHT: f64 = 336.0;

/// 前端是否已完成首帧透明背景铺设。首次右键需要等它就绪再显示，
/// 之后复用同一个窗口时直接显示，不再重建 WebView。
static MENU_READY: AtomicBool = AtomicBool::new(false);

/// 在页面脚本执行前把根节点背景锁成透明，避免 WebView2 首帧画黑。
const MENU_TRANSPARENT_SCRIPT: &str = r#"
(() => {
  const css = "html,body,#root{background:transparent!important;margin:0!important;padding:0!important;overflow:hidden!important;}";
  const apply = () => {
    if (!document.getElementById("pet-menu-transparent-style")) {
      const style = document.createElement("style");
      style.id = "pet-menu-transparent-style";
      style.textContent = css;
      (document.head || document.documentElement).appendChild(style);
    }
    document.documentElement.style.background = "transparent";
    if (document.body) document.body.style.background = "transparent";
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", apply, { once: true });
  } else {
    apply();
  }
})();
"#;

/// 在指定屏幕坐标（物理像素）弹出菜单。
///
/// 使用固定大小的小窗口并复用：重复右键只移动/显示，不重建 WebView；
/// 窗口本身透明，不会像全屏遮罩那样把桌宠盖住。
pub fn show(app: &tauri::AppHandle, x: i32, y: i32) -> Result<(), String> {
    let monitor = app
        .monitor_from_point(x as f64, y as f64)
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten())
        .ok_or_else(|| "无法获取显示器信息".to_string())?;

    let scale = monitor.scale_factor().max(0.5);
    let origin = monitor.position();
    let size = monitor.size();

    let width = (MENU_WIDTH * scale).round() as i32;
    let height = (MENU_HEIGHT * scale).round() as i32;
    let min_x = origin.x;
    let min_y = origin.y;
    let max_x = origin.x + size.width as i32;
    let max_y = origin.y + size.height as i32;

    // 右下角放不下时向左/上翻转，并保证不越出当前显示器
    let left = x.clamp(min_x, (max_x - width).max(min_x));
    let top = y.clamp(min_y, (max_y - height).max(min_y));

    if let Some(window) = app.get_webview_window(MENU_LABEL) {
        window
            .set_position(PhysicalPosition::new(left, top))
            .map_err(|error| format!("移动桌宠菜单失败：{error}"))?;
        if MENU_READY.load(Ordering::SeqCst) {
            window
                .show()
                .map_err(|error| format!("显示桌宠菜单失败：{error}"))?;
            let _ = window.set_focus();
            // 首次/刚显示时前台焦点可能被系统拒绝，稍后再抢一次，
            // 否则点击菜单外不会触发失焦隐藏。
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(80)).await;
                if let Some(win) = handle.get_webview_window(MENU_LABEL) {
                    if win.is_visible().unwrap_or(false) {
                        let _ = win.set_focus();
                    }
                }
            });
            #[cfg(windows)]
            watch_outside_click(app.clone());
        }
        // 显示后再通知前端复位按钮状态，隐藏窗口期间的事件不保证送达
        let _ = window.emit("pet-menu-open", ());
        return Ok(());
    }

    MENU_READY.store(false, Ordering::SeqCst);

    let window = WebviewWindowBuilder::new(app, MENU_LABEL, WebviewUrl::App(MENU_LABEL.into()))
        .title(MENU_TITLE)
        .additional_browser_args(crate::MAIN_BROWSER_ARGS)
        .inner_size(MENU_WIDTH, MENU_HEIGHT)
        .position(left as f64 / scale, top as f64 / scale)
        .background_color(Color(0, 0, 0, 0))
        .initialization_script(MENU_TRANSPARENT_SCRIPT)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .maximizable(false)
        .skip_taskbar(true)
        .shadow(false)
        // 首次显示就要能拿到焦点，点击菜单外才会触发失焦隐藏
        .focused(true)
        // 首次创建先隐藏，等前端首帧透明背景铺好后再显示
        .visible(false)
        .build()
        .map_err(|error| format!("创建桌宠菜单窗口失败：{error}"))?;

    // 失焦隐藏兜底：即使前端脚本没来得及处理，窗口也不会长期停在屏幕上
    let win = window.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::Focused(false) = event {
            let _ = win.hide();
        }
    });

    Ok(())
}

/// 前端首帧就绪：透明背景已铺好，此时再显示窗口，避免黑屏闪烁。
#[tauri::command]
pub async fn pet_menu_ready(app: tauri::AppHandle) -> Result<(), String> {
    MENU_READY.store(true, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window(MENU_LABEL) {
        window
            .show()
            .map_err(|error| format!("显示桌宠菜单失败：{error}"))?;
        let _ = window.set_focus();
        // 窗口刚 show 时 set_focus 可能被前台锁拒绝，延迟再试一次
        tokio::time::sleep(Duration::from_millis(80)).await;
        let _ = window.set_focus();
        #[cfg(windows)]
        watch_outside_click(app.clone());
    }
    Ok(())
}

/// 兜底：即使窗口没抢到前台焦点，也能在点击菜单外时隐藏。
#[cfg(windows)]
fn watch_outside_click(app: tauri::AppHandle) {
    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
    use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;

    tauri::async_runtime::spawn(async move {
        // 避开打开菜单的那次右键
        tokio::time::sleep(Duration::from_millis(180)).await;
        loop {
            let Some(window) = app.get_webview_window(MENU_LABEL) else {
                break;
            };
            if !window.is_visible().unwrap_or(false) {
                break;
            }
            let (Ok(position), Ok(size)) = (window.outer_position(), window.outer_size()) else {
                break;
            };
            let pressed = unsafe {
                (GetAsyncKeyState(VK_LBUTTON as i32) as u16 & 0x8000) != 0
                    || (GetAsyncKeyState(VK_RBUTTON as i32) as u16 & 0x8000) != 0
            };
            if pressed {
                let mut point = POINT { x: 0, y: 0 };
                if unsafe { GetCursorPos(&mut point) } != 0 {
                    let inside = point.x >= position.x
                        && point.x < position.x + size.width as i32
                        && point.y >= position.y
                        && point.y < position.y + size.height as i32;
                    if !inside {
                        let _ = window.hide();
                        break;
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
    });
}

/// 隐藏菜单窗口（保留 WebView，下次右键直接复用）。
pub fn hide(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window(MENU_LABEL) {
        let _ = window.hide();
    }
}



fn endpoint() -> Option<(String, String)> {
    let status = crate::pet::runtime::status();
    if status.running {
        Some((status.pipe_name, status.token))
    } else {
        None
    }
}

/// 执行一条菜单动作。菜单窗口在动作开始前隐藏，避免遮挡主界面。
#[tauri::command]
pub async fn pet_menu_action(
    app: tauri::AppHandle,
    action: String,
    runtime_path: Option<String>,
) -> Result<(), String> {
    hide(&app);

    match action.as_str() {
        // 失焦关闭：窗口已在上方隐藏，无需其他处理
        "dismiss" => Ok(()),
        "reset-position" => {
            if let Some((pipe, token)) = endpoint() {
                crate::pet::management::call_once(&pipe, &token, "app.resetPosition", json!({}))
                    .await?;
            }
            Ok(())
        }
        "hide-pet" => {
            // 先让桌宠自己收起来，再结束运行时进程释放内存
            if let Some((pipe, token)) = endpoint() {
                let _ = crate::pet::management::call_once(&pipe, &token, "app.hide", json!({})).await;
            }
            crate::pet::events::stop();
            crate::pet::runtime::stop()?;
            Ok(())
        }
        "settings" => {
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.unminimize();
                let _ = main.show();
                let _ = main.set_focus();
            }
            let _ = app.emit_to("main", "pet-open-settings", ());
            Ok(())
        }
        "chat" => {
            let Some((pipe, token)) = endpoint() else {
                return Err("桌宠未在运行".to_string());
            };
            let result =
                crate::pet::management::call_once(&pipe, &token, "app.openInput", json!({})).await?;
            if result.get("ok").and_then(Value::as_bool) == Some(true) {
                Ok(())
            } else {
                Err("Agent 未启用，暂时不能打开对话输入框".to_string())
            }
        }
        "weather" => {
            crate::pet::mcp::pet_speak_weather(app.clone(), runtime_path).await?;
            Ok(())
        }
        "speech-test" => {
            let result = crate::pet::mcp::pet_mcp_request_speech().await?;
            if result.get("generated").and_then(Value::as_bool) == Some(false) {
                return Err("模型正在加载或暂时忙碌，请稍后再试".to_string());
            }
            Ok(())
        }
        "restart" => {
            crate::pet::events::stop();
            crate::pet::runtime::stop()?;
            let path = crate::pet::runtime::resolve_runtime_path(Some(&app));
            let status = crate::pet::runtime::start_path(path).await?;
            crate::pet::events::restart(app.clone(), status.pipe_name, status.token);
            Ok(())
        }
        "quit" => {
            if let Some((pipe, token)) = endpoint() {
                let _ = crate::pet::management::call_once(&pipe, &token, "app.quit", json!({})).await;
            }
            crate::pet::events::stop();
            crate::pet::runtime::stop()?;
            Ok(())
        }
        other => Err(format!("未知的桌宠菜单动作：{other}")),
    }
}
