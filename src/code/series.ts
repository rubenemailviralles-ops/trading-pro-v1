import { bare } from './types';
import type { Candle } from '../replay/engine';

/**
 * Technical analysis, one candle at a time. Each entry of TA makes a function with its own memory, which is called once
 * for each candle. A missing value is NaN. Nothing here can see a later candle.
 */

export interface Prices { open: number[]; high: number[]; low: number[]; close: number[]; volume: number[]; time: number[]; at: number }
export const pricesOf = (candles: Candle[]): Prices => ({
  open: candles.map(c => c.open), high: candles.map(c => c.high), low: candles.map(c => c.low), close: candles.map(c => c.close),
  volume: candles.map(c => c.volume), time: candles.map(c => c.time), at: 0,
});

type Calc = (...args: any[]) => any;
const isNum = (v: unknown): v is number => typeof v === 'number' && v === v && Math.abs(v) !== Infinity;
const int = (n: unknown, least = 1) => { const v = Math.floor(Number(n)); return v >= least ? v : NaN; };

/** The last values that were not missing. */
class Recent {
  readonly all: number[] = [];
  private start = 0;
  add(v: number) { if (isNum(v)) this.all.push(v); if (this.all.length - this.start > 20_000) this.start = this.all.length - 10_000; }
  get count() { return this.all.length; }
  /** `back` values before the newest one */
  at(back: number) { return this.all[this.all.length - 1 - back]; }
  sum(n: number) { let s = 0; const { all } = this; for (let i = all.length - n; i < all.length; i++) s += all[i]; return s; }
}

const windowed = (read: (w: Recent, n: number, ...rest: any[]) => number, least = 1) => (): Calc => {
  const w = new Recent();
  return (src: number, length: number, ...rest: any[]) => {
    w.add(src);
    const n = int(length, least);
    return !isNum(src) || n !== n || w.count < n ? NaN : read(w, n, ...rest);
  };
};
const meanOf = (w: Recent, n: number) => w.sum(n) / n;
const varianceOf = (w: Recent, n: number, isBiased = true) => {
  const mean = meanOf(w, n);
  let s = 0;
  for (let k = 0; k < n; k++) s += (w.at(k) - mean) ** 2;
  return n === 1 ? (isBiased ? 0 : NaN) : s / (isBiased ? n : n - 1);
};
const sortedOf = (w: Recent, n: number) => w.all.slice(w.count - n).sort((a, b) => a - b);

/** An average that gives each new value a fixed weight, starting from a plain average. */
const smoothed = (weight: (n: number) => number) => (): Calc => {
  let value = NaN;
  let sum = 0;
  let count = 0;
  return (src: number, length: number) => {
    const n = int(length);
    if (!isNum(src) || n !== n) return NaN;
    if (value !== value) {
      sum += src;
      if (++count < n) return NaN;
      value = sum / count;
      return value;
    }
    value += weight(n) * (src - value);
    return value;
  };
};

/** The place of the highest (or lowest) of the last values, counted back. Missing ones are skipped. */
const extreme = (isHighest: boolean, wantsPlace: boolean) => (p: Prices): Calc => {
  const seen: number[] = [];
  return (...args: any[]) => {
    const [src, length] = args.length > 1 && args[1] !== undefined ? args : [isHighest ? p.high[p.at] : p.low[p.at], args[0]];
    seen.push(src);
    const n = int(length);
    if (n !== n || seen.length < n) return NaN;
    let best = NaN;
    let place = NaN;
    for (let k = 0; k < n; k++) {
      const v = seen[seen.length - 1 - k];
      if (v === v && (best !== best || (isHighest ? v > best : v < best))) { best = v; place = -k; }
    }
    return wantsPlace ? place : best;
  };
};

const pivot = (isHigh: boolean) => (p: Prices): Calc => {
  const seen: number[] = [];
  return (...args: any[]) => {
    const [src, left, right] = args[2] === undefined ? [isHigh ? p.high[p.at] : p.low[p.at], args[0], args[1]] : args;
    seen.push(src);
    const [l, r] = [int(left, 0), int(right, 0)];
    const middle = seen.length - 1 - r;
    if (!(middle - l >= 0)) return NaN;
    const v = seen[middle];
    if (v !== v) return NaN;
    for (let i = middle - l; i <= middle + r; i++) {
      if (i === middle) continue;
      const other = seen[i];
      // Of equal tops the last one counts
      if (isHigh ? (i < middle ? other > v : other >= v) : (i < middle ? other < v : other <= v)) return NaN;
    }
    return v;
  };
};

const trueRange = (p: Prices, isFirstKnown = true) => {
  const { at } = p;
  const range = p.high[at] - p.low[at];
  if (at === 0) return isFirstKnown ? range : NaN;
  const before = p.close[at - 1];
  return Math.max(range, Math.abs(p.high[at] - before), Math.abs(p.low[at] - before));
};

const crossed = (isUp: boolean | null) => (): Calc => {
  let [pa, pb] = [NaN, NaN];
  return (a: number, b: number) => {
    const went = (isUp !== false && a > b && pa <= pb) || (isUp !== true && a < b && pa >= pb);
    [pa, pb] = [a, b];
    return went;
  };
};

const moving = (isUp: boolean) => (): Calc => {
  const seen: number[] = [];
  return (src: number, length: number) => {
    seen.push(src);
    const n = int(length);
    if (n !== n || seen.length <= n) return false;
    for (let k = 0; k < n; k++) {
      const [a, b] = [seen[seen.length - 1 - k], seen[seen.length - 2 - k]];
      if (!(isUp ? a > b : a < b)) return false;
    }
    return true;
  };
};

const running = (step: (p: Prices) => number) => (p: Prices): Calc => {
  let total = 0;
  return () => { const s = step(p); if (isNum(s)) total += s; return total; };
};

/** A new day, week and so on starts with this candle. */
export const isNewPeriod = (p: Prices, kind: 'day' | 'week' | 'month'): boolean => {
  if (p.at === 0) return true;
  const key = (t: number) => (kind === 'day' ? Math.floor(t / 86400) : kind === 'week' ? Math.floor((t - 345600) / 604800) : new Date(t * 1000).getUTCMonth());
  return key(p.time[p.at]) !== key(p.time[p.at - 1]);
};

export const TA: Record<string, (p: Prices) => Calc> = {
  sma: windowed(meanOf),
  ema: smoothed(n => 2 / (n + 1)),
  rma: smoothed(n => 1 / n),
  wma: windowed((w, n) => { let s = 0; for (let k = 0; k < n; k++) s += w.at(k) * (n - k); return s / ((n * (n + 1)) / 2); }),
  vwma: p => { const [a, b] = [TA.sma(p), TA.sma(p)]; return (src, n) => a(src * p.volume[p.at], n) / b(p.volume[p.at], n); },
  hma: p => { const [a, b, c] = [TA.wma(p), TA.wma(p), TA.wma(p)]; return (src, n) => c(2 * a(src, Math.floor(n / 2)) - b(src, n), Math.floor(Math.sqrt(n))); },
  swma: windowed(w => (w.count < 4 ? NaN : (w.at(3) + 2 * w.at(2) + 2 * w.at(1) + w.at(0)) / 6)),
  alma: windowed((w, n, offset = 0.85, sigma = 6, isFloored = false) => {
    const m = isFloored ? Math.floor(offset * (n - 1)) : offset * (n - 1);
    const s = n / sigma;
    let [total, weights] = [0, 0];
    for (let i = 0; i < n; i++) { const weight = Math.exp(-((i - m) ** 2) / (2 * s * s)); weights += weight; total += w.at(n - 1 - i) * weight; }
    return total / weights;
  }),
  linreg: windowed((w, n, offset = 0) => {
    let [sx, sy, sxy, sxx] = [0, 0, 0, 0];
    for (let x = 0; x < n; x++) { const y = w.at(n - 1 - x); sx += x; sy += y; sxy += x * y; sxx += x * x; }
    const slope = n === 1 ? 0 : (n * sxy - sx * sy) / (n * sxx - sx * sx);
    return (sy - slope * sx) / n + slope * (n - 1 - offset);
  }),
  variance: windowed((w, n, isBiased = true) => varianceOf(w, n, isBiased)),
  stdev: windowed((w, n, isBiased = true) => Math.sqrt(varianceOf(w, n, isBiased))),
  dev: windowed((w, n) => { const mean = meanOf(w, n); let s = 0; for (let k = 0; k < n; k++) s += Math.abs(w.at(k) - mean); return s / n; }),
  sum: windowed((w, n) => w.sum(n)),
  median: windowed((w, n) => { const s = sortedOf(w, n); return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }),
  mode: windowed((w, n) => {
    const counts = new Map<number, number>();
    sortedOf(w, n).forEach(v => counts.set(v, (counts.get(v) ?? 0) + 1));
    let [best, most] = [NaN, 0];
    counts.forEach((c, v) => { if (c > most) [best, most] = [v, c]; });
    return best;
  }),
  range: windowed((w, n) => { const s = sortedOf(w, n); return s[n - 1] - s[0]; }),
  percentile_linear_interpolation: windowed((w, n, pct) => {
    const s = sortedOf(w, n);
    const pos = (pct / 100) * n - 0.5;
    if (pos <= 0) return s[0];
    if (pos >= n - 1) return s[n - 1];
    const lo = Math.floor(pos);
    return s[lo] + (pos - lo) * (s[lo + 1] - s[lo]);
  }),
  percentile_nearest_rank: windowed((w, n, pct) => sortedOf(w, n)[Math.min(n, Math.max(1, Math.ceil((pct / 100) * n))) - 1]),
  percentrank: () => {
    const seen: number[] = [];
    return (src, length) => {
      seen.push(src);
      const n = int(length);
      if (n !== n || seen.length <= n) return NaN;
      let count = 0;
      for (let k = 1; k <= n; k++) if (seen[seen.length - 1 - k] <= src) count++;
      return (count * 100) / n;
    };
  },
  cog: windowed((w, n) => { let s = 0; for (let k = 0; k < n; k++) s += w.at(k) * (k + 1); const sum = w.sum(n); return sum === 0 ? NaN : -s / sum; }),
  highest: extreme(true, false),
  lowest: extreme(false, false),
  highestbars: extreme(true, true),
  lowestbars: extreme(false, true),
  rising: moving(true),
  falling: moving(false),
  change: () => { const seen: any[] = []; return (src, length = 1) => { seen.push(src); const before = seen[seen.length - 1 - length]; return typeof src === 'boolean' ? before !== undefined && src !== before : before === undefined ? NaN : src - before; }; },
  mom: p => TA.change(p),
  roc: () => { const seen: number[] = []; return (src, length) => { seen.push(src); const before = seen[seen.length - 1 - length]; return before === undefined ? NaN : (100 * (src - before)) / before; }; },
  cum: () => { let total = 0; return src => { if (isNum(src)) total += src; return total; }; },
  max: () => { let best = NaN; return src => { if (isNum(src) && !(best >= src)) best = src; return best; }; },
  min: () => { let best = NaN; return src => { if (isNum(src) && !(best <= src)) best = src; return best; }; },
  rsi: p => {
    const [up, down] = [TA.rma(p), TA.rma(p)];
    let before = NaN;
    return (src, length) => {
      const change = src - before;
      if (isNum(src)) before = src;
      const u = up(Math.max(change, 0), length);
      const d = down(-Math.min(change, 0), length);
      return u !== u ? NaN : d === 0 ? 100 : u === 0 ? 0 : 100 - 100 / (1 + u / d);
    };
  },
  macd: p => { const [a, b, c] = [TA.ema(p), TA.ema(p), TA.ema(p)]; return (src, fast, slow, signal) => { const m = a(src, fast) - b(src, slow); const s = c(m, signal); return [m, s, m - s]; }; },
  tr: p => isFirstKnown => trueRange(p, isFirstKnown === true),
  atr: p => { const a = TA.rma(p); return length => a(trueRange(p), length); },
  stoch: p => {
    const [h, l] = [TA.highest(p), TA.lowest(p)];
    let before = NaN;
    return (src, high, low, length) => { const lo = l(low, length); const k = (100 * (src - lo)) / (h(high, length) - lo); if (isNum(k)) before = k; return before; };
  },
  cci: p => { const [a, d] = [TA.sma(p), TA.dev(p)]; let last = 0; return (src, length) => { const mean = a(src, length); const dev = d(src, length); if (mean !== mean) return NaN; if (Math.abs(dev) > 1e-10) last = (src - mean) / (0.015 * dev); return last; }; },
  mfi: p => {
    const [u, d] = [TA.sum(p), TA.sum(p)];
    let before = NaN;
    return (src, length) => {
      const change = src - before;
      before = src;
      const flow = src * p.volume[p.at];
      const [up, down] = [u(change <= 0 ? 0 : flow, length), d(change >= 0 ? 0 : flow, length)];
      return up !== up ? NaN : Math.abs(down) < 1e-10 ? 100 : 100 - 100 / (1 + up / down);
    };
  },
  cmo: p => { const [u, d] = [TA.sum(p), TA.sum(p)]; let before = NaN; return (src, length) => { const m = src - before; before = src; const a = u(m >= 0 ? m : 0, length); const b = d(m >= 0 ? 0 : -m, length); return (100 * (a - b)) / (a + b); }; },
  tsi: p => { const [a, b, c, d] = [TA.ema(p), TA.ema(p), TA.ema(p), TA.ema(p)]; let before = NaN; return (src, short, long) => { const m = src - before; before = src; return b(a(m, long), short) / d(c(Math.abs(m), long), short); }; },
  wpr: p => { const [h, l] = [TA.highest(p), TA.lowest(p)]; return length => { const top = h(p.high[p.at], length); return (100 * (p.close[p.at] - top)) / (top - l(p.low[p.at], length)); }; },
  correlation: p => {
    const [xy, x, y, vx, vy] = [TA.sma(p), TA.sma(p), TA.sma(p), TA.variance(p), TA.variance(p)];
    return (a, b, n) => { const cov = xy(a * b, n) - x(a, n) * y(b, n); const d = Math.sqrt(vx(a, n) * vy(b, n)); return cov !== cov || d === 0 ? NaN : Math.abs(cov) <= 1e-10 ? 0 : cov / d; };
  },
  bb: p => { const [a, s] = [TA.sma(p), TA.stdev(p)]; return (src, length, mult) => { const m = a(src, length); const d = mult * s(src, length); return [m, m + d, m - d]; }; },
  bbw: p => { const b = TA.bb(p); return (src, length, mult) => { const [m, u, l] = b(src, length, mult); return ((u - l) / m) * 100; }; },
  kc: p => { const [a, r] = [TA.ema(p), TA.ema(p)]; return (src, length, mult, isTrue = true) => { const m = a(src, length); const d = mult * r(isTrue ? trueRange(p) : p.high[p.at] - p.low[p.at], length); return [m, m + d, m - d]; }; },
  kcw: p => { const k = TA.kc(p); return (src, length, mult, isTrue = true) => { const [m, u, l] = k(src, length, mult, isTrue); return (u - l) / m; }; },
  dmi: p => {
    const [t, u, d, x] = [TA.rma(p), TA.rma(p), TA.rma(p), TA.rma(p)];
    return (length, smoothing) => {
      const { at } = p;
      const up = at === 0 ? NaN : p.high[at] - p.high[at - 1];
      const down = at === 0 ? NaN : p.low[at - 1] - p.low[at];
      const range = t(trueRange(p, false), length);
      const plus = (100 * u(up !== up ? NaN : up > down && up > 0 ? up : 0, length)) / range;
      const minus = (100 * d(down !== down ? NaN : down > up && down > 0 ? down : 0, length)) / range;
      const sum = plus + minus;
      return [plus, minus, 100 * x(Math.abs(plus - minus) / (sum === 0 ? 1 : sum), smoothing)];
    };
  },
  supertrend: p => {
    const a = TA.atr(p);
    let [lower, upper, before, known] = [0, 0, NaN, NaN];
    return (factor, length) => {
      const { at } = p;
      const range = a(length);
      const middle = (p.high[at] + p.low[at]) / 2;
      const last = at > 0 ? p.close[at - 1] : NaN;
      const wasUpper = upper;
      let [l, u] = [middle - factor * range, middle + factor * range];
      l = l > lower || last < lower ? l : lower;
      u = u < upper || last > upper ? u : upper;
      const direction = known !== known ? 1 : before === wasUpper ? (p.close[at] > u ? -1 : 1) : p.close[at] < l ? 1 : -1;
      [lower, upper, known] = [isNum(l) ? l : 0, isNum(u) ? u : 0, range];
      before = direction === -1 ? l : u;
      return [range === range ? before : NaN, direction];
    };
  },
  sar: p => {
    let [value, best, speed, isUp] = [NaN, NaN, 0, false];
    return (start, step, most) => {
      const { at } = p;
      if (at === 0) return NaN;
      let isFirst = false;
      if (at === 1 || value !== value) {
        isUp = p.close[at] > p.close[at - 1];
        best = isUp ? p.high[at] : p.low[at];
        value = isUp ? p.low[at - 1] : p.high[at - 1];
        isFirst = true;
        speed = start;
      }
      value += speed * (best - value);
      if (isUp ? value > p.low[at] : value < p.high[at]) {
        value = isUp ? Math.max(p.high[at], best) : Math.min(p.low[at], best);
        isUp = !isUp;
        isFirst = true;
        best = isUp ? p.high[at] : p.low[at];
        speed = start;
      }
      if (!isFirst && (isUp ? p.high[at] > best : p.low[at] < best)) { best = isUp ? p.high[at] : p.low[at]; speed = Math.min(speed + step, most); }
      const edges = isUp ? p.low : p.high;
      for (let k = 1; k <= 2 && at - k >= 0; k++) value = isUp ? Math.min(value, edges[at - k]) : Math.max(value, edges[at - k]);
      return value;
    };
  },
  cross: crossed(null),
  crossover: crossed(true),
  crossunder: crossed(false),
  barssince: () => { let n = NaN; return condition => { n = condition === true || (isNum(condition) && condition !== 0) ? 0 : n + 1; return n; }; },
  valuewhen: () => { const kept: any[] = []; return (condition, src, which = 0) => { if (condition === true || (isNum(condition) && condition !== 0)) kept.push(src); return which < kept.length ? kept[kept.length - 1 - which] : NaN; }; },
  pivothigh: pivot(true),
  pivotlow: pivot(false),
  vwap: p => {
    let [pv, v, ppv] = [NaN, NaN, NaN];
    return (src = (p.high[p.at] + p.low[p.at] + p.close[p.at]) / 3, anchor?: boolean, mult?: number) => {
      const volume = p.volume[p.at];
      if (anchor === undefined ? isNewPeriod(p, 'day') : anchor === true) [pv, v, ppv] = [0, 0, 0];
      pv += src * volume; v += volume; ppv += src * src * volume;
      const m = v === 0 ? NaN : pv / v;
      if (mult === undefined) return m;
      const d = mult * Math.sqrt(Math.max(0, ppv / v - m * m));
      return [m, m + d, m - d];
    };
  },
  obv: running(({ close, volume, at }) => (at === 0 ? 0 : Math.sign(close[at] - close[at - 1]) * volume[at])),
  accdist: running(({ close, high, low, volume, at }) => (high[at] === low[at] ? 0 : ((2 * close[at] - low[at] - high[at]) / (high[at] - low[at])) * volume[at])),
  pvt: running(({ close, volume, at }) => (at === 0 ? 0 : ((close[at] - close[at - 1]) / close[at - 1]) * volume[at])),
  wad: running(({ close, high, low, at }) => { if (at === 0) return 0; const b = close[at - 1]; return close[at] > b ? close[at] - Math.min(b, low[at]) : close[at] < b ? close[at] - Math.max(b, high[at]) : 0; }),
  wvad: p => () => { const { at } = p; const r = p.high[at] - p.low[at]; return r === 0 ? 0 : ((p.close[at] - p.open[at]) / r) * p.volume[at]; },
  iii: p => () => { const { at } = p; const r = p.high[at] - p.low[at]; return (2 * p.close[at] - p.high[at] - p.low[at]) / (r * p.volume[at]); },
  nvi: p => { let n = 1; return () => { const { at } = p; if (at > 0 && p.volume[at] < p.volume[at - 1]) n *= p.close[at] / p.close[at - 1]; return n; }; },
  pvi: p => { let n = 1; return () => { const { at } = p; if (at > 0 && p.volume[at] > p.volume[at - 1]) n *= p.close[at] / p.close[at - 1]; return n; }; },
};
bare(TA);
