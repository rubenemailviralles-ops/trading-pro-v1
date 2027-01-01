// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Candle } from './engine';
import { DEFAULT_SETUP, runStrategy } from './strategy';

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

describe('the strategy test against a second version of it', () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('gives the same trades and balance on made-up prices %i', seed => {
    let state = seed * 7919;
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
