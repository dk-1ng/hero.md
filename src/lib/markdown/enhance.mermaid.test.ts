import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// jsdom cannot lay out SVG, so a real diagram cannot be rendered in a unit test.
// Mermaid is replaced here to check how `enhance` drives it; the picture itself
// needs a visual check in the app.
const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  parse: vi.fn(),
  render: vi.fn(),
}));
vi.mock('mermaid', () => ({ default: mermaid }));

import { enhance } from './enhance';

// Like the real library, the returned svg carries the render id.
const svgFor = (text: string, id = 'x') =>
  `<svg id="${id}" xmlns="http://www.w3.org/2000/svg"><text>${text}</text><script>alert(1)</script><rect onload="alert(2)"/></svg>`;

function mount(html: string): HTMLElement {
  const container = document.createElement('div');
  container.innerHTML = html;
  document.body.appendChild(container);
  return container;
}

beforeEach(() => {
  mermaid.initialize.mockReset();
  mermaid.parse.mockReset().mockResolvedValue(true);
  mermaid.render
    .mockReset()
    .mockImplementation(async (id: string, text: string) => ({ svg: svgFor(text, id) }));
});

afterEach(() => document.body.replaceChildren());

describe('mermaid wiring', () => {
  test('is not loaded or called without a diagram', async () => {
    const c = mount('<pre><code>x</code></pre>');
    await enhance(c, { theme: 'light', copyLabel: 'Copy' });
    expect(mermaid.initialize).not.toHaveBeenCalled();
  });

  test('initializes with strict security and the theme', async () => {
    const c = mount('<pre data-mermaid>graph TD; A-->B</pre>');
    await enhance(c, { theme: 'dark', copyLabel: 'Copy' });
    const config = mermaid.initialize.mock.calls[0][0];
    expect(config.securityLevel).toBe('strict');
    expect(config.startOnLoad).toBe(false);
    expect(config.theme).toBe('dark');
  });

  test('lays diagrams out with dagre, because the default layout (ELK) is not in the build', async () => {
    const c = mount('<pre data-mermaid>flowchart LR; A-->B</pre>');
    await enhance(c, { theme: 'light', copyLabel: 'Copy' });
    expect(mermaid.initialize.mock.calls[0][0].layout).toBe('dagre');
  });

  test('uses neutral greys and the Windows UI font, not Mermaid defaults', async () => {
    for (const theme of ['light', 'dark'] as const) {
      mermaid.initialize.mockReset();
      const c = mount('<pre data-mermaid>flowchart LR; A-->B</pre>');
      await enhance(c, { theme, copyLabel: 'Copy' });
      const config = mermaid.initialize.mock.calls[0][0];
      expect(config.fontFamily).toMatch(/^"Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI",/);
      expect(config.fontFamily).not.toMatch(/trebuchet/i);
      expect(config.themeVariables.fontFamily).toBe(config.fontFamily);
      expect(config.themeVariables.primaryColor).toBe(theme === 'dark' ? '#27292d' : '#f7f8f9');
      expect(config.themeVariables.background).toBe(theme === 'dark' ? '#1f2023' : '#ffffff');
      document.body.replaceChildren();
    }
  });

  test('replaces the source with the diagram and removes script from it', async () => {
    const c = mount('<pre class="mermaid-source" data-mermaid>graph TD; A-->B</pre>');
    await enhance(c, { theme: 'light', copyLabel: 'Copy' });
    const block = c.querySelector('[data-mermaid]')!;
    expect(block.querySelector('svg text')?.textContent).toBe('graph TD; A-->B');
    expect(block.querySelector('script')).toBeNull();
    expect(block.querySelector('[onload]')).toBeNull();
    expect(c.querySelector('pre')).toBeNull();
    expect(c.querySelector('button')).toBeNull();
  });

  test('renders again from the source for the other theme, without duplicates', async () => {
    const c = mount('<pre data-mermaid>graph TD; A-->B</pre>');
    await enhance(c, { theme: 'light', copyLabel: 'Copy' });
    await enhance(c, { theme: 'dark', copyLabel: 'Copy' });
    expect(c.querySelectorAll('[data-mermaid]')).toHaveLength(1);
    expect(c.querySelectorAll('svg')).toHaveLength(1);
    expect(mermaid.render).toHaveBeenCalledTimes(2);
    expect(mermaid.render.mock.calls[1][1]).toBe('graph TD; A-->B');
    expect(mermaid.initialize.mock.calls[1][0].theme).toBe('dark');
  });

  test('one failing diagram does not stop the others', async () => {
    mermaid.render.mockImplementation(async (id: string, text: string) => {
      if (text === 'bad') throw new Error('Parse error');
      return { svg: svgFor(text, id) };
    });
    const c = mount('<pre data-mermaid>one</pre><pre data-mermaid>bad</pre><pre data-mermaid>two</pre>');
    await expect(enhance(c, { theme: 'light', copyLabel: 'Copy' })).resolves.toBeUndefined();
    const blocks = [...c.querySelectorAll('[data-mermaid]')];
    expect(blocks.map((b) => b.querySelector('svg') !== null)).toEqual([true, false, true]);
    expect(blocks[1].textContent).toBe('bad');
  });

  test('a diagram that fails to parse is never rendered', async () => {
    mermaid.parse.mockResolvedValue(false);
    const c = mount('<pre data-mermaid>nonsense</pre>');
    await enhance(c, { theme: 'light', copyLabel: 'Copy' });
    expect(mermaid.render).not.toHaveBeenCalled();
    expect(c.querySelector('[data-mermaid]')?.textContent).toBe('nonsense');
  });

  test('stray elements that Mermaid leaves behind are removed', async () => {
    mermaid.render.mockImplementation(async (id: string) => {
      const stray = document.createElement('div');
      stray.id = `d${id}`;
      document.body.appendChild(stray);
      throw new Error('boom');
    });
    const c = mount('<pre data-mermaid>x</pre>');
    const before = document.body.children.length;
    await enhance(c, { theme: 'light', copyLabel: 'Copy' });
    expect(document.body.children.length).toBe(before);
  });

  test('Mermaid failing to load leaves the sources visible', async () => {
    mermaid.initialize.mockImplementation(() => {
      throw new Error('cannot start');
    });
    const c = mount('<pre data-mermaid>graph TD; A-->B</pre>');
    await expect(enhance(c, { theme: 'light', copyLabel: 'Copy' })).resolves.toBeUndefined();
    expect(c.querySelector('[data-mermaid]')?.textContent).toBe('graph TD; A-->B');
  });

  test('the diagram, whose svg carries the render id, survives enhance and a second run', async () => {
    const c = mount('<pre data-mermaid>graph TD; A-->B</pre>');
    await enhance(c, { theme: 'light', copyLabel: 'Copy' });
    expect(c.querySelector('[data-mermaid] svg')).not.toBeNull();
    await enhance(c, { theme: 'dark', copyLabel: 'Copy' });
    expect(c.querySelectorAll('[data-mermaid] svg')).toHaveLength(1);
    expect(mermaid.render).toHaveBeenCalledTimes(2);
  });

  test('ids are not guessable and an author element with a similar id survives', async () => {
    const c = mount(
      '<h2 id="hero-mermaid-1">one</h2><h2 id="hero-mermaid-2">two</h2><h2 id="dhero-mermaid-1">three</h2>' +
        '<pre data-mermaid>graph TD; A-->B</pre><pre data-mermaid>bad</pre>',
    );
    mermaid.render.mockImplementation(async (id: string, text: string) => {
      if (text === 'bad') throw new Error('Parse error');
      return { svg: svgFor(text, id) };
    });
    await enhance(c, { theme: 'light', copyLabel: 'Copy' });
    expect(c.querySelectorAll('h2')).toHaveLength(3);
    const ids = mermaid.render.mock.calls.map((call) => call[0] as string);
    for (const id of ids) expect(id).toMatch(/^hero-mermaid-[0-9a-f-]{36}-\d+$/);
    expect(c.querySelector('[data-mermaid] svg')).not.toBeNull();
  });

  test('temporary elements that Mermaid leaves outside the container are removed after success', async () => {
    mermaid.render.mockImplementation(async (id: string, text: string) => {
      const stray = document.createElement('div');
      stray.id = `d${id}`;
      document.body.appendChild(stray);
      return { svg: svgFor(text, id) };
    });
    const c = mount('<pre data-mermaid>graph TD; A-->B</pre>');
    const before = document.body.children.length;
    await enhance(c, { theme: 'light', copyLabel: 'Copy' });
    expect(document.body.children.length).toBe(before);
    expect(c.querySelector('svg')).not.toBeNull();
  });
});

describe('concurrent runs', () => {
  test('the latest run wins and the theme is not mixed', async () => {
    const pending: (() => void)[] = [];
    mermaid.render.mockImplementation(
      (id: string, text: string) =>
        new Promise((resolve) => {
          pending.push(() => resolve({ svg: svgFor(text, id) }));
        }),
    );
    const c = mount('<pre data-mermaid>one</pre><pre data-mermaid>two</pre>');
    const first = enhance(c, { theme: 'light', copyLabel: 'Copy' });
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const second = enhance(c, { theme: 'dark', copyLabel: 'Copy' });
    pending.shift()!(); // the light run's render finishes, after the dark run was asked for
    await first;
    await vi.waitFor(() => {
      while (pending.length > 0) pending.shift()!();
      expect(c.querySelectorAll('[data-mermaid] svg')).toHaveLength(2);
    });
    await second;

    expect(mermaid.initialize.mock.calls.map((call) => call[0].theme)).toEqual(['default', 'dark']);
    // Every render after the first one started under the dark configuration.
    const [lightInit, darkInit] = mermaid.initialize.mock.invocationCallOrder;
    const renders = mermaid.render.mock.invocationCallOrder;
    expect(renders[0]).toBeGreaterThan(lightInit);
    expect(renders.slice(1).every((order) => order > darkInit)).toBe(true);
    // The light run did not go on to the second block.
    expect(mermaid.render.mock.calls.map((call) => call[1])).toEqual(['one', 'one', 'two']);
    const sources = [...c.querySelectorAll<HTMLElement>('[data-mermaid]')].map((b) => b.dataset.mermaidSource);
    expect(sources).toEqual(['one', 'two']);
  });
});
