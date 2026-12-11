//! Reading a document from disk. Files are opened read-only and shared, so an
//! editor can keep saving them while they are open here.

use std::fs::{File, OpenOptions};
use std::io::Read;
use std::path::Path;
use std::time::UNIX_EPOCH;

use encoding_rs::{Encoding, UTF_16BE, UTF_16LE, WINDOWS_1252};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::AppError;

pub const MAX_DOC_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentPayload {
    pub path: String,
    pub text: String,
    pub modified_ms: u64,
    pub size: u64,
}

/// Decodes file bytes. A BOM decides; without one, UTF-16 is recognized by its
/// NUL bytes, then UTF-8 is tried, and Windows-1252 (which cannot fail) is the
/// last resort. Text that is UTF-8 apart from a few damaged bytes stays UTF-8,
/// with a replacement character for each damaged sequence.
pub fn decode_text(bytes: &[u8]) -> String {
    if let Some((encoding, bom_len)) = Encoding::for_bom(bytes) {
        let (text, _) = encoding.decode_without_bom_handling(&bytes[bom_len..]);
        return text.into_owned();
    }
    if let Some(encoding) = utf16_without_bom(bytes) {
        return encoding.decode_without_bom_handling(bytes).0.into_owned();
    }
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.to_owned();
    }
    if mostly_utf8(bytes) {
        return String::from_utf8_lossy(bytes).into_owned();
    }
    WINDOWS_1252
        .decode_without_bom_handling(bytes)
        .0
        .into_owned()
}

/// How much of the start of a file is looked at to recognize UTF-16.
const UTF16_SAMPLE: usize = 1024;

/// UTF-16 without a BOM, recognized by its NUL pattern: text in Latin
/// script has a zero in the high byte of nearly every unit, so one side of
/// each byte pair is mostly NUL and the other side almost never is.
fn utf16_without_bom(bytes: &[u8]) -> Option<&'static Encoding> {
    let sample = &bytes[..bytes.len().min(UTF16_SAMPLE) & !1];
    let units = sample.len() / 2;
    if units == 0 {
        return None;
    }
    let zeros = |offset: usize| {
        sample
            .iter()
            .skip(offset)
            .step_by(2)
            .filter(|&&b| b == 0)
            .count()
    };
    let (even, odd) = (zeros(0), zeros(1));
    // At least half the units have a zero on one side; at most a tenth on the other.
    let pattern = |high: usize, low: usize| high * 2 >= units && low * 10 <= units;
    if pattern(odd, even) {
        Some(UTF_16LE)
    } else if pattern(even, odd) {
        Some(UTF_16BE)
    } else {
        None
    }
}

/// Whether invalid UTF-8 is rare enough to be damage in a UTF-8 file: there
/// are fewer invalid sequences than well-formed multi-byte characters, so
/// decoding as UTF-8 spoils fewer characters than reading it as Windows-1252.
fn mostly_utf8(bytes: &[u8]) -> bool {
    let (mut invalid, mut multibyte) = (0usize, 0usize);
    for chunk in bytes.utf8_chunks() {
        multibyte += chunk.valid().chars().filter(|c| !c.is_ascii()).count();
        if !chunk.invalid().is_empty() {
            invalid += 1;
        }
    }
    invalid < multibyte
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

/// Whether the asset protocol needs a grant to serve images next to a
/// document in `folder` (canonical form). The static scope in tauri.conf.json
/// already serves image files on every local drive (`\\?\C:\...`), so only a
/// folder elsewhere, such as a mapped network drive, needs one.
pub fn needs_folder_grant(folder: &Path) -> bool {
    use std::path::{Component, Prefix};
    !matches!(
        folder.components().next(),
        Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::VerbatimDisk(_))
    )
}

/// Reads a document. Its folder is granted to the asset protocol only when
/// the static image scope does not reach it (see `needs_folder_grant`); the
/// scope API takes whole folders, not patterns. A grant that fails costs the
/// images, not the document.
#[tauri::command]
pub async fn read_document(app: AppHandle, path: String) -> Result<DocumentPayload, AppError> {
    let (payload, grant) = tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&path);
        let payload = read_document_at(path, MAX_DOC_BYTES)?;
        // Resolving the folder touches the disk (or the network): done here, off the async runtime.
        let grant = path
            .parent()
            .filter(|dir| {
                needs_folder_grant(&dir.canonicalize().unwrap_or_else(|_| dir.to_path_buf()))
            })
            .map(Path::to_path_buf);
        Ok::<_, AppError>((payload, grant))
    })
    .await
    .map_err(|e| AppError::Io(e.to_string()))??;
    if let Some(dir) = grant
        && let Err(err) = app.asset_protocol_scope().allow_directory(&dir, true)
    {
        eprintln!(
            "hero.md: could not allow images in {}: {err}",
            dir.display()
        );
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
    fn decode_mostly_utf8_with_a_stray_byte_keeps_the_utf8_text() {
        // One damaged byte must not turn every accented letter into two wrong ones.
        let mut bytes = "ação é útil, já vou".as_bytes().to_vec();
        bytes.push(0xFF);
        bytes.extend("! olá".as_bytes());
        assert_eq!(decode_text(&bytes), "ação é útil, já vou\u{FFFD}! olá");
    }

    #[test]
    fn decode_windows_1252_text_with_many_accents_stays_windows_1252() {
        // Every accented letter is an invalid sequence in UTF-8: the file is not UTF-8.
        let bytes = [
            b'a', 0xE7, 0xE3, b'o', b' ', 0xE9, b' ', 0xFA, b't', b'i', b'l',
        ];
        assert_eq!(decode_text(&bytes), "ação é útil");
    }

    #[test]
    fn decode_utf16le_without_bom() {
        assert_eq!(
            decode_text(&utf16le("# Título\n\nolá, mundo")),
            "# Título\n\nolá, mundo"
        );
    }

    #[test]
    fn decode_utf16be_without_bom() {
        assert_eq!(
            decode_text(&utf16be("# Título\n\nolá, mundo")),
            "# Título\n\nolá, mundo"
        );
    }

    #[test]
    fn decode_utf8_with_a_few_nul_bytes_is_not_utf16() {
        let text = "# notes\0 with a NUL and plain text after it";
        assert_eq!(decode_text(text.as_bytes()), text);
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
    fn a_folder_on_a_local_drive_needs_no_grant() {
        // The static asset scope already serves images on every local drive.
        assert!(!needs_folder_grant(Path::new(r"\\?\C:\Users\DK")));
        assert!(!needs_folder_grant(Path::new(r"\\?\D:\")));
    }

    #[test]
    fn a_folder_elsewhere_needs_a_grant() {
        // A mapped network drive resolves to a share.
        assert!(needs_folder_grant(Path::new(r"\\?\UNC\server\share\docs")));
        assert!(needs_folder_grant(Path::new(r"\\server\share\docs")));
    }

    #[test]
    fn the_document_limit_is_20_mb() {
        assert_eq!(MAX_DOC_BYTES, 20 * 1024 * 1024);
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
