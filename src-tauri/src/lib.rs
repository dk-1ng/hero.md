mod error;
mod files;
mod launch;
mod tree;
mod watch;
mod windows;

use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

pub fn run() {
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
        .manage(watch::Watchers::default())
        .manage(windows::Documents::default())
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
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
            files::read_document,
            tree::list_tree,
            watch::watch_document,
            watch::watch_tree,
            windows::initial_document,
            windows::set_window_document,
            windows::open_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
