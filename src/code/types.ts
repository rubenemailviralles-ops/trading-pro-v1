import type { Candle } from '../replay/engine';

/** Running indicators and strategies that the user wrote for another platform. */

export type LanguageId = 'pine' | 'mql4' | 'mql5' | 'python' | 'javascript' | 'ninjascript' | 'ctrader' | 'thinkscript' | 'easylanguage' | 'afl' | 'probuilder' | 'metastock';

export interface CodeSource {
  language: LanguageId;
  text: string;
  /** Settings that differ from those in the code, by the id of the input */
  inputs: Record<string, InputValue>;
}

export type InputValue = number | string | boolean;
export interface CodeInput {
  id: string;
  title: string;
  kind: 'int' | 'float' | 'bool' | 'text' | 'choice' | 'color' | 'source';
  value: InputValue;
  options?: InputValue[];
  min?: number;
  max?: number;
}

export type LineStyle = 'line' | 'stepline' | 'histogram' | 'area' | 'circles' | 'columns' | 'cross';
export interface CodeLine {
  id: string;
  title: string;
  color: string;
  style: LineStyle;
  width: number;
  /** Belongs on the price, instead of in a part of its own */
  onPrice: boolean;
  isHidden: boolean;
  /** Candles that it is drawn to the right (or left) of where it is known */
  shift: number;
  values: number[];
  colors?: (string | null)[];
}

/** Something that the code marks or announces on some candles, such as a buy arrow. */
export interface CodeEvent {
  id: string;
  title: string;
  /** What it seems to mean, from its name and look */
  side: 'buy' | 'sell' | 'close-buy' | 'close-sell' | null;
  at: number[];
}

export type ExitWhy = 'stop' | 'target' | 'trail' | 'signal' | 'rule' | 'end';
/** A trade that the code opened and closed itself. Places are those of the candles. */
export interface CodeTrade {
  isLong: boolean;
  entryAt: number;
  entry: number;
  exitAt: number;
  exit: number;
  why: ExitWhy;
  /** At the open of the exit candle, instead of during or after it */
  isAtOpen: boolean;
  /** The first stop and target that it had, if any */
  stop: number | null;
  target: number | null;
  stops: { at: number; price: number }[];
  /** The size of this part, in the units of the code */
  size: number;
  /** The size of everything that was opened with this entry */
  entrySize: number;
}

/** What is drawn besides lines, in the shape that the chart's drawing code takes. */
export type Drawn = Pick<import('oakscriptjs').IndicatorResult, 'markers' | 'bgColors' | 'barColors' | 'labels' | 'lines' | 'boxes' | 'linefills' | 'polylines' | 'plotCandles'>;

export interface CodeResult {
  title: string;
  isStrategy: boolean;
  onPrice: boolean;
  inputs: CodeInput[];
  lines: CodeLine[];
  levels: { price: number; title: string; color: string }[];
  fills: { a: string; b: string; color: string; colors?: (string | null)[] }[];
  events: CodeEvent[];
  trades: CodeTrade[];
  drawn: Drawn;
  /** What the user should know: things left out or done another way */
  notes: string[];
  /** The longest candles that it asked for besides those of the chart, in seconds */
  longest?: number;
  /** It changes its past when new candles come */
  repaints?: boolean;
}

/** What the code can know about the chart. There is nothing of the user in it. */
export interface CodeEnv {
  pair: string;
  digits: number;
  seconds: number;
  category: string;
  /** The last candle is still forming */
  isLive: boolean;
}

/** `kind` says whose problem it is: wrong code, something this app does not have, or code that ran into trouble. */
export class CodeError extends Error {
  constructor(message: string, readonly kind: 'wrong' | 'unsupported' | 'failed' = 'wrong', readonly line?: number) {
    super(message);
  }
}
export const unsupported = (what: string, line?: number) => new CodeError(what, 'unsupported', line);

/** Ends code that never stops. */
export class Budget {
  private steps = 0;
  private readonly until: number;
  constructor(ms = 15_000) { this.until = Date.now() + ms; }
  step() {
    if ((++this.steps & 8191) === 0 && Date.now() > this.until) throw new CodeError('This code takes too long on these candles. Look for a loop that never ends, or use fewer candles.', 'failed');
  }
}

/** The side that a name or message points to. */
export const sideOf = (text: string): CodeEvent['side'] => {
  const t = ` ${text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[_\-]+/g, ' ')} `;
  const has = (pattern: RegExp) => pattern.test(t);
  const isLong = has(/\b(buy|buys|long|longs|bull|bullish|call)\b/);
  const isShort = has(/\b(sell|sells|short|shorts|bear|bearish|put)\b/);
  if (isLong === isShort) return null;
  if (has(/\b(exit|close|cover|stop|tp|sl|take profit|flat)\b/)) return isLong ? 'close-buy' : 'close-sell';
  return isLong ? 'buy' : 'sell';
};

export interface RunInput { candles: Candle[]; env: CodeEnv; text: string; inputs: Record<string, InputValue> }

/** Takes what every object has (“constructor” and the like) out of lists of names that code may ask for */
export const bare = (...lists: object[]) => lists.forEach(list => Object.setPrototypeOf(list, null));
