use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};
use tauri::Manager;
use tokio::sync::RwLock;

/// 官方 QQ 群配置文件地址（gitee 仓库 muliuawa/nexbox，与 notice.json / sponsors.json 同目录）
/// QQ 群配置地址，由构建期环境变量注入，默认留空即不拉取远程配置
const QQ_GROUPS_URL: &str = match option_env!("FFT_QQ_GROUPS_URL") {
    Some(v) => v,
    None => "",
};
const CONNECT_TIMEOUT_SECS: u64 = 3;
const REQUEST_TIMEOUT_SECS: u64 = 6;
/// 内存缓存时长，避免每次打开弹窗都请求 gitee
const MEMORY_CACHE_TTL_SECS: u64 = 600;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QqGroup {
    /// 群名，如 "①群"
    pub name: String,
    /// QQ 群号
    pub number: String,
    /// 加群链接（qm.qq.com），为空时前端退化为复制群号
    pub link: String,
    /// 群图标 URL（可放 gitee 仓库），为空时前端使用默认 QQ 图标
    #[serde(default)]
    pub icon: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct QqGroupResponse {
    pub update_time: String,
    pub groups: Vec<QqGroup>,
}

/// 内置默认群列表：主推群置顶。
/// 远程群配置为空时直接使用本列表。
fn default_groups() -> Vec<QqGroup> {
    vec![
        QqGroup {
            name: "4 群（主推）".to_string(),
            number: "1135438973".to_string(),
            link: "https://qun.qq.com/universal-share/share?ac=1&authKey=xet8jSH9DdbSgxUOHMhqYUte593AjLZk%2BhlNZQBQfRutDaLbX3YBu7lTxkn0fU4M&busi_data=eyJncm91cENvZGUiOiIxMTM1NDM4OTczIiwidG9rZW4iOiJVcWRWVmRYdkZoSHRHZlpQM2txVGg5WnNnODlZWUJlL3Y1b2poMVlWYnIvRTRwRHBPSlo1bURhb1NFUmhSNVJVIiwidWluIjoiMTkyMjcwODA4MiJ9&data=35qoYB3V5ltz4EkW1EWXGmLf-X6R25J7fiFv_5QMykhwQtciD1uddMzHXlecT7nwDhgKhjPaC16ul2AB4UtqVg&svctype=4&tempid=h5_group_info".to_string(),
            icon: "https://p.qlogo.cn/gh/1135438973/1135438973/640/".to_string(),
        },
        QqGroup {
            name: "2 群".to_string(),
            number: "274949893".to_string(),
            link: "https://qun.qq.com/universal-share/share?ac=1&authKey=xtX7qt8OQtEhiFvCPuCRlyAWAN%2FH1LwlB9iVdnYCd1prQ1C3GqLILzlImC95HA8z&busi_data=eyJncm91cENvZGUiOiIyNzQ5NDk4OTMiLCJ0b2tlbiI6ImRBejB0eFpZcFBSdTB6MWJCU2svc0NtbzV0WDN6cC9rUjdDNXR4UkdSbkpIQmczUmJoRU5WL29IVE5JV2hzQm8iLCJ1aW4iOiIxOTIyNzA4MDgyIn0%3D&data=lhHcAwVjmgOiGbu3xTwvOfmerVgmZTJJfy5lvXZJ5xm4ZSL9C-sGqUVbVwvjKy1PxvrMutBx3IkTZDKf7N7wHw&svctype=4&tempid=h5_group_info".to_string(),
            icon: "https://p.qlogo.cn/gh/274949893/274949893/640/".to_string(),
        },
        QqGroup {
            name: "3 群".to_string(),
            number: "1083891667".to_string(),
            link: "https://qun.qq.com/universal-share/share?ac=1&authKey=Y%2Behtfm1hK1udXmPqwi%2BWnXGIpxsv3B4O7INDDtO%2FOhqzZQAyApz7YpDpjcVYFAB&busi_data=eyJncm91cENvZGUiOiIxMDgzODkxNjY3IiwidG9rZW4iOiJoLy91aGl0RVA0b05xOTZ6b296SnRmSmVMZkFadDg4cDRIczJObGRvb2k1c1UzMzFKei84d2duOGhVZUpDREFqIiwidWluIjoiMTkyMjcwODA4MiJ9&data=61hSqVrh9H-U4yuAXJgGVQqNMhGBOXOTs2jP20QNnL3B91ffdWwh7Iqz7qblx6iNXrO8v0RqOotJ2WilnzMTlw&svctype=4&tempid=h5_group_info".to_string(),
            icon: "https://p.qlogo.cn/gh/1083891667/1083891667/640/".to_string(),
        },
    ]
}

struct MemoryCache {
    data: Option<Vec<QqGroup>>,
    fetched_at: Option<Instant>,
}

impl MemoryCache {
    fn new() -> Self {
        Self {
            data: None,
            fetched_at: None,
        }
    }

    fn get(&self) -> Option<Vec<QqGroup>> {
        if let (Some(data), Some(fetched_at)) = (&self.data, &self.fetched_at) {
            if fetched_at.elapsed() < Duration::from_secs(MEMORY_CACHE_TTL_SECS) {
                return Some(data.clone());
            }
        }
        None
    }

    fn set(&mut self, data: Vec<QqGroup>) {
        self.data = Some(data);
        self.fetched_at = Some(Instant::now());
    }
}

static MEMORY_CACHE: OnceLock<Arc<RwLock<MemoryCache>>> = OnceLock::new();

fn get_memory_cache() -> Arc<RwLock<MemoryCache>> {
    MEMORY_CACHE
        .get_or_init(|| Arc::new(RwLock::new(MemoryCache::new())))
        .clone()
}

async fn fetch_qq_groups() -> Result<Vec<QqGroup>, String> {
    if QQ_GROUPS_URL.is_empty() {
        return Err("QQ 群配置未配置".to_string());
    }
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(CONNECT_TIMEOUT_SECS))
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {}", e))?;

    let response = client
        .get(QQ_GROUPS_URL)
        .send()
        .await
        .map_err(|e| format!("Network request failed: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("HTTP error: {}", response.status()));
    }

    let text = response
        .text()
        .await
        .map_err(|e| format!("Failed to read response: {}", e))?;

    let data: QqGroupResponse =
        serde_json::from_str(&text).map_err(|e| format!("JSON parse error: {}", e))?;

    let groups = if data.groups.is_empty() {
        // gitee 文件为空时回退内置数据
        default_groups()
    } else {
        data.groups
    };

    let cache = get_memory_cache();
    cache.write().await.set(groups.clone());

    Ok(groups)
}

/// 获取官方 QQ 群列表：优先内存缓存，其次 gitee 配置，最后内置兜底
#[tauri::command]
pub async fn get_qq_groups() -> Vec<QqGroup> {
    // 未配置远程列表时返回内置群（主推群置顶）
    if QQ_GROUPS_URL.is_empty() {
        return default_groups();
    }
    {
        let cache = get_memory_cache();
        if let Some(data) = cache.read().await.get() {
            return data;
        };
    }

    match fetch_qq_groups().await {
        Ok(data) => data,
        Err(e) => {
            log::warn!("Failed to fetch QQ groups: {e}, using default groups");
            default_groups()
        }
    }
}

/// 获取 QQ 头像并缓存到应用缓存目录，返回本地文件路径。
/// `force = true` 时重新下载；文件名带内容哈希，头像变化后路径随之变化，
/// 避免 WebView 复用旧图片缓存。下载失败时回退到该 QQ 的历史头像文件。
#[tauri::command]
pub async fn get_qq_avatar(
    app: tauri::AppHandle,
    qq: String,
    force: bool,
) -> Result<String, String> {
    let qq = qq.trim();
    if qq.is_empty() || !qq.chars().all(|c| c.is_ascii_digit()) {
        return Err("invalid QQ number".to_string());
    }

    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("qq_avatars");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let prefix = format!("{qq}-");

    let find_cached = || -> Option<String> {
        let entries = std::fs::read_dir(&dir).ok()?;
        let mut newest: Option<(std::time::SystemTime, String)> = None;
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !name.starts_with(&prefix) {
                continue;
            }
            let modified = entry
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(std::time::UNIX_EPOCH);
            if newest.as_ref().map(|(t, _)| modified > *t).unwrap_or(true) {
                newest = Some((modified, entry.path().to_string_lossy().into_owned()));
            }
        }
        newest.map(|(_, path)| path)
    };

    if !force {
        if let Some(path) = find_cached() {
            return Ok(path);
        }
    }

    let url = format!("https://q.qlogo.cn/headimg_dl?dst_uin={qq}&spec=640&img_type=jpg");
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(20))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 FatFish")
        .build()
        .map_err(|e| format!("client error: {e}"))?;

    let downloaded = match client.get(&url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.bytes().await {
            Ok(bytes) if !bytes.is_empty() => Some(bytes.to_vec()),
            _ => None,
        },
        _ => None,
    };

    if let Some(bytes) = downloaded {
        let mut hasher = DefaultHasher::new();
        bytes.hash(&mut hasher);
        let file = dir.join(format!("{prefix}{:016x}.jpg", hasher.finish()));
        if !file.exists() {
            std::fs::write(&file, &bytes).map_err(|e| e.to_string())?;
        }
        // 清理同一 QQ 的旧头像，避免缓存目录无限增长
        let keep = file.file_name().map(|n| n.to_string_lossy().into_owned());
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with(&prefix) && Some(name) != keep {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
        return Ok(file.to_string_lossy().into_owned());
    }

    find_cached().ok_or_else(|| "avatar download failed".to_string())
}

/// 后端下载群图标到应用缓存，返回本地文件路径（前端用 convertFileSrc 转换成可显示地址）。
/// 这样不依赖 WebView 直连 gitee（WebView 通常加载不了 gitee raw 图），图标仍来自 gitee（远程）。
#[tauri::command]
pub async fn get_qq_group_icon(app: tauri::AppHandle, url: String) -> Result<String, String> {
    if url.trim().is_empty() {
        return Ok(String::new());
    }

    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("qq_icons");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let mut hasher = DefaultHasher::new();
    url.hash(&mut hasher);
    let file = dir.join(format!("{}.img", hasher.finish()));

    if !file.exists() {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(20))
            .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 NexBox")
            .build()
            .map_err(|e| format!("client error: {e}"))?;

        let resp = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("network error: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("icon http {}", resp.status()));
        }
        let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
        std::fs::write(&file, &bytes).map_err(|e| e.to_string())?;
    }

    Ok(file.to_string_lossy().to_string())
}