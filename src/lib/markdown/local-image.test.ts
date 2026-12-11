import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { absoluteImagePath, IMAGE_EXTENSIONS } from './local-image';

describe('absoluteImagePath', () => {
  test('a drive path to an image, with either separator', () => {
    expect(absoluteImagePath('C:\\Users\\DK\\pic.png')).toBe('C:\\Users\\DK\\pic.png');
    expect(absoluteImagePath('d:/img/b.JPG')).toBe('d:\\img\\b.JPG');
  });

  test('a percent-encoded drive path, as markdown-it writes it', () => {
    expect(absoluteImagePath('C:%5CUsers%5CDK%5Cmy%20pic.png')).toBe('C:\\Users\\DK\\my pic.png');
  });

  test('a file URL to a local drive', () => {
    expect(absoluteImagePath('file:///C:/Users/DK/my%20pic.gif')).toBe('C:\\Users\\DK\\my pic.gif');
    expect(absoluteImagePath('FILE:///d:/a.svg')).toBe('d:\\a.svg');
    expect(absoluteImagePath('file://localhost/C:/a.webp')).toBe('C:\\a.webp');
  });

  test('only image files', () => {
    for (const src of ['C:\\x\\notes.txt', 'file:///C:/x/a.pdf', 'C:\\x\\a.exe', 'C:\\x\\png', 'C:\\x\\a.png.lnk']) {
      expect(absoluteImagePath(src), src).toBeNull();
    }
  });

  test('network, device, drive-relative and stream paths are refused', () => {
    for (const src of [
      '\\\\server\\share\\a.png',
      '//server/share/a.png',
      'file://server/share/a.png',
      'file:////server/share/a.png',
      'file:///\\\\server\\share\\a.png',
      'file:///%5C%5Cserver%5Cshare%5Ca.png',
      '\\\\?\\C:\\a.png',
      '\\\\.\\C:\\a.png',
      'C:a.png',
      'C:\\x\\a.md:hidden.png',
      'C:\\x\\a.png?x=1',
      'C:\\x\\a.png#y',
      'C:\\x\\a<b>.png',
    ]) {
      expect(absoluteImagePath(src), src).toBeNull();
    }
  });

  test('relative paths and other schemes are not absolute local paths', () => {
    for (const src of ['img/a.png', '/a.png', 'https://x.y/a.png', 'javascript:alert(1)//a.png', 'data:image/png;base64,AA', 'asset://localhost/C%3A/a.png']) {
      expect(absoluteImagePath(src), src).toBeNull();
    }
  });

  test('the image kinds are those the asset protocol serves', () => {
    const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
    const served = (config.app.security.assetProtocol.scope as string[]).map((pattern) =>
      pattern
        .slice(pattern.lastIndexOf('*.') + 2)
        .replace(/\[(.)(.)\]/g, (_, lower: string) => lower.toLowerCase()),
    );
    expect([...IMAGE_EXTENSIONS].sort()).toEqual(served.sort());
  });
});
