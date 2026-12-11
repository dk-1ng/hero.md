<script lang="ts">
  import { onMount, tick } from 'svelte';
  import AppMenu from './lib/chrome/AppMenu.svelte';
  import EmptyState from './lib/chrome/EmptyState.svelte';
  import Notice from './lib/chrome/Notice.svelte';
  import TitleBar from './lib/chrome/TitleBar.svelte';
  import DropHint from './lib/chrome/DropHint.svelte';
  import { createDocument } from './lib/document/document.svelte';
  import { isMarkdownPath, opensDirectly, type LinkTarget } from './lib/document/links';
  import { t } from './lib/i18n';
  import type { Heading } from './lib/markdown/pipeline';
  import { baseName, fs, isFsError, resolvePath } from './lib/platform/fs';
  import { addRecent, prefs, removeRecent, type Recent } from './lib/platform/prefs';
  import {
    appWindow,
    initialDocument,
    onFileDrop,
    openExternal,
    openPathDefault,
    openWindow,
    pickEditor,
    pickFile,
    pickFolder,
    revealInFolder,
    setWindowDocument,
  } from './lib/platform/shell';
  import ReaderView from './lib/reader/ReaderView.svelte';
  import Sidebar from './lib/sidebar/Sidebar.svelte';
  import { createSidebar, type OpenOrigin } from './lib/sidebar/sidebar-state.svelte';
  import { theme, type ThemeChoice } from './lib/theme/theme.svelte';

  const doc = createDocument(fs, setWindowDocument);
  const sidebar = createSidebar(prefs, fs);

  let reader = $state<ReturnType<typeof ReaderView>>();
  let sidebarView = $state<ReturnType<typeof Sidebar>>();

  /** The headings of the document in the page, and the one being read. */
  let headings = $state.raw<Heading[]>([]);
  let activeHeading = $state<string | null>(null);

  /** True until the window knows whether it was opened with a document. */
  let starting = $state(true);

  /**
   * True once the preferences have been read (or could not be). Until then the
   * window lays nothing out, so that a pinned sidebar does not push the text
   * aside after it has been drawn.
   */
  let prefsRead = $state(false);

  /** Images are resolved against the folder of the document they appear in. */
  const resolveAsset = $derived.by(() => {
    const from = doc.path;
    return (relative: string) => (from ? fs.toAssetUrl(resolvePath(from, relative)) : relative);
  });

  /** What the notice says, if anything: the file is gone, or could not be read. */
  const notice = $derived.by(() => {
    if (doc.status === 'missing') return doc.source ? t.notice.missing : t.notice.notFound;
    if (doc.status === 'error') return t.notice.unreadable;
    return null;
  });

  /** A passing message (a recent that is gone, a link that failed); it takes the place of the document's notice. */
  let flash = $state<string | null>(null);
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  const FLASH_MS = 6000;

  function say(message: string): void {
    flash = message;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => (flash = null), FLASH_MS);
  }

  /** The heading a followed link asked for; the reader scrolls to it once the document is in the page. */
  let anchorRequest = $state<{ path: string; id: string } | null>(null);

  /** True while Markdown files are dragged over the window. */
  let dragging = $state(false);

  const title = $derived(doc.path ? baseName(doc.path) : t.app.name);

  const fail = (what: string) => (error: unknown) => console.error(`hero.md: could not ${what}`, error);

  function remember(item: Recent): void {
    prefs.update((current) => ({ recents: addRecent(current.recents, item) })).catch(fail('store the recent list'));
  }

  async function openFile(path: string, origin: OpenOrigin = 'external'): Promise<void> {
    if (doc.path?.toLowerCase() !== path.toLowerCase()) {
      // The outline belongs to the document on screen; the next one brings its own.
      headings = [];
      activeHeading = null;
    }
    await doc.open(path);
    if (doc.path !== path || doc.status !== 'ready') return;
    remember({ path, kind: 'file' });
    sidebar.documentOpened(path, origin);
  }

  /**
   * Runs a change to the sidebar that the user asked for. When it appears, the
   * keyboard goes to it; when it goes away, back to the document.
   */
  function changeSidebar(change: () => void): void {
    const was = sidebar.visible;
    change();
    if (sidebar.visible && !was) tick().then(() => sidebarView?.focus());
    else if (!sidebar.visible && was) reader?.focus();
  }

  function openFolder(path: string): void {
    changeSidebar(() => sidebar.openFolder(path));
    remember({ path, kind: 'folder' });
  }

  /**
   * A click outside an unpinned sidebar closes it. Once the click has done its
   * own focusing, the keyboard goes to the reader if it was left nowhere (the
   * focused element was in the sidebar, or the click landed on plain text).
   */
  function dismissFromOutside(): void {
    sidebar.dismiss();
    setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body) reader?.focus();
    });
  }

  function openFromTree(path: string): void {
    openFile(path, 'tree').catch(fail('open a file from the tree'));
  }

  function showHeading(id: string): void {
    if (doc.path) anchorRequest = { path: doc.path, id };
  }

  function chooseFile(): void {
    pickFile()
      .then((path) => (path ? openFile(path) : undefined))
      .catch(fail('open a file'));
  }

  function chooseFolder(): void {
    pickFolder()
      .then((path) => path && openFolder(path))
      .catch(fail('open a folder'));
  }

  /** Whether a recent file or folder is still there; an unreadable one counts as there, so that opening it says why. */
  async function stillExists(item: Recent): Promise<boolean> {
    try {
      if (item.kind === 'file') await fs.read(item.path);
      else await fs.listTree(item.path);
      return true;
    } catch (error) {
      return !(isFsError(error) && error.kind === 'notFound');
    }
  }

  async function openRecentItem(item: Recent): Promise<void> {
    if (!(await stillExists(item))) {
      await prefs.update((current) => ({ recents: removeRecent(current.recents, item.path) }));
      say(t.notice.recentGone);
    } else if (item.kind === 'file') await openFile(item.path);
    else openFolder(item.path);
  }

  function openRecent(item: Recent): void {
    openRecentItem(item).catch(fail('open a recent item'));
  }

  async function openMarkdown(path: string, anchor?: string): Promise<void> {
    if (doc.path?.toLowerCase() !== path.toLowerCase()) await openFile(path);
    if (anchor && doc.path) anchorRequest = { path: doc.path, id: anchor };
  }

  async function followLink(target: Exclude<LinkTarget, { kind: 'anchor' | 'blocked' }>): Promise<void> {
    if (target.kind === 'external') await openExternal(target.url);
    else if (target.kind === 'markdown') await openMarkdown(target.path, target.anchor);
    else if (opensDirectly(target.path)) await openPathDefault(target.path);
    else await revealInFolder(target.path);
  }

  function onLink(target: Exclude<LinkTarget, { kind: 'anchor' | 'blocked' }>): void {
    followLink(target).catch((error) => {
      fail('follow a link')(error);
      say(t.notice.linkTargetFailed);
    });
  }

  /** Markdown files go to this window (the first) and to windows of their own (the rest); anything else is ignored. */
  function dropFiles(paths: string[]): void {
    const [first, ...others] = paths.filter(isMarkdownPath);
    if (first) openFile(first).catch(fail('open a dropped file'));
    for (const path of others) openWindow(path).catch(fail('open a dropped file'));
  }

  function chooseEditor(): void {
    pickEditor()
      .then((path) => (path ? prefs.update({ editorPath: path }) : undefined))
      .catch(fail('choose the editor'));
  }

  function setTheme(choice: ThemeChoice): void {
    theme.set(choice);
  }

  function onKeydown(event: KeyboardEvent): void {
    // An open dialog (About) handles its own Esc.
    const dialogOpen = document.querySelector('dialog[open]') !== null;
    if (event.key === 'Escape' && !event.defaultPrevented && !dialogOpen && !sidebar.pinned && sidebar.open) {
      event.preventDefault();
      changeSidebar(() => sidebar.dismiss());
      return;
    }
    if (!event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
    if (event.shiftKey && event.code === 'KeyL') {
      event.preventDefault();
      changeSidebar(() => sidebar.toggle());
    } else if (!event.shiftKey && event.code === 'KeyO') {
      event.preventDefault();
      chooseFile();
    } else if (event.shiftKey && event.code === 'KeyT') {
      event.preventDefault();
      theme.set(theme.resolved === 'dark' ? 'light' : 'dark');
    }
  }

  // The taskbar shows the document's name too.
  $effect(() => {
    appWindow.setTitle(doc.path ? `${title} - ${t.app.name}` : t.app.name).catch(fail('name the window'));
  });

  // Where the page has not painted yet (while resizing), the window shows the theme's ground.
  $effect(() => {
    void theme.resolved;
    const ground = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (ground) appWindow.setBackground(ground).catch(fail('paint the window'));
  });

  onMount(() => {
    const unbind = theme.bind(prefs);
    prefs
      .load()
      .catch(fail('read the preferences'))
      .finally(() => (prefsRead = true));
    initialDocument()
      .then((path) => (path ? openFile(path) : undefined))
      .catch(fail('open the initial document'))
      .finally(() => (starting = false));
    const unlisten = onFileDrop({
      hover: (paths) => (dragging = paths?.some(isMarkdownPath) ?? false),
      drop: dropFiles,
    });
    return () => {
      unbind();
      sidebar.dispose();
      clearTimeout(flashTimer);
      unlisten.then((stop) => stop()).catch(fail('stop listening for dropped files'));
    };
  });
</script>

<svelte:window onkeydown={onKeydown} />

<div class="window">
  <TitleBar
    {title}
    tooltip={doc.path ?? undefined}
    sidebarOpen={sidebar.visible}
    onToggleSidebar={() => changeSidebar(() => sidebar.toggle())}
  >
    {#snippet menu()}
      <AppMenu
        recents={prefs.value.recents}
        themeChoice={theme.choice}
        editorPath={prefs.value.editorPath}
        onOpenFile={chooseFile}
        onOpenFolder={chooseFolder}
        onOpenRecent={openRecent}
        onTheme={setTheme}
        onChooseEditor={chooseEditor}
      />
    {/snippet}
  </TitleBar>
  {#if flash ?? notice}
    <Notice message={flash ?? notice ?? ''} />
  {/if}
  {#if dragging}
    <DropHint />
  {/if}
  <div class="body">
    {#if prefsRead && sidebar.visible}
      <Sidebar
        bind:this={sidebarView}
        {sidebar}
        docPath={doc.path}
        {headings}
        {activeHeading}
        onOpenFile={openFromTree}
        onOpenFolder={chooseFolder}
        onHeading={showHeading}
        onTogglePin={() => changeSidebar(() => sidebar.togglePin())}
        onDismiss={dismissFromOutside}
      />
    {/if}
    <div class="view">
      {#if !prefsRead}
        <!-- Nothing yet: see prefsRead. -->
      {:else if doc.path}
        <ReaderView
          bind:this={reader}
          source={doc.source}
          docPath={doc.path}
          {resolveAsset}
          {onLink}
          targetAnchor={anchorRequest}
          onHeadings={(list) => (headings = list)}
          onActiveHeading={(id) => (activeHeading = id)}
        />
      {:else if doc.status === 'empty' && !starting}
        <EmptyState
          recents={prefs.value.recents}
          onOpenFile={chooseFile}
          onOpenFolder={chooseFolder}
          onOpenRecent={openRecent}
        />
      {/if}
    </div>
  </div>
</div>

<style>
  :global(html, body) {
    height: 100%;
    margin: 0;
  }

  :global(#app) {
    height: 100%;
  }

  .window {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  /* The sidebar and the text side by side; an unpinned sidebar lies over the text instead. */
  .body {
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
  }

  .view {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }
</style>
