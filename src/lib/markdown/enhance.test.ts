import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { enhance, keepDrawnDiagrams } from './enhance';
import { renderMarkdown } from './pipeline';

const opts = { theme: 'light', copyLabel: 'Copy code' } as const;

function mount(html: string): HTMLElement {
  const container = document.createElement('div');
  container.innerHTML = html;
  document.body.appendChild(container);
  return container;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('copy button', () => {
  test('every code block gets a button with the label', async () => {
    const c = mount('<pre><code>a</code></pre><p>x</p><pre><code>b</code></pre>');
    await enhance(c, opts);
    const pres = c.querySelectorAll('pre');
    expect(pres).toHaveLength(2);
    for (const pre of pres) {
      const button = pre.querySelector('button');
      expect(button?.getAttribute('aria-label')).toBe('Copy code');
      expect(button?.getAttribute('type')).toBe('button');
    }
  });

  test('running again adds no second button and follows the label', async () => {
    const c = mount('<pre><code>a</code></pre>');
    await enhance(c, opts);
    await enhance(c, { ...opts, copyLabel: 'Copiar' });
    expect(c.querySelectorAll('button')).toHaveLength(1);
    expect(c.querySelector('button')?.getAttribute('aria-label')).toBe('Copiar');
  });

  test('copies the code as written, without the button and the final line break', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { html } = await renderMarkdown('```js\nconst a = 1;\n  return <b>a</b>;\n```');
    const c = mount(html);
    await enhance(c, opts);
    c.querySelector('button')!.click();
    expect(writeText).toHaveBeenCalledWith('const a = 1;\n  return <b>a</b>;');
    vi.unstubAllGlobals();
  });

  test('shows a change after a click and goes back, without adding text', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    const c = mount('<pre><code>a</code></pre>');
    await enhance(c, opts);
    const button = c.querySelector('button')!;
    const before = button.innerHTML;
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(button.dataset.copied).toBe('');
    expect(button.innerHTML).not.toBe(before);
    expect(button.textContent).toBe('');
    await vi.advanceTimersByTimeAsync(5000);
    expect(button.hasAttribute('data-copied')).toBe(false);
    expect(button.innerHTML).toBe(before);
    vi.unstubAllGlobals();
  });

  test('a refused copy does not throw', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('no')) } });
    const c = mount('<pre><code>a</code></pre>');
    await enhance(c, opts);
    expect(() => c.querySelector('button')!.click()).not.toThrow();
    await Promise.resolve();
    vi.unstubAllGlobals();
  });

  test('mermaid blocks get no copy button', async () => {
    const c = mount('<pre class="mermaid-source" data-mermaid>not a diagram at all</pre>');
    await enhance(c, opts);
    expect(c.querySelector('button')).toBeNull();
  });

  test('a container without code is left alone', async () => {
    const c = mount('<p>text</p>');
    await enhance(c, opts);
    expect(c.innerHTML).toBe('<p>text</p>');
  });
});

describe('invalid mermaid', () => {
  let before: number;
  beforeEach(() => {
    before = document.body.children.length;
  });

  test('an invalid diagram keeps its source visible and does not reject', async () => {
    const source = 'this is ::: not -> a diagram';
    const c = mount(`<pre class="mermaid-source" data-mermaid>${source}</pre>`);
    await expect(enhance(c, opts)).resolves.toBeUndefined();
    const block = c.querySelector('[data-mermaid]');
    expect(block).not.toBeNull();
    expect(block?.textContent).toBe(source);
    expect(c.querySelector('svg')).toBeNull();
  });

  test('an invalid diagram leaves nothing behind in the document body', async () => {
    const c = mount('<pre class="mermaid-source" data-mermaid>graph TD\nA --> \n--- ???</pre>');
    await enhance(c, opts);
    await enhance(c, { ...opts, theme: 'dark' });
    // The container is the only addition; no error element or work area stays.
    expect(document.body.children.length).toBe(before + 1);
    expect(document.body.querySelectorAll('[id^="d"], [id^="mermaid"], .error-icon')).toHaveLength(0);
  });

  test('a diagram that parses but cannot be drawn here keeps its source and leaves no clutter', async () => {
    // jsdom has no SVG layout, so drawing fails after parsing succeeds: the same
    // path as any render failure in the app.
    const source = 'graph TD; A-->B';
    const c = mount(`<pre data-mermaid>${source}</pre>`);
    await expect(enhance(c, opts)).resolves.toBeUndefined();
    expect(c.querySelector('[data-mermaid]')?.textContent).toBe(source);
    expect(document.body.children.length).toBe(before + 1);
  });

  test('a bad diagram does not stop the next block', async () => {
    const c = mount(
      '<pre data-mermaid>nonsense</pre><pre data-mermaid>more nonsense</pre><pre><code>x</code></pre>',
    );
    await expect(enhance(c, opts)).resolves.toBeUndefined();
    expect(c.querySelectorAll('[data-mermaid]')).toHaveLength(2);
    expect(c.querySelectorAll('button')).toHaveLength(1);
  });
});

describe('drawn diagrams on a reload', () => {
  const drawn = (source: string) =>
    `<div class="mermaid-diagram" data-mermaid data-mermaid-source="${source}"><svg id="d-${source.length}"></svg></div>`;
  const pending = (source: string) => `<pre class="mermaid-source" data-mermaid>${source}</pre>`;

  test('a source that was already drawn takes a copy of its drawing, so it has its height at once', () => {
    const page = mount(`<p>a</p>${drawn('graph TD; A--&gt;B')}<p>b</p>`);
    const next = mount(`<p>a, edited</p>${pending('graph TD; A--&gt;B')}<p>b</p>`);
    keepDrawnDiagrams(page, next);
    const block = next.children[1] as HTMLElement;
    expect(block.className).toBe('mermaid-diagram');
    expect(block.hasAttribute('data-mermaid')).toBe(true);
    expect(block.dataset.mermaidSource).toBe('graph TD; A-->B');
    expect(block.querySelector('svg')).not.toBeNull();
    // The page keeps its own until the new content replaces it.
    expect(page.querySelector('.mermaid-diagram svg')).not.toBeNull();
  });

  test('an edited source stays a source, to be drawn again', () => {
    const page = mount(drawn('graph TD; A--&gt;B'));
    const next = mount(pending('graph TD; A--&gt;C'));
    keepDrawnDiagrams(page, next);
    expect(next.querySelector('pre.mermaid-source')?.textContent).toBe('graph TD; A-->C');
    expect(next.querySelector('.mermaid-diagram')).toBeNull();
  });

  test('each drawing is used once, in order, for repeated sources', () => {
    const page = mount(drawn('x') + drawn('y'));
    const next = mount(pending('x') + pending('y') + pending('x'));
    keepDrawnDiagrams(page, next);
    expect([...next.children].map((el) => el.tagName)).toEqual(['DIV', 'DIV', 'PRE']);
    expect((next.children[1] as HTMLElement).dataset.mermaidSource).toBe('y');
  });
});
