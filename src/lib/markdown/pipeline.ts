import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';
import { footnote } from '@mdit/plugin-footnote';
import { tasklist } from '@mdit/plugin-tasklist';
import { highlightCode } from './highlight';
import { loadMathStyles, mathPlugin, renderMath } from './math';
import { rawHtml } from './raw-html';
import { sanitize } from './sanitize';
import { createSlicer } from './slice';

export interface Heading {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  id: string;
}
export interface RenderOptions {
  resolveImage?: (src: string) => string;
}
export interface RenderResult {
  html: string;
  headings: Heading[];
}

/** Something the Markdown half leaves as a placeholder, for the second half to fill in. */
export type Fill =
  | { kind: 'code'; code: string; lang: string }
  | { kind: 'mermaid'; code: string }
  | { kind: 'math'; tex: string; display: boolean };

export type RenderEnv = {
  headings: Omit<Heading, 'id'>[];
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

const md = new MarkdownIt({ html: true, linkify: true });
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
    const level = Number(open.tag.slice(1)) as Heading['level'];
    const text = visibleText(tokens[i + 1]?.children ?? null).replace(/\s+/g, ' ').trim();
    open.attrSet(env.marker, String(env.headings.length));
    env.headings.push({ level, text });
  }
});

// markdown-it writes column alignment as an inline style, which the sanitizer
// removes. Only the cells it generates carry the alignment, in a per-render
// attribute that an author cannot guess; it becomes the `align` attribute after
// sanitizing. Author style stays removed.
const ALIGNMENTS = new Set(['left', 'center', 'right']);
md.core.ruler.push('hero_table_align', (state) => {
  const env = state.env as unknown as RenderEnv;
  for (const token of state.tokens) {
    if (token.type !== 'th_open' && token.type !== 'td_open') continue;
    const value = /^text-align:(\w+)$/.exec(String(token.attrGet('style') ?? ''))?.[1];
    token.attrs = (token.attrs ?? []).filter(([name]) => name !== 'style');
    if (value && ALIGNMENTS.has(value)) token.attrSet(env.align, value);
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

const slugOf = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-') || 'section';

/** Unique ids in linear time: each base remembers the next suffix to try. */
function createIdAllocator(taken: Iterable<string>): (text: string) => string {
  const used = new Set<string>(taken);
  const next = new Map<string, number>();
  return (text) => {
    const base = slugOf(text);
    let id = base;
    if (used.has(id)) {
      let n = next.get(base) ?? 1;
      while (used.has(`${base}-${n}`)) n++;
      id = `${base}-${n}`;
      next.set(base, n + 1);
    }
    used.add(id);
    return id;
  };
}

/** Percent-decodes what can be decoded; malformed escapes stay as written. */
function decodeSource(src: string): string {
  return src.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

/** A path relative to the document: no scheme, no drive letter, no host. */
function isRelativePath(value: string): boolean {
  const s = value.replace(/[\u0000-\u0020]/g, '');
  if (s === '') return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return false;
  return !/^[/\\]{2}/.test(s);
}

/** Genuine web or inline sources, which are never resolved. */
const isWebSource = (value: string) => /^\s*(?:https?|data):/i.test(value);

/** Parses markup that this module generated itself, in the inert document of `doc`. */
function parseTrusted(doc: Document, html: string): DocumentFragment {
  const template = doc.createElement('template');
  template.innerHTML = html;
  return template.content;
}

/**
 * Replaces the placeholders left by the Markdown half with highlighted code,
 * Mermaid markers and formulas. This runs after sanitizing, on markup written by
 * Shiki and KaTeX from text the author cannot turn into markup, so the sanitizer
 * stays as strict for the author's HTML as it is for a document without code.
 * Whatever cannot be rendered keeps its plain placeholder.
 */
async function fillPlaceholders(body: HTMLElement, env: RenderEnv): Promise<void> {
  const doc = body.ownerDocument;
  const code: { el: Element; code: string; lang: string }[] = [];
  const math: { el: Element; tex: string; display: boolean }[] = [];

  for (const el of body.querySelectorAll(`[${CSS.escape(env.fill)}]`)) {
    const item = env.fills[Number(el.getAttribute(env.fill))];
    el.removeAttribute(env.fill);
    if (item?.kind === 'mermaid') {
      el.setAttribute('class', 'mermaid-source');
      el.setAttribute('data-mermaid', '');
      el.textContent = item.code;
    } else if (item?.kind === 'code') {
      if (item.lang) {
        el.querySelector('code')?.setAttribute('class', `language-${item.lang}`);
        code.push({ el, code: item.code, lang: item.lang });
      }
    } else if (item?.kind === 'math') {
      math.push({ el, tex: item.tex, display: item.display });
    }
  }

  if (math.length > 0) {
    const [rendered] = await Promise.all([renderMath(math), loadMathStyles()]);
    math.forEach(({ el }, i) => {
      const html = rendered[i];
      if (html !== null) el.replaceWith(parseTrusted(doc, html));
    });
  }

  const yieldIfLong = createSlicer();
  for (const { el, code: text, lang } of code) {
    const html = await highlightCode(text, lang);
    if (html !== null) {
      const fragment = parseTrusted(doc, html);
      fragment.querySelector('code')?.setAttribute('class', `language-${lang}`);
      el.replaceWith(fragment);
    }
    await yieldIfLong();
  }
}

export async function renderMarkdown(
  source: string,
  opts: RenderOptions = {},
): Promise<RenderResult> {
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
  const body = sanitize(md.render(stripFrontMatter(source), env), [env.marker, fill, env.align]);

  // Everything below goes through DOM APIs, so no value can introduce markup.
  // Ids already in the document (footnotes, author HTML) are not handed out again.
  const allocate = createIdAllocator([...body.querySelectorAll('[id]')].map((el) => el.id));
  const headings: Heading[] = env.headings.map((h) => ({ ...h, id: allocate(h.text) }));
  for (const el of body.querySelectorAll(`[${CSS.escape(env.marker)}]`)) {
    const heading = headings[Number(el.getAttribute(env.marker))];
    el.removeAttribute(env.marker);
    if (heading) el.id = heading.id;
  }

  for (const cell of body.querySelectorAll(`[${CSS.escape(env.align)}]`)) {
    const value = cell.getAttribute(env.align) ?? '';
    cell.removeAttribute(env.align);
    if (ALIGNMENTS.has(value)) cell.setAttribute('align', value);
  }

  const { resolveImage } = opts;
  if (resolveImage) {
    for (const img of body.querySelectorAll('img[src]')) {
      const src = img.getAttribute('src') ?? '';
      if (isWebSource(src)) continue;
      const decoded = decodeSource(src);
      // Classified before and after decoding: `%5C%5Cserver` is a UNC path.
      if (isRelativePath(src) && isRelativePath(decoded)) {
        img.setAttribute('src', resolveImage(decoded));
      } else {
        img.removeAttribute('src');
      }
    }
  }

  await fillPlaceholders(body, env);

  return { html: body.innerHTML, headings };
}
