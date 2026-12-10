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
</script>

<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { t } from '../i18n';
  import { enhance } from '../markdown/enhance';
  import { renderDocument } from '../markdown/pipeline';
  import { createSlicer } from '../markdown/slice';
  import { theme } from '../theme/theme.svelte';
  import { captureAnchor, relocateAnchor, restoreAnchor, type ScrollAnchor } from './scroll';

  interface Props {
    /** The Markdown text to show. */
    source: string;
    /** The file it came from; a different path is a different document. */
    docPath: string;
    /** Turns an image path relative to the document into a URL the page can load. */
    resolveAsset: (relative: string) => string;
  }

  let { source, docPath, resolveAsset }: Props = $props();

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

  async function show(text: string, path: string, resolve: (relative: string) => string): Promise<void> {
    const render = ++latest;
    controller?.abort();
    const current = (controller = new AbortController());
    let body: HTMLElement;
    try {
      ({ body } = await renderDocument(text, { parse, resolveImage: resolve, signal: current.signal }));
    } catch (error) {
      // An aborted render was replaced by a newer one; any other failure leaves
      // the page as it was.
      if (!current.signal.aborted) console.error('hero.md: could not render the document', error);
      return;
    }
    if (render !== latest) return;

    const sameDocument = path === shownPath;
    const anchor = sameDocument
      ? relocateAnchor(captureAnchor(scroller), content.children, body.children)
      : null;
    if (!sameDocument) scroller.scrollTop = 0;
    complete = false;
    if (!(await insert(body, path, anchor, render))) return;
    complete = true;
    void enhance(content, { theme: theme.resolved, copyLabel: t.reader.copyCode });
  }

  $effect(() => {
    const args = [source, docPath, resolveAsset] as const;
    untrack(() => void show(...args));
  });

  // Diagrams are drawn in the colors of the theme: draw them again when it changes.
  $effect(() => {
    const active = theme.resolved;
    untrack(() => {
      if (complete) void enhance(content, { theme: active, copyLabel: t.reader.copyCode });
    });
  });

  onMount(() => {
    // Keys that scroll (arrows, Page Down, Space) work from the start.
    scroller.focus({ preventScroll: true });
    return () => {
      // Work still under way must not touch elements that are gone.
      latest++;
      controller?.abort();
    };
  });
</script>

<main class="reader" bind:this={scroller} tabindex="-1">
  <article class="md-content" bind:this={content}></article>
</main>

<style>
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
