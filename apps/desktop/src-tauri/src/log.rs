//! The app's own log, and what a report may say of it: home folder, names and keys come out first.
use regex::Regex;
use serde::Serialize;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::Path;
use std::sync::LazyLock;
use std::time::{SystemTime, UNIX_EPOCH};

/// How much of the log a report carries: a filled-in issue is a web address, and browsers cut long ones.
const REPORTED: usize = 4000;
/// The log starts again past this size.
const KEPT: u64 = 256 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Part {
    pub text: String,
    pub removed: bool,
}

/// One line, with the time in UTC. Never pass a key, an address or a person's words. A log that can't be written is let go.
pub fn write(file: &Path, line: &str) {
    if file.metadata().is_ok_and(|it| it.len() > KEPT) {
        let _ = std::fs::remove_file(file);
    }
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |it| it.as_secs()) % 86_400;
    if let Ok(mut out) = OpenOptions::new().create(true).append(true).open(file) {
        let _ = writeln!(out, "{:02}:{:02}:{:02} {line}", now / 3600, now % 3600 / 60, now % 60);
    }
}

static KEY: LazyLock<Regex> = LazyLock::new(|| {
    // Known key shapes, then anything long enough to be one.
    Regex::new(r"(?i:bearer\s+)\S+|\b(?:sk|pk|gsk|gh[pousr]|github_pat|xox[a-z]|lin_api|AIza)[-_A-Za-z0-9]{8,}|\b[A-Za-z0-9_-]{32,}").expect("a valid pattern")
});
static EMAIL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}").expect("a valid pattern"));

fn cut(parts: Vec<Part>, pattern: &Regex, put: &str) -> Vec<Part> {
    let mut out = Vec::new();
    for part in parts {
        if part.removed {
            out.push(part);
            continue;
        }
        let mut from = 0;
        for hit in pattern.find_iter(&part.text) {
            if hit.start() > from {
                out.push(Part { text: part.text[from..hit.start()].into(), removed: false });
            }
            out.push(Part { text: put.into(), removed: true });
            from = hit.end();
        }
        if from < part.text.len() {
            out.push(Part { text: part.text[from..].into(), removed: false });
        }
    }
    out
}

/// The text in parts, with the home folder, the person's account name, emails and keys taken out.
pub fn redact(text: &str, home: Option<&Path>) -> Vec<Part> {
    let mut parts = vec![Part { text: text.into(), removed: false }];
    if let Some(home) = home.map(|it| it.to_string_lossy()).filter(|it| it.len() > 1) {
        parts = cut(parts, &Regex::new(&format!("(?i){}", regex::escape(&home))).expect("an escaped path"), "~");
    }
    parts = cut(parts, &EMAIL, "[name]");
    parts = cut(parts, &KEY, "[key removed]");
    // The account's own name, as a whole word, wherever else it shows.
    if let Some(name) = home.and_then(|it| it.file_name()).map(|it| it.to_string_lossy()).filter(|it| it.len() > 2) {
        parts = cut(parts, &Regex::new(&format!(r"(?i)\b{}\b", regex::escape(&name))).expect("an escaped name"), "[name]");
    }
    parts.retain(|part| !part.text.is_empty());
    parts
}

/// The end of the log, ready to show and to send.
pub fn read(file: &Path, home: Option<&Path>) -> Vec<Part> {
    // Bytes that aren't text (a cut-off line) must not hide the rest.
    let text = String::from_utf8_lossy(&std::fs::read(file).unwrap_or_default()).into_owned();
    let mut from = text.len().saturating_sub(REPORTED);
    while !text.is_char_boundary(from) {
        from += 1;
    }
    // From a whole line: half a key at the cut could pass for ordinary words.
    if from > 0 {
        from += text[from..].find('\n').map_or(0, |at| at + 1);
    }
    redact(&text[from..], home)
}

pub fn plain(parts: &[Part]) -> String {
    parts.iter().map(|part| part.text.as_str()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn said(text: &str) -> String {
        plain(&redact(text, Some(Path::new("/Users/riley"))))
    }

    #[test]
    fn takes_out_the_home_folder_names_and_keys() {
        assert_eq!(said("copy to /Users/riley/Library/x"), "copy to ~/Library/x");
        assert_eq!(said("signed by Riley, riley@example.com"), "signed by [name], [name]");
        for key in ["sk-ant-api03-abcdefgh12345", "ghp_abcdefghij0123456789", "Authorization: Bearer abc.def", &"a1".repeat(20)] {
            let out = said(&format!("key {key} end"));
            assert!(out.contains("[key removed]") && out.ends_with(" end"), "{out}");
        }
    }

    #[test]
    fn leaves_ordinary_words_and_marks_what_went() {
        assert_eq!(redact("server check: unreachable", None), vec![Part { text: "server check: unreachable".into(), removed: false }]);
        let parts = redact("in /Users/riley/x", Some(Path::new("/Users/riley")));
        assert_eq!(parts.iter().map(|it| it.removed).collect::<Vec<_>>(), [false, true, false]);
    }

    #[test]
    fn a_long_log_is_read_from_a_whole_line() {
        let file = std::env::temp_dir().join(format!("warpcore-log-{}", std::process::id()));
        std::fs::write(&file, "one long line of words\n".repeat(400)).unwrap();
        let text = plain(&read(&file, None));
        assert!(text.len() <= REPORTED && text.starts_with("one long"));
        std::fs::remove_file(&file).unwrap();
        assert!(read(&file, None).is_empty());
    }
}
