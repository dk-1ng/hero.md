import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { classifyLink } from '../document/links';
import { renderMarkdown } from './pipeline';

const source = readFileSync('samples/showcase.md', 'utf8');

test('the showcase document renders every feature', { timeout: 30_000 }, async () => {
  const seen: string[] = [];
  const r = await renderMarkdown(source, { resolveImage: (s) => (seen.push(s), `asset:${s}`) });
  const doc = new DOMParser().parseFromString(r.html, 'text/html');

  expect(r.html).not.toContain('This front matter block');
  expect(doc.querySelector('table')).not.toBeNull();
  expect(doc.querySelectorAll('input[type=checkbox]')).toHaveLength(3);
  expect(doc.querySelector('s, del')).not.toBeNull();
  expect(doc.querySelector('section.footnotes')).not.toBeNull();
  expect(doc.querySelector('details summary')).not.toBeNull();
  expect(doc.querySelector('kbd, sub, sup')).not.toBeNull();
  expect(doc.querySelectorAll('pre span[style]').length).toBeGreaterThan(20);
  expect(doc.querySelector('pre code.language-xyzzy')).not.toBeNull();
  expect(doc.querySelectorAll('.katex')).toHaveLength(3);
  expect(doc.querySelectorAll('.katex-display')).toHaveLength(1);
  expect(doc.body.textContent).toContain('$5 and a sandwich $10');
  expect(doc.querySelectorAll('pre[data-mermaid]')).toHaveLength(2);
  expect(r.headings.map((h) => h.level)).toContain(6);

  // Hostile examples in the sample stay inert.
  expect(doc.querySelector('script, [onerror]')).toBeNull();
  const styled = [...doc.querySelectorAll('[style]')].filter((el) => !el.closest('pre, .katex'));
  expect(styled).toEqual([]);

  const hrefs = [...doc.querySelectorAll('a')].map((a) => a.getAttribute('href'));
  expect(hrefs).toEqual(
    expect.arrayContaining([
      '#math',
      'https://commonmark.org/',
      'mailto:someone@example.com',
      'linked.md#second-section',
      'data.csv',
      'image.svg',
      '//server/share/notes.md',
    ]),
  );

  // One link of each kind the reader tells apart.
  const kinds = new Set(hrefs.map((href) => classifyLink(href ?? '', 'C:\\samples\\showcase.md').kind));
  expect(kinds).toEqual(new Set(['anchor', 'external', 'markdown', 'file', 'blocked']));
  expect(seen).toEqual(['image.svg']);
  expect(doc.querySelector('img[src="https://upload.wikimedia.org/wikipedia/commons/4/47/PNG_transparency_demonstration_1.png"]')).not.toBeNull();
});
