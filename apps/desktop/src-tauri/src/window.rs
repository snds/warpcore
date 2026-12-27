// The app window's title bar. Warpcore's page draws it (Sean, 2026-12-22: the window's buttons sit in the app, not in
// a bar over it), so the window has none, and a Mac's three buttons stand on the page's top row. Any other page the
// window shows (Cloudflare's sign-in, an error, a server from before this) can't, so it gets the system's bar back.
//
// The page is on a server, and this is the one command it may call. It moves, sizes and closes its own window: nothing
// a page could use to read or change anything (THREATS.md TS13). Only the address Warpcore was opened at may call it.
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::ipc::CapabilityBuilder;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// What the page reads before it draws, so its first draw already has the room.
#[cfg(target_os = "macos")]
const NAMED: &str = "window.__WARPCORE_WINDOW__ = 'mac';";
#[cfg(not(target_os = "macos"))]
const NAMED: &str = "window.__WARPCORE_WINDOW__ = 'windows';";

/// A Mac's buttons: 14 in, as the sidebar's rows are, and centred in the 48 row. `y` is the room over and under a
/// button in the bar AppKit draws them in, not their top edge.
#[cfg(target_os = "macos")]
const BUTTONS: tauri::LogicalPosition<f64> = tauri::LogicalPosition::new(14.0, 25.0);

/// The page showing now draws the title bar.
#[derive(Default)]
pub struct Claimed(AtomicBool);

/// The page's title bar, or the system's.
fn draw_bar(window: &WebviewWindow, page_draws: bool) -> tauri::Result<()> {
    // `Transparent` is the system's bar in the window's own colour, over the page and not on it.
    #[cfg(target_os = "macos")]
    return window.set_title_bar_style(if page_draws { tauri::TitleBarStyle::Overlay } else { tauri::TitleBarStyle::Transparent });
    #[cfg(not(target_os = "macos"))]
    return window.set_decorations(!page_draws);
}

/// Opens the app's window at `url`. It starts with no bar: nearly always the page is Warpcore's, and nothing moves.
pub fn build(app: &AppHandle, label: &'static str, url: url::Url) -> tauri::Result<()> {
    let shell = app.clone();
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
        .title("Warpcore")
        .inner_size(1440.0, 900.0)
        .min_inner_size(390.0, 600.0)
        .initialization_script(NAMED)
        .on_navigation(move |url| crate::links::follow(&shell, label, url))
        .on_page_load(|window, load| {
            let claimed = &window.state::<Claimed>().0;
            match load.event() {
                PageLoadEvent::Started => claimed.store(false, Ordering::SeqCst),
                // Warpcore asks as its script starts, before its page has loaded. A late ask takes the bar back.
                PageLoadEvent::Finished if !claimed.load(Ordering::SeqCst) => drop(draw_bar(&window, false)),
                PageLoadEvent::Finished => {}
            }
        });
    #[cfg(target_os = "macos")]
    let window = window.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true).traffic_light_position(BUTTONS);
    #[cfg(not(target_os = "macos"))]
    let window = window.decorations(false);
    window.build().map(drop)
}

/// Lets the page at this address, in this window alone, call `window_controls`.
pub fn allow(app: &AppHandle, label: &str, url: &url::Url) -> tauri::Result<()> {
    let origin = url.origin().ascii_serialization();
    app.add_capability(CapabilityBuilder::new(format!("window {origin}")).local(false).remote(format!("{origin}/*")).window(label).permission("allow-window-controls"))
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Ask {
    /// This page draws the title bar.
    Claim,
    Drag,
    Minimize,
    Zoom,
    Close,
    Maximized,
}

/// The page's title bar at work. Answers whether the window fills the screen.
#[tauri::command]
pub fn window_controls(window: WebviewWindow, what: Ask) -> Result<bool, String> {
    let done = match what {
        Ask::Claim => {
            window.state::<Claimed>().0.store(true, Ordering::SeqCst);
            draw_bar(&window, true)
        }
        Ask::Drag => window.start_dragging(),
        Ask::Minimize => window.minimize(),
        Ask::Zoom => window.is_maximized().and_then(|full| if full { window.unmaximize() } else { window.maximize() }),
        Ask::Close => window.close(),
        Ask::Maximized => Ok(()),
    };
    done.and_then(|()| window.is_maximized()).map_err(|why| why.to_string())
}
