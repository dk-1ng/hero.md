mod editor;
mod error;
mod files;
mod launch;
mod timing;
mod tree;
mod watch;
mod windows;

use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

pub fn run() {
    let timing = timing::Timing::from_env();
    tauri::Builder::default()
        // Registered first: a second launch must be handed over before anything else starts.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let paths = launch::parse_launch_args(&args, std::path::Path::new(&cwd));
            let app = app.clone();
            // Creating a window blocks until the event loop answers, and this
            // callback may run on that loop's thread: do it elsewhere.
            tauri::async_runtime::spawn_blocking(move || windows::open_all(&app, &paths));
        }))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                // Size, position and maximized state only; never visibility or decorations.
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                // Every document window shares one remembered geometry.
                .map_label(|_| "doc")
                .build(),
        )
        // Preferences; windows read the stored theme from it before they show.
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(timing)
        .manage(watch::Watchers::default())
        .manage(windows::Documents::default())
        .setup(|app| {
            let args = launch::args_lossy(std::env::args_os());
            let cwd = std::env::current_dir().unwrap_or_default();
            let paths = launch::parse_launch_args(&args, &cwd);
            let handle = app.handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                windows::open_all(&handle, &paths);
                // Without a window nothing could ever close, and the process would stay.
                if handle.webview_windows().is_empty() {
                    handle.exit(1);
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // A closed window ends its document and tree watchers. This runs on
            // the main thread and joins the watcher threads, which is safe only
            // because their callbacks never wait for the main thread (`emit_to`
            // just posts to the event loop); keep blocking calls out of them.
            if let tauri::WindowEvent::Destroyed = event {
                window.state::<watch::Watchers>().clear(window.label());
                window.state::<windows::Documents>().remove(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            editor::open_in_editor,
            files::read_document,
            tree::list_tree,
            watch::watch_document,
            watch::watch_tree,
            windows::initial_document,
            windows::set_window_document,
            windows::open_window,
            timing::report_first_content
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod capability_tests {
    use std::path::{Path, PathBuf};
    use tauri::utils::config::FsScope;

    /// The paths the capability lets `opener:allow-open-path` open.
    fn open_path_patterns() -> Vec<PathBuf> {
        let capability: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
        let entry = capability["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["identifier"] == "opener:allow-open-path")
            .expect("the capability scopes open_path");
        entry["allow"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| PathBuf::from(e["path"].as_str().unwrap()))
            .collect()
    }

    /// The paths the asset protocol may serve (images next to documents).
    fn asset_patterns() -> Vec<PathBuf> {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        config["app"]["security"]["assetProtocol"]["scope"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| PathBuf::from(p.as_str().unwrap()))
            .collect()
    }

    /// Builds the scope the way the plugin or the asset protocol does.
    fn scope(allow: Vec<PathBuf>) -> tauri::fs::Scope {
        let app = tauri::test::mock_app();
        tauri::fs::Scope::new(
            &app,
            &FsScope::Scope {
                allow,
                deny: vec![],
                require_literal_leading_dot: None,
            },
        )
        .unwrap()
    }

    /// Whether any pattern of the scope matches the path as written. Nothing
    /// is looked up: `is_allowed` would touch the file system, which for a
    /// network path means a lookup of the host.
    fn matches_as_written(scope: &tauri::fs::Scope, path: &str) -> bool {
        scope
            .allowed_patterns()
            .iter()
            .any(|pattern| pattern.matches_path(Path::new(path)))
    }

    /// Paths that are not a local drive: network shares and device namespaces.
    /// The `?` of the verbatim prefix must not act as a wildcard, or `\\.\C:\`
    /// and `\\s\C:\` (a host named `s`) would match.
    const NOT_LOCAL: [&str; 6] = [
        "\\\\server\\share\\a",
        "\\\\?\\UNC\\server\\share\\a",
        "\\\\.\\C:\\a",
        "\\\\s\\C:\\a",
        "\\\\x\\C:\\dir\\a",
        "\\\\??\\C:\\a",
    ];

    /// Existing files are matched in their canonical form (`\\?\C:\...`), which is
    /// why the patterns carry that prefix. This uses the same scope code the
    /// opener plugin runs.
    #[test]
    fn open_path_scope_allows_existing_safe_files_and_refuses_the_rest() {
        let scope = scope(open_path_patterns());
        let dir = tempfile::tempdir().unwrap();
        let make = |name: &str| {
            let path = dir.path().join(name);
            std::fs::write(&path, "x").unwrap();
            path
        };
        for name in ["a.pdf", "b.CSV", "c.Mp4", "d.png", "with space.txt"] {
            assert!(scope.is_allowed(make(name)), "{name} should be allowed");
        }
        for name in [
            "a.exe",
            "b.html",
            "c.svg",
            "d.lnk",
            "e.bat",
            "f.pdf.exe",
            "g",
        ] {
            assert!(!scope.is_allowed(make(name)), "{name} should be refused");
        }
        // A file in a subfolder is covered too.
        std::fs::create_dir(dir.path().join("sub")).unwrap();
        assert!(scope.is_allowed(make("sub\\h.pdf")));
    }

    #[test]
    fn open_path_scope_refuses_network_and_device_paths() {
        let scope = scope(open_path_patterns());
        for base in NOT_LOCAL {
            for ext in ["pdf", "txt", "mp4"] {
                let path = format!("{base}.{ext}");
                assert!(!matches_as_written(&scope, &path), "{path}");
            }
        }
        // The same check passes for a verbatim local path, so the test can fail.
        assert!(matches_as_written(&scope, "\\\\?\\C:\\dir\\a.pdf"));
    }

    /// On Windows the asset protocol is reached as `http://asset.localhost`;
    /// the `asset:` scheme is never used there and is not allowed either.
    #[test]
    fn images_may_come_from_the_asset_host_but_not_the_asset_scheme() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let img_src = config["app"]["security"]["csp"]["img-src"]
            .as_str()
            .unwrap();
        let sources: Vec<&str> = img_src.split_whitespace().collect();
        assert!(sources.contains(&"http://asset.localhost"), "{img_src}");
        assert!(!sources.contains(&"asset:"), "{img_src}");
    }

    #[test]
    fn asset_scope_serves_existing_images_and_refuses_network_and_device_paths() {
        let scope = scope(asset_patterns());
        let dir = tempfile::tempdir().unwrap();
        let png = dir.path().join("a.PNG");
        std::fs::write(&png, "x").unwrap();
        let pdf = dir.path().join("a.pdf");
        std::fs::write(&pdf, "x").unwrap();
        assert!(scope.is_allowed(&png));
        assert!(!scope.is_allowed(&pdf));
        for base in NOT_LOCAL {
            for ext in ["png", "svg"] {
                let path = format!("{base}.{ext}");
                assert!(!matches_as_written(&scope, &path), "{path}");
            }
        }
        assert!(matches_as_written(&scope, "\\\\?\\C:\\dir\\a.png"));
    }
}
