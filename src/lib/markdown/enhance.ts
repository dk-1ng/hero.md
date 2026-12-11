/**
 * Steps that need the real DOM, after the rendered HTML is in place: Mermaid
 * diagrams and the copy button of code blocks. Safe to run again on the same
 * container (a theme change, a reload): nothing is added twice, and diagrams are
 * drawn again from their source.
 */

export interface EnhanceOptions {
  theme: 'light' | 'dark';
  copyLabel: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const COPIED_MS = 1500;

type Icon = 'copy' | 'check';

const ICON_PATHS: Record<Icon, string[]> = {
  copy: ['M9 9h10v10H9z', 'M5 15V5h10'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
};

function createIcon(name: Icon): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ICON_PATHS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

/** The code of a block as written: no button, no line break that closes the fence. */
function codeOf(pre: HTMLElement): string {
  const copy = pre.cloneNode(true) as HTMLElement;
  for (const button of copy.querySelectorAll('button.copy-button')) button.remove();
  return (copy.textContent ?? '').replace(/\n$/, '');
}

const resetTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

function addCopyButton(pre: HTMLElement, label: string): void {
  let button = pre.querySelector<HTMLButtonElement>(':scope > button.copy-button');
  if (!button) {
    const created = document.createElement('button');
    created.type = 'button';
    created.className = 'copy-button';
    created.appendChild(createIcon('copy'));
    created.addEventListener('click', () => {
      void navigator.clipboard
        .writeText(codeOf(pre))
        .then(() => {
          created.dataset.copied = '';
          created.replaceChildren(createIcon('check'));
          clearTimeout(resetTimers.get(created));
          resetTimers.set(
            created,
            setTimeout(() => {
              delete created.dataset.copied;
              created.replaceChildren(createIcon('copy'));
            }, COPIED_MS),
          );
        })
        // A refused copy has nothing to report: the code is still on screen.
        .catch(() => {});
    });
    pre.appendChild(created);
    button = created;
  }
  button.setAttribute('aria-label', label);
  button.title = label;
}

/**
 * Mermaid's palette and font, matched to the app's themes (the values of
 * `--bg`, `--fg`, `--muted`, `--border`, `--surface`, `--control` and `--accent`
 * in theme/light.css and dark.css): neutral greys, one ink blue, the system UI font.
 * Mermaid draws into SVG text, which cannot read the page's CSS variables.
 */
const DIAGRAM_FONT = '"Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif';

const DIAGRAM_COLORS = {
  light: { bg: '#ffffff', fg: '#333333', strong: '#1f1f1f', muted: '#6b6b6b', border: '#e3e5e8', surface: '#f7f8f9', control: '#8a8f96', accent: '#2a64a8' },
  dark: { bg: '#1f2023', fg: '#d2d4d8', strong: '#eef0f2', muted: '#9a9ea5', border: '#36383d', surface: '#27292d', control: '#7d8188', accent: '#7cb0ee' },
} as const;

export function diagramThemeVariables(theme: EnhanceOptions['theme']): Record<string, string> {
  const c = DIAGRAM_COLORS[theme];
  return {
    fontFamily: DIAGRAM_FONT,
    fontSize: '14px',
    background: c.bg,
    textColor: c.fg,
    primaryColor: c.surface,
    primaryTextColor: c.strong,
    primaryBorderColor: c.control,
    secondaryColor: c.surface,
    secondaryTextColor: c.fg,
    secondaryBorderColor: c.control,
    tertiaryColor: c.bg,
    tertiaryTextColor: c.fg,
    tertiaryBorderColor: c.border,
    lineColor: c.muted,
    mainBkg: c.surface,
    nodeBorder: c.control,
    nodeTextColor: c.strong,
    clusterBkg: c.bg,
    clusterBorder: c.border,
    titleColor: c.strong,
    edgeLabelBackground: c.bg,
    labelBackground: c.bg,
    labelTextColor: c.fg,
    noteBkgColor: c.surface,
    noteTextColor: c.fg,
    noteBorderColor: c.border,
    actorBkg: c.surface,
    actorBorder: c.control,
    actorTextColor: c.strong,
    actorLineColor: c.muted,
    signalColor: c.muted,
    signalTextColor: c.fg,
    labelBoxBkgColor: c.surface,
    labelBoxBorderColor: c.border,
    activationBkgColor: c.border,
    activationBorderColor: c.control,
    sequenceNumberColor: c.bg,
    arrowheadColor: c.muted,
    altBackground: c.surface,
    errorBkgColor: c.surface,
    errorTextColor: c.fg,
  };
}

/** Mermaid's output is author-influenced: drop anything that could run. */
function toDiagram(svg: string): DocumentFragment {
  const doc = new DOMParser().parseFromString(svg, 'text/html');
  for (const script of doc.querySelectorAll('script')) script.remove();
  for (const el of doc.querySelectorAll('*')) {
    for (const name of el.getAttributeNames()) {
      if (name.toLowerCase().startsWith('on')) el.removeAttribute(name);
    }
  }
  const fragment = document.createDocumentFragment();
  fragment.append(...doc.body.childNodes);
  return fragment;
}

/** Unguessable, so that no id in a document can match one Mermaid works with. */
const ID_PREFIX = `hero-mermaid-${crypto.randomUUID()}-`;
let diagramCount = 0;

/** Latest run per container: a run that is no longer the latest stops and touches nothing. */
const latestRun = new WeakMap<HTMLElement, number>();
/** Mermaid keeps global state (its configuration), so runs go one after the other. */
let queue: Promise<void> = Promise.resolve();

/** Removes what Mermaid draws in the page while it renders and leaves behind. */
function removeWorkAreas(id: string, container: HTMLElement, includeDiagram: boolean): void {
  const ids = includeDiagram ? [id, `d${id}`, `i${id}`] : [`d${id}`, `i${id}`];
  for (const name of ids) {
    const el = document.getElementById(name);
    // Never inside the container: a finished diagram carries the render id itself.
    if (el && !container.contains(el)) el.remove();
  }
}

async function drawDiagrams(
  container: HTMLElement,
  theme: EnhanceOptions['theme'],
  run: number,
): Promise<void> {
  const isLatest = () => latestRun.get(container) === run;
  const blocks = [...container.querySelectorAll<HTMLElement>('[data-mermaid]')];
  if (blocks.length === 0 || !isLatest()) return;

  let mermaid: (typeof import('mermaid'))['default'];
  try {
    mermaid = (await import('mermaid')).default;
    if (!isLatest()) return;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: theme === 'dark' ? 'dark' : 'default',
      suppressErrorRendering: true,
      // Mermaid's own default is ELK, which is not in the build (see elk-stub.ts).
      // Diagrams that ask for `layout: elk` themselves still fail and keep their source.
      layout: 'dagre',
      fontFamily: DIAGRAM_FONT,
      themeVariables: diagramThemeVariables(theme),
    });
  } catch {
    return; // the sources stay visible
  }

  for (const block of blocks) {
    if (!isLatest()) return;
    const source = block.dataset.mermaidSource ?? block.textContent ?? '';
    const id = `${ID_PREFIX}${++diagramCount}`;
    let drawn = false;
    try {
      if (!(await mermaid.parse(source, { suppressErrors: true }))) continue;
      const { svg } = await mermaid.render(id, source);
      drawn = true;
      // A newer run, or a document that replaced this block, makes this result stale.
      if (!isLatest() || !container.contains(block)) return;
      let target = block;
      if (block.tagName === 'PRE') {
        target = document.createElement('div');
        target.className = 'mermaid-diagram';
        target.setAttribute('data-mermaid', '');
        target.dataset.mermaidSource = source;
        block.replaceWith(target);
      }
      target.replaceChildren(toDiagram(svg));
    } catch {
      // This diagram stays as its source; the others still get drawn.
    } finally {
      removeWorkAreas(id, container, !drawn);
    }
  }
}

/**
 * For a reload: puts a copy of each diagram already drawn in `page` in place of
 * the source in `next` that matches it, in order. A diagram whose source did not
 * change then has its drawn height from the start, and the text around it does
 * not move when the diagrams are drawn again.
 */
export function keepDrawnDiagrams(page: ParentNode, next: ParentNode): void {
  const drawn = new Map<string, HTMLElement[]>();
  for (const el of page.querySelectorAll<HTMLElement>('.mermaid-diagram[data-mermaid]')) {
    const source = el.dataset.mermaidSource;
    if (source === undefined || !el.querySelector('svg')) continue;
    drawn.set(source, [...(drawn.get(source) ?? []), el]);
  }
  if (drawn.size === 0) return;
  for (const pre of next.querySelectorAll<HTMLElement>('pre[data-mermaid]')) {
    const copy = drawn.get(pre.textContent ?? '')?.shift();
    if (copy) pre.replaceWith(copy.cloneNode(true));
  }
}

export async function enhance(container: HTMLElement, opts: EnhanceOptions): Promise<void> {
  for (const pre of container.querySelectorAll<HTMLElement>('pre')) {
    if (pre.hasAttribute('data-mermaid')) continue;
    addCopyButton(pre, opts.copyLabel);
  }
  const run = (latestRun.get(container) ?? 0) + 1;
  latestRun.set(container, run);
  const job = queue.then(() => drawDiagrams(container, opts.theme, run));
  queue = job.catch(() => {});
  await job;
}
