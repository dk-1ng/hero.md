import type { MarkdownIt, StateBlock, StateInline } from 'markdown-it';
import type { RenderEnv } from './pipeline';
import { createSlicer } from './slice';

/**
 * Math in Markdown, in two halves. The Markdown half (`mathPlugin`) finds the
 * formulas and leaves a placeholder with the source as plain text; the pipeline
 * swaps the placeholders for KaTeX output after sanitizing (`renderMath`), so the
 * author's HTML never gets to use the markup that KaTeX needs.
 */

const isSpace = (code: number) => code === 0x20 || code === 0x09 || code === 0x0a;
const isDigit = (code: number) => code >= 0x30 && code <= 0x39;

/** Position of the next `$` at or after `from` that no backslash escapes. */
function findDollar(src: string, from: number, max: number): number {
  for (let i = from; i < max; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === '$') return i;
  }
  return -1;
}

/**
 * `$x$` and `$$x$$` in running text. A single `$` opens only when text follows
 * it directly, and closes only when it follows text and no digit follows it, so
 * that `costs $5 and $10` stays as written.
 */
function inlineMath(state: StateInline, silent: boolean): boolean {
  const { src, pos, posMax } = state;
  if (src[pos] !== '$') return false;
  const display = src[pos + 1] === '$';
  const delimiter = display ? 2 : 1;
  const start = pos + delimiter;
  if (start >= posMax) return false;
  if (!display && isSpace(src.charCodeAt(start))) return false;

  const end = findDollar(src, start, posMax);
  if (end === -1 || end === start) return false;
  if (display) {
    if (src[end + 1] !== '$') return false;
  } else if (isSpace(src.charCodeAt(end - 1)) || isDigit(src.charCodeAt(end + 1))) {
    return false;
  }

  if (!silent) {
    const token = state.push('math_inline', 'span', 0);
    token.content = src.slice(start, end);
    token.markup = display ? '$$' : '$';
  }
  state.pos = end + delimiter;
  return true;
}

/**
 * `$$` blocks: the delimiters on their own lines, or the formula on one line.
 * A block that is never closed is not math, so that it cannot swallow the rest.
 * The search for the closing line stops at the first line that cannot be inside
 * a formula: a blank line, a line that leaves the container, or a line that opens
 * another `$$` block. Each search therefore ends before the next opener, so a
 * line is only ever searched from the opener just above it, and a document is
 * read in linear time in every container.
 */
function blockMath(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  let pos = state.bMarks[startLine] + state.tShift[startLine];
  let max = state.eMarks[startLine];
  if (pos + 2 > max || state.src.slice(pos, pos + 2) !== '$$') return false;

  let firstLine = state.src.slice(pos + 2, max);
  let lastLine = '';
  let next = startLine;
  let closed = false;
  if (firstLine.trim().endsWith('$$')) {
    firstLine = firstLine.trim().slice(0, -2);
    closed = true;
  }
  while (!closed) {
    if (++next >= endLine || state.isEmpty(next)) return false;
    pos = state.bMarks[next] + state.tShift[next];
    max = state.eMarks[next];
    if (pos < max && state.sCount[next] < state.blkIndent) return false;
    const line = state.src.slice(pos, max).trim();
    if (line.endsWith('$$')) {
      lastLine = state.src.slice(pos, state.src.lastIndexOf('$$', max - 2));
      closed = true;
    } else if (line.startsWith('$$')) {
      return false;
    }
  }
  if (silent) return true;

  state.line = next + 1;
  const token = state.push('math_block', 'div', 0);
  token.block = true;
  token.map = [startLine, state.line];
  token.markup = '$$';
  token.content =
    (firstLine.trim() ? firstLine + '\n' : '') +
    state.getLines(startLine + 1, next, state.tShift[startLine], true) +
    (lastLine.trim() ? lastLine : '');
  return true;
}

export function mathPlugin(md: MarkdownIt): void {
  md.inline.ruler.after('escape', 'math_inline', inlineMath);
  md.block.ruler.after('blockquote', 'math_block', blockMath, {
    alt: ['paragraph', 'reference', 'blockquote', 'list'],
  });

  // The fallback is the source as written; it stays if KaTeX cannot be loaded.
  md.renderer.rules.math_inline = (tokens, i, _options, env) => {
    const { content, markup } = tokens[i];
    const attr = (env as RenderEnv).reserve({ kind: 'math', tex: content, display: markup === '$$' });
    return `<span ${attr}>${md.utils.escapeHtml(markup + content + markup)}</span>`;
  };
  md.renderer.rules.math_block = (tokens, i, _options, env) => {
    const { content } = tokens[i];
    const attr = (env as RenderEnv).reserve({ kind: 'math', tex: content, display: true });
    return `<div ${attr}>${md.utils.escapeHtml('$$\n' + content.trim() + '\n$$')}</div>\n`;
  };
}

let katex: Promise<typeof import('katex').default> | undefined;

/** Loads the KaTeX stylesheet, with its fonts, which are bundled with the app. */
export async function loadMathStyles(): Promise<void> {
  try {
    await import('katex/dist/katex.min.css');
  } catch {
    // Without the stylesheet formulas look unstyled; they are still there.
  }
}

/**
 * Renders formulas to KaTeX markup, in the order given; null where one cannot be
 * rendered. Trust is off: no links, images, classes or styles come from LaTeX.
 * Wrong LaTeX is shown by KaTeX itself, as its source in an error color.
 */
export async function renderMath(
  items: { tex: string; display: boolean }[],
): Promise<(string | null)[]> {
  katex ??= import('katex').then((m) => m.default);
  let engine: Awaited<typeof katex>;
  try {
    engine = await katex;
  } catch {
    katex = undefined;
    return items.map(() => null);
  }
  const out: (string | null)[] = [];
  const yieldIfLong = createSlicer();
  for (const { tex, display } of items) {
    try {
      out.push(
        engine.renderToString(tex, {
          displayMode: display,
          throwOnError: false,
          trust: false,
          maxSize: 10, // em: a formula cannot grow over the app's own interface
          strict: 'ignore',
          output: 'htmlAndMathml',
        }),
      );
    } catch {
      out.push(null);
    }
    await yieldIfLong();
  }
  return out;
}
