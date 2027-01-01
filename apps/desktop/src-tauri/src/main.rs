// T4.1 spike: Warpcore's web app in the computer's own web view (WKWebView on a Mac, WebView2 on
// Windows). The window loads the deployed app, signed in through Cloudflare Access as in a browser.
// It grants that page one native command, for the title bar it draws (window.rs): the shell adds nothing else the
// browser couldn't do (it opens links to Synapse, links.rs, as a browser would), until
// T4.2 adds the tray and sign-in on purpose. The first run opens the setup window instead (setup.rs):
// a page shipped in the app, and the only one that may call the rest.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod asks;
mod bar;
mod folders;
mod keys;
mod links;
mod local;
mod log;
mod opened;
mod server;
mod setup;
mod window;
mod workspace;

use setup::Place;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, RunEvent};

/// Warpcore's own window, and the setup window. Capabilities go by these names.
const APP: &str = "main";
pub const SETUP: &str = "setup";

/// G9 (Synapse tray design): where this app's web app is, for Synapse's Ask to open a chat here. Written to
/// `endpoint.json` in the app-data folder on each start; only the address, nothing secret.
fn write_endpoint(dir: &std::path::Path, url: &str) {
    let _ = std::fs::create_dir_all(dir);
    let body = format!("{{\"url\":{url:?}}}\n");
    let _ = std::fs::write(dir.join("endpoint.json"), body);
}

/// `WARPCORE_SHELL_URL`: a local preview, for testing. It skips setup.
fn preview_url() -> Option<url::Url> {
    let raw = std::env::var("WARPCORE_SHELL_URL").ok()?;
    Some(raw.parse().expect("WARPCORE_SHELL_URL must be a URL"))
}

/// The app's own server, while it runs.
#[derive(Default)]
pub struct Here(Mutex<Option<local::Local>>);

/// Starts this computer's server unless it's up, and gives the address that lets the window in.
pub fn start_here(app: &AppHandle) -> Result<url::Url, String> {
    let here = app.state::<Here>();
    let mut here = here.0.lock().map_err(|why| why.to_string())?;
    if let Some(running) = here.as_mut() {
        if running.is_up() {
            return Ok(running.door());
        }
    }
    // The old one lets go of the database before the new one asks for it.
    *here = None;
    let paths = app.path();
    let parts = paths.resource_dir().ok().and_then(|it| local::Parts::find(&it)).ok_or("this build has no server of its own")?;
    let data = paths.app_data_dir().map_err(|why| why.to_string())?.join("server");
    let (log, asks) = (app.clone(), app.clone());
    let saved = setup::saved_file(app).map(|file| setup::Saved::read(&file)).unwrap_or_default();
    let identifier = &app.config().identifier;
    let seal = keys::sealing_key(identifier).inspect_err(|why| setup::note(app, &format!("no key store, so no keys are kept: {why}"))).ok();
    let running = local::Local::start(&parts, &data, &local::With { workspace: saved.workspace.as_deref(), seal: seal.as_deref(), synapse: !saved.synapse_off, beside: local::beside(identifier, paths.home_dir().ok().as_deref()) }, move |line| setup::note(&log, line), move |ask| setup::at_login(&asks, ask.0))?;
    let door = running.door();
    *here = Some(running);
    Ok(door)
}

/// Stops this computer's server, if it runs.
pub fn stop_here(app: &AppHandle) {
    let gone = app.state::<Here>().0.lock().ok().and_then(|mut it| it.take());
    drop(gone);
}

/// Starts the server again when it stops by itself, and takes the window back in: each start has a new key. Gives up
/// after three in five minutes, as something is wrong that a fourth won't fix.
fn keep_here(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut starts: Vec<Instant> = Vec::new();
        loop {
            std::thread::sleep(Duration::from_secs(2));
            let stopped = app.state::<Here>().0.lock().is_ok_and(|mut it| it.as_mut().is_some_and(|it| !it.is_up()));
            // During setup there is no window to take back in, and the next question starts the server again.
            if !stopped || app.get_webview_window(APP).is_none() {
                continue;
            }
            starts.retain(|at| at.elapsed() < Duration::from_secs(300));
            if starts.len() == 3 {
                setup::note(&app, "the server keeps stopping");
                stop_here(&app);
                continue;
            }
            starts.push(Instant::now());
            setup::note(&app, "the server stopped; starting it again");
            if let Err(why) = show_app(&app, &Place::Here) {
                setup::note(&app, &format!("starting it again failed: {why}"));
            }
        }
    });
}

/// Opens Warpcore where setup says, or takes the open window there. Waits for this computer's server to start, so it's
/// never called on the main thread for `Place::Here`.
pub fn show_app(app: &AppHandle, place: &Place) -> Result<(), String> {
    let endpoint = app.path().app_data_dir().ok();
    let url = match place {
        Place::At(url) => {
            stop_here(app);
            endpoint.inspect(|dir| write_endpoint(dir, url.as_str()));
            url.clone()
        }
        Place::Here => {
            // Only this app's window can open this computer's server, so Synapse gets the link that opens the app.
            endpoint.inspect(|dir| write_endpoint(dir, opened::ADDRESS));
            start_here(app)?
        }
    };
    window::set_home(app, &url);
    window::allow(app, APP, &url).map_err(|why| why.to_string())?;
    let opened = match app.get_webview_window(APP) {
        Some(window) => window.navigate(url).and_then(|()| window.set_focus()),
        None => window::build(app, APP, url),
    };
    opened.map_err(|why| why.to_string())
}

/// Opens Warpcore, or setup when it can't be opened: the person is never left with no window.
fn begin(app: &AppHandle, place: &Place) {
    if let Err(why) = show_app(app, place) {
        setup::note(app, &format!("opening Warpcore failed: {why}"));
        if let Err(why) = setup::open(app) {
            setup::note(app, &format!("opening setup failed: {why}"));
        }
    }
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
    let context = tauri::generate_context!();
    // A test build has another name, and with it a login item of its own.
    let name = context.config().product_name.clone().unwrap_or_else(|| "Warpcore".into());
    tauri::Builder::default()
        // First, so a second launch goes no further: it brings the open window forward instead.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if let Some(window) = app.get_webview_window(APP).or_else(|| app.get_webview_window(SETUP)) {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            // Windows starts the app again to hand it a link.
            args.iter().for_each(|it| opened::take(app, it));
        }))
        .plugin(tauri_plugin_autostart::Builder::new().app_name(name).build())
        .plugin(tauri_plugin_dialog::init())
        .manage(Here::default())
        .manage(window::Showing::default())
        .manage(opened::Waiting::default())
        .invoke_handler(tauri::generate_handler![
            setup::setup_status,
            setup::setup_check_server,
            setup::setup_save,
            folders::setup_allow_folders,
            folders::setup_find_workspaces,
            folders::setup_synced,
            folders::setup_fetch,
            folders::setup_suggest_workspace,
            folders::setup_choose_folder,
            folders::setup_create_workspace,
            folders::setup_save_workspace,
            asks::setup_ask,
            setup::setup_finish,
            setup::setup_log,
            setup::setup_report,
            window::window_controls
        ])
        .setup(|app| {
            let app = app.handle();
            #[cfg(target_os = "macos")]
            add_menu(app)?;
            let saved = setup::saved_file(app).map(|file| setup::Saved::read(&file)).unwrap_or_default();
            keep_here(app);
            opened::register(app);
            std::env::args().skip(1).for_each(|it| opened::take(app, &it));
            match preview_url().map(Place::At).or_else(|| saved.place()) {
                Some(Place::Here) => {
                    let app = app.clone();
                    std::thread::spawn(move || begin(&app, &Place::Here));
                }
                Some(place) => begin(app, &place),
                None => setup::open(app)?,
            }
            Ok(())
        })
        .build(context)
        .expect("Warpcore's shell failed to start")
        .run(|app, event| match event {
            RunEvent::Exit => stop_here(app),
            // A Mac hands the links to the app that's open, or to the one it just started.
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => urls.iter().for_each(|it| opened::take(app, it.as_str())),
            _ => {}
        });
}
