import { bare } from '../types';
import type { Candle } from '../../replay/engine';
import { Prices, TA } from '../series';

/** The indicators that MetaTrader, NinjaTrader and cTrader have built in, worked out the way these do it. */

type Step = () => number | number[];
type Source = () => number;
type Maker = (p: Prices, src: Source, ...settings: number[]) => Step;
const ok = (v: number) => v === v;

/** Starts from the first value, where Pine starts from an average */
const ema = (k: (n: number) => number = n => 2 / (n + 1)) => () => { let v = NaN; return (x: number, n: number) => { if (ok(x)) v = ok(v) ? v + k(n) * (x - v) : x; return v; }; };
export const KINDS = ['sma', 'ema', 'smma', 'lwma', 'hma', 'wilder', 'dema', 'tema', 'vwma', 'linreg'] as const;
const averaged = (p: Prices, kind: number): ((x: number, n: number) => number) => {
  switch (KINDS[kind]) {
    case 'ema': return ema()();
    case 'smma': return TA.rma(p) as any;
    case 'lwma': return TA.wma(p) as any;
    case 'hma': return TA.hma(p) as any;
    case 'wilder': return ema(n => 1 / n)();
    case 'dema': { const [a, b] = [ema()(), ema()()]; return (x, n) => { const e = a(x, n); return 2 * e - b(e, n); }; }
    case 'tema': { const [a, b, c] = [ema()(), ema()(), ema()()]; return (x, n) => { const e = a(x, n); const f = b(e, n); return 3 * (e - f) + c(f, n); }; }
    case 'vwma': return TA.vwma(p) as any;
    case 'linreg': return TA.linreg(p) as any;
    default: return TA.sma(p) as any;
  }
};
const range = (p: Prices) => { const { at } = p; const c = at > 0 ? p.close[at - 1] : p.close[at]; return Math.max(p.high[at] - p.low[at], Math.abs(p.high[at] - c), Math.abs(p.low[at] - c)); };
const extremes = (p: Prices) => { const [h, l] = [TA.highest(p), TA.lowest(p)]; return (n: number) => [h(p.high[p.at], n), l(p.low[p.at], n)]; };
const aroonOf = (p: Prices, n: number) => { const [u, d] = [TA.highestbars(p), TA.lowestbars(p)]; return () => [100 * (1 + u(p.high[p.at], n + 1) / n), 100 * (1 + d(p.low[p.at], n + 1) / n)]; };
const ago = () => { const seen: number[] = []; return (x: number, n: number) => { seen.push(x); return seen[seen.length - 1 - n] ?? NaN; }; };

export const STUDIES: Record<string, Maker> = {
  ma: (p, s, n, kind = 0) => { const a = averaged(p, kind); return () => a(s(), n); },
  price: (_, s) => s,
  rsi: (p, s, n, smooth = 1) => { const r = TA.rsi(p); const a = averaged(p, 1); return () => { const v = r(s(), n); return [v, a(v, smooth)]; }; },
  /** An average of the range: 0 a plain one, 5 that of Wilder */
  atr: (p, _, n, kind = 0) => { const a = averaged(p, kind); return () => (p.at === 0 && kind === 0 ? NaN : a(range(p), n)); },
  cci: (p, s, n) => { const c = TA.cci(p); return () => c(s(), n); },
  macd: (p, s, fast, slow, signal, kind = 1) => { const [a, b, c] = [averaged(p, 1), averaged(p, 1), averaged(p, kind)]; return () => { const x = s(); const m = a(x, fast) - b(x, slow); const g = c(m, signal); return [m, g, m - g]; }; },
  stoch: (p, _, k, d, slow, kind = 0, isClose = 0) => {
    const [h, l, a, b, c] = [TA.highest(p), TA.lowest(p), TA.sum(p), TA.sum(p), averaged(p, kind)];
    return () => { const { at } = p; const [top, low] = [h(isClose ? p.close[at] : p.high[at], k), l(isClose ? p.close[at] : p.low[at], k)]; const [x, y] = [a(p.close[at] - low, slow), b(top - low, slow)]; const v = y === 0 ? 100 : (100 * x) / y; return [v, c(v, d)]; };
  },
  bands: (p, s, n, dev, kind = 0) => { const [a, d] = [averaged(p, kind), TA.stdev(p)]; return () => { const x = s(); const [m, w] = [a(x, n), d(x, n) * dev]; return [m, m + w, m - w]; }; },
  /** main, +DI, -DI */
  adx: (p, _, n, kind = 1) => {
    const [a, b, c, t] = [averaged(p, kind), averaged(p, kind), averaged(p, kind), averaged(p, kind)];
    return () => {
      const { at } = p;
      if (at === 0) return [NaN, NaN, NaN];
      const [up, down] = [p.high[at] - p.high[at - 1], p.low[at - 1] - p.low[at]];
      const r = range(p);
      const [u, d] = [up > down && up > 0 ? up : 0, down > up && down > 0 ? down : 0];
      // MetaTrader smooths the ratio, Wilder the parts of it
      const [plus, minus] = kind === 1 ? [a(r ? (100 * u) / r : 0, n), b(r ? (100 * d) / r : 0, n)] : (() => { const w = t(r, n); return [(100 * a(u, n)) / w, (100 * b(d, n)) / w]; })();
      const sum = plus + minus;
      return [c(ok(sum) ? (sum ? (100 * Math.abs(plus - minus)) / sum : 0) : NaN, n), plus, minus];
    };
  },
  momentum: (_, s, n) => { const a = ago(); return () => { const x = s(); return (100 * x) / a(x, n); }; },
  change: (_, s, n) => { const a = ago(); return () => { const x = s(); return x - a(x, n); }; },
  roc: (_, s, n) => { const a = ago(); return () => { const x = s(); const b = a(x, n); return (100 * (x - b)) / b; }; },
  wpr: (p, _, n) => { const w = TA.wpr(p); return () => w(n); },
  sar: (p, _, step, most) => { const s = TA.sar(p); return () => s(step, step, most); },
  stddev: (p, s, n) => { const d = TA.stdev(p); return () => d(s(), n); },
  obv: p => { const o = TA.obv(p); return () => o(); },
  ad: p => { const o = TA.accdist(p); return () => o(); },
  mfi: (p, _, n) => { const m = TA.mfi(p); return () => m((p.high[p.at] + p.low[p.at] + p.close[p.at]) / 3, n); },
  ao: p => { const [a, b] = [TA.sma(p), TA.sma(p)]; return () => { const m = (p.high[p.at] + p.low[p.at]) / 2; return a(m, 5) - b(m, 34); }; },
  ac: p => { const ao = STUDIES.ao(p, () => 0); const a = TA.sma(p); return () => { const v = ao() as number; return v - a(v, 5); }; },
  force: (p, s, n, kind = 0) => { const a = averaged(p, kind); const b = ago(); return () => { const x = s(); return a(p.volume[p.at] * (x - b(x, 1)), n); }; },
  demarker: (p, _, n) => { const [a, b] = [TA.sma(p), TA.sma(p)]; return () => { const { at } = p; const u = a(at ? Math.max(0, p.high[at] - p.high[at - 1]) : 0, n); const d = b(at ? Math.max(0, p.low[at - 1] - p.low[at]) : 0, n); return u + d === 0 ? 0 : u / (u + d); }; },
  /** Tenkan, Kijun, the two spans where they are drawn, and the close of `kijun` candles later, which is never known */
  ichimoku: (p, _, t, k, s) => { const [x, a, b] = [extremes(p), ago(), ago()]; const [y, z] = [extremes(p), extremes(p)]; const mid = ([h, l]: number[]) => (h + l) / 2; return () => { const [c, d, e] = [mid(x(t)), mid(y(k)), mid(z(s))]; return [c, d, a((c + d) / 2, k), b(e, k), NaN, (c + d) / 2, e]; }; },
  fractals: p => () => { const { at } = p; const m = at - 2; if (m < 2) return [NaN, NaN]; const [h, l] = [p.high, p.low]; return [h[m] > h[m - 1] && h[m] > h[m - 2] && h[m] >= h[m + 1] && h[m] >= h[m + 2] ? h[m] : NaN, l[m] < l[m - 1] && l[m] < l[m - 2] && l[m] <= l[m + 1] && l[m] <= l[m + 2] ? l[m] : NaN]; },
  bulls: (p, s, n) => { const a = averaged(p, 1); return () => p.high[p.at] - a(s(), n); },
  bears: (p, s, n) => { const a = averaged(p, 1); return () => p.low[p.at] - a(s(), n); },
  envelopes: (p, s, n, kind, percent) => { const a = averaged(p, kind); return () => { const m = a(s(), n); return [m * (1 + percent / 100), m * (1 - percent / 100), m]; }; },
  highest: (p, s, n) => { const a = TA.highest(p); return () => a(s(), Math.min(n, p.at + 1)); },
  lowest: (p, s, n) => { const a = TA.lowest(p); return () => a(s(), Math.min(n, p.at + 1)); },
  /** High, low, middle */
  donchian: (p, _, n) => { const e = extremes(p); return () => { const [h, l] = e(Math.min(n, p.at + 1)); return [h, l, (h + l) / 2]; }; },
  sum: (p, s, n) => { const a = TA.sum(p); return () => a(s(), n); },
  supertrend: (p, _, n, factor) => { const t = TA.supertrend(p); return () => { const [v, d] = t(factor, n); return [v, d < 0 ? v : NaN, d < 0 ? NaN : v, -d]; }; },
  keltner: (p, s, n, factor, kind = 0) => { const [a, r] = [averaged(p, kind), averaged(p, kind)]; return () => { const [m, w] = [a(s(), n), r(p.high[p.at] - p.low[p.at], n) * factor]; return [m, m + w, m - w]; }; },
  kama: (_, s, n, fast, slow) => { const seen: number[] = []; let v = NaN; return () => { const x = s(); seen.push(x); const at = seen.length - 1; if (at < n) { v = x; return v; } let noise = 0; for (let k = 0; k < n; k++) noise += Math.abs(seen[at - k] - seen[at - k - 1]); const e = noise ? Math.abs(x - seen[at - n]) / noise : 0; const c = (e * (2 / (fast + 1) - 2 / (slow + 1)) + 2 / (slow + 1)) ** 2; v += c * (x - v); return v; }; },
  trix: (_, s, n, signal = 3) => { const [a, b, c, d] = [ema()(), ema()(), ema()(), ema()()]; let was = NaN; return () => { const v = c(b(a(s(), n), n), n); const t = (100 * (v - was)) / was; was = v; return [t, d(t, signal)]; }; },
  aroon: (p, _, n) => aroonOf(p, n),
  cmo: (p, s, n) => { const c = TA.cmo(p); return () => c(s(), n); },
  vwap: p => { const v = TA.vwap(p); return () => v(); },
  volume: p => () => p.volume[p.at],
  slope: (p, s, n) => { const [a, b] = [TA.linreg(p), TA.linreg(p)]; return () => { const x = s(); return a(x, n, 0) - b(x, n, 1); }; },
  /** Heikin Ashi: open, high, low, close */
  heikin: p => { let [o, c] = [NaN, NaN]; return () => { const { at } = p; const close = (p.open[at] + p.high[at] + p.low[at] + p.close[at]) / 4; o = ok(o) ? (o + c) / 2 : (p.open[at] + p.close[at]) / 2; c = close; return [o, Math.max(p.high[at], o, c), Math.min(p.low[at], o, c), c]; }; },
};

/** An indicator on a list of candles. Each candle is worked out once, in order, so that none can see a later one. */
export class Study {
  readonly lines: number[][] = [];
  private done = 0;
  private readonly p: Prices;
  private readonly step: Step;
  private soon = { at: -1, close: NaN, values: [] as number[] };
  constructor(private readonly name: string, private readonly settings: number[], private readonly bars: Prices, private readonly src: (bar: number) => number, private readonly reach = 60) {
    this.p = { ...bars, at: 0 };
    this.step = STUDIES[name](this.p, () => this.src(this.p.at), ...settings);
  }
  private upTo(bar: number) {
    for (; this.done <= bar; this.done++) { this.p.at = this.done; const made = this.step(); (Array.isArray(made) ? made : [made]).forEach((v, k) => { (this.lines[k] ??= [])[this.done] = v; }); }
  }
  at(bar: number, line = 0): number { if (!(bar >= 0) || bar >= this.bars.close.length) return NaN; this.upTo(bar); return this.lines[line]?.[bar] ?? NaN; }
  /** On a candle that has only just opened. `value` is the source there, if that is not a price. */
  forming(bar: number, now: Candle, price: (p: Prices, at: number) => number, line = 0): number {
    if (this.soon.at !== bar || this.soon.close !== now.close) {
      const from = Math.max(0, bar - this.reach);
      const part = (list: number[], last: number) => [...list.slice(from, bar), last];
      const p: Prices = { open: part(this.bars.open, now.open), high: part(this.bars.high, now.high), low: part(this.bars.low, now.low), close: part(this.bars.close, now.close), volume: part(this.bars.volume, now.volume), time: part(this.bars.time, now.time), at: 0 };
      const step = STUDIES[this.name](p, () => price(p, p.at), ...this.settings);
      let made: number | number[] = NaN;
      for (; p.at < p.close.length; p.at++) made = step();
      this.soon = { at: bar, close: now.close, values: Array.isArray(made) ? made : [made] };
    }
    return this.soon.values[line] ?? NaN;
  }
}
/** As many candles as an average of this length needs to settle */
export const reachOf = (settings: number[]) => Math.min(3000, 60 + 8 * Math.max(1, ...settings.filter(x => Number.isFinite(x) && x < 1000)));

/** Longer candles, made from those of the chart */
export interface Frame { bars: Prices; /** The place of the long candle that each candle belongs to */ of: number[]; starts: number[] }
export const frameOf = (candles: Candle[], seconds: number): Frame => {
  const bars: Prices = { open: [], high: [], low: [], close: [], volume: [], time: [], at: 0 };
  const of: number[] = [];
  const starts: number[] = [];
  const startOf = (t: number) => {
    if (seconds >= 28 * 86400) { const d = new Date(t * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; }
    if (seconds === 604800) return Math.floor((t - 4 * 86400) / 604800) * 604800 + 4 * 86400;
    return Math.floor(t / seconds) * seconds;
  };
  let last = NaN;
  candles.forEach((c, i) => {
    const start = startOf(c.time);
    const k = bars.time.length - 1;
    if (start !== last) { last = start; bars.time.push(start); bars.open.push(c.open); bars.high.push(c.high); bars.low.push(c.low); bars.close.push(c.close); bars.volume.push(c.volume); starts.push(i); }
    else { bars.high[k] = Math.max(bars.high[k], c.high); bars.low[k] = Math.min(bars.low[k], c.low); bars.close[k] = c.close; bars.volume[k] += c.volume; }
    of.push(bars.time.length - 1);
  });
  return { bars, of, starts };
};
bare(STUDIES);
