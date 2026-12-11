import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { classifyLink, DIRECT_OPEN_EXTENSIONS, opensDirectly } from './links';

const doc = 'C:\\docs\\a.md';

describe('classifyLink', () => {
  test('a fragment is an anchor in this document', () => {
    expect(classifyLink('#titulo', doc)).toEqual({ kind: 'anchor', id: 'titulo' });
  });

  test('an anchor is percent-decoded before it is matched with heading ids', () => {
    expect(classifyLink('#t%C3%ADtulo', doc)).toEqual({ kind: 'anchor', id: 'título' });
  });

  test('a malformed escape in an anchor does not throw', () => {
    expect(classifyLink('#100%', doc)).toEqual({ kind: 'anchor', id: '100%' });
    expect(classifyLink('#%E0%A4%A', doc)).toEqual({ kind: 'anchor', id: '%E0%A4%A' });
  });

  test('http and https are external, in the form the opener matches', () => {
    expect(classifyLink('https://x.y', doc)).toEqual({ kind: 'external', url: 'https://x.y/' });
    expect(classifyLink('https://x.y/a?b=1#c', doc)).toEqual({ kind: 'external', url: 'https://x.y/a?b=1#c' });
  });

  test('an upper-case web scheme is written in lower case, as the opener expects', () => {
    expect(classifyLink('HTTP://x.y/a?b=1#c', doc)).toEqual({ kind: 'external', url: 'http://x.y/a?b=1#c' });
    expect(classifyLink('Https://Example.COM/Path', doc)).toEqual({ kind: 'external', url: 'https://example.com/Path' });
  });

  test('mailto is external', () => {
    expect(classifyLink('mailto:a@b.c', doc)).toEqual({ kind: 'external', url: 'mailto:a@b.c' });
  });

  test('an upper-case mailto scheme is written in lower case and the address is kept', () => {
    expect(classifyLink('Mailto:Ana@B.c?subject=Oi', doc)).toEqual({ kind: 'external', url: 'mailto:Ana@B.c?subject=Oi' });
    expect(classifyLink('MAILTO:a@b.c', doc)).toEqual({ kind: 'external', url: 'mailto:a@b.c' });
  });

  test('a sibling markdown file resolves against the document folder', () => {
    expect(classifyLink('b.md', doc)).toEqual({ kind: 'markdown', path: 'C:\\docs\\b.md' });
  });

  test('parent folders are normalized and the anchor is kept', () => {
    expect(classifyLink('../x/c.md#sec', doc)).toEqual({ kind: 'markdown', path: 'C:\\x\\c.md', anchor: 'sec' });
  });

  test('a percent-encoded space in a path is decoded', () => {
    expect(classifyLink('sub/Meu%20Arquivo.md', doc)).toEqual({
      kind: 'markdown',
      path: 'C:\\docs\\sub\\Meu Arquivo.md',
    });
  });

  test('a query string is dropped', () => {
    expect(classifyLink('b.md?x=1#s', doc)).toEqual({ kind: 'markdown', path: 'C:\\docs\\b.md', anchor: 's' });
  });

  test('.markdown and upper-case extensions are markdown too', () => {
    expect(classifyLink('B.MD', doc)).toMatchObject({ kind: 'markdown' });
    expect(classifyLink('b.markdown', doc)).toMatchObject({ kind: 'markdown' });
  });

  test('an encoded hash is part of the file name, not an anchor', () => {
    expect(classifyLink('a%23b.md', doc)).toEqual({ kind: 'markdown', path: 'C:\\docs\\a#b.md' });
  });

  test('absolute drive paths are local paths, with either separator', () => {
    expect(classifyLink('C:/x/y.md', doc)).toEqual({ kind: 'markdown', path: 'C:\\x\\y.md' });
    expect(classifyLink('D:\\x\\..\\y.png', doc)).toEqual({ kind: 'file', path: 'D:\\y.png' });
  });

  test('a rooted path stays on the drive of the document', () => {
    expect(classifyLink('/x/y.md', doc)).toEqual({ kind: 'markdown', path: 'C:\\x\\y.md' });
  });

  test('parent folders cannot climb above the drive root', () => {
    expect(classifyLink('../../../z.md', doc)).toEqual({ kind: 'markdown', path: 'C:\\z.md' });
  });

  test('another file is a file link', () => {
    expect(classifyLink('foto.png', doc)).toEqual({ kind: 'file', path: 'C:\\docs\\foto.png' });
  });

  test('javascript: and file: are blocked', () => {
    expect(classifyLink('javascript:alert(1)', doc)).toEqual({ kind: 'blocked' });
    expect(classifyLink('file:///C:/x.exe', doc)).toEqual({ kind: 'blocked' });
  });

  test('other schemes are blocked, whatever the case', () => {
    for (const href of ['JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', 'ftp://h/f', 'tel:1', 'ms-settings:']) {
      expect(classifyLink(href, doc)).toEqual({ kind: 'blocked' });
    }
  });

  test('network paths are blocked', () => {
    for (const href of ['\\\\server\\share\\a.md', '//server/share/a.md', '%5C%5Cserver%5Cshare%5Ca.md']) {
      expect(classifyLink(href, doc)).toEqual({ kind: 'blocked' });
    }
  });

  test('an empty link and a link with only a query are blocked', () => {
    expect(classifyLink('', doc)).toEqual({ kind: 'blocked' });
    expect(classifyLink('   ', doc)).toEqual({ kind: 'blocked' });
    expect(classifyLink('?x=1', doc)).toEqual({ kind: 'blocked' });
  });

  test('paths with characters Windows forbids are blocked', () => {
    expect(classifyLink('a%3Ab.md', doc)).toEqual({ kind: 'blocked' });
    expect(classifyLink('a%00.md', doc)).toEqual({ kind: 'blocked' });
    expect(classifyLink('a%7Cb.md', doc)).toEqual({ kind: 'blocked' });
  });

  test('a malformed escape in a path does not throw', () => {
    expect(classifyLink('100%.md', doc)).toEqual({ kind: 'markdown', path: 'C:\\docs\\100%.md' });
  });
});

describe('opensDirectly', () => {
  test('documents, images, audio and video open with the default program', () => {
    for (const name of ['a.pdf', 'a.TXT', 'a.csv', 'a.png', 'a.JPG', 'a.mp3', 'a.mp4']) {
      expect(opensDirectly(`C:\\d\\${name}`)).toBe(true);
    }
  });

  test('programs, scripts, shortcuts, installers and web pages are never opened', () => {
    for (const name of [
      'a.exe', 'a.bat', 'a.cmd', 'a.ps1', 'a.vbs', 'a.js', 'a.lnk', 'a.msi', 'a.html', 'a.htm',
      'a.svg', 'a.docm', 'a.xlsm', 'a.hta', 'a.jar', 'a.scr', 'a.url', 'a.reg', 'a.dll', 'a',
      'a.pdf.exe', 'a.png ', 'a.png.',
    ]) {
      expect(opensDirectly(`C:\\d\\${name}`)).toBe(false);
    }
  });

  test('a dot in a folder name is not an extension', () => {
    expect(opensDirectly('C:\\d.pdf\\readme')).toBe(false);
  });

  test('the capability scope allows exactly these extensions', () => {
    const capability = JSON.parse(readFileSync('src-tauri/capabilities/default.json', 'utf8'));
    const entry = capability.permissions.find(
      (p: unknown) => typeof p === 'object' && (p as { identifier: string }).identifier === 'opener:allow-open-path',
    );
    // Tauri matches the verbatim form of an existing path (`\\?\C:\...`), so each pattern starts with it.
    // The `?` is written as `[?]`: in a glob it would stand for any character (`\\.\C:\`, `\\s\C:\`).
    for (const e of entry.allow as { path: string }[]) expect(e.path.startsWith('\\\\[?]\\[A-Za-z]:\\**\\*.')).toBe(true);
    const scoped = (entry.allow as { path: string }[]).map((e) => {
      const m = /\*\.(.*)$/.exec(e.path)!;
      return m[1].replace(/\[(.)(.)\]/g, '$1').toLowerCase();
    });
    expect([...scoped].sort()).toEqual([...DIRECT_OPEN_EXTENSIONS].sort());
  });
});
