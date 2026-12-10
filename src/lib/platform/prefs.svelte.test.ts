import { flushSync } from 'svelte';
import { expect, test } from 'vitest';
import { createPrefs, type PrefsBackend } from './prefs';

function memoryBackend(): PrefsBackend {
  const data: Record<string, unknown> = {};
  const listeners = new Set<(key: string, value: unknown) => void>();
  return {
    read: async () => ({ ...data }),
    write: async (entries) => {
      for (const [key, value] of Object.entries(entries)) {
        data[key] = value;
        for (const listener of listeners) listener(key, value);
      }
    },
    watch: async (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

test('value is reactive', async () => {
  const prefs = createPrefs(memoryBackend);
  const seen: string[] = [];
  const stop = $effect.root(() => {
    $effect(() => {
      seen.push(`${prefs.loaded}:${prefs.value.theme}`);
    });
  });
  flushSync();
  await prefs.load();
  flushSync();
  await prefs.update({ theme: 'dark' });
  flushSync();
  stop();
  expect(seen).toEqual(['false:system', 'true:system', 'true:dark']);
});
