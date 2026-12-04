//! 桌宠运行时管理（Phase 1）。
//!
//! 只包含管理管道客户端与最小 Tauri 命令；模型、Agent 等能力在后续阶段接入。

pub mod events;
pub mod management;
pub mod mcp;
pub mod menu;
pub mod preferences;
pub mod body;
pub mod runtime;
pub mod runtime_install;
pub mod weather;
