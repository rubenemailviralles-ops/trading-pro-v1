import type { Candle } from '../replay/engine';
import { languageOf } from './languages';
import { keepsToPrice } from './pine/engine';
import type { ReadLanguage } from './read';
import { bare,
  CodeEnv, CodeError, CodeEvent, CodeInput, CodeLine, CodeResult, CodeSource, CodeTrade, ExitWhy, LanguageId, LineStyle, RunInput,
} from './types';

const TOO_LONG = 'This code takes too long on these candles. Look for a loop that never ends, or use fewer candles.';
const MOST_TEXT = 300_000;
const MOST_LINES = 60;

// --- The languages that the app reads itself ------------------------------------

let worker: Worker | null = null;
let last = 0;
const waiting = new Map<number, { resolve: (r: CodeResult) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

const stopWorker = (error: Error) => {
  worker?.terminate();
  worker = null;
  const all = [...waiting.values()];
  waiting.clear();
  all.forEach(({ reject, timer }) => { clearTimeout(timer); reject(error); });
};
const startWorker = () => {
  const made = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  made.onmessage = ({ data }) => {
    const job = waiting.get(data.id);
    if (!job) return;
    waiting.delete(data.id);
    clearTimeout(job.timer);
    if (data.result) { job.resolve(data.result); return; }
    if (data.error.isOurs) console.error('The code reader failed', data.error.message);
    job.reject(data.error.isOurs ? oursError() : new CodeError(data.error.message, data.error.kind, data.error.line));
  };
  made.onerror = () => stopWorker(new CodeError('The code reader could not be loaded. Check your connection and try again.', 'failed'));
  return made;
};
/** Something the app did not see coming. The code can be right. */
const oursError = () => new CodeError('The app could not run this code. It may use something that is not supported yet.', 'unsupported');

const readBeside = async (language: ReadLanguage, input: RunInput, ms: number): Promise<CodeResult> => {
  if (typeof Worker === 'undefined') {
    const { readCode } = await import('./read');
    return readCode(language, input);
  }
  worker ??= startWorker();
  return new Promise((resolve, reject) => {
    const id = ++last;
    waiting.set(id, { resolve, reject, timer: setTimeout(() => stopWorker(new CodeError(TOO_LONG, 'failed')), ms) });
    worker!.postMessage({ id, language, input });
  });
};

// --- JavaScript and Python, which run in the closed box --------------------------

/** Plain settings of a script, such as "length = 14" at the top or in a class. They have no form of their own in these languages. */
const SETTING: Record<'python' | 'javascript', RegExp> = {
  python: /^((?: {4}|\t)?)(?!_)([A-Za-z]\w*)([ \t]*(?::[ \t]*\w+[ \t]*)?=[ \t]*)(-?\d+(?:\.\d+)?|True|False)(?=[ \t]*(?:#.*)?\r?$)/,
  javascript: /^((?:const|let|var)[ \t]+)([A-Za-z_$][\w$]*)([ \t]*=[ \t]*)(-?\d+(?:\.\d+)?|true|false)(?=[ \t]*;?[ \t]*(?:\/\/.*)?\r?$)/,
};
const wordsOf = (name: string) => name.replace(/_/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').trim().replace(/^./, c => c.toUpperCase());

export const settingsIn = (language: 'python' | 'javascript', text: string, chosen: CodeSource['inputs']): { inputs: CodeInput[]; text: string } => {
  const inputs: CodeInput[] = [];
  const isPython = language === 'python';
  let isInClass = false;
  const made = text.split('\n').map(line => {
    if (/^\S/.test(line) && !line.startsWith('#')) isInClass = /^class\b/.test(line);
    return line.replace(SETTING[language], (whole, before: string, name: string, between: string, value: string) => {
      // What is indented elsewhere is a step of a function
      if (isPython && before && !isInClass) return whole;
      if (inputs.some(i => i.id === name)) return whole;
      const isSwitch = /^(?:true|false)$/i.test(value);
      const own = isSwitch ? /^true$/i.test(value) : Number(value);
      inputs.push({ id: name, title: wordsOf(name), kind: isSwitch ? 'bool' : /\./.test(value) ? 'float' : 'int', value: own });
      const next = chosen[name];
      if (next === undefined || next === own || typeof next !== typeof own || (typeof next === 'number' && !Number.isFinite(next))) return whole;
      return `${before}${name}${between}${isSwitch && isPython ? (next ? 'True' : 'False') : String(next)}`;
    });
  }).join('\n');
  return { inputs, text: made };
};

const STYLES: LineStyle[] = ['line', 'stepline', 'histogram', 'area', 'circles', 'columns', 'cross'];
const WHY: ExitWhy[] = ['stop', 'target', 'trail', 'signal', 'rule', 'end'];
const SIDES = ['buy', 'sell', 'close-buy', 'close-sell'];
const PALETTE = ['#3b82f6', '#f59e0b', '#a855f7', '#14b8a6', '#ec4899', '#84cc16', '#f97316', '#06b6d4'];
const NAMED: Record<string, string> = { b: '#3b82f6', blue: '#3b82f6', r: '#ef4444', red: '#ef4444', g: '#22c55e', green: '#22c55e', lime: '#84cc16', orange: '#f59e0b', purple: '#a855f7', m: '#ec4899', magenta: '#ec4899', fuchsia: '#ec4899', pink: '#ec4899', c: '#06b6d4', cyan: '#06b6d4', aqua: '#06b6d4', teal: '#14b8a6', y: '#eab308', yellow: '#eab308', gold: '#eab308', k: '#94a3b8', black: '#94a3b8', gray: '#94a3b8', grey: '#94a3b8', white: '#e2e8f0', w: '#e2e8f0' };
export const colorIn = (color: unknown, k: number): string => {
  const text = typeof color === 'string' ? color.trim().toLowerCase().replace(/^tab:/, '') : '';
  return /^#(?:[\da-f]{6}|[\da-f]{8})$/.test(text) ? text : /^#[\da-f]{3}$/.test(text) ? `#${[...text.slice(1)].map(c => c + c).join('')}` : NAMED[text] ?? PALETTE[k % PALETTE.length];
};
const textIn = (value: unknown, most = 60) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');
const listIn = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/** What comes out of the box is the work of the user's code, so nothing in it is taken for granted. */
export const checkBox = (made: string, candles: Candle[], inputs: CodeInput[]): CodeResult => {
  const raw = JSON.parse(made) as Record<string, any>;
  if (raw.error !== undefined) throw new CodeError(textIn(String(raw.error), 400) || 'This code stopped.', raw.kind === 'unsupported' ? 'unsupported' : raw.kind === 'wrong' ? 'wrong' : 'failed', Number.isInteger(raw.line) && raw.line > 0 ? raw.line : undefined);
  const count = candles.length;
  const close = candles.map(c => c.close);
  const isPlace = (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < count;
  const price = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  const lines = listIn(raw.lines).slice(0, MOST_LINES).map((l, k): CodeLine => {
    const values = Array.from({ length: count }, (_, i) => (typeof l?.values?.[i] === 'number' && Number.isFinite(l.values[i]) ? l.values[i] as number : NaN));
    return {
      id: `l${k}`, title: textIn(l?.title) || `Line ${k + 1}`, color: colorIn(l?.color, k), style: STYLES.includes(l?.style) ? l.style : 'line', width: Math.min(4, Math.max(1, Number(l?.width) || 1)),
      onPrice: typeof l?.overlay === 'boolean' ? l.overlay : typeof raw.isOverlay === 'boolean' ? raw.isOverlay : keepsToPrice(values, close), isHidden: false, shift: 0, values,
    };
  }).filter(l => l.values.some(Number.isFinite));
  const events = listIn(raw.events).slice(0, MOST_LINES).map((e, k): CodeEvent => ({ id: `e${k}`, title: textIn(e?.title) || 'Signal', side: SIDES.includes(e?.side) ? e.side : null, at: [...new Set(listIn(e?.at).filter(isPlace))].sort((a, b) => a - b) }));
  const trades = listIn(raw.trades).slice(0, 20_000).flatMap((t): CodeTrade[] => {
    const [entry, exit] = [price(t?.entry), price(t?.exit)];
    if (!isPlace(t?.entryAt) || !isPlace(t?.exitAt) || t.exitAt < t.entryAt || entry === null || exit === null) return [];
    const size = Math.abs(Number(t.size)) || 1;
    return [{
      isLong: t.isLong === true, entryAt: t.entryAt, entry, exitAt: t.exitAt, exit, why: WHY.includes(t.why) ? t.why : 'rule', isAtOpen: t.isAtOpen === true, stop: price(t.stop), target: price(t.target),
      stops: listIn(t.stops).filter(s => isPlace(s?.at) && price(s?.price) !== null).map(s => ({ at: s.at, price: s.price })), size, entrySize: Math.max(size, Math.abs(Number(t.entrySize)) || size),
    }];
  });
  return {
    title: textIn(raw.title), isStrategy: raw.isStrategy === true, onPrice: lines.length === 0 || lines.some(l => l.onPrice), inputs, lines,
    levels: listIn(raw.levels).slice(0, 20).flatMap(l => (typeof l?.price === 'number' && Number.isFinite(l.price) ? [{ price: l.price, title: textIn(l.title), color: colorIn(l.color || 'gray', 0) }] : [])),
    fills: [], events, trades, drawn: {}, notes: listIn(raw.notes).map(n => textIn(n, 300)).filter(Boolean).slice(0, 12),
  };
};

const runBoxed = async (language: 'python' | 'javascript', input: RunInput, ms: number): Promise<CodeResult> => {
  const { runInBox } = await import('./sandbox/box');
  const { inputs, text } = settingsIn(language, input.text, input.inputs);
  const { candles } = input;
  const data = Object.fromEntries((['time', 'open', 'high', 'low', 'close', 'volume'] as const).map(k => [k, candles.map(c => c[k])]));
  return checkBox(await runInBox(language, data, text, ms), candles, inputs);
};

// --- For the rest of the app -----------------------------------------------------

const mostMs = 30_000;
const done = new Map<string, Promise<CodeResult>>();

/** The same code on the same candles gives the same. A chart asks for it again with every change around it. */
const keyOf = ({ language, text, inputs }: CodeSource, candles: Candle[], env: CodeEnv) => {
  const end = candles[candles.length - 1];
  return [language, text, JSON.stringify(inputs), env.pair, env.seconds, env.isLive, candles.length, candles[0]?.time, end?.time, end?.open, end?.high, end?.low, end?.close, end?.volume].join('|');
};

export const runCode = (source: CodeSource, candles: Candle[], env: CodeEnv): Promise<CodeResult> => {
  const key = keyOf(source, candles, env);
  const known = done.get(key);
  if (known) { done.delete(key); done.set(key, known); return known; }
  const input: RunInput = { candles: candles.map(({ time, open, high, low, close, volume }) => ({ time, open, high, low, close, volume })), env, text: source.text.slice(0, MOST_TEXT), inputs: source.inputs };
  const work = (async () => {
    if (!source.text.trim()) throw new CodeError('Paste your code first.', 'wrong');
    if (source.text.length > MOST_TEXT) throw new CodeError('This code is too long for the app.', 'unsupported');
    if (candles.length < 2) throw new CodeError('There are not enough candles to run this code on.', 'failed');
    try {
      return source.language === 'python' || source.language === 'javascript' ? await runBoxed(source.language, input, mostMs) : await readBeside(source.language, input, mostMs);
    } catch (e) {
      if (e instanceof CodeError) throw e;
      console.error('The code could not be run', e);
      throw oursError();
    }
  })();
  done.set(key, work);
  work.catch(() => done.delete(key));
  if (done.size > 6) done.delete(done.keys().next().value!);
  return work;
};

/**
 * Runs code whose last candle has closed. A strategy says what it does on the candle after that, so it gets to see the
 * opening of one more: without it, its newest signal would only be known a candle too late.
 */
export const runClosed = async (source: CodeSource, candles: Candle[], env: CodeEnv): Promise<CodeResult> => {
  const end = candles[candles.length - 1];
  if (!end) return runCode(source, candles, env);
  const count = candles.length;
  const made = await runCode(source, [...candles, { time: end.time + env.seconds, open: end.close, high: end.close, low: end.close, close: end.close, volume: 0 }], env);
  return {
    ...made, lines: made.lines.map(l => ({ ...l, values: l.values.slice(0, count), colors: l.colors?.slice(0, count) })), fills: made.fills.map(f => ({ ...f, colors: f.colors?.slice(0, count) })),
    events: made.events.map(e => ({ ...e, at: e.at.filter(i => i < count) })),
  };
};

/** What the chart can tell to the code. */
export const envOf = (context: Record<string, unknown>, seconds: number): CodeEnv => {
  const pair = String(context.tickerid ?? 'BTC/USD');
  const tick = Number(context.mintick) || 0.01;
  return { pair, seconds, digits: Math.max(0, Math.round(-Math.log10(tick))), category: categoryOf(pair), isLive: context.lastBarConfirmed === false };
};
const CURRENCIES = /^(?:USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD|SEK|NOK|DKK|PLN|HUF|CZK|TRY|ZAR|MXN|SGD|HKD|CNH|CNY|INR|BRL|THB|ILS|RON)$/;
export const categoryOf = (pair: string): string => {
  const [base, quote] = pair.split('/');
  return !quote ? 'stocks' : /^X(?:AU|AG|PT|PD)$/.test(base) ? 'commodities' : CURRENCIES.test(base) && CURRENCIES.test(quote) ? 'forex' : 'crypto';
};

/** Reads code for the first time: what is in it, and whether it changes its past. */
export const checkCode = async (source: CodeSource, candles: Candle[], env: CodeEnv): Promise<CodeResult> => {
  const result = await runCode(source, candles, env);
  const { isWhole, saysPlace } = languageOf(source.language);
  const close = candles.map(c => c.close);
  const lines = result.lines.map(l => ({ ...l, onPrice: l.onPrice || (saysPlace && (result.onPrice || keepsToPrice(l.values, close))) }));
  const checked = { ...result, lines };
  if (!isWhole || candles.length < 60) return checked;
  // With fewer candles the past has to come out the same
  const cut = Math.floor(candles.length * 0.7);
  const before = await runCode(source, candles.slice(0, cut), env).catch(() => null);
  return before && changesPast(result, before, cut) ? { ...checked, repaints: true } : checked;
};

const named = <T extends { title: string }>(list: T[], like: T, k: number) => list.find(x => x.title === like.title) ?? list[k];
/** Whether what was there on these first candles is another thing once there are more. */
export const changesPast = (now: CodeResult, before: CodeResult, until: number): boolean => {
  const isOther = (a: number, b: number) => Number.isFinite(a) !== Number.isFinite(b) || Math.abs(a - b) > 1e-6 * Math.max(1e-9, Math.abs(a), Math.abs(b));
  const lines = now.lines.some((l, k) => {
    const was = named(before.lines, l, k);
    return was && l.shift === 0 && was.values.slice(0, until).some((v, i) => isOther(v, l.values[i]));
  });
  return lines || now.events.some((e, k) => {
    const was = before.events.find(x => x.title === e.title && x.side === e.side) ?? (before.events[k]?.side === e.side ? before.events[k] : undefined);
    const [a, b] = [e.at.filter(i => i < until), was?.at.filter(i => i < until) ?? []];
    return a.length !== b.length || a.some((at, i) => at !== b[i]);
  });
};
export type { LanguageId };
bare(NAMED);
