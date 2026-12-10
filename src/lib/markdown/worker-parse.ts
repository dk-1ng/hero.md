import type { ParsedMarkdown } from './parse';
import type { ParseRequest, ParseResponse } from './parse.worker';

type Pending = {
  source: string;
  resolve: (parsed: ParsedMarkdown) => void;
  reject: (error: Error) => void;
};

const parseHere = async (source: string) => (await import('./parse')).parseMarkdown(source);

/**
 * A `parse` function for `renderMarkdown` that runs the Markdown half in a
 * worker, so that a long document does not hold the window while markdown-it
 * reads it. The worker starts on first use. Where workers are not available,
 * or the worker cannot start, parsing happens here instead.
 */
export function createWorkerParser(): (source: string) => Promise<ParsedMarkdown> {
  let worker: Worker | null = null;
  let broken = typeof Worker !== 'function';
  let nextId = 0;
  const pending = new Map<number, Pending>();

  const fail = () => {
    broken = true;
    worker?.terminate();
    worker = null;
    // Whatever was waiting on the worker is answered here instead.
    for (const { source, resolve, reject } of pending.values()) {
      parseHere(source).then(resolve, reject);
    }
    pending.clear();
  };

  const start = (): Worker => {
    const created = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
    created.addEventListener('message', ({ data }: MessageEvent<ParseResponse>) => {
      const waiting = pending.get(data.id);
      if (!waiting) return;
      pending.delete(data.id);
      if ('parsed' in data) waiting.resolve(data.parsed);
      else waiting.reject(new Error(data.error));
    });
    created.addEventListener('error', fail);
    created.addEventListener('messageerror', fail);
    return created;
  };

  return (source) => {
    if (!broken && !worker) {
      try {
        worker = start();
      } catch {
        broken = true;
      }
    }
    if (broken || !worker) return parseHere(source);
    const id = ++nextId;
    const active = worker;
    return new Promise<ParsedMarkdown>((resolve, reject) => {
      pending.set(id, { source, resolve, reject });
      active.postMessage({ id, source } satisfies ParseRequest);
    });
  };
}
