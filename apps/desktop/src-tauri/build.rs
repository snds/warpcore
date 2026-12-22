fn main() {
    // Naming the commands puts them behind the capabilities file: only the setup window may call them,
    // and only while it shows the page shipped in the app (capabilities/setup.json).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "setup_status",
        "setup_check_server",
        "setup_save",
        "setup_finish",
        "setup_log",
        "setup_report",
    ])))
    .expect("Warpcore's desktop build failed");
}
