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
