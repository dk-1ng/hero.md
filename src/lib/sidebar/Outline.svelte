<script lang="ts">
  /**
   * The document's headings, indented by level. A click scrolls the reader to
   * the heading; the heading being read is marked and kept in view. Keyboard:
   * Up and Down move, Home and End jump, Enter goes.
   */
  import { tick } from 'svelte';
  import { t } from '../i18n';
  import type { Heading } from '../markdown/pipeline';

  interface Props {
    headings: Heading[];
    /** The heading the reader is in, if any. */
    active: string | null;
    onSelect: (id: string) => void;
  }

  let { headings, active, onSelect }: Props = $props();

  /** Indentation starts at the document's highest level, so a document without an h1 does not start indented. */
  const top = $derived(Math.min(...headings.map((h) => h.level)));

  /** The entry that holds the keyboard; the others are reached with the arrows. */
  let focused = $state<string | null>(null);
  let list: HTMLElement;

  const tabStop = $derived.by(() => {
    const has = (id: string | null) => id !== null && headings.some((h) => h.id === id);
    if (has(focused)) return focused;
    if (has(active)) return active;
    return headings[0]?.id ?? null;
  });

  const entry = (id: string) => list?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`) ?? null;

  // The marked heading stays in view as the reader scrolls.
  $effect(() => {
    const id = active;
    if (id) tick().then(() => entry(id)?.scrollIntoView?.({ block: 'nearest' }));
  });

  function focusAt(index: number): void {
    const heading = headings[Math.max(0, Math.min(headings.length - 1, index))];
    if (!heading) return;
    focused = heading.id;
    entry(heading.id)?.focus();
  }

  function onKeydown(event: KeyboardEvent, index: number): void {
    if (event.key === 'ArrowDown') focusAt(index + 1);
    else if (event.key === 'ArrowUp') focusAt(index - 1);
    else if (event.key === 'Home') focusAt(0);
    else if (event.key === 'End') focusAt(headings.length - 1);
    else return;
    event.preventDefault();
  }
</script>

<ul class="outline" aria-label={t.sidebar.headings} bind:this={list}>
  {#each headings as heading, index (heading.id)}
    <li>
      <button
        type="button"
        class="entry"
        class:major={heading.level === top}
        class:active={heading.id === active}
        aria-current={heading.id === active ? 'location' : undefined}
        tabindex={heading.id === tabStop ? 0 : -1}
        title={heading.text}
        data-id={heading.id}
        style:--depth={heading.level - top}
        onclick={() => {
          focused = heading.id;
          onSelect(heading.id);
        }}
        onkeydown={(event) => onKeydown(event, index)}
        onfocus={() => (focused = heading.id)}
      >
        {heading.text}
      </button>
    </li>
  {/each}
</ul>

<style>
  .outline {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin: 0;
    padding: 0 var(--space-2);
    list-style: none;
  }

  .entry {
    display: block;
    overflow: hidden;
    width: 100%;
    min-height: 1.75rem;
    padding: 0.3125rem var(--space-2) 0.3125rem calc(var(--space-2) + var(--depth) * 0.875rem);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--fg);
    font: inherit;
    line-height: 1.35;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition:
      background-color var(--duration) linear,
      color var(--duration) linear;
  }

  .entry.major {
    color: var(--fg-strong);
    font-weight: 600;
  }

  .entry:hover {
    background: color-mix(in srgb, var(--fg) 6%, transparent);
  }

  .entry:focus-visible {
    outline-offset: -2px;
  }

  .entry.active {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--accent);
  }
</style>
