import markdownIt from 'markdown-it';
import type { MarkdownIt, StateBlock, StateCore, Token } from 'markdown-it';

/**
 * Keeps raw HTML in a document from swallowing what follows it.
 *
 * Of the author's markup, only complete tags of ordinary elements reach the HTML
 * parser. The parser is therefore back in its plain text state at the end of
 * every piece of raw HTML, and Markdown output never ends up inside a tag, a
 * comment or an element whose content is discarded. What is held back:
 *
 * - elements in `SWALLOWING`: a closed pair is dropped with its content, a lone
 *   opening tag becomes visible text and a lone closing tag is dropped;
 * - comments, declarations, processing instructions and CDATA sections: dropped
 *   when closed, visible text otherwise;
 * - incomplete tags: visible text.
 *
 * This is about losing text, not about safety: the sanitizer still runs on the
 * result and does not rely on anything here.
 */
export function rawHtml(md: MarkdownIt): void {
  md.block.ruler.at('html_block', terminatedHtmlBlock, {
    alt: ['paragraph', 'reference', 'blockquote'],
  });
  // Last, so that it sees the tokens in the order in which they are rendered.
  md.core.ruler.push('raw_html', filterRawHtml);
}

/** Elements whose content ends at the first closing tag, whatever is in between. */
const RAW_TEXT = new Set([
  'script',
  'style',
  'title',
  'textarea',
  'xmp',
  'iframe',
  'noembed',
  'noframes',
  'noscript',
  'plaintext',
]);

/** Elements that the HTML parser or the sanitizer removes together with their content. */
const SWALLOWING = new Set([
  ...RAW_TEXT,
  'template',
  'select',
  'frameset',
  'svg',
  'math',
  // Parts of SVG, MathML and <select> that the sanitizer also discards on their own.
  'annotation-xml',
  'desc',
  'foreignobject',
  'mi',
  'mn',
  'mo',
  'ms',
  'mtext',
  'selectedcontent',
]);

/** Elements without a closing tag. */
export const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);

const COMMENT = '<!--';

/** Where to look for the end of other markup: start, terminator, characters to skip. */
const SPECIAL: [RegExp, string, number][] = [
  [/<!--/y, '-->', 2], // `<!-->` is a complete comment
  [/<\?/y, '?>', 2],
  [/<!\[CDATA\[/y, ']]>', 9],
  [/<![a-z]/iy, '>', 3],
];

const TAG_START = /<(\/?)([a-z][^\t\n\f\r />]*)/iy;
const ATTRIBUTE_GAP = /[\t\n\f\r /]*/y;
const ATTRIBUTE_NAME = /=?[^\t\n\f\r />=]*/y;
const EQUALS = /[\t\n\f\r ]*=[\t\n\f\r ]*/y;
const UNQUOTED_VALUE = /[^\t\n\f\r >]*/y;

function matchAt(re: RegExp, text: string, pos: number): RegExpExecArray | null {
  re.lastIndex = pos;
  return re.exec(text);
}

/**
 * Reads a tag's attributes the way the HTML parser does, from the end of its
 * name. Returns the position after `>`, or where the text that cannot belong to
 * a complete tag ends: after a quote that is never closed, or at the very end.
 */
function readTag(html: string, pos: number): { end: number; complete: boolean } {
  const skip = (re: RegExp) => {
    pos += matchAt(re, html, pos)?.[0].length ?? 0;
  };
  for (;;) {
    skip(ATTRIBUTE_GAP);
    if (pos >= html.length) return { end: pos, complete: false };
    if (html[pos] === '>') return { end: pos + 1, complete: true };
    skip(ATTRIBUTE_NAME);
    const beforeEquals = pos;
    skip(EQUALS);
    if (pos === beforeEquals) continue;
    const quote = html[pos];
    if (quote === '"' || quote === "'") {
      const close = html.indexOf(quote, pos + 1);
      if (close === -1) return { end: pos + 1, complete: false };
      pos = close + 1;
    } else {
      skip(UNQUOTED_VALUE);
    }
  }
}

/**
 * A token list being rebuilt. Opening tags of swallowing elements go in as text;
 * when the closing tag turns up, everything since the opening tag is taken out
 * again. Each token is added and removed at most once, so the cost is linear.
 */
class Output {
  readonly tokens: Token[] = [];
  /** Positions in `tokens` of the opening tags still waiting for a closing tag. */
  private waiting = new Map<string, number[]>();
  /**
   * Positions in `tokens` where the Markdown containers now open begin, as runs of
   * equal positions (a cut can move very many containers to one position).
   */
  private containers: { start: number; count: number }[] = [];

  push(token: Token): void {
    if (token.nesting === 1) {
      const top = this.containers.at(-1);
      if (top?.start === this.tokens.length) top.count++;
      else this.containers.push({ start: this.tokens.length, count: 1 });
    }
    // A pair never reaches out of the container that holds its opening tag.
    if (token.nesting === -1) this.forget(this.popContainer());
    this.tokens.push(token);
  }

  private popContainer(): number {
    const top = this.containers.at(-1);
    if (!top) return 0;
    if (--top.count === 0) this.containers.pop();
    return top.start;
  }

  open(name: string, asText: Token): void {
    const positions = this.waiting.get(name);
    if (positions) positions.push(this.tokens.length);
    else this.waiting.set(name, [this.tokens.length]);
    this.tokens.push(asText);
  }

  isWaiting(name: string): boolean {
    return this.waiting.has(name);
  }

  /** Drops the nearest open `name` and all that follows it. False if there is none. */
  close(name: string): boolean {
    const from = this.waiting.get(name)?.at(-1);
    if (from === undefined) return false;
    this.cut(from);
    return true;
  }

  /** Removes the tokens from `from` on, except container ends whose other end stays. */
  cut(from: number): void {
    this.forget(from);
    const unpaired: Token[] = [];
    for (const token of this.tokens.splice(from)) {
      if (token.nesting === -1 && unpaired.at(-1)?.nesting === 1) unpaired.pop();
      else if (token.nesting !== 0) unpaired.push(token);
    }
    for (const token of unpaired) this.tokens.push(token);
    // Containers that began in the removed part now begin where it was.
    let moved = 0;
    while ((this.containers.at(-1)?.start ?? -1) >= from) moved += this.containers.pop()!.count;
    if (moved > 0) this.containers.push({ start: from, count: moved });
  }

  /** Opening tags from `from` on stay text, whatever comes next. */
  forget(from: number): void {
    for (const [name, positions] of this.waiting) {
      while (positions.length > 0 && positions[positions.length - 1] >= from) positions.pop();
      if (positions.length === 0) this.waiting.delete(name);
    }
  }
}

/** Splits the raw HTML in `source` into what may be rendered as HTML and what is text. */
function filterToken(source: Token, out: Output, close: (name: string) => void, start = 0): void {
  const html = source.content;
  const create = (type: string, content: string): Token => {
    const token = new (source.constructor as typeof Token)(type, '', 0);
    const { block, level, map } = source;
    return Object.assign(token, { content, block, level, map });
  };

  // Terminators known to be missing from here on, so that no search is repeated.
  const missing = new Set<string>();
  const findEnd = (terminator: string, from: number): number => {
    if (missing.has(terminator)) return -1;
    const at = html.indexOf(terminator, from);
    if (at === -1) missing.add(terminator);
    return at === -1 ? -1 : at + terminator.length;
  };
  const findClosingTag = (name: string, from: number): number => {
    if (missing.has(name)) return -1;
    const re = new RegExp(`</${name}[\\t\\n\\f\\r /]*>`, 'gi');
    re.lastIndex = from;
    if (re.test(html)) return re.lastIndex;
    missing.add(name);
    return -1;
  };

  let safe = '';
  const flush = () => {
    if (safe !== '') out.push(create(source.type, safe));
    safe = '';
  };
  const text = (content: string) => {
    flush();
    if (content !== '') out.push(create('text', content));
  };
  // Inline HTML is a single tag. Text in it means that Markdown and the HTML parser
  // disagree on where the tag ends; as a text token it also counts as heading text.
  const betweenTags = (content: string) => {
    if (source.type === 'html_inline') text(content);
    else safe += content;
  };

  /** Ordinary elements opened in this token and not closed yet. */
  const enclosing: { name: string; start: number }[] = [];

  let pos = start;
  while (pos < html.length) {
    const lt = html.indexOf('<', pos);
    if (lt === -1) {
      betweenTags(html.slice(pos));
      break;
    }
    betweenTags(html.slice(pos, lt));

    const tag = matchAt(TAG_START, html, lt);
    if (!tag) {
      const special = SPECIAL.find(([re]) => matchAt(re, html, lt));
      const end = special ? findEnd(special[1], lt + special[2]) : -1;
      if (end !== -1) {
        pos = end;
      } else if (special?.[1] === '-->') {
        flush();
        out.open(COMMENT, create('text', COMMENT));
        pos = lt + COMMENT.length;
      } else {
        text('<');
        pos = lt + 1;
      }
      continue;
    }

    const name = tag[2].toLowerCase();
    const { end, complete } = readTag(html, lt + tag[0].length);
    const written = html.slice(lt, end);
    pos = end;
    if (!complete) {
      text(written);
    } else if (name === 'form') {
      // Dropped on its own: the sanitizer discards a whole form, content included,
      // when a field in it is named after a DOM property.
    } else if (!SWALLOWING.has(name)) {
      safe += written;
      if (tag[1] === '/') {
        // An element closed here ends the wait for openers that came after its own
        // opening tag: a pair never reaches out of the element that holds its opener.
        const at = enclosing.findLastIndex((e) => e.name === name);
        if (at !== -1) {
          out.forget(enclosing[at].start);
          enclosing.length = at;
        }
      } else if (!VOID.has(name) && !written.endsWith('/>')) {
        enclosing.push({ name, start: out.tokens.length });
      }
    } else if (tag[1] === '/') {
      flush();
      close(name);
    } else if ((name === 'svg' || name === 'math') && written.endsWith('/>')) {
      // Complete and empty: nothing to show.
    } else {
      const closed = RAW_TEXT.has(name) ? findClosingTag(name, end) : -1;
      if (closed !== -1) {
        pos = closed;
      } else {
        flush();
        out.open(name, create('text', written));
      }
    }
  }
  flush();
}

function filterInline(children: Token[], blocks: Output): Token[] {
  if (!blocks.isWaiting(COMMENT) && !children.some((t) => t.type === 'html_inline')) {
    return children;
  }
  const out = new Output();
  // A closing tag may also end a pair that was opened by an earlier HTML block.
  const close = (name: string) => {
    if (!out.close(name) && blocks.close(name)) out.cut(0);
  };
  for (const token of children) {
    if (token.type === 'html_inline') {
      filterToken(token, out, close);
      continue;
    }
    if (token.type === 'text' && blocks.isWaiting(COMMENT)) {
      const end = token.content.indexOf('-->');
      if (end !== -1) {
        close(COMMENT);
        token.content = token.content.slice(end + 3);
      }
    }
    out.push(token);
  }
  return out.tokens;
}

function filterRawHtml(state: StateCore): void {
  const blocks = new Output();
  const close = (name: string) => void blocks.close(name);
  for (const token of state.tokens) {
    if (token.type === 'html_block') {
      const end = blocks.isWaiting(COMMENT) ? token.content.indexOf('-->') : -1;
      if (end !== -1) close(COMMENT);
      filterToken(token, blocks, close, end === -1 ? 0 : end + 3);
      continue;
    }
    if (token.type === 'inline' && token.children) {
      token.children = filterInline(token.children, blocks);
    } else if (token.type === 'heading_open' || token.type === 'footnote_block_open') {
      // A pair split over several blocks costs at most the rest of its section.
      blocks.forget(0);
    }
    blocks.push(token);
  }
  state.tokens = blocks.tokens;
}

/** markdown-it's own rule, taken from an instance in which it is the only one. */
const htmlBlock = (() => {
  const { ruler } = markdownIt().block;
  ruler.enableOnly('html_block');
  return ruler.getRules('')[0];
})();

/** HTML blocks that end at a terminator instead of a blank line. */
const TERMINATED: [RegExp, (match: RegExpExecArray) => string][] = [
  [/^<(script|pre|style|textarea)(?=\s|>|$)/i, (m) => `</${m[1].toLowerCase()}>`],
  [/^<!--/, () => '-->'],
  [/^<\?/, () => '\\?>'],
  [/^<![a-z]/i, () => '>'],
  [/^<!\[CDATA\[/, () => '\\]\\]>'],
];

const lastTerminators = new WeakMap<StateBlock, Map<string, number>>();

/** Position of the last match of `pattern` in the source, searched once per document. */
function lastTerminator(state: StateBlock, pattern: string): number {
  let known = lastTerminators.get(state);
  if (!known) lastTerminators.set(state, (known = new Map()));
  let last = known.get(pattern);
  if (last === undefined) {
    last = -1;
    for (const match of state.src.matchAll(new RegExp(pattern, 'gi'))) last = match.index;
    known.set(pattern, last);
  }
  return last;
}

/**
 * CommonMark lets an HTML block without its terminator run to the end of the
 * document, which would show the rest as source. Such a line starts an ordinary
 * paragraph here instead.
 */
function terminatedHtmlBlock(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean,
): boolean {
  const pos = state.bMarks[startLine] + state.tShift[startLine];
  if (state.src[pos] !== '<') return false;
  const start = state.src.slice(pos, Math.min(pos + 16, state.eMarks[startLine]));
  for (const [re, terminator] of TERMINATED) {
    const match = re.exec(start);
    if (match && lastTerminator(state, terminator(match)) < pos) return false;
  }
  return htmlBlock(state, startLine, endLine, silent);
}
