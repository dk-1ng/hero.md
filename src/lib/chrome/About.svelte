<script lang="ts">
  /** A small modal with the app's name and version. Closes with Esc, the button or a click outside. */
  import { t } from '../i18n';
  import { appVersion } from '../platform/shell';

  let { open, onClose }: { open: boolean; onClose: () => void } = $props();

  let dialog: HTMLDialogElement;
  let version = $state('');

  $effect(() => {
    if (open && !dialog.open) {
      dialog.showModal?.();
      appVersion()
        .then((v) => (version = v))
        .catch(() => {});
    } else if (!open && dialog.open) {
      dialog.close();
    }
  });
</script>

<!-- A click on the backdrop lands on the dialog itself; the card inside catches the rest. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  aria-labelledby="about-name"
  data-tauri-drag-region="false"
  onclose={onClose}
  onclick={(event) => event.target === dialog && dialog.close()}
>
  <div class="card">
    <svg class="mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
      <rect x="4.75" y="3.75" width="22.5" height="24.5" rx="3" />
      <path d="M10 11h12M10 16h12M10 21h7" />
    </svg>
    <h2 id="about-name">{t.app.name}</h2>
    <p class="version">{version ? `${t.about.version} ${version}` : ' '}</p>
    <button type="button" onclick={() => dialog.close()}>{t.about.close}</button>
  </div>
</dialog>

<style>
  dialog {
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--bg);
    color: var(--fg);
    box-shadow:
      0 12px 32px color-mix(in srgb, black 18%, transparent),
      0 2px 6px color-mix(in srgb, black 10%, transparent);
    font-family: var(--font-ui);
  }

  dialog[open] {
    animation: about-in calc(var(--duration) * 1.5) var(--ease-out);
  }

  dialog::backdrop {
    background: color-mix(in srgb, black 22%, transparent);
  }

  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    min-width: 15rem;
    padding: var(--space-5) var(--space-6) var(--space-4);
  }

  .mark {
    margin-bottom: var(--space-2);
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.5;
    stroke-linecap: round;
  }

  h2 {
    margin: 0;
    color: var(--fg-strong);
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 600;
  }

  .version {
    margin: 0 0 var(--space-4);
    color: var(--muted);
    font-size: var(--ui-size);
    font-variant-numeric: tabular-nums;
  }

  button {
    min-width: 6rem;
    height: 2rem;
    padding: 0 var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--fg);
    font: inherit;
    font-size: var(--ui-size);
  }

  button:hover {
    background: color-mix(in srgb, var(--fg) 7%, var(--surface));
  }

  @keyframes about-in {
    from {
      opacity: 0;
      transform: scale(0.97);
    }
  }
</style>
