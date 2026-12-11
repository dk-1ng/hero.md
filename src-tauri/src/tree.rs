//! Listing the Markdown files under a folder as a tree.

use std::collections::VecDeque;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::error::AppError;
use crate::files::is_markdown;

pub const MAX_DEPTH: usize = 8;
pub const MAX_NODES: usize = 5000;
pub const MAX_SCANNED: usize = 100_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum NodeKind {
    Dir,
    File,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeNode {
    pub name: String,
    pub path: String,
    pub kind: NodeKind,
    pub children: Vec<TreeNode>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct Limits {
    pub max_depth: usize,
    pub max_nodes: usize,
    pub max_scanned: usize,
}

pub const LIMITS: Limits = Limits {
    max_depth: MAX_DEPTH,
    max_nodes: MAX_NODES,
    max_scanned: MAX_SCANNED,
};

/// A folder found by the scan. Only Markdown files and folders are recorded.
struct RawDir {
    name: String,
    path: PathBuf,
    depth: usize,
    parent: Option<usize>,
    files: Vec<String>,
    dirs: Vec<usize>,
    /// Markdown exists somewhere below (or in) this folder.
    has_markdown: bool,
    /// The scan stopped before all entries were read.
    cut: bool,
}

/// A node chosen for the result, before the nested structure is assembled.
struct Picked {
    name: String,
    path: PathBuf,
    kind: NodeKind,
    children: Vec<usize>,
    truncated: bool,
}

pub(crate) fn is_ignored_dir(name: &str) -> bool {
    name.starts_with('.') || name == "node_modules" || name == "target"
}

/// Whether Windows marks the entry hidden (`FILE_ATTRIBUTE_HIDDEN`), as it
/// does `AppData` and `$Recycle.Bin`. Hidden folders are left out like
/// dot-folders: they are where programs keep caches that change all the time.
pub(crate) fn is_hidden(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
        meta.file_attributes() & FILE_ATTRIBUTE_HIDDEN != 0
    }
    #[cfg(not(windows))]
    {
        let _ = meta;
        false
    }
}

/// `is_hidden` for a path; a path that cannot be read is not hidden.
pub(crate) fn is_hidden_path(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|meta| is_hidden(&meta))
}

/// Symbolic links and junctions are never followed.
/// `FileType::is_symlink` also reports junctions on Windows (name-surrogate
/// reparse tags). Other reparse points, such as OneDrive placeholders, are
/// ordinary files and folders and must stay listed.
fn is_link(file_type: fs::FileType) -> bool {
    file_type.is_symlink()
}

fn sort_key(name: &str) -> (String, String) {
    (name.to_lowercase(), name.to_owned())
}

fn mark_markdown(dirs: &mut [RawDir], mut index: usize) {
    while !dirs[index].has_markdown {
        dirs[index].has_markdown = true;
        match dirs[index].parent {
            Some(parent) => index = parent,
            None => break,
        }
    }
}

/// Walks the folders breadth first, so entries near the root are always read
/// before the scan budget can be spent deeper down.
/// Returns the folders and whether the scan budget ran out.
fn scan(root: &Path, limits: &Limits) -> Result<(Vec<RawDir>, bool), AppError> {
    let meta = fs::metadata(root).map_err(|e| AppError::from_io(&e, root))?;
    if !meta.is_dir() {
        return Err(AppError::Io(format!("{}: not a directory", root.display())));
    }
    let root_name = root
        .file_name()
        .map_or_else(|| root.to_string_lossy(), |n| n.to_string_lossy())
        .into_owned();
    let mut dirs = vec![RawDir {
        name: root_name,
        path: root.to_path_buf(),
        depth: 0,
        parent: None,
        files: Vec::new(),
        dirs: Vec::new(),
        has_markdown: false,
        cut: false,
    }];
    let mut queue = VecDeque::from([0usize]);
    let mut scanned = 0usize;
    let mut scan_cut = false;

    while let Some(index) = queue.pop_front() {
        if scanned >= limits.max_scanned {
            scan_cut = true;
            break;
        }
        let depth = dirs[index].depth;
        if let Some(parent) = dirs[index].parent {
            // Below the depth limit only the existence of Markdown matters,
            // and one hit under the cut folder is enough.
            if depth > limits.max_depth && dirs[parent].has_markdown {
                continue;
            }
        }
        let path = dirs[index].path.clone();
        let entries = match fs::read_dir(&path) {
            Ok(entries) => entries,
            // An unreadable subfolder is skipped; the root was checked above.
            Err(e) if index == 0 => return Err(AppError::from_io(&e, &path)),
            Err(_) => continue,
        };
        for entry in entries {
            if scanned >= limits.max_scanned {
                dirs[index].cut = true;
                scan_cut = true;
                break;
            }
            scanned += 1;
            let Ok(entry) = entry else { continue };
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if is_link(file_type) {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if file_type.is_dir() {
                // The entry's metadata comes with the listing on Windows: no extra call.
                if is_ignored_dir(&name) || entry.metadata().is_ok_and(|meta| is_hidden(&meta)) {
                    continue;
                }
                let child = dirs.len();
                dirs.push(RawDir {
                    name,
                    path: entry.path(),
                    depth: depth + 1,
                    parent: Some(index),
                    files: Vec::new(),
                    dirs: Vec::new(),
                    has_markdown: false,
                    cut: false,
                });
                if depth < limits.max_depth {
                    dirs[index].dirs.push(child);
                }
                queue.push_back(child);
            } else if file_type.is_file() && is_markdown(&entry.path()) {
                if depth < limits.max_depth {
                    dirs[index].files.push(name);
                }
                mark_markdown(&mut dirs, index);
            }
        }
    }
    Ok((dirs, scan_cut))
}

fn assemble(picked: &mut [Picked], index: usize) -> TreeNode {
    let children = std::mem::take(&mut picked[index].children);
    TreeNode {
        name: std::mem::take(&mut picked[index].name),
        path: picked[index].path.to_string_lossy().into_owned(),
        kind: picked[index].kind,
        children: children.into_iter().map(|c| assemble(picked, c)).collect(),
        truncated: picked[index].truncated,
    }
}

/// Builds the tree of Markdown files under `root`, within `limits`.
pub fn build_tree(root: &Path, limits: &Limits) -> Result<TreeNode, AppError> {
    let (dirs, scan_cut) = scan(root, limits)?;

    // Pick nodes breadth first as well, so the node budget goes to the top
    // levels before it goes to the contents of any one folder.
    let mut picked = vec![Picked {
        name: dirs[0].name.clone(),
        path: dirs[0].path.clone(),
        kind: NodeKind::Dir,
        children: Vec::new(),
        truncated: scan_cut,
    }];
    let mut queue = VecDeque::from([(0usize, 0usize)]);
    let mut node_cut = false;
    while let Some((raw, out)) = queue.pop_front() {
        let dir = &dirs[raw];
        picked[out].truncated |= dir.cut || (dir.depth >= limits.max_depth && out != 0);
        let mut subdirs: Vec<usize> = dir
            .dirs
            .iter()
            .copied()
            .filter(|&d| dirs[d].has_markdown)
            .collect();
        subdirs.sort_by_cached_key(|&d| sort_key(&dirs[d].name));
        let mut files: Vec<&String> = dir.files.iter().collect();
        files.sort_by_cached_key(|f| sort_key(f));

        let candidates = subdirs
            .into_iter()
            .map(|d| (d, &dirs[d].name))
            .chain(files.into_iter().map(|f| (usize::MAX, f)));
        for (child_raw, name) in candidates {
            if picked.len() >= limits.max_nodes {
                picked[out].truncated = true;
                node_cut = true;
                break;
            }
            let is_dir = child_raw != usize::MAX;
            let child = picked.len();
            picked.push(Picked {
                name: name.clone(),
                path: dir.path.join(name),
                kind: if is_dir {
                    NodeKind::Dir
                } else {
                    NodeKind::File
                },
                children: Vec::new(),
                truncated: false,
            });
            picked[out].children.push(child);
            if is_dir {
                queue.push_back((child_raw, child));
            }
        }
    }
    if node_cut {
        picked[0].truncated = true;
    }
    Ok(assemble(&mut picked, 0))
}

#[tauri::command]
pub async fn list_tree(root: String) -> Result<TreeNode, AppError> {
    tauri::async_runtime::spawn_blocking(move || build_tree(Path::new(&root), &LIMITS))
        .await
        .map_err(|e| AppError::Io(e.to_string()))?
}

#[cfg(test)]
pub(crate) mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;

    fn touch(root: &Path, rel: &str) {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "x").unwrap();
    }

    /// Gives a file or folder the Windows hidden attribute, as `AppData` has.
    pub(crate) fn hide(path: &Path) {
        let status = std::process::Command::new("attrib")
            .arg("+h")
            .arg(path)
            .status()
            .unwrap();
        assert!(status.success(), "attrib +h {}", path.display());
    }

    fn names(node: &TreeNode) -> Vec<&str> {
        node.children.iter().map(|c| c.name.as_str()).collect()
    }

    fn count(node: &TreeNode) -> usize {
        1 + node.children.iter().map(count).sum::<usize>()
    }

    fn tree(root: &Path) -> TreeNode {
        build_tree(root, &LIMITS).unwrap()
    }

    fn limits(max_depth: usize, max_nodes: usize, max_scanned: usize) -> Limits {
        Limits {
            max_depth,
            max_nodes,
            max_scanned,
        }
    }

    #[test]
    fn lists_only_markdown() {
        let dir = tempfile::tempdir().unwrap();
        for f in ["a.md", "b.txt", "C.MARKDOWN"] {
            touch(dir.path(), f);
        }
        let t = tree(dir.path());
        assert_eq!(names(&t), ["a.md", "C.MARKDOWN"]);
        assert_eq!(t.kind, NodeKind::Dir);
        assert!(!t.truncated);
    }

    #[test]
    fn folder_without_markdown_is_omitted() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "a.md");
        touch(dir.path(), "notes/readme.txt");
        touch(dir.path(), "deep/er/x.txt");
        assert_eq!(names(&tree(dir.path())), ["a.md"]);
    }

    #[test]
    fn ignores_node_modules_hidden_and_target_folders() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "a.md");
        touch(dir.path(), "node_modules/x.md");
        touch(dir.path(), ".git/y.md");
        touch(dir.path(), "target/z.md");
        assert_eq!(names(&tree(dir.path())), ["a.md"]);
    }

    #[test]
    fn ignores_folders_with_the_hidden_attribute() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "a.md");
        touch(dir.path(), "AppData/x.md");
        touch(dir.path(), "shown/y.md");
        hide(&dir.path().join("AppData"));
        assert_eq!(names(&tree(dir.path())), ["shown", "a.md"]);
    }

    #[test]
    fn a_hidden_root_is_still_listed() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "root/a.md");
        hide(&dir.path().join("root"));
        assert_eq!(names(&tree(&dir.path().join("root"))), ["a.md"]);
    }

    #[test]
    fn folders_first_then_alphabetical_ignoring_case() {
        let dir = tempfile::tempdir().unwrap();
        for f in ["B.md", "a.md", "Zeta/z.md", "docs/d.md"] {
            touch(dir.path(), f);
        }
        assert_eq!(names(&tree(dir.path())), ["docs", "Zeta", "a.md", "B.md"]);
    }

    #[test]
    fn nested_nodes_carry_full_paths_and_kinds() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "docs/guide.md");
        let t = tree(dir.path());
        let docs = &t.children[0];
        assert_eq!(docs.kind, NodeKind::Dir);
        assert_eq!(docs.path, dir.path().join("docs").to_string_lossy());
        assert_eq!(docs.children[0].kind, NodeKind::File);
        assert_eq!(
            docs.children[0].path,
            dir.path().join("docs").join("guide.md").to_string_lossy()
        );
    }

    #[test]
    fn node_limit_with_the_real_constants() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..6000 {
            touch(dir.path(), &format!("f{i:05}.md"));
        }
        let t = tree(dir.path());
        assert!(count(&t) <= 5000);
        assert!(t.children.len() <= 5000);
        assert!(t.truncated);
    }

    #[test]
    fn node_limit_keeps_root_entries_before_subfolder_contents() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..20 {
            touch(dir.path(), &format!("a/f{i:02}.md"));
        }
        touch(dir.path(), "root.md");
        let t = build_tree(dir.path(), &limits(8, 5, 1000)).unwrap();
        assert!(count(&t) <= 5);
        assert!(names(&t).contains(&"root.md"));
        assert!(t.truncated);
        let a = t.children.iter().find(|c| c.name == "a").unwrap();
        assert!(a.truncated);
    }

    #[test]
    fn node_limit_not_reached_is_not_truncated() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..3 {
            touch(dir.path(), &format!("f{i}.md"));
        }
        let t = build_tree(dir.path(), &limits(8, 4, 1000)).unwrap();
        assert_eq!(t.children.len(), 3);
        assert!(!t.truncated);
    }

    #[test]
    fn depth_limit_with_the_real_constants() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "a/b/c/d/e/f/g/h/i/j.md");
        let t = tree(dir.path());
        assert!(!format!("{t:?}").contains("j.md"));
    }

    #[test]
    fn depth_limit_marks_the_cut_folder_truncated() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "a/b/deep.md");
        touch(dir.path(), "a/top.md");
        let t = build_tree(dir.path(), &limits(2, 5000, 1000)).unwrap();
        let a = &t.children[0];
        assert_eq!(a.name, "a");
        assert!(!a.truncated);
        let b = &a.children[0];
        assert_eq!(b.name, "b");
        assert!(b.truncated);
        assert!(b.children.is_empty());
    }

    #[test]
    fn folder_beyond_depth_limit_without_markdown_is_omitted() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "a.md");
        touch(dir.path(), "a/b/c/readme.txt");
        let t = build_tree(dir.path(), &limits(2, 5000, 1000)).unwrap();
        assert_eq!(names(&t), ["a.md"]);
    }

    #[test]
    fn scan_limit_stops_the_walk_and_marks_the_root() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "root.md");
        for i in 0..30 {
            touch(dir.path(), &format!("sub/n{i:02}.txt"));
        }
        touch(dir.path(), "sub/found.md");
        let t = build_tree(dir.path(), &limits(8, 5000, 10)).unwrap();
        assert!(t.truncated);
        assert!(names(&t).contains(&"root.md"));
    }

    #[test]
    fn scan_limit_reads_root_entries_before_subfolders() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..5 {
            touch(dir.path(), &format!("r{i}.md"));
        }
        for i in 0..50 {
            touch(dir.path(), &format!("big/n{i:02}.txt"));
        }
        // 6 root entries fit in the budget of 8; the subfolder cannot starve them.
        let t = build_tree(dir.path(), &limits(8, 5000, 8)).unwrap();
        assert_eq!(t.children.len(), 5);
        assert!(t.truncated);
    }

    #[test]
    fn missing_root_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let result = build_tree(&dir.path().join("nope"), &LIMITS);
        assert!(matches!(result, Err(AppError::NotFound(_))));
    }

    #[test]
    fn root_that_is_a_file_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "a.md");
        let result = build_tree(&dir.path().join("a.md"), &LIMITS);
        assert!(matches!(result, Err(AppError::Io(_))));
    }

    #[test]
    fn junctions_are_not_followed() {
        let dir = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        touch(target.path(), "outside.md");
        touch(dir.path(), "a.md");
        let link: PathBuf = dir.path().join("link");
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(target.path())
            .output()
            .unwrap();
        assert!(status.status.success(), "mklink /J failed");
        assert_eq!(names(&tree(dir.path())), ["a.md"]);
        // Remove the junction itself, not the target's contents.
        fs::remove_dir(&link).unwrap();
    }

    #[test]
    fn plain_files_and_folders_that_are_not_links_are_listed() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "a.md");
        touch(dir.path(), "real/b.md");
        let t = tree(dir.path());
        assert_eq!(names(&t), ["real", "a.md"]);
        assert_eq!(t.children[0].children[0].name, "b.md");
    }

    #[test]
    fn tree_node_serializes_in_camel_case() {
        let node = TreeNode {
            name: "docs".into(),
            path: "C:\\docs".into(),
            kind: NodeKind::Dir,
            children: vec![TreeNode {
                name: "a.md".into(),
                path: "C:\\docs\\a.md".into(),
                kind: NodeKind::File,
                children: vec![],
                truncated: false,
            }],
            truncated: true,
        };
        assert_eq!(
            serde_json::to_value(&node).unwrap(),
            serde_json::json!({
                "name": "docs",
                "path": "C:\\docs",
                "kind": "dir",
                "children": [{
                    "name": "a.md",
                    "path": "C:\\docs\\a.md",
                    "kind": "file",
                    "children": [],
                    "truncated": false
                }],
                "truncated": true
            })
        );
    }
}
