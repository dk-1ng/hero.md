/**
 * Preferences, kept in `prefs.json` in the app's data folder through the store
 * plugin. Every window of the process shares that one store: `update` merges
 * onto what is stored now, and each window follows the changes the others make,
 * so one window never undoes another's.
 */
import { load as loadStore } from '@tauri-apps/plugin-store';
import { createSubscriber } from 'svelte/reactivity';
import type { ThemeChoice } from '../theme/theme.svelte';

export interface Recent {
  path: string;
  kind: 'file' | 'folder';
}

export interface Prefs {
  theme: ThemeChoice;
  zoom: number;
  sidebar: { pinned: boolean; width: number; tab: 'files' | 'outline' };
  editorPath: string | null;
  recents: Recent[];
}

/** The store file. The shell reads the theme from it too (src-tauri/src/windows.rs). */
export const PREFS_FILE = 'prefs.json';

export const ZOOM = { min: 0.5, max: 3, step: 0.1 } as const;
export const SIDEBAR_WIDTH = { min: 180, max: 480 } as const;
export const MAX_RECENTS = 15;

const KEYS = ['theme', 'zoom', 'sidebar', 'editorPath', 'recents'] as const;
type Key = (typeof KEYS)[number];

const isKey = (key: string): key is Key => (KEYS as readonly string[]).includes(key);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function normalizeZoom(value: unknown): number {
  if (!isNumber(value)) return 1;
  const stepped = Math.round(value / ZOOM.step) * ZOOM.step;
  // Rounded to one decimal so that 1.1 + 0.1 is stored as 1.2, not 1.2000000000000002.
  return Number(clamp(stepped, ZOOM.min, ZOOM.max).toFixed(1));
}

function normalizeSidebar(value: unknown): Prefs['sidebar'] {
  const raw = isObject(value) ? value : {};
  return {
    pinned: raw.pinned === true,
    width: isNumber(raw.width) ? Math.round(clamp(raw.width, SIDEBAR_WIDTH.min, SIDEBAR_WIDTH.max)) : 260,
    tab: raw.tab === 'outline' ? 'outline' : 'files',
  };
}

function isRecent(value: unknown): value is Recent {
  return (
    isObject(value) &&
    typeof value.path === 'string' &&
    value.path !== '' &&
    (value.kind === 'file' || value.kind === 'folder')
  );
}

const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function normalizeRecents(value: unknown): Recent[] {
  if (!Array.isArray(value)) return [];
  const recents: Recent[] = [];
  for (const item of value) {
    if (!isRecent(item) || recents.some((r) => samePath(r.path, item.path))) continue;
    recents.push({ path: item.path, kind: item.kind });
    if (recents.length === MAX_RECENTS) break;
  }
  return recents;
}

/** Fills in what is missing and brings out-of-range values back into range. */
export function normalizePrefs(raw: unknown): Prefs {
  const r = isObject(raw) ? raw : {};
  return {
    theme: r.theme === 'light' || r.theme === 'dark' ? r.theme : 'system',
    zoom: normalizeZoom(r.zoom),
    sidebar: normalizeSidebar(r.sidebar),
    editorPath: typeof r.editorPath === 'string' && r.editorPath !== '' ? r.editorPath : null,
    recents: normalizeRecents(r.recents),
  };
}

/** The list with `item` first, without an earlier entry for the same path (any case), cut to 15. */
export function addRecent(list: Recent[], item: Recent): Recent[] {
  return [item, ...list.filter((r) => !samePath(r.path, item.path))].slice(0, MAX_RECENTS);
}

/** The list without the entry for `path` (any case). */
export function removeRecent(list: Recent[], path: string): Recent[] {
  return list.filter((r) => !samePath(r.path, path));
}

/** Where the preferences are kept. */
export interface PrefsBackend {
  /** Everything stored now. */
  read(): Promise<Record<string, unknown>>;
  /** Stores these keys, leaving the others as they are. */
  write(entries: Record<string, unknown>): Promise<void>;
  /** Reports every change to the store, from any window, until the returned function is called. */
  watch(cb: (key: string, value: unknown) => void): Promise<() => void>;
}

export type PrefsPatch = Partial<Prefs> | ((current: Prefs) => Partial<Prefs>);

export interface PrefsStore {
  /** The current preferences; the defaults until `load` has read them. */
  readonly value: Prefs;
  /** True once the stored preferences have been read. */
  readonly loaded: boolean;
  load(): Promise<void>;
  /**
   * Stores the keys in `patch`. A function receives the latest stored
   * preferences, which is how to change a list without losing what another
   * window just added to it.
   */
  update(patch: PrefsPatch): Promise<void>;
}

export function createPrefs(connect: () => PrefsBackend | Promise<PrefsBackend>): PrefsStore {
  let value = normalizePrefs({});
  let loaded = false;
  let backend: Promise<PrefsBackend> | null = null;
  let watching: Promise<unknown> | null = null;
  /** Updates from this window run one at a time. */
  let queue: Promise<unknown> = Promise.resolve();

  let changed = () => {};
  const subscribe = createSubscriber((update) => {
    changed = update;
    return () => (changed = () => {});
  });

  const set = (next: Prefs) => {
    // Own writes come back as change events too: only real changes reach the interface.
    if (loaded && JSON.stringify(next) === JSON.stringify(value)) return;
    value = next;
    loaded = true;
    changed();
  };

  const getBackend = () => (backend ??= Promise.resolve().then(connect));

  const onChange = (key: string, next: unknown) => {
    if (isKey(key)) set(normalizePrefs({ ...value, [key]: next }));
  };

  async function load(): Promise<void> {
    const store = await getBackend();
    // Listening starts before reading, so a change in between is not lost.
    await (watching ??= store.watch(onChange));
    set(normalizePrefs(await store.read()));
  }

  async function apply(patch: PrefsPatch): Promise<void> {
    const store = await getBackend();
    const latest = normalizePrefs(await store.read());
    const changes = typeof patch === 'function' ? patch(latest) : patch;
    const next = normalizePrefs({ ...latest, ...changes });
    const entries = Object.fromEntries(
      Object.keys(changes)
        .filter(isKey)
        .map((key) => [key, next[key]]),
    );
    await store.write(entries);
    set(normalizePrefs(await store.read()));
  }

  return {
    get value() {
      subscribe();
      return value;
    },
    get loaded() {
      subscribe();
      return loaded;
    },
    load,
    update(patch) {
      const result = queue.then(() => apply(patch));
      queue = result.catch(() => {});
      return result;
    },
  };
}

async function tauriBackend(): Promise<PrefsBackend> {
  const store = await loadStore(PREFS_FILE, { autoSave: false });
  return {
    read: async () => Object.fromEntries(await store.entries()),
    write: async (entries) => {
      for (const [key, value] of Object.entries(entries)) await store.set(key, value);
      await store.save();
    },
    watch: (cb) => store.onChange(cb),
  };
}

export const prefs: PrefsStore = createPrefs(tauriBackend);
