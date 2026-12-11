//! Watching a document and a folder tree for changes on disk.
//!
//! Each window owns at most one document watcher and one tree watcher; starting
//! one again replaces the previous one, and closing the window ends both.
//! Events go only to the owning window.
//!
//! A watcher is a `notify` watcher plus one thread that debounces: every
//! relevant event restarts a quiet timer, and the callback runs once, after the
//! quiet period (see `Pace` for the tree's floor and ceiling). The thread
//! blocks on a channel (no polling) and is joined when the handle is dropped.

use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use notify::event::{EventKind, ModifyKind};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{Emitter, Window};

use crate::error::AppError;
use crate::files::is_markdown;
use crate::tree::{is_hidden_path, is_ignored_dir};

/// When a watcher reports the events it has seen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Pace {
    /// Silence required after the last event.
    quiet: Duration,
    /// Shortest time between two reports.
    min_gap: Duration,
    /// Longest an event waits for its report, however busy the folder is.
    max_wait: Option<Duration>,
}

impl Pace {
    /// When pending events are reported: once `quiet` has passed since the
    /// last one, or `max_wait` after the first one if that comes sooner; never
    /// sooner than `min_gap` after the previous report.
    fn due(&self, first: Instant, last: Instant, previous: Option<Instant>) -> Instant {
        let mut due = last + self.quiet;
        if let Some(max_wait) = self.max_wait {
            due = due.min(first + max_wait);
        }
        if let Some(previous) = previous {
            due = due.max(previous + self.min_gap);
        }
        due
    }
}

/// A document is reported once its writes stop, however long they go on, so
/// the reader never shows a half-written state.
const DOC_PACE: Pace = Pace {
    quiet: Duration::from_millis(150),
    min_gap: Duration::ZERO,
    max_wait: None,
};

/// Every tree report makes the window list the folder again, which can mean
/// reading many thousands of entries. A busy folder is therefore listed at
/// most every few seconds, and a folder that never goes quiet is still listed
/// now and then, so that a new file shows up.
const TREE_PACE: Pace = Pace {
    quiet: Duration::from_millis(500),
    min_gap: Duration::from_secs(3),
    max_wait: Some(Duration::from_secs(10)),
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DocChange {
    Modified,
    Removed,
}

/// Decides what a quiet period means: a file that exists again after an atomic
/// replace (delete and recreate) is a modification, not a removal.
pub fn settle(exists_after_quiet: bool) -> DocChange {
    if exists_after_quiet {
        DocChange::Modified
    } else {
        DocChange::Removed
    }
}

#[derive(Debug, Clone, Serialize)]
struct DocChangedPayload {
    path: String,
    kind: DocChange,
}

#[derive(Debug, Clone, Serialize)]
struct TreeChangedPayload {
    root: String,
}

enum Msg {
    Event,
    Stop,
}

/// A running watcher. Dropping it stops the watcher and joins its thread.
pub struct WatchHandle {
    watcher: Option<RecommendedWatcher>,
    tx: Sender<Msg>,
    thread: Option<JoinHandle<()>>,
}

impl Drop for WatchHandle {
    fn drop(&mut self) {
        // Stop the source of events first, then the debouncing thread.
        self.watcher.take();
        let _ = self.tx.send(Msg::Stop);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// Starts a debouncing thread and a watcher on `dir`. `is_relevant` runs inside
/// the watcher callback; `on_quiet` runs on the debouncing thread.
///
/// The parent of `dir` is watched too, without recursion, so that `dir` itself
/// being deleted or moved away is seen: on Windows the handle on `dir` follows
/// a moved folder and reports nothing. `is_relevant` gets those events as well:
/// `removes_folder` picks out the ones about `dir`, and every other entry of the
/// parent must be ignored.
fn start(
    dir: &Path,
    mode: RecursiveMode,
    pace: Pace,
    is_relevant: impl Fn(&notify::Event) -> bool + Send + 'static,
    on_quiet: impl Fn() + Send + 'static,
) -> Result<WatchHandle, AppError> {
    if !dir.is_dir() {
        return Err(AppError::NotFound(format!(
            "{}: folder not found",
            dir.display()
        )));
    }
    let (tx, rx) = mpsc::channel::<Msg>();
    let event_tx = tx.clone();
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        // A watcher error or lost events are treated as a change: the caller
        // re-checks the disk.
        let relevant = match &result {
            Ok(event) => event.need_rescan() || is_relevant(event),
            Err(_) => true,
        };
        if relevant {
            let _ = event_tx.send(Msg::Event);
        }
    })
    .map_err(|err| map_notify_error(&err, dir))?;
    watcher
        .watch(dir, mode)
        .map_err(|err| map_notify_error(&err, dir))?;
    if let Some(parent) = dir.parent().filter(|p| !p.as_os_str().is_empty()) {
        // Best effort: a parent that cannot be watched (no permission) only
        // means a moved folder goes unnoticed; a deleted one is still reported
        // by the watch on `dir`.
        let _ = watcher.watch(parent, RecursiveMode::NonRecursive);
    }

    let thread = spawn_debouncer(rx, pace, on_quiet);

    Ok(WatchHandle {
        watcher: Some(watcher),
        tx,
        thread: Some(thread),
    })
}

/// The debouncing thread: collects `Msg::Event`s and runs `on_quiet` when
/// `pace` says they are due, until `Msg::Stop` or the channel closes.
fn spawn_debouncer(
    rx: Receiver<Msg>,
    pace: Pace,
    on_quiet: impl Fn() + Send + 'static,
) -> JoinHandle<()> {
    thread::spawn(move || {
        // First and last event since the previous report, if any is pending.
        let mut pending: Option<(Instant, Instant)> = None;
        let mut previous: Option<Instant> = None;
        loop {
            let msg = match pending {
                Some((first, last)) => {
                    let due = pace.due(first, last, previous);
                    let now = Instant::now();
                    if due <= now {
                        pending = None;
                        on_quiet();
                        previous = Some(Instant::now());
                        continue;
                    }
                    match rx.recv_timeout(due - now) {
                        Ok(msg) => msg,
                        Err(RecvTimeoutError::Timeout) => continue,
                        Err(RecvTimeoutError::Disconnected) => break,
                    }
                }
                None => match rx.recv() {
                    Ok(msg) => msg,
                    Err(_) => break,
                },
            };
            match msg {
                Msg::Event => {
                    let now = Instant::now();
                    pending = Some(pending.map_or((now, now), |(first, _)| (first, now)));
                }
                Msg::Stop => break,
            }
        }
    })
}

fn map_notify_error(err: &notify::Error, path: &Path) -> AppError {
    match &err.kind {
        notify::ErrorKind::PathNotFound => {
            AppError::NotFound(format!("{}: not found", path.display()))
        }
        notify::ErrorKind::Io(io) => AppError::from_io(io, path),
        _ => AppError::Io(format!("{}: {}", path.display(), err)),
    }
}

fn same_name(a: &OsStr, b: &OsStr) -> bool {
    a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
}

/// `true` when `path` is the entry `name` directly inside `dir`. notify
/// reports paths as the watched folder joined with the entry name, so the
/// folder compares exactly; the name ignores case, as Windows does.
fn is_entry(path: &Path, dir: &Path, name: &OsStr) -> bool {
    path.parent() == Some(dir) && path.file_name().is_some_and(|n| same_name(n, name))
}

/// `true` for an event that can make `dir` itself disappear: a removal, or a
/// rename seen from its parent folder.
fn removes_folder(event: &notify::Event, dir: &Path) -> bool {
    let (Some(parent), Some(name)) = (dir.parent(), dir.file_name()) else {
        return false;
    };
    matches!(
        event.kind,
        EventKind::Remove(_) | EventKind::Modify(ModifyKind::Name(_))
    ) && event.paths.iter().any(|p| is_entry(p, parent, name))
}

/// Watches the document's parent folder (so an atomic replace is seen) and
/// reports one `DocChange` after the quiet period. The folder itself being
/// deleted or moved away is reported as `Removed`.
pub fn watch_path(
    path: &Path,
    on_change: impl Fn(DocChange) + Send + 'static,
) -> Result<WatchHandle, AppError> {
    let name = path
        .file_name()
        .ok_or_else(|| AppError::NotFound(format!("{}: not a file path", path.display())))?
        .to_owned();
    let folder = match path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p.to_path_buf(),
        _ => PathBuf::from("."),
    };
    let target = path.to_path_buf();
    let watched = folder.clone();
    start(
        &folder,
        RecursiveMode::NonRecursive,
        DOC_PACE,
        move |event| {
            let touches_document = !matches!(event.kind, EventKind::Access(_))
                && event.paths.iter().any(|p| is_entry(p, &watched, &name));
            touches_document || removes_folder(event, &watched)
        },
        move || on_change(settle(target.exists())),
    )
}

/// Past this many, the files seen to appear are forgotten: their removal then
/// counts again, which costs a relist and nothing else.
const MAX_PASSING_FILES: usize = 10_000;

/// Decides which events of a tree watcher can change the tree.
///
/// A removed path no longer says whether it was a file or a folder, and a
/// folder the lister shows must not linger in the tree. So the filter keeps the
/// paths of other files (not Markdown, not folders) it saw appear: temporary
/// files, downloads and logs then come and go without a relist.
struct TreeFilter {
    root: PathBuf,
    passing: Mutex<HashSet<PathBuf>>,
}

impl TreeFilter {
    fn new(root: &Path) -> Self {
        TreeFilter {
            root: root.to_path_buf(),
            passing: Mutex::new(HashSet::new()),
        }
    }

    /// `true` when the event can change the tree: a creation, removal or rename
    /// of a Markdown file or of a folder the lister shows, or the root itself
    /// being deleted or moved away. Content modifications never count.
    fn affects(&self, event: &notify::Event) -> bool {
        let counts = matches!(
            event.kind,
            EventKind::Create(_) | EventKind::Remove(_) | EventKind::Modify(ModifyKind::Name(_))
        );
        if !counts {
            return false;
        }
        let created = matches!(event.kind, EventKind::Create(_));
        // Every path is looked at, so that each one is remembered or forgotten.
        let mut affects = removes_folder(event, &self.root);
        for path in &event.paths {
            // Events from the parent watch about other entries fall outside the root.
            if let Ok(relative) = path.strip_prefix(&self.root) {
                affects |= self.path_affects(path, relative, created);
            }
        }
        affects
    }

    /// Mirrors the lister: a path inside an ignored or hidden folder never
    /// counts, and the ignored-name rule applies to folders only (`.draft.md` is
    /// listed).
    ///
    /// An editor that saves by replacing the file (delete and recreate, or a
    /// temporary file renamed over it) causes at most one relist per save: the
    /// Markdown name is removed and created again. That relist is bounded and
    /// harmless, so it is accepted.
    fn path_affects(&self, path: &Path, relative: &Path, created: bool) -> bool {
        let Some(name) = relative.file_name() else {
            return false;
        };
        let folders = relative
            .parent()
            .map(Path::components)
            .into_iter()
            .flatten();
        let in_ignored_folder = folders.clone().any(|c| match c {
            Component::Normal(folder) => folder.to_str().is_some_and(is_ignored_dir),
            _ => false,
        });
        if in_ignored_folder {
            return false;
        }
        // Checked from the root down: in a busy hidden folder such as `AppData`
        // the first step already answers.
        let mut folder = self.root.clone();
        for component in folders {
            folder.push(component);
            if is_hidden_path(&folder) {
                return false;
            }
        }
        let ignored_name = name.to_str().is_some_and(is_ignored_dir);
        if path.is_dir() {
            self.passing().remove(path);
            return !ignored_name && !is_hidden_path(path);
        }
        if is_markdown(path) {
            return true;
        }
        if path.exists() {
            // Another kind of file: never in the tree.
            self.remember(path);
            return false;
        }
        // Gone. A file seen to appear, or one created and gone before its
        // creation was looked at, was never in the tree. Anything else could
        // have been a listed folder, so it counts.
        if self.passing().remove(path) {
            return false;
        }
        if created {
            self.remember(path);
            return false;
        }
        !ignored_name
    }

    fn passing(&self) -> MutexGuard<'_, HashSet<PathBuf>> {
        // Plain data: a panic elsewhere must not lock it forever.
        self.passing
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn remember(&self, path: &Path) {
        let mut passing = self.passing();
        if passing.len() >= MAX_PASSING_FILES {
            passing.clear();
        }
        passing.insert(path.to_path_buf());
    }
}

/// Watches `root` recursively and reports once after the quiet period.
pub fn watch_tree_path(
    root: &Path,
    on_change: impl Fn() + Send + 'static,
) -> Result<WatchHandle, AppError> {
    let filter = TreeFilter::new(root);
    start(
        root,
        RecursiveMode::Recursive,
        TREE_PACE,
        move |event| filter.affects(event),
        on_change,
    )
}

/// The two watchers a window can own.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Slot {
    Document,
    Tree,
}

/// One call to `watch_document` or `watch_tree`, numbered when it starts.
pub struct Ticket {
    label: String,
    slot: Slot,
    number: u64,
}

#[derive(Default)]
struct SlotState {
    /// Number of the most recent call; only that call may store its watcher.
    latest: u64,
    handle: Option<WatchHandle>,
}

#[derive(Default)]
struct WindowWatchers {
    document: SlotState,
    tree: SlotState,
}

impl WindowWatchers {
    fn slot(&mut self, slot: Slot) -> &mut SlotState {
        match slot {
            Slot::Document => &mut self.document,
            Slot::Tree => &mut self.tree,
        }
    }
}

#[derive(Default)]
struct Registry {
    /// Last ticket number handed out, shared by all windows so a reused label
    /// never matches a call made for a closed window.
    issued: u64,
    windows: HashMap<String, WindowWatchers>,
}

/// The watchers of every window, keyed by window label.
///
/// The commands are async, so two calls from one window can overlap. Each call
/// takes a ticket when it starts and hands its result back with it; only the
/// most recent call of a slot changes that slot, whatever order they finish in.
/// "Most recent" means the call whose command body started last, which is
/// the order the frontend invoked them unless they were sent at the same time.
#[derive(Default)]
pub struct Watchers {
    registry: Mutex<Registry>,
}

impl Watchers {
    fn lock(&self) -> std::sync::MutexGuard<'_, Registry> {
        self.registry.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Registers a call as the most recent one for this window and slot.
    pub fn begin(&self, label: &str, slot: Slot) -> Ticket {
        let mut registry = self.lock();
        registry.issued += 1;
        let number = registry.issued;
        registry
            .windows
            .entry(label.to_owned())
            .or_default()
            .slot(slot)
            .latest = number;
        Ticket {
            label: label.to_owned(),
            slot,
            number,
        }
    }

    /// Ends a call. If it is still the most recent one, its watcher replaces
    /// the previous one; a failed call leaves the slot empty, so an outdated
    /// watcher never keeps running. An outdated call's watcher is dropped.
    /// Returns the call's own result.
    pub fn finish(
        &self,
        ticket: Ticket,
        started: Result<WatchHandle, AppError>,
    ) -> Result<(), AppError> {
        let (result, mut leftover) = match started {
            Ok(handle) => (Ok(()), Some(handle)),
            Err(err) => (Err(err), None),
        };
        {
            let mut registry = self.lock();
            if let Some(window) = registry.windows.get_mut(&ticket.label) {
                let state = window.slot(ticket.slot);
                if state.latest == ticket.number {
                    leftover = std::mem::replace(&mut state.handle, leftover);
                }
            }
        }
        drop(leftover); // joined outside the lock
        result
    }

    /// Ends both watchers of a window.
    pub fn clear(&self, label: &str) {
        let old = self.lock().windows.remove(label);
        drop(old);
    }
}

#[tauri::command]
pub async fn watch_document(
    window: Window,
    watchers: tauri::State<'_, Watchers>,
    path: String,
) -> Result<(), AppError> {
    let ticket = watchers.begin(window.label(), Slot::Document);
    let target = window.label().to_owned();
    let emitter = window.clone();
    let reported = path.clone();
    let started = watch_path(Path::new(&path), move |kind| {
        let payload = DocChangedPayload {
            path: reported.clone(),
            kind,
        };
        let _ = emitter.emit_to(target.as_str(), "doc-changed", payload);
    });
    watchers.finish(ticket, started)
}

#[tauri::command]
pub async fn watch_tree(
    window: Window,
    watchers: tauri::State<'_, Watchers>,
    root: String,
) -> Result<(), AppError> {
    let ticket = watchers.begin(window.label(), Slot::Tree);
    let target = window.label().to_owned();
    let emitter = window.clone();
    let reported = root.clone();
    let started = watch_tree_path(Path::new(&root), move || {
        let payload = TreeChangedPayload {
            root: reported.clone(),
        };
        let _ = emitter.emit_to(target.as_str(), "tree-changed", payload);
    });
    watchers.finish(ticket, started)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::Arc;
    use std::sync::mpsc::Receiver;

    /// Upper bound for an expected event; generous because builds may run in parallel.
    const WAIT: Duration = Duration::from_secs(10);
    /// Margin in which a second event must not arrive; several times the debounce.
    const QUIET_MARGIN: Duration = Duration::from_millis(900);

    fn doc_watch(path: &Path) -> (WatchHandle, Receiver<DocChange>) {
        let (tx, rx) = mpsc::channel();
        let handle = watch_path(path, move |c| {
            let _ = tx.send(c);
        })
        .unwrap();
        (handle, rx)
    }

    fn tree_watch(root: &Path) -> (WatchHandle, Receiver<()>) {
        let (tx, rx) = mpsc::channel();
        let handle = watch_tree_path(root, move || {
            let _ = tx.send(());
        })
        .unwrap();
        (handle, rx)
    }

    fn expect_exactly_one<T: std::fmt::Debug>(rx: &Receiver<T>) -> T {
        let first = rx.recv_timeout(WAIT).expect("no event arrived");
        assert!(
            rx.recv_timeout(QUIET_MARGIN).is_err(),
            "a second event arrived after {first:?}"
        );
        first
    }

    fn doc(dir: &Path) -> PathBuf {
        let path = dir.join("doc.md");
        fs::write(&path, "one").unwrap();
        path
    }

    #[test]
    fn settle_maps_existence_to_change() {
        assert_eq!(settle(true), DocChange::Modified);
        assert_eq!(settle(false), DocChange::Removed);
    }

    #[test]
    fn modification_emits_modified() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let (_handle, rx) = doc_watch(&path);
        fs::write(&path, "two").unwrap();
        assert_eq!(expect_exactly_one(&rx), DocChange::Modified);
    }

    #[test]
    fn burst_emits_once() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let (_handle, rx) = doc_watch(&path);
        for i in 0..10 {
            fs::write(&path, format!("write {i}")).unwrap();
            thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(expect_exactly_one(&rx), DocChange::Modified);
    }

    #[test]
    fn atomic_replace_is_modified() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let (_handle, rx) = doc_watch(&path);
        fs::remove_file(&path).unwrap();
        thread::sleep(Duration::from_millis(20));
        fs::write(&path, "replaced").unwrap();
        assert_eq!(expect_exactly_one(&rx), DocChange::Modified);
    }

    #[test]
    fn rename_over_the_document_is_modified() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let temp = dir.path().join("doc.md.tmp");
        fs::write(&temp, "saved").unwrap();
        let (_handle, rx) = doc_watch(&path);
        fs::rename(&temp, &path).unwrap();
        assert_eq!(expect_exactly_one(&rx), DocChange::Modified);
    }

    #[test]
    fn removal_emits_removed() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let (_handle, rx) = doc_watch(&path);
        fs::remove_file(&path).unwrap();
        assert_eq!(expect_exactly_one(&rx), DocChange::Removed);
    }

    #[test]
    fn renaming_away_emits_removed() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let (_handle, rx) = doc_watch(&path);
        fs::rename(&path, dir.path().join("other.md")).unwrap();
        assert_eq!(expect_exactly_one(&rx), DocChange::Removed);
    }

    #[test]
    fn file_name_match_ignores_case() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let (_handle, rx) = doc_watch(&dir.path().join("DOC.MD"));
        fs::write(&path, "two").unwrap();
        assert_eq!(expect_exactly_one(&rx), DocChange::Modified);
    }

    #[test]
    fn other_files_in_the_folder_are_ignored() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let (_handle, rx) = doc_watch(&path);
        fs::write(dir.path().join("other.md"), "x").unwrap();
        fs::write(dir.path().join("another.md"), "y").unwrap();
        assert!(rx.recv_timeout(QUIET_MARGIN).is_err());
        // The watcher is alive: a change to the watched file still arrives.
        fs::write(&path, "two").unwrap();
        assert_eq!(expect_exactly_one(&rx), DocChange::Modified);
    }

    #[test]
    fn missing_folder_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("nope").join("doc.md");
        assert!(matches!(
            watch_path(&missing, |_| {}),
            Err(AppError::NotFound(_))
        ));
        assert!(matches!(
            watch_tree_path(&dir.path().join("nope"), || {}),
            Err(AppError::NotFound(_))
        ));
    }

    #[test]
    fn dropping_the_handle_stops_the_thread() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let token = Arc::new(());
        let held = Arc::clone(&token);
        let handle = watch_path(&path, move |_| {
            let _keep = &held;
        })
        .unwrap();
        assert_eq!(Arc::strong_count(&token), 2);
        drop(handle);
        // The callback lives on the watcher thread, which is joined on drop.
        assert_eq!(Arc::strong_count(&token), 1);

        let held = Arc::clone(&token);
        let handle = watch_tree_path(dir.path(), move || {
            let _keep = &held;
        })
        .unwrap();
        assert_eq!(Arc::strong_count(&token), 2);
        drop(handle);
        assert_eq!(Arc::strong_count(&token), 1);
    }

    #[test]
    fn replacing_and_clearing_end_the_previous_watchers() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let token = Arc::new(());
        let make_doc = || {
            let held = Arc::clone(&token);
            watch_path(&path, move |_| {
                let _keep = &held;
            })
            .unwrap()
        };
        let make_tree = || {
            let held = Arc::clone(&token);
            watch_tree_path(dir.path(), move || {
                let _keep = &held;
            })
            .unwrap()
        };
        let watchers = Watchers::default();
        let set = |label: &str, slot: Slot, handle: WatchHandle| {
            let ticket = watchers.begin(label, slot);
            watchers.finish(ticket, Ok(handle)).unwrap();
        };
        set("a", Slot::Document, make_doc());
        set("a", Slot::Tree, make_tree());
        set("b", Slot::Document, make_doc());
        assert_eq!(Arc::strong_count(&token), 4);
        set("a", Slot::Document, make_doc()); // replaces the first
        assert_eq!(Arc::strong_count(&token), 4);
        set("a", Slot::Tree, make_tree());
        assert_eq!(Arc::strong_count(&token), 4);
        watchers.clear("a");
        assert_eq!(Arc::strong_count(&token), 2); // only "b" is left
        watchers.clear("b");
        assert_eq!(Arc::strong_count(&token), 1);
    }

    #[test]
    fn tree_creating_a_markdown_file_emits_once() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("sub")).unwrap();
        let (_handle, rx) = tree_watch(dir.path());
        fs::write(dir.path().join("sub").join("a.md"), "x").unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_burst_emits_once() {
        let dir = tempfile::tempdir().unwrap();
        let (_handle, rx) = tree_watch(dir.path());
        for i in 0..10 {
            fs::write(dir.path().join(format!("n{i}.md")), "x").unwrap();
            thread::sleep(Duration::from_millis(5));
        }
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_creating_and_removing_a_folder_emit() {
        let dir = tempfile::tempdir().unwrap();
        let (_handle, rx) = tree_watch(dir.path());
        fs::create_dir(dir.path().join("docs")).unwrap();
        expect_exactly_one(&rx);
        fs::remove_dir(dir.path().join("docs")).unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_removing_a_markdown_file_emits() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.md");
        fs::write(&file, "x").unwrap();
        let (_handle, rx) = tree_watch(dir.path());
        fs::remove_file(&file).unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_renaming_a_markdown_file_emits() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.md");
        fs::write(&file, "x").unwrap();
        let (_handle, rx) = tree_watch(dir.path());
        fs::rename(&file, dir.path().join("b.md")).unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_ignores_content_changes_other_files_and_ignored_folders() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.md");
        fs::write(&file, "x").unwrap();
        fs::create_dir(dir.path().join("node_modules")).unwrap();
        fs::create_dir(dir.path().join(".git")).unwrap();
        let (_handle, rx) = tree_watch(dir.path());
        fs::write(&file, "changed").unwrap(); // content only
        fs::write(dir.path().join("notes.txt"), "x").unwrap(); // not Markdown
        fs::write(dir.path().join("node_modules").join("p.md"), "x").unwrap();
        fs::create_dir(dir.path().join("node_modules").join("deep")).unwrap();
        fs::write(dir.path().join(".git").join("q.md"), "x").unwrap();
        assert!(
            rx.recv_timeout(Duration::from_millis(1500)).is_err(),
            "an ignored change was reported"
        );
        // The watcher is alive: a real change still arrives.
        fs::write(dir.path().join("real.md"), "x").unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_ignores_other_files_that_come_and_go() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("sub")).unwrap();
        let (_handle, rx) = tree_watch(dir.path());
        // What downloads, logs and editors do all the time beside the documents.
        for (i, folder) in [dir.path().to_path_buf(), dir.path().join("sub")]
            .iter()
            .enumerate()
        {
            let temp = folder.join(format!("t{i}.tmp"));
            fs::write(&temp, "x").unwrap();
            thread::sleep(Duration::from_millis(100));
            fs::remove_file(&temp).unwrap();
            // Gone before its creation is looked at.
            let quick = folder.join(format!("q{i}.log"));
            fs::write(&quick, "x").unwrap();
            fs::remove_file(&quick).unwrap();
        }
        let partial = dir.path().join("report.pdf.part");
        fs::write(&partial, "x").unwrap();
        thread::sleep(Duration::from_millis(100));
        fs::rename(&partial, dir.path().join("report.pdf")).unwrap();
        assert!(
            rx.recv_timeout(Duration::from_millis(1500)).is_err(),
            "a file the tree never shows was reported"
        );
        fs::write(dir.path().join("real.md"), "x").unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_dot_prefixed_markdown_file_emits_once() {
        let dir = tempfile::tempdir().unwrap();
        let (_handle, rx) = tree_watch(dir.path());
        // The lister shows `.draft.md`; only folders with such names are ignored.
        fs::write(dir.path().join(".draft.md"), "x").unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_markdown_file_in_a_dot_folder_is_ignored() {
        let dir = tempfile::tempdir().unwrap();
        let (_handle, rx) = tree_watch(dir.path());
        fs::create_dir(dir.path().join(".cache")).unwrap();
        fs::write(dir.path().join(".cache").join("x.md"), "x").unwrap();
        assert!(
            rx.recv_timeout(Duration::from_millis(1500)).is_err(),
            "a change inside an ignored folder was reported"
        );
        fs::write(dir.path().join("real.md"), "x").unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_ignores_changes_inside_hidden_folders() {
        let dir = tempfile::tempdir().unwrap();
        let hidden = dir.path().join("AppData");
        fs::create_dir_all(hidden.join("Local")).unwrap();
        crate::tree::tests::hide(&hidden);
        let (_handle, rx) = tree_watch(dir.path());
        // What a busy profile does all the time, out of sight.
        fs::write(hidden.join("Local").join("x.md"), "x").unwrap();
        fs::create_dir(hidden.join("Local").join("cache")).unwrap();
        fs::write(hidden.join("Local").join("t.tmp"), "x").unwrap();
        fs::remove_file(hidden.join("Local").join("t.tmp")).unwrap();
        fs::remove_dir(hidden.join("Local").join("cache")).unwrap();
        assert!(
            rx.recv_timeout(Duration::from_millis(1500)).is_err(),
            "a change inside a hidden folder was reported"
        );
        fs::write(dir.path().join("real.md"), "x").unwrap();
        expect_exactly_one(&rx);
    }

    /// The pace of a test watcher: short, so that tests stay quick.
    const TEST_PACE: Pace = Pace {
        quiet: Duration::from_millis(60),
        min_gap: Duration::from_millis(250),
        max_wait: Some(Duration::from_millis(400)),
    };

    #[test]
    fn pace_reports_after_the_quiet_period() {
        let t0 = Instant::now();
        let at = |ms: u64| t0 + Duration::from_millis(ms);
        assert_eq!(TEST_PACE.due(at(0), at(10), None), at(70));
    }

    #[test]
    fn pace_reports_a_continuous_stream_at_the_ceiling() {
        let t0 = Instant::now();
        let at = |ms: u64| t0 + Duration::from_millis(ms);
        // Events never stop for 60 ms: the first one still waits no more than 400 ms.
        assert_eq!(TEST_PACE.due(at(0), at(390), None), at(400));
    }

    #[test]
    fn pace_keeps_a_floor_after_the_previous_report() {
        let t0 = Instant::now();
        let at = |ms: u64| t0 + Duration::from_millis(ms);
        // Reported at 100; an event at 110 would be due at 170, but not before 350.
        assert_eq!(TEST_PACE.due(at(110), at(110), Some(at(100))), at(350));
        // A report long ago sets no floor.
        assert_eq!(TEST_PACE.due(at(1000), at(1000), Some(at(0))), at(1060));
    }

    #[test]
    fn documents_wait_for_quiet_and_trees_have_a_floor_and_a_ceiling() {
        assert_eq!(DOC_PACE.max_wait, None);
        assert_eq!(DOC_PACE.min_gap, Duration::ZERO);
        assert!(TREE_PACE.min_gap >= Duration::from_secs(2));
        let ceiling = TREE_PACE.max_wait.expect("a tree has a ceiling");
        assert!(ceiling > TREE_PACE.min_gap && ceiling <= Duration::from_secs(15));
    }

    #[test]
    fn a_continuous_stream_is_reported_now_and_then_with_a_floor_between_reports() {
        let (tx, rx) = mpsc::channel::<Msg>();
        let (report_tx, reports) = mpsc::channel::<Instant>();
        let thread = spawn_debouncer(rx, TEST_PACE, move || {
            let _ = report_tx.send(Instant::now());
        });
        let start = Instant::now();
        while start.elapsed() < Duration::from_millis(1500) {
            tx.send(Msg::Event).unwrap();
            thread::sleep(Duration::from_millis(15));
        }
        let during: Vec<Instant> = reports.try_iter().collect();
        assert!(
            during.len() >= 2,
            "a stream without a quiet period was reported {} times",
            during.len()
        );
        for pair in during.windows(2) {
            assert!(pair[1] - pair[0] >= TEST_PACE.min_gap, "reports too close");
        }
        tx.send(Msg::Stop).unwrap();
        thread.join().unwrap();
    }

    #[test]
    fn tree_removing_the_root_emits() {
        let parent = tempfile::tempdir().unwrap();
        let root = parent.path().join("root");
        fs::create_dir(&root).unwrap();
        let (_handle, rx) = tree_watch(&root);
        fs::remove_dir(&root).unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_moving_the_root_away_emits() {
        let parent = tempfile::tempdir().unwrap();
        let root = parent.path().join("root");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("a.md"), "x").unwrap();
        let (_handle, rx) = tree_watch(&root);
        fs::rename(&root, parent.path().join("moved")).unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn tree_ignores_changes_next_to_the_root() {
        let parent = tempfile::tempdir().unwrap();
        let root = parent.path().join("root");
        fs::create_dir(&root).unwrap();
        let (_handle, rx) = tree_watch(&root);
        fs::write(parent.path().join("beside.md"), "x").unwrap();
        fs::create_dir(parent.path().join("sibling")).unwrap();
        fs::rename(parent.path().join("sibling"), parent.path().join("renamed")).unwrap();
        assert!(
            rx.recv_timeout(Duration::from_millis(1500)).is_err(),
            "a change outside the root was reported"
        );
        fs::write(root.join("real.md"), "x").unwrap();
        expect_exactly_one(&rx);
    }

    #[test]
    fn moving_the_document_folder_away_emits_removed() {
        let parent = tempfile::tempdir().unwrap();
        let folder = parent.path().join("folder");
        fs::create_dir(&folder).unwrap();
        let path = doc(&folder);
        let (_handle, rx) = doc_watch(&path);
        fs::rename(&folder, parent.path().join("moved")).unwrap();
        assert_eq!(expect_exactly_one(&rx), DocChange::Removed);
    }

    #[test]
    fn deleting_the_document_folder_emits_removed() {
        let parent = tempfile::tempdir().unwrap();
        let folder = parent.path().join("folder");
        fs::create_dir(&folder).unwrap();
        let path = doc(&folder);
        let (_handle, rx) = doc_watch(&path);
        fs::remove_dir_all(&folder).unwrap();
        assert_eq!(expect_exactly_one(&rx), DocChange::Removed);
    }

    #[test]
    fn files_next_to_the_document_folder_are_ignored() {
        let parent = tempfile::tempdir().unwrap();
        let folder = parent.path().join("folder");
        fs::create_dir(&folder).unwrap();
        let path = doc(&folder);
        let (_handle, rx) = doc_watch(&path);
        // Same name as the document, one level up.
        fs::write(parent.path().join("doc.md"), "x").unwrap();
        fs::remove_file(parent.path().join("doc.md")).unwrap();
        fs::create_dir(parent.path().join("other")).unwrap();
        fs::remove_dir(parent.path().join("other")).unwrap();
        assert!(rx.recv_timeout(QUIET_MARGIN).is_err());
        fs::write(&path, "two").unwrap();
        assert_eq!(expect_exactly_one(&rx), DocChange::Modified);
    }

    /// A watcher whose callback holds `token`, so `Arc::strong_count` tells
    /// how many such watchers are alive.
    fn counted(path: &Path, token: &Arc<()>) -> Result<WatchHandle, AppError> {
        let held = Arc::clone(token);
        watch_path(path, move |_| {
            let _keep = &held;
        })
    }

    #[test]
    fn the_latest_call_wins_when_calls_finish_out_of_order() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let older = Arc::new(());
        let newer = Arc::new(());
        let watchers = Watchers::default();
        let first = watchers.begin("main", Slot::Document);
        let second = watchers.begin("main", Slot::Document);
        watchers.finish(second, counted(&path, &newer)).unwrap();
        watchers.finish(first, counted(&path, &older)).unwrap();
        // The older call finished last but was outdated: its watcher is gone.
        assert_eq!(Arc::strong_count(&older), 1);
        assert_eq!(Arc::strong_count(&newer), 2);

        let tree_older = Arc::new(());
        let tree_newer = Arc::new(());
        let tree = |token: &Arc<()>| {
            let held = Arc::clone(token);
            watch_tree_path(dir.path(), move || {
                let _keep = &held;
            })
        };
        let first = watchers.begin("main", Slot::Tree);
        let second = watchers.begin("main", Slot::Tree);
        watchers.finish(second, tree(&tree_newer)).unwrap();
        watchers.finish(first, tree(&tree_older)).unwrap();
        assert_eq!(Arc::strong_count(&tree_older), 1);
        assert_eq!(Arc::strong_count(&tree_newer), 2);
        // The slots are independent: the document watcher was kept.
        assert_eq!(Arc::strong_count(&newer), 2);

        watchers.clear("main");
        assert_eq!(Arc::strong_count(&newer), 1);
        assert_eq!(Arc::strong_count(&tree_newer), 1);
    }

    #[test]
    fn a_failed_call_ends_the_previous_watcher() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let token = Arc::new(());
        let watchers = Watchers::default();
        let ticket = watchers.begin("main", Slot::Document);
        watchers.finish(ticket, counted(&path, &token)).unwrap();
        assert_eq!(Arc::strong_count(&token), 2);
        let missing = dir.path().join("nope").join("doc.md");
        let ticket = watchers.begin("main", Slot::Document);
        let result = watchers.finish(ticket, counted(&missing, &token));
        assert!(matches!(result, Err(AppError::NotFound(_))));
        assert_eq!(Arc::strong_count(&token), 1);
    }

    #[test]
    fn an_outdated_failure_keeps_the_latest_watcher() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let token = Arc::new(());
        let watchers = Watchers::default();
        let outdated = watchers.begin("main", Slot::Document);
        let latest = watchers.begin("main", Slot::Document);
        watchers.finish(latest, counted(&path, &token)).unwrap();
        let missing = dir.path().join("nope").join("doc.md");
        assert!(
            watchers
                .finish(outdated, counted(&missing, &token))
                .is_err()
        );
        assert_eq!(Arc::strong_count(&token), 2);
        watchers.clear("main");
        assert_eq!(Arc::strong_count(&token), 1);
    }

    #[test]
    fn a_call_finishing_after_its_window_closed_is_dropped() {
        let dir = tempfile::tempdir().unwrap();
        let path = doc(dir.path());
        let token = Arc::new(());
        let watchers = Watchers::default();
        let ticket = watchers.begin("main", Slot::Document);
        watchers.clear("main");
        // A new window may reuse the label; the old call is still outdated.
        let _reused = watchers.begin("main", Slot::Document);
        watchers.finish(ticket, counted(&path, &token)).unwrap();
        assert_eq!(Arc::strong_count(&token), 1);

        let ticket = watchers.begin("other", Slot::Tree);
        watchers.clear("other");
        let held = Arc::clone(&token);
        let tree = watch_tree_path(dir.path(), move || {
            let _keep = &held;
        });
        watchers.finish(ticket, tree).unwrap();
        assert_eq!(Arc::strong_count(&token), 1);
    }

    #[test]
    fn payloads_are_camel_case_json() {
        let doc = DocChangedPayload {
            path: "C:\\docs\\a.md".into(),
            kind: DocChange::Modified,
        };
        assert_eq!(
            serde_json::to_value(&doc).unwrap(),
            serde_json::json!({"path": "C:\\docs\\a.md", "kind": "modified"})
        );
        let removed = DocChangedPayload {
            path: "a.md".into(),
            kind: DocChange::Removed,
        };
        assert_eq!(
            serde_json::to_value(&removed).unwrap(),
            serde_json::json!({"path": "a.md", "kind": "removed"})
        );
        let tree = TreeChangedPayload {
            root: "C:\\docs".into(),
        };
        assert_eq!(
            serde_json::to_value(&tree).unwrap(),
            serde_json::json!({"root": "C:\\docs"})
        );
    }
}
