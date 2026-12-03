//! 桌宠管理管道的常驻事件订阅。
//!
//! 运行时启动后由这里建立一条长期连接，把服务端主动推送的 JSON-RPC 通知
//! 转成 Tauri 事件（`pet-event`）。右键菜单请求会直接由 Rust 侧处理。
//!
//! 用代数号（generation）取消旧监听：运行时重启或停止时 `stop()` 递增代数，
//! 旧任务在下一次循环检查时自行退出，不会与新的监听抢管道。

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::AppHandle;

/// 当前事件监听代数；每次 restart/stop 递增。
static GENERATION: AtomicU64 = AtomicU64::new(0);

/// 当前监听的管线参数；相同则复用现有连接，避免重复调用 `pet_runtime_start` 时断连重建。
static CURRENT: Mutex<Option<(String, String)>> = Mutex::new(None);

/// 启动（或重启）事件监听。运行时重启后必须调用，否则仍监听旧管道。
pub fn restart(app: AppHandle, pipe_name: String, token: String) {
    if pipe_name.is_empty() || token.is_empty() {
        return;
    }

    {
        let mut current = CURRENT.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if current.as_ref() == Some(&(pipe_name.clone(), token.clone())) {
            return;
        }
        *current = Some((pipe_name.clone(), token.clone()));
    }

    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    log::info!("[Pet] 启动事件监听 generation={generation} pipe={pipe_name}");

    tauri::async_runtime::spawn(async move {
        let mut failures = 0u32;

        loop {
            if GENERATION.load(Ordering::SeqCst) != generation {
                return;
            }

            let is_current = || GENERATION.load(Ordering::SeqCst) == generation;
            let _ = crate::pet::management::run_event_loop(
                app.clone(),
                pipe_name.clone(),
                token.clone(),
                is_current,
            )
            .await;

            if GENERATION.load(Ordering::SeqCst) != generation {
                return;
            }
            // 管道断开但运行时仍在（例如刚重启），短暂退避后重连。
            if !crate::pet::runtime::status().running {
                return;
            }

            failures += 1;
            if failures > 60 {
                return;
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    });
}

/// 停止事件监听（运行时停止或应用退出时调用）。
pub fn stop() {
    CURRENT.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).take();
    GENERATION.fetch_add(1, Ordering::SeqCst);
}
