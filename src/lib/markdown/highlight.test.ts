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
