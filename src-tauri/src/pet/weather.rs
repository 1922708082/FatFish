//! 桌宠天气播报：复用运行时已抓取的 `data/cache/weather.json`。
//!
//! 运行时在启用内置天气后会定期调用 Open-Meteo，并把整理好的上下文缓存到
//! `data/cache/weather.json`。这里不再重复请求网络，只把缓存里的上下文
//! 转成一句适合气泡显示的短句，再通过 MCP 的 `say` 工具让桌宠说出来。

use serde_json::Value;
use std::path::{Path, PathBuf};

fn data_dir(runtime_path: Option<&str>, app: &tauri::AppHandle) -> PathBuf {
    let runtime = runtime_path
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| crate::pet::runtime::resolve_runtime_path(Some(app)));
    runtime
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("data")
}

fn region_code(data: &Path) -> Option<String> {
    let text = std::fs::read_to_string(data.join("preferences.json")).ok()?;
    let value: Value = serde_json::from_str(&text).ok()?;
    value
        .get("WeatherRegionCode")
        .and_then(Value::as_str)
        .map(str::to_string)
}

fn weather_context(data: &Path, code: Option<&str>) -> Option<String> {
    let text = std::fs::read_to_string(data.join("cache").join("weather.json")).ok()?;
    let entries: Vec<Value> = serde_json::from_str(&text).ok()?;
    let entry = match code {
        Some(wanted) => entries
            .iter()
            .find(|entry| entry.get("Code").and_then(Value::as_str) == Some(wanted)),
        None => entries.first(),
    };
    entry
        .and_then(|entry| entry.get("Context"))
        .and_then(Value::as_str)
        .filter(|context| !context.trim().is_empty())
        .map(str::to_string)
}

fn between<'a>(text: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let begin = text.find(start)? + start.len();
    let rest = &text[begin..];
    let finish = rest.find(end)?;
    let value = rest[..finish].trim();
    if value.is_empty() {
        None
    } else {
        Some(value)
    }
}

/// 把运行时缓存的长上下文压缩成一句天气播报。
pub fn brief(runtime_path: Option<&str>, app: &tauri::AppHandle) -> Result<String, String> {
    let data = data_dir(runtime_path, app);
    let code = region_code(&data);
    let context = weather_context(&data, code.as_deref())
        .ok_or_else(|| "暂时没有天气资料，请先在基础设置里启用「天气/科技新闻」，并保持桌宠运行。".to_string())?;
    Ok(compose(&context))
}

fn compose(context: &str) -> String {
    let location = between(context, "地点：", "（").unwrap_or("这里");
    let condition = between(context, "。记录时", "，气温");
    let temperature = between(context, "气温", "℃");
    let feels = between(context, "体感", "℃");
    let humidity = between(context, "相对湿度", "%");
    let wind = between(context, "风速", "公里/小时");
    let low = between(context, "最低", "℃");
    let high = between(context, "最高", "℃");
    let rain = between(context, "最高降水概率", "%");

    let Some(condition) = condition else {
        // 缓存格式变化时退回原文，至少仍能播报
        return context.to_string();
    };

    let mut text = format!("主人，{location}现在{condition}");
    if let Some(temperature) = temperature {
        text.push_str(&format!("，气温{temperature}℃"));
    }
    if let Some(feels) = feels {
        text.push_str(&format!("，体感{feels}℃"));
    }
    if let Some(humidity) = humidity {
        text.push_str(&format!("，湿度{humidity}%"));
    }
    if let Some(wind) = wind {
        text.push_str(&format!("，风速{wind}公里/小时"));
    }
    text.push('。');

    if let (Some(low), Some(high)) = (low, high) {
        text.push_str(&format!("今天最低{low}℃、最高{high}℃"));
        if let Some(rain) = rain {
            text.push_str(&format!("，最高降水概率{rain}%"));
        }
        text.push('。');
    }
    text.push_str("主人出门前可以参考一下哦～");
    text
}

#[cfg(test)]
mod tests {
    use super::{between, compose};

    #[test]
    fn between_extracts_marked_segments() {
        let context = "地点：安徽省 · 合肥市 · 蜀山区（区县中心附近的天气估算）。记录时阴天，气温17.6℃，体感17.2℃。";
        assert_eq!(between(context, "地点：", "（"), Some("安徽省 · 合肥市 · 蜀山区"));
        assert_eq!(between(context, "。记录时", "，气温"), Some("阴天"));
        assert_eq!(between(context, "气温", "℃"), Some("17.6"));
    }

    #[test]
    fn between_returns_none_when_marker_missing() {
        assert_eq!(between("没有标记", "地点：", "（"), None);
        assert_eq!(between("地点：（空）", "地点：", "（"), None);
    }

    #[test]
    fn compose_builds_short_sentence() {
        let context = "地点：安徽省 · 合肥市 · 蜀山区（区县中心附近的天气估算）。天气资料记录时间：2026-12-03T15:00（北京时间）。记录时阴天，气温17.6℃，体感17.2℃，相对湿度69%，风速6.7公里/小时。资料日期2026-12-03最低11.9℃、最高17.9℃，最高降水概率2%。";
        let text = compose(context);
        assert!(text.starts_with("主人，安徽省 · 合肥市 · 蜀山区现在阴天"));
        assert!(text.contains("气温17.6℃"));
        assert!(text.contains("今天最低11.9℃、最高17.9℃"));
        assert!(text.contains("最高降水概率2%"));
    }
}
