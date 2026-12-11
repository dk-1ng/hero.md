<script lang="ts">
  /**
   * The window's own title bar, in the page's color. The whole bar drags the
   * window and a double click on its free area maximizes it; the buttons in it
   * stay buttons. Left: the sidebar button. Center: the document's name (full
   * path on hover). Right: the menu and the window controls.
   */
  import { onMount, type Snippet } from 'svelte';
  import { t } from '../i18n';
  import { appWindow } from '../platform/shell';

  interface Props {
    title: string;
    /** Shown on hover over the title: the full path of the document. */
    tooltip?: string;
    /** Whether the sidebar is on screen. */
    sidebarOpen?: boolean;
    onToggleSidebar?: () => void;
    menu?: Snippet;
  }

  let { title, tooltip, sidebarOpen = false, onToggleSidebar, menu }: Props = $props();

  const fail = (what: string) => (error: unknown) => console.error(`hero.md: could not ${what} the window`, error);

  let maximized = $state(false);
  let active = $state(typeof document === 'undefined' || document.hasFocus());

  onMount(() => {
    const sync = () =>
      appWindow
        .isMaximized()
        .then((value) => (maximized = value))
        .catch(() => {});
    sync();
    const listening = appWindow.onResized(sync).catch(() => null);
    return () => void listening.then((unlisten) => unlisten?.());
  });
</script>

<svelte:window onfocus={() => (active = true)} onblur={() => (active = false)} />

<header class="title-bar" class:inactive={!active} data-tauri-drag-region="deep">
  <div class="start">
    <button
      class="title-bar-button"
      type="button"
      aria-label={t.titleBar.sidebar}
      aria-expanded={sidebarOpen}
      aria-controls="sidebar"
      title={t.titleBar.sidebarWithKey}
      data-sidebar-toggle
      onclick={() => onToggleSidebar?.()}
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
      </svg>
    </button>
  </div>

  <div class="title" title={tooltip}>{title}</div>

  <div class="end">
    {@render menu?.()}
    <div class="controls">
      <button class="control" type="button" aria-label={t.titleBar.minimize} title={t.titleBar.minimize} onclick={() => appWindow.minimize().catch(fail('minimize'))}>
        <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
          <path d="M0 5.5h10" />
        </svg>
      </button>
      <button
        class="control"
        type="button"
        aria-label={maximized ? t.titleBar.restore : t.titleBar.maximize}
        title={maximized ? t.titleBar.restore : t.titleBar.maximize}
        onclick={() => appWindow.toggleMaximize().catch(fail('maximize'))}
      >
        <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
          {#if maximized}
            <path d="M0.5 2.5h7v7h-7z" />
            <path d="M2.5 2.5v-2h7v7h-2" />
          {:else}
            <path d="M0.5 0.5h9v9h-9z" />
          {/if}
        </svg>
      </button>
      <button class="control close" type="button" aria-label={t.titleBar.close} title={t.titleBar.close} onclick={() => appWindow.close().catch(fail('close'))}>
        <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
          <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" />
        </svg>
      </button>
    </div>
  </div>
</header>

<style>
  .title-bar {
    display: grid;
    flex: none;
    /* The title stays centered on the window while both sides fit, and gives way first when they do not. */
    grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
    align-items: stretch;
    height: var(--title-bar-height);
    background: var(--bg);
    color: var(--fg);
    font-family: var(--font-ui);
    font-size: 0.75rem;
    user-select: none;
    -webkit-user-select: none;
  }

  .start,
  .end {
    display: flex;
    align-items: stretch;
  }

  .end {
    justify-content: flex-end;
  }

  .controls {
    display: flex;
  }

  .title {
    overflow: hidden;
    align-self: center;
    padding: 0 var(--space-3);
    color: var(--fg);
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: color var(--duration) linear;
  }

  .inactive .title,
  .inactive .control {
    color: var(--muted);
  }

  /* Shared with the menu button, which lives in AppMenu. */
  :global(.title-bar-button),
  .control {
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: inherit;
    transition:
      background-color var(--duration) linear,
      color var(--duration) linear;
  }

  :global(.title-bar-button) {
    width: 40px;
    color: var(--muted);
  }

  :global(.title-bar-button:hover),
  :global(.title-bar-button[aria-expanded='true']) {
    background: color-mix(in srgb, var(--fg) 7%, transparent);
    color: var(--fg);
  }

  :global(.title-bar-button svg) {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.25;
    stroke-linecap: round;
  }

  :global(.title-bar-button:focus-visible),
  .control:focus-visible {
    outline-offset: -2px;
  }

  .control {
    width: 46px;
  }

  .control svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1;
    shape-rendering: crispEdges;
  }

  .control:hover {
    background: color-mix(in srgb, var(--fg) 8%, transparent);
  }

  .control:active {
    background: color-mix(in srgb, var(--fg) 12%, transparent);
  }

  /* Windows convention: closing turns red. */
  .control.close:hover,
  .control.close:focus-visible {
    background: #c42b1c;
    color: #ffffff;
  }

  .control.close:active {
    background: color-mix(in srgb, #c42b1c 88%, var(--bg));
    color: #ffffff;
  }

  .control.close svg {
    shape-rendering: geometricPrecision;
  }
</style>
