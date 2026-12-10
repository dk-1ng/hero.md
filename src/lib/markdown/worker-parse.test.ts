import { afterEach, describe, expect, test, vi } from 'vitest';
import { parseMarkdown } from './parse';
import { createWorkerParser } from './worker-parse';

/** Stands in for the browser's Worker: answers like parse.worker.ts, or fails to start. */
class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  static broken = false;
  received: unknown[] = [];

  constructor(
    public url: URL | string,
    public options?: WorkerOptions,
  ) {
    super();
    FakeWorker.instances.push(this);
    if (FakeWorker.broken) {
      queueMicrotask(() => this.dispatchEvent(new Event('error')));
    }
  }

  postMessage(message: { id: number; source: string }): void {
    this.received.push(message);
    if (FakeWorker.broken) return;
    setTimeout(() => {
      const data = { id: message.id, parsed: parseMarkdown(message.source) };
      this.dispatchEvent(new MessageEvent('message', { data }));
    }, 0);
  }

  terminate(): void {}
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeWorker.instances = [];
  FakeWorker.broken = false;
});

describe('createWorkerParser', () => {
  test('parses in a module worker and matches answers to requests', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const parse = createWorkerParser();
    const [a, b] = await Promise.all([parse('*a*'), parse('**b**')]);
    expect(FakeWorker.instances).toHaveLength(1);
    expect(FakeWorker.instances[0].options).toEqual({ type: 'module' });
    expect(a.chunks.join('')).toContain('<em>a</em>');
    expect(b.chunks.join('')).toContain('<strong>b</strong>');
  });

  test('without workers, parses here', async () => {
    vi.stubGlobal('Worker', undefined);
    const parsed = await createWorkerParser()('*here*');
    expect(parsed.chunks.join('')).toContain('<em>here</em>');
  });

  test('a worker that fails to start falls back to parsing here', async () => {
    FakeWorker.broken = true;
    vi.stubGlobal('Worker', FakeWorker);
    const parse = createWorkerParser();
    const parsed = await parse('*fallback*');
    expect(parsed.chunks.join('')).toContain('<em>fallback</em>');
    // Later requests do not wait on the broken worker either.
    expect((await parse('`x`')).chunks.join('')).toContain('<code>x</code>');
  });
});
