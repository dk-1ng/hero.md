<script lang="ts">
  /** A quiet band above the text: says what happened to the file, closes nothing. */
  let { message }: { message: string } = $props();
</script>

<div class="notice" role="status">
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5" />
    <path d="M9.75 12.75l4.5 4.5M14.25 12.75l-4.5 4.5" />
  </svg>
  <p>{message}</p>
</div>

<style>
  .notice {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-5);
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--ui-size);
    line-height: 1.4;
    animation: notice-in calc(var(--duration) * 2) var(--ease-out);
  }

  p {
    margin: 0;
    max-width: var(--measure);
    text-wrap: pretty;
  }

  svg {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  @keyframes notice-in {
    from {
      opacity: 0;
      transform: translateY(-0.25rem);
    }
  }
</style>
