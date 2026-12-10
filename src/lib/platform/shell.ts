/** The window's conversation with the shell, apart from files (see fs.ts). */
import { invoke } from '@tauri-apps/api/core';

/** The path this window was opened with, or null for an empty window. */
export function initialDocument(): Promise<string | null> {
  return invoke<string | null>('initial_document');
}

/** Tells the shell which document this window shows now, so that opening it again comes here. */
export async function setWindowDocument(path: string | null): Promise<void> {
  await invoke('set_window_document', { path });
}
