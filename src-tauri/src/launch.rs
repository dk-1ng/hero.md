//! Command-line arguments of the program: which documents a launch asks for.

use std::path::{Path, PathBuf};

/// Returns the documents named by a command line, in order.
///
/// `args[0]` (the executable) and anything starting with `-` are ignored;
/// relative paths are resolved against `cwd`. The paths are not checked: a
/// folder or a file that does not exist is still returned, and the window that
/// opens it decides what to show.
pub fn parse_launch_args(args: &[String], cwd: &Path) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .filter(|arg| !arg.is_empty() && !arg.starts_with('-'))
        // `join` keeps an absolute argument as it is.
        .map(|arg| cwd.join(arg))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn no_arguments() {
        assert_eq!(
            parse_launch_args(&args(&["app.exe"]), Path::new(r"C:\x")),
            Vec::<PathBuf>::new()
        );
    }

    #[test]
    fn path_with_spaces_and_accents() {
        let path = r"C:\Users\DK\Meus Documentos\anotação.md";
        assert_eq!(
            parse_launch_args(&args(&["app.exe", path]), Path::new(r"C:\x")),
            vec![PathBuf::from(path)]
        );
    }

    #[test]
    fn path_with_quote_characters() {
        let path = r"C:\notes\it's 'mine' (draft) & more.md";
        assert_eq!(
            parse_launch_args(&args(&["app.exe", path]), Path::new(r"C:\x")),
            vec![PathBuf::from(path)]
        );
    }

    #[test]
    fn relative_path_resolved_against_cwd() {
        assert_eq!(
            parse_launch_args(&args(&["app.exe", "notas.md"]), Path::new(r"C:\x")),
            vec![PathBuf::from(r"C:\x\notas.md")]
        );
    }

    #[test]
    fn options_ignored() {
        assert_eq!(
            parse_launch_args(&args(&["app.exe", "--flag", "a.md"]), Path::new(r"C:\x")),
            vec![PathBuf::from(r"C:\x\a.md")]
        );
    }

    #[test]
    fn several_files_in_order() {
        assert_eq!(
            parse_launch_args(
                &args(&["app.exe", r"C:\b.md", r"D:\a.md"]),
                Path::new(r"C:\x")
            ),
            vec![PathBuf::from(r"C:\b.md"), PathBuf::from(r"D:\a.md")]
        );
    }
}
