/**
 * Keeping the reading position across a reload: the position is the first
 * block of the column that is visible, and how far its top is above the top
 * edge of the scroll container.
 */

export interface ScrollAnchor {
  index: number;
  offset: number;
}

/** The top-level blocks of the rendered column inside `container`. */
function blocksOf(container: HTMLElement): HTMLCollection {
  return (container.querySelector('.md-content') ?? container).children;
}

/** Where `block` starts, in the scroll coordinates of `container`. */
function topOf(block: Element, container: HTMLElement, containerTop: number): number {
  return block.getBoundingClientRect().top - containerTop + container.scrollTop;
}

export function captureAnchor(container: HTMLElement): ScrollAnchor | null {
  const blocks = blocksOf(container);
  if (blocks.length === 0) return null;
  const containerTop = container.getBoundingClientRect().top;
  // Blocks are in vertical order: find the first one that ends below the top edge.
  let low = 0;
  let high = blocks.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (blocks[mid].getBoundingClientRect().bottom > containerTop) high = mid;
    else low = mid + 1;
  }
  const offset = container.scrollTop - topOf(blocks[low], container, containerTop);
  return { index: low, offset };
}

/** How far, in blocks, a reload may have moved the anchor block. */
const RELOCATE_RANGE = 500;

const sameBlock = (a: Element, b: Element | undefined) =>
  b !== undefined && a.tagName === b.tagName && a.textContent === b.textContent;

/**
 * The anchor for new content (`after`) that replaces `before`: the index of the
 * anchor block where it is now, found by its text, nearest to where it was. A
 * block added or removed above it then does not move the view by a block. If
 * the block itself changed, the index stays.
 */
export function relocateAnchor(
  anchor: ScrollAnchor | null,
  before: HTMLCollection,
  after: HTMLCollection,
): ScrollAnchor | null {
  const block = anchor && before[anchor.index];
  if (!anchor || !block || sameBlock(block, after[anchor.index])) return anchor;
  for (let distance = 1; distance <= RELOCATE_RANGE; distance++) {
    for (const index of [anchor.index + distance, anchor.index - distance]) {
      if (index >= 0 && sameBlock(block, after[index])) return { index, offset: anchor.offset };
    }
  }
  return anchor;
}

export function restoreAnchor(container: HTMLElement, anchor: ScrollAnchor | null): void {
  if (!anchor) return;
  const blocks = blocksOf(container);
  if (blocks.length === 0) return;
  const block = blocks[Math.min(anchor.index, blocks.length - 1)];
  const containerTop = container.getBoundingClientRect().top;
  container.scrollTop = topOf(block, container, containerTop) + anchor.offset;
}
