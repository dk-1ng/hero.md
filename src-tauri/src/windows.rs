//! Document windows and the registry that tells which window shows which file.
//!
//! Windows are created here, programmatically, with labels `doc-1`, `doc-2`, …
//! The counter never reuses a label within a process. Opening a document that a
//! window already shows brings that window forward instead of making another.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use tauri::webview::NewWindowResponse;
use tauri::window::Color;
use tauri::{
    AppHandle, Manager, PhysicalPosition, Theme, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window,
};
use tauri_plugin_store::StoreExt;

use crate::error::AppError;
use crate::timing;

const DEFAULT_SIZE: (f64, f64) = (960.0, 720.0);
const MIN_SIZE: (f64, f64) = (480.0, 360.0);
/// How far a new window moves off one that already sits at its place, in
/// logical pixels: the height of the title bar (`--title-bar-height`).
const CASCADE_STEP: f64 = 32.0;

/// Where a new window goes: the restored place, or one step down and to the
/// right for each window that already sits exactly there, so that it never
/// covers another pixel for pixel.
fn cascade(restored: (i32, i32), taken: &[(i32, i32)], step: i32) -> (i32, i32) {
    let mut at = restored;
    for _ in 0..taken.len() {
        if !taken.contains(&at) {
            break;
        }
        at = (at.0 + step, at.1 + step);
    }
    at
}

/// Every window restores one shared place; a window opened while another
/// still sits there is moved off it.
fn move_off_other_windows(app: &AppHandle, window: &WebviewWindow) {
    if window.is_maximized().unwrap_or(false) {
        return;
    }
    let Ok(at) = window.outer_position() else {
        return;
    };
    let taken: Vec<(i32, i32)> = app
        .webview_windows()
        .iter()
        .filter(|(label, _)| label.as_str() != window.label() && label.starts_with("doc-"))
        .filter_map(|(_, other)| other.outer_position().ok())
        .map(|p| (p.x, p.y))
        .collect();
    let step = (CASCADE_STEP * window.scale_factor().unwrap_or(1.0)).round() as i32;
    let to = cascade((at.x, at.y), &taken, step);
    if to != (at.x, at.y) {
        let _ = window.set_position(PhysicalPosition::new(to.0, to.1));
    }
}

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

/// The preferences file the interface keeps (src/lib/platform/prefs.ts).
const PREFS_FILE: &str = "prefs.json";

/// The theme the user picked, as the interface stores it under `theme`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThemeChoice {
    System,
    Light,
    Dark,
}

impl ThemeChoice {
    /// Anything but the exact names the interface writes means "follow the system".
    pub fn from_stored(value: Option<&str>) -> Self {
        match value {
            Some("light") => Self::Light,
            Some("dark") => Self::Dark,
            _ => Self::System,
        }
    }

    /// Whether this choice puts the dark theme on screen, given the system's preference.
    pub fn is_dark(self, system_dark: bool) -> bool {
        match self {
            Self::System => system_dark,
            Self::Light => false,
            Self::Dark => true,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Light => "light",
            Self::Dark => "dark",
        }
    }
}

fn stored_theme(app: &AppHandle) -> ThemeChoice {
    let stored = app
        .store(PREFS_FILE)
        .ok()
        .and_then(|store| store.get("theme"));
    ThemeChoice::from_stored(stored.as_ref().and_then(|value| value.as_str()))
}

/// Runs before any page script: hands the stored choice to the theme module
/// (src/lib/theme/theme.svelte.ts) and sets `data-theme` as soon as `<html>`
/// exists, so the first frame is already in the chosen theme.
fn startup_script(choice: ThemeChoice) -> String {
    let choice = choice.name();
    format!(
        r#"(function () {{
  var choice = "{choice}";
  window.__HERO_MD_THEME__ = choice;
  var resolved = choice === "system"
    ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : choice;
  function apply() {{
    var root = document.documentElement;
    if (root && !root.dataset.theme) root.dataset.theme = resolved;
    return !!root;
  }}
  if (!apply()) {{
    new MutationObserver(function (_, observer) {{
      if (apply()) observer.disconnect();
    }}).observe(document, {{ childList: true }});
  }}
}})();"#
    )
}

/// The page ground of each theme (`--bg` in light.css and dark.css), opaque.
fn ground(dark: bool) -> Color {
    if dark {
        Color(0x1f, 0x20, 0x23, 255)
    } else {
        Color(0xff, 0xff, 0xff, 255)
    }
}

/// The dev server's port (`devUrl` in tauri.conf.json).
const DEV_PORT: u16 = 1420;

/// Whether the webview may navigate to `url`: only the app's own pages.
/// `about:blank` is not one: a diagram link that Mermaid turns into it would
/// blank the window. A link in a document never gets here (the reading view
/// stops the click), so this is the second line: whatever else asks the page
/// to leave it is refused. The dev server counts as the app only in a debug build.
fn is_app_url(url: &Url, dev: bool) -> bool {
    match url.scheme() {
        "tauri" => true,
        "http" | "https" => match url.host_str() {
            Some("tauri.localhost") => true,
            Some("127.0.0.1" | "localhost") => dev && url.port() == Some(DEV_PORT),
            _ => false,
        },
        _ => false,
    }
}

fn create(app: &AppHandle, label: &str) -> Result<(), AppError> {
    let fail = |err: tauri::Error| AppError::Io(format!("window {label}: {err}"));
    let choice = stored_theme(app);
    let dark = choice.is_dark(system_prefers_dark());
    // The ground is set at creation: restoring a maximized window shows it
    // while it is still being built, and it must not be white then.
    let mut builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()));
    if let Some(script) = timing::window_script(app.state::<timing::Timing>().is_on()) {
        builder = builder.initialization_script(script);
    }
    let window = builder
        .title("hero.md")
        .decorations(false)
        .visible(false)
        .background_color(ground(dark))
        .inner_size(DEFAULT_SIZE.0, DEFAULT_SIZE.1)
        .min_inner_size(MIN_SIZE.0, MIN_SIZE.1)
        .initialization_script(startup_script(choice))
        // No browser shortcuts (F5, Ctrl+R, Ctrl+P, F3, …): a reload would bring
        // back the window's first document. Clipboard and caret keys still work.
        .browser_accelerator_keys(false)
        .on_navigation(|url| is_app_url(url, cfg!(debug_assertions)))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()
        .map_err(fail)?;
    if choice == ThemeChoice::System {
        // An undecorated window that was given no theme reports the system's,
        // which also counts high contrast; trust it over the registry value.
        if let Ok(theme) = window.theme() {
            let reported = theme == Theme::Dark;
            if reported != dark {
                let _ = window.set_background_color(Some(ground(reported)));
            }
        }
    }
    move_off_other_windows(app, &window);
    // A window left hidden could never be closed and would keep the process alive.
    window.show().map_err(fail)
}

/// Whether Windows asks apps to be dark (Settings, Personalization, Colors).
fn system_prefers_dark() -> bool {
    let setting = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
        .and_then(|key| key.get_value::<u32, _>("AppsUseLightTheme"))
        .ok();
    dark_from_setting(setting)
}

/// `AppsUseLightTheme` is 0 for dark apps; when it is missing, apps are light.
fn dark_from_setting(apps_use_light_theme: Option<u32>) -> bool {
    apps_use_light_theme == Some(0)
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

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    #[test]
    fn the_app_may_navigate_to_its_own_pages_only() {
        assert!(is_app_url(&url("http://tauri.localhost/index.html"), false));
        assert!(is_app_url(&url("https://tauri.localhost/"), false));
        assert!(is_app_url(&url("tauri://localhost/index.html"), false));
        for outside in [
            "https://example.com/",
            "http://tauri.localhost.evil.com/",
            "https://example.com/tauri.localhost",
            "file:///C:/x.html",
            "javascript:alert(1)",
            "data:text/html,x",
            "mailto:a@b.c",
            "about:srcdoc",
            "about:blank",
        ] {
            assert!(!is_app_url(&url(outside), true), "{outside}");
        }
    }

    #[test]
    fn the_dev_server_is_the_app_only_in_a_debug_build() {
        assert!(is_app_url(&url("http://127.0.0.1:1420/"), true));
        assert!(is_app_url(&url("http://localhost:1420/index.html"), true));
        assert!(!is_app_url(&url("http://127.0.0.1:1420/"), false));
        assert!(!is_app_url(&url("http://127.0.0.1:8080/"), true));
    }

    #[test]
    fn a_new_window_keeps_the_restored_place_when_it_is_free() {
        assert_eq!(cascade((100, 80), &[(300, 300)], 32), (100, 80));
        assert_eq!(cascade((100, 80), &[], 32), (100, 80));
    }

    #[test]
    fn a_new_window_moves_off_windows_that_sit_exactly_there() {
        assert_eq!(cascade((100, 80), &[(100, 80)], 32), (132, 112));
        // Already one step down too: one more.
        assert_eq!(cascade((100, 80), &[(132, 112), (100, 80)], 32), (164, 144));
    }

    #[test]
    fn the_step_is_the_title_bar_height() {
        let tokens = include_str!("../../src/lib/theme/tokens.css");
        assert!(tokens.contains(&format!("--title-bar-height: {}px;", CASCADE_STEP)));
    }

    #[test]
    fn stored_theme_is_read_strictly() {
        assert_eq!(ThemeChoice::from_stored(Some("dark")), ThemeChoice::Dark);
        assert_eq!(ThemeChoice::from_stored(Some("light")), ThemeChoice::Light);
        assert_eq!(
            ThemeChoice::from_stored(Some("system")),
            ThemeChoice::System
        );
        assert_eq!(ThemeChoice::from_stored(Some("azul")), ThemeChoice::System);
        assert_eq!(ThemeChoice::from_stored(Some("Dark")), ThemeChoice::System);
        assert_eq!(ThemeChoice::from_stored(None), ThemeChoice::System);
    }

    #[test]
    fn windows_asks_for_dark_only_when_apps_use_light_theme_is_zero() {
        assert!(dark_from_setting(Some(0)));
        assert!(!dark_from_setting(Some(1)));
        // Without the setting, Windows draws apps light.
        assert!(!dark_from_setting(None));
    }

    #[test]
    fn a_fixed_choice_ignores_the_system_and_system_follows_it() {
        assert!(ThemeChoice::Dark.is_dark(false));
        assert!(!ThemeChoice::Light.is_dark(true));
        assert!(ThemeChoice::System.is_dark(true));
        assert!(!ThemeChoice::System.is_dark(false));
    }

    #[test]
    fn startup_script_hands_the_choice_to_the_page() {
        for (choice, name) in [
            (ThemeChoice::System, "system"),
            (ThemeChoice::Light, "light"),
            (ThemeChoice::Dark, "dark"),
        ] {
            let script = startup_script(choice);
            assert!(
                script.contains(&format!("var choice = \"{name}\";")),
                "{script}"
            );
            assert!(script.contains("__HERO_MD_THEME__ = choice"), "{script}");
            assert!(script.contains("dataset.theme"), "{script}");
        }
    }

    #[test]
    fn window_ground_matches_the_page_ground_of_each_theme() {
        let light = include_str!("../../src/lib/theme/light.css");
        let dark = include_str!("../../src/lib/theme/dark.css");
        let hex = |c: Color| format!("--bg: #{:02x}{:02x}{:02x};", c.0, c.1, c.2);
        assert!(light.contains(&hex(ground(false))));
        assert!(dark.contains(&hex(ground(true))));
        assert_eq!(ground(true).3, 255);
        assert_eq!(ground(false).3, 255);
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
