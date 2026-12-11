import { describe, expect, test, vi } from 'vitest';
import type { DocumentFile, FileSystem, FsError, TreeNode } from '../platform/fs';
import { createDocument } from './document.svelte';

type Change = 'modified' | 'removed';

/** A file system in memory. `change` plays the shell's watcher for a path. */
function fakeFs(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const watchers = new Map<string, (kind: Change) => void>();
  const unwatched: string[] = [];
  const fs: FileSystem = {
    async read(path): Promise<DocumentFile> {
      const text = files.get(path);
      if (text === undefined) {
        throw { kind: 'notFound', message: `${path}: not found` } satisfies FsError;
      }
      return { path, text, modifiedMs: 1, size: text.length };
    },
    async listTree(root): Promise<TreeNode> {
      return { name: root, path: root, kind: 'dir', children: [], truncated: false };
    },
    async watchDocument(path, cb) {
      watchers.set(path, cb);
      return () => {
        unwatched.push(path);
        if (watchers.get(path) === cb) watchers.delete(path);
      };
    },
    async watchTree() {
      return () => {};
    },
    toAssetUrl: (p) => `asset://${p}`,
  };
  /** Changes the disk, then reports it the way the shell does, and lets the reload finish. */
  const change = async (path: string, kind: Change, text?: string) => {
    if (kind === 'removed') files.delete(path);
    else if (text !== undefined) files.set(path, text);
    watchers.get(path)?.(kind);
    await new Promise((r) => setTimeout(r, 0));
  };
  return { fs, files, watchers, unwatched, change };
}

describe('document state', () => {
  test('starts empty', () => {
    const doc = createDocument(fakeFs().fs);
    expect(doc.status).toBe('empty');
    expect(doc.path).toBeNull();
    expect(doc.source).toBe('');
    expect(doc.error).toBeNull();
    expect(doc.errorKind).toBeNull();
  });

  test('open loads the text', async () => {
    const doc = createDocument(fakeFs({ 'C:\\a.md': '# A' }).fs);
    await doc.open('C:\\a.md');
    expect(doc.status).toBe('ready');
    expect(doc.source).toBe('# A');
    expect(doc.path).toBe('C:\\a.md');
  });

  test('is loading while the file is read', async () => {
    const doc = createDocument(fakeFs({ 'C:\\a.md': '# A' }).fs);
    const opening = doc.open('C:\\a.md');
    expect(doc.status).toBe('loading');
    await opening;
    expect(doc.status).toBe('ready');
  });

  test('a missing file', async () => {
    const doc = createDocument(fakeFs().fs);
    await doc.open('C:\\nope.md');
    expect(doc.status).toBe('missing');
    expect(doc.path).toBe('C:\\nope.md');
  });

  test('another read error is an error with its message', async () => {
    const { fs } = fakeFs();
    fs.read = async () => {
      throw { kind: 'tooLarge', message: 'C:\\big.md: larger than 52428800 bytes' } satisfies FsError;
    };
    const doc = createDocument(fs);
    await doc.open('C:\\big.md');
    expect(doc.status).toBe('error');
    expect(doc.error).toBe('C:\\big.md: larger than 52428800 bytes');
    expect(doc.errorKind).toBe('tooLarge');
  });

  test('the error kind is cleared by a later successful read', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'a' });
    const read = disk.fs.read;
    disk.fs.read = async () => {
      throw { kind: 'tooLarge', message: 'too large' } satisfies FsError;
    };
    const doc = createDocument(disk.fs);
    await doc.open('C:\\a.md');
    expect(doc.errorKind).toBe('tooLarge');
    disk.fs.read = read;
    await doc.open('C:\\a.md');
    expect(doc.errorKind).toBeNull();
  });

  test('a modification reloads', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'one' });
    const doc = createDocument(disk.fs);
    await doc.open('C:\\a.md');
    await disk.change('C:\\a.md', 'modified', 'two');
    expect(doc.source).toBe('two');
    expect(doc.status).toBe('ready');
  });

  test('a reload that fails while another program holds the file tries again', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'one' });
    const read = disk.fs.read;
    let failures = 2;
    const doc = createDocument(disk.fs);
    await doc.open('C:\\a.md');
    disk.fs.read = async (path) => {
      if (failures-- > 0) throw { kind: 'io', message: 'sharing violation' } satisfies FsError;
      return read(path);
    };
    const statuses: string[] = [];
    await disk.change('C:\\a.md', 'modified', 'two');
    const end = Date.now() + 3000;
    while (doc.source !== 'two' && Date.now() < end) {
      statuses.push(doc.status);
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(doc.source).toBe('two');
    expect(doc.status).toBe('ready');
    // No notice came and went while it tried.
    expect(statuses).not.toContain('error');
  });

  test('a reload that keeps failing settles on the error and keeps the content', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'one' });
    const doc = createDocument(disk.fs);
    await doc.open('C:\\a.md');
    let reads = 0;
    disk.fs.read = async () => {
      reads++;
      throw { kind: 'io', message: 'sharing violation' } satisfies FsError;
    };
    await disk.change('C:\\a.md', 'modified');
    const end = Date.now() + 3000;
    while (doc.status !== 'error' && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    expect(doc.status).toBe('error');
    expect(doc.source).toBe('one');
    expect(reads).toBeGreaterThan(1);
  });

  test('a removal keeps the content', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'one' });
    const doc = createDocument(disk.fs);
    await doc.open('C:\\a.md');
    await disk.change('C:\\a.md', 'removed');
    expect(doc.status).toBe('missing');
    expect(doc.source).toBe('one');
    expect(doc.path).toBe('C:\\a.md');
  });

  test('a file that comes back', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'one' });
    const doc = createDocument(disk.fs);
    await doc.open('C:\\a.md');
    await disk.change('C:\\a.md', 'removed');
    await disk.change('C:\\a.md', 'modified', 'back');
    expect(doc.status).toBe('ready');
    expect(doc.source).toBe('back');
  });

  test('a modification that finds the file gone keeps the content', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'one' });
    const doc = createDocument(disk.fs);
    await doc.open('C:\\a.md');
    disk.files.delete('C:\\a.md');
    await disk.change('C:\\a.md', 'modified');
    expect(doc.status).toBe('missing');
    expect(doc.source).toBe('one');
  });

  test('opening another ends the previous watch', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'a', 'C:\\b.md': 'b' });
    const doc = createDocument(disk.fs);
    await doc.open('C:\\a.md');
    await doc.open('C:\\b.md');
    expect(disk.unwatched).toEqual(['C:\\a.md']);
    expect(doc.source).toBe('b');
  });

  test('a slow first read does not overwrite a later open', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'a', 'C:\\b.md': 'b' });
    const read = disk.fs.read;
    let releaseA!: () => void;
    disk.fs.read = async (path) => {
      if (path === 'C:\\a.md') await new Promise<void>((r) => (releaseA = r));
      return read(path);
    };
    const doc = createDocument(disk.fs);
    const first = doc.open('C:\\a.md');
    await doc.open('C:\\b.md');
    releaseA();
    await first;
    expect(doc.path).toBe('C:\\b.md');
    expect(doc.source).toBe('b');
    // The outdated open never kept a watcher running.
    expect([...disk.watchers.keys()]).toEqual(['C:\\b.md']);
  });

  test('close ends the watch and empties the state', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'a' });
    const doc = createDocument(disk.fs);
    await doc.open('C:\\a.md');
    doc.close();
    expect(disk.unwatched).toEqual(['C:\\a.md']);
    expect(doc.status).toBe('empty');
    expect(doc.path).toBeNull();
    expect(doc.source).toBe('');
  });

  test('tells the shell which document the window shows', async () => {
    const notify = vi.fn();
    const doc = createDocument(fakeFs({ 'C:\\a.md': 'a' }).fs, notify);
    await doc.open('C:\\a.md');
    expect(notify).toHaveBeenLastCalledWith('C:\\a.md');
    doc.close();
    expect(notify).toHaveBeenLastCalledWith(null);
  });

  test('a watch that cannot start leaves the document readable', async () => {
    const disk = fakeFs({ 'C:\\a.md': 'a' });
    disk.fs.watchDocument = async () => {
      throw { kind: 'io', message: 'no watcher' } satisfies FsError;
    };
    const doc = createDocument(disk.fs);
    await doc.open('C:\\a.md');
    expect(doc.status).toBe('ready');
    expect(doc.source).toBe('a');
  });
});
