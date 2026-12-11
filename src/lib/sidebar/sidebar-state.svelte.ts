/**
 * The sidebar of one window: whether it shows, which tab, how wide, and the
 * folder its file tree starts from.
 *
 * Pinned, width and tab start from the stored preferences, once they are
 * read, and from then on belong to this window: another window changing its
 * own sidebar does not move this one. Each change is still stored, so that the
 * next session starts from it. Whether an unpinned sidebar is open, and the
 * root, belong to this window only.
 */
import { parentPath, type FileSystem, type TreeNode } from '../platform/fs';
import { SIDEBAR_WIDTH, type Prefs, type PrefsStore } from '../platform/prefs';

type SidebarPrefs = Prefs['sidebar'];
export type SidebarTab = SidebarPrefs['tab'];

/** Where the document came from: a click in the tree, or anywhere else (Ctrl+O, a link, a drop, the recents). */
export type OpenOrigin = 'tree' | 'external';

export interface Sidebar {
  readonly pinned: boolean;
  /** Whether an unpinned sidebar is open over the text; no effect while pinned. */
  readonly open: boolean;
  /** pinned || open */
  readonly visible: boolean;
  readonly tab: SidebarTab;
  readonly width: number;
  readonly root: string | null;
  readonly tree: TreeNode | null;
  /** True when the root could not be listed (gone, no access). */
  readonly treeFailed: boolean;
  /** The ☰ button and Ctrl+Shift+L: pinned, it unpins and hides; unpinned, it opens or closes. */
  toggle(): void;
  /** The pin button. */
  togglePin(): void;
  /** Esc and a click outside: closes an unpinned sidebar only. */
  dismiss(): void;
  setTab(tab: SidebarTab): void;
  /** Kept within 180–480 px. */
  setWidth(px: number): void;
  /**
   * A document was opened in this window. A click in the tree never moves the
   * root; any other way moves it to the file's folder when the file is outside it.
   */
  documentOpened(path: string, origin: OpenOrigin): void;
  /** "Open folder": the folder becomes the root and the sidebar shows its files. */
  openFolder(dir: string): void;
  /** Stops following the root on disk. */
  dispose(): void;
}

/** Lower case with backslashes and no trailing separator, except at a drive root (`c:\`). */
function normalize(path: string): string {
  const p = path.replace(/\//g, '\\').toLowerCase();
  return /^[a-z]:\\*$/.test(p) ? `${p.slice(0, 2)}\\` : p.replace(/\\+$/, '');
}

/** Whether `path` lies under the folder `root` (any case, either separator). */
function isInside(path: string, root: string): boolean {
  const base = normalize(root);
  return normalize(path).startsWith(base.endsWith('\\') ? base : `${base}\\`);
}

const fail = (what: string) => (error: unknown) => console.error(`hero.md: could not ${what}`, error);

export function createSidebar(
  prefs: Pick<PrefsStore, 'value' | 'loaded' | 'update'>,
  fs: Pick<FileSystem, 'listTree' | 'watchTree'>,
): Sidebar {
  let open = $state(false);
  let root = $state<string | null>(null);
  let tree = $state.raw<TreeNode | null>(null);
  let treeFailed = $state(false);

  /**
   * The stored state as it was when the preferences were first seen read. It
   * never changes after that, so later writes (this window's or another's) do
   * not reach the sidebar through it.
   */
  let seed: SidebarPrefs | null = null;
  /** What this window changed; it wins over the seed. */
  let own = $state<Partial<SidebarPrefs>>({});

  function base(): SidebarPrefs {
    if (seed) return seed;
    // Until the store is read, its value is the defaults.
    if (prefs.loaded) seed = { ...prefs.value.sidebar };
    return seed ?? prefs.value.sidebar;
  }

  function get<K extends keyof SidebarPrefs>(key: K): SidebarPrefs[K] {
    return (own[key] ?? base()[key]) as SidebarPrefs[K];
  }

  function persist(change: Partial<SidebarPrefs>): void {
    own = { ...own, ...change };
    prefs
      .update((latest) => ({ sidebar: { ...latest.sidebar, ...change } }))
      .catch(fail('store the sidebar state'));
  }

  function setPinned(value: boolean): void {
    if (value !== get('pinned')) persist({ pinned: value });
    open = false;
  }

  function setTab(tab: SidebarTab): void {
    if (tab !== get('tab')) persist({ tab });
  }

  /** Each root, and each listing, gets a number: only the latest may land. */
  let rootId = 0;
  let listingId = 0;
  let unwatch: (() => void) | null = null;

  function list(dir: string, forRoot: number): void {
    const mine = ++listingId;
    const current = () => forRoot === rootId && mine === listingId;
    fs.listTree(dir).then(
      (listed) => {
        if (!current()) return;
        tree = listed;
        treeFailed = false;
      },
      (error) => {
        if (!current()) return;
        fail('list the folder')(error);
        tree = null;
        treeFailed = true;
      },
    );
  }

  function stopWatching(): void {
    unwatch?.();
    unwatch = null;
    rootId++;
  }

  function setRoot(dir: string): void {
    if (root !== null && normalize(root) === normalize(dir)) return;
    stopWatching();
    const mine = rootId;
    root = dir;
    tree = null;
    treeFailed = false;
    fs.watchTree(dir, () => {
      if (mine === rootId) list(dir, mine);
    }).then((stop) => {
      if (mine === rootId) unwatch = stop;
      else stop();
    }, fail('watch the folder'));
    list(dir, mine);
  }

  return {
    get pinned() {
      return get('pinned');
    },
    get open() {
      return open;
    },
    get visible() {
      return get('pinned') || open;
    },
    get tab() {
      return get('tab');
    },
    get width() {
      return get('width');
    },
    get root() {
      return root;
    },
    get tree() {
      return tree;
    },
    get treeFailed() {
      return treeFailed;
    },
    toggle() {
      if (get('pinned')) setPinned(false);
      else open = !open;
    },
    togglePin() {
      setPinned(!get('pinned'));
    },
    dismiss() {
      if (!get('pinned')) open = false;
    },
    setTab,
    setWidth(px) {
      const width = Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, px)));
      if (width !== get('width')) persist({ width });
    },
    documentOpened(path, origin) {
      if (origin === 'tree' || (root !== null && isInside(path, root))) return;
      const folder = parentPath(path);
      if (folder !== '') setRoot(folder);
    },
    openFolder(dir) {
      setRoot(dir);
      if (!get('pinned')) open = true;
      setTab('files');
    },
    dispose() {
      stopWatching();
    },
  };
}
