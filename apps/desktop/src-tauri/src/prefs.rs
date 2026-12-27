use crate::Result;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{fs, io::Write, path::Path};

pub const DEFAULT: &str = "Alt+Space";
const CHAIN: [&str; 3] = [DEFAULT, "Ctrl+Shift+T", "Alt+Shift+Space"];
const INVALID: &str = "请输入组合键，例如 Ctrl+Shift+K";
pub const CONFLICT: &str = "快捷键已被占用，请选择其他组合键";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preferences {
    pub close_to_tray: bool,
    pub summon_hotkey: Option<String>,
    pub summon_hotkey_customized: bool,
    pub quick_capture_hotkey: Option<String>,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            summon_hotkey: Some(DEFAULT.into()),
            summon_hotkey_customized: false,
            quick_capture_hotkey: None,
        }
    }
}

#[derive(Clone, Serialize)]
pub struct Status {
    pub active: Option<String>,
    pub requested: Option<String>,
    pub status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<&'static str>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    #[serde(flatten)]
    pub prefs: Preferences,
    pub hotkey_status: Status,
    pub quick_capture_hotkey_status: Status,
}

impl Snapshot {
    // The Workspace bridge names global shortcuts explicitly. Keep the
    // persisted schema independent of these IPC aliases.
    pub fn response(&self) -> Result<Value> {
        let mut value = serde_json::to_value(self).map_err(|_| INVALID)?;
        value["globalSummonHotkey"] = value["summonHotkey"].clone();
        value["globalQuickCaptureHotkey"] = value["quickCaptureHotkey"].clone();
        let status = &mut value["hotkeyStatus"];
        status["state"] = status["status"].clone();
        status["registeredHotkey"] = status["active"].clone();
        status["requestedHotkey"] = status["requested"].clone();
        status["fallbackHotkey"] = if status["status"] == "fallback" {
            status["active"].clone()
        } else {
            Value::Null
        };
        Ok(value)
    }
}

// Win32 MOD_ALT/CONTROL/SHIFT/WIN and virtual key codes, independent of host OS.
pub type Key = (u32, u32);
pub fn parse(text: &str) -> Result<Key> {
    let upper = text.to_ascii_uppercase();
    let mut parts = upper.split('+').map(str::trim);
    let key = match parts.next_back().ok_or(INVALID)? {
        "SPACE" => 32,
        "ENTER" => 13,
        "TAB" => 9,
        "DELETE" | "DEL" => 46,
        "ESC" | "ESCAPE" => 27,
        s if s.len() == 1 && s.as_bytes()[0].is_ascii_alphanumeric() => s.as_bytes()[0] as u32,
        s => {
            s.strip_prefix('F')
                .and_then(|f| f.parse::<u32>().ok())
                .filter(|n| (1..=24).contains(n))
                .ok_or(INVALID)?
                + 111
        }
    };
    let mut mods = 0;
    for part in parts {
        let bit = match part {
            "ALT" => 1,
            "CTRL" | "CONTROL" => 2,
            "SHIFT" => 4,
            "WIN" | "META" => 8,
            _ => return Err(INVALID),
        };
        if mods & bit != 0 {
            return Err(INVALID);
        }
        mods |= bit;
    }
    if mods == 0 {
        return Err(INVALID);
    }
    if matches!(key, 123 | 9 | 27)
        || (mods & 1 != 0 && key == 115)
        || (mods & 3 == 3 && key == 46)
        || (mods & 8 != 0 && matches!(key, 76 | 68 | 69 | 82 | 32))
    {
        return Err("系统保留快捷键，请选择其他组合键");
    }
    Ok((mods, key))
}

impl Preferences {
    pub fn patch(&self, patch: Value) -> Result<Self> {
        let mut value = serde_json::to_value(self).map_err(|_| INVALID)?;
        let mut fields = patch.as_object().ok_or(INVALID)?.clone();
        for (wire, local) in [
            ("globalSummonHotkey", "summonHotkey"),
            ("globalQuickCaptureHotkey", "quickCaptureHotkey"),
        ] {
            if let Some(v) = fields.remove(wire) {
                if fields.insert(local.into(), v).is_some() {
                    return Err(INVALID);
                }
            }
        }
        let fields = &fields;
        for (k, v) in fields {
            value[k.as_str()] = v.clone();
        }
        if fields.contains_key("summonHotkey") && !fields.contains_key("summonHotkeyCustomized") {
            value["summonHotkeyCustomized"] = Value::Bool(true);
        }
        let mut next: Self = serde_json::from_value(value).map_err(|_| INVALID)?;
        if !next.summon_hotkey_customized {
            next.summon_hotkey = Some(DEFAULT.into());
        }
        let summon = next.summon_hotkey.as_deref().map(parse).transpose()?;
        if let Some(quick) = &next.quick_capture_hotkey {
            if Some(parse(quick)?) == summon {
                return Err("两个快捷键不能相同");
            }
        }
        Ok(next)
    }

    pub fn load(path: &Path) -> Self {
        fs::read(path)
            .ok()
            .and_then(|s| serde_json::from_slice::<Self>(&s).ok())
            .and_then(|p| p.patch(serde_json::json!({})).ok())
            .unwrap_or_default()
    }
}

pub fn save(path: &Path, value: &impl Serialize) -> Result<()> {
    let tmp = path.with_extension("json.tmp");
    let _ = fs::remove_file(&tmp);
    let write = || -> std::io::Result<()> {
        let mut out = fs::File::create_new(&tmp)?;
        out.write_all(&serde_json::to_vec(value)?)?;
        out.sync_all()?;
        drop(out);
        fs::rename(&tmp, path)
    };
    write().map_err(|_| {
        let _ = fs::remove_file(tmp);
        "无法保存桌面设置"
    })
}

pub fn select(
    requested: Option<&str>,
    automatic: bool,
    mut register: impl FnMut(Key) -> Result<()>,
) -> Status {
    let mut result = Status {
        requested: requested.map(str::to_owned),
        active: None,
        status: "disabled",
        message: None,
    };
    let Some(first) = requested else {
        return result;
    };
    for &candidate in if automatic {
        &CHAIN[..]
    } else {
        std::slice::from_ref(&first)
    } {
        match parse(candidate).and_then(&mut register) {
            Ok(()) => {
                result.active = Some(candidate.into());
                result.status = if first == candidate {
                    "active"
                } else {
                    "fallback"
                };
                result.message = (first != candidate).then_some("默认快捷键不可用，已启用备用键");
                break;
            }
            Err(e) => {
                result.status = "conflict";
                result.message = Some(e);
            }
        }
    }
    result
}
