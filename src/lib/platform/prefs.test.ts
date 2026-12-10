import { expect, test } from 'vitest';
import { addRecent, createPrefs, normalizePrefs, removeRecent, type PrefsBackend, type Recent } from './prefs';

const DEFAULTS = {
  theme: 'system',
  zoom: 1,
  sidebar: { pinned: false, width: 260, tab: 'files' },
  editorPath: null,
  recents: [],
};

test('normalizePrefs of nothing gives the defaults', () => {
  expect(normalizePrefs({})).toEqual(DEFAULTS);
  expect(normalizePrefs(undefined)).toEqual(DEFAULTS);
  expect(normalizePrefs('junk')).toEqual(DEFAULTS);
});

test('zoom above the maximum becomes 3', () => {
  expect(normalizePrefs({ zoom: 9 }).zoom).toBe(3);
});

test('zoom is kept within range and on 0.1 steps', () => {
  expect(normalizePrefs({ zoom: 0.1 }).zoom).toBe(0.5);
  expect(normalizePrefs({ zoom: 1.24 }).zoom).toBe(1.2);
  expect(normalizePrefs({ zoom: 1.3000000000000003 }).zoom).toBe(1.3);
  expect(normalizePrefs({ zoom: 'big' }).zoom).toBe(1);
  expect(normalizePrefs({ zoom: Number.NaN }).zoom).toBe(1);
});

test('a sidebar width of 20 becomes 180', () => {
  expect(normalizePrefs({ sidebar: { width: 20 } }).sidebar).toEqual({
    pinned: false,
    width: 180,
    tab: 'files',
  });
});

test('sidebar values are checked one by one', () => {
  expect(normalizePrefs({ sidebar: { pinned: true, width: 9000, tab: 'outline' } }).sidebar).toEqual({
    pinned: true,
    width: 480,
    tab: 'outline',
  });
  expect(normalizePrefs({ sidebar: { pinned: 'yes', width: 300.6, tab: 'other' } }).sidebar).toEqual({
    pinned: false,
    width: 301,
    tab: 'files',
  });
});

test('an unknown theme becomes system', () => {
  expect(normalizePrefs({ theme: 'azul' }).theme).toBe('system');
  expect(normalizePrefs({ theme: 'dark' }).theme).toBe('dark');
  expect(normalizePrefs({ theme: 'light' }).theme).toBe('light');
});

test('editorPath is a non-empty string or null', () => {
  expect(normalizePrefs({ editorPath: 'C:\\Tools\\edit.exe' }).editorPath).toBe('C:\\Tools\\edit.exe');
  expect(normalizePrefs({ editorPath: '' }).editorPath).toBeNull();
  expect(normalizePrefs({ editorPath: 42 }).editorPath).toBeNull();
});

test('recents drop malformed entries and repeats, and keep at most 15', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ path: `C:\\n${i}.md`, kind: 'file' }));
  const recents = normalizePrefs({
    recents: [
      { path: 'C:\\a.md', kind: 'file' },
      { path: 'c:\\A.MD', kind: 'file' },
      { path: '', kind: 'file' },
      { path: 'C:\\b', kind: 'drive' },
      'C:\\c.md',
      null,
      ...many,
    ],
  }).recents;
  expect(recents).toHaveLength(15);
  expect(recents[0]).toEqual({ path: 'C:\\a.md', kind: 'file' });
  expect(recents[1]).toEqual({ path: 'C:\\n0.md', kind: 'file' });
});

const file = (path: string): Recent => ({ path, kind: 'file' });

test('addRecent puts the item first', () => {
  expect(addRecent([file('C:\\a.md'), file('C:\\b.md')], file('C:\\c.md'))).toEqual([
    file('C:\\c.md'),
    file('C:\\a.md'),
    file('C:\\b.md'),
  ]);
});

test('addRecent removes the repeat, whatever the case of the path', () => {
  const list = [file('C:\\a.md'), file('C:\\Docs\\B.md'), file('C:\\c.md')];
  expect(addRecent(list, file('c:\\docs\\b.MD'))).toEqual([
    file('c:\\docs\\b.MD'),
    file('C:\\a.md'),
    file('C:\\c.md'),
  ]);
});

test('removeRecent drops the entry for the path, whatever its case', () => {
  const list = [file('C:\\a.md'), file('C:\\Docs\\B.md')];
  expect(removeRecent(list, 'c:\\docs\\b.MD')).toEqual([file('C:\\a.md')]);
  expect(removeRecent(list, 'C:\\other.md')).toEqual(list);
});

test('addRecent keeps at most 15', () => {
  const list = Array.from({ length: 15 }, (_, i) => file(`C:\\${i}.md`));
  const next = addRecent(list, { path: 'C:\\docs', kind: 'folder' });
  expect(next).toHaveLength(15);
  expect(next[0]).toEqual({ path: 'C:\\docs', kind: 'folder' });
  expect(next[14]).toEqual(file('C:\\13.md'));
});

test('addRecent does not change the list it is given', () => {
  const list = [file('C:\\a.md')];
  addRecent(list, file('C:\\b.md'));
  expect(list).toEqual([file('C:\\a.md')]);
});

/** One store file shared by every window of the process, as the store plugin keeps it. */
function sharedStore(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = structuredClone(initial);
  const listeners = new Set<(key: string, value: unknown) => void>();
  const writes: Record<string, unknown>[] = [];
  const backend = (): PrefsBackend => ({
    read: async () => structuredClone(data),
    write: async (entries) => {
      writes.push(structuredClone(entries));
      for (const [key, value] of Object.entries(entries)) {
        data[key] = structuredClone(value);
        for (const listener of listeners) listener(key, structuredClone(value));
      }
    },
    watch: async (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  });
  return { data, writes, backend, listeners };
}

test('load reads and normalizes what is stored', async () => {
  const store = sharedStore({ theme: 'dark', zoom: 7 });
  const prefs = createPrefs(store.backend);
  expect(prefs.loaded).toBe(false);
  expect(prefs.value).toEqual(DEFAULTS);
  await prefs.load();
  expect(prefs.loaded).toBe(true);
  expect(prefs.value).toEqual({ ...DEFAULTS, theme: 'dark', zoom: 3 });
});

test('update writes only the keys it changes, normalized', async () => {
  const store = sharedStore({ theme: 'dark' });
  const prefs = createPrefs(store.backend);
  await prefs.load();
  await prefs.update({ zoom: 0.2 });
  expect(store.writes).toEqual([{ zoom: 0.5 }]);
  expect(store.data).toEqual({ theme: 'dark', zoom: 0.5 });
  expect(prefs.value.zoom).toBe(0.5);
});

test('a window never erases the recents another window added', async () => {
  const store = sharedStore();
  const first = createPrefs(store.backend);
  const second = createPrefs(store.backend);
  await first.load();
  await second.load();
  await first.update((current) => ({ recents: addRecent(current.recents, file('C:\\a.md')) }));
  await second.update((current) => ({ recents: addRecent(current.recents, file('C:\\b.md')) }));
  expect(store.data.recents).toEqual([file('C:\\b.md'), file('C:\\a.md')]);
  expect(first.value.recents).toEqual([file('C:\\b.md'), file('C:\\a.md')]);
});

test('update merges onto the latest stored value, even one no event announced', async () => {
  const store = sharedStore({ recents: [file('C:\\a.md')] });
  const prefs = createPrefs(store.backend);
  await prefs.load();
  // Another window wrote, and its change event has not arrived yet.
  store.data.recents = [file('C:\\b.md'), file('C:\\a.md')];
  store.data.theme = 'dark';
  await prefs.update((current) => ({ recents: addRecent(current.recents, file('C:\\c.md')) }));
  expect(store.data.recents).toEqual([file('C:\\c.md'), file('C:\\b.md'), file('C:\\a.md')]);
  expect(prefs.value.theme).toBe('dark');
});

test('updates from one window run one after another', async () => {
  const store = sharedStore();
  const prefs = createPrefs(store.backend);
  await prefs.load();
  await Promise.all([
    prefs.update((c) => ({ recents: addRecent(c.recents, file('C:\\a.md')) })),
    prefs.update((c) => ({ recents: addRecent(c.recents, file('C:\\b.md')) })),
  ]);
  expect(store.data.recents).toEqual([file('C:\\b.md'), file('C:\\a.md')]);
});

test('every window follows changes made by the others', async () => {
  const store = sharedStore();
  const first = createPrefs(store.backend);
  const second = createPrefs(store.backend);
  await first.load();
  await second.load();
  await first.update({ theme: 'light' });
  expect(second.value.theme).toBe('light');
});

test('a malformed value from another window is normalized', async () => {
  const store = sharedStore();
  const prefs = createPrefs(store.backend);
  await prefs.load();
  for (const listener of store.listeners) listener('sidebar', { width: 5 });
  expect(prefs.value.sidebar.width).toBe(180);
});

test('load can be called again without listening twice', async () => {
  const store = sharedStore();
  const prefs = createPrefs(store.backend);
  await prefs.load();
  await prefs.load();
  expect(store.listeners.size).toBe(1);
});
