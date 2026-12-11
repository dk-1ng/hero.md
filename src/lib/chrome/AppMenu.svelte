<script lang="ts">
  /**
   * The "⋯" menu of the title bar: open, recents, theme, external editor, about.
   * Keyboard: arrows, Home and End move; Enter or Space runs; ArrowRight opens
   * the recent list and ArrowLeft leaves it; Esc closes and gives focus back to
   * the button. A click outside or leaving the window closes it.
   */
  import { flushSync } from 'svelte';
  import { t } from '../i18n';
  import { baseName, parentPath } from '../platform/fs';
  import type { Recent } from '../platform/prefs';
  import type { ThemeChoice } from '../theme/theme.svelte';
  import About from './About.svelte';

  interface Props {
    recents: Recent[];
    themeChoice: ThemeChoice;
    editorPath: string | null;
    onOpenFile: () => void;
    onOpenFolder: () => void;
    onOpenRecent: (item: Recent) => void;
    onTheme: (choice: ThemeChoice) => void;
    onChooseEditor: () => void;
  }

  let {
    recents,
    themeChoice,
    editorPath,
    onOpenFile,
    onOpenFolder,
    onOpenRecent,
    onTheme,
    onChooseEditor,
  }: Props = $props();

  const THEMES: { choice: ThemeChoice; label: string }[] = [
    { choice: 'system', label: t.menu.themeSystem },
    { choice: 'light', label: t.menu.themeLight },
    { choice: 'dark', label: t.menu.themeDark },
  ];

  let open = $state(false);
  let recentOpen = $state(false);
  let aboutOpen = $state(false);

  let root: HTMLElement;
  let trigger: HTMLButtonElement;
  let menu = $state<HTMLElement>();
  let submenu = $state<HTMLElement>();
  let recentItem = $state<HTMLElement>();

  const itemsOf = (container: HTMLElement | undefined, attr: string) =>
    container ? [...container.querySelectorAll<HTMLElement>(`[${attr}]`)] : [];
  const mainItems = () => itemsOf(menu, 'data-item');
  const subItems = () => itemsOf(submenu, 'data-subitem');

  function focusItem(el: HTMLElement | undefined) {
    el?.focus({ preventScroll: true });
  }

  /** Focus to the next (1) or previous (-1) item, wrapping, or to the first or last one. */
  function move(list: HTMLElement[], to: 1 | -1 | 'first' | 'last') {
    if (list.length === 0) return;
    const at = list.indexOf(document.activeElement as HTMLElement);
    const index =
      to === 'first'
        ? 0
        : to === 'last'
          ? list.length - 1
          : (Math.max(at, to === -1 ? 0 : -1) + to + list.length) % list.length;
    focusItem(list[index]);
  }

  function openMenu(focus: 'first' | 'last') {
    open = true;
    recentOpen = false;
    flushSync();
    move(mainItems(), focus);
  }

  function close(returnFocus: boolean) {
    open = false;
    recentOpen = false;
    if (returnFocus) trigger.focus({ preventScroll: true });
  }

  function openRecent(focusInside: boolean) {
    recentOpen = true;
    flushSync();
    if (focusInside) move(subItems(), 'first');
  }

  function closeRecent(returnFocus: boolean) {
    recentOpen = false;
    if (returnFocus) focusItem(recentItem);
  }

  /** Runs an item's action after the menu is gone, with focus back on the button. */
  function run(action: () => void) {
    close(true);
    action();
  }

  /** Keys shared by both lists: moving and running. Returns true when it handled the key. */
  function navigate(event: KeyboardEvent, list: HTMLElement[]): boolean {
    switch (event.key) {
      case 'ArrowDown':
        move(list, 1);
        return true;
      case 'ArrowUp':
        move(list, -1);
        return true;
      case 'Home':
        move(list, 'first');
        return true;
      case 'End':
        move(list, 'last');
        return true;
      case 'Enter':
      case ' ':
        (document.activeElement as HTMLElement | null)?.click();
        return true;
      case 'Tab':
        close(true);
        return true;
    }
    return false;
  }

  function onMenuKeydown(event: KeyboardEvent) {
    let handled = true;
    if (event.key === 'Escape') close(true);
    else if (event.key === 'ArrowRight' && document.activeElement === recentItem) openRecent(true);
    else handled = navigate(event, mainItems());
    if (handled) event.preventDefault();
  }

  function onSubmenuKeydown(event: KeyboardEvent) {
    let handled = true;
    if (event.key === 'Escape' || event.key === 'ArrowLeft') closeRecent(true);
    else handled = navigate(event, subItems());
    if (handled) {
      event.preventDefault();
      // The recent list sits inside the main menu, which must not act on the same key.
      // Other keys go on, so the window's shortcuts work here too.
      event.stopPropagation();
    }
  }

  function onTriggerKeydown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu(event.key === 'ArrowDown' ? 'first' : 'last');
    }
  }

  function onWindowPointerDown(event: PointerEvent) {
    if (open && !root.contains(event.target as Node)) close(false);
  }

  /** Pointing at an item makes it the current one, as the keyboard would. */
  function hover(event: PointerEvent) {
    const item = event.currentTarget as HTMLElement;
    focusItem(item);
    if (item === recentItem) openRecent(false);
    else if (item.hasAttribute('data-item')) recentOpen = false;
  }

  function recentParts(item: Recent) {
    return { name: baseName(item.path), where: parentPath(item.path) };
  }
</script>

<svelte:window onpointerdown={onWindowPointerDown} onblur={() => open && close(false)} />

<div class="anchor" bind:this={root}>
  <button
    bind:this={trigger}
    class="title-bar-button"
    type="button"
    aria-label={t.titleBar.menu}
    title={t.titleBar.menu}
    aria-haspopup="menu"
    aria-expanded={open}
    onclick={() => (open ? close(false) : openMenu('first'))}
    onkeydown={onTriggerKeydown}
  >
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.1" />
      <circle cx="8" cy="8" r="1.1" />
      <circle cx="12.5" cy="8" r="1.1" />
    </svg>
  </button>

  {#if open}
    <div
      bind:this={menu}
      class="menu"
      role="menu"
      aria-label={t.titleBar.menu}
      tabindex="-1"
      data-tauri-drag-region="false"
      onkeydown={onMenuKeydown}
    >
      <button class="item" type="button" role="menuitem" tabindex="-1" data-item onpointerenter={hover} onclick={() => run(onOpenFile)}>
        <span class="label">{t.menu.openFile}</span>
        <kbd>{t.keys.openFile}</kbd>
      </button>
      <button class="item" type="button" role="menuitem" tabindex="-1" data-item onpointerenter={hover} onclick={() => run(onOpenFolder)}>
        <span class="label">{t.menu.openFolder}</span>
      </button>

      <div class="branch">
        <button
          bind:this={recentItem}
          class="item"
          class:expanded={recentOpen}
          type="button"
          role="menuitem"
          tabindex="-1"
          aria-haspopup="menu"
          aria-expanded={recentOpen}
          data-item
          onpointerenter={hover}
          onclick={() => (recentOpen ? closeRecent(true) : openRecent(true))}
        >
          <span class="label">{t.menu.recent}</span>
          <svg class="chevron" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <path d="M10 4 6 8l4 4" />
          </svg>
        </button>

        {#if recentOpen}
          <div
            bind:this={submenu}
            class="menu submenu"
            role="menu"
            aria-label={t.menu.recent}
            tabindex="-1"
            onkeydown={onSubmenuKeydown}
          >
            {#each recents as item (item.path)}
              {@const parts = recentParts(item)}
              <button
                class="item recent"
                type="button"
                role="menuitem"
                tabindex="-1"
                title={item.path}
                data-subitem
                onpointerenter={hover}
                onclick={() => run(() => onOpenRecent(item))}
              >
                <svg class="kind" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                  {#if item.kind === 'folder'}
                    <path d="M2.5 4.5a1 1 0 0 1 1-1h2.8l1.4 1.5h4.8a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z" />
                  {:else}
                    <path d="M9 2.5H4.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V6z" />
                    <path d="M9 2.5V6h3.5" />
                  {/if}
                </svg>
                <span class="name">{parts.name}</span>
                <span class="where">{parts.where}</span>
              </button>
            {:else}
              <div class="item empty" role="menuitem" tabindex="-1" aria-disabled="true" data-subitem>
                {t.menu.noRecent}
              </div>
            {/each}
          </div>
        {/if}
      </div>

      <div class="separator" role="separator"></div>

      <div class="group" role="group" aria-labelledby="menu-theme">
        <div class="heading">
          <span id="menu-theme">{t.menu.theme}</span>
          <kbd>{t.keys.toggleTheme}</kbd>
        </div>
        {#each THEMES as { choice, label } (choice)}
          <button
            class="item"
            type="button"
            role="menuitemradio"
            tabindex="-1"
            aria-checked={themeChoice === choice}
            data-item
            onpointerenter={hover}
            onclick={() => run(() => onTheme(choice))}
          >
            <svg class="check" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="m3.5 8.5 3 3 6-7" />
            </svg>
            <span class="label">{label}</span>
          </button>
        {/each}
      </div>

      <div class="separator" role="separator"></div>

      <button
        class="item"
        type="button"
        role="menuitem"
        tabindex="-1"
        title={editorPath ?? undefined}
        data-item
        onpointerenter={hover}
        onclick={() => run(onChooseEditor)}
      >
        <span class="label">{t.menu.editor}</span>
        {#if editorPath}<span class="detail">{baseName(editorPath)}</span>{/if}
      </button>
      <button class="item" type="button" role="menuitem" tabindex="-1" data-item onpointerenter={hover} onclick={() => run(() => (aboutOpen = true))}>
        <span class="label">{t.menu.about}</span>
      </button>
    </div>
  {/if}

  <About open={aboutOpen} onClose={() => {
    aboutOpen = false;
    trigger.focus({ preventScroll: true });
  }} />
</div>

<style>
  .anchor {
    display: flex;
  }

  .menu {
    --menu-width: 15rem;
    position: fixed;
    top: calc(var(--title-bar-height) + 2px);
    right: var(--space-2);
    z-index: 50;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    width: var(--menu-width);
    padding: var(--space-1);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--bg);
    box-shadow:
      0 10px 28px color-mix(in srgb, black 14%, transparent),
      0 1px 4px color-mix(in srgb, black 8%, transparent);
    color: var(--fg);
    font-family: var(--font-ui);
    font-size: var(--ui-size);
    cursor: default;
    animation: menu-in var(--duration) var(--ease-out);
    transform-origin: top right;
  }

  .menu:focus {
    outline: none;
  }

  .branch {
    position: relative;
  }

  .submenu {
    position: absolute;
    top: calc(-1 * var(--space-1) - 1px);
    right: calc(100% + var(--space-1) + 2px);
    width: max-content;
    /* Room left of the main menu, which sits var(--space-2) from the window's right edge. */
    --room: calc(100vw - var(--menu-width) - var(--space-2) - var(--space-1) - 2px - var(--space-2));
    min-width: min(13rem, var(--room));
    max-width: min(24rem, var(--room));
    max-height: calc(100vh - var(--title-bar-height) - 5rem);
    overflow-y: auto;
    transform-origin: top right;
  }

  .item {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-height: 1.875rem;
    padding: 0 var(--space-3) 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    white-space: nowrap;
  }

  .item:hover,
  .item:focus-visible,
  .item.expanded {
    background: color-mix(in srgb, var(--fg) 8%, transparent);
    outline: none;
  }

  .item:focus {
    outline: none;
  }

  /* The keyboard's place stays visible even when the pointer rests elsewhere, in the focus ring's own color. */
  .item:focus-visible {
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  /* Every label starts on one line: past the check mark's place (1.375rem) and the gap after it. */
  .label {
    flex: 1;
    padding-inline-start: calc(1.375rem + var(--space-2));
  }

  .check + .label {
    padding-inline-start: 0;
  }

  kbd,
  .detail {
    flex: none;
    color: var(--muted);
    font: inherit;
    font-size: 0.75rem;
  }

  .detail {
    overflow: hidden;
    max-width: 7rem;
    text-overflow: ellipsis;
  }

  .chevron {
    flex: none;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .check {
    flex: none;
    width: 0.875rem;
    margin-inline: 0.25rem;
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
    visibility: hidden;
  }

  [aria-checked='true'] .check {
    visibility: visible;
  }

  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-1) var(--space-3) var(--space-1) calc(var(--space-2) + 1.375rem + var(--space-2));
    color: var(--muted);
    font-size: 0.75rem;
  }

  .separator {
    height: 1px;
    margin: var(--space-1) var(--space-2);
    background: var(--border);
  }

  .recent {
    gap: var(--space-2);
    padding-inline-start: var(--space-2);
  }

  .kind {
    flex: none;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.25;
    stroke-linejoin: round;
  }

  .name {
    flex: none;
    overflow: hidden;
    max-width: 60%;
    text-overflow: ellipsis;
  }

  .where {
    flex: 1;
    overflow: hidden;
    min-width: 0;
    color: var(--muted);
    font-size: 0.75rem;
    text-overflow: ellipsis;
  }

  .empty {
    padding-inline-start: var(--space-3);
    color: var(--muted);
  }

  .empty:hover {
    background: transparent;
  }

  svg circle {
    fill: currentColor;
  }

  @keyframes menu-in {
    from {
      opacity: 0;
      transform: translateY(-2px) scale(0.98);
    }
  }
</style>
