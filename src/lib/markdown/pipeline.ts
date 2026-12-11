import { highlightCode } from './highlight';
import { absoluteImagePath } from './local-image';
import { loadMathStyles, renderMath } from './math';
import type { Fill, ParsedHeading, ParsedMarkdown } from './parse';
import { sanitize } from './sanitize';
import { createSlicer } from './slice';

export type { Fill, ParsedMarkdown } from './parse';

export interface Heading extends ParsedHeading {
  id: string;
}
export interface RenderOptions {
  resolveImage?: (src: string) => string;
  /**
   * Runs the Markdown half somewhere else, such as a worker. By default it runs
   * here, in one go; the rest of the pipeline always runs here, in slices.
   */
  parse?: (source: string) => Promise<ParsedMarkdown>;
  /** Stops the render between slices; the promise then rejects with the signal's reason. */
  signal?: AbortSignal;
}
export interface RenderResult {
  html: string;
  headings: Heading[];
}
export interface RenderedDocument {
  /** The rendered document, in an inert document of its own: nothing in it loads or runs. */
  body: HTMLElement;
  headings: Heading[];
}

/** Values of the alignment marker that become the `align` attribute. */
const ALIGNMENTS = new Set(['left', 'center', 'right']);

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

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
}

/**
 * Resolves the sources of local images: relative ones and image files named by
 * their absolute path on a local drive. Any other non-web source is removed.
 * Without a resolver, relative sources are left as written and absolute ones
 * are removed.
 */
function resolveImages(root: Element, resolveImage: ((src: string) => string) | undefined): void {
  for (const img of root.querySelectorAll('img[src]')) {
    const src = img.getAttribute('src') ?? '';
    if (isWebSource(src)) continue;
    const local = absoluteImagePath(src);
    if (local !== null) {
      if (resolveImage) img.setAttribute('src', resolveImage(local));
      else img.removeAttribute('src');
      continue;
    }
    if (!resolveImage) continue;
    const decoded = decodeSource(src);
    // Classified before and after decoding: `%5C%5Cserver` is a UNC path.
    if (isRelativePath(src) && isRelativePath(decoded)) {
      img.setAttribute('src', resolveImage(decoded));
    } else {
      img.removeAttribute('src');
    }
  }
}

/**
 * Replaces the placeholders left by the Markdown half with highlighted code,
 * Mermaid markers and formulas. This runs after sanitizing, on markup written by
 * Shiki and KaTeX from text the author cannot turn into markup, so the sanitizer
 * stays as strict for the author's HTML as it is for a document without code.
 * Whatever cannot be rendered keeps its plain placeholder.
 */
async function fillPlaceholders(
  placeholders: Element[],
  parsed: ParsedMarkdown,
  signal: AbortSignal | undefined,
): Promise<void> {
  const code: { el: Element; code: string; lang: string }[] = [];
  const math: { el: Element; tex: string; display: boolean }[] = [];

  for (const el of placeholders) {
    const item: Fill | undefined = parsed.fills[Number(el.getAttribute(parsed.fill))];
    el.removeAttribute(parsed.fill);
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
    throwIfAborted(signal);
    math.forEach(({ el }, i) => {
      const html = rendered[i];
      if (html !== null) el.replaceWith(parseTrusted(el.ownerDocument, html));
    });
  }

  const yieldIfLong = createSlicer();
  for (const { el, code: text, lang } of code) {
    const html = await highlightCode(text, lang);
    if (html !== null) {
      const fragment = parseTrusted(el.ownerDocument, html);
      fragment.querySelector('code')?.setAttribute('class', `language-${lang}`);
      el.replaceWith(fragment);
    }
    await yieldIfLong();
    throwIfAborted(signal);
  }
}

/**
 * Renders a document into an inert body. Long documents are sanitized chunk by
 * chunk, handing control back to the event loop between chunks, so that the
 * window keeps answering while they render.
 */
export async function renderDocument(
  source: string,
  opts: RenderOptions = {},
): Promise<RenderedDocument> {
  const { resolveImage, signal } = opts;
  throwIfAborted(signal);
  const parsed = opts.parse
    ? await opts.parse(source)
    : (await import('./parse')).parseMarkdown(source);
  throwIfAborted(signal);

  const body = document.implementation.createHTMLDocument('').body;
  const taken: string[] = [];
  const headingElements: Element[] = [];
  const placeholders: Element[] = [];
  const keep = [parsed.marker, parsed.fill, parsed.align];
  const yieldIfLong = createSlicer();

  for (const chunk of parsed.chunks) {
    const part = sanitize(chunk, keep);
    // Everything below goes through DOM APIs, so no value can introduce markup.
    for (const el of part.querySelectorAll('[id]')) taken.push(el.id);
    headingElements.push(...part.querySelectorAll(`[${CSS.escape(parsed.marker)}]`));
    placeholders.push(...part.querySelectorAll(`[${CSS.escape(parsed.fill)}]`));
    for (const cell of part.querySelectorAll(`[${CSS.escape(parsed.align)}]`)) {
      const value = cell.getAttribute(parsed.align) ?? '';
      cell.removeAttribute(parsed.align);
      if (ALIGNMENTS.has(value)) cell.setAttribute('align', value);
    }
    resolveImages(part, resolveImage);
    // Parsed on its own, a chunk loses its leading whitespace, which parsed as
    // part of the whole would have been a text node. Put it back.
    const lead = /^[\t\n\f\r ]*/.exec(chunk)?.[0] ?? '';
    if (lead !== '' && body.hasChildNodes()) body.append(lead);
    body.append(...part.childNodes);
    await yieldIfLong();
    throwIfAborted(signal);
  }

  // Ids already in the document (footnotes, author HTML) are not handed out again.
  const allocate = createIdAllocator(taken);
  const headings: Heading[] = parsed.headings.map((h) => ({ ...h, id: allocate(h.text) }));
  for (const el of headingElements) {
    const heading = headings[Number(el.getAttribute(parsed.marker))];
    el.removeAttribute(parsed.marker);
    if (heading) el.id = heading.id;
  }

  await fillPlaceholders(placeholders, parsed, signal);

  return { body, headings };
}

export async function renderMarkdown(
  source: string,
  opts: RenderOptions = {},
): Promise<RenderResult> {
  const { body, headings } = await renderDocument(source, opts);
  return { html: body.innerHTML, headings };
}
