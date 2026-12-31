use crate::{api, Bridge, Result};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::VecDeque;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    pub delivery_key: String,
    pub title: String,
    #[serde(default)]
    pub body: String,
    pub target_route: String,
    #[serde(default)]
    muted: bool,
    #[serde(default)]
    status: String,
}

impl Reminder {
    pub fn route(&self) -> Option<&str> {
        match self.target_route.as_str() {
            r @ ("/" | "/calendar" | "/plan?tab=actions" | "/study" | "/plan?tab=projects") => {
                Some(r)
            }
            _ => None,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Projection {
    pub unread_count: u32,
    muted: bool,
    due: Vec<Reminder>,
}

impl Projection {
    pub fn active(self) -> VecDeque<Reminder> {
        if self.muted {
            return VecDeque::new();
        }
        self.due
            .into_iter()
            .filter(|r| {
                !r.muted
                    && !r.delivery_key.is_empty()
                    && matches!(r.status.as_str(), "" | "active" | "snoozed")
                    && r.route().is_some()
            })
            .take(100)
            .collect()
    }
}

pub fn digest(owner: &str, key: &str) -> String {
    format!("{:x}", Sha256::digest(format!("{owner}\0{key}")))
}

#[derive(Default, serde::Serialize, Deserialize)]
pub struct Delivered(VecDeque<String>);
impl Delivered {
    pub fn contains(&self, key: &str) -> bool {
        self.0.iter().any(|s| s == key)
    }
    pub fn record(&mut self, key: String) {
        if !self.contains(&key) {
            self.0.push_back(key);
        }
        while self.0.len() > 512 {
            self.0.pop_front();
        }
    }
}

pub async fn fetch(bridge: &Bridge) -> Result<Option<Projection>> {
    let response = api::request(
        bridge,
        "GET",
        "/api/mobile/v1/reminders",
        Some(api::Query::from([("windowHours".into(), 24.into())])),
        None,
        None,
    )
    .await?;
    match response.status {
        200 => serde_json::from_str(&response.body_text)
            .map(Some)
            .map_err(|_| "提醒响应无效"),
        404 => Ok(None),
        _ => Err("提醒同步失败"),
    }
}

#[cfg(windows)]
pub fn start(app: tauri::AppHandle) {
    use crate::native::Native;
    use tauri::{Emitter, Manager};
    tauri::async_runtime::spawn(async move {
        let bridge = app.state::<Bridge>();
        let native = app.state::<Native>();
        loop {
            let generation = bridge.generation();
            if bridge.is_paired() {
                if let Ok(result) = fetch(&bridge).await {
                    let _ = bridge
                        .current(generation, |session| {
                            let (base, device) = session.identity();
                            let owner = digest(base, device);
                            let due = if let Some(projection) = result {
                                let _ = app.emit(
                                    "desktop-reminders-updated",
                                    serde_json::json!({"unreadCount": projection.unread_count}),
                                );
                                projection.active()
                            } else {
                                VecDeque::new()
                            };
                            native.project(generation, owner, due);
                            Ok(())
                        })
                        .await;
                }
            }
            // Coalesce writes and session changes without overlapping GETs.
            let _ = tokio::time::timeout(
                std::time::Duration::from_secs(60),
                bridge.reminders_changed.notified(),
            )
            .await;
            if native.quitting.load(std::sync::atomic::Ordering::Acquire) {
                return;
            }
        }
    });
}
