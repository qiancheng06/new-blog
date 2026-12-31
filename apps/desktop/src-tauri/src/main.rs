#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod api;
mod article;
#[cfg(windows)]
mod balloons;
mod life_video;
mod maimemo;
#[cfg(windows)]
mod native;
mod prefs;
mod reminders;
mod session;
mod storage;
#[cfg(test)]
mod tests;
mod tray;
mod update;
mod weread;

use api::{ApiResponse, Headers, Query};
use serde::Serialize;
use serde_json::Value;
use session::{Bridge, Status};
use tauri::{webview::NewWindowResponse, AppHandle, Manager, State, Url, WebviewWindowBuilder};

type Result<T> = std::result::Result<T, &'static str>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
    version_code: u64,
    platform: &'static str,
}

fn version_code(version: &str) -> Result<u64> {
    const INVALID: &str = "版本号无效";
    let mut parts = version.split('.');
    let mut number = || {
        let part = parts.next().ok_or(INVALID)?;
        if (part.starts_with('0') && part.len() > 1) || !part.bytes().all(|c| c.is_ascii_digit()) {
            return Err(INVALID);
        }
        part.parse::<u64>().map_err(|_| INVALID)
    };
    let (major, minor, patch) = (number()?, number()?, number()?);
    if parts.next().is_some() || minor >= 100 || patch >= 100 {
        return Err(INVALID);
    }
    major
        .checked_mul(10_000)
        .and_then(|n| n.checked_add(minor * 100 + patch))
        .filter(|&n| n < (1u64 << 53))
        .ok_or(INVALID)
}

#[tauri::command]
fn desktop_get_app_info(app: AppHandle) -> Result<AppInfo> {
    let version = app.package_info().version.to_string();
    Ok(AppInfo {
        version_code: version_code(&version)?,
        version,
        platform: "windows",
    })
}

#[tauri::command]
async fn desktop_session_status(bridge: State<'_, Bridge>) -> Result<Status> {
    Ok(bridge.status().await)
}

#[tauri::command]
async fn desktop_pair(
    bridge: State<'_, Bridge>,
    api_base_url: String,
    pairing_code: String,
    device_name: String,
) -> Result<Status> {
    bridge
        .pair(&api_base_url, &pairing_code, &device_name)
        .await
}

#[tauri::command]
async fn desktop_unpair(bridge: State<'_, Bridge>) -> Result<Value> {
    bridge.unpair().await?;
    Ok(serde_json::json!({"paired": false}))
}

#[tauri::command]
async fn desktop_api_request(
    bridge: State<'_, Bridge>,
    method: String,
    path: String,
    query: Option<Query>,
    headers: Option<Headers>,
    body: Option<Value>,
) -> Result<ApiResponse> {
    let reply = api::request(&bridge, &method, &path, query, headers, body).await?;
    if method != "GET"
        && (path.starts_with("/api/mobile/v1/reminders/")
            || path.starts_with("/api/mobile/v1/todos")
            || path.starts_with("/api/mobile/v1/life/videos"))
        && (200..300).contains(&reply.status)
    {
        bridge.reminders_changed.notify_one();
    }
    Ok(reply)
}

#[tauri::command]
async fn desktop_maimemo_quick_refresh(
    window: tauri::WebviewWindow,
    bridge: State<'_, Bridge>,
) -> Result<maimemo::DesktopMaimemoQuickRefreshResult> {
    if window.label() != "main" || !window.url().is_ok_and(|url| bundled_page(&url)) {
        return Err("仅限 Today 本地主窗口");
    }
    #[cfg(windows)]
    return Ok(maimemo::quick_refresh(&bridge).await);
    #[cfg(not(windows))]
    {
        let _ = bridge;
        Err("仅支持 Windows")
    }
}

#[tauri::command]
async fn desktop_check_update(app: AppHandle, bridge: State<'_, Bridge>) -> Result<update::Check> {
    update::check(&bridge, desktop_get_app_info(app)?.version_code).await
}

#[tauri::command]
async fn desktop_download_and_install_update(
    app: AppHandle,
    bridge: State<'_, Bridge>,
) -> Result<()> {
    let local = desktop_get_app_info(app.clone())?.version_code;
    update::install(&app, &bridge, local).await
}

fn bundled_page(url: &Url) -> bool {
    // Windows' default Tauri protocol. Only HTML routes can become top-level documents.
    url.scheme() == "http"
        && url.host_str() == Some("tauri.localhost")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url
            .path()
            .split('/')
            .all(|s| !s.contains('.') || s.ends_with(".html"))
        && !url.path().contains('%')
}

// WebView2 can issue a speculative GET before NavigationStarting is cancelled.
// Intercept requests as well, leaving only Wry's two local protocol handlers.
#[cfg(windows)]
fn restrict_webview(view: tauri::webview::PlatformWebview) -> windows_core::Result<()> {
    use webview2_com::{
        take_pwstr, Microsoft::Web::WebView2::Win32::COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        NavigationStartingEventHandler, WebResourceRequestedEventHandler,
    };
    use windows_core::{w, PWSTR};

    // SAFETY: with_webview and these WebView2 callbacks run on the owning UI thread.
    // The controller owns the registrations and take_pwstr frees the COM allocation.
    unsafe {
        let webview = view.controller().CoreWebView2()?;
        let environment = view.environment();
        let mut token = 0;
        webview.Settings()?.SetAreHostObjectsAllowed(false)?;
        #[cfg(not(debug_assertions))]
        webview
            .Settings()?
            .SetAreDefaultContextMenusEnabled(false)?;
        webview
            .Settings()?
            .SetAreDefaultScriptDialogsEnabled(false)?;
        webview.add_FrameNavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetCancel(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        webview.AddWebResourceRequestedFilter(w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
        webview.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    let mut uri = PWSTR::null();
                    args.Request()?.Uri(&mut uri)?;
                    let uri = take_pwstr(uri);
                    if !uri.starts_with("http://tauri.localhost/")
                        && !uri.starts_with("http://ipc.localhost/")
                    {
                        let denied = environment.CreateWebResourceResponse(
                            None,
                            403,
                            w!("Forbidden"),
                            w!(""),
                        )?;
                        args.SetResponse(&denied)?;
                    }
                }
                Ok(())
            })),
            &mut token,
        )
    }
}

#[tauri::command]
fn desktop_get_preferences(_app: AppHandle) -> Result<Value> {
    #[cfg(windows)]
    return _app.state::<native::Native>().snapshot().response();
    #[cfg(not(windows))]
    Err("仅支持 Windows")
}

#[tauri::command]
async fn desktop_update_preferences(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<Value> {
    let tauri::ipc::InvokeBody::Json(body) = request.body() else {
        return Err("桌面设置需要 JSON");
    };
    let patch = body.get("patch").unwrap_or(body).clone();
    #[cfg(windows)]
    return app
        .state::<native::Native>()
        .update(patch)
        .await?
        .response();
    #[cfg(not(windows))]
    {
        let _ = (app, patch);
        Err("仅支持 Windows")
    }
}

fn main() {
    let weread = weread::WeRead::from_process();
    #[cfg(windows)]
    let instance = native::single_instance().expect("无法初始化 Today 单实例服务");
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.on_window_event(tray::window_event);
    builder
        .setup(move |app| {
            let mut bridge = Bridge::new(
                app.path().app_local_data_dir()?,
                app.path().app_cache_dir()?,
                app.package_info().version.to_string(),
            )?;
            if bridge.is_paired() {
                bridge.weread = weread;
            } else {
                weread.clear();
            }
            app.manage(bridge);
            update::cleanup(&app.state::<Bridge>().updates);
            #[cfg(windows)]
            {
                app.manage(native::Native::start(
                    app.handle().clone(),
                    instance,
                    app.path().app_local_data_dir()?,
                )?);
            }
            let main = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?;
            #[cfg(windows)]
            let main = main.enable_clipboard_access();
            let _main = main
                .on_navigation(bundled_page)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .on_download(|_, _| false)
                .build()?;
            #[cfg(windows)]
            {
                // A failed tray must never strand a hidden window.
                let _ = tray::setup(app.handle());
                reminders::start(app.handle().clone());
                let handle = app.handle().clone();
                _main.with_webview(move |view| {
                    if restrict_webview(view).is_err() {
                        handle.exit(1);
                    }
                })?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            desktop_get_app_info,
            desktop_get_preferences,
            desktop_update_preferences,
            desktop_session_status,
            desktop_pair,
            desktop_unpair,
            desktop_api_request,
            desktop_maimemo_quick_refresh,
            life_video::desktop_open_video_url,
            article::desktop_open_knowledge_article,
            weread::desktop_weread,
            desktop_check_update,
            desktop_download_and_install_update,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Today");
}
