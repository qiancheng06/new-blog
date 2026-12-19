#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .on_page_load(|webview, _| {
            let window = webview.window();
            if window.label() != "main" {
                return;
            }

            // Use the same ACL as the page controls, including after Access redirects.
            // If the current page cannot drag the window, give it the system title bar.
            let native = !matches!(
                webview.resolve_command_scope::<()>("window", "start_dragging"),
                Ok(Some(_))
            );
            if window.is_decorated().is_ok_and(|current| current == native) {
                return;
            }
            if let Err(error) = window.set_decorations(native) {
                eprintln!("Could not update the system title bar: {error}");
            }
        })
        .run(tauri::generate_context!())
        .expect("failed to run Persona Workspace desktop app");
}
