mod error;
mod files;
mod tree;
mod watch;

pub fn run() {
    tauri::Builder::default()
        .manage(watch::Watchers::default())
        .on_window_event(|window, event| {
            // A closed window ends its document and tree watchers. This runs on
            // the main thread and joins the watcher threads, which is safe only
            // because their callbacks never wait for the main thread (`emit_to`
            // just posts to the event loop); keep blocking calls out of them.
            if let tauri::WindowEvent::Destroyed = event {
                use tauri::Manager;
                window.state::<watch::Watchers>().clear(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            files::read_document,
            tree::list_tree,
            watch::watch_document,
            watch::watch_tree
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
