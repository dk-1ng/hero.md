//! Opening the current document in the editor the user chose. The editor is
//! started directly, with the file as its only argument; no shell is involved
//! and nothing here opens the file itself.

use std::path::Path;
use std::process::{Command, Stdio};

use crate::error::AppError;

/// Starts `editor` with `file` as its only argument and does not wait for it.
/// A missing editor is `NotFound`; a missing document is `DocumentNotFound`.
pub fn launch_editor(editor: &Path, file: &Path) -> Result<(), AppError> {
    let meta = std::fs::metadata(editor).map_err(|e| AppError::from_io(&e, editor))?;
    if !meta.is_file() {
        return Err(AppError::NotFound(format!(
            "{}: not a program",
            editor.display()
        )));
    }
    // Only programs are started: a script or a document would go through the
    // system's own handlers instead of being run as the editor.
    let is_program = editor
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"));
    if !is_program {
        return Err(AppError::Io(format!(
            "{}: not an executable program",
            editor.display()
        )));
    }
    std::fs::metadata(file).map_err(|e| match AppError::from_io(&e, file) {
        AppError::NotFound(message) => AppError::DocumentNotFound(message),
        other => other,
    })?;
    Command::new(editor)
        .arg(file)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(drop)
        .map_err(|e| AppError::from_io(&e, editor))
}

#[tauri::command]
pub async fn open_in_editor(editor_path: String, file_path: String) -> Result<(), AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        launch_editor(Path::new(&editor_path), Path::new(&file_path))
    })
    .await
    .map_err(|e| AppError::Io(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn document() -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.md");
        std::fs::write(&file, "# a").unwrap();
        (dir, file)
    }

    #[test]
    fn missing_editor_is_not_found() {
        let (dir, file) = document();
        let result = tauri::async_runtime::block_on(open_in_editor(
            dir.path()
                .join("nothing.exe")
                .to_string_lossy()
                .into_owned(),
            file.to_string_lossy().into_owned(),
        ));
        assert!(matches!(result, Err(AppError::NotFound(_))), "{result:?}");
    }

    #[test]
    fn a_folder_is_not_an_editor() {
        let (dir, file) = document();
        let result = launch_editor(dir.path(), &file);
        assert!(matches!(result, Err(AppError::NotFound(_))), "{result:?}");
    }

    #[test]
    fn only_programs_are_started() {
        let (dir, file) = document();
        let script = dir.path().join("run.bat");
        std::fs::write(&script, "@echo off").unwrap();
        let result = launch_editor(&script, &file);
        assert!(matches!(result, Err(AppError::Io(_))), "{result:?}");
    }

    #[test]
    fn missing_document_is_told_apart_from_a_missing_editor() {
        let (dir, _) = document();
        let editor =
            Path::new(&std::env::var("SystemRoot").unwrap()).join("System32\\hostname.exe");
        let result = launch_editor(&editor, &dir.path().join("gone.md"));
        assert!(
            matches!(result, Err(AppError::DocumentNotFound(_))),
            "{result:?}"
        );
    }

    #[test]
    fn starts_the_program_and_leaves_the_file_alone() {
        let (_dir, file) = document();
        let editor =
            Path::new(&std::env::var("SystemRoot").unwrap()).join("System32\\hostname.exe");
        assert_eq!(launch_editor(&editor, &file), Ok(()));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "# a");
    }
}
