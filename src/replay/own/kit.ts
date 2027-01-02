import type { BarColorData, BoxData, FillConfig, HLineConfig, IndicatorResult, InputConfig, LineDrawingData, PlotConfig } from 'oakscriptjs';
import type { IndicatorCategory } from 'lightweight-charts-indicators';
import type { Candle } from '../engine';

/**
 * What the app's own indicators are written with. Each is worked out from the candles up to the one it gives a value
 * for, so that a test on past prices sees what a trader would have seen. They follow methods that were published, and
 * none of them is a copy of someone's script.
 */
export const UP = '#22c55e';
export const DOWN = '#ef4444';
export const BLUE = '#3b82f6';
export const AMBER = '#f59e0b';
export const VIOLET = '#a855f7';
export const TEAL = '#14b8a6';
export const PINK = '#ec4899';
export const GREY = '#94a3b8';

/** Something that happens on a candle, such as a buy signal. The id ends in -up or -down when the other way exists too. */
export interface OwnEvent {
  id: string;
  title: string;
  /** Shown beside its arrow. Left out for those that are not marked on the chart. */
  mark?: string;
}
export interface OwnLine extends PlotConfig {
  /** The line that is to a sell what this one is to a buy */
  mirror?: string;
}

export interface Prices {
  n: number;
  /** Seconds of a candle */
  seconds: number;
  time: number[];
  open: number[];
  high: number[];
  low: number[];
  close: number[];
  volume: number[];
  hl2: number[];
  hlc3: number[];
}

export interface Worked {
  lines?: Record<string, number[]>;
  /** The candles on which each event happens */
  events?: Record<string, boolean[]>;
  colors?: Record<string, (string | undefined)[]>;
  fills?: Record<string, string[]>;
  boxes?: BoxData[];
  strokes?: LineDrawingData[];
  candleColors?: (string | undefined)[];
}

export type Settings = Record<string, any>;

export interface Own {
  id: string;
  name: string;
  shortName: string;
  description: string;
  category: IndicatorCategory;
  /** Drawn on the candles instead of below them */
  overlay: boolean;
  inputs: InputConfig[];
  lines: OwnLine[];
  events?: OwnEvent[];
  levels?: HLineConfig[];
  fills?: FillConfig[];
  /** Other names that people use for it */
  aliases?: string[];
  work: (p: Prices, settings: Settings) => Worked;
}

// --- Settings and lines ------------------------------------------------------

export const int = (id: string, title: string, defval: number, min = 1, max = 1000): InputConfig => ({ id, type: 'int', title, defval, min, max });
export const num = (id: string, title: string, defval: number, min = 0, max = 100, step = 0.1): InputConfig => ({ id, type: 'float', title, defval, min, max, step });
export const bool = (id: string, title: string, defval: boolean): InputConfig => ({ id, type: 'bool', title, defval });
export const pick = (id: string, title: string, options: string[], defval = options[0]): InputConfig => ({ id, type: 'string', title, options, defval });
export const line = (id: string, title: string, color: string, more: Partial<OwnLine> = {}): OwnLine => ({ id, title, color, lineWidth: 2, ...more });
export const level = (price: number, color = GREY): HLineConfig => ({ id: `level${price}`, price, color, linestyle: 'dashed', linewidth: 1 });
export const fill = (plot1: string, plot2: string, color: string): FillConfig => ({ id: `${plot1}-${plot2}`, plot1, plot2, color });
/** The pair of events that most indicators have */
export const SIGNALS: OwnEvent[] = [{ id: 'signal-up', title: 'Buy signal', mark: 'Buy' }, { id: 'signal-down', title: 'Sell signal', mark: 'Sell' }];

// --- Series ------------------------------------------------------------------

export const make = <T,>(n: number, at: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => at(i));
export const empty = (n: number): number[] => Array<number>(n).fill(NaN);
export const never = (n: number): boolean[] => Array<boolean>(n).fill(false);
const firstOf = (values: number[]) => { const i = values.findIndex(Number.isFinite); return i < 0 ? values.length : i; };

export const sma = (values: number[], length: number): number[] => {
  const out = empty(values.length);
  const first = firstOf(values);
  let sum = 0;
  for (let i = first; i < values.length; i++) {
    sum += values[i];
    if (i - first >= length) sum -= values[i - length];
    if (i - first >= length - 1) out[i] = sum / length;
  }
  return out;
};
/** Each value moves a share of the way to the new one. Starts from a plain average. */
const follow = (values: number[], length: number, share: number): number[] => {
  const out = empty(values.length);
  const first = firstOf(values);
  let [sum, last] = [0, NaN];
  for (let i = first; i < values.length; i++) {
    if (i - first < length) {
      sum += values[i];
      if (i - first === length - 1) last = sum / length;
    } else last += (values[i] - last) * share;
    out[i] = last;
  }
  return out;
};
export const ema = (values: number[], length: number) => follow(values, length, 2 / (length + 1));
/** The average that RSI and ATR use */
export const rma = (values: number[], length: number) => follow(values, length, 1 / length);
export const wma = (values: number[], length: number): number[] => {
  const first = firstOf(values);
  const weight = (length * (length + 1)) / 2;
  return values.map((_, i) => {
    if (i - first < length - 1) return NaN;
    let sum = 0;
    for (let k = 0; k < length; k++) sum += values[i - k] * (length - k);
    return sum / weight;
  });
};
export const hma = (values: number[], length: number): number[] => {
  const [fast, slow] = [wma(values, Math.max(1, Math.floor(length / 2))), wma(values, length)];
  return wma(fast.map((f, i) => 2 * f - slow[i]), Math.max(1, Math.floor(Math.sqrt(length))));
};
export const stdev = (values: number[], length: number): number[] => {
  const mean = sma(values, length);
  return values.map((_, i) => {
    if (!Number.isFinite(mean[i])) return NaN;
    let sum = 0;
    for (let k = i - length + 1; k <= i; k++) sum += (values[k] - mean[i]) ** 2;
    return Math.sqrt(sum / length);
  });
};
const edge = (values: number[], length: number, isBeyond: (a: number, b: number) => boolean): number[] => {
  const out = empty(values.length);
  const first = firstOf(values);
  const queue: number[] = [];
  let head = 0;
  for (let i = first; i < values.length; i++) {
    while (queue.length > head && !isBeyond(values[queue[queue.length - 1]], values[i])) queue.pop();
    queue.push(i);
    if (queue[head] <= i - length) head++;
    if (i - first >= length - 1) out[i] = values[queue[head]];
  }
  return out;
};
/** The highest or lowest of the last candles, this one included */
export const highest = (values: number[], length: number) => edge(values, length, (a, b) => a > b);
export const lowest = (values: number[], length: number) => edge(values, length, (a, b) => a < b);
export const ago = (values: number[], candles: number): number[] => values.map((_, i) => (i < candles ? NaN : values[i - candles]));
export const both = (a: number[], b: number[], how: (a: number, b: number) => number): number[] => a.map((v, i) => how(v, b[i]));
export const minus = (a: number[], b: number[]) => both(a, b, (x, y) => x - y);
/** Where a value would be at the end of the straight line that fits the last ones best */
export const linreg = (values: number[], length: number): number[] => {
  const first = firstOf(values);
  const middle = (length - 1) / 2;
  const spread = (length * (length * length - 1)) / 12;
  return values.map((_, i) => {
    if (i - first < length - 1) return NaN;
    let [sum, slope] = [0, 0];
    for (let k = 0; k < length; k++) {
      const value = values[i - length + 1 + k];
      sum += value;
      slope += (k - middle) * value;
    }
    return sum / length + (slope / spread) * middle;
  });
};
export const trueRange = (p: Prices): number[] => make(p.n, i => (i === 0 ? p.high[0] - p.low[0] : Math.max(p.high[i], p.close[i - 1]) - Math.min(p.low[i], p.close[i - 1])));
export const atr = (p: Prices, length: number) => rma(trueRange(p), length);
export const rsi = (values: number[], length: number): number[] => {
  const moves = values.map((v, i) => (i === 0 ? NaN : v - values[i - 1]));
  const [up, down] = [rma(moves.map(m => (Number.isFinite(m) ? Math.max(m, 0) : NaN)), length), rma(moves.map(m => (Number.isFinite(m) ? Math.max(-m, 0) : NaN)), length)];
  return up.map((u, i) => (!Number.isFinite(u) ? NaN : down[i] === 0 ? (u === 0 ? 50 : 100) : 100 - 100 / (1 + u / down[i])));
};
export const stoch = (values: number[], high: number[], low: number[], length: number): number[] => {
  const [top, bottom] = [highest(high, length), lowest(low, length)];
  return values.map((v, i) => (top[i] === bottom[i] ? 50 : ((v - bottom[i]) / (top[i] - bottom[i])) * 100));
};
export const crossesUp = (a: number[], b: number[] | number): boolean[] => a.map((v, i) => {
  const [now, before] = typeof b === 'number' ? [b, b] : [b[i], b[i - 1]];
  return i > 0 && v > now && a[i - 1] <= before;
});
export const crossesDown = (a: number[], b: number[] | number): boolean[] => a.map((v, i) => {
  const [now, before] = typeof b === 'number' ? [b, b] : [b[i], b[i - 1]];
  return i > 0 && v < now && a[i - 1] >= before;
});
/** Where a way turns: 1 is up, -1 is down and 0 is not known yet */
export const turns = (way: number[]) => ({
  'signal-up': way.map((w, i) => i > 0 && w === 1 && way[i - 1] === -1), 'signal-down': way.map((w, i) => i > 0 && w === -1 && way[i - 1] === 1),
});
export const wayColors = (way: number[]) => way.map(w => (w > 0 ? UP : w < 0 ? DOWN : GREY));
export const smoother = (values: number[], length: number): number[] => {
  // Ehlers' two-pole "super smoother"
  const a = Math.exp((-Math.SQRT2 * Math.PI) / length);
  const [c2, c3] = [2 * a * Math.cos((Math.SQRT2 * Math.PI) / length), -a * a];
  const out = empty(values.length);
  const first = firstOf(values);
  for (let i = first; i < values.length; i++) out[i] = i < first + 2 ? values[i] : ((1 - c2 - c3) * (values[i] + values[i - 1])) / 2 + c2 * out[i - 1] + c3 * out[i - 2];
  return out;
};

/** Turning points: at candle i, the one `right` candles before it is known to be one. */
export const pivots = (values: number[], left: number, right: number, isHigh: boolean): boolean[] => values.map((_, i) => {
  const at = i - right;
  if (at < left || !Number.isFinite(values[at - left])) return false;
  for (let k = at - left; k <= i; k++) {
    if (k === at) continue;
    const [a, b] = isHigh ? [values[k], values[at]] : [values[at], values[k]];
    if (k < at ? a >= b : a > b) return false;
  }
  return true;
});

const MOST_APART = 60; // candles
/** Price makes a new low and the other line does not, and the other way around. Known once the turn is confirmed. */
export const divergences = (p: Prices, other: number[], left = 5, right = 3) => {
  const found = { up: never(p.n), down: never(p.n), hiddenUp: never(p.n), hiddenDown: never(p.n) };
  ([true, false] as const).forEach(isHigh => {
    const price = isHigh ? p.high : p.low;
    const way = isHigh ? -1 : 1;
    let before = -1;
    pivots(price, left, right, isHigh).forEach((is, i) => {
      if (!is) return;
      const at = i - right;
      if (before >= 0 && at - before <= MOST_APART && Number.isFinite(other[before])) {
        const moved = (price[at] - price[before]) * way;
        const told = (other[at] - other[before]) * way;
        if (moved < 0 && told > 0) (isHigh ? found.down : found.up)[i] = true;
        if (moved > 0 && told < 0) (isHigh ? found.hiddenDown : found.hiddenUp)[i] = true;
      }
      before = at;
    });
  });
  return found;
};

// --- As an indicator that the charts can draw --------------------------------

const MARKS = 'marks';
/** All settings, with one for the arrows when it has any */
export const inputsOf = (own: Own): InputConfig[] => [...own.inputs, ...(own.events?.some(e => e.mark) ? [bool(MARKS, 'Show signals on the chart', true)] : [])];
export const isUpEvent = (id: string) => !/-down$/.test(id);

export const toPrices = (bars: Candle[]): Prices => {
  let seconds = bars.length > 1 ? Infinity : 60;
  for (let i = 1; i < Math.min(bars.length, 60); i++) seconds = Math.min(seconds, Number(bars[i].time) - Number(bars[i - 1].time));
  return {
    n: bars.length, seconds, time: bars.map(b => Number(b.time)), open: bars.map(b => b.open), high: bars.map(b => b.high), low: bars.map(b => b.low), close: bars.map(b => b.close),
    volume: bars.map(b => b.volume ?? 0), hl2: bars.map(b => (b.high + b.low) / 2), hlc3: bars.map(b => (b.high + b.low + b.close) / 3),
  };
};

/** Values for each candle. Events are there as well, as 1 or 0, for rules to read. */
export const calculateOwn = (own: Own, bars: Candle[], given: Settings = {}): IndicatorResult => {
  const settings: Settings = { ...Object.fromEntries(inputsOf(own).map(i => [i.id, i.defval])), ...given };
  const p = toPrices(bars);
  const { lines = {}, events = {}, colors = {}, fills = {}, boxes, strokes, candleColors } = own.work(p, settings);
  const marked = settings[MARKS] === false ? [] : (own.events ?? []).filter(e => e.mark);
  const markers = marked.flatMap(({ id, mark }) => (events[id] ?? []).flatMap((is, i) => (!is ? [] : [{
    time: p.time[i], position: isUpEvent(id) ? 'belowBar' as const : 'aboveBar' as const, shape: isUpEvent(id) ? 'arrowUp' as const : 'arrowDown' as const,
    color: isUpEvent(id) ? UP : DOWN, text: mark, forceOverlay: !own.overlay,
  }]))).sort((a, b) => a.time - b.time);
  const barColors: BarColorData[] = (candleColors ?? []).flatMap((color, i) => (color ? [{ time: p.time[i], color }] : []));
  return {
    metadata: { title: own.name, shorttitle: own.shortName, overlay: own.overlay },
    plots: {
      ...Object.fromEntries(own.lines.map(({ id }) => [id, p.time.map((time, i) => ({ time, value: lines[id]?.[i] ?? NaN, ...(colors[id]?.[i] ? { color: colors[id][i] } : {}) }))])),
      ...Object.fromEntries((own.events ?? []).map(({ id }) => [id, p.time.map((time, i) => ({ time, value: events[id]?.[i] ? 1 : 0 }))])),
    },
    fills: (own.fills ?? []).flatMap(({ id, plot1, plot2 }) => (fills[id] ? [{ id, plot1, plot2, colors: fills[id] }] : [])),
    markers, boxes, lines: strokes, ...(barColors.length > 0 ? { barColors } : {}),
  };
};
