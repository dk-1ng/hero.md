<script lang="ts">
  import { onMount } from 'svelte';
  import AppMenu from './lib/chrome/AppMenu.svelte';
  import EmptyState from './lib/chrome/EmptyState.svelte';
  import Notice from './lib/chrome/Notice.svelte';
  import TitleBar from './lib/chrome/TitleBar.svelte';
  import { createDocument } from './lib/document/document.svelte';
  import { t } from './lib/i18n';
  import { baseName, fs, resolvePath } from './lib/platform/fs';
  import { addRecent, prefs, type Recent } from './lib/platform/prefs';
  import {
    appWindow,
    initialDocument,
    pickEditor,
    pickFile,
    pickFolder,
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

  function openRecent(item: Recent): void {
    if (item.kind === 'file') openFile(item.path).catch(fail('open a recent file'));
    else remember(item);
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
    return unbind;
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
  {#if notice}
    <Notice message={notice} />
  {/if}
  {#if doc.path}
    <ReaderView source={doc.source} docPath={doc.path} {resolveAsset} />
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
    display: flex;
    flex-direction: column;
    height: 100%;
  }
</style>
