<script lang="ts">
  /** What a window without a document shows: open a file, open a folder, or pick a recent one. */
  import { t } from '../i18n';
  import { baseName, parentPath } from '../platform/fs';
  import type { Recent } from '../platform/prefs';

  interface Props {
    recents: Recent[];
    onOpenFile: () => void;
    onOpenFolder: () => void;
    onOpenRecent: (item: Recent) => void;
  }

  let { recents, onOpenFile, onOpenFolder, onOpenRecent }: Props = $props();
</script>

{#snippet fileIcon()}
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d="M9 2.5H4.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V6z" />
    <path d="M9 2.5V6h3.5" />
  </svg>
{/snippet}

{#snippet folderIcon()}
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d="M2.5 4.5a1 1 0 0 1 1-1h2.8l1.4 1.5h4.8a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z" />
  </svg>
{/snippet}

<div class="empty">
  <div class="panel">
    <div class="actions">
      <button class="row" type="button" onclick={onOpenFile}>
        {@render fileIcon()}
        <span class="label">{t.empty.openFile}</span>
        <kbd>{t.keys.openFile}</kbd>
      </button>
      <button class="row" type="button" onclick={onOpenFolder}>
        {@render folderIcon()}
        <span class="label">{t.empty.openFolder}</span>
      </button>
    </div>

    {#if recents.length > 0}
      <section aria-labelledby="empty-recent">
        <h2 id="empty-recent">{t.empty.recent}</h2>
        <ul>
          {#each recents as item (item.path)}
            <li>
              <button class="row recent" type="button" title={item.path} onclick={() => onOpenRecent(item)}>
                {#if item.kind === 'folder'}{@render folderIcon()}{:else}{@render fileIcon()}{/if}
                <span class="name">{baseName(item.path)}</span>
                <span class="where">{parentPath(item.path)}</span>
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>
</div>

<style>
  .empty {
    flex: 1;
    overflow-y: auto;
    min-height: 0;
    padding: clamp(var(--space-6), 16vh, 9rem) var(--space-5) var(--space-6);
    font-family: var(--font-ui);
    font-size: var(--ui-size);
    animation: empty-in calc(var(--duration) * 2) var(--ease-out);
  }

  .panel {
    width: min(26rem, 100%);
    margin: 0 auto;
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    min-height: 2.25rem;
    padding: 0 var(--space-3);
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: var(--fg);
    font: inherit;
    text-align: start;
    white-space: nowrap;
    transition: background-color var(--duration) linear;
  }

  .row:hover {
    background: color-mix(in srgb, var(--fg) 6%, transparent);
  }

  .row:focus-visible {
    outline-offset: -2px;
  }

  .row svg {
    flex: none;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.25;
    stroke-linejoin: round;
  }

  .actions .row {
    font-size: 0.875rem;
  }

  .actions .row svg {
    stroke: var(--accent);
  }

  .label {
    flex: 1;
  }

  kbd {
    color: var(--muted);
    font: inherit;
    font-size: 0.75rem;
  }

  section {
    margin-top: var(--space-6);
  }

  h2 {
    margin: 0 0 var(--space-1);
    padding: 0 var(--space-3);
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 600;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .recent {
    min-height: 2rem;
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

  @keyframes empty-in {
    from {
      opacity: 0;
    }
  }
</style>
