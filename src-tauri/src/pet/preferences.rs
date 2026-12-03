//! 桌宠基础设置：直接读写运行时目录下的 `data/preferences.json`。
//!
//! 上游运行时在启动时读取该文件；运行中修改不会热生效，因此应用设置时
//! 会先结束运行时进程，写入文件后再按需重新拉起，避免退出时被内存值覆盖。
//!
//! 这里只暴露可安全修改的字段：`AgentEnabled`、`PuppetMode` 由 Agent 页管理，
//! `StartupEnabled` 属于系统开机启动，`Left` / `Top` / `LastBrushDate` 属于
//! 运行时内部状态，均不在基础设置中开放。

use serde::Serialize;
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};

const SETTINGS_FILE: &str = "preferences.json";

const BOOL_KEYS: &[&str] = &[
    "ModelEnabled",
    "GpuEnabled",
    "PublicInfo",
    "ForegroundEnabled",
    "StopModelOnBattery",
    "HideOnFullscreen",
    "HideFromCapture",
    "CheckUpdatesOnStartup",
    "ChatLogShowAll",
    "AgentDailySpeech",
    "AgentRespondToClick",
    "AgentRespondToDrag",
];

const HOUR_KEYS: &[&str] = &["BreakfastHour", "LunchHour", "DinnerHour"];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetPreferencesApplyResult {
    pub settings: Value,
    pub runtime: Option<crate::pet::runtime::PetRuntimeStatus>,
}

fn preferences_path(runtime_path: Option<&str>) -> PathBuf {
    let base = runtime_path
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| crate::pet::runtime::resolve_runtime_path(None));

    base.parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("data")
        .join(SETTINGS_FILE)
}

fn read_value(path: &Path) -> Result<Value, String> {
    if !path.is_file() {
        return Ok(json!({}));
    }
    let text = std::fs::read_to_string(path)
        .map_err(|error| format!("读取桌宠设置失败：{error}"))?;
    serde_json::from_str(&text).map_err(|error| format!("解析桌宠设置失败：{error}"))
}

fn write_value(path: &Path, value: &Value) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("创建桌宠设置目录失败：{error}"))?;
    }
    if path.is_file() {
        let backup = path.with_extension("json.bak");
        let _ = std::fs::copy(path, backup);
    }
    let text = serde_json::to_string_pretty(value)
        .map_err(|error| format!("序列化桌宠设置失败：{error}"))?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, text)
        .map_err(|error| format!("写入桌宠设置失败：{error}"))?;
    std::fs::rename(&temp, path)
        .map_err(|error| format!("保存桌宠设置失败：{error}"))?;
    Ok(())
}

fn valid_region_code(code: &str) -> bool {
    if code.len() == 6 && code.chars().all(|ch| ch.is_ascii_digit()) {
        return true;
    }
    let mut parts = code.splitn(2, '-');
    let country = parts.next().unwrap_or_default();
    let region = parts.next().unwrap_or_default();
    country.len() == 2
        && country.chars().all(|ch| ch.is_ascii_uppercase())
        && !region.is_empty()
        && region.chars().all(|ch| ch.is_ascii_digit())
}

fn validate(patch: &Map<String, Value>) -> Result<(), String> {
    for (key, value) in patch {
        if BOOL_KEYS.contains(&key.as_str()) {
            if !value.is_boolean() {
                return Err(format!("设置项 {key} 必须是布尔值"));
            }
            continue;
        }

        match key.as_str() {
            "Scale" | "BubbleScale" => {
                let number = value
                    .as_f64()
                    .ok_or_else(|| format!("设置项 {key} 必须是数字"))?;
                if !(0.5..=2.0).contains(&number) {
                    return Err(format!("设置项 {key} 必须在 0.5 到 2.0 之间"));
                }
            }
            "SpeechMinMinutes" => {
                let number = value
                    .as_i64()
                    .ok_or_else(|| "设置项 SpeechMinMinutes 必须是整数".to_string())?;
                if ![2, 3, 5, 10, 15, 20].contains(&number) {
                    return Err("设置项 SpeechMinMinutes 只能是 2/3/5/10/15/20".to_string());
                }
            }
            "BubbleDurationIndex" => {
                let number = value
                    .as_i64()
                    .ok_or_else(|| "设置项 BubbleDurationIndex 必须是整数".to_string())?;
                if !(0..=7).contains(&number) {
                    return Err("设置项 BubbleDurationIndex 必须在 0 到 7 之间".to_string());
                }
            }
            "AnimationIntervalSeconds" => {
                let number = value
                    .as_i64()
                    .ok_or_else(|| "设置项 AnimationIntervalSeconds 必须是整数".to_string())?;
                if !(30..=300).contains(&number) {
                    return Err("设置项 AnimationIntervalSeconds 必须在 30 到 300 之间".to_string());
                }
            }
            "WeatherRegionCode" => {
                let code = value
                    .as_str()
                    .ok_or_else(|| "设置项 WeatherRegionCode 必须是字符串".to_string())?;
                if !valid_region_code(code) {
                    return Err("地区代码格式不正确".to_string());
                }
            }
            other if HOUR_KEYS.contains(&other) => {
                let number = value
                    .as_i64()
                    .ok_or_else(|| format!("设置项 {other} 必须是整数"))?;
                if !(0..=23).contains(&number) {
                    return Err(format!("设置项 {other} 必须在 0 到 23 之间"));
                }
            }
            other => return Err(format!("不支持的设置项：{other}")),
        }
    }
    Ok(())
}

/// 读取当前桌宠设置（文件不存在时返回空对象，由前端合并默认值）。
#[tauri::command]
pub fn pet_preferences_get(runtime_path: Option<String>) -> Result<Value, String> {
    read_value(&preferences_path(runtime_path.as_deref()))
}

/// 返回桌宠模型目录（不存在时创建）。
#[tauri::command]
pub fn pet_model_dir(runtime_path: Option<String>) -> Result<String, String> {
    let preferences = preferences_path(runtime_path.as_deref());
    let models = preferences
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("models");
    std::fs::create_dir_all(&models)
        .map_err(|error| format!("创建桌宠模型目录失败：{error}"))?;
    Ok(models.to_string_lossy().into_owned())
}

/// 应用设置补丁。运行中的桌宠会先被结束，写入后自动重新拉起。
#[tauri::command]
pub async fn pet_preferences_apply(
    app: tauri::AppHandle,
    patch: Value,
    runtime_path: Option<String>,
) -> Result<PetPreferencesApplyResult, String> {
    let patch = patch
        .as_object()
        .ok_or_else(|| "设置必须是 JSON 对象".to_string())?;
    validate(patch)?;

    let path = preferences_path(runtime_path.as_deref());
    let was_running = crate::pet::runtime::status().running;
    if was_running {
        crate::pet::events::stop();
        crate::pet::runtime::stop()?;
    }

    let mut current = read_value(&path)?;
    {
        let object = current
            .as_object_mut()
            .ok_or_else(|| "桌宠设置文件格式异常".to_string())?;
        for (key, value) in patch {
            object.insert(key.clone(), value.clone());
        }
    }
    write_value(&path, &current)?;

    let runtime = if was_running {
        let executable = runtime_path
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| crate::pet::runtime::resolve_runtime_path(Some(&app)));
        match crate::pet::runtime::start_path(executable).await {
            Ok(status) => {
                crate::pet::events::restart(
                    app.clone(),
                    status.pipe_name.clone(),
                    status.token.clone(),
                );
                Some(status)
            }
            Err(error) => return Err(format!("设置已保存，但重启桌宠失败：{error}")),
        }
    } else {
        None
    };

    Ok(PetPreferencesApplyResult {
        settings: current,
        runtime,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn patch(value: Value) -> Map<String, Value> {
        value.as_object().expect("object").clone()
    }

    #[test]
    fn region_code_formats() {
        assert!(valid_region_code("340104"));
        assert!(valid_region_code("US-06037"));
        assert!(valid_region_code("JP-1850147"));
        assert!(!valid_region_code("34010"));
        assert!(!valid_region_code("CN-"));
        assert!(!valid_region_code("cn-123"));
        assert!(!valid_region_code(""));
    }

    #[test]
    fn validate_rejects_out_of_range_and_unknown() {
        assert!(validate(&patch(json!({ "Scale": 1.5 }))).is_ok());
        assert!(validate(&patch(json!({ "Scale": 2.5 }))).is_err());
        assert!(validate(&patch(json!({ "SpeechMinMinutes": 4 }))).is_err());
        assert!(validate(&patch(json!({ "HideOnFullscreen": "yes" }))).is_err());
        assert!(validate(&patch(json!({ "UnknownKey": true }))).is_err());
        assert!(validate(&patch(json!({ "WeatherRegionCode": "340104" }))).is_ok());
        assert!(validate(&patch(json!({ "WeatherRegionCode": "beijing" }))).is_err());
    }

    #[test]
    fn write_read_roundtrip() {
        let dir = std::env::temp_dir().join(format!("fatfish-pet-prefs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("preferences.json");

        write_value(&path, &json!({ "Scale": 1.2, "HideOnFullscreen": false })).unwrap();
        let loaded = read_value(&path).unwrap();
        assert_eq!(loaded["Scale"].as_f64(), Some(1.2));
        assert_eq!(loaded["HideOnFullscreen"].as_bool(), Some(false));

        // 第二次写入应生成 .bak 备份
        write_value(&path, &json!({ "Scale": 1.4 })).unwrap();
        assert!(path.with_extension("json.bak").is_file());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
