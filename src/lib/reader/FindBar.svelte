<script lang="ts">
  /** The find bar: a small field over the top corner of the text. It only reports what the reader types and asks. */
  import { t } from '../i18n';

  interface Props {
    query: string;
    /** Position of the current match (0-based), or -1. */
    current: number;
    total: number;
    /** True while what was typed has not been searched yet: there is nothing to report. */
    pending?: boolean;
    onQuery: (query: string) => void;
    onStep: (direction: 1 | -1) => void;
    onClose: () => void;
  }

  let { query, current, total, pending = false, onQuery, onStep, onClose }: Props = $props();

  let input: HTMLInputElement;

  /** Puts the caret in the field, with what was there selected so that typing replaces it. */
  export function focus(): void {
    input.focus();
    input.select();
  }

  const status = $derived(
    query === '' || pending
      ? ''
      : total === 0
        ? t.find.none
        : t.find.count.replace('{current}', String(current + 1)).replace('{total}', String(total)),
  );

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      onStep(event.shiftKey ? -1 : 1);
    }
  }
</script>

<!-- Over the text like an unpinned sidebar, which stays open while the keyboard is here. -->
<div class="find" role="search" aria-label={t.find.label} data-over-text>
  <input
    bind:this={input}
    type="text"
    value={query}
    placeholder={t.find.placeholder}
    aria-label={t.find.label}
    spellcheck="false"
    autocomplete="off"
    oninput={(event) => onQuery(event.currentTarget.value)}
    onkeydown={onKeydown}
  />
  <span class="count" class:none={query !== '' && !pending && total === 0} role="status" aria-live="polite">{status}</span>
  <button type="button" title={t.find.previous} aria-label={t.find.previous} disabled={total === 0} onclick={() => onStep(-1)}>
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
  </button>
  <button type="button" title={t.find.next} aria-label={t.find.next} disabled={total === 0} onclick={() => onStep(1)}>
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
  </button>
  <button type="button" title={t.find.close} aria-label={t.find.close} onclick={onClose}>
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
  </button>
</div>

<style>
  .find {
    position: absolute;
    top: var(--space-3);
    /* Clear of the scroll bar. */
    right: var(--space-5);
    z-index: 2;
    display: flex;
    box-sizing: border-box;
    /* A narrow reading area (a small window, a pinned sidebar) narrows the field, never pushes the bar out of it. */
    max-width: calc(100% - var(--space-5) - var(--space-3));
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    box-shadow: 0 2px 10px var(--shadow);
    font-family: var(--font-ui);
    font-size: var(--ui-size);
    animation: find-in calc(var(--duration) * 2) var(--ease-out);
  }

  input {
    flex: 0 1 13rem;
    min-width: 4rem;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--fg);
    font: inherit;
  }

  input::placeholder {
    color: var(--muted);
  }

  input:focus-visible {
    outline: none;
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
  }

  .count {
    flex: none;
    min-width: 5.5em;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    text-align: right;
    white-space: nowrap;
  }

  button {
    display: grid;
    flex: none;
    place-items: center;
    width: 1.625rem;
    height: 1.625rem;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--fg);
    transition: background-color var(--duration) linear;
  }

  /* The same hover as the other buttons around the text. */
  button:hover:not(:disabled) {
    background: color-mix(in srgb, var(--fg) 8%, transparent);
  }

  button:focus-visible {
    outline-offset: -2px;
  }

  button:disabled {
    color: var(--muted);
    opacity: 0.55;
  }

  svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  @keyframes find-in {
    from {
      opacity: 0;
      transform: translateY(-0.25rem);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .find {
      animation: none;
    }
  }
</style>
