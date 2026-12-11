import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { SIDEBAR_WIDTH } from '../platform/prefs';
import Sidebar from './Sidebar.svelte';
import type { Sidebar as SidebarState } from './sidebar-state.svelte';

// jsdom has no Web Animations: with reduced motion the sidebar appears without one.
vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query }));

let mounted: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
  document.body.replaceChildren();
});

/** A sidebar state with no folder, enough for the panel to show its "Open folder" button. */
function state(pinned: boolean, width = 260, tab: SidebarState['tab'] = 'files'): SidebarState {
  return {
    pinned,
    open: !pinned,
    visible: true,
    tab,
    width,
    root: null,
    tree: null,
    treeFailed: false,
    toggle: vi.fn(),
    togglePin: vi.fn(),
    dismiss: vi.fn(),
    setTab: vi.fn(),
    setWidth: vi.fn(),
    setFilesShown: vi.fn(),
    documentOpened: vi.fn(),
    openFolder: vi.fn(),
    dispose: vi.fn(),
  };
}

function setup(pinned: boolean, width?: number, shownTab?: SidebarState['tab']) {
  const sidebar = state(pinned, width, shownTab);
  const onDismiss = vi.fn();
  // The page around the sidebar: the ☰ button, the find bar's field and a link in the text.
  const toggle = document.createElement('button');
  toggle.setAttribute('data-sidebar-toggle', '');
  const findBar = document.createElement('div');
  findBar.setAttribute('data-over-text', '');
  const field = findBar.appendChild(document.createElement('input'));
  const link = document.createElement('a');
  link.href = '#x';
  const target = document.createElement('div');
  document.body.append(toggle, findBar, target, link);
  mounted = mount(Sidebar, {
    target,
    props: {
      sidebar,
      docPath: null,
      headings: [],
      activeHeading: null,
      onOpenFile: () => {},
      onOpenFolder: () => {},
      onHeading: () => {},
      onTogglePin: () => {},
      onDismiss,
    },
  });
  flushSync();
  const aside = document.querySelector<HTMLElement>('#sidebar')!;
  const tab = aside.querySelector<HTMLElement>('[role=tab][aria-selected=true]')!;
  const pin = aside.querySelector<HTMLElement>('.pin')!;
  const edge = aside.querySelector<HTMLElement>('[role=separator]')!;
  return { sidebar, onDismiss, toggle, field, link, aside, tab, pin, edge };
}

describe('sidebar', () => {
  test('an unpinned sidebar asks to close when the keyboard leaves it, so focus is never hidden under it', () => {
    const { onDismiss, tab, link } = setup(false);
    tab.focus();
    link.focus();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  test('moving within the sidebar, to the sidebar button, to the find bar or out of the window keeps it open', () => {
    const { onDismiss, tab, pin, toggle, field } = setup(false);
    tab.focus();
    pin.focus();
    toggle.focus();
    tab.focus();
    field.focus();
    tab.focus();
    tab.blur();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('a pinned sidebar stays when the keyboard leaves it', () => {
    const { onDismiss, tab, link } = setup(true);
    tab.focus();
    link.focus();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('the width keys start from the width on screen, which a narrow window can hold below the stored one', () => {
    const { sidebar, aside, edge } = setup(true, 480);
    Object.defineProperty(aside, 'offsetWidth', { configurable: true, value: 280 });
    edge.focus();
    edge.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(sidebar.setWidth).toHaveBeenCalledWith(264);
  });

  test('the narrow-window limit never goes below the stored minimum width', () => {
    const { aside } = setup(true);
    expect(aside.style.getPropertyValue('--sidebar-min')).toBe(`${SIDEBAR_WIDTH.min}px`);
  });

  test('the Files tab on screen tells the state, and so does its going away', () => {
    const { sidebar } = setup(true);
    expect(sidebar.setFilesShown).toHaveBeenLastCalledWith(true);
    unmount(mounted!);
    mounted = null;
    expect(sidebar.setFilesShown).toHaveBeenLastCalledWith(false);
  });

  test('the Outline tab does not count as showing the files', () => {
    const { sidebar } = setup(true, 260, 'outline');
    expect(sidebar.setFilesShown).not.toHaveBeenCalledWith(true);
  });
});
