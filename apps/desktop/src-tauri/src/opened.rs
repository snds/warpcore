//! Links that open Warpcore from another app: `warpcore://open/ask?…` (Synapse's "Draft in Warpcore" and "Ask about
//! this"). The app's own server lets in only the app's window (apps/api/src/local/door.ts), so a web address would be
//! refused in a browser. The computer hands this link to the app instead, and the window goes to `/ask`.
//!
//! Anything on the computer, a web page included, can open such a link. So it does one thing: a new chat with the words
//! waiting in its box, for the person to read and send. It can't name another page, and the server's key stays here.
use crate::{setup, window, APP, SETUP};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
use url::Url;

/// What Synapse reads as Warpcore's address. It adds `/ask?…`, as it does to a server's.
pub const ADDRESS: &str = "warpcore://open";
const SCHEME: &str = "warpcore";
/// The real app's identifier. A test build beside it has the same Info.plist, so the system may pick either.
const REAL: &str = "design.snds.warpcore";
/// More than Synapse sends (2048), and little enough for the server to take as an address.
const LONGEST: usize = 8192;

/// What a link asked for, until Warpcore's page is there to show it: the app may be starting, or in setup.
#[derive(Default)]
pub struct Waiting(Mutex<Option<String>>);

/// The words of a link that asks for a new chat. Any other link is nothing.
fn asked(link: &str) -> Option<String> {
    let url = Url::parse(link).ok().filter(|it| it.as_str().len() <= LONGEST)?;
    let ask = url.scheme() == SCHEME && url.host_str() == Some("open") && url.path().trim_end_matches('/') == "/ask";
    url.query().filter(|words| ask && !words.is_empty()).map(str::to_owned)
}

/// Where the window goes: `/ask` at the address Warpcore opened at, without the key that address holds.
fn page(home: &Url, words: &str) -> Option<Url> {
    let mut to = home.join("/ask").ok()?;
    to.set_query(Some(words));
    Some(to)
}

/// A link the system handed over. Anything else among a program's arguments is passed by.
pub fn take(app: &AppHandle, link: &str) {
    let Some(words) = asked(link) else { return };
    let app = app.clone();
    let link = link.to_owned();
    // Off the main thread: a test build waits on the system here.
    std::thread::spawn(move || {
        if app.config().identifier != REAL && hand_over(&link) {
            return;
        }
        if let Ok(mut waiting) = app.state::<Waiting>().0.lock() {
            *waiting = Some(words);
        }
        if let Some(window) = app.get_webview_window(APP).or_else(|| app.get_webview_window(SETUP)) {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
        deliver(&app);
    });
}

/// Gives the link to the real app, when it's installed.
#[cfg(target_os = "macos")]
fn hand_over(link: &str) -> bool {
    std::process::Command::new("open").args(["-b", REAL, link]).status().is_ok_and(|it| it.success())
}

/// On Windows only the real app is registered for the link (`register`).
#[cfg(not(target_os = "macos"))]
fn hand_over(_: &str) -> bool {
    false
}

/// Shows what's waiting, once Warpcore's own page has the window. A sign-in in progress isn't interrupted: the page
/// asks again when it's back (window.rs).
pub fn deliver(app: &AppHandle) {
    let Some(home) = window::ready(app) else { return };
    let Some(window) = app.get_webview_window(APP) else { return };
    let Some(words) = app.state::<Waiting>().0.lock().ok().and_then(|mut it| it.take()) else { return };
    let Some(to) = page(&home, &words) else { return };
    if let Err(why) = window.navigate(to) {
        setup::note(app, &format!("opening a link failed: {why}"));
    }
}

/// Tells Windows which program opens the link, for this person only. A Mac reads it from Info.plist. Each start says it
/// again, as the app may have moved.
#[cfg(windows)]
pub fn register(app: &AppHandle) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    if app.config().identifier != REAL || cfg!(debug_assertions) {
        return;
    }
    let Ok(program) = std::env::current_exe() else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        let key = format!(r"HKCU\Software\Classes\{SCHEME}");
        let command = format!(r"{key}\shell\open\command");
        let run = format!("\"{}\" \"%1\"", program.display());
        for args in [[key.as_str(), "/ve", "/d", "URL:Warpcore"].as_slice(), &[&key, "/v", "URL Protocol", "/d", ""], &[&command, "/ve", "/d", &run]] {
            let done = std::process::Command::new("reg").arg("add").args(args).arg("/f").creation_flags(CREATE_NO_WINDOW).output();
            if !done.is_ok_and(|it| it.status.success()) {
                setup::note(&app, "other apps can't open Warpcore: Windows didn't take its link");
                return;
            }
        }
    });
}

#[cfg(not(windows))]
pub fn register(_: &AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_can_only_ask_for_a_new_chat() {
        assert_eq!(asked("warpcore://open/ask?make=note&about=R%26D&from=Synapse").as_deref(), Some("make=note&about=R%26D&from=Synapse"));
        for no in [
            "warpcore://open/ask", "warpcore://open/ask?", "warpcore://open/settings?q=x", "warpcore://open/ask/../api/x?q=x", "warpcore://elsewhere/ask?q=x",
            "https://open/ask?q=x", "sy-app://open/ask?q=x", "--flag", "",
        ] {
            assert_eq!(asked(no), None, "{no}");
        }
        assert_eq!(asked(&format!("warpcore://open/ask?q={}", "a".repeat(LONGEST))), None);
    }

    #[test]
    fn it_opens_at_warpcore_s_own_address_without_the_key() {
        let here = "http://127.0.0.1:47310/open?key=secret".parse().unwrap();
        assert_eq!(page(&here, "q=a%20b&from=Synapse").unwrap().as_str(), "http://127.0.0.1:47310/ask?q=a%20b&from=Synapse");
        // Words that try to leave stay words.
        assert_eq!(page(&here, "q=//evil.example/").unwrap().origin(), here.origin());
    }

    #[test]
    fn the_system_and_synapse_are_told_the_same_link() {
        assert!(include_str!("../Info.plist").contains(&format!("<string>{SCHEME}</string>")));
        assert!(include_str!("../tauri.conf.json").contains(&format!("\"identifier\": \"{REAL}\"")));
        assert!(asked(&format!("{ADDRESS}/ask?q=x")).is_some());
    }
}
