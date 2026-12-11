/**
 * The document of a window: which file, its text, and how it stands on disk.
 * Views (the reader now, an editor later) only receive the text from here.
 */
import { isFsError, type FileSystem, type FsError } from '../platform/fs';

export type DocStatus = 'empty' | 'loading' | 'ready' | 'missing' | 'error';

/** Pauses before each new attempt of a reload that failed with an I/O error. */
const RELOAD_RETRY_MS = [150, 400];

export interface DocumentState {
  readonly path: string | null;
  readonly source: string;
  readonly status: DocStatus;
  readonly error: string | null;
  /** What kind of failure `error` is, as the shell reports it (null: no error, or not one of the shell's). */
  readonly errorKind: FsError['kind'] | null;
  /** Reads the file, watches it, and tells the shell this window shows it. */
  open(path: string): Promise<void>;
  close(): void;
}

/**
 * `notifyShell` is told which document the window shows (null: none), so that
 * opening that file again brings this window forward.
 */
export function createDocument(
  fs: FileSystem,
  notifyShell?: (path: string | null) => unknown,
): DocumentState {
  let path = $state<string | null>(null);
  let source = $state('');
  let status = $state<DocStatus>('empty');
  let error = $state<string | null>(null);
  let errorKind = $state<FsError['kind'] | null>(null);

  /** Incremented by every open and close: work started for an older one is dropped. */
  let generation = 0;
  /** Incremented by every read: only the latest read of a document is applied. */
  let readCount = 0;
  let stopWatching: (() => void) | null = null;

  const unwatch = () => {
    stopWatching?.();
    stopWatching = null;
  };

  const tell = (value: string | null) => {
    // The window works without the registry; a failed notice changes nothing here.
    void Promise.resolve(notifyShell?.(value)).catch(() => {});
  };

  /**
   * Reads the current file and applies the result, unless a newer read or open
   * came first. A reload that fails with an I/O error (an editor or a virus
   * scanner may still hold the file) tries again a little later before it
   * settles on the error.
   */
  async function load(gen: number, target: string, keepContent: boolean): Promise<void> {
    const read = ++readCount;
    const current = () => gen === generation && read === readCount;
    const retries = keepContent ? [...RELOAD_RETRY_MS] : [];
    for (;;) {
      try {
        const file = await fs.read(target);
        if (!current()) return;
        source = file.text;
        status = 'ready';
        error = null;
        errorKind = null;
        return;
      } catch (e) {
        if (!current()) return;
        const wait = isFsError(e) && e.kind === 'io' ? retries.shift() : undefined;
        if (wait !== undefined) {
          await new Promise((resolve) => setTimeout(resolve, wait));
          if (!current()) return;
          continue;
        }
        if (isFsError(e) && e.kind === 'notFound') {
          // Moved or deleted: whatever was on screen stays there.
          status = 'missing';
          error = null;
          errorKind = null;
        } else {
          status = 'error';
          error = isFsError(e) ? e.message : String(e);
          errorKind = isFsError(e) ? e.kind : null;
          if (!keepContent) source = '';
        }
        return;
      }
    }
  }

  async function open(target: string): Promise<void> {
    const gen = ++generation;
    unwatch();
    path = target;
    source = '';
    status = 'loading';
    error = null;
    errorKind = null;

    // Watching starts before the first read, so a change in between is not lost.
    const watching = fs
      .watchDocument(target, (kind) => {
        if (gen !== generation) return;
        if (kind === 'removed') {
          readCount++; // a reload still under way would bring back a stale state
          status = 'missing';
        } else {
          void load(gen, target, true);
        }
      })
      .then(
        (stop) => {
          if (gen === generation) stopWatching = stop;
          else stop();
        },
        // Without a watcher the document is still readable; it just does not reload.
        () => {},
      );

    await load(gen, target, false);
    await watching;
    if (gen === generation) tell(target);
  }

  function close(): void {
    generation++;
    unwatch();
    path = null;
    source = '';
    status = 'empty';
    error = null;
    errorKind = null;
    tell(null);
  }

  return {
    get path() {
      return path;
    },
    get source() {
      return source;
    },
    get status() {
      return status;
    },
    get error() {
      return error;
    },
    get errorKind() {
      return errorKind;
    },
    open,
    close,
  };
}
