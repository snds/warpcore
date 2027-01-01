// The app window's title bar. Warpcore's page draws it (Sean, 2026-12-22: the window's buttons sit in the app, not in
// a bar over it), so the window has none, and a Mac's three buttons stand on the page's top row. Any other page the
// window shows (Cloudflare's sign-in, an error, a server from before this) can't, so it gets a bar from the shell (bar.rs).
//
// The page is on a server, and this is the one command it may call. It moves, sizes and closes its own window: nothing
// a page could use to read or change anything (THREATS.md TS13). Only the address Warpcore was opened at may call it.
use crate::bar;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tauri::ipc::CapabilityBuilder;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use url::Url;

/// What the page reads before it draws, so its first draw already has the room. The second says that a page opened in
/// a new window goes to the person's browser (apps/web/src/shell/open-sign-in.ts).
#[cfg(target_os = "macos")]
const NAMED: &str = "window.__WARPCORE_WINDOW__ = 'mac'; window.__WARPCORE_BROWSER__ = true;";
#[cfg(not(target_os = "macos"))]
const NAMED: &str = "window.__WARPCORE_WINDOW__ = 'windows'; window.__WARPCORE_BROWSER__ = true;";

/// A Mac's buttons: 14 in, as the sidebar's rows are, and centred in the 48 row. `y` is the room over and under a
/// button in the bar AppKit draws them in, not their top edge.
#[cfg(target_os = "macos")]
const BUTTONS: tauri::LogicalPosition<f64> = tauri::LogicalPosition::new(14.0, 25.0);

/// How long until the bar asks the page for its colour again: a scroll or a next step can change it.
const LOOK: std::time::Duration = std::time::Duration::from_millis(400);

/// The page the window shows, and the way back from one that isn't Warpcore's.
#[derive(Default)]
pub struct Showing(Mutex<Page>);

#[derive(Default)]
struct Page {
    /// Where Warpcore opens. On this computer it holds the server's key, so it's never logged or saved.
    home: Option<Url>,
    /// Where the person was in Warpcore when another page took the window.
    left: Option<Url>,
    /// The page draws the title bar, as only Warpcore's do.
    claimed: bool,
    /// The bar over the page (bar.rs), and whether it has the way back.
    bar: Option<bool>,
    /// Counts the pages, so an answer from the last one isn't taken for this one's.
    turn: u64,
}

impl Page {
    fn is_home(&self, url: &Url) -> bool {
        self.home.as_ref().is_some_and(|home| home.origin() == url.origin())
    }

    /// Whether going to `url` leaves Warpcore. A frame inside the page can ask too, which only notes the place early.
    fn leaves(&self, url: &Url) -> bool {
        self.claimed && matches!(url.scheme(), "http" | "https") && !self.is_home(url)
    }

    /// A page of Warpcore's own address with no bar, from an old server, needs no way back to itself. One reached from
    /// Warpcore does: a failed sign-in ends on one.
    fn needs_back(&self, url: &Url) -> bool {
        !self.is_home(url) || self.left.is_some()
    }

    fn way_back(&mut self) -> Option<Url> {
        self.left.take().or_else(|| self.home.clone())
    }
}

fn page(app: &AppHandle) -> MutexGuard<'_, Page> {
    // A panic elsewhere can't leave it half written.
    app.state::<Showing>().inner().0.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Where Warpcore is. The window is about to go there.
pub fn set_home(app: &AppHandle, url: &Url) {
    let mut page = page(app);
    page.home = Some(url.clone());
    page.left = None;
}

/// Where Warpcore is, when its own page has the window.
pub fn ready(app: &AppHandle) -> Option<Url> {
    let page = page(app);
    page.home.clone().filter(|_| page.claimed)
}

/// Back to where the person was in Warpcore.
pub fn back(app: &AppHandle) {
    let to = page(app).way_back();
    if let (Some(window), Some(to)) = (app.get_webview_window(crate::APP), to) {
        if let Err(why) = window.navigate(to) {
            crate::setup::note(app, &format!("going back to Warpcore failed: {why}"));
        }
    }
}

/// Puts the bar over the page, and keeps it the page's colour until the next page.
fn cover(window: &WebviewWindow, url: &Url) {
    let app = window.app_handle();
    let (back, turn) = {
        let mut page = page(app);
        let back = page.needs_back(url);
        if page.bar == Some(back) {
            return;
        }
        page.bar = Some(back);
        (back, page.turn)
    };
    if let Err(why) = bar::show(window, app, back) {
        crate::setup::note(app, &format!("the bar over a page failed: {why}"));
    }
    let window = window.clone();
    std::thread::spawn(move || follow_color(&window, turn));
}

fn follow_color(window: &WebviewWindow, turn: u64) {
    let ask = bar::ask_color();
    let last = Arc::new(Mutex::new(None));
    let current = move |app: &AppHandle| {
        let page = page(app);
        page.turn == turn && !page.claimed
    };
    while current(window.app_handle()) {
        let (to, last) = (window.clone(), last.clone());
        let asked = window.eval_with_callback(ask.as_str(), move |said| {
            let Some(color) = bar::read_color(&said) else { return };
            let is_new = last.lock().is_ok_and(|mut last| last.replace(color) != Some(color));
            if is_new && current(to.app_handle()) {
                let _ = bar::tint(&to, color);
            }
        });
        // The window is gone.
        if asked.is_err() {
            return;
        }
        std::thread::sleep(LOOK);
    }
}

/// Opens the app's window at `url`. It starts with no bar: nearly always the page is Warpcore's, and nothing moves.
pub fn build(app: &AppHandle, label: &'static str, url: Url) -> tauri::Result<()> {
    let (shell, opener) = (app.clone(), app.clone());
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
        .title("Warpcore")
        .inner_size(1440.0, 900.0)
        .min_inner_size(390.0, 600.0)
        .initialization_script(NAMED)
        .on_navigation(move |url| {
            if page(&shell).leaves(url) {
                // The page still showing, which is where to come back to.
                let from = shell.get_webview_window(label).and_then(|it| it.url().ok());
                let mut page = page(&shell);
                if let Some(from) = from.filter(|it| page.is_home(it)) {
                    page.left = Some(from);
                }
            }
            crate::links::follow(&shell, label, url)
        })
        // Nothing gets a second window here. Without this a Mac drops the link and Windows opens a bare window.
        .on_new_window(move |url, _| {
            let ours = page(&opener).is_home(&url);
            if !ours {
                crate::links::outside(&opener, &url);
            } else if let Some(window) = opener.get_webview_window(label) {
                let _ = window.navigate(url);
            }
            NewWindowResponse::Deny
        })
        .on_page_load(|window, load| {
            let app = window.app_handle();
            match load.event() {
                PageLoadEvent::Started => {
                    let foreign = {
                        let mut page = page(app);
                        page.claimed = false;
                        page.turn += 1;
                        // The new page's colour is still to be asked for.
                        page.bar = None;
                        !page.is_home(load.url())
                    };
                    // One of Warpcore's own gets until it has loaded to say it draws the bar.
                    if foreign {
                        cover(&window, load.url());
                    }
                }
                // Warpcore asks as its script starts, before its page has loaded. A late ask takes the bar back.
                PageLoadEvent::Finished if !page(app).claimed => cover(&window, load.url()),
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
    /// Warpcore's own light or dark, or the computer's. The next page, such as a sign-in, then shows its dark side
    /// too, when it has one.
    Light,
    Dark,
    System,
}

/// The page's title bar at work. Answers whether the window fills the screen.
#[tauri::command]
pub fn window_controls(window: WebviewWindow, what: Ask) -> Result<bool, String> {
    let done = match what {
        Ask::Claim => {
            {
                let mut page = page(window.app_handle());
                page.claimed = true;
                page.left = None;
                page.bar = None;
            }
            crate::opened::deliver(window.app_handle());
            bar::hide(&window)
        }
        Ask::Drag => window.start_dragging(),
        Ask::Minimize => window.minimize(),
        Ask::Zoom => window.is_maximized().and_then(|full| if full { window.unmaximize() } else { window.maximize() }),
        Ask::Close => window.close(),
        Ask::Maximized => Ok(()),
        Ask::Light => window.set_theme(Some(Theme::Light)),
        Ask::Dark => window.set_theme(Some(Theme::Dark)),
        Ask::System => window.set_theme(None),
    };
    done.and_then(|()| window.is_maximized()).map_err(|why| why.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(url: &str) -> Url {
        url.parse().unwrap()
    }

    fn warpcore() -> Page {
        Page { home: Some(at("http://127.0.0.1:47310/open?key=k")), claimed: true, ..Page::default() }
    }

    #[test]
    fn a_sign_in_leaves_warpcore_and_its_own_pages_do_not() {
        let page = warpcore();
        assert!(page.leaves(&at("https://linear.app/oauth")));
        for url in ["http://127.0.0.1:47310/settings", "about:blank", "blob:http://127.0.0.1:47310/x"] {
            assert!(!page.leaves(&at(url)), "{url}");
        }
        // From one sign-in page to the next, the place in Warpcore stays the one noted.
        assert!(!Page { claimed: false, ..warpcore() }.leaves(&at("https://accounts.google.com/")));
    }

    #[test]
    fn the_way_back_is_where_the_person_was_or_else_home() {
        let settings = at("http://127.0.0.1:47310/settings/connectors");
        let mut page = Page { claimed: false, left: Some(settings.clone()), ..warpcore() };
        // The failed sign-in's page is at Warpcore's own address.
        assert!(page.needs_back(&at("http://127.0.0.1:47310/api/linear/callback")));
        assert_eq!(page.way_back(), Some(settings));
        assert!(!page.needs_back(&at("http://127.0.0.1:47310/")));
        assert!(page.needs_back(&at("https://snds.cloudflareaccess.com/")));
        assert_eq!(page.way_back(), page.home);
    }
}
