<script lang="ts">
  /**
   * The sidebar: Files and Outline tabs, a pin button and an edge that drags
   * its width. Pinned, it sits beside the text and the text column centres in
   * what is left. Unpinned and open, it lies over the text with a shadow and
   * moves nothing; a click outside it asks to close it.
   */
  import { untrack } from 'svelte';
  import { cubicOut } from 'svelte/easing';
  import { t } from '../i18n';
  import type { Heading } from '../markdown/pipeline';
  import { baseName, type TreeNode } from '../platform/fs';
  import { SIDEBAR_WIDTH } from '../platform/prefs';
  import FileTree from './FileTree.svelte';
  import Outline from './Outline.svelte';
  import type { Sidebar, SidebarTab } from './sidebar-state.svelte';

  interface Props {
    sidebar: Sidebar;
    /** The document on screen, if any. */
    docPath: string | null;
    headings: Heading[];
    activeHeading: string | null;
    onOpenFile: (path: string) => void;
    onOpenFolder: () => void;
    onHeading: (id: string) => void;
    onTogglePin: () => void;
    /** A click outside an unpinned sidebar. */
    onDismiss: () => void;
  }

  let { sidebar, docPath, headings, activeHeading, onOpenFile, onOpenFolder, onHeading, onTogglePin, onDismiss }: Props =
    $props();

  const TABS: { id: SidebarTab; label: string }[] = [
    { id: 'files', label: t.sidebar.files },
    { id: 'outline', label: t.sidebar.outline },
  ];

  /** Width step of the arrow keys on the edge. */
  const KEY_STEP = 16;

  let root: HTMLElement;
  let panel = $state<HTMLElement>();

  /** The width while the edge is dragged; it is stored when the drag ends. */
  let dragWidth = $state<number | null>(null);
  let dragFrom = { x: 0, width: 0 };

  const width = $derived(dragWidth ?? sidebar.width);
  const truncated = $derived(sidebar.tree ? hasCut(sidebar.tree) : false);

  // The tree is listed only while it can be seen: the Files tab, in a sidebar on screen.
  $effect(() => {
    if (sidebar.tab !== 'files') return;
    // Only the tab decides; what the state reads while it lists is not a reason to run again.
    untrack(() => sidebar.setFilesShown(true));
    return () => untrack(() => sidebar.setFilesShown(false));
  });

  function hasCut(node: TreeNode): boolean {
    return node.truncated || node.children.some(hasCut);
  }

  /** Gives the keyboard to the sidebar: the current entry of the tab, or the tab itself. */
  export function focus(): void {
    const target =
      panel?.querySelector<HTMLElement>('[tabindex="0"]') ??
      panel?.querySelector<HTMLElement>('button') ??
      root.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    target?.focus({ preventScroll: true });
  }

  function onTabKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const at = TABS.findIndex((tab) => tab.id === sidebar.tab);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? TABS.length - 1
          : (at + (event.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    sidebar.setTab(TABS[next].id);
    root.querySelector<HTMLElement>(`#sidebar-tab-${TABS[next].id}`)?.focus();
  }

  const clampWidth = (px: number) => Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, px)));

  /** The width on screen: a narrow window holds the sidebar below the stored width, to leave the text room. */
  const shownWidth = () => root.offsetWidth || sidebar.width;

  function startDrag(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const from = shownWidth();
    dragFrom = { x: event.clientX, width: from };
    dragWidth = from;
  }

  function drag(event: PointerEvent): void {
    if (dragWidth === null) return;
    dragWidth = clampWidth(dragFrom.width + event.clientX - dragFrom.x);
  }

  function endDrag(): void {
    if (dragWidth === null) return;
    sidebar.setWidth(dragWidth);
    dragWidth = null;
  }

  function onEdgeKeydown(event: KeyboardEvent): void {
    const to =
      event.key === 'ArrowLeft'
        ? shownWidth() - KEY_STEP
        : event.key === 'ArrowRight'
          ? shownWidth() + KEY_STEP
          : event.key === 'Home'
            ? SIDEBAR_WIDTH.min
            : event.key === 'End'
              ? SIDEBAR_WIDTH.max
              : null;
    if (to === null) return;
    event.preventDefault();
    sidebar.setWidth(to);
  }

  function onWindowPointerDown(event: PointerEvent): void {
    if (sidebar.pinned || !sidebar.open) return;
    const target = event.target as Element | null;
    // The ☰ button toggles by itself.
    if (root.contains(target) || target?.closest?.('[data-sidebar-toggle]')) return;
    onDismiss();
  }

  /**
   * Over the text, the keyboard leaving the sidebar closes it, as a click
   * outside does, so the focused element is never hidden under it. Focus that
   * goes to the ☰ button (which toggles by itself), to another layer over the
   * text (marked `data-over-text`, as the find bar and this sidebar are) or out
   * of the window does not.
   */
  function onFocusOut(event: FocusEvent): void {
    if (sidebar.pinned || !sidebar.open) return;
    const next = event.relatedTarget as Element | null;
    if (!next || root.contains(next) || next.closest?.('[data-sidebar-toggle], [data-over-text]')) return;
    onDismiss();
  }

  /** Over the text, the sidebar slides in a little and fades; pinned, or with reduced motion, it just appears. */
  function reveal(_node: Element) {
    const still =
      sidebar.pinned || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (still) return { duration: 0 };
    return {
      duration: 160,
      easing: cubicOut,
      css: (time: number) => `opacity: ${time}; transform: translateX(${(time - 1) * 12}px)`,
    };
  }
</script>

<svelte:window onpointerdown={onWindowPointerDown} />

<aside
  class="sidebar"
  class:overlay={!sidebar.pinned}
  data-over-text={sidebar.pinned ? undefined : ''}
  class:dragging={dragWidth !== null}
  id="sidebar"
  aria-label={t.sidebar.label}
  style:width="{width}px"
  style:--sidebar-min="{SIDEBAR_WIDTH.min}px"
  bind:this={root}
  transition:reveal|global
  onfocusout={onFocusOut}
>
  <div class="head">
    <div class="tabs" role="tablist" aria-label={t.sidebar.tabs}>
      {#each TABS as tab (tab.id)}
        <button
          type="button"
          class="tab"
          role="tab"
          id="sidebar-tab-{tab.id}"
          aria-selected={sidebar.tab === tab.id}
          aria-controls="sidebar-panel"
          tabindex={sidebar.tab === tab.id ? 0 : -1}
          onclick={() => sidebar.setTab(tab.id)}
          onkeydown={onTabKeydown}
        >
          {tab.label}
        </button>
      {/each}
    </div>
    <button
      type="button"
      class="pin"
      aria-pressed={sidebar.pinned}
      aria-label={t.sidebar.pin}
      title={sidebar.pinned ? t.sidebar.unpin : t.sidebar.pin}
      onclick={onTogglePin}
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path class="pin-body" d="M6.25 2.5v3.75L4.5 8.75v1.25h7V8.75L9.75 6.25V2.5" />
        <path d="M5.25 2.5h5.5M8 10v3.5" />
      </svg>
    </button>
  </div>

  <div class="panel" role="tabpanel" id="sidebar-panel" aria-labelledby="sidebar-tab-{sidebar.tab}" bind:this={panel}>
    {#if sidebar.tab === 'files'}
      {#if sidebar.root === null}
        <div class="blank">
          <p>{t.sidebar.noFolder}</p>
          <button type="button" class="action" onclick={onOpenFolder}>{t.sidebar.openFolder}</button>
        </div>
      {:else}
        <div class="root" title={sidebar.root}>{baseName(sidebar.root)}</div>
        {#if sidebar.tree}
          {#if sidebar.tree.children.length > 0}
            <FileTree tree={sidebar.tree} current={docPath} onOpen={onOpenFile} />
          {:else if !truncated}
            <p class="note">{t.sidebar.emptyFolder}</p>
          {/if}
          {#if truncated}
            <p class="note">{t.sidebar.truncated}</p>
          {/if}
        {:else if sidebar.treeFailed}
          <p class="note">{t.sidebar.folderUnreadable}</p>
        {/if}
      {/if}
    {:else if docPath === null}
      <p class="note">{t.sidebar.noDocument}</p>
    {:else if headings.length === 0}
      <p class="note">{t.sidebar.noHeadings}</p>
    {:else}
      <Outline {headings} active={activeHeading} onSelect={onHeading} />
    {/if}
  </div>

  <!-- A focusable separator is the window splitter pattern: arrows, Home and End change the width. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="edge"
    role="separator"
    aria-orientation="vertical"
    aria-label={t.sidebar.resize}
    aria-valuenow={width}
    aria-valuemin={SIDEBAR_WIDTH.min}
    aria-valuemax={SIDEBAR_WIDTH.max}
    tabindex="0"
    onpointerdown={startDrag}
    onpointermove={drag}
    onpointerup={endDrag}
    onpointercancel={endDrag}
    onlostpointercapture={endDrag}
    onkeydown={onEdgeKeydown}
  ></div>
</aside>

<style>
  .sidebar {
    position: relative;
    z-index: 5;
    display: flex;
    flex: none;
    flex-direction: column;
    box-sizing: border-box;
    /* A narrow window keeps room for the text: 20rem of it, down to the sidebar's own minimum. */
    max-width: max(var(--sidebar-min), calc(100% - 20rem));
    min-height: 0;
    border-right: 1px solid var(--border);
    background: var(--surface);
    color: var(--fg);
    font-family: var(--font-ui);
    font-size: var(--ui-size);
  }

  /* Unpinned: over the text, which stays where it is. */
  .overlay {
    position: absolute;
    inset-block: 0;
    left: 0;
    z-index: 20;
    box-shadow:
      1px 0 2px color-mix(in srgb, var(--shadow) 40%, transparent),
      8px 0 28px -6px var(--shadow);
  }

  .head {
    display: flex;
    flex: none;
    align-items: stretch;
    justify-content: space-between;
    height: 2.5rem;
    padding: 0 var(--space-1) 0 var(--space-2);
  }

  .tabs {
    display: flex;
    gap: var(--space-1);
  }

  .tab,
  .pin,
  .action {
    border: 0;
    background: transparent;
    color: var(--muted);
    font: inherit;
  }

  .tab {
    position: relative;
    padding: 0 var(--space-2);
    transition: color var(--duration) linear;
  }

  .tab:hover {
    color: var(--fg);
  }

  .tab[aria-selected='true'] {
    color: var(--fg-strong);
  }

  /* The selected tab is underlined in the accent. */
  .tab[aria-selected='true']::after {
    position: absolute;
    right: var(--space-2);
    bottom: 0.4375rem;
    left: var(--space-2);
    height: 2px;
    border-radius: 1px;
    background: var(--accent);
    content: '';
  }

  .tab:focus-visible,
  .pin:focus-visible {
    outline-offset: -4px;
  }

  .pin {
    display: grid;
    place-items: center;
    align-self: center;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: var(--radius-sm);
    transition:
      background-color var(--duration) linear,
      color var(--duration) linear;
  }

  .pin:hover {
    background: color-mix(in srgb, var(--fg) 7%, transparent);
    color: var(--fg);
  }

  .pin svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.25;
    stroke-linecap: round;
    stroke-linejoin: round;
    transform: rotate(45deg);
    transition: transform var(--duration) var(--ease-out);
  }

  .pin[aria-pressed='true'] {
    color: var(--accent);
  }

  .pin[aria-pressed='true'] svg {
    transform: none;
  }

  .pin[aria-pressed='true'] .pin-body {
    fill: color-mix(in srgb, currentColor 25%, transparent);
  }

  .panel {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding-bottom: var(--space-4);
    scrollbar-gutter: stable;
  }

  .root {
    overflow: hidden;
    margin: var(--space-1) 0 var(--space-1);
    padding: var(--space-1) var(--space-4);
    color: var(--fg-strong);
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .note {
    margin: var(--space-2) 0 0;
    padding: 0 var(--space-4);
    color: var(--muted);
    line-height: 1.45;
    text-wrap: pretty;
  }

  .blank {
    padding: var(--space-3) var(--space-4);
    color: var(--muted);
  }

  .blank p {
    margin: 0 0 var(--space-2);
  }

  .action {
    margin-left: calc(var(--space-2) * -1);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    color: var(--accent);
    transition: background-color var(--duration) linear;
  }

  .action:hover {
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }

  /* The edge: a wide, invisible grip over the border, which shows itself on hover and while dragging. */
  .edge {
    position: absolute;
    top: 0;
    right: -4px;
    bottom: 0;
    width: 7px;
    cursor: col-resize;
    touch-action: none;
  }

  .edge::after {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 3px;
    width: 1px;
    background: transparent;
    content: '';
    transition: background-color var(--duration) linear;
  }

  .edge:hover::after,
  .dragging .edge::after {
    background: var(--control);
  }

  .edge:focus-visible {
    outline: none;
  }

  .edge:focus-visible::after {
    left: 2px;
    width: 3px;
    background: var(--accent);
  }

  .dragging {
    user-select: none;
    -webkit-user-select: none;
  }
</style>
