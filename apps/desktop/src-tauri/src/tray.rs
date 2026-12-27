#[cfg(windows)]
mod windows {
    use crate::{native::Native, Bridge};
    use std::sync::atomic::Ordering;
    use tauri::{
        menu::{Menu, MenuItem, PredefinedMenuItem},
        tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
        AppHandle, Emitter, Manager, WindowEvent,
    };

    const ID: &str = "main-tray";

    pub fn setup(app: &AppHandle) -> tauri::Result<()> {
        let open = MenuItem::with_id(app, "open", "打开 Today", true, None::<&str>)?;
        let quick = MenuItem::with_id(app, "quick", "快速随手记", true, None::<&str>)?;
        let separator = PredefinedMenuItem::separator(app)?;
        let exit = MenuItem::with_id(app, "quit", "退出 Today", true, None::<&str>)?;
        let menu = Menu::with_items(app, &[&open, &quick, &separator, &exit])?;
        let Some(icon) = app.default_window_icon().cloned() else {
            return Ok(());
        };
        TrayIconBuilder::with_id("main-tray")
            .icon(icon)
            .tooltip("Today")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| match event.id().as_ref() {
                "open" => show(app, false, false),
                "quick" => show(app, false, true),
                "quit" => shutdown_app(app),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if matches!(
                    event,
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                ) {
                    show(tray.app_handle(), false, false);
                }
            })
            .build(app)?;
        Ok(())
    }

    fn can_hide(app: &AppHandle) -> bool {
        let Some(native) = app.try_state::<Native>() else {
            return false;
        };
        !native.quitting.load(Ordering::Acquire)
            && native.snapshot().prefs.close_to_tray
            && app.state::<Bridge>().is_paired()
            && app.tray_by_id(ID).is_some()
    }

    pub fn show(app: &AppHandle, toggle: bool, quick: bool) {
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        if toggle
            && can_hide(app)
            && window.is_visible().unwrap_or(false)
            && window.is_focused().unwrap_or(false)
            && window.hide().is_ok()
        {
            return;
        }
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        if quick {
            let _ = window.emit("desktop-quick-capture", ());
        }
    }

    pub fn window_event(window: &tauri::Window, event: &WindowEvent) {
        if window.label() != "main" {
            return;
        }
        let app = window.app_handle();
        if let WindowEvent::CloseRequested { api, .. } = event {
            if can_hide(app) && window.hide().is_ok() {
                api.prevent_close();
            }
        }
        if matches!(event, WindowEvent::Destroyed) {
            cleanup(app);
        }
    }

    fn cleanup(app: &AppHandle) {
        if let Some(native) = app.try_state::<Native>() {
            if native.quitting.swap(true, Ordering::AcqRel) {
                return;
            }
            native.stop();
        }
        let _ = app.remove_tray_by_id(ID);
    }

    pub fn shutdown_app(app: &AppHandle) {
        cleanup(app);
        app.exit(0);
    }
}
#[cfg(windows)]
pub use windows::*;
#[cfg(not(windows))]
pub fn shutdown_app(app: &tauri::AppHandle) {
    app.exit(0);
}
