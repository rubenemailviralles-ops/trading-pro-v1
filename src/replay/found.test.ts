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
    return { time: 1_750_032_000 + i * 900, open, close: price, high: Math.max(open, price) + random() * 2, low: Math.min(open, price) - random() * 2, volume: 50 + random() * 100 };
  });
};
const flipped = (candles: Candle[]) => candles.map(c => ({ ...c, open: 2000 - c.open, close: 2000 - c.close, high: 2000 - c.low, low: 2000 - c.high }));
const valuesOf = (ref: string, candles: Candle[]) => { const values: Record<string, number[]> = {}; addExtras(values, candles, [ref]); return values[ref]; };
const count = (ref: string, candles: Candle[]) => valuesOf(ref, candles).filter(v => v === 1).length;

const SHAPES = [
  'find-block-up', 'find-breaker-up', 'find-zone-up', 'find-gapback-up', 'find-gapflip-up', 'find-linebreak-up', 'find-linebounce-up', 'find-lineretest-up', 'find-fib-up', 'find-fib-up.0.618', 'find-double-up', 'find-triple-up', 'find-shoulders-up',
  'find-triangle-up', 'find-wedge-up', 'find-flag-up', 'find-cup-up', 'find-harmonic-up', 'find-swings-up', 'find-pin-up', 'find-star-up', 'find-soldiers-up', 'find-cross-up', 'find-block-up~3600',
];
const LEVELS = ['ha-open', 'weekhigh', 'todayhigh', 'dayopen', 'pivot-p', 'pivot-r1', 'cam-r3', 'span-high.0.480.Europe/London', 'mother-high', 'swinglow@10', 'mid@20', 'change@10', 'fromhigh@50', 'stop-of|find-block-up', 'goal-of|find-double-up', 'atrs@-2|close'];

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
    const [trade] = run({ partR: 1, partPct: 50, targetR: 3 }, along([100, 100.5, 112], 8), 7);
    expect(trade).toMatchObject({ reason: 'target', part: { r: 1, share: 0.5 } });
    expect(trade.r).toBeCloseTo(2);
  });
});
