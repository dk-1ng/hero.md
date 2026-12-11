import { emit, TauriEvent } from '@tauri-apps/api/event';
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import {
  appVersion,
  appWindow,
  initialDocument,
  onFileDrop,
  openExternal,
  openInEditor,
  openPathDefault,
  openWindow,
  pickEditor,
  pickFile,
  pickFolder,
  reportFirstContent,
  revealInFolder,
  setWindowDocument,
  showCopyMenu,
} from './shell';

afterEach(() => clearMocks());

function record(answer: unknown = null) {
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    return answer;
  });
  return calls;
}

test('initialDocument asks the shell for the path the window was opened with', async () => {
  const calls = record('C:\\a.md');
  expect(await initialDocument()).toBe('C:\\a.md');
  expect(calls.map((c) => c.cmd)).toEqual(['initial_document']);
});

test('initialDocument is null for a window opened without a file', async () => {
  record(null);
  expect(await initialDocument()).toBeNull();
});

/** The options a dialog was opened with. */
function dialogOptions(calls: { cmd: string; args: unknown }[]) {
  expect(calls.map((c) => c.cmd)).toEqual(['plugin:dialog|open']);
  return (calls[0].args as { options: Record<string, unknown> }).options;
}

test('pickFile asks for one Markdown file', async () => {
  const calls = record('C:\\docs\\a.md');
  expect(await pickFile()).toBe('C:\\docs\\a.md');
  const options = dialogOptions(calls);
  expect(options.multiple).toBe(false);
  expect(options.directory).toBe(false);
  expect(options.filters).toEqual([{ name: expect.any(String), extensions: ['md', 'markdown'] }]);
});

test('a cancelled dialog gives null', async () => {
  record(null);
  expect(await pickFile()).toBeNull();
  expect(await pickFolder()).toBeNull();
  expect(await pickEditor()).toBeNull();
});

test('pickFolder asks for one folder', async () => {
  const calls = record('C:\\docs');
  expect(await pickFolder()).toBe('C:\\docs');
  const options = dialogOptions(calls);
  expect(options.directory).toBe(true);
  expect(options.multiple).toBe(false);
});

test('pickEditor asks for one program', async () => {
  const calls = record('C:\\Tools\\edit.exe');
  expect(await pickEditor()).toBe('C:\\Tools\\edit.exe');
  const options = dialogOptions(calls);
  expect(options.directory).toBe(false);
  expect(options.filters).toEqual([{ name: expect.any(String), extensions: ['exe'] }]);
});

test('openExternal hands the address to the system', async () => {
  const calls = record();
  await openExternal('https://example.com/');
  expect(calls).toEqual([{ cmd: 'plugin:opener|open_url', args: { url: 'https://example.com/' } }]);
});

test('openPathDefault hands the file to its default program', async () => {
  const calls = record();
  await openPathDefault('C:\\docs\\a.pdf');
  expect(calls).toEqual([{ cmd: 'plugin:opener|open_path', args: { path: 'C:\\docs\\a.pdf' } }]);
});

test('revealInFolder selects the file in Explorer', async () => {
  const calls = record();
  await revealInFolder('C:\\docs\\a.exe');
  expect(calls).toEqual([{ cmd: 'plugin:opener|reveal_item_in_dir', args: { paths: ['C:\\docs\\a.exe'] } }]);
});

test('onFileDrop reports what is dragged over the window, and what is dropped', async () => {
  mockWindows('doc-1');
  mockIPC(() => null, { shouldMockEvents: true });
  const seen: unknown[] = [];
  const stop = await onFileDrop({
    hover: (paths) => seen.push(['hover', paths]),
    drop: (paths) => seen.push(['drop', paths]),
  });
  const position = { x: 1, y: 1 };
  await emit(TauriEvent.DRAG_ENTER, { paths: ['C:\\a.md'], position });
  await emit(TauriEvent.DRAG_LEAVE);
  await emit(TauriEvent.DRAG_ENTER, { paths: ['C:\\b.md'], position });
  await emit(TauriEvent.DRAG_DROP, { paths: ['C:\\b.md'], position });
  stop();
  expect(seen).toEqual([
    ['hover', ['C:\\a.md']],
    ['hover', null],
    ['hover', ['C:\\b.md']],
    ['hover', null],
    ['drop', ['C:\\b.md']],
  ]);
});

test('openWindow opens a path, or an empty window', async () => {
  const calls = record();
  await openWindow('C:\\a.md');
  await openWindow();
  expect(calls).toEqual([
    { cmd: 'open_window', args: { path: 'C:\\a.md' } },
    { cmd: 'open_window', args: { path: null } },
  ]);
});

test('openInEditor sends the editor and the file', async () => {
  const calls = record();
  await openInEditor('C:\\Tools\\edit.exe', 'C:\\a.md');
  expect(calls).toEqual([
    { cmd: 'open_in_editor', args: { editorPath: 'C:\\Tools\\edit.exe', filePath: 'C:\\a.md' } },
  ]);
});

test('appWindow drives this window', async () => {
  mockWindows('doc-3');
  const calls = record();
  await appWindow.minimize();
  await appWindow.toggleMaximize();
  await appWindow.close();
  expect(calls.map((c) => c.cmd)).toEqual([
    'plugin:window|minimize',
    'plugin:window|toggle_maximize',
    'plugin:window|close',
  ]);
  expect(calls.every((c) => (c.args as { label: string }).label === 'doc-3')).toBe(true);
});

test('appWindow paints the window and its page ground', async () => {
  mockWindows('doc-2');
  const calls = record();
  await appWindow.setBackground('#1f2023');
  expect(calls).toEqual([
    { cmd: 'plugin:window|set_background_color', args: { label: 'doc-2', value: '#1f2023' } },
    { cmd: 'plugin:webview|set_webview_background_color', args: { label: 'doc-2', value: '#1f2023' } },
  ]);
});

test('appWindow names the window', async () => {
  mockWindows('doc-2');
  const calls = record();
  await appWindow.setTitle('notes.md - hero.md');
  expect(calls).toEqual([
    { cmd: 'plugin:window|set_title', args: { label: 'doc-2', value: 'notes.md - hero.md' } },
  ]);
});

test('appVersion asks the shell', async () => {
  const calls = record('0.1.0');
  expect(await appVersion()).toBe('0.1.0');
  expect(calls.map((c) => c.cmd)).toEqual(['plugin:app|version']);
});

test('setWindowDocument sends the path, or null', async () => {
  const calls = record();
  await setWindowDocument('C:\\a.md');
  await setWindowDocument(null);
  expect(calls).toEqual([
    { cmd: 'set_window_document', args: { path: 'C:\\a.md' } },
    { cmd: 'set_window_document', args: { path: null } },
  ]);
});

afterEach(() => delete (globalThis as { __HEROMD_TIMING__?: boolean }).__HEROMD_TIMING__);

test('reportFirstContent tells the shell that content is on screen when timing is on', async () => {
  (globalThis as { __HEROMD_TIMING__?: boolean }).__HEROMD_TIMING__ = true;
  const calls = record();
  await reportFirstContent();
  expect(calls.map((c) => c.cmd)).toEqual(['report_first_content']);
});

test('reportFirstContent makes no call to the shell when timing is off', async () => {
  const calls = record();
  await reportFirstContent();
  expect(calls).toEqual([]);
});

test('showCopyMenu pops up one native Copy item with the given label, made once', async () => {
  mockWindows('doc-1');
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    return cmd === 'plugin:menu|new' ? [7, 'copy-menu'] : null;
  });
  await showCopyMenu('Copiar');
  await showCopyMenu('Copiar');
  const created = calls.filter((c) => c.cmd === 'plugin:menu|new');
  expect(created).toHaveLength(1);
  const options = (created[0].args as { options: { items: unknown[] } }).options;
  expect(options.items).toEqual([{ item: 'Copy', text: 'Copiar' }]);
  const popups = calls.filter((c) => c.cmd === 'plugin:menu|popup');
  expect(popups).toHaveLength(2);
  expect(popups[0].args).toMatchObject({ rid: 7, kind: 'Menu' });
});
