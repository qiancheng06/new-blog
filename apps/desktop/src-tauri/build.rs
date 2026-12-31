fn main() {
    let manifest = tauri_build::AppManifest::new().commands(&[
        "desktop_get_app_info",
        "desktop_get_preferences",
        "desktop_update_preferences",
        "desktop_session_status",
        "desktop_pair",
        "desktop_unpair",
        "desktop_api_request",
        "desktop_maimemo_quick_refresh",
        "desktop_open_video_url",
        "desktop_open_knowledge_article",
        "desktop_weread",
        "desktop_check_update",
        "desktop_download_and_install_update",
    ]);
    let windows = tauri_build::WindowsAttributes::new()
        .append_rc_content(include_str!("src/maimemo/dialog.rc"));
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(manifest)
            .windows_attributes(windows),
    )
    .expect("failed to build Today permissions and assets");
}
