<script lang="ts">
  /**
   * The folders and Markdown files under the root. Folders open and close; the
   * open document is marked, and the folders that hold it open by themselves.
   * Keyboard (tree pattern): Up and Down move, Right opens a folder or enters
   * it, Left closes it or goes to its parent, Home and End jump, Enter or
   * Space opens a file or folds a folder.
   */
  import { tick } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { t } from '../i18n';
  import type { TreeNode } from '../platform/fs';

  interface Props {
    tree: TreeNode;
    /** The document on screen, if any. */
    current: string | null;
    onOpen: (path: string) => void;
  }

  let { tree, current, onOpen }: Props = $props();

  interface Row {
    node: TreeNode;
    key: string;
    level: number;
    parent: string | null;
    position: number;
    siblings: number;
  }

  const keyOf = (path: string) => path.replace(/\//g, '\\').toLowerCase();

  /** Open folders, by key: they stay open when the tree is listed again. */
  const expanded = new SvelteSet<string>();
  /** The row that holds the keyboard; the others are reached with the arrows. */
  let focused = $state<string | null>(null);
  let list: HTMLElement;

  const rows = $derived.by(() => {
    const out: Row[] = [];
    const walk = (nodes: TreeNode[], level: number, parent: string | null) => {
      nodes.forEach((node, index) => {
        const key = keyOf(node.path);
        out.push({ node, key, level, parent, position: index + 1, siblings: nodes.length });
        if (node.kind === 'dir' && expanded.has(key)) walk(node.children, level + 1, key);
      });
    };
    walk(tree.children, 1, null);
    return out;
  });

  const currentKey = $derived(current ? keyOf(current) : null);

  /** The row reached with Tab: the one last focused, else the open document, else the first. */
  const tabStop = $derived.by(() => {
    const has = (key: string | null) => key !== null && rows.some((row) => row.key === key);
    if (has(focused)) return focused;
    if (has(currentKey)) return currentKey;
    return rows[0]?.key ?? null;
  });

  /** The open document the tree last brought into view. */
  let revealed: string | null = null;

  // When the open document changes, the folders that hold it open and its row
  // comes into view. A new listing of the same folder (a file saved, created or
  // renamed) leaves the folders as the reader set them; the document is revealed
  // again only if it was not in the tree before.
  $effect(() => {
    const target = currentKey;
    if (!target || target === revealed) return;
    const reveal = (nodes: TreeNode[]): boolean => {
      for (const node of nodes) {
        const key = keyOf(node.path);
        if (key === target) return true;
        if (node.kind !== 'dir' || !target.startsWith(`${key}\\`) || !reveal(node.children)) continue;
        expanded.add(key);
        return true;
      }
      return false;
    };
    if (!reveal(tree.children)) return;
    revealed = target;
    tick().then(() => rowElement(target)?.scrollIntoView?.({ block: 'nearest' }));
  });

  function rowElement(key: string): HTMLElement | null {
    return list?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`) ?? null;
  }

  function focusRow(key: string | null | undefined): void {
    if (!key) return;
    focused = key;
    rowElement(key)?.focus();
  }

  function fold(row: Row): void {
    if (expanded.has(row.key)) expanded.delete(row.key);
    else expanded.add(row.key);
  }

  function activate(row: Row): void {
    focused = row.key;
    if (row.node.kind === 'dir') fold(row);
    else onOpen(row.node.path);
  }

  function onKeydown(event: KeyboardEvent, row: Row): void {
    const at = rows.indexOf(row);
    const isOpenDir = row.node.kind === 'dir' && expanded.has(row.key);
    switch (event.key) {
      case 'ArrowDown':
        focusRow(rows[at + 1]?.key);
        break;
      case 'ArrowUp':
        focusRow(rows[at - 1]?.key);
        break;
      case 'Home':
        focusRow(rows[0]?.key);
        break;
      case 'End':
        focusRow(rows.at(-1)?.key);
        break;
      case 'ArrowRight':
        if (row.node.kind !== 'dir') return;
        if (isOpenDir) focusRow(rows[at + 1]?.parent === row.key ? rows[at + 1].key : undefined);
        else expanded.add(row.key);
        break;
      case 'ArrowLeft':
        if (isOpenDir) expanded.delete(row.key);
        else focusRow(row.parent);
        break;
      case 'Enter':
      case ' ':
        activate(row);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  /** A file name with its extension apart, so that the extension can step back. */
  function nameParts(node: TreeNode): { stem: string; ext: string } {
    const dot = node.name.lastIndexOf('.');
    if (node.kind === 'dir' || dot <= 0) return { stem: node.name, ext: '' };
    return { stem: node.name.slice(0, dot), ext: node.name.slice(dot) };
  }
</script>

<div class="tree" role="tree" aria-label={t.sidebar.tree} bind:this={list}>
  {#each rows as row (row.key)}
    {@const isDir = row.node.kind === 'dir'}
    {@const name = nameParts(row.node)}
    <div
      class="row"
      class:current={row.key === currentKey}
      role="treeitem"
      aria-level={row.level}
      aria-posinset={row.position}
      aria-setsize={row.siblings}
      aria-expanded={isDir ? expanded.has(row.key) : undefined}
      aria-selected={isDir ? undefined : row.key === currentKey}
      tabindex={row.key === tabStop ? 0 : -1}
      title={row.node.path}
      data-key={row.key}
      style:--level={row.level - 1}
      onclick={() => activate(row)}
      onkeydown={(event) => onKeydown(event, row)}
      onfocus={() => (focused = row.key)}
    >
      {#if isDir}
        <svg class="chevron" class:open={expanded.has(row.key)} viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path d="M6 3.5 10.5 8 6 12.5" />
        </svg>
      {:else}
        <span class="chevron" aria-hidden="true"></span>
      {/if}
      <span class="name">{name.stem}<span class="ext">{name.ext}</span></span>
    </div>
  {/each}
</div>

<style>
  .tree {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 0 var(--space-2);
  }

  .row {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-height: 1.75rem;
    padding: 0 var(--space-2) 0 calc(var(--space-1) + var(--level) * 0.875rem);
    border-radius: var(--radius-sm);
    color: var(--fg);
    cursor: default;
    white-space: nowrap;
    transition: background-color var(--duration) linear;
  }

  .row:hover {
    background: color-mix(in srgb, var(--fg) 6%, transparent);
  }

  .row:focus-visible {
    outline-offset: -2px;
  }

  .row.current {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--fg-strong);
    font-weight: 600;
  }

  .chevron {
    flex: none;
    width: 12px;
    height: 12px;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform var(--duration) var(--ease-out);
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ext {
    color: var(--muted);
    font-weight: 400;
  }

  /* On the tint, muted text falls short of AA: the lighter weight sets the extension apart. */
  .current .ext {
    color: inherit;
  }
</style>
