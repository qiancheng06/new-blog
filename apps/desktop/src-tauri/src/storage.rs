use crate::{api::normalize_base, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::{ErrorKind, Read, Write},
    path::PathBuf,
};

const IO_ERROR: &str = "无法安全保存本地会话，请检查目录权限后重新配对";
const DPAPI_ERROR: &str = "无法使用当前 Windows 用户保护会话";

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub base: String,
    pub device_id: String,
    pub device_name: String,
    pub refresh_token: String,
}

// Encrypt the complete record so the destination cannot be changed independently of the token.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    dpapi: Vec<u8>,
}

pub struct Store {
    file: PathBuf,
    _lock: File,
}

impl Store {
    pub fn open(dir: PathBuf) -> Result<Self> {
        fs::create_dir_all(&dir).map_err(|_| IO_ERROR)?;
        let lock = File::options()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(dir.join("session.lock"))
            .map_err(|_| IO_ERROR)?;
        lock.try_lock()
            .map_err(|_| "会话目录正由另一个 today 实例使用")?;
        let file = dir.join("session.json");
        let _ = fs::remove_file(file.with_extension("json.tmp"));
        Ok(Self { file, _lock: lock })
    }

    pub fn load(&self) -> Option<Saved> {
        const LIMIT: usize = 128 * 1024;
        let mut bytes = Vec::new();
        File::open(&self.file)
            .ok()?
            .take((LIMIT + 1) as u64)
            .read_to_end(&mut bytes)
            .ok()?;
        if bytes.len() > LIMIT {
            return None;
        }
        let envelope: Envelope = serde_json::from_slice(&bytes).ok()?;
        let saved: Saved = serde_json::from_slice(&dpapi(&envelope.dpapi, false).ok()?).ok()?;
        if saved.refresh_token.is_empty()
            || saved.device_id.is_empty()
            || normalize_base(&saved.base).ok()?.as_str() != saved.base
        {
            return None;
        }
        Some(saved)
    }

    pub fn save(&self, saved: &Saved) -> Result<()> {
        let bytes = serde_json::to_vec(saved).map_err(|_| IO_ERROR)?;
        let envelope = Envelope {
            dpapi: dpapi(&bytes, true)?,
        };
        let tmp = self.file.with_extension("json.tmp");
        let write = || -> std::io::Result<()> {
            let mut out = File::create_new(&tmp)?;
            out.write_all(&serde_json::to_vec(&envelope)?)?;
            out.sync_all()?;
            drop(out);
            fs::rename(&tmp, &self.file)
        };
        write().map_err(|_| {
            let _ = fs::remove_file(tmp);
            IO_ERROR
        })
    }

    pub fn clear(&self) -> Result<()> {
        match fs::remove_file(&self.file) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(_) => Err("已清空内存，但删除本地会话失败，请检查目录权限并重试解绑"),
        }
    }
}

#[cfg(not(windows))]
fn dpapi(_: &[u8], _: bool) -> Result<Vec<u8>> {
    Err(DPAPI_ERROR)
}

#[cfg(windows)]
fn dpapi(bytes: &[u8], protect: bool) -> Result<Vec<u8>> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len().try_into().map_err(|_| DPAPI_ERROR)?,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // SAFETY: DPAPI reads the input only during this call and owns the output until
    // copied and released with LocalFree. No machine scope, prompt or description.
    unsafe {
        let ok = if protect {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if output.pbData.is_null() {
            return Err(DPAPI_ERROR);
        }
        let result = if ok != 0 {
            let data = std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize);
            let copy = data.to_vec();
            data.fill(0);
            Ok(copy)
        } else {
            Err(DPAPI_ERROR)
        };
        LocalFree(output.pbData.cast());
        result
    }
}
