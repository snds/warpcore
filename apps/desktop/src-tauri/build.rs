fn main() {
    // Naming the commands puts them behind the capabilities: only the setup window may call `setup_*`, and only while
    // it shows the page shipped in the app (capabilities/setup.json). `window_controls` is the app window's (window.rs).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "setup_status",
        "setup_check_server",
        "setup_save",
        "setup_allow_folders",
        "setup_find_workspaces",
        "setup_synced",
        "setup_fetch",
        "setup_suggest_workspace",
        "setup_choose_folder",
        "setup_create_workspace",
        "setup_save_workspace",
        "setup_ask",
        "setup_finish",
        "setup_log",
        "setup_report",
        "window_controls",
    ])))
    .expect("Warpcore's desktop build failed");
}
