import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';
import { footnote } from '@mdit/plugin-footnote';
import { tasklist } from '@mdit/plugin-tasklist';
import { mathPlugin } from './math';
import { rawHtml, VOID } from './raw-html';

/**
 * The Markdown half of the pipeline: source text in, unsanitized HTML out, in
 * chunks. It uses no DOM, so it can run in a worker; its result is plain data.
 * The other half (pipeline.ts) sanitizes the chunks and fills in placeholders.
 */

/** Something the Markdown half leaves as a placeholder, for the second half to fill in. */
export type Fill =
  | { kind: 'code'; code: string; lang: string }
  | { kind: 'mermaid'; code: string }
  | { kind: 'math'; tex: string; display: boolean };

export type RenderEnv = {
  headings: ParsedHeading[];
  /** Per-render attribute name that marks headings; an author cannot guess it. */
  marker: string;
  /** Per-render attribute name that marks placeholders; an author cannot guess it. */
  fill: string;
  /** Per-render attribute name that carries the alignment of a generated table cell. */
  align: string;
  fills: Fill[];
  /** Records a placeholder and returns the attribute that marks it in the HTML. */
  reserve(fill: Fill): string;
};

export interface ParsedHeading {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
}

export interface ParsedMarkdown {
  /**
   * The HTML, cut between top-level blocks where no raw HTML element is open,
   * so that each chunk parses on its own into the same nodes as the whole.
   */
  chunks: string[];
  headings: ParsedHeading[];
  fills: Fill[];
  marker: string;
  fill: string;
  align: string;
}

/** About this many characters of HTML per chunk: small enough to sanitize between frames. */
export const CHUNK_CHARS = 32_000;

const md = new MarkdownIt({ html: true, linkify: true });
// markdown-it drops `file:` destinations; an image may name a local file that
// way. The sanitizer still removes every `file:` address but those of images
// on a local drive, which the pipeline resolves.
const validateLink = md.validateLink.bind(md);
md.validateLink = (url) => /^file:/i.test(url.trim()) || validateLink(url);
md.use(footnote);
md.use(tasklist);
md.use(rawHtml);
md.use(mathPlugin);

// Code blocks leave a plain placeholder: highlighting is asynchronous and its
// output (inline styles) must not pass through the sanitizer's rules for authors.
md.renderer.rules.fence = (tokens, idx, _options, env) => {
  const { content, info } = tokens[idx];
  const lang = info.trim().match(/^\S+/)?.[0] ?? '';
  const attr = (env as RenderEnv).reserve(
    lang.toLowerCase() === 'mermaid'
      ? { kind: 'mermaid', code: content }
      : { kind: 'code', code: content, lang },
  );
  return `<pre ${attr}><code>${md.utils.escapeHtml(content)}</code></pre>\n`;
};

/** Visible text of an inline token list, without Markdown or HTML markup. */
function visibleText(tokens: Token[] | null): string {
  let out = '';
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'text':
      case 'code_inline':
      case 'math_inline':
        out += t.content;
        break;
      case 'softbreak':
      case 'hardbreak':
        out += ' ';
        break;
      case 'image':
        out += visibleText(t.children);
        break;
    }
  }
  return out;
}

md.core.ruler.push('hero_headings', (state) => {
  const env = state.env as unknown as RenderEnv;
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const open = tokens[i];
    if (open.type !== 'heading_open') continue;
    const level = Number(open.tag.slice(1)) as ParsedHeading['level'];
    const text = visibleText(tokens[i + 1]?.children ?? null).replace(/\s+/g, ' ').trim();
    open.attrSet(env.marker, String(env.headings.length));
    env.headings.push({ level, text });
  }
});

// markdown-it writes column alignment as an inline style, which the sanitizer
// removes. Only the cells it generates carry the alignment, in a per-render
// attribute that an author cannot guess; it becomes the `align` attribute after
// sanitizing. Author style stays removed.
md.core.ruler.push('hero_table_align', (state) => {
  const env = state.env as unknown as RenderEnv;
  for (const token of state.tokens) {
    if (token.type !== 'th_open' && token.type !== 'td_open') continue;
    const value = /^text-align:(left|center|right)$/.exec(String(token.attrGet('style') ?? ''))?.[1];
    token.attrs = (token.attrs ?? []).filter(([name]) => name !== 'style');
    if (value) token.attrSet(env.align, value);
  }
});

/** Returns the source without a leading front matter block. */
function stripFrontMatter(source: string): string {
  const start = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const lineEnd = (from: number) => {
    const nl = source.indexOf('\n', from);
    return nl === -1 ? source.length : nl;
  };
  const isFence = (from: number, to: number) => source.slice(from, to).trimEnd() === '---';

  let end = lineEnd(start);
  if (!isFence(start, end)) return source;
  let pos = end + 1;
  // A blank line right after the opening fence means a rule followed by text, not YAML.
  if (source.slice(pos, lineEnd(pos)).trim() === '') return source;
  while (pos <= source.length) {
    end = lineEnd(pos);
    if (isFence(pos, end)) return source.slice(Math.min(end + 1, source.length));
    if (end >= source.length) break;
    pos = end + 1;
  }
  return source;
}

const TAG = /<(\/?)([a-z][^\t\n\f\r />]*)[^>]*>/gi;

/**
 * Elements of the author's HTML still open after `html`, given `depth` open
 * before it. Errs towards "open": an element closed implicitly (a `<p>` or
 * `<li>` without its end tag) or written as `<div/>` counts as open, which only
 * makes a chunk longer.
 */
function openElements(html: string, depth: number): number {
  for (const [, slash, name] of html.matchAll(TAG)) {
    if (VOID.has(name.toLowerCase())) continue;
    depth = slash ? Math.max(0, depth - 1) : depth + 1;
  }
  return depth;
}

function rawHtmlDepth(token: Token, depth: number): number {
  if (token.type === 'html_block') return openElements(token.content, depth);
  if (token.type !== 'inline' || !token.children) return depth;
  for (const child of token.children) {
    if (child.type === 'html_inline') depth = openElements(child.content, depth);
  }
  return depth;
}

export function parseMarkdown(source: string, chunkChars = CHUNK_CHARS): ParsedMarkdown {
  const fills: Fill[] = [];
  const fill = `data-hero-${crypto.randomUUID()}`;
  const env: RenderEnv = {
    headings: [],
    marker: `data-hero-${crypto.randomUUID()}`,
    fill,
    align: `data-hero-${crypto.randomUUID()}`,
    fills,
    reserve: (item) => `${fill}="${fills.push(item) - 1}"`,
  };
  const tokens = md.parse(stripFrontMatter(source), env);

  // A top-level block ends where the nesting of the tokens returns to zero. The
  // nesting is counted here, since plugins do not always set `level` (footnotes
  // leave it at 0 inside their section). Only there, and only with no author
  // element open, may a chunk end.
  const chunks: string[] = [];
  let current = '';
  let start = 0;
  let nesting = 0;
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    nesting += token.nesting;
    depth = rawHtmlDepth(token, depth);
    if (nesting !== 0 || depth !== 0) continue;
    current += md.renderer.render(tokens.slice(start, i + 1), md.options, env);
    start = i + 1;
    if (current.length >= chunkChars) {
      chunks.push(current);
      current = '';
    }
  }
  if (start < tokens.length) current += md.renderer.render(tokens.slice(start), md.options, env);
  if (current !== '' || chunks.length === 0) chunks.push(current);

  const { headings, marker, align } = env;
  return { chunks, headings, fills, marker, fill, align };
}
