import type { PlotConfig } from 'oakscriptjs';
import type { IndicatorEntry } from '../replay/catalogue';
import type { Candle } from '../replay/engine';
import { languageOf, isLanguage } from './languages';
import type { CodeEvent, CodeInput, CodeLine, CodeResult, CodeSource, CodeTrade, LanguageId } from './types';

/**
 * Code of the user as a part of an indicator. It is used like any indicator of the list: its lines and signals can be
 * in rules, beside other indicators. What it gives is kept with it, so that the app knows it without running the code.
 */
export interface PartCode {
  language: LanguageId;
  text: string;
  name: string;
  isStrategy: boolean;
  lines: Pick<CodeLine, 'id' | 'title' | 'color' | 'style' | 'width' | 'onPrice' | 'isHidden' | 'shift'>[];
  events: Pick<CodeEvent, 'id' | 'title' | 'side'>[];
  inputs: CodeInput[];
  notes: string[];
  repaints: boolean;
}

/** The line or event of a fresh run that is this saved one. Code can leave out what has no value on some candles. */
export const sameIn = <T extends { title: string; side?: CodeEvent['side'] }>(list: T[], all: { title: string; side?: CodeEvent['side'] }[], like: { title: string; side?: CodeEvent['side'] }): T | undefined => {
  const isLike = (x: { title: string; side?: CodeEvent['side'] }) => x.title === like.title && x.side === like.side;
  const k = all.filter(isLike).indexOf(like);
  return list.filter(isLike)[Math.max(0, k)];
};

/** Stands for the drawings of a script that has no lines or signals */
export const DRAWN_ONLY = 'drawn';

const SENTENCES: Record<'buy' | 'sell' | 'close-buy' | 'close-sell', string> = { buy: 'Opens a buy', sell: 'Opens a sell', 'close-buy': 'Closes a buy', 'close-sell': 'Closes a sell' };

/** The signals of code. Those of a strategy are the trades that it opens and closes. */
export const eventsIn = (result: CodeResult, candles: Candle[]): CodeEvent[] => {
  if (!result.isStrategy) return result.events;
  // A trade at the opening price was known one candle before. An order that waited at a price is only a signal once price came there.
  const opensAt = (t: CodeTrade) => (Math.abs(t.entry - (candles[t.entryAt]?.open ?? t.entry)) < 1e-9 * t.entry ? t.entryAt - 1 : t.entryAt);
  const at = (isLong: boolean, isExit: boolean) => [...new Set(result.trades.filter(t => t.isLong === isLong && !(isExit && t.why === 'end')).map(t => (isExit ? (t.isAtOpen ? t.exitAt - 1 : t.exitAt) : opensAt(t))))].filter(i => i >= 0 && i < candles.length).sort((a, b) => a - b);
  const own = (['buy', 'sell', 'close-buy', 'close-sell'] as const).map(side => ({ id: side, title: SENTENCES[side], side, at: at(/buy/.test(side), /^close/.test(side)) }));
  return [...own, ...result.events.filter(e => e.side === null)];
};

const SAYS: Record<'buy' | 'sell', RegExp> = { buy: /\b(?:buy|long|bull)/i, sell: /\b(?:sell|short|bear)/i };
/** Keeps what the app has to know of code that was run. */
export const partCode = ({ language, text }: Pick<CodeSource, 'language' | 'text'>, result: CodeResult, candles: Candle[], name: string): PartCode => {
  const found = eventsIn(result, candles);
  // A script that only marks what it finds says nothing of a side that it did not find on these candles
  const missing = (language === 'python' || language === 'javascript') && !result.isStrategy && found.some(e => e.side === 'buy' || e.side === 'sell')
    ? (['buy', 'sell'] as const).filter(side => !found.some(e => e.side === side) && SAYS[side].test(text)).map(side => ({ title: side === 'buy' ? 'Buy' : 'Sell', side })) : [];
  const sided = { buy: 0, sell: 0, 'close-buy': 0, 'close-sell': 0 };
  const ends = { buy: ['signal', 'up'], sell: ['signal', 'down'], 'close-buy': ['close', 'up'], 'close-sell': ['close', 'down'] };
  let other = 0;
  const lines = result.lines.map(({ id, title, color, style, width, onPrice, isHidden, shift }) => ({ id, title, color, style, width, onPrice, isHidden, shift }));
  // Some scripts only draw boxes and labels
  if (lines.length + found.length === 0) lines.push({ id: DRAWN_ONLY, title: 'Its drawings', color: '#94a3b8', style: 'line', width: 1, onPrice: result.onPrice, isHidden: true, shift: 0 });
  return {
    language, text, name, isStrategy: result.isStrategy, inputs: result.inputs, notes: result.notes, repaints: result.repaints === true,
    lines,
    // The names of the two sides of a signal differ by their end, as with the other indicators
    events: [...found, ...missing].map(({ title, side }) => ({ title, side, id: side ? `${ends[side][0]}${++sided[side]}-${ends[side][1]}` : `mark${++other}` })),
  };
};

const hash = (text: string) => {
  let [a, b] = [5381, 52711];
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
};
export const codeId = (code: PartCode) => `code-${hash(JSON.stringify([code.language, code.text, code.name, code.lines, code.events]))}`;
export const isCodeId = (id: string) => id.startsWith('code-');

const TYPES: Record<CodeInput['kind'], string> = { int: 'int', float: 'float', bool: 'bool', text: 'string', choice: 'string', color: 'color', source: 'source' };
/** The code as an entry of the list of indicators, which is how the rest of the app sees it. */
export const codeEntry = (code: PartCode): IndicatorEntry => {
  const inputConfig = code.inputs.map(i => ({ id: i.id, type: TYPES[i.kind], title: i.title, defval: i.value, options: i.options, min: i.min, max: i.max }));
  const overlay = code.lines.every(l => l.onPrice || (l.isHidden && l.id !== DRAWN_ONLY));
  // Where a line has no value, TradingView draws on to the next one. The others leave a gap.
  const isBroken = code.language !== 'pine';
  const plotConfig = code.lines.map((l): PlotConfig => ({ id: l.id, title: l.title, color: l.color, style: isBroken && (l.style === 'line' || l.style === 'stepline') ? `${l.style}br` : l.style, lineWidth: l.width, offset: l.shift || undefined, display: l.isHidden ? 'none' : 'all' }));
  return {
    id: codeId(code), name: code.name, shortName: code.name, description: `Your own code in ${languageOf(code.language).short}.`, category: 'Your code', group: 'custom', overlay,
    metadata: { title: code.name, shortTitle: code.name, overlay }, inputConfig, defaultInputs: Object.fromEntries(code.inputs.map(i => [i.id, i.value])), plotConfig, hlineConfig: [], fillConfig: [],
    events: code.events.map(({ id, title }) => ({ id, title })),
  } as unknown as IndicatorEntry;
};

const isText = (v: unknown): v is string => typeof v === 'string';
/** Saved code can come from a backup or another version of the app. */
export const cleanCode = (saved: Partial<PartCode> | undefined): PartCode | null => {
  if (!saved || !isLanguage(saved.language) || !isText(saved.text) || !Array.isArray(saved.lines) || !Array.isArray(saved.events)) return null;
  const known = <T extends { id: string; title: string }>(list: T[]) => list.filter(x => x && isText(x.id) && /^[\w-]+$/.test(x.id) && isText(x.title));
  return {
    language: saved.language, text: saved.text, name: isText(saved.name) ? saved.name : 'My code', isStrategy: saved.isStrategy === true, lines: known(saved.lines), events: known(saved.events),
    inputs: known(Array.isArray(saved.inputs) ? saved.inputs : []).filter(i => i.kind in TYPES), notes: Array.isArray(saved.notes) ? saved.notes.filter(isText) : [], repaints: saved.repaints === true,
  };
};
