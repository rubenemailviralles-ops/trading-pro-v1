import { pricePerCandle } from './drawnMoments';
import type { Candle } from './engine';
import { presetOf } from './presets';
import type { DrawnKind, Saved } from './drawn';

/**
 * The prices of pitchforks, chart patterns, freehand strokes and the other shapes. Places are counted in candles, as the
 * chart draws straight from candle to candle.
 */
export interface Spot { index: number; price: number }

/** A line that goes on to the right, or a zone, before it is known from when it counts. */
export type Form =
  | { is: 'line'; name: string; at: Spot; slope: number; from: number; start: number; until?: number; ratio?: number; isTouched?: boolean }
  | { is: 'values'; name: string; values: number[]; from: number; start: number }
  | { is: 'zone'; name: string; low: number; high: number; left: number; right: number }
  | { is: 'turn'; name: string; at: Spot; isLow: boolean };

const FORKS: Record<string, string> = { pitchfork: 'Pitchfork', 'schiff-pitchfork': 'Schiff pitchfork', 'modified-schiff-pitchfork': 'Modified Schiff pitchfork', 'inside-pitchfork': 'Inside pitchfork', pitchfan: 'Pitchfan' };
const PATTERNS: Record<string, string> = {
  'head-and-shoulders': 'Neckline', 'triangle-pattern': 'Triangle', 'elliott-triangle': 'Triangle wave', 'xabcd-pattern': 'XABCD pattern', 'cypher-pattern': 'Cypher pattern', 'abcd-pattern': 'ABCD pattern',
  'three-drives-pattern': 'Three drives pattern', 'elliott-impulse': 'Impulse wave', 'elliott-correction': 'Correction wave', 'elliott-double-combo': 'Double combo', 'elliott-triple-combo': 'Triple combo',
};
const STROKES: Record<string, string> = { brush: 'Brush stroke', highlighter: 'Highlighter', path: 'Path', polyline: 'Polyline', curve: 'Curve', 'double-curve': 'Double curve', arc: 'Arc' };
const ZONES: Record<string, string> = { circle: 'Circle', ellipse: 'Ellipse', triangle: 'Triangle shape', 'rotated-rectangle': 'Rotated box', 'gann-box': 'Gann box', 'gann-square': 'Gann square', 'gann-square-fixed': 'Gann square', 'price-range': 'Price range', 'date-and-price-range': 'Date and price range' };
const LINES: Record<string, string> = { 'regression-trend': 'Regression trend', 'flat-top-bottom': 'Flat channel', 'disjoint-channel': 'Disjoint channel', 'gann-fan': 'Gann fan', 'anchored-vwap': 'Anchored VWAP' };
const FIBS: Record<string, string> = { 'trend-based-fib-extension': 'Fib extension', 'fib-channel': 'Fib channel' };
const NEEDS: Record<string, number> = {
  'head-and-shoulders': 7, 'triangle-pattern': 4, 'elliott-triangle': 6, 'anchored-vwap': 1, 'trend-based-fib-extension': 3, 'fib-channel': 3, 'flat-top-bottom': 3, 'disjoint-channel': 3,
  ellipse: 3, triangle: 3, 'rotated-rectangle': 3, ...Object.fromEntries(Object.keys(FORKS).map(k => [k, 3])),
};
const KINDS: [Record<string, string>, DrawnKind][] = [[FORKS, 'fork'], [PATTERNS, 'pattern'], [STROKES, 'freehand'], [ZONES, 'box'], [LINES, 'line'], [FIBS, 'fib']];

export const shapeKind = (d: Saved): DrawnKind | null =>
  (d.points!.length < (NEEDS[d.kind!] ?? 2) ? null : presetOf(d)?.stamp ? 'pattern' : KINDS.find(([names]) => d.kind! in names)?.[1] ?? null);

const levelsOf = (d: Saved, usual: number[]) => (d.style?.levels ? d.style.levels.filter(l => l.visible !== false && !presetOf(d)?.guides?.includes(l.coeff)).map(l => l.coeff) : usual);
const middle = (a: Spot, b: Spot): Spot => ({ index: (a.index + b.index) / 2, price: (a.price + b.price) / 2 });
const slopeOf = (a: Spot, b: Spot) => (b.price - a.price) / (b.index - a.index);
const extent = (values: number[]) => Math.max(...values) - Math.min(...values);

export const formsOf = (d: Saved, points: Spot[], candles: Candle[]): Form[] => {
  const kind = d.kind!;
  const [a, b, c] = points;
  const last = points[points.length - 1];
  const places = points.map(p => p.index);
  const newest = Math.max(...places);
  const oldest = Math.min(...places);
  const line = (name: string, at: Spot, slope: number, more: Partial<Extract<Form, { is: 'line' }>> = {}): Form[] =>
    (Number.isFinite(slope) ? [{ is: 'line', name, at, slope, from: newest, start: at.index, ...more }] : []);
  /** From one point through another, to the right only */
  const ray = (name: string, from: Spot, to: Spot, more = {}): Form[] => (to.index > from.index ? line(name, from, slopeOf(from, to), more) : []);
  const zone = (name: string, middlePrice: number, half: number, left = oldest, right = newest): Form[] => (half > 0 ? [{ is: 'zone', name, low: middlePrice - half, high: middlePrice + half, left, right }] : []);
  const around = (name: string, spots: Spot[]) => {
    const prices = spots.map(p => p.price);
    return zone(name, (Math.max(...prices) + Math.min(...prices)) / 2, extent(prices) / 2, Math.min(...spots.map(p => p.index)), Math.max(...spots.map(p => p.index)));
  };

  if (kind in FORKS) {
    const name = FORKS[kind];
    const center = middle(b, c);
    const half = { index: (c.index - b.index) / 2, price: (c.price - b.price) / 2 };
    const levels = levelsOf(d, [0.5, 1]);
    const moved = (by: number): Spot => ({ index: center.index + half.index * by, price: center.price + half.price * by });
    if (kind === 'pitchfan') return [0, ...levels.flatMap(l => [l, -l])].flatMap(by => ray(name, a, moved(by)));
    // The middle line, and the lines beside it that run the same way
    const base = kind === 'schiff-pitchfork' ? { index: a.index, price: (a.price + b.price) / 2 } : kind === 'modified-schiff-pitchfork' ? middle(a, b) : a;
    const [from, to] = kind === 'inside-pitchfork' ? [middle(a, b), c] : [base, center];
    if (to.index <= from.index) return [];
    const slope = slopeOf(from, to);
    return [...line(`${name} middle line`, kind === 'inside-pitchfork' ? center : base, slope), ...levels.flatMap(l => [l, -l]).flatMap(by => line(name, moved(by), slope))];
  }

  if (kind in PATTERNS) {
    const name = PATTERNS[kind];
    // The neckline runs through both dips. It can break once the right shoulder is there
    if (kind === 'head-and-shoulders') return line(name, points[2], slopeOf(points[2], points[4]), { from: points[5].index });
    if (kind === 'triangle-pattern' || kind === 'elliott-triangle') {
      const [p, q, r, s] = kind === 'triangle-pattern' ? points : points.slice(1);
      const [one, two] = [slopeOf(p, r), slopeOf(q, s)];
      const meets = (q.price - p.price + p.index * one - q.index * two) / (one - two);
      // The sides end where they meet
      const until = Number.isFinite(meets) && meets > newest ? meets : undefined;
      return [...line(`${name} side`, p, one, { until }), ...line(`${name} side`, q, two, { until })];
    }
    // The others end in a point at which price is to turn
    const before = points[points.length - 2];
    return last.price === before.price ? [] : [{ is: 'turn', name, at: last, isLow: last.price < before.price }];
  }

  if (kind in STROKES) {
    const name = STROKES[kind];
    const [wide, tall] = [extent(places), extent(points.map(p => p.price))];
    const isClosed = points.length > 2 && Math.abs(last.index - a.index) <= wide * 0.25 && Math.abs(last.price - a.price) <= tall * 0.25;
    if (isClosed || (wide < 1 && tall > 0)) return around(name, points);
    if (kind !== 'brush' && kind !== 'highlighter') {
      // Goes on the way that it ends. An arc is close to a parabola through its three points
      if (kind === 'arc' && c) {
        const [x, y] = [b.index - a.index, c.index - a.index];
        const bend = ((c.price - a.price) / y - (b.price - a.price) / x) / (y - x);
        return line(name, b, (b.price - a.price) / x + bend * x, { start: oldest, isTouched: true });
      }
      const [from, to] = kind === 'arc' ? [a, b] : [[...points].reverse().find(p => p.index !== last.index)!, last];
      return line(name, to, slopeOf(from, to), { start: kind === 'path' || kind === 'polyline' ? Math.min(from.index, to.index) : oldest, isTouched: true });
    }
    // The line that runs through the middle of the stroke, or the zone that it fills
    const center = { index: places.reduce((x, y) => x + y, 0) / points.length, price: points.reduce((x, p) => x + p.price, 0) / points.length };
    const slope = points.reduce((x, p) => x + (p.index - center.index) * (p.price - center.price), 0) / points.reduce((x, p) => x + (p.index - center.index) ** 2, 0);
    const off = Math.max(...points.map(p => Math.abs(p.price - center.price - (p.index - center.index) * slope)));
    const usual = candles.slice(Math.max(0, Math.floor(oldest) - 14), Math.max(1, Math.floor(oldest) + 1));
    const size = usual.reduce((x, k) => x + k.high - k.low, 0) / Math.max(1, usual.length);
    return off > size && Math.abs(slope) * wide < off * 2 ? around(name, points) : line(name, center, slope, { start: oldest, isTouched: true });
  }

  if (kind in ZONES) {
    const name = ZONES[kind];
    if (kind === 'circle') {
      // Round on screen, so how high it is in prices depends on the zoom. This takes the usual one
      const perCandle = pricePerCandle(candles, a.index);
      const radius = Math.hypot(b.index - a.index, perCandle > 0 ? (b.price - a.price) / perCandle : 0);
      return zone(name, a.price, radius * perCandle, a.index - radius, a.index + radius);
    }
    if (kind === 'ellipse') {
      const center = middle(a, b);
      const wide = Math.hypot((b.index - a.index) / 2, c.index - center.index);
      return zone(name, center.price, Math.hypot((b.price - a.price) / 2, c.price - center.price), center.index - wide, center.index + wide);
    }
    if (kind === 'rotated-rectangle' && a.index !== b.index) {
      const off = c.price - (a.price + (c.index - a.index) * slopeOf(a, b));
      const sides = (d as { fmt?: number }).fmt === 2 ? [off, -off] : [0, off];
      return around(name, [a, b].flatMap(p => sides.map(s => ({ index: p.index, price: p.price + s }))));
    }
    return around(name, points);
  }

  if (kind in FIBS) {
    const name = FIBS[kind];
    const ratios = levelsOf(d, [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236]);
    if (kind === 'fib-channel') {
      const slope = slopeOf(a, b);
      return ratios.flatMap(ratio => line(`${name} ${ratio}`, { index: a.index + (c.index - a.index) * ratio, price: a.price + (c.price - a.price) * ratio }, slope, { ratio }));
    }
    const move = d.style?.reverse ? a.price - b.price : b.price - a.price;
    return ratios.flatMap(ratio => line(`${name} ${ratio}`, { index: c.index, price: c.price + ratio * move }, 0, { ratio }));
  }

  const name = LINES[kind];
  const first = Math.ceil(oldest);
  if (kind === 'anchored-vwap') {
    if (first < 0) return []; // needs every candle since its start
    const source = d.style?.vwapSource ?? 'hlc3';
    const priceOf = (k: Candle) => ({ open: k.open, high: k.high, low: k.low, close: k.close, hl2: (k.high + k.low) / 2, ohlc4: (k.open + k.high + k.low + k.close) / 4 } as Record<string, number>)[source] ?? (k.high + k.low + k.close) / 3;
    const hasVolume = candles.slice(first, first + 20).some(k => k.volume > 0);
    let [sum, volume] = [0, 0];
    const values = candles.map((k, i) => {
      if (i < Math.floor(a.index)) return NaN;
      const weight = hasVolume ? k.volume : 1;
      sum += priceOf(k) * weight;
      volume += weight;
      return volume > 0 ? sum / volume : k.close;
    });
    return [{ is: 'values', name, values, from: a.index, start: a.index }];
  }
  if (kind === 'gann-fan') {
    const ratios = levelsOf(d, [1 / 8, 1 / 4, 1 / 3, 1 / 2, 1, 2, 3, 4, 8]);
    return ratios.flatMap(ratio => ray(name, a, { index: a.index + (b.index - a.index) * ratio, price: b.price }));
  }
  if (kind === 'regression-trend') {
    const used = candles.slice(Math.max(0, first), Math.floor(newest) + 1);
    if (first < 0 || used.length < 3) return [];
    const mean = { index: (used.length - 1) / 2, price: used.reduce((x, k) => x + k.close, 0) / used.length };
    const slope = used.reduce((x, k, i) => x + (i - mean.index) * (k.close - mean.price), 0) / used.reduce((x, _, i) => x + (i - mean.index) ** 2, 0);
    const offs = used.map((k, i) => k.close - mean.price - (i - mean.index) * slope);
    const spread = Math.sqrt(offs.reduce((x, o) => x + o * o, 0) / (used.length - 1));
    const { upperDeviation = 2, lowerDeviation = -2 } = d.style ?? {};
    return [0, upperDeviation * spread, lowerDeviation * spread].flatMap(by => line(name, { index: first + mean.index, price: mean.price + by }, slope, { start: first }));
  }
  // Two edges: one drawn, and one that is flat or that slopes the other way
  const slope = slopeOf(a, b);
  return [...line(name, a, slope, { start: oldest, isTouched: true }), ...line(name, { index: b.index, price: c.price }, kind === 'flat-top-bottom' ? 0 : -slope, { start: oldest, isTouched: true })];
};
