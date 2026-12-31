//! Links that leave Warpcore's window. A web page opens in the person's own browser.
//!
//! A link to an item in Synapse (`sy-app://health?tab=fixes`), clicked in Warpcore's window. A web view can't open
//! another app's links by itself: a Mac's drops them without a word. So the shell hands them to the computer, which
//! opens Synapse at the item, and tells the page how it went. Without Synapse the page offers another way.
//!
//! Only Synapse's scheme goes through, and a link to Synapse only shows something (its D107), so the page still can't
//! do more here than it could in a browser.
use tauri::{AppHandle, Manager};
use url::Url;

const SCHEME: &str = "sy-app";

/// What the page hears (apps/web/src/workspace/open-item.ts). No words of the link's own go into the script.
const OPENED: &str = "window.dispatchEvent(new Event('warpcore:synapse-opened'))";
const MISSING: &str = "window.dispatchEvent(new Event('warpcore:synapse-missing'))";

/// Whether the web view should follow `url` itself. A link to Synapse is opened here instead.
pub fn follow(app: &AppHandle, window: &'static str, url: &Url) -> bool {
    if url.scheme() != SCHEME {
        return true;
    }
    let (app, url) = (app.clone(), url.clone());
    // The system can take a moment, and the page mustn't wait on it.
    std::thread::spawn(move || {
        let said = if open(&url) { OPENED } else { MISSING };
        if let Some(window) = app.get_webview_window(window) {
            let _ = window.eval(said);
        }
    });
    false
}

/// Only a web page may open in the browser, never another app or a file.
fn is_web(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

/// Opens a page in the person's own browser, where their passwords and sign-ins are.
pub fn outside(app: &AppHandle, url: &Url) {
    if !is_web(url) {
        return;
    }
    if let Err(why) = open::that_detached(url.as_str()) {
        crate::setup::note(app, &format!("opening a page in the browser failed: {why}"));
    }
}

/// Opens it, and says whether an app took it.
#[cfg(not(windows))]
fn open(url: &Url) -> bool {
    // Waits for the system's own answer: a Mac's `open` fails when no app has the scheme.
    open::that(url.as_str()).is_ok()
}

/// Windows offers its Store for a scheme no app has, so this looks for the app first.
#[cfg(windows)]
fn open(url: &Url) -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let key = format!(r"HKCR\{SCHEME}\shell\open\command");
    let known = std::process::Command::new("reg").args(["query", &key, "/ve"]).creation_flags(CREATE_NO_WINDOW).output().is_ok_and(|it| it.status.success());
    known && open::that_detached(url.as_str()).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_pages_open_in_the_browser() {
        for (url, web) in [("https://github.com/snds", true), ("http://127.0.0.1:5173/", true), ("file:///etc/passwd", false), ("sy-app://health", false), ("about:blank", false)] {
            assert_eq!(is_web(&url.parse().unwrap()), web, "{url}");
        }
    }
}
