import type { Drawing } from 'lightweight-charts-drawing';
import { describe, expect, it } from 'vitest';
import { type DrawnKind, drawnKinds, drawnValues, piecesOf } from './drawn';
import type { Candle } from './engine';
import { finished, styleOf } from './placing';
import { findPreset, type Preset, PRESET_SECTIONS } from './presets';

const H1 = 3600;
const START = 1_700_006_400;
const ALL: Preset[] = Object.values(PRESET_SECTIONS).flat();
const from = (closes: number[]): Candle[] => closes.map((close, i) => { const open = closes[i - 1] ?? close; return { time: START + i * H1, open, close, high: Math.max(open, close) + 0.1, low: Math.min(open, close) - 0.1, volume: 1 }; });
const at = (i: number) => START + i * H1;
/** Placed with the mouse from one spot to another */
const place = (id: string, spots: [number, number][], candles: Candle[]) =>
  finished({ id: 'd', kind: 'rectangle', points: spots.map(([i, price]) => ({ time: at(i), price })), style: {} } as unknown as Drawing, findPreset(id)!, candles);
const fired = (ref: string, candles: Candle[], drawing: Drawing) => drawnValues(ref, candles, piecesOf([drawing], candles, H1)).flatMap((v, i) => (v === 1 ? [i] : []));
/** Straight from spot to spot */
const walk = (...spots: [number, number][]) => from(spots.slice(1).flatMap(([i, price], n) => { const [i0, p0] = spots[n]; return Array.from({ length: i - i0 }, (_, k) => p0 + (price - p0) * (k + (n ? 1 : 0)) / (i - i0 - (n ? 0 : 1))); }));

describe('ready-made drawings', () => {
  // Up and down through everything that could be drawn between 20 and 60, and far beyond it
  const wave = from(Array.from({ length: 1200 }, (_, i) => 100 + Math.sin(i / 9) * (8 + Math.min(i, 400) / 7)));

  it.each(ALL.map(p => [p.name, p] as const))('%s is read by the test under its own name, and something happens at it', (_, preset) => {
    const spots: [number, number][] = preset.base === 'trend-based-fib-extension' ? [[20, 92], [40, 108], [60, 98]] : [[20, 92], [60, 108]];
    const drawing = place(preset.id, spots, wave);
    const kinds: Partial<Record<Preset['base'], DrawnKind>> = { rectangle: 'box', 'horizontal-ray': 'level', 'trend-line': 'line', 'fib-retracement': 'fib', 'trend-based-fib-extension': 'fib' };
    const kind = preset.stamp ? 'pattern' : kinds[preset.base]!;
    expect(drawnKinds([drawing])).toEqual([kind]);
    const pieces = piecesOf([drawing], wave, H1);
    expect(pieces.length).toBeGreaterThan(0);
    pieces.forEach(p => expect(p.name.startsWith(preset.name.slice(0, 24))).toBe(true));
    const isTurn = preset.stamp && !preset.stamp.line && !['head-and-shoulders', 'triangle-pattern'].includes(preset.base);
    // The sides of a triangle end where they meet, so price has to leave it there
    const ends = drawing.points[drawing.points.length - 1].price;
    const leaving = preset.base === 'triangle-pattern' ? [...wave.slice(0, 61), ...from([ends, 100, ends > 100 ? 80 : 120]).map((c, i) => ({ ...c, time: at(61 + i) }))] : wave;
    if (!isTurn) expect(['break-up', 'break-down', 'bounce-up', 'bounce-down'].flatMap(a => fired(`drawn-${a}.${kind}`, leaving, drawing)).length).toBeGreaterThan(0);
    // Saved and read back it is the same
    expect(piecesOf(JSON.parse(JSON.stringify([drawing])), wave, H1).map(p => [p.name, p.from, p.low(70)])).toEqual(pieces.map(p => [p.name, p.from, p.low(70)]));
  });

  it('trades only the levels that matter of a golden pocket and of fib targets', () => {
    const candles = walk([0, 100], [10, 200], [20, 138.25], [40, 300]);
    const pocket = place('preset:golden-pocket', [[0, 100], [10, 200]], candles);
    expect(piecesOf([pocket], candles, H1).map(p => Number(p.low(0).toFixed(1)))).toEqual([138.2, 135]);
    expect(fired('drawn-bounce-up.fib', candles, pocket)).toEqual([19, 20]);
    const targets = place('preset:targets', [[0, 100], [10, 200]], candles);
    expect(piecesOf([targets], candles, H1).map(p => [p.ratio, Number(p.low(0).toFixed(1)), p.name])).toEqual([[1.272, 227.2, 'Fib targets 1.272'], [1.414, 241.4, 'Fib targets 1.414'], [1.618, 261.8, 'Fib targets 1.618'], [2, 300, 'Fib targets 2']]);
  });

  it('calls the upper half premium, whichever way it was dragged', () => {
    const [premium, , discount] = piecesOf([place('preset:premium', [[2, 200], [12, 100]], wave)], wave, H1);
    expect([premium.name, premium.low(0), discount.low(0)]).toEqual(['Premium and discount Premium', 200, 100]);
  });

  it('draws a broken level flat', () => {
    expect(place('preset:bos', [[2, 100], [12, 103]], wave).points.map(p => p.price)).toEqual([100, 100]);
  });

  it('sells the break of a double top, and not before its second top', () => {
    const candles = walk([0, 100], [10, 120], [20, 108], [30, 120], [40, 108], [60, 90]);
    const drawing = place('preset:double-top', [[0, 100], [40, 120]], candles);
    expect((drawing.points as unknown as { time: number; price: number }[]).map(p => [(p.time - START) / H1, p.price])).toEqual([[0, 100], [10, 120], [20, 108], [30, 120], [40, 108]]);
    const [neck] = piecesOf([drawing], candles, H1);
    expect([neck.from, neck.low(50)]).toEqual([30, 108]);
    const [first, ...more] = fired('drawn-break-down.pattern', candles, drawing);
    expect(first).toBeGreaterThan(38);
    expect(first).toBeLessThan(43);
    expect(more).toEqual([]);
  });

  it('buys where a bullish Gartley ends, once price has turned', () => {
    const d = place('preset:gartley', [[0, 100], [40, 120]], wave);
    const prices = d.points.map(p => p.price);
    expect(prices[0]).toBe(100);
    expect(prices[1]).toBe(120);
    expect((prices[1] - prices[2]) / 20).toBeCloseTo(0.618);
    expect((prices[1] - prices[4]) / 20).toBeCloseTo(0.786);
    const candles = walk([0, prices[0]], [10, prices[1]], [20, prices[2]], [30, prices[3]], [40, prices[4]], [60, 118]);
    const [turn] = fired('drawn-bounce-up.pattern', candles, d);
    expect(turn).toBeGreaterThan(39);
    expect(turn).toBeLessThan(45);
    expect(fired('drawn-bounce-down.pattern', candles, d)).toEqual([]);
    // Dragged from the top down it is the bearish one
    expect(place('preset:gartley', [[0, 120], [40, 100]], wave).points[0].price).toBe(120);
  });

  it('makes a pattern that can be seen from two taps on one spot, and across a weekend', () => {
    const tiny = place('preset:cup', [[50, 100], [50, 100]], wave);
    expect(new Set(tiny.points.map(p => Number(p.time))).size).toBe(11);
    const gap = wave.slice(0, 60).map((c, i) => ({ ...c, time: c.time + (i >= 30 ? 48 * H1 : 0) }));
    const over = finished({ id: 'd', kind: 'rectangle', points: [{ time: gap[20].time, price: 90 }, { time: gap[40].time, price: 110 }], style: {} } as unknown as Drawing, findPreset('preset:double-top')!, gap);
    expect(over.points.map(p => gap.findIndex(c => c.time === Number(p.time)))).toEqual([20, 25, 30, 35, 40]);
  });

  it('keeps a renamed drawing under the new name', () => {
    const box = { ...place('preset:demand', [[2, 95], [12, 103]], wave), text: 'Weekly demand' };
    expect(piecesOf([box], wave, H1)[0].name).toBe('Weekly demand');
    expect(styleOf(findPreset('preset:demand')!)).not.toBe(styleOf(findPreset('preset:demand')!));
  });
});
