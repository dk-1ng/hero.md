import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';
import { footnote } from '@mdit/plugin-footnote';
import { tasklist } from '@mdit/plugin-tasklist';
import { rawHtml } from './raw-html';
import { sanitize } from './sanitize';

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

type RenderEnv = {
  headings: Omit<Heading, 'id'>[];
  /** Per-render attribute name that marks headings; an author cannot guess it. */
  marker: string;
};

const md = new MarkdownIt({ html: true, linkify: true });
md.use(footnote);
md.use(tasklist);
md.use(rawHtml);

/** Visible text of an inline token list, without Markdown or HTML markup. */
function visibleText(tokens: Token[] | null): string {
  let out = '';
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'text':
      case 'code_inline':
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
function createIdAllocator(): (text: string) => string {
  const used = new Set<string>();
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

export async function renderMarkdown(
  source: string,
  opts: RenderOptions = {},
): Promise<RenderResult> {
  const env: RenderEnv = { headings: [], marker: `data-hero-${crypto.randomUUID()}` };
  const body = sanitize(md.render(stripFrontMatter(source), env));

  // Everything below goes through DOM APIs, so no value can introduce markup.
  const allocate = createIdAllocator();
  const headings: Heading[] = env.headings.map((h) => ({ ...h, id: allocate(h.text) }));
  for (const el of body.querySelectorAll(`[${CSS.escape(env.marker)}]`)) {
    const heading = headings[Number(el.getAttribute(env.marker))];
    el.removeAttribute(env.marker);
    if (heading) el.id = heading.id;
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

  return { html: body.innerHTML, headings };
}
