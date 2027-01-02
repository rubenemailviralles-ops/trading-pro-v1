// @vitest-environment jsdom
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { describe, expect, it } from 'vitest';
import { recipeOfCode } from '../code/recipeOf';
import { runCode } from '../code/run';
import { readStrategy } from './describe';
import type { Candle } from './engine';
import { findMarket, findTimeframe } from './markets';
import { rulesText } from './recipe';
import { DEFAULT_SETUP, describedSetup } from './strategy';
import { findBest, Found, judgeFound, keepsOrder, knobsOf, Prices, Strategy, sureness, usualKnobs } from './tune';

const market = findMarket('btc');
const strategy = (text: string): Strategy => {
  const { recipe, setup } = readStrategy(text, market, 'UTC');
  return { recipe, setup: describedSetup(DEFAULT_SETUP, recipe.id, setup).setup };
};
const CROSS = 'Buy when the 9 EMA crosses above the 21 EMA. Sell when it crosses below. Stop 2 ATR, target 2R.';
const madeUp = (count: number, seed = 11): Candle[] => {
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let price = 60_000;
  return Array.from({ length: count }, (_, i) => {
    const open = price;
    price = open * (1 + (random() - 0.5) * 0.012 + Math.sin(i / 23) * 0.0016);
    return { time: 1_750_032_000 + i * 3600, open, close: price, high: Math.max(open, price) * (1 + random() * 0.003), low: Math.min(open, price) * (1 - random() * 0.003), volume: 50 + random() * 100 };
  });
};
const pricesOf = (candles: Candle[]): Prices => ({ candles, market, timeframe: findTimeframe('1h'), from: candles[300].time, to: candles[candles.length - 1].time + 3600 });
const search = (s: Strategy, ids: string[], candles: Candle[]) => findBest(s, knobsOf(s).filter(k => ids.includes(k.id)), pricesOf(candles), loadIndicator);

describe('what can be varied', () => {
  it('finds the lengths, the stop and the target', () => {
    const knobs = knobsOf(strategy(CROSS));
    expect(knobs.map(k => [k.name, k.own])).toEqual([['EMA 9 length', 9], ['EMA 21 length', 21], ['Stop loss, in average candles', 2], ['Take profit', 2]]);
    expect(knobs[0].values).toEqual([5, 7, 9, 14, 18]);
    expect(usualKnobs(knobs)).toHaveLength(3);
  });

  it('moves the level of a sell rule along with that of the buy rule', () => {
    const own = strategy('Buy when RSI drops below 30. Sell when RSI goes above 70. Stop 2%, target 2R.');
    const level = knobsOf(own).find(k => k.id.startsWith('level'))!;
    expect(knobsOf(own).filter(k => k.id.startsWith('level'))).toHaveLength(1);
    const { recipe } = level.apply(own, 24);
    expect([rulesText(recipe, recipe.signals.buy), rulesText(recipe, recipe.signals.sell)]).toEqual(['RSI 14 crosses below 24', 'RSI 14 crosses above 76']);
    expect(own.recipe.signals.buy[0].right).toBe(30);
  });

  it('varies how many candles a breakout looks back over, in all rules at once', () => {
    const own = strategy('Buy when price breaks the 20 day high. Exit when price breaks the 10 day low. Short when price breaks the 20 day low and exit when it breaks the 10 day high. Stop loss is 2 ATR.');
    const changed = knobsOf(own).find(k => k.id === 'span@20')!.apply(own, 40);
    expect(JSON.stringify(changed)).not.toContain('@20');
    expect(JSON.stringify(changed)).toContain('highest@40');
    expect(JSON.stringify(changed.setup.exits)).toContain('lowest@10');
  });

  it('never lets the fast average become the slow one', () => {
    const own = strategy(CROSS);
    const [fast, slow] = knobsOf(own);
    expect(keepsOrder(own.recipe, fast.apply(own, 18).recipe)).toBe(true);
    expect(keepsOrder(own.recipe, slow.apply(fast.apply(own, 18), 16).recipe)).toBe(false);
  });
});

describe('the search', () => {
  it('is not changed by anything that happens on the unseen prices', async () => {
    const candles = madeUp(4000);
    const split = 300 + Math.round(3700 * 0.7);
    const other = [...candles.slice(0, split), ...madeUp(4000, 99).slice(split)];
    const own = strategy(CROSS);
    const ids = knobsOf(own).slice(0, 3).map(k => k.id);
    const [a, b] = [await search(own, ids, candles), await search(own, ids, other)];
    expect(a.best).toEqual(b.best);
    expect(a.searched).toEqual(b.searched);
    expect(a.values.map(v => v.rows)).toEqual(b.values.map(v => v.rows));
    if (a.unseen) expect(a.unseen).not.toEqual(b.unseen);
    expect(a.tried).toBeLessThan(5 * 5 * 6); // some would turn the averages around
    expect(a.searched.best.totalR).toBeGreaterThanOrEqual(a.searched.own.totalR);
  });

  it('finds the setting that fits the prices', async () => {
    // Steps of exactly 1 up after each signal and then back: a target beyond that is never reached
    const own = strategy('Buy when the 3 EMA crosses above the 9 EMA. Stop 1%, target 8R.');
    own.setup = { ...own.setup, costPct: 0, exitsOnOpposite: false };
    const candles = Array.from({ length: 4000 }, (_, i): Candle => {
      const at = (n: number) => 100 + 3 * Math.sin(n / 12);
      return { time: 1_750_032_000 + i * 3600, open: at(i), close: at(i + 1), high: Math.max(at(i), at(i + 1)) + 0.05, low: Math.min(at(i), at(i + 1)) - 0.05, volume: 1 };
    });
    const found = await search(own, ['target'], candles);
    expect(found.changes[0].value).toBeLessThan(8);
    expect(found.unseen!.best.totalR).toBeGreaterThan(found.unseen!.own.totalR);
    expect(judgeFound(found)).toMatchObject({ isAdvised: true });
  });

  it('varies the inputs of code that makes its own trades, and nothing else', async () => {
    const candles = madeUp(2500);
    const source = { language: 'pine' as const, inputs: {}, text: '//@version=5\nstrategy("Cross", overlay=true)\nfast = input.int(9, "Fast")\nslow = input.int(21, "Slow")\na = ta.ema(close, fast)\nb = ta.ema(close, slow)\nif ta.crossover(a, b)\n    strategy.entry("L", strategy.long)\nif ta.crossunder(a, b)\n    strategy.entry("S", strategy.short)\nplot(a)\nplot(b)' };
    const result = await runCode(source, candles, { pair: 'BTC/USDT', digits: 2, seconds: 3600, category: 'crypto', isLive: false });
    const own: Strategy = { recipe: recipeOfCode(source, result, candles), setup: { ...DEFAULT_SETUP, isOwnTrades: true, trailR: 1 } };
    const knobs = knobsOf(own);
    expect(knobs.map(k => k.own)).toEqual([9, 21]);
    const found = await search(own, [knobs[1].id], candles);
    expect(found.tried).toBe(5);
    expect(found.searched.own.trades).toBeGreaterThan(20);
    expect(new Set(found.values[0].rows.map(r => r.averageR)).size).toBeGreaterThan(2);
  }, 20_000);

  it('can be stopped', async () => {
    const own = strategy(CROSS);
    await expect(findBest(own, knobsOf(own).slice(0, 3), pricesOf(madeUp(4000)), loadIndicator, undefined, AbortSignal.abort())).rejects.toThrow();
  });
});

it('trusts many small wins more than a few that differ a lot', () => {
  expect(sureness(Array.from({ length: 100 }, (_, i) => (i % 2 ? 2 : -1)))).toBeGreaterThan(sureness([10, -1, -1, -1, -1, -1, -1, -1]));
  expect(sureness([1])).toBe(0);
});

describe('the verdict', () => {
  const score = (trades: number, totalR: number, sure = 2) => ({ sure, trades, totalR, averageR: totalR / trades, winRate: 50, drawdownPct: 5 });
  const found = (unseen: Found['unseen'], more: Partial<Found> = {}) => ({ unseen, searched: { own: score(50, 2), best: score(50, 20) }, counted: 100, tried: 100, ...more }) as Found;
  it.each([
    ['They held up', true, found({ own: score(40, 1), best: score(40, 9) })],
    ['Better so far, on few trades', true, found({ own: score(20, 1), best: score(20, 9) })],
    ['Better, but it could be luck', false, found({ own: score(40, -9), best: score(40, 1, 0.2) })],
    ['Keep your own settings', false, found({ own: score(40, 9), best: score(40, 2) })],
    ['That was luck', false, found({ own: score(40, -9), best: score(40, -2) })],
    ['Better, but not checked', false, found({ own: score(4, 1), best: score(4, 9) })],
    ['Your own settings are already the best', false, found(null)],
    ['No settings made money', false, found(null, { searched: { own: score(50, -2), best: score(50, -1) } })],
    ['Too few trades to compare', false, found(null, { counted: 0 })],
  ])('says “%s”', (title, isAdvised, result) => expect(judgeFound(result)).toMatchObject({ title, isAdvised }));
});
