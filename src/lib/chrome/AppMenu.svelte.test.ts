import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, test, vi } from 'vitest';
import en from '../i18n/en';
import type { Recent } from '../platform/prefs';
import type { ThemeChoice } from '../theme/theme.svelte';
import AppMenu from './AppMenu.svelte';

let mounted: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
  document.body.replaceChildren();
});

const RECENTS: Recent[] = [
  { path: 'C:\\docs\\notes.md', kind: 'file' },
  { path: 'C:\\projects', kind: 'folder' },
];

function setup(recents: Recent[] = RECENTS, themeChoice: ThemeChoice = 'system') {
  const calls = {
    openFile: vi.fn(),
    openFolder: vi.fn(),
    openRecent: vi.fn(),
    theme: vi.fn(),
    chooseEditor: vi.fn(),
  };
  const props = $state({
    recents,
    themeChoice,
    editorPath: null as string | null,
    onOpenFile: calls.openFile,
    onOpenFolder: calls.openFolder,
    onOpenRecent: calls.openRecent,
    onTheme: calls.theme,
    onChooseEditor: calls.chooseEditor,
  });
  mounted = mount(AppMenu, { target: document.body, props });
  flushSync();
  const trigger = document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
  return { calls, props, trigger };
}

const menu = () => document.querySelector<HTMLElement>('[role="menu"]');
const focused = () => document.activeElement as HTMLElement;
const label = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

function key(name: string, modifiers: KeyboardEventInit = {}, target: Element = focused()) {
  target.dispatchEvent(new KeyboardEvent('keydown', { ...modifiers, key: name, bubbles: true, cancelable: true }));
  flushSync();
}

function open(trigger: HTMLButtonElement) {
  trigger.click();
  flushSync();
}

test('the trigger opens the menu with the first item focused', () => {
  const { trigger } = setup();
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(menu()).toBeNull();
  open(trigger);
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  expect(menu()).not.toBeNull();
  expect(label(focused())).toContain(en.menu.openFile);
});

test('arrow keys move through the items and wrap around', () => {
  const { trigger } = setup();
  open(trigger);
  key('ArrowDown');
  expect(label(focused())).toContain(en.menu.openFolder);
  key('ArrowUp');
  key('ArrowUp');
  expect(label(focused())).toContain(en.menu.about);
  key('ArrowDown');
  expect(label(focused())).toContain(en.menu.openFile);
  key('End');
  expect(label(focused())).toContain(en.menu.about);
  key('Home');
  expect(label(focused())).toContain(en.menu.openFile);
});

test('Escape closes the menu and gives focus back to the trigger', () => {
  const { trigger } = setup();
  open(trigger);
  key('ArrowDown');
  key('Escape');
  expect(menu()).toBeNull();
  expect(focused()).toBe(trigger);
});

test('Enter runs the focused item, closes the menu and returns focus', () => {
  const { trigger, calls } = setup();
  open(trigger);
  key('Enter');
  expect(calls.openFile).toHaveBeenCalledOnce();
  expect(menu()).toBeNull();
  expect(focused()).toBe(trigger);
});

test('ArrowDown on the trigger opens the menu', () => {
  const { trigger } = setup();
  trigger.focus();
  key('ArrowDown', {}, trigger);
  expect(menu()).not.toBeNull();
  expect(label(focused())).toContain(en.menu.openFile);
});

test('the recent submenu works from the keyboard', () => {
  const { trigger, calls } = setup();
  open(trigger);
  key('ArrowDown');
  key('ArrowDown');
  const recent = focused();
  expect(label(recent)).toContain(en.menu.recent);
  expect(recent.getAttribute('aria-haspopup')).toBe('menu');
  key('ArrowRight');
  expect(recent.getAttribute('aria-expanded')).toBe('true');
  expect(label(focused())).toContain('notes.md');
  key('ArrowDown');
  expect(label(focused())).toContain('projects');
  key('ArrowLeft');
  expect(focused()).toBe(recent);
  expect(recent.getAttribute('aria-expanded')).toBe('false');
  key('Enter');
  expect(label(focused())).toContain('notes.md');
  key('Escape');
  expect(focused()).toBe(recent);
  expect(menu()).not.toBeNull();
  key('ArrowRight');
  key('ArrowDown');
  key('Enter');
  expect(calls.openRecent).toHaveBeenCalledWith(RECENTS[1]);
  expect(menu()).toBeNull();
  expect(focused()).toBe(trigger);
});

test('window shortcuts still reach the window from inside the recent list', () => {
  const { trigger } = setup();
  const seen: string[] = [];
  const listener = (event: KeyboardEvent) => seen.push(`${event.ctrlKey ? 'Ctrl+' : ''}${event.key}`);
  window.addEventListener('keydown', listener);
  try {
    open(trigger);
    key('ArrowDown');
    key('ArrowDown');
    key('ArrowRight');
    expect(label(focused())).toContain('notes.md');
    seen.length = 0;
    key('o', { ctrlKey: true });
    key('T', { ctrlKey: true, shiftKey: true });
    expect(seen).toEqual(['Ctrl+o', 'Ctrl+T']);
    // Keys the recent list handles stay there: the main menu does not move as well.
    key('ArrowDown');
    expect(label(focused())).toContain('projects');
    expect(seen).toEqual(['Ctrl+o', 'Ctrl+T']);
  } finally {
    window.removeEventListener('keydown', listener);
  }
});

test('an empty recent list says so and cannot be chosen', () => {
  const { trigger, calls } = setup([]);
  open(trigger);
  key('ArrowDown');
  key('ArrowDown');
  key('ArrowRight');
  expect(label(focused())).toContain(en.menu.noRecent);
  expect(focused().getAttribute('aria-disabled')).toBe('true');
  key('Enter');
  expect(calls.openRecent).not.toHaveBeenCalled();
});

test('the theme items show the current choice and pick another', () => {
  const { trigger, calls } = setup(RECENTS, 'light');
  open(trigger);
  const radios = [...document.querySelectorAll('[role="menuitemradio"]')];
  expect(radios.map(label)).toEqual([en.menu.themeSystem, en.menu.themeLight, en.menu.themeDark]);
  expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
  (radios[2] as HTMLElement).click();
  flushSync();
  expect(calls.theme).toHaveBeenCalledWith('dark');
  expect(menu()).toBeNull();
});

test('a click outside closes the menu', () => {
  const { trigger, calls } = setup();
  open(trigger);
  document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  flushSync();
  expect(menu()).toBeNull();
  expect(Object.values(calls).every((fn) => fn.mock.calls.length === 0)).toBe(true);
});

test('the trigger closes an open menu', () => {
  const { trigger } = setup();
  open(trigger);
  open(trigger);
  expect(menu()).toBeNull();
});
