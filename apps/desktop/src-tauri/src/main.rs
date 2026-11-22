// T4.1 spike: Warpcore's web app in the computer's own web view (WKWebView on a Mac, WebView2 on
// Windows). The window loads the deployed app, signed in through Cloudflare Access as in a browser.
// It grants the page no native commands: the shell adds nothing the browser couldn't do, until
// T4.2 adds the tray and sign-in on purpose.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{WebviewUrl, WebviewWindowBuilder};

/// Where the app is: the server by default, or `WARPCORE_SHELL_URL` (a local preview, for testing).
fn app_url() -> url::Url {
    let raw = std::env::var("WARPCORE_SHELL_URL").unwrap_or_else(|_| "https://warpcore.snds-server.com".into());
    raw.parse().expect("WARPCORE_SHELL_URL must be a URL")
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(app_url()))
                .title("Warpcore")
                .inner_size(1440.0, 900.0)
                .min_inner_size(390.0, 600.0)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Warpcore's shell failed to start");
}
