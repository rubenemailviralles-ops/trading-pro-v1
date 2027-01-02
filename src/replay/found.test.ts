// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Candle } from './engine';
import { isHappening, mirrorFound } from './found';
import { addExtras, emptyRecipe } from './recipe';
import { DEFAULT_SETUP, runStrategy, signalsFor, StrategySetup } from './strategy';

/** Candles that go from one price to the next in a number of steps */
const along = (turns: number[], steps = 6): Candle[] => {
  const closes = turns.slice(1).flatMap((to, i) => Array.from({ length: steps }, (_, k) => turns[i] + ((to - turns[i]) * (k + 1)) / steps));
  return closes.map((close, i) => { const open = i === 0 ? turns[0] : closes[i - 1]; return { time: 1_750_032_000 + i * 3600, open, close, high: Math.max(open, close) + 0.2, low: Math.min(open, close) - 0.2, volume: 100 }; });
};
const wander = (count: number): Candle[] => {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let price = 1000;
  return Array.from({ length: count }, (_, i) => {
    const open = price;
    price = open + (random() - 0.5) * 9 + Math.sin(i / 19) * 1.6;
    return { time: 1_750_032_000 + i * 900, open, close: price, high: Math.max(open, price) + random() * 2, low: Math.min(open, price) - random() * 2, volume: 50 + random() * 100, bought: 25 + random() * 50 };
  });
};
const flipped = (candles: Candle[]) => candles.map(c => ({ ...c, open: 2000 - c.open, close: 2000 - c.close, high: 2000 - c.low, low: 2000 - c.high, ...(c.bought === undefined ? {} : { bought: c.volume - c.bought }) }));
const valuesOf = (ref: string, candles: Candle[]) => { const values: Record<string, number[]> = {}; addExtras(values, candles, [ref]); return values[ref]; };
const count = (ref: string, candles: Candle[]) => valuesOf(ref, candles).filter(v => v === 1).length;

const SHAPES = [
  'find-block-up', 'find-breaker-up', 'find-zone-up', 'find-gapback-up', 'find-gapflip-up', 'find-linebreak-up', 'find-linebounce-up', 'find-lineretest-up', 'find-fib-up', 'find-fib-up.0.618', 'find-double-up', 'find-triple-up', 'find-shoulders-up',
  'find-triangle-up', 'find-wedge-up', 'find-flag-up', 'find-cup-up', 'find-harmonic-up', 'find-swings-up', 'find-pin-up', 'find-star-up', 'find-soldiers-up', 'find-cross-up', 'find-block-up~3600',
  'find-round-up.break-5', 'find-round-up.bounce-5', 'find-round-up.near-5', 'find-absorb-up', 'find-flow-up', 'find-wave-up.3', 'find-wave-up.5', 'find-wave-up.end', 'find-wave-up.c',
];
const LEVELS = ['round-over', 'round-under@5', 'poc', 'vah', 'val', 'poc@30', 'delta', 'absdelta', 'deltapct', 'cvd', 'buyvol', 'sellvol', 'rises@5', 'falls@5', 'mondayhigh', 'fridaylow', 'regline-upper@50', 'times@2|avgof@20|absdelta', 'slope@10|close', 'ha-open', 'weekhigh', 'todayhigh', 'dayopen', 'pivot-p', 'pivot-r1', 'cam-r3', 'span-high.0.480.Europe/London', 'mother-high', 'swinglow@10', 'mid@20', 'change@10', 'fromhigh@50', 'stop-of|find-block-up', 'goal-of|find-double-up', 'atrs@-2|close'];

describe('what is found in the candles', () => {
  const candles = wander(1500);

  it.each([...SHAPES, ...LEVELS])('knows nothing of later candles: %s', ref => {
    const all = valuesOf(ref, candles);
    for (const cut of [501, 902, 1333]) expect(valuesOf(ref, candles.slice(0, cut))).toEqual(all.slice(0, cut));
  });

  it.each(SHAPES)('finds the same for sells when prices are upside down: %s', ref => {
    expect(isHappening(ref)).toBe(true);
    const upsideDown = valuesOf(mirrorFound(ref, r => r), flipped(candles));
    expect(upsideDown).toEqual(valuesOf(ref, candles));
  });

  it('finds a double bottom once price breaks its neckline, and aims as far above it as it was deep', () => {
    const shape = along([130, 120, 124, 100, 112, 100.2, 118, 119]);
    const found = valuesOf('find-double-up', shape);
    const at = found.indexOf(1);
    expect(shape[at].close).toBeGreaterThan(112);
    expect(shape[at - 1].close).toBeLessThanOrEqual(112.2);
    expect(valuesOf('goal-of|find-double-up', shape)[at]).toBeCloseTo(124.4, 0);
    expect(valuesOf('stop-of|find-double-up', shape)[at]).toBeLessThan(100);
    expect(count('find-double-down', shape)).toBe(0);
  });

  it('finds a pin bar by its wick', () => {
    const quiet = along([100, 101, 100, 101, 100]);
    const last = quiet[quiet.length - 1];
    const pin = { ...last, time: last.time + 3600, open: 100, close: 100.2, high: 100.3, low: 98.5 };
    expect(valuesOf('find-pin-up', [...quiet, pin]).at(-1)).toBe(1);
    expect(valuesOf('find-pin-down', [...quiet, pin]).at(-1)).toBe(0);
  });
});

describe('round numbers, order flow, volume profiles and waves', () => {
  const candle = (i: number, open: number, high: number, low: number, close: number, volume = 100, bought = 50): Candle => ({ time: 1_750_032_000 + i * 3600, open, high, low, close, volume, bought });

  it('puts round numbers a tenth of the size of the price apart', () => {
    expect(valuesOf('round-over', [candle(0, 1, 1, 1, 61_234), candle(1, 1, 1, 1, 187.5), candle(2, 1, 1, 1, 1.1034)]).map(v => Number(v.toPrecision(6)))).toEqual([62_000, 190, 1.2]);
    expect(valuesOf('round-under@0.01', [candle(0, 1, 1, 1, 1.1034)])[0]).toBeCloseTo(1.1);
    // On a round number, the next ones are on both sides of it
    expect([valuesOf('round-over@10', [candle(0, 1, 1, 1, 110)])[0], valuesOf('round-under@10', [candle(0, 1, 1, 1, 110)])[0]]).toEqual([120, 100]);
  });

  it('sees price break a round number, or bounce off it', () => {
    const quiet = Array.from({ length: 20 }, (_, i) => candle(i, 104, 105, 103, 104));
    expect(valuesOf('find-round-up.break-10', [...quiet, candle(20, 104, 112, 104, 111)]).at(-1)).toBe(1);
    expect(valuesOf('find-round-up.break-10', [...quiet, candle(20, 104, 112, 104, 109)]).at(-1)).toBe(0);
    expect(valuesOf('find-round-up.bounce-10', [...quiet, candle(20, 104, 105, 99.5, 103)]).at(-1)).toBe(1);
    expect(valuesOf('find-round-up.bounce-10', [...quiet, candle(20, 104, 105, 99.5, 99.8)]).at(-1)).toBe(0);
    expect(valuesOf('find-round-down.break-10', [...quiet, candle(20, 104, 105, 98, 99)]).at(-1)).toBe(1);
  });

  it('counts what was bought and what was sold', () => {
    const c = [candle(0, 1, 2, 1, 2, 100, 70), candle(1, 1, 2, 1, 2, 200, 60)];
    expect(valuesOf('delta', c)).toEqual([40, -80]);
    expect(valuesOf('cvd', c)).toEqual([40, -40]);
    expect(valuesOf('deltapct', c)).toEqual([70, 30]);
    // Markets that do not tell have no signals, rather than wrong ones
    const silent = c.map(({ bought: _, ...k }) => k);
    expect(valuesOf('delta', silent).every(Number.isNaN)).toBe(true);
    expect(count('find-flow-up', silent) + count('find-flow-down', silent)).toBe(0);
  });

  it('finds where the most was traded the day before', () => {
    const start = Date.UTC(2026, 0, 5) / 1000;
    const c = Array.from({ length: 48 }, (_, i): Candle => { const at = i < 24 ? (i < 14 ? 105 : 90 + i) : 200; return { time: start + i * 3600, open: at, close: at, high: at + 0.5, low: at - 0.5, volume: i < 14 ? 1000 : 10 }; });
    const poc = valuesOf('poc', c);
    expect(Number.isNaN(poc[10])).toBe(true);
    expect(Math.abs(poc[30] - 105)).toBeLessThan(0.6);
    expect(valuesOf('vah', c)[30]).toBeGreaterThan(valuesOf('val', c)[30]);
  });

  it('takes no high from a day or week that prices start in the middle of', () => {
    const monday = Date.UTC(2026, 0, 5) / 1000;
    const from = (time: number) => Array.from({ length: 24 * 16 }, (_, i) => ({ ...candle(0, 100, 101 + i, 99, 100), time: time + i * 3600 }));
    const late = from(monday + 86400 * 2 + 3600 * 5);
    const firstWeek = valuesOf('weekhigh', late);
    expect(firstWeek[24 * 5]).toBeNaN(); // the week after, of which only a part was seen
    expect(firstWeek.at(-1)).toBeGreaterThan(200);
    expect(valuesOf('dayhigh', late)[20]).toBeNaN();
    expect(valuesOf('dayhigh', from(monday))[25]).toBe(124);
    expect(valuesOf('mondayhigh', from(monday))[30]).toBe(124);
  });

  it('counts five waves up and the three waves after them by the firm rules', () => {
    const five = along([110, 100, 110, 104, 126, 115, 132, 124, 129, 118, 126], 8);
    expect(count('find-wave-up.3', five)).toBeGreaterThan(0);
    const at = valuesOf('find-wave-up.3', five).indexOf(1);
    expect(five[at].close).toBeGreaterThan(110); // past the end of wave 1
    expect(count('find-wave-down.end', five)).toBeGreaterThan(0);
    // Wave 4 that comes back into wave 1 is no fifth wave
    expect(count('find-wave-up.5', along([110, 100, 110, 104, 126, 107, 132, 124], 8))).toBe(0);
  });
});

describe('trades with what was found', () => {
  const setup: StrategySetup = { ...DEFAULT_SETUP, costPct: 0, stopKind: 'percent', stopSize: 2, targetR: null };
  const run = (own: Partial<StrategySetup>, candles: Candle[], at: number) => {
    const all = { ...setup, ...own };
    return runStrategy(all, candles, signalsFor(all, candles, { buys: [at], sells: [], values: {} }, [], emptyRecipe()), 0, { seconds: 3600 }, 2).trades;
  };

  it('keeps a target on the last high where it was when the trade opened', () => {
    const candles = along([100, 110, 102, 125], 8);
    const [trade] = run({ exits: { buy: [{ left: 'high', test: 'above', right: 'highest@10' }], sell: [] } }, candles, 15);
    expect(trade).toMatchObject({ reason: 'target', goal: 'highest@10' });
    expect(trade.exit.price).toBeCloseTo(110.2);
  });

  it('closes a part of a trade first, and counts both parts', () => {
    const [trade] = run({ parts: [{ pct: 50, kind: 'R', size: 1 }], targetR: 3 }, along([100, 100.5, 112], 8), 7);
    expect(trade).toMatchObject({ reason: 'target', parts: [{ r: 1, share: 0.5 }] });
    expect(trade.r).toBeCloseTo(2);
  });
});
