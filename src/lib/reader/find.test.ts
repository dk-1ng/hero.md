import { describe, expect, test } from 'vitest';
import { findRanges, nextIndex } from './find';

function html(markup: string): HTMLElement {
  const container = document.createElement('div');
  container.innerHTML = markup;
  return container;
}

describe('findRanges', () => {
  test('finds every occurrence, ignoring case and accents', () => {
    const ranges = findRanges(html('<p>Olá mundo, olá!</p>'), 'ola');
    expect(ranges).toHaveLength(2);
    expect(ranges.map((r) => r.toString())).toEqual(['Olá', 'olá']);
  });

  test('an empty query finds nothing', () => {
    expect(findRanges(html('<p>Olá mundo</p>'), '')).toHaveLength(0);
  });

  test('a match may span an inline element', () => {
    const ranges = findRanges(html('<p>mun<em>do</em></p>'), 'mundo');
    expect(ranges).toHaveLength(1);
    expect(ranges[0].toString()).toBe('mundo');
  });

  test('a query with accents finds text without them', () => {
    expect(findRanges(html('<p>acao e ação</p>'), 'AÇÃO')).toHaveLength(2);
  });

  test('a match does not span two blocks', () => {
    expect(findRanges(html('<p>one</p><p>two</p>'), 'onetwo')).toHaveLength(0);
  });

  test('matches do not overlap', () => {
    expect(findRanges(html('<p>aaaa</p>'), 'aa')).toHaveLength(2);
  });

  test('text of scripts, styles and buttons is not searched', () => {
    const ranges = findRanges(html('<p>x</p><button>copy</button><style>copy</style>'), 'copy');
    expect(ranges).toHaveLength(0);
  });

  test('ranges select exactly the original characters when accents are decomposed', () => {
    const ranges = findRanges(html('<p>cafe\u0301 au lait</p>'), 'cafe');
    expect(ranges.map((r) => r.toString())).toEqual(['cafe\u0301']);
  });
});

describe('findRanges and hidden text', () => {
  test('the hidden text of a formula is not searched', () => {
    const ranges = findRanges(
      html('<span class="katex"><span class="katex-mathml"><math>xyz</math></span><span class="katex-html" aria-hidden="true">xyz</span></span>'),
      'xyz',
    );
    expect(ranges).toHaveLength(1);
  });

  test('elements marked hidden are not searched', () => {
    expect(findRanges(html('<p hidden>secret</p><p>open</p>'), 'secret')).toHaveLength(0);
  });
});

describe('nextIndex', () => {
  test('wraps forwards', () => expect(nextIndex(2, 3, 1)).toBe(0));
  test('wraps backwards', () => expect(nextIndex(0, 3, -1)).toBe(2));
  test('moves within the list', () => {
    expect(nextIndex(0, 3, 1)).toBe(1);
    expect(nextIndex(2, 3, -1)).toBe(1);
  });
  test('no results gives -1', () => expect(nextIndex(0, 0, 1)).toBe(-1));
});
