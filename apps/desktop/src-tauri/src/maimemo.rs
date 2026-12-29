#[cfg(windows)]
mod dialog;

use crate::{api, session::Bridge, Result};
use serde::Serialize;
use serde_json::{json, Value};
use std::time::Duration;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopMaimemoQuickRefreshResult {
    ok: bool,
    cancelled: bool,
    expires_at: Option<&'static str>,
    test_ok: bool,
    status: &'static str,
    message: &'static str,
}

type Outcome = DesktopMaimemoQuickRefreshResult;

impl Outcome {
    fn failure(status: &'static str, message: &'static str) -> Self {
        Self {
            ok: false,
            cancelled: status == "cancelled",
            expires_at: None,
            test_ok: false,
            status,
            message,
        }
    }

    fn saved(test_ok: bool, refreshed: bool) -> Self {
        let (status, message) = match (test_ok, refreshed) {
            (true, true) => ("ok", "墨墨授权已保存并测通，词汇计划已刷新。"),
            (true, false) => (
                "refresh_failed",
                "墨墨授权已保存并测通，词汇计划未能完整刷新。",
            ),
            (false, true) => (
                "saved_test_failed",
                "墨墨授权已保存，连接测试未通过，词汇计划已刷新。",
            ),
            (false, false) => (
                "saved_test_failed",
                "墨墨授权已保存，连接测试未通过，词汇计划未能完整刷新。",
            ),
        };
        Self {
            ok: true,
            cancelled: false,
            expires_at: None,
            test_ok,
            status,
            message,
        }
    }
}

#[cfg(windows)]
pub async fn quick_refresh(bridge: &Bridge) -> Outcome {
    run(bridge, dialog::prompt).await
}

// The prompt owns confirmation of the exact destination. Never hold the session
// lock during user input or take a fresh generation for any of the three calls.
pub(super) async fn run(
    bridge: &Bridge,
    prompt: impl FnOnce(String) -> Result<Option<String>> + Send + 'static,
) -> Outcome {
    let Ok(_flight) = bridge.maimemo_refresh.try_lock() else {
        return Outcome::failure("busy", "已有墨墨授权更新正在进行。");
    };
    let generation = bridge.generation();
    let Ok(base) = bridge
        .current(generation, |s| Ok(s.base().to_owned()))
        .await
    else {
        return Outcome::failure("unpaired", "请先确认设备配对，再更新墨墨授权。");
    };
    let input = match tauri::async_runtime::spawn_blocking(move || prompt(base)).await {
        Ok(Ok(Some(input))) => input,
        Ok(Ok(None)) => return Outcome::failure("cancelled", "已取消更新。"),
        Ok(Err(reason)) => return Outcome::failure("unavailable", reason),
        Err(_) => return Outcome::failure("unavailable", "无法打开 Windows 授权弹窗。"),
    };
    let key = input.as_str();
    if !(1..=4096).contains(&key.len())
        || !key.bytes().all(|b| b.is_ascii_graphic() && b != b'*')
        || key.eq_ignore_ascii_case("bearer")
    {
        return Outcome::failure(
            "invalid_input",
            "请输入完整的墨墨 Token，不含空格、前缀或掩码。",
        );
    }
    if bridge.ensure_current(generation).is_err() {
        return Outcome::failure("session_changed", "配对已变更，请重新核对服务后更新。");
    }
    if !matches!(request(bridge, generation, Step::Save(key)).await, Ok(true)) {
        return Outcome::failure(
            "save_failed",
            "未能确认墨墨授权已保存，请检查配对和服务配置。",
        );
    }
    drop(input);
    let tested = request(bridge, generation, Step::Test)
        .await
        .unwrap_or(false);
    let refreshed = request(bridge, generation, Step::Refresh)
        .await
        .unwrap_or(false);
    Outcome::saved(tested, refreshed)
}

enum Step<'a> {
    Save(&'a str),
    Test,
    Refresh,
}

// Only reduce responses to success flags. Neither server messages nor credential
// fields can enter the IPC result, even on a malformed response or a 401 retry.
async fn request(bridge: &Bridge, generation: u64, step: Step<'_>) -> Result<bool> {
    let mut reply = bridge
        .authorized(generation, |client, base| {
            let request = match step {
                Step::Save(key) => client
                    .put(api::endpoint(
                        base,
                        "/api/mobile/v1/integrations/maimemo/config",
                    )?)
                    .json(&json!({"apiKey": key})),
                Step::Test => client
                    .post(api::endpoint(
                        base,
                        "/api/mobile/v1/integrations/maimemo/test",
                    )?)
                    .json(&json!({})),
                Step::Refresh => client
                    .get(api::endpoint(base, "/api/mobile/v1/study/vocab-plan")?)
                    .query(&[("refresh", "1")]),
            };
            Ok(request
                .header("Accept", "application/json")
                .timeout(Duration::from_secs(20)))
        })
        .await?;
    if !reply.response.status().is_success() {
        return Ok(false);
    }
    let bytes = api::read_limited(&mut reply.response, 8 * 1024 * 1024).await?;
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| "墨墨响应无效")?;
    bridge.ensure_current(generation)?;
    Ok(match step {
        Step::Save(_) => data["configured"] == true && data["authMode"] == "static_key",
        Step::Test => data["ok"] == true && data["status"] == "ok",
        Step::Refresh => {
            data["todayPlan"]["dataStatus"] == "ok" && data["todayPlan"]["degraded"] == false
        }
    })
}
