//! One local-only command, registered by the desktop host. See README.md.
mod client;

use crate::{bundled_page, session::Bridge, Result};
pub use client::{Action, WeRead};
use serde_json::Value;

#[tauri::command]
pub async fn desktop_weread(
    window: tauri::WebviewWindow,
    bridge: tauri::State<'_, Bridge>,
    action: Action,
) -> Result<Value> {
    if !cfg!(windows)
        || window.label() != "main"
        || !window.url().is_ok_and(|url| bundled_page(&url))
    {
        return Err("disabled");
    }
    if matches!(action, Action::Close {} | Action::Clear {}) {
        return bridge.weread.run(action).await;
    }

    let generation = bridge.generation();
    if !bridge.is_paired() {
        bridge.weread.clear();
        return Err("disabled");
    }
    let result = bridge.weread.run(action).await;
    bridge.current(generation, |_| Ok(())).await.map_err(|_| {
        bridge.weread.clear();
        "disabled"
    })?;
    result
}
