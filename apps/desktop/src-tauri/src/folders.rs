//! The Workspace step's side of the computer: asking for the folders, looking in them, and picking or making one.
use crate::setup::{self, Saved};
use crate::workspace::{self, Found, Places, Synced, Why};
use crate::{start_here, stop_here};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

/// Where Synapse keeps its data, as it finds it itself: the `directories` crate's data folder for design/snds/sy.
fn synapse_data(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().local_data_dir().ok()?;
    Some(if cfg!(target_os = "macos") {
        dir.join("design.snds.sy")
    } else if cfg!(windows) {
        dir.join("snds").join("sy").join("data")
    } else {
        dir.join("sy")
    })
}

pub fn has_synapse(app: &AppHandle) -> bool {
    synapse_data(app).is_some_and(|dir| dir.is_dir())
}

fn places(app: &AppHandle) -> Result<Places, String> {
    let paths = app.path();
    let home = paths.home_dir().map_err(|why| why.to_string())?;
    let named = |name: &str, dir: PathBuf| dir.is_dir().then(|| (name.to_owned(), dir));
    let mut cloud = vec![];
    if cfg!(target_os = "macos") {
        cloud.extend(named("iCloud Drive", home.join("Library/Mobile Documents/com~apple~CloudDocs")));
    }
    if let Some(dir) = std::env::var_os("OneDrive") {
        cloud.extend(named("OneDrive", dir.into()));
    }
    cloud.extend(named("Dropbox", home.join("Dropbox")));
    Ok(Places { documents: paths.document_dir().ok(), desktop: paths.desktop_dir().ok(), cloud, synapse_settings: synapse_data(app).map(|dir| dir.join("settings.json")), home })
}

/// Off the main thread: reading many folders, or waiting on a dialog, would freeze the window.
async fn aside<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|why| why.to_string())
}

/// A Mac keeps Documents, Desktop and iCloud Drive to itself until the person says yes. Picking the home folder in the
/// system's own folder panel is that yes, for all of them at once (tested on macOS 27, 2026-12-22). Full Disk Access is
/// never asked for. `false`: the panel was closed. Nowhere else is there anything to allow.
#[tauri::command]
pub async fn setup_allow_folders(app: AppHandle) -> Result<bool, String> {
    let allowed = ask(&app).await?;
    setup::note(&app, if allowed { "folders: allowed" } else { "folders: not allowed" });
    Ok(allowed)
}

#[cfg(not(target_os = "macos"))]
async fn ask(_: &AppHandle) -> Result<bool, String> {
    Ok(true)
}

#[cfg(target_os = "macos")]
async fn ask(app: &AppHandle) -> Result<bool, String> {
    let home = app.path().home_dir().map_err(|why| why.to_string())?;
    let (done, answer) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = done.send(panel(&home));
    })
    .map_err(|why| why.to_string())?;
    aside(move || answer.recv().unwrap_or(false)).await
}

#[cfg(target_os = "macos")]
fn panel(home: &std::path::Path) -> bool {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSModalResponseOK, NSOpenPanel};
    use objc2_foundation::{NSString, NSURL};
    let Some(main) = MainThreadMarker::new() else { return false };
    #[allow(deprecated)] // `activate` alone doesn't bring the app forward when another one is in front.
    NSApplication::sharedApplication(main).activateIgnoringOtherApps(true);
    let panel = NSOpenPanel::openPanel(main);
    panel.setCanChooseDirectories(true);
    panel.setCanChooseFiles(false);
    panel.setAllowsMultipleSelection(false);
    panel.setPrompt(Some(&NSString::from_str("Allow")));
    panel.setMessage(Some(&NSString::from_str("This is a read-only search")));
    // Opened at home with nothing picked inside it, Allow means home itself.
    panel.setDirectoryURL(Some(&NSURL::fileURLWithPath_isDirectory(&NSString::from_str(&home.to_string_lossy()), true)));
    panel.runModal() == NSModalResponseOK
}

#[derive(Serialize)]
pub struct Search {
    found: Vec<Found>,
    /// Places the person, or the system, kept closed.
    closed: Vec<String>,
}

#[tauri::command]
pub async fn setup_find_workspaces(app: AppHandle) -> Result<Search, String> {
    let places = places(&app)?;
    let search = aside(move || Search { found: places.find(), closed: places.closed() }).await?;
    setup::note(&app, &format!("workspaces found: {}, places not allowed: {}", search.found.len(), search.closed.join(", ")));
    Ok(search)
}

/// How much of a workspace is on this computer. Only a real workspace is counted or fetched: the page's word isn't enough.
#[tauri::command]
pub async fn setup_synced(path: String) -> Result<Synced, String> {
    aside(move || workspace::is_workspace(path.as_ref()).then(|| workspace::synced(path.as_ref())).ok_or("not a workspace".into())).await?
}

/// Answers once every file has come, or couldn't.
#[tauri::command]
pub async fn setup_fetch(app: AppHandle, path: String) -> Result<Synced, String> {
    let now = aside(move || workspace::is_workspace(path.as_ref()).then(|| workspace::fetch(path.as_ref())).ok_or("not a workspace".to_owned())).await??;
    setup::note(&app, &format!("workspace fetched: {} files, {} still away", now.files, now.away));
    Ok(now)
}

/// Where a folder is, as the page shows it and sends it back.
#[derive(Serialize)]
pub struct Place {
    parent: String,
    name: String,
}

#[tauri::command]
pub async fn setup_suggest_workspace(app: AppHandle) -> Result<Place, String> {
    let places = places(&app)?;
    let at = aside(move || places.suggest()).await?;
    let part = |it: Option<&std::ffi::OsStr>| it.unwrap_or_default().to_string_lossy().into_owned();
    Ok(Place { parent: part(at.parent().map(|it| it.as_os_str())), name: part(at.file_name()) })
}

#[derive(Serialize)]
pub struct Chosen {
    path: String,
    /// What it holds, when it's a workspace.
    found: Option<Found>,
}

/// The system's folder dialog. `None`: it was closed.
#[tauri::command]
pub async fn setup_choose_folder(app: AppHandle) -> Result<Option<Chosen>, String> {
    let places = places(&app)?;
    aside(move || {
        let picked = app.dialog().file().set_directory(&places.home).blocking_pick_folder()?.into_path().ok()?;
        Some(Chosen { path: picked.to_string_lossy().into_owned(), found: places.describe(&picked) })
    })
    .await
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum Made {
    Yes { ok: bool, found: Found },
    No { ok: bool, why: Why },
}

#[tauri::command]
pub async fn setup_create_workspace(app: AppHandle, parent: String, name: String) -> Result<Made, String> {
    let places = places(&app)?;
    let made = aside(move || {
        let today = time::OffsetDateTime::now_local().unwrap_or_else(|_| time::OffsetDateTime::now_utc()).date().to_string();
        let dir = workspace::create(parent.as_ref(), &name, &whoami::realname(), &today)?;
        places.describe(&dir).ok_or(Why::Failed)
    })
    .await?;
    setup::note(&app, &format!("new workspace: {}", made.as_ref().map_or_else(|why| format!("{why:?}"), |_| "made".into())));
    Ok(match made {
        Ok(found) => Made::Yes { ok: true, found },
        Err(why) => Made::No { ok: false, why },
    })
}

/// Keeps the pick. Only a real workspace: the page's word isn't enough.
#[tauri::command]
pub async fn setup_save_workspace(app: AppHandle, path: String) -> Result<(), String> {
    aside(move || {
        if !workspace::is_workspace(path.as_ref()) {
            return Err("not a workspace".into());
        }
        let file = setup::saved_file(&app).ok_or("no app-data folder")?;
        let before = Saved::read(&file);
        let moved = before.workspace.as_deref() != Some(path.as_str());
        Saved { workspace: Some(path), ..before }.write(&file).map_err(|why| {
            setup::note(&app, &format!("saving the workspace failed: {why}"));
            why.to_string()
        })?;
        // The server reads its workspace as it starts. Started now, it's ready by the time the next step asks.
        if moved {
            stop_here(&app);
        }
        std::thread::spawn(move || {
            if let Err(why) = start_here(&app) {
                setup::note(&app, &format!("the server didn't start: {why}"));
            }
        });
        Ok(())
    })
    .await?
}
