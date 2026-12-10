mod error;
mod files;
mod tree;

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            files::read_document,
            tree::list_tree
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
