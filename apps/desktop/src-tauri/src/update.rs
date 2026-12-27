use crate::{
    api::{endpoint, read_limited},
    session::{Bridge, CHANGED, NETWORK, UNPAIRED},
    version_code, Result,
};
use reqwest::{Response, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{BufReader, Read, Seek, Write},
    path::{Path, PathBuf},
    process::Command,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};

#[cfg(test)]
mod tests;

const PUBLISHER: &str = "https://workbench.knotcloud.me/persona-api/";
const UNTRUSTED: &str = "当前配对地址不支持安装更新，请使用官方 HTTPS 网关";
const INVALID: &str = "Windows 更新清单无效";
const RECHECK: &str = "更新信息已变更，请重新检查并确认";
const BUSY: &str = "另一个更新操作正在进行";
const FILE_ERROR: &str = "无法安全写入更新缓存，请检查磁盘空间和目录权限";
const MISMATCH: &str = "更新包长度、版本或 SHA-256 校验失败";
const CANCELLED: &str = "已取消启动安装程序";
const MAX_SIZE: u64 = 512 * 1024 * 1024;

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    version: String,
    version_code: u64,
    file_name: String,
    size_bytes: u64,
    sha256: String,
    changelog: String,
    published_at: String,
}

#[derive(Serialize)]
pub struct Check {
    available: bool,
    #[serde(flatten)]
    release: Option<Release>,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<&'static str>,
}

pub fn cleanup(dir: &Path) {
    let Ok(meta) = dir.symlink_metadata() else {
        return;
    };
    if !meta.is_dir() {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return;
        } // reparse point
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if entry.file_type().is_ok_and(|t| t.is_file())
            && safe_name(name.strip_suffix(".part").unwrap_or(name))
        {
            let _ = fs::remove_file(entry.path());
        }
    }
}

fn safe_name(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".exe") else {
        return false;
    };
    if name.len() > 128
        || stem.is_empty()
        || stem.starts_with('.')
        || stem.contains("..")
        || stem.ends_with('.')
        || !stem
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
    {
        return false;
    }
    let first = stem
        .split('.')
        .next()
        .unwrap_or_default()
        .to_ascii_uppercase();
    !matches!(first.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        && !matches!(
            first.as_bytes(),
            [b'C', b'O', b'M', b'0'..=b'9'] | [b'L', b'P', b'T', b'0'..=b'9']
        )
}

fn parse_release(value: Value, local: u64) -> Result<Option<Release>> {
    if value["platform"] != "windows" {
        return Err(INVALID);
    }
    if value["available"] == false {
        return Ok(None);
    }
    if value["available"] != true || value["appName"] != "today" {
        return Err(INVALID);
    }
    let release: Release = serde_json::from_value(value).map_err(|_| INVALID)?;
    if version_code(&release.version)? != release.version_code
        || !(1..=MAX_SIZE).contains(&release.size_bytes)
        || !safe_name(&release.file_name)
        || release.sha256.len() != 64
        || !release
            .sha256
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        || release.changelog.encode_utf16().count() > 2000
        || release.published_at.is_empty()
    {
        return Err(INVALID);
    }
    Ok((release.version_code > local).then_some(release))
}

async fn latest(bridge: &Bridge, generation: u64, local: u64) -> Result<Option<Release>> {
    let mut reply = bridge
        .authorized(generation, |client, base| {
            Ok(client
                .get(endpoint(base, "/api/mobile/v1/releases/latest")?)
                .query(&[("platform", "windows")]))
        })
        .await?;
    match reply.response.status() {
        StatusCode::OK => (),
        StatusCode::UNAUTHORIZED => return Err(UNPAIRED),
        _ => return Err("无法获取 Windows 更新清单"),
    }
    let bytes = read_limited(&mut reply.response, 64 * 1024).await?;
    let value: Value = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    if reply.echoed(&value.to_string()) {
        return Err(INVALID);
    }
    parse_release(value, local)
}

pub async fn check(bridge: &Bridge, local: u64) -> Result<Check> {
    let generation = bridge.generation();
    let _guard = bridge.updating.try_lock().map_err(|_| BUSY)?;
    bridge
        .current(generation, |s| {
            s.offer = None;
            Ok(())
        })
        .await?;
    let release = latest(bridge, generation, local).await?;
    bridge
        .current(generation, |s| {
            if s.base() != PUBLISHER {
                return Ok(Check {
                    available: false,
                    release: None,
                    message: Some(UNTRUSTED),
                });
            }
            s.offer = release.clone();
            Ok(Check {
                available: release.is_some(),
                release,
                message: None,
            })
        })
        .await
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    phase: &'static str,
    received_bytes: u64,
    total_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<&'static str>,
}

impl Progress {
    fn emit(&mut self, app: &AppHandle, phase: &'static str) {
        self.phase = phase;
        let _ = app.emit_to("main", "desktop-update-progress", &*self);
    }
}

struct Pending(PathBuf);
impl Drop for Pending {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn verify_installer(path: &Path, release: &Release) -> Result<File> {
    let mut options = File::options();
    options.read(true);
    // Keep a read-only sharing handle until CreateProcess, excluding writers and replacement.
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1); // FILE_SHARE_READ
    }
    let mut file = options.open(path).map_err(|_| FILE_ERROR)?;
    if file.metadata().map_err(|_| FILE_ERROR)?.len() != release.size_bytes {
        return Err(MISMATCH);
    }
    let mut hash = Sha256::new();
    let length = std::io::copy(&mut file, &mut hash).map_err(|_| FILE_ERROR)?;
    if length != release.size_bytes || format!("{:x}", hash.finalize()) != release.sha256 {
        return Err(MISMATCH);
    }

    // NSIS exehead reads firstheader on a 512-byte boundary (fileform.h).
    // This is a format check only. Publisher trust comes from the pinned HTTPS base.
    file.rewind().map_err(|_| FILE_ERROR)?;
    let mut reader = BufReader::new(&file);
    let mut block = [0u8; 512];
    let bad_format = "安装包不是有效的 NSIS 安装程序";
    reader.read_exact(&mut block).map_err(|_| bad_format)?;
    if &block[..2] != b"MZ" {
        return Err(bad_format);
    }
    while reader.read_exact(&mut block).is_ok() {
        let flags = u32::from_le_bytes(block[..4].try_into().unwrap());
        if flags & !14 == 0 && &block[4..20] == b"\xef\xbe\xad\xdeNullsoftInst" {
            return Ok(file);
        }
    }
    Err(bad_format)
}

async fn download(
    mut response: Response,
    dir: &Path,
    release: &Release,
    mut report: impl FnMut(u64, &'static str) -> Result<()>,
) -> Result<Pending> {
    if response.status() == StatusCode::UNAUTHORIZED {
        return Err(UNPAIRED);
    }
    if response.status() != StatusCode::OK
        || response
            .content_length()
            .is_some_and(|n| n != release.size_bytes)
        || response
            .headers()
            .get("x-release-version")
            .is_some_and(|v| v != release.version.as_str())
        || response
            .headers()
            .get("x-release-sha256")
            .is_some_and(|v| v != release.sha256.as_str())
    {
        return Err(MISMATCH);
    }
    fs::create_dir_all(dir).map_err(|_| FILE_ERROR)?;
    let meta = fs::symlink_metadata(dir).map_err(|_| FILE_ERROR)?;
    if !meta.is_dir() || meta.is_symlink() {
        return Err(FILE_ERROR);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err(FILE_ERROR);
        } // reparse point
    }
    let part = Pending(dir.join(format!("{}.part", release.file_name)));
    let _ = fs::remove_file(&part.0);
    let mut file = File::create_new(&part.0).map_err(|_| FILE_ERROR)?;
    let mut hash = Sha256::new();
    let mut received = 0;
    report(0, "downloading")?;
    while let Some(chunk) = response.chunk().await.map_err(|_| NETWORK)? {
        received += chunk.len() as u64;
        if received > release.size_bytes {
            return Err(MISMATCH);
        }
        file.write_all(&chunk).map_err(|_| FILE_ERROR)?;
        hash.update(&chunk);
        report(received, "downloading")?;
    }
    report(received, "verifying")?;
    if received != release.size_bytes || format!("{:x}", hash.finalize()) != release.sha256 {
        return Err(MISMATCH);
    }
    file.sync_all().map_err(|_| FILE_ERROR)?;
    Ok(part)
}

fn launch(part: Pending, release: &Release, spawn: impl FnOnce(&Path) -> Result<()>) -> Result<()> {
    let exe_path = part.0.with_file_name(&release.file_name);
    fs::rename(&part.0, &exe_path).map_err(|_| FILE_ERROR)?;
    let result = verify_installer(&exe_path, release).and_then(|_guard| spawn(&exe_path));
    if result.is_err() {
        let _ = fs::remove_file(exe_path);
    }
    result
}

async fn run_install(
    app: &AppHandle,
    bridge: &Bridge,
    local: u64,
    progress: &mut Progress,
) -> Result<()> {
    let generation = bridge.generation();
    let expected = bridge
        .current(generation, |s| {
            if s.base() != PUBLISHER {
                return Err(UNTRUSTED);
            }
            s.offer.take().ok_or(RECHECK)
        })
        .await?;
    progress.total_bytes = expected.size_bytes;
    if latest(bridge, generation, local).await?.as_ref() != Some(&expected) {
        return Err(RECHECK);
    }
    let reply = bridge
        .authorized(generation, |client, base| {
            if base != PUBLISHER {
                return Err(UNTRUSTED);
            }
            Ok(client
                .get(endpoint(base, "/api/mobile/v1/releases/windows/download")?)
                .timeout(Duration::from_secs(15 * 60)))
        })
        .await?;
    let mut last = Instant::now();
    let part = download(
        reply.response,
        &bridge.updates,
        &expected,
        |received, phase| {
            bridge.ensure_current(generation)?;
            progress.received_bytes = received;
            if received == 0 || phase == "verifying" || last.elapsed() >= Duration::from_millis(100)
            {
                progress.emit(app, phase);
                last = Instant::now();
            }
            Ok(())
        },
    )
    .await?;
    bridge
        .current(generation, |s| {
            if s.base() != PUBLISHER {
                return Err(UNTRUSTED);
            }
            launch(part, &expected, |exe_path| {
                Command::new(exe_path)
                    .spawn()
                    .map(|_| ())
                    .map_err(|e| match e.raw_os_error() {
                        Some(1223) => CANCELLED,
                        Some(740) => "启动安装需要提升权限，请检查 Windows 权限设置",
                        _ => "无法启动安装程序，请重新检查更新后重试",
                    })
            })
        })
        .await
}

pub async fn install(app: &AppHandle, bridge: &Bridge, local: u64) -> Result<()> {
    let _guard = bridge.updating.try_lock().map_err(|_| BUSY)?;
    let mut progress = Progress {
        phase: "downloading",
        received_bytes: 0,
        total_bytes: 0,
        message: None,
    };
    if let Err(error) = run_install(app, bridge, local, &mut progress).await {
        progress.message = Some(error);
        progress.emit(
            app,
            if matches!(error, CANCELLED | CHANGED) {
                "cancelled"
            } else {
                "error"
            },
        );
        return Err(error);
    }
    progress.emit(app, "installing");
    tokio::time::sleep(Duration::from_millis(600)).await;
    crate::tray::shutdown_app(app);
    Ok(())
}
