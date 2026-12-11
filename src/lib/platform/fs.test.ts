import { clearMocks, mockConvertFileSrc, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { baseName, fs, isFsError, parentPath, resolvePath } from './fs';

type Listener = { event: string; target: unknown; handler: number };

/** The shell, in memory: records calls and plays events to the listeners of this window. */
function mockShell(answer: (cmd: string, args: Record<string, unknown>) => unknown = () => null) {
  const calls: { cmd: string; args: Record<string, unknown> }[] = [];
  const listeners: Listener[] = [];
  mockWindows('doc-1');
  mockIPC((cmd, args = {}) => {
    const a = args as Record<string, unknown>;
    calls.push({ cmd, args: a });
    if (cmd === 'plugin:event|listen') {
      listeners.push({ event: a.event as string, target: a.target, handler: a.handler as number });
      return a.handler;
    }
    if (cmd === 'plugin:event|unlisten') {
      const at = listeners.findIndex((l) => l.handler === a.eventId);
      if (at !== -1) listeners.splice(at, 1);
      return null;
    }
    return answer(cmd, a);
  });
  // The mock keeps event handlers as callbacks and exposes how to run one.
  const internals = (window as unknown as { __TAURI_INTERNALS__: { runCallback(id: number, data: unknown): void } })
    .__TAURI_INTERNALS__;
  const emit = (event: string, payload: unknown) => {
    for (const l of listeners.filter((l) => l.event === event)) {
      internals.runCallback(l.handler, { event, id: l.handler, payload });
    }
  };
  return { calls, listeners, emit };
}

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => {
  clearMocks();
  vi.restoreAllMocks();
});

describe('fs (Tauri)', () => {
  test('read calls read_document with the path', async () => {
    const file = { path: 'C:\\a.md', text: '# A', modifiedMs: 5, size: 3 };
    const shell = mockShell((cmd) => (cmd === 'read_document' ? file : null));
    expect(await fs.read('C:\\a.md')).toEqual(file);
    expect(shell.calls).toEqual([{ cmd: 'read_document', args: { path: 'C:\\a.md' } }]);
  });

  test('a shell error comes through as kind and message', async () => {
    mockShell(() => {
      throw { kind: 'notFound', message: 'C:\\a.md: not found' };
    });
    const error = await fs.read('C:\\a.md').catch((e: unknown) => e);
    expect(isFsError(error)).toBe(true);
    expect(error).toEqual({ kind: 'notFound', message: 'C:\\a.md: not found' });
  });

  test('listTree calls list_tree with the root', async () => {
    const shell = mockShell(() => ({ name: 'd', path: 'C:\\d', kind: 'dir', children: [], truncated: false }));
    await fs.listTree('C:\\d');
    expect(shell.calls).toEqual([{ cmd: 'list_tree', args: { root: 'C:\\d' } }]);
  });

  test('watchDocument listens on this window before starting the watcher', async () => {
    const shell = mockShell();
    await fs.watchDocument('C:\\a.md', () => {});
    expect(shell.calls.map((c) => c.cmd)).toEqual(['plugin:event|listen', 'watch_document']);
    expect(shell.calls[0].args).toMatchObject({
      event: 'doc-changed',
      target: { kind: 'WebviewWindow', label: 'doc-1' },
    });
    expect(shell.calls[1].args).toEqual({ path: 'C:\\a.md' });
  });

  test('watchDocument reports only changes to its own path', async () => {
    const shell = mockShell();
    const seen: string[] = [];
    await fs.watchDocument('C:\\a.md', (kind) => seen.push(kind));
    shell.emit('doc-changed', { path: 'C:\\other.md', kind: 'modified' });
    shell.emit('doc-changed', { path: 'C:\\a.md', kind: 'modified' });
    shell.emit('doc-changed', { path: 'C:\\a.md', kind: 'removed' });
    expect(seen).toEqual(['modified', 'removed']);
  });

  test('stopping a document watch stops listening', async () => {
    const shell = mockShell();
    const seen: string[] = [];
    const stop = await fs.watchDocument('C:\\a.md', (kind) => seen.push(kind));
    stop();
    await vi.waitFor(() => expect(shell.listeners).toHaveLength(0));
    shell.emit('doc-changed', { path: 'C:\\a.md', kind: 'modified' });
    expect(seen).toEqual([]);
  });

  test('a watcher that cannot start stops listening and rejects', async () => {
    const shell = mockShell((cmd) => {
      if (cmd === 'watch_document') throw { kind: 'notFound', message: 'gone' };
      return null;
    });
    await expect(fs.watchDocument('C:\\a.md', () => {})).rejects.toEqual({ kind: 'notFound', message: 'gone' });
    await vi.waitFor(() => expect(shell.listeners).toHaveLength(0));
  });

  test('watchTree listens for tree-changed of its root and calls watch_tree', async () => {
    const shell = mockShell();
    let count = 0;
    await fs.watchTree('C:\\d', () => count++);
    expect(shell.calls[1]).toEqual({ cmd: 'watch_tree', args: { root: 'C:\\d' } });
    shell.emit('tree-changed', { root: 'C:\\other' });
    shell.emit('tree-changed', { root: 'C:\\d' });
    expect(count).toBe(1);
  });

  test('toAssetUrl uses the asset protocol', () => {
    mockShell();
    mockConvertFileSrc('windows');
    expect(fs.toAssetUrl('C:\\docs\\a b.png')).toBe(
      `http://asset.localhost/${encodeURIComponent('C:\\docs\\a b.png')}`,
    );
  });
});

describe('resolvePath', () => {
  test.each([
    ['image.png', 'C:\\docs\\image.png'],
    ['./img/a.png', 'C:\\docs\\img\\a.png'],
    ['img\\a.png', 'C:\\docs\\img\\a.png'],
    ['../shared/a.png', 'C:\\shared\\a.png'],
    ['../../../../a.png', 'C:\\a.png'],
    ['/root.png', 'C:\\root.png'],
    ['a.png?raw=true', 'C:\\docs\\a.png'],
    ['a.png#part', 'C:\\docs\\a.png'],
    ['sub//a.png', 'C:\\docs\\sub\\a.png'],
  ])('%s next to C:\\docs\\note.md is %s', (relative, expected) => {
    expect(resolvePath('C:\\docs\\note.md', relative)).toBe(expected);
  });

  test('works with forward slashes in the document path', () => {
    expect(resolvePath('D:/notes/today.md', '../a.png')).toBe('D:\\a.png');
  });

  test('an absolute path on a drive stands on its own', () => {
    expect(resolvePath('C:\\docs\\note.md', 'D:\\img\\b.png')).toBe('D:\\img\\b.png');
    expect(resolvePath('C:\\docs\\note.md', 'c:/x/../y/./b.png')).toBe('c:\\y\\b.png');
  });
});

describe('baseName and parentPath', () => {
  test.each([
    ['C:\\docs\\note.md', 'note.md', 'C:\\docs'],
    ['C:\\docs\\sub\\', 'sub', 'C:\\docs'],
    ['D:/notes/today.md', 'today.md', 'D:/notes'],
    ['C:\\', 'C:\\', ''],
    ['C:\\a.md', 'a.md', 'C:\\'],
    ['\\\\server\\share\\a.md', 'a.md', '\\\\server\\share'],
  ])('%s is %s in %s', (path, name, parent) => {
    expect(baseName(path)).toBe(name);
    expect(parentPath(path)).toBe(parent);
  });
});
