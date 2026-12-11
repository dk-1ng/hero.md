import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/**
 * Drawing a diagram is held back by a gate, so that a test can look at the page
 * between a reload going in and its diagrams being drawn.
 */
const drawing = vi.hoisted(() => ({ gate: Promise.resolve() }));

vi.mock('../markdown/enhance', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../markdown/enhance')>()),
  enhance: async (container: HTMLElement) => {
    await drawing.gate;
    for (const pre of container.querySelectorAll<HTMLElement>('pre[data-mermaid]')) {
      const diagram = document.createElement('div');
      diagram.className = 'mermaid-diagram';
      diagram.setAttribute('data-mermaid', '');
      diagram.dataset.mermaidSource = pre.textContent ?? '';
      diagram.innerHTML = '<svg></svg>';
      pre.replaceWith(diagram);
    }
  },
}));

const { default: ReaderView } = await import('./ReaderView.svelte');

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function until(condition: () => boolean, limit = 20_000): Promise<void> {
  const end = Date.now() + limit;
  while (!condition()) {
    if (Date.now() > end) throw new Error('condition not reached');
    await tick();
  }
}

/**
 * jsdom has no layout: the column's blocks are stacked by hand. A diagram's
 * source is 100px high and the drawn diagram 300px; any other block is 50px.
 */
const heightOf = (el: Element) => (el.matches('pre[data-mermaid]') ? 100 : el.matches('.mermaid-diagram') ? 300 : 50);
let scrolled = 0;
const original = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');

beforeEach(() => {
  scrolled = 0;
  drawing.gate = Promise.resolve();
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const column = this.parentElement;
    if (!column?.classList.contains('md-content')) return new DOMRect(0, 0, 800, 500);
    let top = 0;
    for (const block of column.children) {
      if (block === this) break;
      top += heightOf(block);
    }
    return new DOMRect(0, top - scrolled, 800, heightOf(this));
  };
});

let mounted: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
  document.body.replaceChildren();
  if (original) Object.defineProperty(Element.prototype, 'getBoundingClientRect', original);
});

const docPath = 'C:\\docs\\diagram.md';
const withDiagram = (first: string, diagram: string) => `${first}\n\n\`\`\`mermaid\n${diagram}\n\`\`\`\n\nB\n\nC\n\nD`;

/** Opens the document with its diagram drawn and the reader 10px into paragraph C (at 400px). */
async function openBelowTheDiagram() {
  const props = $state({ source: withDiagram('A', 'graph TD; X-->Y'), docPath, resolveAsset: (s: string) => s });
  mounted = mount(ReaderView, { target: document.body, props });
  const scroller = document.querySelector<HTMLElement>('.reader')!;
  Object.defineProperty(scroller, 'scrollTop', { get: () => scrolled, set: (v: number) => (scrolled = v) });
  const content = document.querySelector<HTMLElement>('.md-content')!;
  await until(() => content.querySelector('.mermaid-diagram') !== null);
  scrolled = 410;
  // The next drawing waits until the test lets it go.
  let release = () => {};
  drawing.gate = new Promise<void>((resolve) => (release = resolve));
  return { props, scroller, content, release };
}

test('a reload keeps a drawn diagram at its height, so the text below it stays in view', { timeout: 30_000 }, async () => {
  const { props, content } = await openBelowTheDiagram();
  props.source = withDiagram('A, edited', 'graph TD; X-->Y');
  flushSync();
  await until(() => content.textContent?.includes('A, edited') ?? false);
  expect(content.querySelector('.mermaid-diagram svg')).not.toBeNull();
  expect(scrolled).toBe(410);
});

test('an edited diagram above the reader puts the text back once it is drawn', { timeout: 30_000 }, async () => {
  const { props, content, release } = await openBelowTheDiagram();
  props.source = withDiagram('A', 'graph TD; X-->Z');
  flushSync();
  await until(() => content.querySelector('pre[data-mermaid]') !== null);
  // Until it is drawn, the source is shorter: C sits at 200px.
  expect(scrolled).toBe(210);
  release();
  await until(() => content.querySelector('pre[data-mermaid]') === null);
  await until(() => scrolled === 410);
});

test('a reader who scrolls while the diagram is drawn is left where they went', { timeout: 30_000 }, async () => {
  const { props, scroller, content, release } = await openBelowTheDiagram();
  props.source = withDiagram('A', 'graph TD; X-->Z');
  flushSync();
  await until(() => content.querySelector('pre[data-mermaid]') !== null);
  scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }));
  scrolled = 100;
  release();
  await until(() => content.querySelector('pre[data-mermaid]') === null);
  for (let i = 0; i < 20; i++) await tick();
  expect(scrolled).toBe(100);
});
