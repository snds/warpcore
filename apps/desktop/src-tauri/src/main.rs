// T4.1 spike: Warpcore's web app in the computer's own web view (WKWebView on a Mac, WebView2 on
// Windows). The window loads the deployed app, signed in through Cloudflare Access as in a browser.
// It grants that page no native commands: the shell adds nothing the browser couldn't do, until
// T4.2 adds the tray and sign-in on purpose. The first run opens the setup window instead (setup.rs):
// a page shipped in the app, and the only one that may call the computer.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod log;
mod server;
mod setup;

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

/// Warpcore's own window, and the setup window. Capabilities go by these names.
const APP: &str = "main";
pub const SETUP: &str = "setup";

/// G9 (Synapse tray design): where this app's web app is, for Synapse's Ask to open a chat here. Written to
/// `endpoint.json` in the app-data folder on each start; only the address, nothing secret.
fn write_endpoint(dir: &std::path::Path, url: &url::Url) {
    let _ = std::fs::create_dir_all(dir);
    let body = format!("{{\"url\":{:?}}}\n", url.as_str());
    let _ = std::fs::write(dir.join("endpoint.json"), body);
}

/// `WARPCORE_SHELL_URL`: a local preview, for testing. It skips setup.
fn preview_url() -> Option<url::Url> {
    let raw = std::env::var("WARPCORE_SHELL_URL").ok()?;
    Some(raw.parse().expect("WARPCORE_SHELL_URL must be a URL"))
}

/// Opens Warpcore at an address, or takes the open window there (setup run again).
pub fn show_app(app: &AppHandle, url: url::Url) -> tauri::Result<()> {
    if let Ok(dir) = app.path().app_data_dir() {
        write_endpoint(&dir, &url);
    }
    if let Some(window) = app.get_webview_window(APP) {
        window.navigate(url)?;
        return window.set_focus();
    }
    WebviewWindowBuilder::new(app, APP, WebviewUrl::External(url)).title("Warpcore").inner_size(1440.0, 900.0).min_inner_size(390.0, 600.0).build()?;
    Ok(())
}

/// The Mac's app menu, with the way back to setup. Windows has no menu bar: its tray's menu gets the item (T4.2).
#[cfg(target_os = "macos")]
fn add_menu(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    let menu = Menu::default(app)?;
    if let Some(first) = menu.items()?.first().and_then(|it| it.as_submenu().cloned()) {
        // Under About, where a Mac app keeps its settings.
        first.insert(&MenuItem::with_id(app, SETUP, "Change Server…", true, None::<&str>)?, 1)?;
    }
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id() == SETUP {
            if let Err(why) = setup::open(app) {
                setup::note(app, &format!("opening setup failed: {why}"));
            }
        }
    });
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            setup::setup_status,
            setup::setup_check_server,
            setup::setup_save,
            setup::setup_finish,
            setup::setup_log,
            setup::setup_report
        ])
        .setup(|app| {
            let app = app.handle();
            #[cfg(target_os = "macos")]
            add_menu(app)?;
            let saved = setup::saved_file(app).map(|file| setup::Saved::read(&file)).unwrap_or_default();
            match preview_url().or_else(|| saved.address()) {
                Some(url) => show_app(app, url)?,
                None => setup::open(app)?,
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Warpcore's shell failed to start");
}
