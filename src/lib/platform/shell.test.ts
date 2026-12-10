import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { initialDocument, setWindowDocument } from './shell';

afterEach(() => clearMocks());

function record(answer: unknown = null) {
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    return answer;
  });
  return calls;
}

test('initialDocument asks the shell for the path the window was opened with', async () => {
  const calls = record('C:\\a.md');
  expect(await initialDocument()).toBe('C:\\a.md');
  expect(calls.map((c) => c.cmd)).toEqual(['initial_document']);
});

test('initialDocument is null for a window opened without a file', async () => {
  record(null);
  expect(await initialDocument()).toBeNull();
});

test('setWindowDocument sends the path, or null', async () => {
  const calls = record();
  await setWindowDocument('C:\\a.md');
  await setWindowDocument(null);
  expect(calls).toEqual([
    { cmd: 'set_window_document', args: { path: 'C:\\a.md' } },
    { cmd: 'set_window_document', args: { path: null } },
  ]);
});
