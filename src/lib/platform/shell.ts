/** The window's conversation with the shell, apart from files (see fs.ts) and preferences (prefs.ts). */
import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { Menu } from '@tauri-apps/api/menu';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open } from '@tauri-apps/plugin-dialog';
import { openPath, openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';
import { t } from '../i18n';

/** The path this window was opened with, or null for an empty window. */
export function initialDocument(): Promise<string | null> {
  return invoke<string | null>('initial_document');
}

/** Tells the shell which document this window shows now, so that opening it again comes here. */
export async function setWindowDocument(path: string | null): Promise<void> {
  await invoke('set_window_document', { path });
}

/** One path from the system's open dialog, or null when the dialog is cancelled. */
async function pickOne(options: { directory: boolean; filter?: { name: string; extensions: string[] } }) {
  const picked = await open({
    multiple: false,
    directory: options.directory,
    filters: options.filter ? [options.filter] : undefined,
  });
  return typeof picked === 'string' ? picked : null;
}

export function pickFile(): Promise<string | null> {
  return pickOne({ directory: false, filter: { name: t.dialog.markdown, extensions: ['md', 'markdown'] } });
}

export function pickFolder(): Promise<string | null> {
  return pickOne({ directory: true });
}

export function pickEditor(): Promise<string | null> {
  return pickOne({ directory: false, filter: { name: t.dialog.programs, extensions: ['exe'] } });
}

/** Opens a web or mail address in the system's default program. */
export async function openExternal(url: string): Promise<void> {
  await openUrl(url);
}

/** Opens a local file with the program Windows has chosen for its type. */
export async function openPathDefault(path: string): Promise<void> {
  await openPath(path);
}

/** Shows a local file in Explorer, selected, without running it. */
export async function revealInFolder(path: string): Promise<void> {
  await revealItemInDir(path);
}

/**
 * Follows files dragged over this window: `hover` gets the dragged paths while
 * they are over it and null when they leave or drop; `drop` gets the dropped paths.
 */
export function onFileDrop(handlers: {
  hover: (paths: string[] | null) => void;
  drop: (paths: string[]) => void;
}): Promise<() => void> {
  return getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === 'enter') handlers.hover(payload.paths);
    else if (payload.type === 'drop') {
      handlers.hover(null);
      handlers.drop(payload.paths);
    } else if (payload.type === 'leave') handlers.hover(null);
  });
}

/** Opens a path in its own window (or brings forward the one showing it); no path, an empty window. */
export async function openWindow(path?: string): Promise<void> {
  await invoke('open_window', { path: path ?? null });
}

/** Opens a file in the chosen editor. The shell command comes with the editor feature. */
export async function openInEditor(editorPath: string, filePath: string): Promise<void> {
  await invoke('open_in_editor', { editorPath, filePath });
}

/**
 * Tells the shell that the first content is painted, so that it can measure
 * startup. The shell marks the window when timing is on; otherwise nothing is sent.
 */
export async function reportFirstContent(): Promise<void> {
  if ((globalThis as { __HEROMD_TIMING__?: boolean }).__HEROMD_TIMING__ !== true) return;
  await invoke('report_first_content');
}

let copyMenu: Promise<Menu> | null = null;

/**
 * Shows, at the pointer, the only context menu the window has: one native
 * Copy item, which copies the selection. The menu is made once and kept, since
 * its item is handled after the popup call returns.
 */
export async function showCopyMenu(label: string): Promise<void> {
  copyMenu ??= Menu.new({ items: [{ item: 'Copy', text: label }] });
  try {
    await (await copyMenu).popup();
  } catch (error) {
    copyMenu = null;
    throw error;
  }
}

/** The app's version, as the shell was built with it. */
export function appVersion(): Promise<string> {
  return getVersion();
}

/** This window, for the title bar's controls. */
export const appWindow = {
  minimize: () => getCurrentWindow().minimize(),
  toggleMaximize: () => getCurrentWindow().toggleMaximize(),
  close: () => getCurrentWindow().close(),
  isMaximized: () => getCurrentWindow().isMaximized(),
  /** Calls `cb` after every resize, which is when the maximized state can change. */
  onResized: (cb: () => void) => getCurrentWindow().onResized(cb),
  /** The name in the taskbar and the window switcher. */
  setTitle: (title: string) => getCurrentWindow().setTitle(title),
  /** The color shown where the page has not painted yet, as `#rrggbb`. */
  setBackground: (color: string) => getCurrentWebviewWindow().setBackgroundColor(color),
};
