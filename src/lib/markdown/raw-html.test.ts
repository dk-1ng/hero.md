import { describe, expect, test } from 'vitest';
import MarkdownIt from 'markdown-it';
import { rawHtml } from './raw-html';

const md = () => new MarkdownIt({ html: true }).use(rawHtml);

describe('pairs that cross a closed element', () => {
  test('a closing tag of an enclosing element ends the wait for an opener', () => {
    const src = [
      '<details>\n<summary>S</summary>\nThe <iframe> tag\n</details>',
      'visible text',
      'Close it with </iframe> always.',
      '## Next',
    ].join('\n\n');
    const html = md().render(src);
    expect(html).toContain('visible text');
    expect(html).toContain('</details>');
    expect(html).toMatch(/<\/details>[\s\S]*<h2>Next<\/h2>/);
    expect(html).toContain('&lt;iframe&gt;');
  });
});

describe('cost', () => {
  test('many cuts over many open containers stay fast', { timeout: 30_000 }, () => {
    const k = 20_000;
    const src = '*b '.repeat(k) + '<svg></svg>'.repeat(k) + 'c*'.repeat(k);
    const start = performance.now();
    md().render(src);
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  test(
    'one cut that leaves very many open containers does not overflow the stack',
    { timeout: 60_000 },
    () => {
      const k = 130_000;
      const src = '<svg>' + '*b '.repeat(k) + '</svg>' + 'c*'.repeat(k);
      expect(() => md().render(src)).not.toThrow();
    },
  );
});
