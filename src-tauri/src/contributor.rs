use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Contributor {
    pub name: String,
    pub avatar: String,
    pub role: String,
    #[serde(default)]
    pub bilibili: String,
    #[serde(default)]
    pub douyin: String,
}

async fn fetch_contributors() -> Result<Vec<Contributor>, reqwest::Error> {
    // 贡献者名单地址由构建期环境变量注入；留空则返回空列表（不请求任何上游服务）
    let url = match option_env!("FFT_CONTRIBUTORS_URL") {
        Some(v) if !v.is_empty() => v,
        _ => return Ok(Vec::new()),
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()?;

    let resp = client.get(url).send().await?;
    let data = resp.json::<Vec<Contributor>>().await?;
    Ok(data)
}

#[tauri::command]
pub async fn get_contributors() -> Result<Vec<Contributor>, String> {
    fetch_contributors().await.map_err(|e| e.to_string())
}
