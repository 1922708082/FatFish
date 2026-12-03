//! 桌宠右键菜单：一个透明小窗口，在鼠标位置弹出，失焦即销毁。
//!
//! 菜单内容由前端页面 `/pet-menu` 渲染；本模块只负责建窗、定位与执行菜单动作。
//! 每次右键都重建窗口，保证菜单能读到最新的主题与主题色。

use serde_json::{json, Value};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// 窗口标签，同时也是前端路由 `/pet-menu`
pub const MENU_LABEL: &str = "pet-menu";
const MENU_TITLE: &str = "FatFish Pet Menu";

/// 菜单代际号：用于兜底定时器判断窗口是否已被下一次右键替换
static MENU_SEQ: AtomicU64 = AtomicU64::new(0);

/// 在指定屏幕坐标（物理像素）弹出菜单。
///
/// 窗口铺满鼠标所在显示器并保持透明，卡片按坐标绝对定位。
/// 这样点击菜单以外的任意空白都会落在本窗口内，由前端 `mousedown` 关闭，
/// 不依赖窗口焦点（透明小窗口在 Windows 上常常抢不到前台焦点）。
pub fn show(app: &tauri::AppHandle, x: i32, y: i32) -> Result<(), String> {
    close(app);

    let monitor = app
        .monitor_from_point(x as f64, y as f64)
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten())
        .ok_or_else(|| "无法获取显示器信息".to_string())?;

    let scale = monitor.scale_factor().max(0.5);
    let position = monitor.position();
    let size = monitor.size();

    let left = position.x as f64 / scale;
    let top = position.y as f64 / scale;
    let width = size.width as f64 / scale;
    let height = size.height as f64 / scale;

    // 传给前端的坐标是「相对显示器左上角」的逻辑坐标
    let point_x = ((x as f64 - position.x as f64) / scale).max(0.0);
    let point_y = ((y as f64 - position.y as f64) / scale).max(0.0);
    let script = format!(
        "window.__petMenuPoint = {{ x: {point_x:.1}, y: {point_y:.1} }};"
    );

    let window = WebviewWindowBuilder::new(app, MENU_LABEL, WebviewUrl::App(MENU_LABEL.into()))
        .title(MENU_TITLE)
        .additional_browser_args(crate::MAIN_BROWSER_ARGS)
        .inner_size(width, height)
        .position(left, top)
        .initialization_script(&script)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .maximizable(false)
        .skip_taskbar(true)
        .shadow(false)
        .focused(false)
        // 先隐藏，等前端把透明背景铺好并调用 pet_menu_ready 再显示，避免黑屏闪一下
        .visible(false)
        .build()
        .map_err(|error| format!("创建桌宠菜单窗口失败：{error}"))?;

    let _ = window;

    // 兜底：前端迟迟没调用 pet_menu_ready（页面异常）时也把菜单显示出来
    let handle_for_show = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        if let Some(pending) = handle_for_show.get_webview_window(MENU_LABEL) {
            if !pending.is_visible().unwrap_or(false) {
                let _ = pending.show();
            }
        }
    });

    // 兜底：全屏透明窗口万一没被关掉会挡住整个桌面，30 秒后强制销毁
    let sequence = MENU_SEQ.fetch_add(1, Ordering::SeqCst) + 1;
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(30)).await;
        if MENU_SEQ.load(Ordering::SeqCst) != sequence {
            return;
        }
        if let Some(stale) = handle.get_webview_window(MENU_LABEL) {
            let _ = stale.destroy();
        }
    });

    Ok(())
}

/// 前端首帧就绪：透明背景已铺好，此时再显示窗口，避免黑屏闪烁。
#[tauri::command]
pub async fn pet_menu_ready(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(MENU_LABEL) {
        window.show().map_err(|error| format!("显示桌宠菜单失败：{error}"))?;
    }
    Ok(())
}

/// 关闭菜单窗口（不存在时忽略）。
pub fn close(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window(MENU_LABEL) {
        let _ = window.destroy();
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

/// 执行一条菜单动作。菜单窗口在动作开始前关闭，避免遮挡主界面。
#[tauri::command]
pub async fn pet_menu_action(app: tauri::AppHandle, action: String) -> Result<(), String> {
    close(&app);

    match action.as_str() {
        // 失焦关闭：窗口已在上方销毁，无需其他处理
        "dismiss" => Ok(()),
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
