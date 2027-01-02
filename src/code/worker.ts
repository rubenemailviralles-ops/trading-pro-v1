import { readCode, type ReadLanguage } from './read';
import { CodeError, type RunInput } from './types';

/** Runs code beside the app, so that the screen keeps moving and code that never ends can be stopped. */
self.onmessage = ({ data }: MessageEvent<{ id: number; language: ReadLanguage; input: RunInput }>) => {
  const { id, language, input } = data;
  try {
    self.postMessage({ id, result: readCode(language, input) });
  } catch (e) {
    self.postMessage({ id, error: e instanceof CodeError ? { message: e.message, kind: e.kind, line: e.line } : { message: String((e as Error)?.message ?? e), kind: 'failed', isOurs: true } });
  }
};
