<script lang="ts" module>
  import { createWorkerParser } from '../markdown/worker-parse';

  /** One worker for every reading view of the window. */
  const parse = createWorkerParser();

  /**
   * Past this many top-level blocks, blocks out of view skip layout and paint
   * until they come near (content-visibility). Shorter documents lay out whole,
   * so that their scroll bar never changes size while reading.
   */
  const LONG_DOCUMENT_BLOCKS = 1500;

  /** Time spent moving nodes into the page before the window gets to paint. */
  const INSERT_SLICE_MS = 4;

  /**
   * A heading becomes the current one once its top is this far down the view
   * (a share of the view's height), so that the section being read is the one marked.
   */
  const ACTIVE_LINE = 0.25;

  /** What a reader does to scroll: the wheel, the keys, the scroll bar or a touch. */
  const READER_MOVES = ['wheel', 'keydown', 'pointerdown', 'touchstart'] as const;
</script>

<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { classifyLink, type LinkTarget } from '../document/links';
  import { t } from '../i18n';
  import { enhance, keepDrawnDiagrams } from '../markdown/enhance';
  import { renderDocument, type Heading } from '../markdown/pipeline';
  import { createSlicer } from '../markdown/slice';
  import { activeHeadingId } from '../sidebar/outline';
  import { theme } from '../theme/theme.svelte';
  import FindBar from './FindBar.svelte';
  import { clearMatches, findRanges, nextIndex, paintMatches } from './find';
  import { captureAnchor, relocateAnchor, restoreAnchor, type ScrollAnchor } from './scroll';

  interface Props {
    /** The Markdown text to show. */
    source: string;
    /** The file it came from; a different path is a different document. */
    docPath: string;
    /** Turns an image path relative to the document into a URL the page can load. */
    resolveAsset: (relative: string) => string;
    /** Called for a link that leads out of this page: a web address, another file. Anchors are handled here. */
    onLink?: (target: Exclude<LinkTarget, { kind: 'anchor' | 'blocked' }>) => void;
    /** A heading to scroll to as soon as that document is in the page. A new object asks again. */
    targetAnchor?: { path: string; id: string } | null;
    /** Called with the document's headings each time a render is all in the page. */
    onHeadings?: (headings: Heading[]) => void;
    /** Called with the id of the heading the reader is in (null above the first) when it changes. */
    onActiveHeading?: (id: string | null) => void;
    /** Scale of the text (1 is the normal size); the interface around it does not change. */
    zoom?: number;
  }

  let { source, docPath, resolveAsset, onLink, targetAnchor = null, onHeadings, onActiveHeading, zoom = 1 }: Props = $props();

  /** Gives the keyboard to the page, so that the keys that scroll work. */
  export function focus(): void {
    scroller.focus({ preventScroll: true });
  }

  /** Whether the find bar is open. */
  export function findOpen(): boolean {
    return finding;
  }

  /** Opens the find bar (or moves the caret back into it) and starts with what is selected in the page. */
  export function openFind(): void {
    const selected = window.getSelection()?.toString().trim() ?? '';
    if (selected !== '' && !selected.includes('\n') && selected.length <= 100 && content.contains(window.getSelection()?.anchorNode ?? null)) {
      query = selected;
      runFind(true);
    }
    finding = true;
    tick().then(() => findBar?.focus());
  }

  export function closeFind(): void {
    if (!finding) return;
    finding = false;
    clearTimeout(queryTimer);
    queryTimer = undefined;
    query = '';
    matches = [];
    currentMatch = -1;
    clearMatches();
    scroller.focus({ preventScroll: true });
  }

  let finding = $state(false);
  let query = $state('');
  let matches = $state.raw<Range[]>([]);
  let currentMatch = $state(-1);
  let findBar = $state<ReturnType<typeof FindBar>>();

  /**
   * Looks for the query again in the page as it is now. A new query starts at
   * the first match; a reload keeps the match the reader was on.
   */
  function runFind(fresh: boolean): void {
    if (!finding && !fresh) return;
    matches = findRanges(content, query);
    currentMatch = matches.length === 0 ? -1 : fresh ? 0 : Math.min(Math.max(currentMatch, 0), matches.length - 1);
    paintMatches(matches, currentMatch);
    if (fresh) revealCurrent();
  }

  /** Brings the current match into view when it is not. */
  function revealCurrent(): void {
    const range = matches[currentMatch];
    if (!range) return;
    const box = range.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const margin = 48;
    if (box.height > 0) {
      if (box.top < view.top + margin || box.bottom > view.bottom - margin) {
        // The match itself goes to the middle, even in a block taller than the view.
        scroller.scrollTop += box.top + box.height / 2 - (view.top + view.height / 2);
      }
    } else {
      // A block skipped by content-visibility has no box yet: its element does.
      (range.startContainer.parentElement ?? content).scrollIntoView({ block: 'center' });
    }
  }

  function stepFind(direction: 1 | -1): void {
    flushQuery();
    currentMatch = nextIndex(currentMatch, matches.length, direction);
    paintMatches(matches, currentMatch);
    revealCurrent();
  }

  /** Typing waits a moment before searching: a large document takes a while to go through. */
  const TYPING_PAUSE_MS = 120;
  let queryTimer = $state<ReturnType<typeof setTimeout>>();

  function changeQuery(next: string): void {
    query = next;
    clearTimeout(queryTimer);
    queryTimer = setTimeout(flushQuery, TYPING_PAUSE_MS);
  }

  /** Searches now, if the reader has typed something not searched yet. */
  function flushQuery(): void {
    if (queryTimer === undefined) return;
    clearTimeout(queryTimer);
    queryTimer = undefined;
    runFind(true);
  }

  let scroller: HTMLElement;
  let content: HTMLElement;

  /** Number of the latest render: only that one may touch the page. */
  let latest = 0;
  let controller: AbortController | null = null;
  /**
   * The document whose nodes are in the page, even partly: a newer render of
   * the same path is a reload, which keeps the position, whenever it arrives.
   */
  let shownPath: string | null = null;
  /** The text of the latest render that is all in the page. */
  let shownText: string | null = null;
  /** Whether the latest render is all in the page (diagrams can be drawn). */
  let complete = false;

  /**
   * Moves the rendered nodes into the page. With an anchor (a reload) it is
   * done at once, so that the position is restored before anything paints.
   * Otherwise the top goes in first and the rest follows in slices, between
   * which the window paints and answers. Returns false if a newer render took over.
   */
  async function insert(
    body: HTMLElement,
    path: string,
    anchor: ScrollAnchor | null,
    render: number,
  ): Promise<boolean> {
    const long = body.childElementCount > LONG_DOCUMENT_BLOCKS;
    content.classList.toggle('is-long', long);
    content.replaceChildren();
    shownPath = path;
    const yieldIfLong = createSlicer(INSERT_SLICE_MS);
    let moved = 0;
    for (let node = body.firstChild; node; node = body.firstChild) {
      content.appendChild(node);
      if (anchor || ++moved % 32 !== 0) continue;
      await yieldIfLong();
      if (render !== latest) return false;
    }
    restoreAnchor(scroller, anchor);
    if (anchor && long) await settleAnchor(anchor, render);
    return render === latest;
  }

  const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  /**
   * In a long document, the blocks near the view are laid out for real only in
   * the frames after the swap; until then they hold an estimated height, and the
   * anchor block moves when they get their own. Restore it again on the next few
   * frames, until it holds still.
   */
  async function settleAnchor(anchor: ScrollAnchor, render: number): Promise<void> {
    for (let frame = 0, still = 0; frame < 8 && still < 2; frame++) {
      await nextFrame();
      if (render !== latest) return;
      const before = scroller.scrollTop;
      restoreAnchor(scroller, anchor);
      still = Math.abs(scroller.scrollTop - before) < 1 ? still + 1 : 0;
    }
  }

  /** The heading with this id, or the top of the page for an empty id; false when there is none. */
  function scrollToId(id: string): boolean {
    let top = 0;
    if (id !== '') {
      const target = [...content.querySelectorAll('[id]')].find((el) => el.id === id);
      if (!target) return false;
      const padding = parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
      top = scroller.scrollTop + target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - padding;
    }
    scroller.scrollTop = Math.max(0, top);
    return true;
  }

  /** An anchor asked for by the app, waiting for its document to be in the page. */
  let pending: { path: string; id: string } | null = null;

  function applyPending(): void {
    // The page must hold this very text: a document is first opened empty, and read a moment later.
    if (!pending || !complete || shownText !== source) return;
    if (shownPath?.toLowerCase() !== pending.path.toLowerCase()) return;
    const { id } = pending;
    pending = null;
    if (scrollToId(id)) landed = { id, top: scroller.scrollTop };
  }

  /**
   * Where the last requested anchor put the page. Diagrams and highlighted code
   * change the height of what lies above it after they are drawn; if the reader
   * has not moved by then, the heading is brought back to the top.
   */
  let landed: { id: string; top: number } | null = null;

  function holdLanding(render: number): void {
    if (render !== latest || !landed || Math.abs(scroller.scrollTop - landed.top) >= 1) return;
    if (scrollToId(landed.id)) landed.top = scroller.scrollTop;
  }

  /**
   * Whether the reader has scrolled, by any means, since a reload put the page
   * back where they were. Its scroll offset cannot tell: the browser moves it
   * too, to keep the text below a block that grows in place.
   */
  let readerMoved = false;
  const onReaderMove = () => (readerMoved = true);

  /**
   * A diagram above the reader that changed is drawn after the reload put the
   * page back, and its height changes: the place is restored again, unless the
   * reader has moved or asked for a heading since.
   */
  function holdAnchor(render: number, anchor: ScrollAnchor | null): void {
    if (render !== latest || !anchor || readerMoved || landed) return;
    restoreAnchor(scroller, anchor);
  }

  /** The headings in the page, in document order, with their elements. */
  let headingElements: { id: string; el: Element }[] = [];
  /** What `onActiveHeading` was last told; undefined before the first call. */
  let reportedHeading: string | null | undefined;
  let activeFrame = 0;

  function collectHeadings(headings: Heading[]): void {
    const byId = new Map<string, Element>();
    for (const el of content.querySelectorAll(':is(h1, h2, h3, h4, h5, h6)[id]')) byId.set(el.id, el);
    headingElements = headings.flatMap(({ id }) => {
      const el = byId.get(id);
      return el ? [{ id, el }] : [];
    });
  }

  function currentHeading(): string | null {
    if (headingElements.length === 0) return null;
    const top = scroller.scrollTop;
    // A heading the app asked for stays current while the reader has not moved,
    // even one too close to the end to reach the top of the view.
    if (landed && Math.abs(top - landed.top) < 1 && headingElements.some(({ id }) => id === landed?.id)) {
      return landed.id;
    }
    // At the very end, the last heading is current even if it cannot reach the line.
    if (top > 0 && top + scroller.clientHeight >= scroller.scrollHeight - 1) return headingElements.at(-1)!.id;
    const origin = scroller.getBoundingClientRect().top - top;
    const tops = headingElements.map(({ id, el }) => ({ id, top: el.getBoundingClientRect().top - origin }));
    const padding = parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
    return activeHeadingId(tops, top, Math.max(padding + 8, scroller.clientHeight * ACTIVE_LINE));
  }

  function reportActive(): void {
    if (!onActiveHeading || !complete) return;
    const id = currentHeading();
    if (id === reportedHeading) return;
    reportedHeading = id;
    onActiveHeading(id);
  }

  function scheduleActive(): void {
    if (!onActiveHeading || activeFrame) return;
    activeFrame = requestAnimationFrame(() => {
      activeFrame = 0;
      reportActive();
    });
  }

  /** Every click on a link is ours: nothing in the page may navigate the window. HTML and SVG links (diagrams) alike. */
  function linkOf(event: Event): Element | null {
    return event.target instanceof Element ? event.target.closest('a') : null;
  }

  /** An SVG link keeps its address in `xlink:href`. */
  const XLINK = 'http://www.w3.org/1999/xlink';

  function onClick(event: MouseEvent): void {
    const anchor = linkOf(event);
    if (!anchor) return;
    event.preventDefault();
    const target = classifyLink(anchor.getAttribute('href') ?? anchor.getAttributeNS(XLINK, 'href') ?? '', docPath);
    if (target.kind === 'anchor') scrollToId(target.id);
    else if (target.kind !== 'blocked') onLink?.(target);
  }

  /** Middle clicks (and the autoscroll or new window they start) do nothing. */
  function stopMiddle(event: MouseEvent): void {
    if (event.button === 1 && linkOf(event)) event.preventDefault();
  }

  async function show(text: string, path: string, resolve: (relative: string) => string): Promise<void> {
    const render = ++latest;
    controller?.abort();
    const current = (controller = new AbortController());
    let body: HTMLElement;
    let headings: Heading[];
    try {
      ({ body, headings } = await renderDocument(text, { parse, resolveImage: resolve, signal: current.signal }));
    } catch (error) {
      // An aborted render was replaced by a newer one; any other failure leaves
      // the page as it was.
      if (!current.signal.aborted) console.error('hero.md: could not render the document', error);
      return;
    }
    if (render !== latest) return;

    const sameDocument = path === shownPath;
    // Diagrams that did not change go in already drawn, at their own height.
    if (sameDocument) keepDrawnDiagrams(content, body);
    const anchor = sameDocument
      ? relocateAnchor(captureAnchor(scroller), content.children, body.children)
      : null;
    readerMoved = false;
    if (!sameDocument) {
      scroller.scrollTop = 0;
      // Another document: whatever it starts in is news, even an id the last one had.
      reportedHeading = undefined;
    }
    complete = false;
    if (!(await insert(body, path, anchor, render))) return;
    complete = true;
    shownText = text;
    landed = null;
    applyPending();
    collectHeadings(headings);
    onHeadings?.(headings);
    reportActive();
    runFind(false);
    void enhance(content, { theme: theme.resolved, copyLabel: t.reader.copyCode }).then(() => {
      holdLanding(render);
      holdAnchor(render, anchor);
      if (render === latest) {
        reportActive();
        // Highlighted code and diagrams replace nodes: the matches are looked up again.
        runFind(false);
      }
    });
  }

  $effect(() => {
    const args = [source, docPath, resolveAsset] as const;
    untrack(() => void show(...args));
  });

  $effect(() => {
    const asked = targetAnchor;
    untrack(() => {
      pending = asked;
      applyPending();
      reportActive();
    });
  });

  // A new zoom keeps the block being read where it was, instead of the same pixel offset.
  let appliedZoom = untrack(() => zoom);
  $effect.pre(() => {
    const next = zoom;
    untrack(() => {
      if (next === appliedZoom || !scroller) return;
      const anchor = captureAnchor(scroller);
      const ratio = next / appliedZoom;
      appliedZoom = next;
      if (!anchor) return;
      void tick().then(() => restoreAnchor(scroller, { index: anchor.index, offset: anchor.offset * ratio }));
    });
  });

  // Diagrams are drawn in the colors of the theme: draw them again when it changes.
  $effect(() => {
    const active = theme.resolved;
    untrack(() => {
      if (complete) void enhance(content, { theme: active, copyLabel: t.reader.copyCode }).then(() => runFind(false));
    });
  });

  onMount(() => {
    // Keys that scroll (arrows, Page Down, Space) work from the start, unless the
    // keyboard is in a layer over the text (a sidebar the document was picked from).
    if (!document.activeElement?.closest('[data-over-text]')) scroller.focus({ preventScroll: true });
    content.addEventListener('click', onClick);
    content.addEventListener('auxclick', stopMiddle);
    content.addEventListener('mousedown', stopMiddle);
    scroller.addEventListener('scroll', scheduleActive, { passive: true });
    for (const type of READER_MOVES) scroller.addEventListener(type, onReaderMove, { passive: true });
    window.addEventListener('resize', scheduleActive);
    return () => {
      scroller.removeEventListener('scroll', scheduleActive);
      for (const type of READER_MOVES) scroller.removeEventListener(type, onReaderMove);
      window.removeEventListener('resize', scheduleActive);
      cancelAnimationFrame(activeFrame);
      content.removeEventListener('click', onClick);
      content.removeEventListener('auxclick', stopMiddle);
      content.removeEventListener('mousedown', stopMiddle);
      clearTimeout(queryTimer);
      // Work still under way must not touch elements that are gone.
      latest++;
      controller?.abort();
    };
  });
</script>

<div class="frame">
  {#if finding}
    <FindBar
      bind:this={findBar}
      {query}
      current={currentMatch}
      total={matches.length}
      pending={queryTimer !== undefined}
      onQuery={changeQuery}
      onStep={stepFind}
      onClose={closeFind}
    />
  {/if}
  <main class="reader" bind:this={scroller} tabindex="-1">
    <article class="md-content" style:--zoom={zoom === 1 ? null : String(zoom)} bind:this={content}></article>
  </main>
</div>

<style>
  /* The find bar lies over the reading area and does not scroll with the text. */
  .frame {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .reader {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    scroll-padding-block: var(--space-5);
  }

  /* The whole window is the reader: a ring around it would be noise. */
  .reader:focus {
    outline: none;
  }

  .reader :global(.md-content.is-long > *) {
    content-visibility: auto;
    contain-intrinsic-size: auto 5em;
  }
</style>
