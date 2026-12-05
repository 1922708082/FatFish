//! 桌宠运行时下载与安装。
//!
//! 运行时（约 243 MB 的 FatFishPet Electron 应用）不随安装包内置，首次使用时从 Release 下载，
//! 解压到 `%LOCALAPPDATA%/FatFish/pet-runtime`。支持断点续传、SHA-256 校验、
//! 取消与手动导入 zip。

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// 运行时版本清单：GitHub 为主，Gitee / AtomGit 为国内镜像（同一份文件同步在三个仓库）。
/// 更新运行时只需改仓库根目录的 pet-runtime.json，无需重新发版。
const MANIFEST_URLS: [&str; 3] = [
    "https://raw.githubusercontent.com/1922708082/FatFish/main/pet-runtime.json",
    "https://gitee.com/muya0/FatFish/raw/main/pet-runtime.json",
    "https://raw.atomgit.com/m0_60328862/FatFish/raw/main/pet-runtime.json",
];

/// 清单拉取失败时的兜底（与 runtime-v2.0.0 Release 的资产一致）
const FALLBACK_RUNTIME_VERSION: &str = "2.0.0";
const FALLBACK_RUNTIME_ZIP_URL: &str =
    "https://github.com/1922708082/FatFish/releases/download/runtime-v2.0.0/FatFishPet-2.0.0-win-x64-portable.zip";
const FALLBACK_RUNTIME_ZIP_SHA256: &str =
    "8b8f5d5bbf65fe386236532127cdc99e85ddfe126419dd1e6dc6eb82bb6286e4";
const FALLBACK_RUNTIME_ZIP_SIZE: u64 = 254_515_613;

const MANIFEST_TIMEOUT: Duration = Duration::from_secs(10);
/// 新主程序只认这一代往后的运行时：清单还停在旧版 BigBlueFish 时直接走内置兜底，
/// 避免旧清单把新版主程序带回不兼容的运行时。
const MIN_RUNTIME_VERSION: &str = "2.0.0";

#[derive(Debug, Clone, Deserialize)]
struct RuntimePart {
    size: u64,
    urls: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct RuntimeManifest {
    version: String,
    url: String,
    /// 单文件镜像（AtomGit / GitHub）；缺省时只用 url
    #[serde(default)]
    urls: Vec<String>,
    /// Gitee 单附件上限 100MB，运行时按分卷上传
    #[serde(default)]
    parts: Vec<RuntimePart>,
    sha256: String,
    size: u64,
}

impl RuntimeManifest {
    fn fallback() -> Self {
        Self {
            version: FALLBACK_RUNTIME_VERSION.to_string(),
            url: FALLBACK_RUNTIME_ZIP_URL.to_string(),
            urls: Vec::new(),
            parts: Vec::new(),
            sha256: FALLBACK_RUNTIME_ZIP_SHA256.to_string(),
            size: FALLBACK_RUNTIME_ZIP_SIZE,
        }
    }

    /// 单文件候选地址（去重、去空）
    fn download_urls(&self) -> Vec<String> {
        let mut list: Vec<String> = Vec::new();
        for url in std::iter::once(&self.url).chain(self.urls.iter()) {
            let trimmed = url.trim();
            if !trimmed.is_empty() && !list.iter().any(|item| item == trimmed) {
                list.push(trimmed.to_string());
            }
        }
        list
    }

    fn is_valid(&self) -> bool {
        self.version.trim().len() >= 3
            && self.sha256.len() == 64
            && self.size > 0
            && (!self.download_urls().is_empty()
                || (!self.parts.is_empty() && self.parts.iter().all(|part| part.size > 0 && !part.urls.is_empty())))
    }
}

/// 拉取运行时清单：三个源并发请求，GitHub 优先，失败时用国内镜像。
async fn fetch_manifest() -> RuntimeManifest {
    let fallback = RuntimeManifest::fallback();
    let client = match reqwest::Client::builder().timeout(MANIFEST_TIMEOUT).build() {
        Ok(client) => client,
        Err(_) => return fallback,
    };
    let fetches = MANIFEST_URLS.iter().map(|url| {
        let client = client.clone();
        async move {
            let response = client.get(*url).send().await.ok()?;
            if !response.status().is_success() {
                return None;
            }
            let manifest = response.json::<RuntimeManifest>().await.ok()?;
            (manifest.is_valid() && !version_is_newer(MIN_RUNTIME_VERSION, &manifest.version))
                .then_some(manifest)
        }
    });
    let results = futures_util::future::join_all(fetches).await;
    results.into_iter().flatten().next().unwrap_or(fallback)
}

/// 比较运行时版本（按 x.y.z 数字段），latest 比 installed 新时返回 true
fn version_is_newer(latest: &str, installed: &str) -> bool {
    let parse = |value: &str| -> Vec<u64> {
        value
            .trim()
            .trim_start_matches(['v', 'V'])
            .split('.')
            .map(|part| {
                part.chars()
                    .take_while(|c| c.is_ascii_digit())
                    .collect::<String>()
                    .parse::<u64>()
                    .unwrap_or(0)
            })
            .collect()
    };
    let latest_parts = parse(latest);
    let installed_parts = parse(installed);
    for index in 0..latest_parts.len().max(installed_parts.len()) {
        let left = latest_parts.get(index).copied().unwrap_or(0);
        let right = installed_parts.get(index).copied().unwrap_or(0);
        if left != right {
            return left > right;
        }
    }
    false
}

const PROGRESS_EVENT: &str = "pet-runtime-progress";

static DOWNLOADING: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetRuntimeInstallState {
    pub installed: bool,
    /// `local` = 已下载到用户目录；`bundled` = 旧版安装包里自带的运行时
    pub source: String,
    pub version: Option<String>,
    pub path: String,
    pub download_url: String,
    pub archive_size: u64,
    /// 运行时清单里的最新版本
    pub latest_version: String,
    /// 已安装但不是最新版本 → 可单独更新运行时
    pub update_available: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PetRuntimeProgress {
    /// `downloading` | `verifying` | `extracting` | `done`
    stage: String,
    downloaded: u64,
    total: u64,
    percent: f64,
}

fn data_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("FatFish")
}

fn runtime_dir() -> PathBuf {
    data_dir().join("pet-runtime")
}

fn runtime_exe() -> PathBuf {
    runtime_dir().join("FatFishPet.exe")
}

fn version_file() -> PathBuf {
    runtime_dir().join("runtime.json")
}

fn zip_path() -> PathBuf {
    data_dir().join("pet-runtime-download.zip")
}

fn read_installed_version() -> Option<String> {
    let text = fs::read_to_string(version_file()).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    value
        .get("version")
        .and_then(|v| v.as_str())
        .map(|v| v.to_string())
}

fn emit_progress(app: &AppHandle, stage: &str, downloaded: u64, total: u64) {
    let percent = if total == 0 {
        0.0
    } else {
        (downloaded as f64 / total as f64 * 100.0).min(100.0)
    };
    let _ = app.emit(
        PROGRESS_EVENT,
        PetRuntimeProgress {
            stage: stage.to_string(),
            downloaded,
            total,
            percent,
        },
    );
}

/// 旧版安装包把运行时放在安装目录，这里通过资源目录判断，避免误报“未安装”
fn bundled_runtime_exists(app: &AppHandle) -> bool {
    app.path()
        .resource_dir()
        .map(|dir| dir.join("pet-runtime").join("FatFishPet.exe").is_file())
        .unwrap_or(false)
}

#[tauri::command]
pub async fn pet_runtime_install_state(app: AppHandle) -> PetRuntimeInstallState {
    let local_exe = runtime_exe();
    let (installed, source, path) = if local_exe.is_file() {
        (true, "local", local_exe.clone())
    } else if bundled_runtime_exists(&app) {
        let dir = app
            .path()
            .resource_dir()
            .map(|d| d.join("pet-runtime").join("FatFishPet.exe"))
            .unwrap_or(local_exe.clone());
        (true, "bundled", dir)
    } else {
        (false, "missing", local_exe.clone())
    };

    let manifest = fetch_manifest().await;
    let installed_version = if installed {
        read_installed_version().or_else(|| Some(manifest.version.clone()))
    } else {
        None
    };
    let update_available = installed
        && installed_version
            .as_deref()
            .map(|current| version_is_newer(&manifest.version, current))
            .unwrap_or(false);

    PetRuntimeInstallState {
        installed,
        source: source.to_string(),
        version: installed_version,
        path: path.to_string_lossy().into_owned(),
        download_url: manifest.url.clone(),
        archive_size: manifest.size,
        latest_version: manifest.version,
        update_available,
    }
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| format!("无法读取下载文件: {}", e))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1024 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("读取下载文件失败: {}", e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

/// 解压运行时 zip；条目分隔符可能是 `\` 或 `/`，目录条目按结尾分隔符识别。
fn extract_runtime_zip(zip_file: &Path, target: &Path) -> Result<(), String> {
    let file = fs::File::open(zip_file).map_err(|e| format!("无法打开运行时压缩包: {}", e))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("无法读取运行时压缩包: {}", e))?;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("读取运行时文件失败: {}", e))?;
        let name = entry.name().replace('\\', "/");
        if name.is_empty() {
            continue;
        }
        let outpath = target.join(&name);
        if name.ends_with('/') || entry.is_dir() {
            fs::create_dir_all(&outpath)
                .map_err(|e| format!("无法创建目录 {}: {}", outpath.display(), e))?;
            continue;
        }
        if let Some(parent) = outpath.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("无法创建目录 {}: {}", parent.display(), e))?;
        }
        let mut out = fs::File::create(&outpath)
            .map_err(|e| format!("无法创建文件 {}: {}", outpath.display(), e))?;
        std::io::copy(&mut entry, &mut out)
            .map_err(|e| format!("写入文件失败 {}: {}", outpath.display(), e))?;
    }
    Ok(())
}

/// 更新/重装前先结束正在运行的桌宠，避免 FatFishPet.exe 及其 DLL 被占用导致解压失败。
async fn stop_runtime_for_install() {
    let _ = crate::pet::runtime::stop();

    // 兜底：结束非本进程托管、但仍在运行的运行时（旧版或手动启动）
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        for image in ["FatFishPet.exe", "BigBlueFish.exe"] {
            let mut command = std::process::Command::new("taskkill");
            command
                .args(["/IM", image, "/T", "/F"])
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .creation_flags(CREATE_NO_WINDOW);
            let _ = command.status();
        }
    }

    // 等待进程退出、exe 文件句柄释放
    for _ in 0..20 {
        tokio::time::sleep(Duration::from_millis(300)).await;
        if !runtime_exe().exists() {
            break;
        }
        if fs::OpenOptions::new().write(true).open(runtime_exe()).is_ok() {
            break;
        }
    }
}

async fn install_from_zip(app: &AppHandle, zip_file: &Path, version: &str) -> Result<(), String> {
    let target = runtime_dir();

    emit_progress(app, "extracting", 0, 0);
    stop_runtime_for_install().await;

    fs::create_dir_all(&target).map_err(|e| format!("无法创建运行时目录: {}", e))?;

    // 进程退出后文件句柄可能还会短暂占用，解压失败时等待重试
    let mut last_error = String::new();
    let mut extracted = false;
    for attempt in 0..12 {
        match extract_runtime_zip(zip_file, &target) {
            Ok(()) => {
                extracted = true;
                break;
            }
            Err(error) => {
                last_error = error;
                if attempt < 11 {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                }
            }
        }
    }
    if !extracted {
        return Err(last_error);
    }

    if !runtime_exe().is_file() {
        return Err("运行时压缩包不完整：缺少 FatFishPet.exe".to_string());
    }

    // 从旧版 BigBlueFish 运行时升级上来的，清掉旧程序文件（保留 data 目录）
    remove_legacy_runtime_files();

    let marker = serde_json::json!({
        "version": version,
        "installedAt": chrono_like_now(),
    });
    fs::write(
        version_file(),
        serde_json::to_vec_pretty(&marker).unwrap_or_default(),
    )
    .map_err(|e| format!("写入运行时版本信息失败: {}", e))?;

    emit_progress(app, "done", 1, 1);
    Ok(())
}

/// 清掉旧版运行时的文件，只保留 data（桌宠的数据和设置）。
fn remove_legacy_runtime_files() {
    let dir = runtime_dir();
    let Ok(entries) = fs::read_dir(&dir) else {
        return;
    };
    for entry in entries.flatten() {
        if entry.file_name().to_string_lossy() == "data" {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            let _ = fs::remove_dir_all(&path);
        } else {
            let _ = fs::remove_file(&path);
        }
    }
}

fn chrono_like_now() -> String {
    // 只用于记录安装时间，格式固定即可，不引入额外依赖
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("unix:{}", secs)
}

#[tauri::command]
pub async fn pet_runtime_download(app: AppHandle) -> Result<(), String> {
    if DOWNLOADING.swap(true, Ordering::SeqCst) {
        return Err("运行时正在下载中".to_string());
    }
    CANCEL.store(false, Ordering::SeqCst);

    let result = download_and_install(&app).await;
    DOWNLOADING.store(false, Ordering::SeqCst);

    if result.is_err() {
        let _ = app.emit(
            PROGRESS_EVENT,
            PetRuntimeProgress {
                stage: "error".to_string(),
                downloaded: 0,
                total: 0,
                percent: 0.0,
            },
        );
    }
    result
}

/// 带断点续传的单文件下载；`base`/`total` 用于把当前文件进度映射到整体进度。
async fn download_to_file(
    app: &AppHandle,
    client: &reqwest::Client,
    url: &str,
    path: &Path,
    expected: u64,
    base: u64,
    total: u64,
) -> Result<(), String> {
    let mut existing = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    if existing > expected {
        let _ = fs::remove_file(path);
        existing = 0;
    }

    let mut request = client.get(url);
    if existing > 0 {
        request = request.header("Range", format!("bytes={}-", existing));
    }
    let mut response = request
        .send()
        .await
        .map_err(|e| format!("下载请求失败: {}", e))?;

    if existing > 0 && response.status() != reqwest::StatusCode::PARTIAL_CONTENT {
        // 服务器不支持断点续传，从头开始
        existing = 0;
        response = client
            .get(url)
            .send()
            .await
            .map_err(|e| format!("下载请求失败: {}", e))?;
    }
    if !response.status().is_success() {
        return Err(format!("下载失败，HTTP {}", response.status()));
    }

    let mut file = fs::OpenOptions::new()
        .create(true)
        .write(true)
        .read(true)
        .open(path)
        .map_err(|e| format!("无法写入下载文件: {}", e))?;
    if existing == 0 {
        file.set_len(0).map_err(|e| format!("无法重置下载文件: {}", e))?;
        file.seek(SeekFrom::Start(0))
            .map_err(|e| format!("无法定位下载文件: {}", e))?;
    } else {
        file.seek(SeekFrom::Start(existing))
            .map_err(|e| format!("无法续传下载文件: {}", e))?;
    }

    let mut downloaded = existing;
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    emit_progress(app, "downloading", base + downloaded, total);

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("下载中断: {}", e))?
    {
        if CANCEL.load(Ordering::SeqCst) {
            return Err("已取消下载".to_string());
        }
        file.write_all(&chunk)
            .map_err(|e| format!("写入下载文件失败: {}", e))?;
        downloaded += chunk.len() as u64;
        if last_emit.elapsed() >= Duration::from_millis(400) {
            emit_progress(app, "downloading", base + downloaded, total);
            last_emit = Instant::now();
        }
    }
    file.sync_all().ok();
    drop(file);

    if downloaded != expected {
        return Err(format!(
            "下载不完整（{}/{} 字节），可重新点击下载从断点继续",
            downloaded, expected
        ));
    }
    Ok(())
}

/// 按测速结果依次尝试单文件镜像，成功即返回
async fn try_single_sources(
    app: &AppHandle,
    client: &reqwest::Client,
    urls: &[String],
    zip_file: &Path,
    total: u64,
) -> Result<(), String> {
    if urls.is_empty() {
        return Err("清单没有可用的下载地址".to_string());
    }
    let ranked = crate::downloader::rank_mirrors(client, urls).await;
    let candidates = if ranked.is_empty() {
        urls.to_vec()
    } else {
        ranked
    };
    let mut last_error = String::new();
    for url in candidates {
        if CANCEL.load(Ordering::SeqCst) {
            return Err("已取消下载".to_string());
        }
        match download_to_file(app, client, &url, zip_file, total, 0, total).await {
            Ok(()) => return Ok(()),
            Err(error) => last_error = error,
        }
    }
    Err(last_error)
}

/// Gitee 单附件上限 100MB，运行时按分卷下载后拼接为完整 zip
async fn download_parts(
    app: &AppHandle,
    client: &reqwest::Client,
    manifest: &RuntimeManifest,
    zip_file: &Path,
) -> Result<(), String> {
    let _ = fs::remove_file(zip_file);
    let mut assembled = fs::File::create(zip_file).map_err(|e| format!("无法创建下载文件: {}", e))?;
    let mut base = 0u64;

    for (index, part) in manifest.parts.iter().enumerate() {
        if CANCEL.load(Ordering::SeqCst) {
            return Err("已取消下载".to_string());
        }
        let part_path = data_dir().join(format!("pet-runtime-part-{:02}.bin", index + 1));
        let ranked = crate::downloader::rank_mirrors(client, &part.urls).await;
        let candidates = if ranked.is_empty() {
            part.urls.clone()
        } else {
            ranked
        };
        let mut part_error = String::new();
        let mut part_done = false;
        for url in candidates {
            match download_to_file(app, client, &url, &part_path, part.size, base, manifest.size).await {
                Ok(()) => {
                    part_done = true;
                    break;
                }
                Err(error) => part_error = error,
            }
        }
        if !part_done {
            return Err(if part_error.is_empty() {
                format!("第 {} 个分卷下载失败", index + 1)
            } else {
                part_error
            });
        }

        let mut input = fs::File::open(&part_path).map_err(|e| format!("读取分卷失败: {}", e))?;
        std::io::copy(&mut input, &mut assembled).map_err(|e| format!("拼接分卷失败: {}", e))?;
        drop(input);
        let _ = fs::remove_file(&part_path);
        base += part.size;
    }
    assembled.sync_all().ok();
    Ok(())
}

async fn download_and_install(app: &AppHandle) -> Result<(), String> {
    let manifest = fetch_manifest().await;
    let dir = data_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建数据目录: {}", e))?;
    let zip_file = zip_path();

    let client = reqwest::Client::builder()
        .user_agent(format!("FatFish/{}", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(30))
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|e| format!("无法创建下载客户端: {}", e))?;

    // 先走单文件镜像（AtomGit / GitHub）测速下载，全失败再退回 Gitee 分卷
    let single_error = try_single_sources(app, &client, &manifest.download_urls(), &zip_file, manifest.size)
        .await
        .err();
    if single_error.is_some() {
        if manifest.parts.is_empty() {
            return Err(single_error.unwrap_or_else(|| "下载失败".to_string()));
        }
        download_parts(app, &client, &manifest, &zip_file).await?;
    }

    let size = fs::metadata(&zip_file).map(|m| m.len()).unwrap_or(0);
    if size != manifest.size {
        return Err(format!("下载文件大小异常（{}/{} 字节）", size, manifest.size));
    }

    emit_progress(app, "verifying", manifest.size, manifest.size);
    let digest = sha256_file(&zip_file)?;
    if !digest.eq_ignore_ascii_case(&manifest.sha256) {
        let _ = fs::remove_file(&zip_file);
        return Err("运行时校验失败，文件已删除，请重新下载".to_string());
    }

    install_from_zip(app, &zip_file, &manifest.version).await?;
    let _ = fs::remove_file(&zip_file);
    Ok(())
}

#[tauri::command]
pub fn pet_runtime_download_cancel() {
    CANCEL.store(true, Ordering::SeqCst);
}

/// 切换已下载的本地模型：写运行时目录下的 data/model-selection.json。
/// 运行时启动时按该文件解析模型路径，因此切换后由前端负责重启运行时。
/// 返回 false 表示目标模型文件尚未下载（调用方可忽略，继续走下载流程）。
#[tauri::command]
pub fn pet_model_select(source_id: String, file_name: String, sha256: String) -> Result<bool, String> {
    let name = file_name.trim();
    if name.is_empty()
        || name.contains('/')
        || name.contains('\\')
        || !name.to_ascii_lowercase().ends_with(".gguf")
    {
        return Err("模型文件名无效".to_string());
    }

    let data_dir = runtime_dir().join("data");
    let target = data_dir.join("models").join(name);
    if !target.is_file() {
        return Ok(false);
    }

    #[derive(serde::Serialize)]
    struct Selection<'a> {
        #[serde(rename = "Source")]
        source: &'a str,
        #[serde(rename = "FileName")]
        file_name: &'a str,
        #[serde(rename = "Sha256")]
        sha256: &'a str,
    }

    let selection = Selection {
        source: source_id.trim(),
        file_name: name,
        sha256: sha256.trim(),
    };
    fs::create_dir_all(&data_dir).map_err(|e| format!("无法创建模型目录: {}", e))?;
    let path = data_dir.join("model-selection.json");
    let temporary = data_dir.join("model-selection.json.tmp");
    let payload = serde_json::to_vec(&selection).map_err(|e| e.to_string())?;
    fs::write(&temporary, payload).map_err(|e| format!("写入模型选择失败: {}", e))?;
    fs::rename(&temporary, &path).map_err(|e| format!("保存模型选择失败: {}", e))?;
    Ok(true)
}

/// 已安装运行时的版本号：只读本地 runtime.json，不发网络请求，
/// 供桌宠卡片/设置页显示（运行时报的 appVersion 可能落后于实际安装包版本）。
#[tauri::command]
pub fn pet_runtime_installed_version() -> Option<String> {
    read_installed_version()
}

#[tauri::command]
pub async fn pet_runtime_import_zip(app: AppHandle, path: String) -> Result<(), String> {
    let file = PathBuf::from(&path);
    if !file.is_file() {
        return Err("找不到所选的运行时压缩包".to_string());
    }
    let manifest = fetch_manifest().await;
    install_from_zip(&app, &file, &manifest.version).await
}

/// 卸载运行时：先停止桌宠进程，再删除程序文件；data 目录（API Key、记忆、设置）保留。
#[tauri::command]
pub async fn pet_runtime_uninstall() -> Result<(), String> {
    // 先停止桌宠并等待文件句柄释放，否则删除会因文件占用失败
    stop_runtime_for_install().await;
    for _ in 0..10 {
        tokio::time::sleep(Duration::from_millis(300)).await;
        if !runtime_exe().exists() {
            break;
        }
        remove_legacy_runtime_files();
        if !runtime_exe().exists() {
            let _ = fs::remove_file(zip_path());
            return Ok(());
        }
    }

    remove_legacy_runtime_files();
    let _ = fs::remove_file(zip_path());
    Ok(())
}
