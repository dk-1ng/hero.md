/**
 * Find in the rendered text: case and accents do not matter, and a match may
 * run through inline elements (`mun<em>do</em>`) but never across two blocks.
 */

/** Text that is not part of the document's words. */
/** The hidden copy of a formula (`.katex-mathml`) is for screen readers: the reader sees the other one. */
const SKIPPED = 'script, style, button, textarea, [hidden], .katex-mathml';

/** Elements that end a line of text: a match does not cross from one to the next. */
const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dt, dd, figcaption, summary, div, section, article, tr, table, ul, ol';

/** Stands for the break between two blocks; no query can contain it. */
const BREAK = '\u0000';

/** The comparable form of a character: lower case, no accent marks. */
function fold(char: string): string {
  return char.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function foldAll(text: string): string {
  let out = '';
  for (const char of text) out += fold(char);
  return out;
}

/** The ranges of `container` whose text matches `query`, in document order. */
export function findRanges(container: HTMLElement, query: string): Range[] {
  const needle = foldAll(query);
  if (needle === '') return [];

  const nodes: Text[] = [];
  /** Where each node's text starts in the joined text. */
  const starts: number[] = [];
  /** The folded text, and for each of its characters, the index it came from in the joined text. */
  let folded = '';
  const origin: number[] = [];
  let length = 0;
  let lastBlock: Element | null | undefined;

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest(SKIPPED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const data = text.data;
    if (data === '') continue;
    const block = text.parentElement?.closest(BLOCK);
    if (lastBlock !== undefined && block !== lastBlock) {
      folded += BREAK;
      origin.push(length);
    }
    lastBlock = block;
    nodes.push(text);
    starts.push(length);
    let at = 0;
    for (const char of data) {
      for (const piece of fold(char)) {
        folded += piece;
        origin.push(length + at);
      }
      at += char.length;
    }
    length += data.length;
  }

  /** The node holding index `index` of the joined text, and the offset in it. */
  const locate = (index: number): { node: Text; offset: number } => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid] <= index) low = mid;
      else high = mid - 1;
    }
    return { node: nodes[low], offset: index - starts[low] };
  };

  const ranges: Range[] = [];
  for (let from = folded.indexOf(needle); from !== -1; from = folded.indexOf(needle, from + needle.length)) {
    const start = locate(origin[from]);
    // The end is the character after the last matched one; a character that
    // folds to several (or an accent mark that folds to none) is kept whole.
    const lastOrigin = origin[from + needle.length - 1];
    const lastNode = locate(lastOrigin);
    const data = lastNode.node.data;
    // A character outside the basic plane takes two units.
    let end = lastNode.offset + (data.codePointAt(lastNode.offset)! > 0xffff ? 2 : 1);
    // Combining marks that follow belong to the matched letter.
    while (end < data.length && /\p{M}/u.test(data[end])) end++;
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(lastNode.node, end);
    ranges.push(range);
  }
  return ranges;
}

/** The match after (1) or before (-1) `current`, circling round; -1 when there are none. */
export function nextIndex(current: number, total: number, direction: 1 | -1): number {
  if (total <= 0) return -1;
  return (((current + direction) % total) + total) % total;
}

const MATCH = 'find-match';
const CURRENT = 'find-current';

/** Marks the matches in the page, the current one apart, through the CSS Custom Highlight API. */
export function paintMatches(ranges: Range[], current: number): void {
  if (typeof CSS === 'undefined' || !('highlights' in CSS) || typeof Highlight === 'undefined') return;
  CSS.highlights.delete(MATCH);
  CSS.highlights.delete(CURRENT);
  if (ranges.length === 0) return;
  CSS.highlights.set(MATCH, new Highlight(...ranges));
  const now = ranges[current];
  if (now) {
    const highlight = new Highlight(now);
    highlight.priority = 1;
    CSS.highlights.set(CURRENT, highlight);
  }
}

export function clearMatches(): void {
  paintMatches([], -1);
}
