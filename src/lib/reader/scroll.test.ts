import { describe, expect, test } from 'vitest';
import { captureAnchor, relocateAnchor, restoreAnchor } from './scroll';

/**
 * A scroll container 500px high with a `.md-content` column of blocks, laid
 * out by hand (jsdom has no layout): each block sits at its top, inside a
 * column that starts `padding` px down.
 */
function layout(heights: number[], padding = 48) {
  const container = document.createElement('div');
  const content = document.createElement('article');
  content.className = 'md-content';
  container.append(content);
  let scrollTop = 0;
  Object.defineProperty(container, 'scrollTop', {
    get: () => scrollTop,
    set: (v: number) => (scrollTop = Math.max(0, v)),
  });
  container.getBoundingClientRect = () => new DOMRect(0, 0, 800, 500);
  let top = padding;
  for (const height of heights) {
    const block = document.createElement('p');
    const at = top;
    block.getBoundingClientRect = () => new DOMRect(0, at - scrollTop, 800, height);
    content.append(block);
    top += height;
  }
  return { container, content, scrollTo: (y: number) => (container.scrollTop = y) };
}

describe('scroll anchor', () => {
  test('captures and restores the same block', () => {
    const before = layout([100, 200, 300, 400]);
    before.scrollTo(400); // inside the third block, which starts at 348
    const anchor = captureAnchor(before.container);
    expect(anchor).toEqual({ index: 2, offset: 52 });

    // The first block grew: the third block now starts 150px lower.
    const after = layout([250, 200, 300, 400]);
    restoreAnchor(after.container, anchor);
    expect(after.container.scrollTop).toBe(550);
  });

  test('the first visible block is the first one whose bottom is below the top edge', () => {
    const { container, scrollTo } = layout([100, 200, 300]);
    scrollTo(148); // exactly the end of the first block
    expect(captureAnchor(container)).toEqual({ index: 1, offset: 0 });
  });

  test('at the top, the anchor keeps the document at the top', () => {
    const before = layout([100, 200]);
    const anchor = captureAnchor(before.container);
    const after = layout([120, 200]);
    after.scrollTo(30);
    restoreAnchor(after.container, anchor);
    expect(after.container.scrollTop).toBe(0);
  });

  test('an index past the end goes to the last block', () => {
    const { container } = layout([100, 200, 300]);
    restoreAnchor(container, { index: 9, offset: 10 });
    expect(container.scrollTop).toBe(48 + 100 + 200 + 10);
  });

  test('a null anchor does not scroll', () => {
    const { container, scrollTo } = layout([100, 200, 300]);
    scrollTo(120);
    restoreAnchor(container, null);
    expect(container.scrollTop).toBe(120);
  });

  test('an empty document has no anchor and restoring scrolls nowhere', () => {
    const { container, scrollTo } = layout([]);
    expect(captureAnchor(container)).toBeNull();
    scrollTo(0);
    restoreAnchor(container, { index: 2, offset: 5 });
    expect(container.scrollTop).toBe(0);
  });
});

describe('relocateAnchor', () => {
  /** Top-level blocks with the given texts, as the rendered column holds them. */
  const blocks = (...texts: string[]) => {
    const column = document.createElement('article');
    for (const text of texts) column.append(Object.assign(document.createElement('p'), { textContent: text }));
    return column.children;
  };

  test('a block added above moves the anchor down with its block', () => {
    const before = blocks('a', 'b', 'c', 'd');
    const after = blocks('a', 'new', 'b', 'c', 'd');
    expect(relocateAnchor({ index: 2, offset: 7 }, before, after)).toEqual({ index: 3, offset: 7 });
  });

  test('a block removed above moves the anchor up with its block', () => {
    const before = blocks('a', 'b', 'c', 'd');
    const after = blocks('b', 'c', 'd');
    expect(relocateAnchor({ index: 3, offset: 0 }, before, after)).toEqual({ index: 2, offset: 0 });
  });

  test('an unchanged position stays', () => {
    const before = blocks('a', 'b', 'c');
    const after = blocks('a', 'b', 'c', 'added below');
    expect(relocateAnchor({ index: 1, offset: 3 }, before, after)).toEqual({ index: 1, offset: 3 });
  });

  test('the anchor block itself edited keeps its index', () => {
    const before = blocks('a', 'b', 'c');
    const after = blocks('a', 'b, edited', 'c');
    expect(relocateAnchor({ index: 1, offset: 3 }, before, after)).toEqual({ index: 1, offset: 3 });
  });

  test('of repeated blocks, the nearest copy wins', () => {
    const before = blocks('x', 'same', 'y', 'same', 'z');
    const after = blocks('x', 'new', 'same', 'y', 'same', 'z');
    expect(relocateAnchor({ index: 3, offset: 0 }, before, after)).toEqual({ index: 4, offset: 0 });
  });

  test('a null anchor stays null', () => {
    expect(relocateAnchor(null, blocks('a'), blocks('a'))).toBeNull();
  });
});
