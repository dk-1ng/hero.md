<script lang="ts">
  /** Shown while a Markdown file is dragged over the window: the text steps back and says what a drop does. */
  import { t } from '../i18n';
</script>

<div class="drop" role="status">
  <p>{t.drop.hint}</p>
</div>

<style>
  .drop {
    position: absolute;
    inset: var(--title-bar-height) 0 0;
    z-index: 10;
    display: grid;
    place-items: center;
    /* Never in the way: the drop itself is handled by the window. */
    pointer-events: none;
    background: color-mix(in srgb, var(--bg) 82%, transparent);
    box-shadow: inset 0 0 0 1px var(--border);
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: 1rem;
    animation: drop-in var(--duration) var(--ease-out);
  }

  p {
    margin: 0;
  }

  @keyframes drop-in {
    from {
      opacity: 0;
    }
  }
</style>
