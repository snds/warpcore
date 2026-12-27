//! Warpcore's own server, for "Set up on this computer": started with the app, stopped with it, and reached only by the
//! app's window. The server's side of this is apps/api/src/local/.
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Tried first, so the window keeps one address: what the page remembers belongs to its address, port included.
const PORT: u16 = 47_310;
/// A test build's, so that opened first it doesn't take the real one's.
const TEST_PORT: u16 = 47_311;
/// The real app's identifier. Any other is a test build beside it (tauri.test.conf.json).
const REAL: &str = "design.snds.warpcore";
/// The first start makes the database. A slow disk needs more than the 3 seconds a quick one takes.
const PATIENCE: Duration = Duration::from_secs(60);

/// What the server may see of this computer's settings. The rest stays out, as a setting meant for something else, such
/// as a `GITHUB_TOKEN` or a `DATABASE_URL`, would change what the server does.
const PASSED_ON: &[&str] = &[
    "PATH", "HOME", "SHELL", "USER", "LOGNAME", "LANG", "LC_ALL", "TZ", "TMPDIR", "TEMP", "TMP", "SSH_AUTH_SOCK", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY",
    "XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_RUNTIME_DIR", "SystemRoot", "SystemDrive", "windir", "COMSPEC", "PATHEXT", "USERPROFILE", "USERNAME",
    "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles",
];

/// What this person's server runs with.
#[derive(Default)]
pub struct With<'a> {
    pub workspace: Option<&'a str>,
    /// The key from the computer's key store that seals kept keys.
    pub seal: Option<&'a str>,
    pub synapse: bool,
    pub beside: Option<Beside>,
}

/// What a test build can't share with the real app beside it. Its data folder is its own already, by its identifier.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Beside {
    /// Where repo work happens on a Mac, outside the data folder. The server empties it at each start, so in a shared
    /// one a test build would delete the real app's running work.
    pub tasks: Option<PathBuf>,
}

/// `None` for the real app.
pub fn beside(identifier: &str, home: Option<&Path>) -> Option<Beside> {
    (identifier != REAL).then(|| Beside { tasks: home.filter(|_| cfg!(target_os = "macos")).map(|it| it.join("Library/Caches").join(format!("{identifier}-tasks"))) })
}

/// Where the pieces are: Node beside the app's program, and the server's files in its resources.
pub struct Parts {
    pub node: PathBuf,
    pub files: PathBuf,
}

impl Parts {
    /// `None` in a build that doesn't carry the server.
    pub fn find(resources: &Path) -> Option<Self> {
        // A development run has no bundle, so it says where they are.
        #[cfg(debug_assertions)]
        if let (Some(node), Some(files)) = (std::env::var_os("WARPCORE_NODE"), std::env::var_os("WARPCORE_SERVER_DIR")) {
            return Some(Self { node: node.into(), files: files.into() });
        }
        let node = std::env::current_exe().ok()?.with_file_name(if cfg!(windows) { "warpcore-server.exe" } else { "warpcore-server" });
        let parts = Self { node, files: resources.join("server") };
        (parts.node.is_file() && parts.entry().is_file()).then_some(parts)
    }

    fn entry(&self) -> PathBuf {
        self.files.join("api").join("dist").join("server.js")
    }
}

/// A line of the server's for the app's log. A database error quotes the query's values, which can be a person's words.
fn worth_noting(line: &str) -> Option<String> {
    let line = line.trim();
    (!line.is_empty() && !line.starts_with("params")).then(|| format!("server: {}", line.chars().take(300).collect::<String>()))
}

/// What the server may ask of the app, and all it may: whether Warpcore opens at login, and to change that. The page
/// asks its server and the server asks here, over the pipe the app made, so no page has a native command. The server's
/// side is apps/api/src/local/shell.ts.
#[derive(Debug, PartialEq, Eq)]
pub struct AtLogin(pub Option<bool>);

fn asked(line: &str) -> Option<AtLogin> {
    match line.trim_end() {
        "warpcore-app open-at-login" => Some(AtLogin(None)),
        "warpcore-app open-at-login on" => Some(AtLogin(Some(true))),
        "warpcore-app open-at-login off" => Some(AtLogin(Some(false))),
        _ => None,
    }
}

/// A running server, for as long as this is kept.
pub struct Local {
    child: Child,
    /// The server's input: the app's answers, and closing it asks the server to stop.
    input: Arc<Mutex<Option<ChildStdin>>>,
    port: u16,
    key: String,
}

impl Local {
    /// The address that lets the window in. It holds the key, so it's never logged or saved.
    pub fn door(&self) -> url::Url {
        format!("http://127.0.0.1:{}/open?key={}", self.port, self.key).parse().expect("a well-formed address")
    }

    /// For the app's own questions: the address, and the cookie the window would send (`LOCAL_COOKIE` in door.ts).
    pub fn access(&self) -> (String, String) {
        (format!("http://127.0.0.1:{}", self.port), format!("warpcore_local={}", self.key))
    }

    /// Starts the server on its data folder and waits until it answers. `at_login` answers with how the system has it.
    pub fn start(parts: &Parts, data: &Path, with: &With<'_>, log: impl Fn(&str) + Send + Sync + Clone + 'static, at_login: impl Fn(AtLogin) -> bool + Send + 'static) -> Result<Self, String> {
        std::fs::create_dir_all(data).map_err(|why| format!("no data folder: {why}"))?;
        let port = free_port(if with.beside.is_some() { TEST_PORT } else { PORT })?;
        let key = new_key()?;
        let mut command = Command::new(&parts.node);
        command
            .arg(parts.entry())
            .current_dir(data)
            .env_clear()
            .envs(PASSED_ON.iter().filter_map(|name| std::env::var_os(name).map(|value| (name, value))))
            .env("NODE_ENV", "production")
            .env("HOST", "127.0.0.1")
            .env("PORT", port.to_string())
            .env("WARPCORE_LOCAL_KEY", &key)
            .env("DATABASE_URL", format!("pglite:{}", data.join("db").display()))
            .env("WARPCORE_BRAIN_DIR", data.join("brain"))
            .envs(with.workspace.map(|dir| ("WARPCORE_WORKSPACE_DIR", dir)))
            .envs(with.seal.map(|key| ("SOURCES_KEY", key)))
            .envs(with.beside.as_ref().and_then(|it| it.tasks.as_ref()).map(|dir| ("WARPCORE_TASKS_DIR", dir)))
            // Without a word here, the server finds Synapse by itself.
            .envs((!with.synapse).then_some(("SY_SERVICE_SOCKET", "off")))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = command.spawn().map_err(|why| format!("the server didn't start: {why}"))?;

        // Both are read for as long as the server runs: a full pipe would stop it.
        let (ready, started) = mpsc::channel();
        let (out, err) = (child.stdout.take().expect("piped"), child.stderr.take().expect("piped"));
        let input = Arc::new(Mutex::new(child.stdin.take()));
        let answers = Arc::clone(&input);
        let note = log.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                if line.starts_with("warpcore-api listening") {
                    let _ = ready.send(());
                }
                if let Some(ask) = asked(&line) {
                    let answer = if at_login(ask) { "on" } else { "off" };
                    if let Some(input) = answers.lock().ok().as_mut().and_then(|it| it.as_mut()) {
                        let _ = writeln!(input, "open-at-login {answer}");
                    }
                    continue;
                }
                worth_noting(&line).inspect(|it| note(it));
            }
        });
        std::thread::spawn(move || {
            for line in BufReader::new(err).lines().map_while(Result::ok) {
                worth_noting(&line).inspect(|it| log(it));
            }
        });

        let mut local = Self { child, input, port, key };
        match started.recv_timeout(PATIENCE) {
            Ok(()) => Ok(local),
            // Its output closed, so it is gone.
            Err(RecvTimeoutError::Disconnected) => Err(format!("the server stopped while starting ({})", local.child.wait().map_or_else(|why| why.to_string(), |it| it.to_string()))),
            Err(RecvTimeoutError::Timeout) => {
                let _ = local.child.kill();
                Err("the server took too long to start".into())
            }
        }
    }

    /// Whether the server is still there.
    pub fn is_up(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }
}

impl Drop for Local {
    /// Asks it to save and stop, and waits so an update or a restart doesn't meet it on the way out.
    fn drop(&mut self) {
        drop(self.input.lock().ok().and_then(|mut it| it.take()));
        let until = std::time::Instant::now() + Duration::from_secs(5);
        while self.is_up() {
            if std::time::Instant::now() > until {
                let _ = self.child.kill();
                let _ = self.child.wait();
                return;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }
}

/// The usual port, or any free one when something else has it. Taken between here and the server's start, the server
/// says so and stops, and starting again finds another.
fn free_port(first: u16) -> Result<u16, String> {
    let bind = |port| TcpListener::bind(("127.0.0.1", port));
    bind(first).or_else(|_| bind(0)).and_then(|it| it.local_addr()).map(|it| it.port()).map_err(|why| format!("no free port: {why}"))
}

/// 256 bits from the system, as hex.
fn new_key() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|why| format!("no random key: {why}"))?;
    Ok(bytes.iter().map(|it| format!("{it:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_test_build_shares_nothing_with_the_real_app_and_the_real_app_keeps_its_own() {
        let home = Path::new("/Users/ana");
        assert_eq!(beside(REAL, Some(home)), None);
        let it = beside("design.snds.warpcore.test", Some(home)).unwrap();
        assert_eq!(it.tasks, cfg!(target_os = "macos").then(|| home.join("Library/Caches/design.snds.warpcore.test-tasks")));
        // The file the build reads, and the name this looks for, are the same one.
        assert!(include_str!("../tauri.conf.json").contains(&format!("\"identifier\": \"{REAL}\"")));
        assert!(!include_str!("../tauri.test.conf.json").contains(&format!("\"{REAL}\"")));
    }

    #[test]
    fn each_launch_has_its_own_key() {
        let (one, two) = (new_key().unwrap(), new_key().unwrap());
        assert_eq!(one.len(), 64);
        assert_ne!(one, two);
    }

    #[test]
    fn a_taken_port_is_stepped_around() {
        let held = TcpListener::bind(("127.0.0.1", PORT));
        let port = free_port(PORT).unwrap();
        assert!(held.is_err() || port != PORT);
    }

    #[test]
    fn a_query_s_values_stay_out_of_the_log() {
        assert_eq!(worth_noting("params: my diary"), None);
        assert_eq!(worth_noting(" up "), Some("server: up".into()));
    }

    #[test]
    fn only_whole_lines_ask_about_login() {
        assert_eq!(asked("warpcore-app open-at-login"), Some(AtLogin(None)));
        assert_eq!(asked("warpcore-app open-at-login off\r"), Some(AtLogin(Some(false))));
        assert_eq!(asked("said: warpcore-app open-at-login on"), None);
        assert_eq!(asked("warpcore-app open-at-login on now"), None);
    }

    #[cfg(unix)]
    #[test]
    fn a_question_is_answered_on_the_server_s_input() {
        // A server that asks, waits for the answer, and starts only when it's the right one.
        let dir = std::env::temp_dir().join(format!("warpcore-ask-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("api/dist")).unwrap();
        std::fs::write(dir.join("api/dist/server.js"), "echo 'warpcore-app open-at-login on'\nread answer\n[ \"$answer\" = 'open-at-login on' ] || exit 1\necho 'warpcore-api listening'\ncat > /dev/null\n").unwrap();
        let parts = Parts { node: "/bin/sh".into(), files: dir.clone() };
        let running = Local::start(&parts, &dir.join("data"), &With::default(), |_| (), |ask| ask == AtLogin(Some(true)));
        assert!(running.is_ok(), "{:?}", running.as_ref().err());
        // Letting go closes its input, which ends it.
        let from = std::time::Instant::now();
        drop(running);
        assert!(from.elapsed() < Duration::from_secs(4));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_build_without_the_server_says_so() {
        assert!(Parts::find(Path::new("/nowhere")).is_none());
    }

    #[cfg(unix)]
    #[test]
    fn a_server_that_stops_while_starting_is_an_error_not_a_wait() {
        let data = std::env::temp_dir().join(format!("warpcore-local-{}", std::process::id()));
        let parts = Parts { node: "/bin/false".into(), files: "/nowhere".into() };
        let why = Local::start(&parts, &data, &With::default(), |_| (), |_| false).err().unwrap();
        assert!(why.contains("stopped while starting"), "{why}");
        let _ = std::fs::remove_dir_all(data);
    }
}
