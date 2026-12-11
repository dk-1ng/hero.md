import { describe, expect, test } from 'vitest';
import type { FileSystem, TreeNode } from '../platform/fs';
import { normalizePrefs, type Prefs, type PrefsPatch } from '../platform/prefs';
import { createSidebar } from './sidebar-state.svelte';

/**
 * Preferences in memory. Like the real store, an update lands a moment later.
 * `loaded` false plays a store that has not been read yet; `load` reads it, and
 * `external` plays another window writing to it.
 */
function fakePrefs(initial: Partial<Prefs> = {}, { loaded = true } = {}) {
  let value = normalizePrefs(loaded ? initial : {});
  let isLoaded = loaded;
  const patches: Partial<Prefs>[] = [];
  return {
    patches,
    get value() {
      return value;
    },
    get loaded() {
      return isLoaded;
    },
    load() {
      value = normalizePrefs(initial);
      isLoaded = true;
    },
    external(changes: Partial<Prefs>) {
      value = normalizePrefs({ ...value, ...changes });
    },
    async update(patch: PrefsPatch) {
      await Promise.resolve();
      const changes = typeof patch === 'function' ? patch(value) : patch;
      patches.push(changes);
      value = normalizePrefs({ ...value, ...changes });
    },
  };
}

const dir = (path: string, children: TreeNode[] = []): TreeNode => ({
  name: path.slice(path.lastIndexOf('\\') + 1),
  path,
  kind: 'dir',
  children,
  truncated: false,
});

/** A file system that lists an empty folder for any root and plays the shell's tree watcher. */
function fakeFs() {
  const listed: string[] = [];
  const watched: string[] = [];
  const stopped: string[] = [];
  let changed: (() => void) | null = null;
  let listing = (root: string): TreeNode => dir(root);
  const fs: Pick<FileSystem, 'listTree' | 'watchTree'> = {
    async listTree(root) {
      listed.push(root);
      return listing(root);
    },
    async watchTree(root, cb) {
      watched.push(root);
      changed = cb;
      return () => stopped.push(root);
    },
  };
  return {
    fs,
    listed,
    watched,
    stopped,
    setListing: (fn: (root: string) => TreeNode) => (listing = fn),
    change: () => changed?.(),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('sidebar', () => {
  test('starts hidden and closed', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    expect(sidebar.pinned).toBe(false);
    expect(sidebar.open).toBe(false);
    expect(sidebar.visible).toBe(false);
    expect(sidebar.tab).toBe('files');
    expect(sidebar.width).toBe(260);
    expect(sidebar.root).toBeNull();
    expect(sidebar.tree).toBeNull();
  });

  test('toggle opens and closes it when unpinned', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.toggle();
    expect(sidebar.open).toBe(true);
    expect(sidebar.visible).toBe(true);
    sidebar.toggle();
    expect(sidebar.open).toBe(false);
    expect(sidebar.visible).toBe(false);
  });

  test('togglePin pins and keeps it visible; again unpins and closes it', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.togglePin();
    expect(sidebar.pinned).toBe(true);
    expect(sidebar.visible).toBe(true);
    sidebar.togglePin();
    expect(sidebar.pinned).toBe(false);
    expect(sidebar.open).toBe(false);
    expect(sidebar.visible).toBe(false);
  });

  test('toggle when pinned unpins and hides it', () => {
    const sidebar = createSidebar(fakePrefs({ sidebar: { pinned: true, width: 260, tab: 'files' } }), fakeFs().fs);
    expect(sidebar.visible).toBe(true);
    sidebar.toggle();
    expect(sidebar.pinned).toBe(false);
    expect(sidebar.visible).toBe(false);
  });

  test('dismiss closes it when unpinned and does nothing when pinned', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.toggle();
    sidebar.dismiss();
    expect(sidebar.visible).toBe(false);
    sidebar.togglePin();
    sidebar.dismiss();
    expect(sidebar.pinned).toBe(true);
    expect(sidebar.visible).toBe(true);
  });

  test('setWidth keeps the width in range', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.setWidth(50);
    expect(sidebar.width).toBe(180);
    sidebar.setWidth(900);
    expect(sidebar.width).toBe(480);
  });

  test('state is persisted', async () => {
    const prefs = fakePrefs();
    const sidebar = createSidebar(prefs, fakeFs().fs);
    sidebar.togglePin();
    sidebar.setTab('outline');
    sidebar.setWidth(300);
    await settle();
    expect(prefs.patches).toEqual([
      { sidebar: { pinned: true, width: 260, tab: 'files' } },
      { sidebar: { pinned: true, width: 260, tab: 'outline' } },
      { sidebar: { pinned: true, width: 300, tab: 'outline' } },
    ]);
    expect(prefs.value.sidebar).toEqual({ pinned: true, width: 300, tab: 'outline' });
    expect(sidebar.pinned).toBe(true);
    expect(sidebar.tab).toBe('outline');
    expect(sidebar.width).toBe(300);
  });

  test('takes the stored state once the preferences are read', () => {
    const prefs = fakePrefs({ sidebar: { pinned: true, width: 320, tab: 'outline' } }, { loaded: false });
    const sidebar = createSidebar(prefs, fakeFs().fs);
    expect(sidebar.pinned).toBe(false);
    prefs.load();
    expect(sidebar.pinned).toBe(true);
    expect(sidebar.width).toBe(320);
    expect(sidebar.tab).toBe('outline');
  });

  test('after that, another window does not move this one', () => {
    const prefs = fakePrefs({ sidebar: { pinned: true, width: 320, tab: 'outline' } });
    const sidebar = createSidebar(prefs, fakeFs().fs);
    expect(sidebar.pinned).toBe(true);
    prefs.external({ sidebar: { pinned: false, width: 200, tab: 'files' } });
    expect(sidebar.pinned).toBe(true);
    expect(sidebar.width).toBe(320);
    expect(sidebar.tab).toBe('outline');
  });

  test('its own changes stay after the store has them', async () => {
    const prefs = fakePrefs();
    const sidebar = createSidebar(prefs, fakeFs().fs);
    sidebar.togglePin();
    await settle();
    prefs.external({ sidebar: { pinned: false, width: 260, tab: 'files' } });
    expect(sidebar.pinned).toBe(true);
  });

  test('the first file sets the root', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    expect(sidebar.root).toBe('C:\\d');
  });

  test('a click in the tree does not change the root', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    sidebar.documentOpened('C:\\d\\sub\\b.md', 'tree');
    expect(sidebar.root).toBe('C:\\d');
  });

  test('an outside file inside the root keeps it', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    sidebar.documentOpened('C:\\d\\sub\\c.md', 'external');
    expect(sidebar.root).toBe('C:\\d');
  });

  test('an outside file outside the root changes it', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    sidebar.documentOpened('C:\\x\\e.md', 'external');
    expect(sidebar.root).toBe('C:\\x');
  });

  test('a folder whose name only starts like the root is outside it', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    sidebar.documentOpened('C:\\dd\\b.md', 'external');
    expect(sidebar.root).toBe('C:\\dd');
  });

  test('the root is compared without regard to case', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.documentOpened('C:\\Docs\\a.md', 'external');
    sidebar.documentOpened('c:\\docs\\sub\\b.md', 'external');
    expect(sidebar.root).toBe('C:\\Docs');
  });

  test('a file at a drive root makes the drive the root', () => {
    const sidebar = createSidebar(fakePrefs(), fakeFs().fs);
    sidebar.documentOpened('D:\\a.md', 'external');
    expect(sidebar.root).toBe('D:\\');
    sidebar.documentOpened('D:\\notes\\b.md', 'external');
    expect(sidebar.root).toBe('D:\\');
  });

  test('openFolder sets the root, opens it and shows files', async () => {
    const prefs = fakePrefs({ sidebar: { pinned: false, width: 260, tab: 'outline' } });
    const sidebar = createSidebar(prefs, fakeFs().fs);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    sidebar.openFolder('C:\\x');
    expect(sidebar.root).toBe('C:\\x');
    expect(sidebar.visible).toBe(true);
    expect(sidebar.tab).toBe('files');
    await settle();
    expect(prefs.value.sidebar.tab).toBe('files');
  });

  test('lists and watches the root, and lists it again when it changes', async () => {
    const files = fakeFs();
    const sidebar = createSidebar(fakePrefs(), files.fs);
    files.setListing((root) => dir(root, [{ name: 'a.md', path: `${root}\\a.md`, kind: 'file', children: [], truncated: false }]));
    sidebar.setFilesShown(true);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    await settle();
    expect(files.listed).toEqual(['C:\\d']);
    expect(files.watched).toEqual(['C:\\d']);
    expect(sidebar.tree?.children.map((c: TreeNode) => c.name)).toEqual(['a.md']);

    files.setListing((root) => dir(root, [
      { name: 'a.md', path: `${root}\\a.md`, kind: 'file', children: [], truncated: false },
      { name: 'b.md', path: `${root}\\b.md`, kind: 'file', children: [], truncated: false },
    ]));
    files.change();
    await settle();
    expect(sidebar.tree?.children.map((c: TreeNode) => c.name)).toEqual(['a.md', 'b.md']);
  });

  test('a new root stops watching the old one', async () => {
    const files = fakeFs();
    const sidebar = createSidebar(fakePrefs(), files.fs);
    sidebar.setFilesShown(true);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    await settle();
    sidebar.openFolder('C:\\x');
    await settle();
    expect(files.stopped).toEqual(['C:\\d']);
    expect(files.watched).toEqual(['C:\\d', 'C:\\x']);
    expect(sidebar.tree?.path).toBe('C:\\x');
  });

  test('the root is neither listed nor watched until the files are shown', async () => {
    const files = fakeFs();
    const sidebar = createSidebar(fakePrefs(), files.fs);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    await settle();
    expect(sidebar.root).toBe('C:\\d');
    expect(files.listed).toEqual([]);
    expect(files.watched).toEqual([]);
    sidebar.setFilesShown(true);
    await settle();
    expect(files.listed).toEqual(['C:\\d']);
    expect(files.watched).toEqual(['C:\\d']);
    expect(sidebar.tree?.path).toBe('C:\\d');
  });

  test('changes while the files are hidden are listed once, when they show again', async () => {
    const files = fakeFs();
    const sidebar = createSidebar(fakePrefs(), files.fs);
    sidebar.setFilesShown(true);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    await settle();
    sidebar.setFilesShown(false);
    files.change();
    files.change();
    files.change();
    await settle();
    expect(files.listed).toEqual(['C:\\d']);
    sidebar.setFilesShown(true);
    await settle();
    expect(files.listed).toEqual(['C:\\d', 'C:\\d']);
    // Shown again with nothing changed: no listing.
    sidebar.setFilesShown(false);
    sidebar.setFilesShown(true);
    await settle();
    expect(files.listed).toEqual(['C:\\d', 'C:\\d']);
  });

  test('a new root while the files are hidden waits for them to show', async () => {
    const files = fakeFs();
    const sidebar = createSidebar(fakePrefs(), files.fs);
    sidebar.setFilesShown(true);
    sidebar.documentOpened('C:\\d\\a.md', 'external');
    await settle();
    sidebar.setFilesShown(false);
    sidebar.documentOpened('C:\\x\\b.md', 'external');
    await settle();
    expect(files.stopped).toEqual(['C:\\d']);
    expect(files.watched).toEqual(['C:\\d']);
    expect(files.listed).toEqual(['C:\\d']);
    expect(sidebar.tree).toBeNull();
    sidebar.setFilesShown(true);
    await settle();
    expect(files.watched).toEqual(['C:\\d', 'C:\\x']);
    expect(sidebar.tree?.path).toBe('C:\\x');
  });

  test('a folder that cannot be listed leaves no tree and says so', async () => {
    const files = fakeFs();
    files.setListing(() => {
      throw { kind: 'notFound', message: 'gone' };
    });
    const sidebar = createSidebar(fakePrefs(), files.fs);
    sidebar.setFilesShown(true);
    sidebar.openFolder('C:\\gone');
    await settle();
    expect(sidebar.tree).toBeNull();
    expect(sidebar.treeFailed).toBe(true);
  });
});
