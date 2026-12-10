<script lang="ts">
  import { onMount } from 'svelte';
  import AppMenu from './lib/chrome/AppMenu.svelte';
  import EmptyState from './lib/chrome/EmptyState.svelte';
  import Notice from './lib/chrome/Notice.svelte';
  import TitleBar from './lib/chrome/TitleBar.svelte';
  import DropHint from './lib/chrome/DropHint.svelte';
  import { createDocument } from './lib/document/document.svelte';
  import { isMarkdownPath, opensDirectly, type LinkTarget } from './lib/document/links';
  import { t } from './lib/i18n';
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
  import { theme, type ThemeChoice } from './lib/theme/theme.svelte';

  const doc = createDocument(fs, setWindowDocument);

  /** True until the window knows whether it was opened with a document. */
  let starting = $state(true);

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

  async function openFile(path: string): Promise<void> {
    await doc.open(path);
    if (doc.path === path && doc.status === 'ready') remember({ path, kind: 'file' });
  }

  function chooseFile(): void {
    pickFile()
      .then((path) => (path ? openFile(path) : undefined))
      .catch(fail('open a file'));
  }

  function chooseFolder(): void {
    // The sidebar makes the folder the tree's root; for now it joins the recent list.
    pickFolder()
      .then((path) => path && remember({ path, kind: 'folder' }))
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
    else remember(item);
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
    if (!event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
    if (!event.shiftKey && event.code === 'KeyO') {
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
    prefs.load().catch(fail('read the preferences'));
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
      clearTimeout(flashTimer);
      unlisten.then((stop) => stop()).catch(fail('stop listening for dropped files'));
    };
  });
</script>

<svelte:window onkeydown={onKeydown} />

<div class="window">
  <TitleBar {title} tooltip={doc.path ?? undefined}>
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
  {#if doc.path}
    <ReaderView source={doc.source} docPath={doc.path} {resolveAsset} {onLink} targetAnchor={anchorRequest} />
  {:else if doc.status === 'empty' && !starting}
    <EmptyState
      recents={prefs.value.recents}
      onOpenFile={chooseFile}
      onOpenFolder={chooseFolder}
      onOpenRecent={openRecent}
    />
  {/if}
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
</style>
