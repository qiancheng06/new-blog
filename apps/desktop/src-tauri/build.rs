fn main() {
    let manifest = tauri_build::AppManifest::new().commands(&[
        "desktop_get_app_info",
        "desktop_get_preferences",
        "desktop_update_preferences",
        "desktop_session_status",
        "desktop_pair",
        "desktop_unpair",
        "desktop_api_request",
        "desktop_check_update",
        "desktop_download_and_install_update",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to build Today permissions and assets");
}
