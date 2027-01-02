import { runMql } from './clike/mql';
import { runSharp } from './clike/sharp';
import { runAfl, runMetaStock } from './formula/afl';
import { runEasyLanguage } from './formula/easylanguage';
import { runProBuilder } from './formula/probuilder';
import { runThinkscript } from './formula/thinkscript';
import { runPine } from './pine/engine';
import { CodeError, type CodeResult, type LanguageId, type RunInput } from './types';

export type ReadLanguage = Exclude<LanguageId, 'python' | 'javascript'>;

/** The languages that the app reads itself, step by step. Nothing in them can do more than the steps that are written here. */
const READERS: Record<ReadLanguage, (input: RunInput) => CodeResult> = {
  pine: runPine, mql4: input => runMql(input, false), mql5: input => runMql(input, true), ninjascript: input => runSharp(input, 'ninjascript'), ctrader: input => runSharp(input, 'ctrader'),
  thinkscript: runThinkscript, easylanguage: runEasyLanguage, afl: runAfl, metastock: runMetaStock, probuilder: runProBuilder,
};
export const readCode = (language: ReadLanguage, input: RunInput): CodeResult => {
  try {
    return READERS[language](input);
  } catch (e) {
    // Such as thousands of brackets in each other
    if (e instanceof RangeError && /call stack/i.test(e.message)) throw new CodeError('This code calls itself too many times.', 'failed');
    throw e;
  }
};
