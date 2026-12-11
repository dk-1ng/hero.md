import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, test, vi } from 'vitest';

const failure = new Error('the window refused');

vi.mock('../platform/shell', () => ({
  appWindow: {
    minimize: () => Promise.reject(failure),
    toggleMaximize: () => Promise.reject(failure),
    close: () => Promise.reject(failure),
    isMaximized: async () => false,
    onResized: async () => () => {},
  },
}));

const { default: TitleBar } = await import('./TitleBar.svelte');

let mounted: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

test('a window control that fails is logged, not left as an unhandled rejection', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  try {
    mounted = mount(TitleBar, { target: document.body, props: { title: 'a.md' } });
    flushSync();
    for (const button of document.querySelectorAll<HTMLButtonElement>('.control')) button.click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(logged).toHaveBeenCalledTimes(3);
    expect(logged.mock.calls.every(([, error]) => error === failure)).toBe(true);
    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off('unhandledRejection', unhandled);
  }
});
