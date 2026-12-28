//! What setup's Models and Tools steps ask of this computer's server. The finding, the sign-ins and the keys are the
//! server's (apps/api/src/local/); this passes on a fixed set of questions from the setup window, and opens what
//! belongs outside it.
use crate::{setup, start_here, stop_here, Here};
use serde::Deserialize;
use serde_json::{json, Value};
use std::process::Command;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ModelApp {
    Ollama,
    #[serde(rename = "lmstudio")]
    LmStudio,
}

#[derive(Debug, Clone, Copy, Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Personal,
    Work,
}

#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "kebab-case")]
pub enum Ask {
    /// What can answer chats now.
    Status,
    /// The same, looking again first.
    Look,
    SignIn,
    Install,
    /// The page Claude Code's sign-in is waiting on, again.
    OpenSignIn,
    /// OpenAI's sign-in for a ChatGPT plan. Codex may have to be downloaded first, so its page comes later.
    ChatGpt,
    OpenChatGpt,
    /// GitHub's sign-in for a Copilot plan. Copilot is downloaded first, and opens the page itself.
    Copilot,
    OpenCopilot,
    /// The sign-in for a Grok Build plan. Its program is downloaded first, and opens the page itself.
    Grok,
    OpenGrok,
    /// The helper model's download, tried again now.
    Helper,
    Providers,
    Connect {
        id: String,
        key: String,
        /// Only for a provider that asks for one (Cloudflare).
        #[serde(default, rename = "accountId")]
        account_id: Option<String>,
    },
    /// The page where a provider hands out its keys, in the person's browser.
    OpenKeys { id: String },
    /// OpenRouter's sign-in, in the person's browser.
    OpenRouter,
    /// The GitHub accounts and the Synapse on this computer.
    Tools,
    LookTools,
    GithubSignIn,
    /// Whose a repo is.
    LinkRepo { repo: String, login: String },
    /// Which GitHub account is for work.
    Kinds { kinds: std::collections::BTreeMap<String, Kind> },
    UseSynapse { on: bool },
    /// The person's own Warpcore server, for the same projects and chats as on their phone.
    Server,
    ServerSignIn { address: String },
    ServerCancel,
    ServerSignOut,
    StartApp { id: ModelApp },
    GetApp { id: ModelApp },
}

/// An answer, or the server's own word for what went wrong (`key_rejected`), which the page turns into a sentence.
type Answer = Result<Value, String>;

#[tauri::command]
pub async fn setup_ask(app: AppHandle, ask: Ask) -> Answer {
    tauri::async_runtime::spawn_blocking(move || answer(&app, ask)).await.map_err(|why| why.to_string())?
}

fn answer(app: &AppHandle, ask: Ask) -> Answer {
    match ask {
        Ask::Status => call(app, "GET", "this-computer", None),
        Ask::Look => call(app, "POST", "this-computer/look", None),
        Ask::SignIn => call(app, "POST", "this-computer/claude-code/sign-in", None),
        Ask::Install => call(app, "POST", "this-computer/claude-code/install", None),
        Ask::OpenSignIn => open_waiting(app, "claudeCode"),
        Ask::ChatGpt => call(app, "POST", "this-computer/chatgpt/sign-in", None),
        Ask::OpenChatGpt => open_waiting(app, "chatGpt"),
        Ask::Copilot => call(app, "POST", "this-computer/copilot/sign-in", None),
        Ask::OpenCopilot => open_waiting(app, "copilot"),
        Ask::Grok => call(app, "POST", "this-computer/grok/sign-in", None),
        Ask::OpenGrok => open_waiting(app, "grok"),
        Ask::Helper => call(app, "POST", "this-computer/helper", None),
        Ask::Providers => call(app, "GET", "providers", None),
        Ask::Connect { id, key, account_id } => {
            let mut said = json!({ "apiKey": key });
            if let Some(account) = account_id {
                said["accountId"] = account.into();
            }
            call(app, "PUT", &format!("providers/{}", plain(&id)?), Some(said))
        }
        Ask::OpenKeys { id } => {
            let listed = call(app, "GET", "providers", None)?;
            let one = listed["providers"].as_array().and_then(|all| all.iter().find(|it| it["id"] == id.as_str()));
            one.and_then(|it| it["keysUrl"].as_str()).map_or(Err("no page".into()), browse)
        }
        Ask::OpenRouter => {
            let page = call(app, "POST", "this-computer/openrouter/sign-in", None)?;
            page["url"].as_str().map_or(Err("no sign-in page".into()), browse)
        }
        Ask::Tools => call(app, "GET", "this-computer/tools", None),
        Ask::LookTools => call(app, "POST", "this-computer/tools/look", None),
        Ask::GithubSignIn => call(app, "POST", "this-computer/tools/github/sign-in", None),
        Ask::LinkRepo { repo, login } => call(app, "PUT", "this-computer/tools/github", Some(json!({ "repo": repo, "login": login }))),
        Ask::Kinds { kinds } => call(app, "PUT", "this-computer/tools/github", Some(json!({ "kinds": kinds }))),
        Ask::UseSynapse { on } => {
            setup::change(app, |saved| saved.synapse_off = !on)?;
            // Read when the server starts, so it starts again with this question.
            stop_here(app);
            call(app, "GET", "this-computer/tools", None)
        }
        Ask::Server => call(app, "GET", "this-computer/server", None),
        Ask::ServerSignIn { address } => call(app, "POST", "this-computer/server/sign-in", Some(json!({ "address": address }))),
        Ask::ServerCancel => call(app, "POST", "this-computer/server/cancel", None),
        Ask::ServerSignOut => call(app, "DELETE", "this-computer/server", None),
        Ask::StartApp { id } => {
            start(id).map_err(|why| {
                setup::note(app, &format!("starting {id:?} failed: {why}"));
                "not-started".to_owned()
            })?;
            Ok(Value::Null)
        }
        Ask::GetApp { id } => browse(match id {
            ModelApp::Ollama => "https://ollama.com/download",
            ModelApp::LmStudio => "https://lmstudio.ai/download",
        }),
    }
}

/// The page a sign-in is waiting on, if one still is.
fn open_waiting(app: &AppHandle, whose: &str) -> Answer {
    let now = call(app, "GET", "this-computer", None)?;
    now[whose]["signInUrl"].as_str().map_or(Ok(Value::Null), browse)
}

/// A provider's id goes into an address, so it is only what an id can be.
fn plain(id: &str) -> Result<&str, String> {
    let fits = !id.is_empty() && id.len() <= 40 && id.bytes().all(|it| it.is_ascii_lowercase() || it.is_ascii_digit() || it == b'-');
    if fits { Ok(id) } else { Err("invalid_request".into()) }
}

/// Opens a page in the person's browser, and only a page.
fn browse(url: &str) -> Answer {
    let url = url::Url::parse(url).ok().filter(|it| it.scheme() == "https").ok_or("not a page")?;
    open::that_detached(url.as_str()).map_err(|_| "browser")?;
    Ok(Value::Null)
}

#[cfg(target_os = "macos")]
fn start(id: ModelApp) -> std::io::Result<()> {
    let name = if id == ModelApp::Ollama { "Ollama" } else { "LM Studio" };
    let started = Command::new("/usr/bin/open").args(["-g", "-a", name]).status()?;
    if started.success() { Ok(()) } else { Err(std::io::ErrorKind::NotFound.into()) }
}

#[cfg(windows)]
fn start(id: ModelApp) -> std::io::Result<()> {
    let programs = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("Programs");
    let file = if id == ModelApp::Ollama { programs.join("Ollama").join("ollama app.exe") } else { programs.join("LM Studio").join("LM Studio.exe") };
    Command::new(file).spawn().map(drop)
}

#[cfg(not(any(target_os = "macos", windows)))]
fn start(id: ModelApp) -> std::io::Result<()> {
    let (program, args) = if id == ModelApp::Ollama { ("ollama", ["serve"].as_slice()) } else { ("lms", ["server", "start"].as_slice()) };
    Command::new(program).args(args).spawn().map(drop)
}

/// Asks this computer's server, starting it first if it isn't up.
fn call(app: &AppHandle, method: &str, path: &str, body: Option<Value>) -> Answer {
    start_here(app).map_err(|why| {
        setup::note(app, &format!("the server didn't start for setup: {why}"));
        "no-server".to_owned()
    })?;
    // The lock is let go before asking: looking for programs can take seconds.
    let (base, cookie) = {
        let here = app.state::<Here>();
        let here = here.0.lock().map_err(|_| "no-server")?;
        here.as_ref().ok_or("no-server")?.access()
    };
    let answer = send(method, &format!("{base}/api/{path}"), &cookie, body);
    if let Err(why) = &answer {
        setup::note(app, &format!("setup asked for {path}: {why}"));
    }
    answer
}

fn send(method: &str, url: &str, cookie: &str, body: Option<Value>) -> Answer {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(40)))
        // This computer only: a proxy has no part in it.
        .proxy(None)
        .max_redirects(0)
        .http_status_as_error(false)
        .build()
        .into();
    let text = body.map(|it| it.to_string()).unwrap_or_default();
    let request = ureq::http::Request::builder().method(method).uri(url).header("cookie", cookie).header("content-type", "application/json");
    let sent = if method == "GET" { agent.run(request.body(()).map_err(|_| "invalid_request")?) } else { agent.run(request.body(text).map_err(|_| "invalid_request")?) };
    let mut response = sent.map_err(|_| "no-server")?;
    let said = response.body_mut().read_to_string().ok().and_then(|text| serde_json::from_str::<Value>(&text).ok()).unwrap_or(Value::Null);
    if response.status().is_success() {
        return Ok(said);
    }
    Err(said["error"]["code"].as_str().unwrap_or("failed").to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn asks_are_a_fixed_set() {
        let read = |text| serde_json::from_str::<Ask>(text);
        assert!(matches!(read(r#"{"do":"start-app","id":"lmstudio"}"#), Ok(Ask::StartApp { id: ModelApp::LmStudio })));
        assert!(matches!(read(r#"{"do":"connect","id":"groq","key":"k"}"#), Ok(Ask::Connect { account_id: None, .. })));
        assert!(matches!(read(r#"{"do":"connect","id":"cloudflare","key":"k","accountId":"a"}"#), Ok(Ask::Connect { account_id: Some(_), .. })));
        assert!(matches!(read(r#"{"do":"open-keys","id":"groq"}"#), Ok(Ask::OpenKeys { .. })));
        assert!(matches!(read(r#"{"do":"open-chat-gpt"}"#), Ok(Ask::OpenChatGpt)));
        assert!(matches!(read(r#"{"do":"open-copilot"}"#), Ok(Ask::OpenCopilot)));
        assert!(matches!(read(r#"{"do":"open-grok"}"#), Ok(Ask::OpenGrok)));
        assert!(matches!(read(r#"{"do":"helper"}"#), Ok(Ask::Helper)));
        assert!(matches!(read(r#"{"do":"kinds","kinds":{"ana":"work"}}"#), Ok(Ask::Kinds { .. })));
        assert!(matches!(read(r#"{"do":"github-sign-in"}"#), Ok(Ask::GithubSignIn)));
        assert!(matches!(read(r#"{"do":"server-sign-in","address":"warpcore.example.com"}"#), Ok(Ask::ServerSignIn { .. })));
        assert!(read(r#"{"do":"get","path":"/api/sessions"}"#).is_err());
        assert!(read(r#"{"do":"start-app","id":"Terminal"}"#).is_err());
    }

    #[test]
    fn an_id_cannot_reach_another_address_and_only_pages_open() {
        assert_eq!(plain("openrouter"), Ok("openrouter"));
        for bad in ["", "../sessions", "a/b", "a?b", "A", "%2e"] {
            assert!(plain(bad).is_err(), "{bad}");
        }
        for bad in ["file:///etc/passwd", "javascript:alert(1)", "http://example.com", "-a Terminal"] {
            assert!(browse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn sends_the_key_and_gives_back_the_servers_word() {
        let server = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = server.local_addr().unwrap().port();
        let heard = std::thread::spawn(move || {
            let (mut to, _) = server.accept().unwrap();
            // The body can come after the headers. Closing before it's read would cut the answer off.
            let (mut heard, mut buffer) = (Vec::new(), [0u8; 2048]);
            while !heard.ends_with(b"}") {
                let read = to.read(&mut buffer).unwrap();
                assert!(read > 0, "the request ended early");
                heard.extend_from_slice(&buffer[..read]);
            }
            let body = r#"{"error":{"code":"key_rejected","message":"No."}}"#;
            write!(to, "HTTP/1.1 422 No\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()).unwrap();
            String::from_utf8_lossy(&heard).into_owned()
        });
        let answer = send("PUT", &format!("http://127.0.0.1:{port}/api/providers/groq"), "warpcore_local=k", Some(json!({ "apiKey": "x" })));
        assert_eq!(answer, Err("key_rejected".into()));
        let heard = heard.join().unwrap();
        assert!(heard.starts_with("PUT /api/providers/groq") && heard.contains("cookie: warpcore_local=k") && heard.contains(r#""apiKey":"x""#), "{heard}");
    }
}
