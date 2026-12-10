/** Runs the Markdown half of the pipeline off the main thread. */
import { parseMarkdown, type ParsedMarkdown } from './parse';

export type ParseRequest = { id: number; source: string };
export type ParseResponse = { id: number; parsed: ParsedMarkdown } | { id: number; error: string };

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<ParseRequest>) => void) | null;
  postMessage(message: ParseResponse): void;
};

scope.onmessage = ({ data: { id, source } }) => {
  try {
    scope.postMessage({ id, parsed: parseMarkdown(source) });
  } catch (error) {
    scope.postMessage({ id, error: String(error) });
  }
};
