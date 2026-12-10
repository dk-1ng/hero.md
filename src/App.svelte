<script lang="ts">
  import { onMount } from 'svelte';
  import Notice from './lib/chrome/Notice.svelte';
  import { createDocument } from './lib/document/document.svelte';
  import { t } from './lib/i18n';
  import { fs, resolvePath } from './lib/platform/fs';
  import { initialDocument, setWindowDocument } from './lib/platform/shell';
  import ReaderView from './lib/reader/ReaderView.svelte';

  const doc = createDocument(fs, setWindowDocument);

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

  onMount(() => {
    void initialDocument()
      .then((path) => (path ? doc.open(path) : undefined))
      .catch((error) => console.error('hero.md: could not open the initial document', error));
  });
</script>

<div class="window">
  {#if notice}
    <Notice message={notice} />
  {/if}
  {#if doc.path}
    <ReaderView source={doc.source} docPath={doc.path} {resolveAsset} />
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
