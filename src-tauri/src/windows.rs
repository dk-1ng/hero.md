//! Document windows and the registry that tells which window shows which file.
//!
//! Windows are created here, programmatically, with labels `doc-1`, `doc-2`, …
//! The counter never reuses a label within a process. Opening a document that a
//! window already shows brings that window forward instead of making another.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, Window};

use crate::error::AppError;

const DEFAULT_SIZE: (f64, f64) = (960.0, 720.0);
const MIN_SIZE: (f64, f64) = (480.0, 360.0);

/// True when both paths name the same file: canonical paths compared without
/// regard to case. When either path cannot be canonicalized (the file does not
/// exist) the plain paths are compared.
pub fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase(),
        _ => a == b,
    }
}

/// Canonical form of a path, or the path itself when it cannot be resolved.
fn canonical_or_raw(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

/// What `Documents::claim` decided.
#[derive(Debug, PartialEq, Eq)]
pub enum Claim {
    /// A window already shows it: bring this one forward.
    Existing(String),
    /// A new window with this label must be created; it is already registered.
    New(String),
}

#[derive(Default)]
struct Inner {
    /// Highest label number handed out so far.
    last_label: u32,
    /// Window label to the canonical path of its document (`None`: empty window).
    documents: HashMap<String, Option<PathBuf>>,
    /// Window label to the path the window was opened with.
    initial: HashMap<String, String>,
}

/// Registry of the open windows and their documents.
#[derive(Default)]
pub struct Documents(Mutex<Inner>);

impl Documents {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        // The registry holds plain data; a panic elsewhere must not lock it forever.
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Finds the window for `path` (or for an empty window when `None`), or
    /// registers a new one. Checking and registering happen under one lock, so
    /// two launches of the same file at once yield one window.
    pub fn claim(&self, path: Option<&Path>) -> Claim {
        let canonical = path.map(canonical_or_raw);
        let mut inner = self.lock();
        let existing = inner.documents.iter().find_map(|(label, doc)| {
            let same = match (doc, &canonical) {
                (Some(doc), Some(wanted)) => same_file(doc, wanted),
                (None, None) => true,
                _ => false,
            };
            same.then(|| label.clone())
        });
        if let Some(label) = existing {
            return Claim::Existing(label);
        }
        inner.last_label += 1;
        let label = format!("doc-{}", inner.last_label);
        inner.documents.insert(label.clone(), canonical);
        if let Some(path) = path {
            inner
                .initial
                .insert(label.clone(), path.to_string_lossy().into_owned());
        }
        Claim::New(label)
    }

    /// Records the document a window shows now.
    pub fn set(&self, label: &str, path: Option<&Path>) {
        self.lock()
            .documents
            .insert(label.to_string(), path.map(canonical_or_raw));
    }

    /// Forgets a window (it was closed or never got created).
    pub fn remove(&self, label: &str) {
        let mut inner = self.lock();
        inner.documents.remove(label);
        inner.initial.remove(label);
    }

    /// The path a window was opened with, if any.
    pub fn initial(&self, label: &str) -> Option<String> {
        self.lock().initial.get(label).cloned()
    }

    #[cfg(test)]
    fn document(&self, label: &str) -> Option<Option<PathBuf>> {
        self.lock().documents.get(label).cloned()
    }
}

/// Opens `path` in a window: an existing one that shows it, or a new one.
/// With `None`, an empty window. Blocks until the window exists, so it must
/// not run on the main thread.
pub fn open(app: &AppHandle, path: Option<&Path>) -> Result<(), AppError> {
    let documents = app.state::<Documents>();
    match documents.claim(path) {
        Claim::Existing(label) => {
            focus(app, &label);
            Ok(())
        }
        Claim::New(label) => create(app, &label).inspect_err(|_| documents.remove(&label)),
    }
}

/// Opens every path of a command line, or one empty window when there are none.
pub fn open_all(app: &AppHandle, paths: &[PathBuf]) {
    if paths.is_empty() {
        report(open(app, None));
    }
    for path in paths {
        report(open(app, Some(path)));
    }
}

fn report(result: Result<(), AppError>) {
    if let Err(err) = result {
        eprintln!("hero.md: could not open a window: {err}");
    }
}

fn create(app: &AppHandle, label: &str) -> Result<(), AppError> {
    WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title("hero.md")
        .decorations(false)
        .inner_size(DEFAULT_SIZE.0, DEFAULT_SIZE.1)
        .min_inner_size(MIN_SIZE.0, MIN_SIZE.1)
        .build()
        .map(|_| ())
        .map_err(|err| AppError::Io(format!("window {label}: {err}")))
}

fn focus(app: &AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The path this window was opened with, if it was opened with one.
#[tauri::command]
pub fn initial_document(window: Window) -> Option<String> {
    window.state::<Documents>().initial(window.label())
}

/// The reading view tells the shell which document it shows now (or none).
#[tauri::command]
pub async fn set_window_document(window: Window, path: Option<String>) {
    window
        .state::<Documents>()
        .set(window.label(), path.as_deref().map(Path::new));
}

/// Opens a path in its own window, or brings the window that shows it forward.
/// Async on purpose: creating a window from a synchronous command deadlocks on
/// Windows.
#[tauri::command]
pub async fn open_window(app: AppHandle, path: Option<String>) -> Result<(), AppError> {
    open(&app, path.as_deref().map(Path::new))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(dir: &Path, name: &str) -> PathBuf {
        let path = dir.join(name);
        std::fs::write(&path, "# x").unwrap();
        path
    }

    #[test]
    fn same_file_ignores_case() {
        let dir = tempfile::tempdir().unwrap();
        let real = file(dir.path(), "Notes.md");
        let other_case = PathBuf::from(real.to_string_lossy().to_uppercase());
        assert!(same_file(&real, &other_case));
    }

    #[test]
    fn same_file_resolves_dot_segments() {
        let dir = tempfile::tempdir().unwrap();
        let real = file(dir.path(), "a.md");
        let roundabout = dir.path().join("sub").join("..").join("a.md");
        std::fs::create_dir(dir.path().join("sub")).unwrap();
        assert!(same_file(&real, &roundabout));
    }

    #[test]
    fn same_file_tells_files_apart() {
        let dir = tempfile::tempdir().unwrap();
        let a = file(dir.path(), "a.md");
        let b = file(dir.path(), "b.md");
        assert!(!same_file(&a, &b));
    }

    #[test]
    fn same_file_falls_back_to_plain_comparison_for_missing_files() {
        let a = Path::new(r"C:\no\such\a.md");
        assert!(same_file(a, a));
        assert!(!same_file(a, Path::new(r"C:\no\such\b.md")));
    }

    #[test]
    fn claim_reuses_the_window_of_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let a = file(dir.path(), "a.md");
        let documents = Documents::default();
        assert_eq!(documents.claim(Some(&a)), Claim::New("doc-1".into()));
        assert_eq!(documents.claim(Some(&a)), Claim::Existing("doc-1".into()));
        let shouted = PathBuf::from(a.to_string_lossy().to_uppercase());
        assert_eq!(
            documents.claim(Some(&shouted)),
            Claim::Existing("doc-1".into())
        );
    }

    #[test]
    fn claim_gives_another_file_a_new_label() {
        let dir = tempfile::tempdir().unwrap();
        let a = file(dir.path(), "a.md");
        let b = file(dir.path(), "b.md");
        let documents = Documents::default();
        assert_eq!(documents.claim(Some(&a)), Claim::New("doc-1".into()));
        assert_eq!(documents.claim(Some(&b)), Claim::New("doc-2".into()));
    }

    #[test]
    fn claim_reuses_the_empty_window() {
        let documents = Documents::default();
        assert_eq!(documents.claim(None), Claim::New("doc-1".into()));
        assert_eq!(documents.claim(None), Claim::Existing("doc-1".into()));
    }

    #[test]
    fn claim_for_a_file_does_not_take_the_empty_window() {
        let dir = tempfile::tempdir().unwrap();
        let a = file(dir.path(), "a.md");
        let documents = Documents::default();
        documents.claim(None);
        assert_eq!(documents.claim(Some(&a)), Claim::New("doc-2".into()));
    }

    #[test]
    fn claim_accepts_a_missing_file_and_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("missing.md");
        let documents = Documents::default();
        assert_eq!(documents.claim(Some(&missing)), Claim::New("doc-1".into()));
        assert_eq!(
            documents.claim(Some(dir.path())),
            Claim::New("doc-2".into())
        );
        assert_eq!(
            documents.claim(Some(&missing)),
            Claim::Existing("doc-1".into())
        );
    }

    #[test]
    fn labels_are_never_reused() {
        let dir = tempfile::tempdir().unwrap();
        let a = file(dir.path(), "a.md");
        let b = file(dir.path(), "b.md");
        let documents = Documents::default();
        documents.claim(Some(&a));
        documents.remove("doc-1");
        assert_eq!(documents.claim(Some(&b)), Claim::New("doc-2".into()));
        assert_eq!(documents.claim(Some(&a)), Claim::New("doc-3".into()));
    }

    #[test]
    fn set_updates_what_a_window_shows() {
        let dir = tempfile::tempdir().unwrap();
        let a = file(dir.path(), "a.md");
        let b = file(dir.path(), "b.md");
        let documents = Documents::default();
        documents.claim(Some(&a));
        documents.set("doc-1", Some(&b));
        assert_eq!(documents.claim(Some(&b)), Claim::Existing("doc-1".into()));
        assert_eq!(documents.claim(Some(&a)), Claim::New("doc-2".into()));
        documents.set("doc-1", None);
        assert_eq!(documents.document("doc-1"), Some(None));
        assert_eq!(documents.claim(None), Claim::Existing("doc-1".into()));
    }

    #[test]
    fn remove_forgets_the_window() {
        let dir = tempfile::tempdir().unwrap();
        let a = file(dir.path(), "a.md");
        let documents = Documents::default();
        documents.claim(Some(&a));
        assert!(documents.initial("doc-1").is_some());
        documents.remove("doc-1");
        assert_eq!(documents.document("doc-1"), None);
        assert_eq!(documents.initial("doc-1"), None);
    }

    #[test]
    fn initial_is_the_path_the_window_was_opened_with() {
        let documents = Documents::default();
        let path = Path::new(r"C:\Users\DK\Meus Documentos\anotação.md");
        documents.claim(Some(path));
        documents.claim(None);
        assert_eq!(
            documents.initial("doc-1").as_deref(),
            Some(r"C:\Users\DK\Meus Documentos\anotação.md")
        );
        assert_eq!(documents.initial("doc-2"), None);
    }
}
