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
  /** Reads of these paths fail with the error. */
  readErrors: new Map<string, unknown>(),
  /** Every folder the tree listed, in order. */
  listed: [] as string[],
  /** Every file read, in order. */
  reads: [] as string[],
  stored: {} as Record<string, unknown>,
  /** Reading the preference store waits for this. */
  prefsGate: Promise.resolve() as Promise<void>,
  initial: null as string | null,
  picked: null as string | null,
  pickedFolder: null as string | null,
  /** Every name the window was given, in order. */
  titles: [] as string[],
  /** How many times the window reported its first content. */
  firstContent: 0,
  pickedEditor: null as string | null,
  pickerCalls: 0,
  editorCalls: [] as [string, string][],
  /** What opening in the editor fails with, once per entry. */
  editorErrors: [] as unknown[],
  /** The labels of every Copy menu shown. */
  copyMenus: [] as string[],
  /** Paths handed to windows of their own. */
  windows: [] as string[],
  /** The window's handlers for files dragged over it. */
  drag: null as { hover: (paths: string[] | null) => void; drop: (paths: string[]) => void } | null,
  /** A new store for every test: mocked modules outlive `vi.resetModules`. */
  prefs: null as PrefsStore | null,
}));

vi.mock('./lib/platform/shell', () => ({
  initialDocument: async () => world.initial,
  setWindowDocument: async () => {},
  reportFirstContent: async () => void world.firstContent++,
  pickFile: async () => world.picked,
  pickFolder: async () => world.pickedFolder,
  pickEditor: async () => {
    world.pickerCalls++;
    return world.pickedEditor;
  },
  openExternal: async () => {},
  openPathDefault: async () => {},
  revealInFolder: async () => {},
  openWindow: async (path?: string) => void world.windows.push(path ?? ''),
  openInEditor: async (editor: string, file: string) => {
    world.editorCalls.push([editor, file]);
    if (world.editorErrors.length > 0) throw world.editorErrors.shift();
  },
  onFileDrop: async (handlers: NonNullable<typeof world.drag>) => {
    world.drag = handlers;
    return () => {};
  },
  showCopyMenu: async (label: string) => void world.copyMenus.push(label),
  appVersion: async () => '0.0.0',
  appWindow: {
    minimize: async () => {},
    toggleMaximize: async () => {},
    close: async () => {},
    isMaximized: async () => false,
    onResized: async () => () => {},
    setTitle: async (title: string) => void world.titles.push(title),
    setBackground: async () => {},
  },
}));

vi.mock('./lib/platform/fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/platform/fs')>();
  const fs: FileSystem = {
    async read(path) {
      world.reads.push(path);
      await world.gates.get(path);
      if (world.readErrors.has(path)) throw world.readErrors.get(path);
      const text = world.files.get(path);
      if (text === undefined) throw { kind: 'notFound', message: path };
      return { path, text, modifiedMs: 1, size: text.length };
    },
    // The files directly in the folder.
    listTree: async (root) => (world.listed.push(root), {
      name: 'd',
      path: root,
      kind: 'dir',
      children: [...world.files.keys()]
        .filter((path) => path.slice(0, path.lastIndexOf('\\')) === root)
        .map((path) => ({ name: path.slice(path.lastIndexOf('\\') + 1), path, kind: 'file' as const, children: [], truncated: false })),
      truncated: false,
    }),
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
  world.files.clear();
  world.gates.clear();
  world.readErrors.clear();
  world.listed = [];
  world.reads = [];
  world.copyMenus = [];
  world.windows = [];
  world.drag = null;
  world.stored = {};
  world.prefsGate = Promise.resolve();
  world.initial = null;
  world.picked = null;
  world.pickedFolder = null;
  world.titles = [];
  world.firstContent = 0;
  world.pickedEditor = null;
  world.pickerCalls = 0;
  world.editorCalls = [];
  world.editorErrors = [];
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
  // Made after the reset, so that the store and the window share one copy of Svelte's reactivity.
  const { createPrefs } = await vi.importActual<typeof import('./lib/platform/prefs')>('./lib/platform/prefs');
  world.prefs = createPrefs(() => backend);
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

  test('the keyboard leaving the sidebar over the text for a link in it closes the sidebar and stays on the link', async () => {
    world.files.set('C:\\d\\a.md', '# A\n\n[a link](https://example.com)');
    world.initial = 'C:\\d\\a.md';
    const app = await start();
    await until(() => document.querySelector('.md-content a') !== null);
    app.toggle();
    await until(() => sidebar()?.contains(document.activeElement) ?? false);
    const link = document.querySelector<HTMLElement>('.md-content a')!;
    link.focus();
    await until(() => sidebar() === null);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(document.activeElement).toBe(link);
  });

  test('the first document opened from the tree over the empty window leaves the sidebar open', async () => {
    world.files.set('C:\\d\\a.md', '# A');
    world.pickedFolder = 'C:\\d';
    await start();
    const openFolder = await (async () => {
      await until(() => document.querySelectorAll('.empty .row').length > 0);
      return [...document.querySelectorAll<HTMLElement>('.empty .row')][1];
    })();
    openFolder.click();
    const row = () => document.querySelector<HTMLElement>('#sidebar [role=treeitem]');
    await until(() => row() !== null && (sidebar()?.contains(document.activeElement) ?? false));
    row()!.click();
    await until(() => reader() !== null);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sidebar()).not.toBeNull();
  });

  test('the tree of a document is listed only once the sidebar shows its files', async () => {
    world.files.set('C:\\d\\a.md', '# A');
    world.initial = 'C:\\d\\a.md';
    const app = await start();
    await until(() => reader() !== null);
    await tick();
    expect(world.listed).toEqual([]);
    app.toggle();
    await until(() => document.querySelector('#sidebar [role=treeitem]') !== null);
    expect(world.listed).toEqual(['C:\\d']);
  });

  test('clicking the open document in the tree leaves it as it is', async () => {
    world.files.set('C:\\d\\a.md', '# A');
    world.initial = 'C:\\d\\a.md';
    world.stored = { sidebar: { pinned: true, width: 260, tab: 'files' } };
    await start();
    await until(() => (content()?.childElementCount ?? 0) > 0);
    const row = () => document.querySelector<HTMLElement>('#sidebar [role=treeitem]');
    await until(() => row() !== null);
    const shown = content()!.firstElementChild;
    const reads = world.reads.length;
    row()!.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(world.reads.length).toBe(reads);
    expect(content()!.firstElementChild).toBe(shown);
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

const findInput = () => document.querySelector<HTMLInputElement>('[role=search] input');
const zoomOf = () => content()!.style.getPropertyValue('--zoom');
const content = () => document.querySelector<HTMLElement>('.md-content');

async function openDocument(source = '# A\n\nOlá mundo, olá!') {
  world.files.set('C:\\d\\a.md', source);
  world.initial = 'C:\\d\\a.md';
  const app = await start();
  await until(() => (content()?.childElementCount ?? 0) > 0);
  return app;
}

const ctrl = (key: string, code = `Key${key.toUpperCase()}`) => ({ key, code, ctrlKey: true });

describe('startup timing', () => {
  test('the first rendered document is reported once, after it is painted', async () => {
    world.files.set('C:\\d\\a.md', '# A');
    world.files.set('C:\\d\\b.md', '# B');
    world.initial = 'C:\\d\\a.md';
    world.picked = 'C:\\d\\b.md';
    // jsdom paints no frames of its own: frames are queued here and run by the test.
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const paint = () => {
      while (frames.length > 0) frames.shift()!();
    };
    const app = await start();
    // Rendered, but not painted yet: nothing is reported.
    await until(() => frames.length > 0);
    expect(world.firstContent).toBe(0);
    paint();
    paint();
    expect(world.firstContent).toBe(1);
    app.key({ key: 'o', code: 'KeyO', ctrlKey: true }, document.body);
    await until(() => world.titles.at(-1) === 'b.md - hero.md');
    await until(() => (document.querySelector('.reader h1')?.textContent ?? '').includes('B'));
    paint();
    expect(world.firstContent).toBe(1);
  });
});

describe('the window title', () => {
  test('is the document name, kept as written even with dollar signs in it', async () => {
    world.files.set('C:\\d\\cost$$.md', '# A');
    world.files.set('C:\\d\\a$&b.md', '# B');
    world.initial = 'C:\\d\\cost$$.md';
    world.picked = 'C:\\d\\a$&b.md';
    const app = await start();
    await until(() => world.titles.at(-1) === 'cost$$.md - hero.md');
    app.key({ key: 'o', code: 'KeyO', ctrlKey: true }, document.body);
    await until(() => world.titles.at(-1) === 'a$&b.md - hero.md');
  });
});

describe('find in the window', () => {
  // jsdom has no layout: a match has no box, so it is scrolled to through its element.
  beforeEach(() => {
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    Element.prototype.scrollIntoView = () => {};
  });

  test('Ctrl+F opens the find bar with the keyboard in it, and typing counts the matches', async () => {
    const app = await openDocument();
    app.key(ctrl('f'));
    await until(() => findInput() !== null && document.activeElement === findInput());
    const input = findInput()!;
    input.value = 'ola';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => document.querySelector('[role=search] [role=status]')?.textContent === '1 of 2');
  });

  test('Esc closes the find bar first and leaves the sidebar alone', async () => {
    const app = await openDocument();
    app.toggle();
    await until(() => sidebar() !== null);
    app.key(ctrl('f'));
    await until(() => document.activeElement === findInput());
    app.escape();
    expect(findInput()).toBeNull();
    expect(sidebar()).not.toBeNull();
    // The next Esc is the sidebar's.
    app.escape();
    await until(() => sidebar() === null);
  });

  test('a reload runs the search again', async () => {
    const app = await openDocument();
    app.key(ctrl('f'));
    await until(() => document.activeElement === findInput());
    findInput()!.value = 'olá';
    findInput()!.dispatchEvent(new Event('input', { bubbles: true }));
    const status = () => document.querySelector('[role=search] [role=status]')?.textContent;
    await until(() => status() === '1 of 2');
    world.files.set('C:\\d\\a.md', '# A\n\nolá olá olá');
    // The document module watches the disk; the mocked watcher is silent, so reopen it.
    world.picked = 'C:\\d\\a.md';
    app.key(ctrl('o'), document.body);
    await until(() => status() === '1 of 3');
  });
});

describe('find stepping', () => {
  beforeEach(() => {
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    Element.prototype.scrollIntoView = () => {};
  });

  test('Enter and Shift+Enter move through the matches and round the ends', async () => {
    const app = await openDocument('olá olá olá');
    app.key(ctrl('f'));
    await until(() => document.activeElement === findInput());
    findInput()!.value = 'ola';
    findInput()!.dispatchEvent(new Event('input', { bubbles: true }));
    const status = () => document.querySelector('[role=search] [role=status]')?.textContent;
    await until(() => status() === '1 of 3');
    app.key({ key: 'Enter', code: 'Enter' });
    expect(status()).toBe('2 of 3');
    app.key({ key: 'Enter', code: 'Enter', shiftKey: true });
    app.key({ key: 'Enter', code: 'Enter', shiftKey: true });
    expect(status()).toBe('3 of 3');
    app.key({ key: 'Enter', code: 'Enter' });
    expect(status()).toBe('1 of 3');
  });

  test('a match is brought to the middle of the view by its own box', async () => {
    const app = await openDocument('olá');
    const scroller = reader()!;
    let top = 0;
    Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (v: number) => (top = v) });
    scroller.getBoundingClientRect = () => new DOMRect(0, 0, 800, 500);
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 900, 40, 20);
    app.key(ctrl('f'));
    await until(() => document.activeElement === findInput());
    findInput()!.value = 'ola';
    findInput()!.dispatchEvent(new Event('input', { bubbles: true }));
    // 900 below the top edge, 20 tall: its middle (910) goes to the middle of the 500px view (250).
    await until(() => top === 660);
  });
});

describe('zoom', () => {
  test('Ctrl plus, minus and zero change the zoom of the text only, and it is stored', async () => {
    const app = await openDocument();
    expect(zoomOf()).toBe('');
    app.key(ctrl('+', 'Equal'));
    await until(() => zoomOf() === '1.1');
    app.key(ctrl('+', 'Equal'));
    await until(() => zoomOf() === '1.2');
    expect(world.stored.zoom).toBe(1.2);
    app.key(ctrl('-', 'Minus'));
    await until(() => zoomOf() === '1.1');
    app.key(ctrl('0', 'Digit0'));
    await until(() => zoomOf() === '');
    expect(document.documentElement.style.getPropertyValue('--zoom')).toBe('');
  });

  test('the stored zoom applies when the window opens', async () => {
    world.stored = { zoom: 1.5 };
    await openDocument();
    await until(() => zoomOf() === '1.5');
  });

  test('Ctrl and the wheel zoom, and are not left to the browser', async () => {
    await openDocument();
    const up = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true, bubbles: true });
    window.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
    await until(() => zoomOf() === '1.1');
    const plain = new WheelEvent('wheel', { deltaY: -100, cancelable: true, bubbles: true });
    window.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
  });
});

describe('the external editor', () => {
  test('Ctrl+E before the preferences are read still uses the saved editor', async () => {
    world.files.set('C:\\d\\a.md', '# A');
    world.initial = 'C:\\d\\a.md';
    world.stored = { editorPath: 'C:\\ed\\ed.exe' };
    world.pickedEditor = 'C:\\ed\\other.exe';
    let release = () => {};
    world.prefsGate = new Promise((resolve) => (release = resolve));
    const app = await start();
    await until(() => document.querySelector('.title-bar .title')?.textContent === 'a.md');
    app.key(ctrl('e'), document.body);
    release();
    await until(() => world.editorCalls.length === 1);
    expect(world.editorCalls[0]).toEqual(['C:\\ed\\ed.exe', 'C:\\d\\a.md']);
    expect(world.pickerCalls).toBe(0);
  });

  test('Ctrl+E opens the document in the saved editor', async () => {
    world.stored = { editorPath: 'C:\\ed\\ed.exe' };
    const app = await openDocument();
    await until(() => world.prefs!.loaded);
    app.key(ctrl('e'));
    await until(() => world.editorCalls.length === 1);
    expect(world.editorCalls[0]).toEqual(['C:\\ed\\ed.exe', 'C:\\d\\a.md']);
  });

  test('without an editor, asks for one, saves it and then opens the document', async () => {
    world.pickedEditor = 'C:\\ed\\new.exe';
    const app = await openDocument();
    app.key(ctrl('e'));
    await until(() => world.editorCalls.length === 1);
    expect(world.editorCalls[0]).toEqual(['C:\\ed\\new.exe', 'C:\\d\\a.md']);
    expect(world.stored.editorPath).toBe('C:\\ed\\new.exe');
  });

  test('a cancelled choice opens nothing', async () => {
    const app = await openDocument();
    app.key(ctrl('e'));
    await until(() => world.pickerCalls === 1);
    await tick();
    expect(world.editorCalls).toEqual([]);
    expect(world.stored.editorPath).toBeUndefined();
  });

  test('an editor that is gone is forgotten and asked for again', async () => {
    world.stored = { editorPath: 'C:\\ed\\gone.exe' };
    world.pickedEditor = 'C:\\ed\\other.exe';
    world.editorErrors = [{ kind: 'notFound', message: 'whatever the shell words it' }];
    const app = await openDocument();
    await until(() => world.prefs!.loaded);
    app.key(ctrl('e'));
    await until(() => world.editorCalls.length === 2);
    expect(world.editorCalls[1]).toEqual(['C:\\ed\\other.exe', 'C:\\d\\a.md']);
    expect(world.stored.editorPath).toBe('C:\\ed\\other.exe');
  });

  test('a missing document does not make the editor forgotten', async () => {
    world.stored = { editorPath: 'C:\\ed\\ed.exe' };
    world.editorErrors = [{ kind: 'documentNotFound', message: 'whatever the shell words it' }];
    const app = await openDocument();
    await until(() => world.prefs!.loaded);
    app.key(ctrl('e'));
    await until(() => document.querySelector('.notice') !== null);
    expect(world.stored.editorPath).toBe('C:\\ed\\ed.exe');
  });
});

describe('notices', () => {
  const noticeText = () => document.querySelector('.notice')?.textContent?.trim();

  test('a file over the size limit says so, not that it could not be read', async () => {
    const { t } = await import('./lib/i18n');
    world.initial = 'C:\\d\\big.md';
    world.readErrors.set('C:\\d\\big.md', { kind: 'tooLarge', message: 'C:\\d\\big.md: larger than the limit' });
    await start();
    await until(() => noticeText() !== undefined);
    expect(t.notice.tooLarge).not.toBe(t.notice.unreadable);
    expect(noticeText()).toBe(t.notice.tooLarge);
  });
});

describe('links to other Markdown files', () => {
  const noticeText = () => document.querySelector('.notice')?.textContent?.trim();
  const titleText = () => document.querySelector('.title-bar .title')?.textContent;
  const clickLink = (text: string) =>
    [...document.querySelectorAll<HTMLElement>('.md-content a')].find((a) => a.textContent === text)!.click();

  test('a link to a file that does not exist keeps the document and says so', async () => {
    const { t } = await import('./lib/i18n');
    await openDocument('# A\n\n[gone](missing.md)');
    clickLink('gone');
    await until(() => noticeText() !== undefined);
    expect(noticeText()).toBe(t.notice.linkMissing);
    expect(titleText()).toBe('a.md');
    expect(document.querySelector('.reader h1')?.textContent).toContain('A');
  });

  test('a link to a file that is too large keeps the document and says so', async () => {
    const { t } = await import('./lib/i18n');
    world.readErrors.set('C:\\d\\big.md', { kind: 'tooLarge', message: 'too large' });
    await openDocument('# A\n\n[big](big.md)');
    clickLink('big');
    await until(() => noticeText() !== undefined);
    expect(noticeText()).toBe(t.notice.tooLarge);
    expect(titleText()).toBe('a.md');
  });

  test('a link to a file that exists opens it in the window', async () => {
    world.files.set('C:\\d\\b.md', '# B');
    await openDocument('# A\n\n[next](b.md)');
    clickLink('next');
    await until(() => titleText() === 'b.md');
    await until(() => (document.querySelector('.reader h1')?.textContent ?? '').includes('B'));
    expect(noticeText()).toBeUndefined();
  });
});

describe('the context menu', () => {
  const rightClick = (on: Element) => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    on.dispatchEvent(event);
    return event;
  };

  test('the browser menu never shows, and nothing replaces it without a selection', async () => {
    await openDocument('# A\n\nSome text.');
    window.getSelection()?.removeAllRanges();
    const event = rightClick(document.querySelector('.md-content p')!);
    expect(event.defaultPrevented).toBe(true);
    await tick();
    expect(world.copyMenus).toEqual([]);
    expect(rightClick(document.querySelector('.title-bar')!).defaultPrevented).toBe(true);
  });

  test('selected text gets a menu with only Copy', async () => {
    const { t } = await import('./lib/i18n');
    await openDocument('# A\n\nSome text.');
    const paragraph = document.querySelector('.md-content p')!;
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    const event = rightClick(paragraph);
    expect(event.defaultPrevented).toBe(true);
    await until(() => world.copyMenus.length === 1);
    expect(world.copyMenus).toEqual([t.contextMenu.copy]);
    window.getSelection()!.removeAllRanges();
  });
});

describe('keys and dropped files', () => {
  const titleText = () => document.querySelector('.title-bar .title')?.textContent;

  test('Ctrl+O opens the chosen file in this window and remembers it', async () => {
    world.files.set('C:\\e\\b.md', '# B');
    world.picked = 'C:\\e\\b.md';
    const app = await openDocument();
    const event = app.key(ctrl('o'), document.body);
    expect(event.defaultPrevented).toBe(true);
    await until(() => titleText() === 'b.md');
    await until(() => JSON.stringify(world.stored.recents ?? []).includes('C:\\\\e\\\\b.md'));
  });

  test('Ctrl+O cancelled keeps the document', async () => {
    world.picked = null;
    const app = await openDocument();
    app.key(ctrl('o'), document.body);
    await tick();
    await tick();
    expect(titleText()).toBe('a.md');
  });

  test('Ctrl+Shift+L opens the sidebar and closes it again', async () => {
    const app = await openDocument();
    expect(sidebar()).toBeNull();
    const event = app.key({ key: 'L', code: 'KeyL', ctrlKey: true, shiftKey: true }, document.body);
    expect(event.defaultPrevented).toBe(true);
    await until(() => sidebar() !== null);
    app.key({ key: 'L', code: 'KeyL', ctrlKey: true, shiftKey: true }, document.body);
    await until(() => sidebar() === null);
  });

  test('Ctrl+Shift+T switches between the light and dark themes and stores the choice', async () => {
    const app = await openDocument();
    await until(() => world.prefs!.loaded);
    const toggleTheme = () => app.key({ key: 'T', code: 'KeyT', ctrlKey: true, shiftKey: true }, document.body);
    expect(toggleTheme().defaultPrevented).toBe(true);
    await until(() => world.stored.theme === 'dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    toggleTheme();
    await until(() => world.stored.theme === 'light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  test('dropped Markdown files: the first opens here, the others in windows of their own, the rest is ignored', async () => {
    world.files.set('C:\\e\\b.md', '# B');
    await openDocument();
    await until(() => world.drag !== null);
    world.drag!.hover(['C:\\e\\b.md']);
    await until(() => document.querySelector('.drop') !== null);
    world.drag!.hover(null);
    world.drag!.drop(['C:\\e\\notes.txt', 'C:\\e\\b.md', 'C:\\e\\c.MARKDOWN', 'C:\\e\\pic.png']);
    await until(() => titleText() === 'b.md');
    expect(world.windows).toEqual(['C:\\e\\c.MARKDOWN']);
    expect(document.querySelector('.drop')).toBeNull();
  });

  test('dragging only other files over the window shows no hint', async () => {
    await openDocument();
    await until(() => world.drag !== null);
    world.drag!.hover(['C:\\e\\pic.png']);
    await tick();
    expect(document.querySelector('.drop')).toBeNull();
  });
});
