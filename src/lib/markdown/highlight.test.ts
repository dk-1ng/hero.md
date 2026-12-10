import { afterEach, describe, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('shiki/core');
  vi.resetModules();
});

describe('highlightCode', () => {
  test('highlights a known language with both themes as CSS variables', async () => {
    const { highlightCode } = await import('./highlight');
    const html = await highlightCode('const a = 1', 'js');
    expect(html).not.toBeNull();
    expect(html).toContain('--shiki-light');
    expect(html).toContain('--shiki-dark');
  });

  test('every token colour reaches 4.5:1 on the code surfaces of both themes', async () => {
    const { highlightCode } = await import('./highlight');
    const sample = [
      '// a comment',
      'import { x } from "mod";',
      'export default class A extends B {',
      '  static N = 42;',
      '  run(a: string, b = /re+/g): void { return this.go(`t ${a}`, true, null); }',
      '}',
      'const el = <div className="c">text</div>;',
    ].join('\n');
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const surfaces = { light: ['#f7f8f9', '#ffffff'], dark: ['#27292d', '#1e1e1e'] };
    for (const lang of ['tsx', 'rust', 'css', 'json', 'yaml']) {
      const html = (await highlightCode(lang === 'tsx' ? sample : '// a comment\nconst a = 1', lang))!;
      for (const theme of ['light', 'dark'] as const) {
        const colors = new Set(
          [...html.matchAll(new RegExp(`--shiki-${theme}:(#[0-9a-fA-F]{6})`, 'g'))].map((m) => m[1]),
        );
        expect(colors.size, `${lang} ${theme}`).toBeGreaterThan(0);
        for (const color of colors)
          for (const surface of surfaces[theme])
            expect(ratio(color, surface), `${lang} ${theme} ${color} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test('knows common aliases', async () => {
    const { highlightCode } = await import('./highlight');
    expect(await highlightCode('let a = 1', 'ts')).not.toBeNull();
    expect(await highlightCode('a = 1', 'py')).not.toBeNull();
  });

  test('every alias of the common languages works', async () => {
    const { highlightCode } = await import('./highlight');
    for (const lang of ['sh', 'yml', 'rs', 'c#', 'ps1', 'JSON', 'md', 'cpp', 'dockerfile']) {
      expect(await highlightCode('x', lang), lang).not.toBeNull();
    }
  });

  test('a rare language outside the list stays plain', async () => {
    const { highlightCode } = await import('./highlight');
    expect(await highlightCode('x', 'abap')).toBeNull();
  });

  test('an unknown language gives null', async () => {
    const { highlightCode } = await import('./highlight');
    expect(await highlightCode('abc', 'xyzzy')).toBeNull();
    expect(await highlightCode('abc', '__proto__')).toBeNull();
    expect(await highlightCode('abc', '')).toBeNull();
  });

  test('plain text is not highlighted', async () => {
    const { highlightCode } = await import('./highlight');
    expect(await highlightCode('abc', 'text')).toBeNull();
  });

  test('a block above the size limit is left plain', async () => {
    const { highlightCode, MAX_HIGHLIGHT_CHARS } = await import('./highlight');
    expect(await highlightCode('a'.repeat(MAX_HIGHLIGHT_CHARS + 1), 'js')).toBeNull();
  });

  test('a failure inside Shiki gives null instead of rejecting', async () => {
    vi.doMock('shiki/core', () => ({
      createHighlighterCore: () => Promise.reject(new Error('boom')),
    }));
    const { highlightCode } = await import('./highlight');
    await expect(highlightCode('const a = 1', 'js')).resolves.toBeNull();
  });

  test('markup in the code stays text', async () => {
    const { highlightCode } = await import('./highlight');
    const html = (await highlightCode('<img src=x onerror=alert(1)>', 'html')) ?? '';
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelector('img')).toBeNull();
    expect(doc.body.textContent).toContain('<img src=x onerror=alert(1)>');
  });
});
