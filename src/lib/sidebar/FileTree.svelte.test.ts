import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test } from 'vitest';
import type { TreeNode } from '../platform/fs';
import FileTree from './FileTree.svelte';

const file = (path: string): TreeNode => ({ name: path.slice(path.lastIndexOf('\\') + 1), path, kind: 'file', children: [], truncated: false });
const dir = (path: string, children: TreeNode[]): TreeNode => ({ name: path.slice(path.lastIndexOf('\\') + 1), path, kind: 'dir', children, truncated: false });

/** A fresh listing of the same folder, as `tree-changed` brings. */
const listing = () =>
  dir('C:\\d', [dir('C:\\d\\sub', [file('C:\\d\\sub\\b.md')]), file('C:\\d\\a.md')]);

let mounted: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
  document.body.replaceChildren();
});

function setup(current: string | null) {
  const opened: string[] = [];
  const props = $state({ tree: listing(), current, onOpen: (path: string) => opened.push(path) });
  mounted = mount(FileTree, { target: document.body, props });
  flushSync();
  const row = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('[role=treeitem]')].find((r) => r.textContent?.trim() === name) ?? null;
  const press = (key: string) => {
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    flushSync();
  };
  return { props, opened, row, press };
}

describe('file tree', () => {
  test('ArrowRight opens a folder and enters it; ArrowLeft goes back and closes it', () => {
    const { row, press } = setup(null);
    row('sub')!.focus();
    expect(row('b.md')).toBeNull();
    press('ArrowRight');
    expect(row('sub')!.getAttribute('aria-expanded')).toBe('true');
    expect(row('b.md')).not.toBeNull();
    press('ArrowRight');
    expect(document.activeElement).toBe(row('b.md'));
    press('ArrowLeft');
    expect(document.activeElement).toBe(row('sub'));
    press('ArrowLeft');
    expect(row('sub')!.getAttribute('aria-expanded')).toBe('false');
    expect(row('b.md')).toBeNull();
  });

  test('Enter opens a file; ArrowDown moves to the next row', () => {
    const { row, press, opened } = setup(null);
    row('sub')!.focus();
    press('ArrowDown');
    expect(document.activeElement).toBe(row('a.md'));
    press('Enter');
    expect(opened).toEqual(['C:\\d\\a.md']);
  });

  test('the folders holding the current file open by themselves', () => {
    const { row } = setup('C:\\d\\sub\\b.md');
    expect(row('b.md')?.getAttribute('aria-selected')).toBe('true');
  });

  test('listing the folder again does not reopen a folder the reader closed', () => {
    const { props, row } = setup('C:\\d\\sub\\b.md');
    row('sub')!.click();
    flushSync();
    expect(row('b.md')).toBeNull();
    props.tree = listing();
    flushSync();
    expect(row('b.md')).toBeNull();
  });

  test('another current file is revealed', () => {
    const { props, row } = setup('C:\\d\\a.md');
    expect(row('b.md')).toBeNull();
    props.current = 'C:\\d\\sub\\b.md';
    flushSync();
    expect(row('b.md')?.getAttribute('aria-selected')).toBe('true');
  });
});
