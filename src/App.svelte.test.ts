/**
 * The window as a whole, with the shell, the disk and the preference store
 * played in memory. Each test loads the app afresh, so that module state (the
 * preference store above all) starts clean.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FileSystem } from './lib/platform/fs';
import type { PrefsBackend, PrefsStore } from './lib/platform/prefs';

const world = vi.hoisted(() => ({
  files: new Map<string, string>(),
  /** Reads of these paths wait for the promise. */
  gates: new Map<string, Promise<void>>(),
  stored: {} as Record<string, unknown>,
  /** Reading the preference store waits for this. */
  prefsGate: Promise.resolve() as Promise<void>,
  initial: null as string | null,
  picked: null as string | null,
  /** A new store for every test: mocked modules outlive `vi.resetModules`. */
  prefs: null as PrefsStore | null,
}));

vi.mock('./lib/platform/shell', () => ({
  initialDocument: async () => world.initial,
  setWindowDocument: async () => {},
  pickFile: async () => world.picked,
  pickFolder: async () => null,
  pickEditor: async () => null,
  openExternal: async () => {},
  openPathDefault: async () => {},
  revealInFolder: async () => {},
  openWindow: async () => {},
  openInEditor: async () => {},
  onFileDrop: async () => () => {},
  appVersion: async () => '0.0.0',
  appWindow: {
    minimize: async () => {},
    toggleMaximize: async () => {},
    close: async () => {},
    isMaximized: async () => false,
    onResized: async () => () => {},
    setTitle: async () => {},
    setBackground: async () => {},
  },
}));

vi.mock('./lib/platform/fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/platform/fs')>();
  const fs: FileSystem = {
    async read(path) {
      await world.gates.get(path);
      const text = world.files.get(path);
      if (text === undefined) throw { kind: 'notFound', message: path };
      return { path, text, modifiedMs: 1, size: text.length };
    },
    listTree: async (root) => ({ name: 'd', path: root, kind: 'dir', children: [], truncated: false }),
    watchDocument: async () => () => {},
    watchTree: async () => () => {},
    toAssetUrl: (path) => path,
  };
  return { ...actual, fs };
});

vi.mock('./lib/platform/prefs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/platform/prefs')>();
  const prefs: PrefsStore = {
    get value() {
      return world.prefs!.value;
    },
    get loaded() {
      return world.prefs!.loaded;
    },
    load: () => world.prefs!.load(),
    update: (patch) => world.prefs!.update(patch),
  };
  return { ...actual, prefs };
});

const backend: PrefsBackend = {
  read: async () => {
    await world.prefsGate;
    return { ...world.stored };
  },
  write: async (entries) => void Object.assign(world.stored, entries),
  watch: async () => () => {},
};

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function until(condition: () => boolean, limit = 4_000): Promise<void> {
  const end = Date.now() + limit;
  while (!condition()) {
    if (Date.now() > end) throw new Error('condition not reached');
    await tick();
  }
}

let stop: (() => void) | null = null;

beforeEach(async () => {
  const { createPrefs } = await vi.importActual<typeof import('./lib/platform/prefs')>('./lib/platform/prefs');
  world.prefs = createPrefs(() => backend);
  world.files.clear();
  world.gates.clear();
  world.stored = {};
  world.prefsGate = Promise.resolve();
  world.initial = null;
  world.picked = null;
  // Transitions run at once.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduce'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
});

afterEach(() => {
  stop?.();
  stop = null;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function start() {
  vi.resetModules();
  const svelte = await import('svelte');
  const { default: App } = await import('./App.svelte');
  const target = document.createElement('div');
  document.body.append(target);
  const app = svelte.mount(App, { target });
  stop = () => svelte.unmount(app);
  const key = (init: KeyboardEventInit, on: Element | null = document.activeElement) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    (on ?? document.body).dispatchEvent(event);
    svelte.flushSync();
    return event;
  };
  return {
    flush: svelte.flushSync,
    toggle: () => key({ key: 'L', code: 'KeyL', ctrlKey: true, shiftKey: true }),
    escape: () => key({ key: 'Escape', code: 'Escape' }),
    key,
  };
}

const sidebar = () => document.querySelector('#sidebar');
const reader = () => document.querySelector<HTMLElement>('.reader');
const outline = () => [...document.querySelectorAll('#sidebar .entry')].map((e) => e.textContent?.trim());

describe('the sidebar in the window', () => {
  test('a pinned sidebar and the text are laid out together, once the preferences are read', async () => {
    world.files.set('C:\\d\\a.md', '# A');
    world.initial = 'C:\\d\\a.md';
    world.stored = { sidebar: { pinned: true, width: 300, tab: 'files' } };
    let release = () => {};
    world.prefsGate = new Promise((resolve) => (release = resolve));
    await start();
    // The document is read, but the window waits for the sidebar's state.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(reader()).toBeNull();
    expect(sidebar()).toBeNull();
    release();
    await until(() => reader() !== null);
    expect(sidebar()).not.toBeNull();
  });

  test('Esc closes the sidebar over the text and gives the keyboard back to the reader', async () => {
    world.files.set('C:\\d\\a.md', '# A');
    world.initial = 'C:\\d\\a.md';
    const app = await start();
    await until(() => reader() !== null);
    app.toggle();
    await until(() => sidebar()?.contains(document.activeElement) ?? false);
    app.escape();
    await until(() => sidebar() === null);
    expect(document.activeElement).toBe(reader());
  });

  test('Esc in an open dialog is left to the dialog', async () => {
    world.files.set('C:\\d\\a.md', '# A');
    world.initial = 'C:\\d\\a.md';
    const app = await start();
    await until(() => reader() !== null);
    app.toggle();
    await until(() => sidebar() !== null);
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    dialog.append(document.createElement('button'));
    document.body.append(dialog);
    const event = app.key({ key: 'Escape', code: 'Escape' }, dialog.querySelector('button'));
    expect(event.defaultPrevented).toBe(false);
    expect(sidebar()).not.toBeNull();
  });

  test('a click outside that leaves the keyboard nowhere gives it to the reader', async () => {
    world.files.set('C:\\d\\a.md', '# A');
    world.initial = 'C:\\d\\a.md';
    const app = await start();
    await until(() => reader() !== null);
    app.toggle();
    await until(() => sidebar()?.contains(document.activeElement) ?? false);
    document.querySelector('.title-bar .title')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    app.flush();
    await until(() => sidebar() === null);
    await until(() => document.activeElement === reader());
  });

  test('the outline empties while another document loads', async () => {
    world.files.set('C:\\d\\a.md', '# First\n\n## Second');
    world.files.set('C:\\d\\b.md', '# Other');
    world.initial = 'C:\\d\\a.md';
    world.stored = { sidebar: { pinned: true, width: 260, tab: 'outline' } };
    let release = () => {};
    world.gates.set('C:\\d\\b.md', new Promise((resolve) => (release = resolve)));
    world.picked = 'C:\\d\\b.md';
    const app = await start();
    await until(() => outline().length === 2);
    // What the outline shows when the window turns to the next document.
    let shown: (string | undefined)[] | null = null;
    const title = document.querySelector('.title-bar .title')!;
    new MutationObserver(() => (shown ??= outline())).observe(title, { childList: true, characterData: true, subtree: true });
    app.key({ key: 'o', code: 'KeyO', ctrlKey: true }, document.body);
    await until(() => title.textContent === 'b.md');
    expect(shown).toEqual([]);
    release();
    await until(() => outline().join() === 'Other');
  });
});
