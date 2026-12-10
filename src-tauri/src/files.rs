//! Reading a document from disk. Files are opened read-only and shared, so an
//! editor can keep saving them while they are open here.

use std::fs::{File, OpenOptions};
use std::io::Read;
use std::path::Path;
use std::time::UNIX_EPOCH;

use encoding_rs::{Encoding, WINDOWS_1252};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::AppError;

pub const MAX_DOC_BYTES: u64 = 50 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentPayload {
    pub path: String,
    pub text: String,
    pub modified_ms: u64,
    pub size: u64,
}

/// Decodes file bytes: a BOM decides; without one, strict UTF-8, then Windows-1252.
pub fn decode_text(bytes: &[u8]) -> String {
    if let Some((encoding, bom_len)) = Encoding::for_bom(bytes) {
        let (text, _) = encoding.decode_without_bom_handling(&bytes[bom_len..]);
        return text.into_owned();
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        Err(_) => WINDOWS_1252
            .decode_without_bom_handling(bytes)
            .0
            .into_owned(),
    }
}

/// `true` for the extensions `md` and `markdown`, in any letter case.
pub fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown"))
}

fn open_shared(path: &Path) -> std::io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE
        options.share_mode(0x1 | 0x2 | 0x4);
    }
    options.open(path)
}

/// Reads and decodes a document. Pure: no Tauri state is touched.
pub fn read_document_at(path: &Path, max_bytes: u64) -> Result<DocumentPayload, AppError> {
    let io_err = |e: std::io::Error| AppError::from_io(&e, path);
    let meta = std::fs::metadata(path).map_err(io_err)?;
    if meta.is_dir() {
        return Err(AppError::Io(format!("{}: is a directory", path.display())));
    }
    let too_large = || {
        AppError::TooLarge(format!(
            "{}: larger than {} bytes",
            path.display(),
            max_bytes
        ))
    };
    if meta.len() > max_bytes {
        return Err(too_large());
    }
    let file = open_shared(path).map_err(io_err)?;
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    // The file may have grown since the size check; never read past the limit.
    file.take(max_bytes + 1)
        .read_to_end(&mut bytes)
        .map_err(io_err)?;
    if bytes.len() as u64 > max_bytes {
        return Err(too_large());
    }
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64);
    Ok(DocumentPayload {
        path: path.to_string_lossy().into_owned(),
        text: decode_text(&bytes),
        modified_ms,
        size: bytes.len() as u64,
    })
}

/// Reads a document and, only after a successful read, grants the asset
/// protocol access to the file's folder so local images can load.
#[tauri::command]
pub async fn read_document(app: AppHandle, path: String) -> Result<DocumentPayload, AppError> {
    let read_path = path.clone();
    let payload = tauri::async_runtime::spawn_blocking(move || {
        read_document_at(Path::new(&read_path), MAX_DOC_BYTES)
    })
    .await
    .map_err(|e| AppError::Io(e.to_string()))??;
    if let Some(dir) = Path::new(&payload.path).parent() {
        app.asset_protocol_scope()
            .allow_directory(dir, true)
            .map_err(|e| AppError::Io(e.to_string()))?;
    }
    Ok(payload)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utf16le(text: &str) -> Vec<u8> {
        text.encode_utf16().flat_map(|u| u.to_le_bytes()).collect()
    }

    fn utf16be(text: &str) -> Vec<u8> {
        text.encode_utf16().flat_map(|u| u.to_be_bytes()).collect()
    }

    #[test]
    fn decode_utf8() {
        assert_eq!(decode_text("olá".as_bytes()), "olá");
    }

    #[test]
    fn decode_utf8_bom() {
        assert_eq!(decode_text(&[0xEF, 0xBB, 0xBF, b'a']), "a");
    }

    #[test]
    fn decode_utf16le_bom() {
        let mut bytes = vec![0xFF, 0xFE];
        bytes.extend(utf16le("olá"));
        assert_eq!(decode_text(&bytes), "olá");
    }

    #[test]
    fn decode_utf16be_bom() {
        let mut bytes = vec![0xFE, 0xFF];
        bytes.extend(utf16be("olá"));
        assert_eq!(decode_text(&bytes), "olá");
    }

    #[test]
    fn decode_windows_1252() {
        assert_eq!(decode_text(&[0x6F, 0x6C, 0xE1]), "olá");
    }

    #[test]
    fn decode_invalid_bytes_does_not_fail() {
        assert!(decode_text(&[0xFF, 0xFF, 0xFF, 0x41]).contains('A'));
    }

    #[test]
    fn is_markdown_matches_extensions_case_insensitively() {
        assert!(is_markdown(Path::new("a.md")));
        assert!(is_markdown(Path::new("C.MARKDOWN")));
        assert!(!is_markdown(Path::new("b.txt")));
        assert!(!is_markdown(Path::new("md")));
    }

    #[test]
    fn read_document_missing_file() {
        let dir = tempfile::tempdir().unwrap();
        let result = read_document_at(&dir.path().join("nope.md"), MAX_DOC_BYTES);
        assert!(matches!(result, Err(AppError::NotFound(_))));
    }

    #[test]
    fn read_document_directory_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let result = read_document_at(dir.path(), MAX_DOC_BYTES);
        assert!(matches!(result, Err(AppError::Io(_))));
    }

    #[test]
    fn read_document_too_large() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("big.md");
        std::fs::write(&file, vec![b'a'; 11]).unwrap();
        assert!(matches!(
            read_document_at(&file, 10),
            Err(AppError::TooLarge(_))
        ));
        assert!(read_document_at(&file, 11).is_ok());
    }

    #[test]
    fn read_document_returns_text_size_and_modified() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.md");
        std::fs::write(&file, "# olá").unwrap();
        let doc = read_document_at(&file, MAX_DOC_BYTES).unwrap();
        assert_eq!(doc.text, "# olá");
        assert_eq!(doc.size, "# olá".len() as u64);
        assert!(doc.modified_ms > 0);
        assert_eq!(doc.path, file.to_string_lossy());
    }

    #[test]
    fn read_document_succeeds_while_another_handle_has_it_open_for_writing() {
        use std::io::Write;
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.md");
        let mut writer = File::create(&file).unwrap();
        writer.write_all(b"hello").unwrap();
        let doc = read_document_at(&file, MAX_DOC_BYTES).unwrap();
        assert_eq!(doc.text, "hello");
    }

    #[test]
    fn document_payload_serializes_in_camel_case() {
        let payload = DocumentPayload {
            path: "C:\\a.md".into(),
            text: "x".into(),
            modified_ms: 7,
            size: 1,
        };
        assert_eq!(
            serde_json::to_value(&payload).unwrap(),
            serde_json::json!({"path": "C:\\a.md", "text": "x", "modifiedMs": 7, "size": 1})
        );
    }
}
