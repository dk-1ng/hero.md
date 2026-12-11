/**
 * The interface's only access to files. Version 1 only reads; saving can be
 * added here later without touching the code that uses it.
 */
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';

export interface DocumentFile {
  path: string;
  text: string;
  modifiedMs: number;
  size: number;
}

export interface TreeNode {
  name: string;
  path: string;
  kind: 'dir' | 'file';
  children: TreeNode[];
  truncated: boolean;
}

/** What the shell's commands reject with. */
export interface FsError {
  kind: 'notFound' | 'io' | 'tooLarge' | 'documentNotFound';
  message: string;
}

export interface FileSystem {
  read(path: string): Promise<DocumentFile>;
  listTree(root: string): Promise<TreeNode>;
  /** Reports changes to one file until the returned function is called. */
  watchDocument(path: string, cb: (kind: 'modified' | 'removed') => void): Promise<() => void>;
  /** Reports changes under a folder until the returned function is called. */
  watchTree(root: string, cb: () => void): Promise<() => void>;
  toAssetUrl(absPath: string): string;
}

export function isFsError(value: unknown): value is FsError {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as FsError).kind === 'string' &&
    typeof (value as FsError).message === 'string'
  );
}

/**
 * Listens to `event` on this window only, then starts the shell's watcher.
 * The shell keeps one watcher of each kind per window (the latest call wins);
 * the listener is what this side stops. Events for another path are ignored,
 * since a superseded watcher may still have one in flight.
 */
async function watch<P>(
  event: string,
  accept: (payload: P) => boolean,
  cb: (payload: P) => void,
  start: () => Promise<unknown>,
): Promise<() => void> {
  const unlisten = await getCurrentWebviewWindow().listen<P>(event, ({ payload }) => {
    if (accept(payload)) cb(payload);
  });
  try {
    await start();
  } catch (error) {
    unlisten();
    throw error;
  }
  return unlisten;
}

export const fs: FileSystem = {
  read: (path) => invoke<DocumentFile>('read_document', { path }),

  listTree: (root) => invoke<TreeNode>('list_tree', { root }),

  watchDocument: (path, cb) =>
    watch<{ path: string; kind: 'modified' | 'removed' }>(
      'doc-changed',
      (payload) => payload.path === path,
      (payload) => cb(payload.kind),
      () => invoke('watch_document', { path }),
    ),

  watchTree: (root, cb) =>
    watch<{ root: string }>(
      'tree-changed',
      (payload) => payload.root === root,
      () => cb(),
      () => invoke('watch_tree', { root }),
    ),

  toAssetUrl: (absPath) => convertFileSrc(absPath),
};

/** The last part of a path: a file or folder name, or the drive of a drive root. */
export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  if (/^[A-Za-z]:$/.test(trimmed)) return path;
  return trimmed.slice(Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/')) + 1);
}

/** The folder that holds `path` (`C:\` for a file at a drive root), or '' when there is none. */
export function parentPath(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const at = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'));
  if (at < 0) return '';
  const parent = trimmed.slice(0, at);
  return /^[A-Za-z]:$/.test(parent) ? parent + trimmed[at] : parent;
}

/**
 * The absolute path of `relative` (as written in a document, with `/` or `\`)
 * seen from the folder of `fromFile`. A leading separator means the root of
 * the document's drive; a path that starts with a drive (`D:\img\a.png`)
 * stands on its own. A query or fragment is not part of a file name.
 */
export function resolvePath(fromFile: string, relative: string): string {
  const [base] = relative.split(/[?#]/, 1);
  const own = /^([A-Za-z]:)([\\/].*)$/.exec(base);
  const parts = fromFile.split(/[\\/]+/);
  const drive = own ? own[1] : (parts.shift() ?? '');
  parts.pop(); // the file name
  const rest = own ? own[2] : base;
  const segments = /^[\\/]/.test(rest) ? [] : parts;
  for (const segment of rest.split(/[\\/]+/)) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return [drive, ...segments].join('\\');
}
