//! Finding the person's workspace, and starting a new one. A workspace is the folder that holds their projects, notes,
//! Library and skills, laid out as Synapse lays it out (D18), so both apps work on the same one.
//!
//! The search reads folder names and, in a workspace, its own few files. It never opens anything else.
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const PROJECTS: &str = "07-projects";
const SKILLS: &str = "03-skills";
/// Below each starting place. Workspaces sit near the top: `Documents/workspace`, `Projects/me/workspace`.
const DEEP: usize = 3;
/// The search stops here on a computer with a great many folders. What it found by then is what it shows.
const PATIENCE: Duration = Duration::from_secs(12);
/// Folders with nothing of the person's own making in them, or that a Mac asks about one by one (Pictures, Music).
const SKIPPED: &[&str] = &["node_modules", "target", "dist", "build", "vendor", "Library", "Applications", "AppData", "Movies", "Music", "Pictures", "Videos", "Public", "Downloads"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    /// The whole path, shown as it is and sent back when it's picked.
    pub path: String,
    /// The place and the folder, for the row's title: ["Documents", "workspace"].
    pub label: Vec<String>,
    pub projects: usize,
    pub skills: usize,
    /// The day it last changed, in seconds since 1970.
    pub changed: Option<u64>,
    /// Synapse works on this one.
    pub synapse: bool,
}

/// The computer's usual places. Tests pass their own.
#[derive(Debug, Clone, Default)]
pub struct Places {
    pub home: PathBuf,
    pub documents: Option<PathBuf>,
    pub desktop: Option<PathBuf>,
    /// A synced folder the system keeps somewhere of its own, with the name people know it by.
    pub cloud: Vec<(String, PathBuf)>,
    /// Synapse's `settings.json`.
    pub synapse_settings: Option<PathBuf>,
}

fn folders_in(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    // `file_type` doesn't follow links, so a loop of links can't hold the search.
    entries.flatten().filter(|it| it.file_type().is_ok_and(|kind| kind.is_dir())).map(|it| it.path()).collect()
}

fn is_hidden(path: &Path) -> bool {
    path.file_name().is_none_or(|name| name.to_string_lossy().starts_with('.'))
}

/// A `workspace.json` of Synapse's or Warpcore's making, or the layout itself: many were made before that file was.
pub fn is_workspace(dir: &Path) -> bool {
    let declared = std::fs::read(dir.join("workspace.json"))
        .ok()
        .and_then(|text| serde_json::from_slice::<serde_json::Value>(&text).ok())
        // Other programs have a `workspace.json` too.
        .is_some_and(|it| it["id"].as_str().is_some_and(|id| id.starts_with("n-")));
    declared || (dir.join("AGENTS.md").is_file() && dir.join(PROJECTS).is_dir())
}

fn seconds(at: SystemTime) -> Option<u64> {
    at.duration_since(UNIX_EPOCH).ok().map(|it| it.as_secs())
}

impl Places {
    /// Synapse's own word for which workspace it works on. Without one it uses `~/Projects/workspace`.
    fn synapse_workspace(&self) -> Option<PathBuf> {
        let settings = std::fs::read(self.synapse_settings.as_ref()?).ok()?;
        let saved = serde_json::from_slice::<serde_json::Value>(&settings).ok()?;
        Some(saved["workspace"].as_str().map_or_else(|| self.home.join("Projects").join("workspace"), PathBuf::from))
    }

    /// "Documents › workspace": the known place it's in, then the folders down to it.
    fn label(&self, path: &Path) -> Vec<String> {
        let named = |name: &str, place: &Option<PathBuf>| place.clone().map(|it| (name.to_owned(), it));
        let known = self.cloud.iter().cloned().chain(named("Documents", &self.documents)).chain(named("Desktop", &self.desktop));
        for (name, place) in known {
            if let Ok(rest) = path.strip_prefix(&place) {
                return std::iter::once(name).chain(rest.iter().map(|it| it.to_string_lossy().into_owned())).collect();
            }
        }
        let rest = path.strip_prefix(&self.home).unwrap_or(path);
        rest.iter().map(|it| it.to_string_lossy().into_owned()).filter(|it| it != "/").collect()
    }

    /// What there is to say about a workspace, or `None` when the folder isn't one.
    pub fn describe(&self, dir: &Path) -> Option<Found> {
        if !is_workspace(dir) {
            return None;
        }
        let projects: Vec<_> = folders_in(&dir.join(PROJECTS)).into_iter().filter(|it| !is_hidden(it)).collect();
        let skills = folders_in(&dir.join(SKILLS)).iter().filter(|it| it.join("SKILL.md").is_file()).count();
        let changed = projects.iter().chain([&dir.to_path_buf()]).filter_map(|it| it.metadata().ok()?.modified().ok()).max().and_then(seconds);
        let synapse = self.synapse_workspace().is_some_and(|it| it == dir);
        Some(Found { path: dir.to_string_lossy().into_owned(), label: self.label(dir), projects: projects.len(), skills, changed, synapse })
    }

    /// Every workspace in the usual places, the likeliest first: the one Synapse uses, then the fullest, then the newest.
    pub fn find(&self) -> Vec<Found> {
        let until = Instant::now() + PATIENCE;
        let mut seen = HashSet::new();
        let mut found = Vec::new();
        let mut look = |dir: &Path| {
            // By its real path: Documents can itself be a synced folder.
            let new = seen.insert(dir.canonicalize().unwrap_or_else(|_| dir.to_path_buf()));
            let hit = if new { self.describe(dir) } else { None };
            let is_one = hit.is_some();
            found.extend(hit);
            (new, is_one)
        };
        if let Some(theirs) = self.synapse_workspace() {
            look(&theirs);
        }
        let cloud = self.cloud.iter().map(|(_, place)| place.clone());
        let starts = [self.documents.clone(), self.desktop.clone(), Some(self.home.join("Projects"))].into_iter().flatten().chain(cloud).chain([self.home.clone()]);
        // Level by level across all of them, so the near ones are found even when time runs out.
        let mut level: Vec<PathBuf> = starts.collect();
        for depth in 0..=DEEP {
            let mut next = Vec::new();
            for dir in level {
                if Instant::now() > until {
                    break;
                }
                let (new, is_one) = look(&dir);
                // Nothing to look for inside a workspace, or a place already looked in.
                if !new || is_one || depth == DEEP {
                    continue;
                }
                next.extend(folders_in(&dir).into_iter().filter(|it| !is_hidden(it) && !SKIPPED.iter().any(|skip| it.ends_with(skip))));
            }
            level = next;
        }
        found.sort_by_key(|it| std::cmp::Reverse((it.synapse, it.projects, it.changed)));
        found
    }

    /// The usual places the system wouldn't let the search read, by the names people know.
    pub fn closed(&self) -> Vec<String> {
        let known = [("Documents", &self.documents), ("Desktop", &self.desktop)].into_iter().filter_map(|(name, place)| Some((name.to_owned(), place.clone()?)));
        let shut = |dir: &Path| std::fs::read_dir(dir).is_err_and(|why| why.kind() == std::io::ErrorKind::PermissionDenied);
        known.chain(self.cloud.iter().cloned()).filter(|(_, place)| shut(place)).map(|(name, _)| name).collect()
    }

    /// Where a new workspace goes unless the person says otherwise: Documents, under a name that's free.
    pub fn suggest(&self) -> PathBuf {
        let parent = self.documents.as_ref().unwrap_or(&self.home);
        (1..).map(|n| parent.join(if n == 1 { "workspace".to_owned() } else { format!("workspace-{n}") })).find(|it| !it.exists()).expect("a free name")
    }
}

/// How many files a folder holds, and how many of them a sync service still keeps to itself: listed here, with nothing in them.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Synced {
    pub files: usize,
    pub away: usize,
}

/// More than any workspace has. A folder past it is shown as it was counted so far.
const MANY: usize = 100_000;

#[cfg(target_os = "macos")]
fn is_away(about: &std::fs::Metadata) -> bool {
    // SF_DATALESS (sys/stat.h): iCloud Drive's, and every other sync app's that uses the system's own way.
    std::os::macos::fs::MetadataExt::st_flags(about) & 0x4000_0000 != 0
}
#[cfg(windows)]
fn is_away(about: &std::fs::Metadata) -> bool {
    // FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: OneDrive's "available when online".
    std::os::windows::fs::MetadataExt::file_attributes(about) & 0x0040_0000 != 0
}
#[cfg(not(any(target_os = "macos", windows)))]
fn is_away(_: &std::fs::Metadata) -> bool {
    false
}

/// Every file below `dir`, links and downloaded packages left out, with whether it's away. Opens none of them.
fn files_below(dir: &Path) -> Vec<(PathBuf, bool)> {
    let mut files = Vec::new();
    let mut open = vec![dir.to_path_buf()];
    while let Some(dir) = open.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let Ok(about) = entry.metadata() else { continue };
            if about.is_dir() && entry.file_name() != "node_modules" {
                open.push(entry.path());
            } else if about.is_file() {
                files.push((entry.path(), is_away(&about)));
            }
            if files.len() >= MANY {
                return files;
            }
        }
    }
    files
}

pub fn synced(dir: &Path) -> Synced {
    let files = files_below(dir);
    Synced { files: files.len(), away: files.iter().filter(|(_, away)| *away).count() }
}

/// Brings every file here. Reading a file's first byte makes the system fetch all of it, whichever sync app keeps it, and
/// waits until it's here. A few at a time. What's still away at the end couldn't be fetched.
pub fn fetch(dir: &Path) -> Synced {
    let away = std::sync::Mutex::new(files_below(dir).into_iter().filter(|(_, away)| *away).map(|(path, _)| path));
    std::thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| loop {
                let next = away.lock().map(|mut it| it.next());
                let Ok(Some(path)) = next else { break };
                let _ = std::fs::File::open(path).and_then(|mut file| std::io::Read::read(&mut file, &mut [0]));
            });
        }
    });
    synced(dir)
}

/// Why a folder can't become a workspace. The setup page has the words.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Why {
    Name,
    NotEmpty,
    NoPlace,
    NotAllowed,
    Failed,
}

/// One folder's name: no path in it, and nothing Windows or a sync service refuses.
fn is_name(name: &str) -> bool {
    let odd = |it: char| it.is_control() || "/\\:*?\"<>|".contains(it);
    !name.is_empty() && name.len() <= 100 && !name.starts_with('.') && !name.ends_with(['.', ' ']) && !name.contains(odd)
}

static STARTER: &str = include_str!("../starter-workspace.json");

/// Makes a new workspace at `parent/name`. Only in a new or empty folder: it never writes over anything.
pub fn create(parent: &Path, name: &str, person: &str, today: &str) -> Result<PathBuf, Why> {
    let name = name.trim();
    if !is_name(name) {
        return Err(Why::Name);
    }
    if !parent.is_dir() {
        return Err(Why::NoPlace);
    }
    let dir = parent.join(name);
    match std::fs::read_dir(&dir) {
        // A Mac leaves a .DS_Store in a folder that was only looked at.
        Ok(mut entries) => {
            if entries.any(|it| it.is_ok_and(|it| it.file_name() != ".DS_Store")) {
                return Err(Why::NotEmpty);
            }
        }
        Err(why) if why.kind() != std::io::ErrorKind::NotFound => return Err(if dir.exists() { Why::NotEmpty } else { because(&why) }),
        _ => {}
    }
    let files: std::collections::BTreeMap<String, String> = serde_json::from_str(STARTER).map_err(|_| Why::Failed)?;
    // It goes into YAML, JSON and Markdown: plain characters only.
    let person: String = person.chars().filter(|it| it.is_alphanumeric() || " .-'’".contains(*it)).collect();
    let person = if person.trim().is_empty() { "Me" } else { person.trim() };
    for folder in [PROJECTS, "05-artifacts"] {
        std::fs::create_dir_all(dir.join(folder)).map_err(|why| because(&why))?;
    }
    for (path, text) in files {
        let file = dir.join(path);
        std::fs::create_dir_all(file.parent().ok_or(Why::Failed)?).map_err(|why| because(&why))?;
        std::fs::write(file, text.replace("{{name}}", person).replace("{{date}}", today)).map_err(|why| because(&why))?;
    }
    Ok(dir)
}

fn because(why: &std::io::Error) -> Why {
    if why.kind() == std::io::ErrorKind::PermissionDenied { Why::NotAllowed } else { Why::Failed }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Computer {
        places: Places,
        root: PathBuf,
    }

    impl Computer {
        fn new(name: &str) -> Self {
            let root = std::env::temp_dir().join(format!("warpcore-ws-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let home = root.join("home");
            let cloud = home.join("Library/Mobile Documents/com~apple~CloudDocs");
            for dir in [&home.join("Documents"), &home.join("Desktop"), &home.join("Projects"), &cloud] {
                std::fs::create_dir_all(dir).unwrap();
            }
            let places = Places {
                documents: Some(home.join("Documents")),
                desktop: Some(home.join("Desktop")),
                cloud: vec![("iCloud Drive".into(), cloud)],
                synapse_settings: Some(root.join("synapse.json")),
                home,
            };
            Self { places, root }
        }

        /// A workspace as Sean's is: made by hand, with no `workspace.json`.
        fn by_hand(&self, at: &str, projects: usize) -> PathBuf {
            let dir = self.places.home.join(at);
            for n in 0..projects {
                std::fs::create_dir_all(dir.join(PROJECTS).join(format!("{n:02}-project"))).unwrap();
            }
            std::fs::create_dir_all(dir.join(SKILLS).join("one")).unwrap();
            std::fs::write(dir.join(SKILLS).join("one/SKILL.md"), "").unwrap();
            std::fs::write(dir.join("AGENTS.md"), "").unwrap();
            dir
        }
    }

    impl Drop for Computer {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    #[test]
    fn finds_them_in_the_usual_places_the_fullest_first() {
        let it = Computer::new("find");
        it.by_hand("Library/Mobile Documents/com~apple~CloudDocs/workspace-old", 3);
        let best = it.by_hand("Documents/workspace", 14);
        it.by_hand("Projects/me/workspace", 5);
        // Not these: too deep, hidden, inside a workspace, or somewhere nobody keeps one.
        it.by_hand("Documents/a/b/c/workspace", 20);
        it.by_hand("Documents/.old/workspace", 20);
        it.by_hand("Documents/workspace/07-projects/00-project/copy", 20);
        it.by_hand("Pictures/workspace", 20);
        let found = it.places.find();
        assert_eq!(found.iter().map(|it| it.label.join(" › ")).collect::<Vec<_>>(), ["Documents › workspace", "Projects › me › workspace", "iCloud Drive › workspace-old"]);
        assert_eq!((found[0].path.as_str(), found[0].projects, found[0].skills), (best.to_str().unwrap(), 14, 1));
        assert!(found[0].changed.is_some());
    }

    #[test]
    fn the_one_synapse_uses_comes_first_wherever_it_is() {
        let it = Computer::new("synapse");
        it.by_hand("Documents/workspace", 14);
        let theirs = it.by_hand("Documents/a/b/c/d/mine", 1);
        std::fs::write(it.root.join("synapse.json"), serde_json::json!({ "workspace": theirs }).to_string()).unwrap();
        let found = it.places.find();
        assert_eq!(found.iter().map(|it| it.synapse).collect::<Vec<_>>(), [true, false]);
    }

    #[test]
    fn another_program_s_workspace_file_is_not_one() {
        let it = Computer::new("other");
        let dir = it.places.home.join("Documents/code");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("workspace.json"), r#"{"folders":[]}"#).unwrap();
        assert!(it.places.find().is_empty());
    }

    #[test]
    fn a_new_one_is_found_again_and_holds_the_person_s_name() {
        let it = Computer::new("new");
        let at = it.places.suggest();
        assert!(at.ends_with("Documents/workspace"));
        let made = create(at.parent().unwrap(), " workspace ", "Ana \"{{date}}\"\n: O'Neil", "2026-12-22").unwrap();
        assert_eq!(made, at);
        assert_eq!(it.places.find().len(), 1);
        let about = std::fs::read_to_string(made.join("AGENTS.md")).unwrap();
        assert!(about.contains("I'm Ana date O'Neil."), "{about}");
        for text in [about, std::fs::read_to_string(made.join("workspace.json")).unwrap()] {
            assert!(!text.contains("{{"));
        }
        assert!(it.places.suggest().ends_with("Documents/workspace-2"));
    }

    #[test]
    fn never_writes_over_anything() {
        let it = Computer::new("over");
        let documents = it.places.home.join("Documents");
        std::fs::create_dir_all(documents.join("taken")).unwrap();
        std::fs::write(documents.join("taken/mine.txt"), "mine").unwrap();
        std::fs::write(documents.join("file"), "mine").unwrap();
        assert_eq!(create(&documents, "taken", "", "d"), Err(Why::NotEmpty));
        assert_eq!(create(&documents, "file", "", "d"), Err(Why::NotEmpty));
        assert_eq!(create(&documents.join("gone"), "new", "", "d"), Err(Why::NoPlace));
        for name in ["", "..", "a/b", "a:b", "x."] {
            assert_eq!(create(&documents, name, "", "d"), Err(Why::Name), "{name}");
        }
        assert_eq!(std::fs::read_dir(documents.join("taken")).unwrap().count(), 1);
    }

    #[test]
    fn counts_a_workspaces_files_without_links_or_packages() {
        let it = Computer::new("synced");
        let dir = it.by_hand("Documents/workspace", 2);
        std::fs::create_dir_all(dir.join("node_modules/pkg")).unwrap();
        std::fs::write(dir.join("node_modules/pkg/index.js"), "").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&dir, dir.join("loop")).unwrap();
        assert_eq!(synced(&dir), Synced { files: 2, away: 0 });
        assert_eq!(fetch(&dir), Synced { files: 2, away: 0 });
        assert_eq!(it.places.closed(), Vec::<String>::new());
    }

    /// A Mac's own refusal can't be made in a test; a folder with no rights gives the same error. Root is let in anywhere.
    #[cfg(unix)]
    #[test]
    fn names_the_places_it_was_kept_out_of() {
        use std::os::unix::fs::PermissionsExt;
        let it = Computer::new("closed");
        let desktop = it.places.desktop.clone().unwrap();
        std::fs::set_permissions(&desktop, std::fs::Permissions::from_mode(0o000)).unwrap();
        let shut = std::fs::read_dir(&desktop).is_err();
        assert_eq!(it.places.closed(), if shut { vec!["Desktop".to_owned()] } else { vec![] });
        std::fs::set_permissions(&desktop, std::fs::Permissions::from_mode(0o700)).unwrap();
    }
}
