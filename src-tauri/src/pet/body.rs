//! 桌宠「身体」窗口 —— 透明置顶的 WebView，播放 webm 动画皮肤。
//!
//! 设计：
//! - 身体只负责「演」，不参与思考；动画状态由前端皮肤层决定，思考与语音在上层。
//! - 皮肤可换：当前是视频动画皮肤（VP9-alpha webm），以后接 Live2D 皮肤时
//!   仍用同一套窗口与命令，只替换页面里的渲染实现。
//! - 交互：拖拽移动窗口、滚轮缩放、点击播反应动作、右键关闭。

use serde::Serialize;
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

/// 窗口标签，同时也是前端路由 `/pet-body`
pub const BODY_LABEL: &str = "pet-body";
const BODY_TITLE: &str = "FatFish Pet Body";

/// 逻辑尺寸：竖构图（站在桌面上的一只小鲸鱼）
const BODY_WIDTH: f64 = 260.0;
const BODY_HEIGHT: f64 = 340.0;
/// 缩放范围与默认值
const MIN_SCALE: f64 = 0.6;
const MAX_SCALE: f64 = 2.0;
/// 距屏幕右下角的边距（逻辑像素）
const MARGIN: f64 = 24.0;

/// 建窗串行锁：启动恢复与按钮点击可能并发进来
static BODY_CREATE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// 页面脚本执行前把根节点背景锁透明，避免 WebView2 首帧画黑
const BODY_TRANSPARENT_SCRIPT: &str = r#"
(() => {
  const css = "html,body,#root{background:transparent!important;margin:0!important;padding:0!important;overflow:hidden!important;user-select:none;}";
  const apply = () => {
    if (!document.getElementById("pet-body-transparent-style")) {
      const style = document.createElement("style");
      style.id = "pet-body-transparent-style";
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetBodyStatus {
    pub running: bool,
    pub x: i32,
    pub y: i32,
    pub scale: f64,
}

fn empty_status() -> PetBodyStatus {
    PetBodyStatus {
        running: false,
        x: 0,
        y: 0,
        scale: 1.0,
    }
}

/// 当前缩放：按窗口宽度 / 设计宽度推算，避免额外存状态
fn current_scale(window: &tauri::WebviewWindow) -> f64 {
    window
        .inner_size()
        .map(|size| {
            let scale = size.width as f64 / window.scale_factor().unwrap_or(1.0) / BODY_WIDTH;
            scale.clamp(MIN_SCALE, MAX_SCALE)
        })
        .unwrap_or(1.0)
}

/// 右下角默认落点（物理像素）
fn default_position(app: &AppHandle) -> (i32, i32) {
    let monitor = app
        .primary_monitor()
        .ok()
        .flatten();
    let Some(monitor) = monitor else {
        return (120, 120);
    };
    let scale = monitor.scale_factor().max(0.5);
    let origin = monitor.position();
    let size = monitor.size();
    let width = (BODY_WIDTH * scale).round() as i32;
    let height = (BODY_HEIGHT * scale).round() as i32;
    let margin = (MARGIN * scale).round() as i32;
    (
        origin.x + size.width as i32 - width - margin,
        origin.y + size.height as i32 - height - margin,
    )
}

fn ensure_body_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    let _guard = BODY_CREATE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    if let Some(window) = app.get_webview_window(BODY_LABEL) {
        return Ok(window);
    }

    let (x, y) = default_position(app);
    let scale = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| m.scale_factor().max(0.5))
        .unwrap_or(1.0);

    WebviewWindowBuilder::new(app, BODY_LABEL, WebviewUrl::App(BODY_LABEL.into()))
        .title(BODY_TITLE)
        .additional_browser_args(crate::MAIN_BROWSER_ARGS)
        .inner_size(BODY_WIDTH, BODY_HEIGHT)
        .position(x as f64 / scale, y as f64 / scale)
        .background_color(tauri::window::Color(0, 0, 0, 0))
        .initialization_script(BODY_TRANSPARENT_SCRIPT)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .maximizable(false)
        .skip_taskbar(true)
        .shadow(false)
        // 不抢焦点：身体常驻桌面，不能把前台窗口/游戏焦点抢走
        .focused(false)
        .visible(true)
        .build()
        .map_err(|error| format!("创建桌宠身体窗口失败：{error}"))
}

fn status_of(window: &tauri::WebviewWindow) -> PetBodyStatus {
    let position = window.outer_position().unwrap_or(PhysicalPosition::new(0, 0));
    PetBodyStatus {
        running: window.is_visible().unwrap_or(true),
        x: position.x,
        y: position.y,
        scale: current_scale(window),
    }
}

/// 打开（或复用）桌宠身体窗口
#[tauri::command]
pub async fn pet_body_open(app: AppHandle) -> Result<PetBodyStatus, String> {
    let window = ensure_body_window(&app)?;
    let _ = window.show();
    Ok(status_of(&window))
}

/// 关闭并销毁身体窗口
#[tauri::command]
pub async fn pet_body_close(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(BODY_LABEL) {
        window
            .destroy()
            .map_err(|error| format!("关闭桌宠身体窗口失败：{error}"))?;
    }
    Ok(())
}

/// 查询身体窗口状态
#[tauri::command]
pub async fn pet_body_status(app: AppHandle) -> PetBodyStatus {
    match app.get_webview_window(BODY_LABEL) {
        Some(window) => status_of(&window),
        None => empty_status(),
    }
}

/// 按物理像素平移窗口（前端已乘 devicePixelRatio），并限制在所在显示器内
#[tauri::command]
pub async fn pet_body_move(app: AppHandle, dx: f64, dy: f64) -> Result<PetBodyStatus, String> {
    let Some(window) = app.get_webview_window(BODY_LABEL) else {
        return Err("桌宠身体窗口未打开".to_string());
    };

    let current = window
        .outer_position()
        .map_err(|error| format!("读取身体窗口位置失败：{error}"))?;
    let size = window
        .outer_size()
        .map_err(|error| format!("读取身体窗口尺寸失败：{error}"))?;

    let mut next_x = current.x + dx.round() as i32;
    let mut next_y = current.y + dy.round() as i32;

    // 允许拖出屏幕一部分，但不能把身体整个拖丢
    if let Ok(Some(monitor)) = window.current_monitor() {
        let origin = monitor.position();
        let monitor_size = monitor.size();
        let min_x = origin.x - size.width as i32 + 48;
        let max_x = origin.x + monitor_size.width as i32 - 48;
        let min_y = origin.y;
        let max_y = origin.y + monitor_size.height as i32 - 48;
        next_x = next_x.clamp(min_x, max_x);
        next_y = next_y.clamp(min_y, max_y);
    }

    window
        .set_position(PhysicalPosition::new(next_x, next_y))
        .map_err(|error| format!("移动桌宠身体窗口失败：{error}"))?;

    Ok(status_of(&window))
}

/// 缩放身体（0.6~2.0），以左下角为锚点，避免缩放时整个人往上跑
#[tauri::command]
pub async fn pet_body_set_scale(app: AppHandle, scale: f64) -> Result<PetBodyStatus, String> {
    let Some(window) = app.get_webview_window(BODY_LABEL) else {
        return Err("桌宠身体窗口未打开".to_string());
    };

    let next = scale.clamp(MIN_SCALE, MAX_SCALE);
    let before = window
        .outer_position()
        .map_err(|error| format!("读取身体窗口位置失败：{error}"))?;
    let old_height = window
        .outer_size()
        .map_err(|error| format!("读取身体窗口尺寸失败：{error}"))?
        .height as i32;

    window
        .set_size(tauri::LogicalSize::new(
            BODY_WIDTH * next,
            BODY_HEIGHT * next,
        ))
        .map_err(|error| format!("缩放桌宠身体窗口失败：{error}"))?;

    // 尺寸变化后高度差分补回，保持底边不动
    if let Ok(new_height) = window.outer_size().map(|size| size.height as i32) {
        let delta = new_height - old_height;
        let _ = window.set_position(PhysicalPosition::new(before.x, before.y - delta));
    }

    Ok(status_of(&window))
}
