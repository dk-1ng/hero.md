import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, test } from 'vitest';
import ReaderView from './ReaderView.svelte';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function until(condition: () => boolean, limit = 20_000): Promise<void> {
  const end = Date.now() + limit;
  while (!condition()) {
    if (Date.now() > end) throw new Error('condition not reached');
    await tick();
  }
}

let mounted: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
  document.body.replaceChildren();
});

/** jsdom has no layout: record what the view does to the scroll position. */
function trackScroll(scroller: HTMLElement): { value: number } {
  const state = { value: 0 };
  Object.defineProperty(scroller, 'scrollTop', {
    get: () => state.value,
    set: (v: number) => (state.value = v),
  });
  return state;
}

test(
  'a change that arrives while a long document is still going in keeps the position',
  { timeout: 60_000 },
  async () => {
    // Enough blocks that inserting them takes several slices.
    const long = Array.from({ length: 3000 }, (_, i) => `Paragraph ${i}.`).join('\n\n');
    const props = $state({ source: long, docPath: 'C:\\docs\\long.md', resolveAsset: (s: string) => s });
    mounted = mount(ReaderView, { target: document.body, props });
    const scroller = document.querySelector<HTMLElement>('.reader')!;
    const content = document.querySelector<HTMLElement>('.md-content')!;
    const scroll = trackScroll(scroller);

    // The first rendering is partly in: the reader scrolls down and the file changes.
    await until(() => content.childElementCount > 0);
    expect(content.childElementCount).toBeLessThan(3000);
    scroll.value = 500;
    props.source = `${long}\n\nAdded at the end.`;
    flushSync();

    await until(() => content.lastElementChild?.textContent === 'Added at the end.');
    // The same document was reloaded: no jump back to the top.
    expect(scroll.value).toBe(500);
  },
);

test('another document starts at the top', { timeout: 30_000 }, async () => {
  const props = $state({ source: '# A\n\none', docPath: 'C:\\docs\\a.md', resolveAsset: (s: string) => s });
  mounted = mount(ReaderView, { target: document.body, props });
  const content = document.querySelector<HTMLElement>('.md-content')!;
  const scroll = trackScroll(document.querySelector<HTMLElement>('.reader')!);
  await until(() => content.textContent?.includes('one') ?? false);

  scroll.value = 300;
  props.source = '# B\n\ntwo';
  props.docPath = 'C:\\docs\\b.md';
  flushSync();
  await until(() => content.textContent?.includes('two') ?? false);
  expect(scroll.value).toBe(0);
});

test('only the latest of several quick changes reaches the page', { timeout: 30_000 }, async () => {
  const props = $state({ source: 'first', docPath: 'C:\\docs\\a.md', resolveAsset: (s: string) => s });
  mounted = mount(ReaderView, { target: document.body, props });
  const content = document.querySelector<HTMLElement>('.md-content')!;
  props.source = 'second';
  flushSync();
  props.source = 'third';
  flushSync();
  await until(() => content.textContent?.includes('third') ?? false);
  for (let i = 0; i < 20; i++) await tick();
  expect(content.textContent?.trim()).toBe('third');
});
