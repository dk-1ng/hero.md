import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test } from 'vitest';
import type { LinkTarget } from '../document/links';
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

describe('links', () => {
  const docPath = 'C:\\docs\\a.md';
  const source = [
    '[up](#t%C3%ADtulo) [web](https://x.y/) [next](b.md#sec) [data](d.csv) [net](//srv/s/a.md)',
    '',
    '## Título',
    '',
    'body',
  ].join('\n');

  async function open(text = source) {
    const calls: LinkTarget[] = [];
    const props = { source: text, docPath, resolveAsset: (s: string) => s, onLink: (l: LinkTarget) => calls.push(l) };
    mounted = mount(ReaderView, { target: document.body, props });
    const content = document.querySelector<HTMLElement>('.md-content')!;
    const scroller = document.querySelector<HTMLElement>('.reader')!;
    await until(() => content.querySelector('a') !== null);
    return { calls, content, scroller };
  }

  const link = (content: HTMLElement, text: string) =>
    [...content.querySelectorAll('a')].find((a) => a.textContent === text)!;

  /** Dispatches the event and says whether the page's own handling was cancelled. */
  function fire(el: Element, type: string, init: MouseEventInit = {}): boolean {
    return !el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
  }

  test('an anchor link scrolls the reader to the heading, decoding the id', async () => {
    const { content, scroller, calls } = await open();
    const scroll = trackScroll(scroller);
    scroll.value = 100;
    content.querySelector('h2')!.getBoundingClientRect = () => ({ top: 400 }) as DOMRect;
    scroller.getBoundingClientRect = () => ({ top: 50 }) as DOMRect;
    expect(fire(link(content, 'up'), 'click')).toBe(true);
    expect(scroll.value).toBe(450);
    expect(calls).toEqual([]);
  });

  test('every other kind is handed to the app, and the page never navigates', async () => {
    const { content, calls } = await open();
    for (const text of ['web', 'next', 'data']) expect(fire(link(content, text), 'click')).toBe(true);
    expect(calls).toEqual([
      { kind: 'external', url: 'https://x.y/' },
      { kind: 'markdown', path: 'C:\\docs\\b.md', anchor: 'sec' },
      { kind: 'file', path: 'C:\\docs\\d.csv' },
    ]);
  });

  test('a network path link does nothing, but is still stopped', async () => {
    const { content, calls } = await open();
    expect(fire(link(content, 'net'), 'click')).toBe(true);
    expect(calls).toEqual([]);
  });

  test('middle, ctrl and shift clicks are stopped too; only plain and modified clicks act', async () => {
    const { content, calls } = await open();
    const web = link(content, 'web');
    expect(fire(web, 'auxclick', { button: 1 })).toBe(true);
    expect(fire(web, 'mousedown', { button: 1 })).toBe(true);
    expect(calls).toEqual([]);
    expect(fire(web, 'click', { ctrlKey: true })).toBe(true);
    expect(fire(web, 'click', { shiftKey: true })).toBe(true);
    expect(calls).toHaveLength(2);
  });

  test('a link inside an SVG (a diagram) is stopped and classified by its xlink:href', async () => {
    const { content, calls } = await open('[x](https://x.y/)');
    content.insertAdjacentHTML(
      'beforeend',
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' +
        '<a xlink:href="https://diagram.example/"><text>web</text></a>' +
        '<a href="about:blank"><text>blank</text></a>' +
        '<a xlink:href="//srv/s/a.md"><text>net</text></a></svg>',
    );
    const texts = [...content.querySelectorAll('svg text')];
    for (const text of texts) expect(fire(text, 'click')).toBe(true);
    expect(calls).toEqual([{ kind: 'external', url: 'https://diagram.example/' }]);
  });

  test('a click inside a link counts as a click on the link', async () => {
    const { content, calls } = await open('[**bold**](https://x.y/)');
    expect(fire(content.querySelector('a strong')!, 'click')).toBe(true);
    expect(calls).toEqual([{ kind: 'external', url: 'https://x.y/' }]);
  });

  test('a requested anchor is scrolled to once the document is in the page', async () => {
    const props = $state({
      source,
      docPath,
      resolveAsset: (s: string) => s,
      targetAnchor: null as null | { path: string; id: string },
    });
    mounted = mount(ReaderView, { target: document.body, props });
    const scroller = document.querySelector<HTMLElement>('.reader')!;
    const scroll = trackScroll(scroller);
    const content = document.querySelector<HTMLElement>('.md-content')!;
    await until(() => content.querySelector('h2') !== null);
    content.querySelector('h2')!.getBoundingClientRect = () => ({ top: 300 }) as DOMRect;
    scroller.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    props.targetAnchor = { path: docPath, id: 'título' };
    flushSync();
    await until(() => scroll.value === 300);
  });

  test('an anchor asked for along with another document waits for that document', async () => {
    const other = 'C:\\docs\\b.md';
    const props = $state({
      source: 'first',
      docPath,
      resolveAsset: (s: string) => s,
      targetAnchor: null as null | { path: string; id: string },
    });
    mounted = mount(ReaderView, { target: document.body, props });
    const scroller = document.querySelector<HTMLElement>('.reader')!;
    const scroll = trackScroll(scroller);
    const content = document.querySelector<HTMLElement>('.md-content')!;
    await until(() => content.textContent?.includes('first') ?? false);
    scroller.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    Element.prototype.getBoundingClientRect = function () {
      return { top: this.id === 'second' ? 700 - scroll.value : 0 } as DOMRect;
    };
    try {
      // A document is first opened empty and read a moment later; the anchor is
      // asked for once the text is there, while the page still shows the empty one.
      props.source = '';
      props.docPath = other;
      flushSync();
      await until(() => content.textContent === '');
      props.source = '# First\n\ntext\n\n## Second\n\nmore';
      flushSync();
      props.targetAnchor = { path: other, id: 'second' };
      flushSync();
      await until(() => content.querySelector('#second') !== null);
      await until(() => scroll.value === 700);
    } finally {
      delete (Element.prototype as Partial<Element>).getBoundingClientRect;
    }
  });
});

describe('outline', () => {
  const docPath = 'C:\\docs\\outline.md';
  const source = '# Intro\n\nfirst\n\n## Usage\n\nsecond\n\n## FAQ\n\nthird';

  test('reports the headings of the document once it is in the page', async () => {
    let reported: { level: number; text: string; id: string }[] = [];
    mounted = mount(ReaderView, {
      target: document.body,
      props: { source, docPath, resolveAsset: (s: string) => s, onHeadings: (h) => (reported = h) },
    });
    await until(() => reported.length > 0);
    expect(reported).toEqual([
      { level: 1, text: 'Intro', id: 'intro' },
      { level: 2, text: 'Usage', id: 'usage' },
      { level: 2, text: 'FAQ', id: 'faq' },
    ]);
    expect(document.getElementById('usage')?.tagName).toBe('H2');
  });

  test('reports the heading the reader is in as it scrolls', async () => {
    // jsdom has no layout: headings sit at these offsets in the scrolled content.
    const tops: Record<string, number> = { intro: 200, usage: 600, faq: 1400 };
    let scrolled = 0;
    const original = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');
    Element.prototype.getBoundingClientRect = function () {
      return { top: this.id in tops ? tops[this.id] - scrolled : 0 } as DOMRect;
    };
    try {
      let active: string | null | undefined;
      mounted = mount(ReaderView, {
        target: document.body,
        props: { source, docPath, resolveAsset: (s: string) => s, onActiveHeading: (id) => (active = id) },
      });
      const scroller = document.querySelector<HTMLElement>('.reader')!;
      Object.defineProperty(scroller, 'scrollTop', { get: () => scrolled, set: (v: number) => (scrolled = v) });
      Object.defineProperty(scroller, 'scrollHeight', { value: 5000 });
      Object.defineProperty(scroller, 'clientHeight', { value: 500 });
      const scrollTo = async (top: number, expected: string | null) => {
        scrolled = top;
        scroller.dispatchEvent(new Event('scroll'));
        await until(() => active === expected);
      };

      await until(() => active !== undefined);
      expect(active).toBeNull();
      await scrollTo(650, 'usage');
      await scrollTo(1300, 'faq');
      await scrollTo(1000, 'usage');
      // At the very end the last heading is the current one, even below the line.
      tops.faq = 4700;
      await scrollTo(4500, 'faq');
    } finally {
      if (original) Object.defineProperty(Element.prototype, 'getBoundingClientRect', original);
      else delete (Element.prototype as Partial<Element>).getBoundingClientRect;
    }
  });
});
