//! The setup window's side of the computer: what it asks and changes, for that window only.
use crate::{folders, log, server, show_app, SETUP};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_autostart::ManagerExt;

/// Setup offers this computer. Not until its steps are here: Workspace, Models and Tools.
const CAN_RUN_HERE: bool = true;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Home {
    Here,
    Server,
}

/// Where to open Warpcore.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Place {
    /// This computer, on the app's own server.
    Here,
    /// Someone's server.
    At(url::Url),
}

/// What setup keeps, in `setup.json` in the app-data folder. Nothing secret goes in it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Saved {
    pub home: Option<Home>,
    pub server_url: Option<String>,
    /// The person's workspace folder, for this computer.
    pub workspace: Option<String>,
    /// The person turned Synapse off for Warpcore. Otherwise it's used when it's here.
    pub synapse_off: bool,
    /// Open Warpcore when the person logs in. None until they've said.
    pub at_login: Option<bool>,
    pub done: bool,
}

impl Saved {
    /// A missing or damaged file is a setup not done yet: the person is asked again, never stuck.
    pub fn read(file: &Path) -> Self {
        std::fs::read(file).ok().and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default()
    }

    /// Written beside and moved into place, so a crash part way leaves the old file whole.
    pub fn write(&self, file: &Path) -> std::io::Result<()> {
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let part = file.with_extension("part");
        std::fs::write(&part, serde_json::to_vec_pretty(self)?)?;
        std::fs::rename(part, file)
    }

    /// Where Warpcore is, once setup is done. The address is checked again: the file is only a file.
    pub fn place(&self) -> Option<Place> {
        match self.home.filter(|_| self.done)? {
            Home::Here => Some(Place::Here),
            Home::Server => self.server_url.as_deref().and_then(|it| server::parse(it).ok()).map(Place::At),
        }
    }
}

pub fn saved_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("setup.json"))
}

/// Changes one thing setup keeps, and leaves the rest.
pub fn change(app: &AppHandle, edit: impl FnOnce(&mut Saved)) -> Result<(), String> {
    let file = saved_file(app).ok_or("no app-data folder")?;
    let mut saved = Saved::read(&file);
    edit(&mut saved);
    saved.write(&file).map_err(|why| {
        note(app, &format!("saving setup failed: {why}"));
        why.to_string()
    })
}

fn log_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_log_dir().ok().map(|dir| dir.join("warpcore.log"))
}

pub fn note(app: &AppHandle, line: &str) {
    if let Some(file) = log_file(app) {
        log::write(&file, line);
    }
}

/// Opens the setup window, or brings it forward.
pub fn open(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(SETUP) {
        return window.set_focus();
    }
    let window = WebviewWindowBuilder::new(app, SETUP, WebviewUrl::default()).title("Set up Warpcore").inner_size(1040.0, 720.0).min_inner_size(760.0, 560.0);
    // The page draws under the Mac's window buttons, as the canvas has it.
    #[cfg(target_os = "macos")]
    let window = window.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    window.build()?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    platform: &'static str,
    versions: String,
    can_run_here: bool,
    home: Option<Home>,
    server_url: Option<String>,
    workspace: Option<String>,
    open_at_login: bool,
}

fn versions(app: &AppHandle) -> String {
    let system = os_info::get();
    let name = if cfg!(target_os = "macos") { "macOS".to_owned() } else { system.os_type().to_string() };
    format!("Warpcore {} · {name} {}", app.package_info().version, system.version())
}

#[tauri::command]
pub fn setup_status(app: AppHandle) -> Status {
    let saved = saved_file(&app).map(|file| Saved::read(&file)).unwrap_or_default();
    Status {
        platform: if cfg!(target_os = "macos") {
            "mac"
        } else if cfg!(target_os = "windows") {
            "windows"
        } else {
            "linux"
        },
        versions: versions(&app),
        can_run_here: CAN_RUN_HERE,
        home: saved.home,
        server_url: saved.server_url,
        workspace: saved.workspace,
        // Synapse already opens then, and shows what needs the person.
        open_at_login: saved.at_login.unwrap_or_else(|| !folders::has_synapse(&app)),
    }
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum Checked {
    Yes { ok: bool, url: String },
    No { ok: bool, why: server::Why },
}

#[tauri::command]
pub async fn setup_check_server(app: AppHandle, address: String) -> Result<Checked, String> {
    let answer = tauri::async_runtime::spawn_blocking(move || server::check(&address)).await.map_err(|it| it.to_string())?;
    // The address stays out of the log: a server's name can be a person's.
    note(&app, &format!("server check: {}", answer.as_ref().map_or_else(|why| format!("{why:?}"), |_| "ok".into())));
    Ok(match answer {
        Ok(url) => Checked::Yes { ok: true, url: url.into() },
        Err(why) => Checked::No { ok: false, why },
    })
}

#[tauri::command]
pub fn setup_save(app: AppHandle, home: Home, server_url: Option<String>) -> Result<(), String> {
    if home == Home::Here && !CAN_RUN_HERE {
        return Err("this version can't run here".into());
    }
    let server_url = match (home, server_url) {
        (Home::Server, Some(url)) => Some(server::parse(&url).map_err(|_| "not a server address")?.into()),
        (Home::Server, None) => return Err("no server address".into()),
        (Home::Here, _) => None,
    };
    let file = saved_file(&app).ok_or("no app-data folder")?;
    // Setup run again keeps the rest: closing it part way must not lose a Warpcore that already opens.
    let saved = Saved { home: Some(home), server_url, ..Saved::read(&file) };
    saved.write(&file).map_err(|why| {
        note(&app, &format!("saving setup failed: {why}"));
        why.to_string()
    })
}

/// Has the system open Warpcore at login, or stop. Not being able to is no reason to keep the person in setup.
fn open_at_login(app: &AppHandle, on: bool) {
    let login = app.autolaunch();
    // Turning off what was never on is an error on some systems.
    if login.is_enabled().unwrap_or(!on) == on {
        return;
    }
    if let Err(why) = if on { login.enable() } else { login.disable() } {
        note(app, &format!("opening at login couldn't be turned {}: {why}", if on { "on" } else { "off" }));
    }
}

/// General's switch, through this computer's server (local.rs): changes it when asked to, and says how the system has it.
pub fn at_login(app: &AppHandle, wanted: Option<bool>) -> bool {
    if let Some(on) = wanted {
        open_at_login(app, on);
        if let Err(why) = change(app, |saved| saved.at_login = Some(on)) {
            note(app, &format!("keeping the login choice failed: {why}"));
        }
    }
    app.autolaunch().is_enabled().unwrap_or(false)
}

/// Async, since building a window inside a plain command locks up on Windows.
#[tauri::command]
pub async fn setup_finish(app: AppHandle, at_login: bool) -> Result<(), String> {
    let file = saved_file(&app).ok_or("no app-data folder")?;
    let saved = Saved { done: true, at_login: Some(at_login), ..Saved::read(&file) };
    let place = saved.place().ok_or("setup isn't finished")?;
    saved.write(&file).map_err(|why| why.to_string())?;
    // Its own window first: closing the last one would quit the app.
    let opening = app.clone();
    // Starting this computer's server can take a few seconds.
    tauri::async_runtime::spawn_blocking(move || show_app(&opening, &place)).await.map_err(|it| it.to_string())?.map_err(|why| {
        note(&app, &format!("opening Warpcore failed: {why}"));
        why
    })?;
    open_at_login(&app, at_login);
    note(&app, "setup done");
    if let Some(window) = app.get_webview_window(SETUP) {
        window.close().map_err(|why| why.to_string())?;
    }
    Ok(())
}

fn redacted(app: &AppHandle) -> Vec<log::Part> {
    log_file(app).map(|file| log::read(&file, app.path().home_dir().ok().as_deref())).unwrap_or_default()
}

#[tauri::command]
pub fn setup_log(app: AppHandle) -> Vec<log::Part> {
    redacted(&app)
}

/// The filled-in issue's address. The person reads it on GitHub and posts it there, or doesn't.
fn issue(note: &str, versions: &str, log: &str) -> url::Url {
    let note = note.trim().chars().take(1500).collect::<String>();
    let said = if note.is_empty() { String::new() } else { format!("{note}\n\n") };
    // A fence in the log would end the block early.
    let log = log.replace("```", "'''");
    let body = format!("{said}{versions}\n\n```\n{}\n```\n", log.trim_end());
    let mut url = url::Url::parse("https://github.com/snds/warpcore/issues/new").expect("a fixed address");
    url.query_pairs_mut().append_pair("title", "Problem during setup").append_pair("body", &body);
    url
}

#[tauri::command]
pub fn setup_report(app: AppHandle, note: String) -> Result<(), String> {
    let url = issue(&note, &versions(&app), &log::plain(&redacted(&app)));
    open::that_detached(url.as_str()).map_err(|why| why.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn setup_is_kept_and_a_damaged_file_asks_again() {
        let dir = std::env::temp_dir().join(format!("warpcore-setup-{}", std::process::id()));
        let file = dir.join("setup.json");
        assert_eq!(Saved::read(&file), Saved::default());
        let saved = Saved { home: Some(Home::Server), server_url: Some("https://warpcore.example.com/".into()), workspace: None, synapse_off: false, at_login: None, done: true };
        saved.write(&file).unwrap();
        assert_eq!(Saved::read(&file), saved);
        assert_eq!(saved.place(), Some(Place::At("https://warpcore.example.com/".parse().unwrap())));
        std::fs::write(&file, "{ half").unwrap();
        assert_eq!(Saved::read(&file), Saved::default());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn opens_nothing_until_done_or_from_an_edited_file() {
        let saved = |url: &str, done| Saved { home: Some(Home::Server), server_url: Some(url.into()), workspace: None, synapse_off: false, at_login: None, done };
        assert!(saved("https://warpcore.example.com/", false).place().is_none());
        assert!(saved("file:///etc/passwd", true).place().is_none());
        assert!(saved("http://public.example.com/", true).place().is_none());
    }

    #[test]
    fn this_computer_needs_no_address() {
        let saved = Saved { home: Some(Home::Here), server_url: None, workspace: None, synapse_off: false, at_login: None, done: true };
        assert_eq!(saved.place(), Some(Place::Here));
        assert_eq!(Saved { done: false, ..saved }.place(), None);
    }

    #[test]
    fn an_issue_holds_the_note_the_versions_and_the_log() {
        let url = issue(" It stopped & hung ", "Warpcore 0.0.0 · macOS 26.2", "12:00:00 a ``` b\n");
        let body = url.query_pairs().find(|(key, _)| key == "body").unwrap().1.into_owned();
        assert_eq!(body, "It stopped & hung\n\nWarpcore 0.0.0 · macOS 26.2\n\n```\n12:00:00 a ''' b\n```\n");
    }
}
