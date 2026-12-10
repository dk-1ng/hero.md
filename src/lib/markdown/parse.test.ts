import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { parseMarkdown } from './parse';
import { renderMarkdown } from './pipeline';

const showcase = readFileSync('samples/showcase.md', 'utf8');

/** Renders with every top-level block in a chunk of its own, where allowed. */
const renderChunked = (source: string) =>
  renderMarkdown(source, { parse: async (s) => parseMarkdown(s, 1) });

describe('parseMarkdown', () => {
  test('a long document is split into chunks at top-level blocks', () => {
    const parsed = parseMarkdown('one\n\ntwo\n\nthree', 1);
    expect(parsed.chunks).toEqual(['<p>one</p>\n', '<p>two</p>\n', '<p>three</p>\n']);
  });

  test('a short document is one chunk', () => {
    expect(parseMarkdown('one\n\ntwo').chunks).toHaveLength(1);
  });

  test('an empty document is one empty chunk', () => {
    expect(parseMarkdown('').chunks).toEqual(['']);
  });

  test('raw HTML that spans blocks stays in one chunk', () => {
    const parsed = parseMarkdown('<details>\n<summary>s</summary>\n\ntext\n\n</details>\n\nafter', 1);
    expect(parsed.chunks).toHaveLength(2);
    expect(parsed.chunks[0]).toContain('<details>');
    expect(parsed.chunks[0]).toContain('</details>');
    expect(parsed.chunks[1]).toBe('<p>after</p>\n');
  });

  test('an inline tag left open keeps the rest of the document in its chunk', () => {
    const parsed = parseMarkdown('a <b>bold\n\nnext\n\nthird', 1);
    expect(parsed.chunks).toHaveLength(1);
  });

  test('void elements and closed pairs do not hold a chunk open', () => {
    const parsed = parseMarkdown('a<br>b <span>c</span>\n\n<img src="x.png">\n\nlast', 1);
    expect(parsed.chunks).toHaveLength(3);
  });

  test('the result is plain data that can cross to a worker', () => {
    const parsed = parseMarkdown('# Title\n\n```js\nx\n```\n\n$a$');
    expect(structuredClone(parsed)).toEqual(parsed);
    expect(parsed.headings).toEqual([{ level: 1, text: 'Title' }]);
    expect(parsed.fills.map((f) => f.kind)).toEqual(['code', 'math']);
  });
});

describe('chunked rendering', () => {
  test.each([
    ['the showcase', showcase],
    ['HTML spanning blocks', '<div>\n\n*a*\n\n</div>\n\n<details><summary>s</summary>\n\nb\n\n</details>\n\nc'],
    ['unclosed formatting', 'x <i>open\n\npara\n\n- list'],
    ['footnotes', 'a[^1] b[^2]\n\n[^1]: one\n\n[^2]: two'],
    ['duplicate headings', '# A\n\n# A\n\n<p id="a-1">taken</p>\n\n# A'],
  ])('gives the same HTML as one chunk: %s', async (_name, source) => {
    const whole = await renderMarkdown(source);
    const chunked = await renderChunked(source);
    expect(chunked.html).toBe(whole.html);
    expect(chunked.headings).toEqual(whole.headings);
  });
});

describe('render options', () => {
  test('the parse option replaces the local Markdown half', async () => {
    const parse = vi.fn(async (s: string) => parseMarkdown(s));
    const { html } = await renderMarkdown('*hi*', { parse });
    expect(parse).toHaveBeenCalledWith('*hi*');
    expect(html).toContain('<em>hi</em>');
  });

  test('an aborted render stops with an AbortError', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(renderMarkdown('text', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});
