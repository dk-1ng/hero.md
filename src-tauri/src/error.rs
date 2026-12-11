//! Error type shared by the shell commands.
//!
//! Serialized as `{ "kind": "<camelCase variant>", "message": "..." }`.

use std::io;
use std::path::Path;

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", content = "message", rename_all = "camelCase")]
pub enum AppError {
    NotFound(String),
    Io(String),
    TooLarge(String),
    /// The document to open in the editor is gone; `NotFound` there means the editor is.
    DocumentNotFound(String),
}

impl AppError {
    /// Maps an I/O error to `NotFound` or `Io`, keeping the path in the message.
    pub fn from_io(err: &io::Error, path: &Path) -> Self {
        let message = format!("{}: {}", path.display(), err);
        match err.kind() {
            io::ErrorKind::NotFound => AppError::NotFound(message),
            _ => AppError::Io(message),
        }
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AppError::NotFound(m)
            | AppError::Io(m)
            | AppError::TooLarge(m)
            | AppError::DocumentNotFound(m) => f.write_str(m),
        }
    }
}

impl std::error::Error for AppError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_as_kind_and_message() {
        assert_eq!(
            serde_json::to_value(AppError::NotFound("x".into())).unwrap(),
            serde_json::json!({"kind": "notFound", "message": "x"})
        );
        assert_eq!(
            serde_json::to_value(AppError::Io("y".into())).unwrap(),
            serde_json::json!({"kind": "io", "message": "y"})
        );
        assert_eq!(
            serde_json::to_value(AppError::TooLarge("z".into())).unwrap(),
            serde_json::json!({"kind": "tooLarge", "message": "z"})
        );
        assert_eq!(
            serde_json::to_value(AppError::DocumentNotFound("d".into())).unwrap(),
            serde_json::json!({"kind": "documentNotFound", "message": "d"})
        );
    }
}
