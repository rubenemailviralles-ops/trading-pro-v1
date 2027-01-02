// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Candle } from './engine';
import { DEFAULT_SETUP, runStrategy, StrategySetup } from './strategy';

const madeUp = (state: number) => {
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  let price = 100;
  const candles: Candle[] = Array.from({ length: 1500 }, (_, i) => {
    const open = random() < 0.05 ? price * (1 + (random() - 0.5) * 0.03) : price; // with gaps
    const close = open * (1 + (random() - 0.5) * 0.01);
    price = close;
    return { time: 1_700_000_000 + i * 3600, open, close, high: Math.max(open, close) * (1 + random() * 0.004), low: Math.min(open, close) * (1 - random() * 0.004), volume: 1 };
  });
  const pick = () => candles.flatMap((_, i) => (random() < 0.05 ? [i] : []));
  const [buys, sells] = [pick(), pick()];
  return { candles, buys, sells, random };
};

/** The same rules written a second time in the plainest way, to compare the strategy test with. */
const simulate = (candles: Candle[], buys: Set<number>, sells: Set<number>, { stopSize, targetR, costPct, riskPct, balance: start }: { stopSize: number; targetR: number; costPct: number; riskPct: number; balance: number }) => {
  const results: number[] = [];
  let balance = start;
  let i = 1;
  while (i < candles.length) {
    const side = buys.has(i - 1) === sells.has(i - 1) ? 0 : buys.has(i - 1) ? 1 : -1;
    if (side === 0) { i++; continue; }
    const entry = candles[i].open;
    const before = candles.slice(Math.max(0, i - 14), i);
    const risk = (before.reduce((sum, c) => sum + c.high - c.low, 0) / before.length) * stopSize;
    const [stop, target] = [entry - side * risk, entry + side * risk * targetR];
    let exit = candles[candles.length - 1].close;
    for (; i < candles.length; i++) {
      const { open, high, low } = candles[i];
      const [worst, best] = side > 0 ? [low, high] : [high, low];
      if (side * (open - stop) <= 0 || side * (open - target) >= 0) { exit = open; break; }
      if (side * (worst - stop) <= 0) { exit = stop; break; }
      if (side * (best - target) >= 0) { exit = target; break; }
    }
    i++; // the candle that closed a trade can't open another one at its opening price
    const r = (side * (exit - entry)) / risk - ((costPct / 100) * (entry + exit)) / risk;
    results.push(r);
    balance += balance * (riskPct / 100) * r;
  }
  return { results, balance };
};

type Way = NonNullable<StrategySetup['trail']>;
/** Where a moving stop belongs at the close of candle `i`, worked out again from nothing each time. */
const stopAt = (candles: Candle[], { kind, size }: Way, side: number, entry: number, risk: number, from: number, i: number): number => {
  const held = candles.slice(from, i + 1);
  const best = side > 0 ? Math.max(...held.map(c => c.high)) : Math.min(...held.map(c => c.low));
  const back = (c: Candle) => (side > 0 ? c.low : -c.high); // higher is always better for the trade
  if (kind === 'percent') return best - (side * best * size) / 100;
  if (kind === 'steps') {
    let stop = entry - side * risk;
    for (let step = 1; side * (best - entry) >= step * size * risk; step++) stop = entry + side * (step - 1) * size * risk;
    return stop;
  }
  if (kind === 'atr') {
    const ranges = candles.slice(0, i + 1).map((c, n) => (n === 0 ? c.high - c.low : Math.max(c.high - c.low, Math.abs(c.high - candles[n - 1].close), Math.abs(c.low - candles[n - 1].close))));
    let atr = ranges.slice(0, 14).reduce((a, b) => a + b, 0) / 14;
    ranges.slice(14).forEach(r => { atr = (atr * 13 + r) / 14; });
    return i < 13 ? NaN : best - side * size * atr;
  }
  if (kind === 'average') {
    let line = candles.slice(0, size).reduce((sum, c) => sum + c.close, 0) / size;
    candles.slice(size, i + 1).forEach(c => { line += (2 / (size + 1)) * (c.close - line); });
    return i < size - 1 ? NaN : line;
  }
  if (kind === 'candles') return side * Math.min(...candles.slice(Math.max(0, i + 1 - size), i + 1).map(back)) - side * 1e-6;
  for (let turn = i - size; turn >= from; turn--) {
    const low = back(candles[turn]);
    const isLowest = Array.from({ length: size }, (_, n) => n + 1).every(n => candles[turn - n] && back(candles[turn - n]) > low && back(candles[turn + n]) >= low);
    if (isLowest) return side * low - side * 1e-6;
  }
  return NaN;
};

describe('a moving stop against a second version of it', () => {
  const WAYS: Way[] = [{ kind: 'percent', size: 1.2 }, { kind: 'steps', size: 0.5 }, { kind: 'atr', size: 2.5 }, { kind: 'candles', size: 4 }, { kind: 'swing', size: 2 }, { kind: 'average', size: 20 }];
  it.each(WAYS.flatMap(way => [1, 2, 3, 4].map(seed => [way.kind, seed, way] as const)))('moves it the same by %s on made-up prices %i', (_, seed, way) => {
    const { candles, buys, sells } = madeUp(seed * 104729);
    const byHand: number[] = [];
    let i = 1;
    while (i < candles.length) {
      const side = buys.includes(i - 1) === sells.includes(i - 1) ? 0 : buys.includes(i - 1) ? 1 : -1;
      if (side === 0) { i++; continue; }
      const entry = candles[i].open;
      const risk = entry * 0.01;
      const from = i;
      let stop = entry - side * risk;
      let exit = candles[candles.length - 1].close;
      for (; i < candles.length; i++) {
        const c = candles[i];
        if (side * (c.open - stop) <= 0) { exit = c.open; break; }
        if (side * ((side > 0 ? c.low : c.high) - stop) <= 0) { exit = stop; break; }
        const next = Number(stopAt(candles, way, side, entry, risk, from, i).toFixed(6));
        // Only those that wait for the close leave out a level that the price is past
        if (side * (next - stop) > 0 && (way.kind === 'percent' || way.kind === 'steps' || side * (c.close - next) > 0)) stop = next;
      }
      i++;
      byHand.push((side * (exit - entry)) / risk);
    }
    const setup: StrategySetup = { ...DEFAULT_SETUP, stopKind: 'percent', stopSize: 1, targetR: null, exitsOnOpposite: false, costPct: 0, trail: way };
    const { trades } = runStrategy(setup, candles, { buys, sells }, 0, { seconds: 3600 }, 6);
    expect(trades.length).toBeGreaterThan(5);
    expect(trades.some(t => t.reason === 'trail' && t.r > 0)).toBe(true);
    expect(trades).toHaveLength(byHand.length);
    trades.forEach((t, n) => expect(t.r).toBeCloseTo(byHand[n], 3));
  });
});

describe('the strategy test against a second version of it', () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('gives the same trades and balance on made-up prices %i', seed => {
    const { candles, buys, sells, random } = madeUp(seed * 7919);
    const numbers = { stopSize: 0.5 + random() * 3, targetR: 0.5 + random() * 3, costPct: random() * 0.1, riskPct: 1, balance: 10_000 };
    const setup = { ...DEFAULT_SETUP, ...numbers, stopKind: 'range' as const, targetKind: 'R' as const, side: 'both' as const, exitsOnOpposite: false, trailR: null, partR: null, breakEvenR: null, hours: null, daysOff: [], maxPerDay: null, maxCandles: null };
    const mine = simulate(candles, new Set(buys), new Set(sells), numbers);
    const theirs = runStrategy(setup, candles, { buys, sells }, 0, { seconds: 3600 }, 2);
    expect(theirs.trades.length).toBeGreaterThan(5);
    expect(theirs.trades).toHaveLength(mine.results.length);
    theirs.trades.forEach((t, i) => expect(t.r).toBeCloseTo(mine.results[i], 8));
    expect(theirs.endBalance).toBeCloseTo(mine.balance, 4);
  });
});
