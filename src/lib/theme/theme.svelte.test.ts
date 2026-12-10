import type { PrefsBackend } from '../platform/prefs';

type Listener = (event: { matches: boolean }) => void;

/** A stand-in for the system color scheme, which tests can switch. */
function fakeSystem(dark: boolean) {
  const listeners = new Set<Listener>();
  const query = {
    get matches() {
      return dark;
    },
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_type: string, fn: Listener) => listeners.add(fn),
    removeEventListener: (_type: string, fn: Listener) => listeners.delete(fn),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn((media: string) => {
      expect(media).toBe('(prefers-color-scheme: dark)');
      return query;
    }),
  );
  return {
    switchTo(next: boolean) {
      dark = next;
      for (const fn of listeners) fn({ matches: next });
    },
  };
}

/** A fresh module, so that each test starts from the system preference it set up. */
async function loadTheme() {
  vi.resetModules();
  return (await import('./theme.svelte')).theme;
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-theme');
});

test('the system choice follows the system', async () => {
  fakeSystem(true);
  const theme = await loadTheme();
  expect(theme.choice).toBe('system');
  expect(theme.resolved).toBe('dark');
});

test('a fixed choice ignores the system', async () => {
  const system = fakeSystem(true);
  const theme = await loadTheme();
  theme.set('light');
  expect(theme.resolved).toBe('light');
  system.switchTo(false);
  theme.set('dark');
  expect(theme.resolved).toBe('dark');
  system.switchTo(true);
  system.switchTo(false);
  expect(theme.resolved).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
});

test('a system change updates resolved when the choice is system', async () => {
  const system = fakeSystem(false);
  const theme = await loadTheme();
  expect(theme.resolved).toBe('light');
  system.switchTo(true);
  expect(theme.resolved).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
  system.switchTo(false);
  expect(theme.resolved).toBe('light');
  expect(document.documentElement.dataset.theme).toBe('light');
});

test('set applies data-theme on documentElement', async () => {
  fakeSystem(false);
  const theme = await loadTheme();
  // Applied as soon as the module loads, before anything is drawn.
  expect(document.documentElement.dataset.theme).toBe('light');
  theme.set('dark');
  expect(theme.choice).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
  theme.set('system');
  expect(theme.choice).toBe('system');
  expect(document.documentElement.dataset.theme).toBe('light');
});

test('assigning choice is the same as set', async () => {
  fakeSystem(true);
  const theme = await loadTheme();
  theme.choice = 'light';
  expect(theme.resolved).toBe('light');
  expect(document.documentElement.dataset.theme).toBe('light');
});

test('the choice the shell found in the preferences applies before anything else', async () => {
  fakeSystem(false);
  vi.stubGlobal('__HERO_MD_THEME__', 'dark');
  const theme = await loadTheme();
  expect(theme.choice).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
});

test('an unknown choice from the shell falls back to the system', async () => {
  fakeSystem(true);
  vi.stubGlobal('__HERO_MD_THEME__', 'azul');
  const theme = await loadTheme();
  expect(theme.choice).toBe('system');
  expect(theme.resolved).toBe('dark');
});

/** A preference store kept in memory, shared like the real one. */
function memoryPrefs(initial: Record<string, unknown>) {
  const data = { ...initial };
  const listeners = new Set<(key: string, value: unknown) => void>();
  const backend = (): PrefsBackend => ({
    read: async () => ({ ...data }),
    write: async (entries) => {
      for (const [key, value] of Object.entries(entries)) {
        data[key] = value;
        for (const listener of listeners) listener(key, value);
      }
    },
    watch: async (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  });
  return { data, backend };
}

/** Fresh theme, preferences and Svelte runtime, all from the same module graph. */
async function loadBound() {
  const theme = await loadTheme();
  const { createPrefs } = await import('../platform/prefs');
  const { flushSync } = await import('svelte');
  return { theme, createPrefs, flushSync };
}

test('a bound theme follows the stored choice once it is loaded', async () => {
  fakeSystem(false);
  vi.stubGlobal('__HERO_MD_THEME__', 'dark');
  const { theme, createPrefs, flushSync } = await loadBound();
  const store = memoryPrefs({ theme: 'light' });
  const prefs = createPrefs(store.backend);
  const unbind = theme.bind(prefs);
  flushSync();
  // Not loaded yet: the defaults must not replace the choice the shell gave.
  expect(theme.choice).toBe('dark');
  await prefs.load();
  flushSync();
  expect(theme.choice).toBe('light');
  // Another window picks dark.
  await createPrefs(store.backend).update({ theme: 'dark' });
  flushSync();
  expect(theme.choice).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
  unbind();
});

test('a bound theme stores every choice made here', async () => {
  fakeSystem(false);
  const { theme, createPrefs, flushSync } = await loadBound();
  const store = memoryPrefs({});
  const prefs = createPrefs(store.backend);
  const unbind = theme.bind(prefs);
  await prefs.load();
  theme.set('dark');
  await vi.waitFor(() => expect(store.data.theme).toBe('dark'));
  flushSync();
  expect(theme.choice).toBe('dark');
  unbind();
  theme.set('light');
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(store.data.theme).toBe('dark');
});
