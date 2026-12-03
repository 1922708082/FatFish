//! 桌宠运行时下载与安装。
//!
//! 运行时（约 510 MB）不再打进安装包，改为首次使用时从 GitHub Release 下载，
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

/// 运行时版本清单：旧版软件也能通过它发现并单独更新运行时，
/// 更新运行时只需改仓库根目录的 pet-runtime.json，无需重新发版。
const MANIFEST_URL: &str =
    "https://raw.githubusercontent.com/1922708082/FatFish/main/pet-runtime.json";

/// 清单拉取失败时的兜底（与 v0.0.6 Release 的资产一致）
const FALLBACK_RUNTIME_VERSION: &str = "1.1.6";
const FALLBACK_RUNTIME_ZIP_URL: &str =
    "https://github.com/1922708082/FatFish/releases/download/v0.0.6/pet-runtime-v1.1.6-win-x64.zip";
const FALLBACK_RUNTIME_ZIP_SHA256: &str =
    "425768bd851329884641a5461af44455d8914914216ba84d5511c4250150ce35";
const FALLBACK_RUNTIME_ZIP_SIZE: u64 = 566_869_644;

const MANIFEST_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Deserialize)]
struct RuntimeManifest {
    version: String,
    url: String,
    sha256: String,
    size: u64,
}

impl RuntimeManifest {
    fn fallback() -> Self {
        Self {
            version: FALLBACK_RUNTIME_VERSION.to_string(),
            url: FALLBACK_RUNTIME_ZIP_URL.to_string(),
            sha256: FALLBACK_RUNTIME_ZIP_SHA256.to_string(),
            size: FALLBACK_RUNTIME_ZIP_SIZE,
        }
    }

    fn is_valid(&self) -> bool {
        self.version.trim().len() >= 3
            && self.url.starts_with("https://")
            && self.sha256.len() == 64
            && self.size > 0
    }
}

/// 拉取运行时清单；网络失败或格式异常时回退到内置版本，不阻塞界面。
async fn fetch_manifest() -> RuntimeManifest {
    let fallback = RuntimeManifest::fallback();
    let client = match reqwest::Client::builder().timeout(MANIFEST_TIMEOUT).build() {
        Ok(client) => client,
        Err(_) => return fallback,
    };
    let response = match client.get(MANIFEST_URL).send().await {
        Ok(response) => response,
        Err(_) => return fallback,
    };
    if !response.status().is_success() {
        return fallback;
    }
    match response.json::<RuntimeManifest>().await {
        Ok(manifest) if manifest.is_valid() => manifest,
        _ => fallback,
    }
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
    runtime_dir().join("BigBlueFish.exe")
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
        .map(|dir| dir.join("pet-runtime").join("BigBlueFish.exe").is_file())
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
            .map(|d| d.join("pet-runtime").join("BigBlueFish.exe"))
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

/// 更新/重装前先结束正在运行的桌宠，避免 BigBlueFish.exe 及其 DLL 被占用导致解压失败。
async fn stop_runtime_for_install() {
    let _ = crate::pet::runtime::stop();

    // 兜底：结束非本进程托管、但仍在运行的运行时（旧版本或手动启动）
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut command = std::process::Command::new("taskkill");
        command
            .args(["/IM", "BigBlueFish.exe", "/T", "/F"])
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(CREATE_NO_WINDOW);
        let _ = command.status();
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
        return Err("运行时压缩包不完整：缺少 BigBlueFish.exe".to_string());
    }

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

async fn download_and_install(app: &AppHandle) -> Result<(), String> {
    let manifest = fetch_manifest().await;
    let dir = data_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建数据目录: {}", e))?;
    let zip_file = zip_path();

    let mut existing = fs::metadata(&zip_file).map(|m| m.len()).unwrap_or(0);
    if existing > manifest.size {
        let _ = fs::remove_file(&zip_file);
        existing = 0;
    }

    let client = reqwest::Client::builder()
        .user_agent(format!("FatFish/{}", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(30))
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|e| format!("无法创建下载客户端: {}", e))?;

    let mut request = client.get(&manifest.url);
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
        if let Ok(resp) = client.get(&manifest.url).send().await {
            response = resp;
        }
    }
    if !response.status().is_success() {
        return Err(format!("下载失败，HTTP {}", response.status()));
    }

    let mut file = fs::OpenOptions::new()
        .create(true)
        .write(true)
        .read(true)
        .open(&zip_file)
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
    let total = manifest.size;
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    emit_progress(app, "downloading", downloaded, total);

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
            emit_progress(app, "downloading", downloaded, total);
            last_emit = Instant::now();
        }
    }
    file.sync_all().ok();
    drop(file);

    if downloaded != total {
        return Err(format!(
            "下载不完整（{}/{} 字节），可重新点击下载从断点继续",
            downloaded, total
        ));
    }

    emit_progress(app, "verifying", total, total);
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

#[tauri::command]
pub async fn pet_runtime_import_zip(app: AppHandle, path: String) -> Result<(), String> {
    let file = PathBuf::from(&path);
    if !file.is_file() {
        return Err("找不到所选的运行时压缩包".to_string());
    }
    let manifest = fetch_manifest().await;
    install_from_zip(&app, &file, &manifest.version).await
}

/// 卸载运行时：先停止桌宠进程，再删除用户目录下的运行时与未完成的下载包
#[tauri::command]
pub async fn pet_runtime_uninstall() -> Result<(), String> {
    // 先停止桌宠并等待文件句柄释放，否则删除会因文件占用失败
    stop_runtime_for_install().await;
    for _ in 0..10 {
        tokio::time::sleep(Duration::from_millis(300)).await;
        if !runtime_exe().exists() {
            break;
        }
        if fs::remove_dir_all(runtime_dir()).is_ok() {
            let _ = fs::remove_file(zip_path());
            return Ok(());
        }
    }

    if runtime_dir().exists() {
        fs::remove_dir_all(runtime_dir())
            .map_err(|e| format!("删除运行时失败：{}", e))?;
    }
    let _ = fs::remove_file(zip_path());
    Ok(())
}
