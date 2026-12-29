// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { Candle } from './engine';
import { findMarket, findTimeframe, MARKETS, TIMEFRAMES } from './markets';
import { loadRange } from './prices';
import { addPart, calculateRecipe, emptyRecipe, MICHAELS_BANDS, ruleText, TEMPLATES } from './recipe';
import {
  cleanSetup, DEFAULT_SETUP, judge, nearestPeriod, periodsFor, readStrategies, runStrategy, saveStrategies, StrategySetup, suggestSignals, toBacktests, warmUpCandles, withSignals,
} from './strategy';

const HOUR = { seconds: 3600 };
/** Candles given as [open, high, low, close], after 14 quiet ones with a range of 2 around 100 */
const chart = (...rows: number[][]): Candle[] =>
  [...Array.from({ length: 14 }, () => [100, 101, 99, 100]), ...rows].map(([open, high, low, close], i) => ({ time: i * 3600, open, high, low, close, volume: 1 }));
const setup = (change: Partial<StrategySetup> = {}): StrategySetup => ({ ...DEFAULT_SETUP, stopSize: 1, targetR: 2, costPct: 0, exitsOnOpposite: false, ...change });
const run = (candles: Candle[], signals: { buys?: number[]; sells?: number[] }, change?: Partial<StrategySetup>) =>
  runStrategy(setup(change), candles, { buys: [], sells: [], ...signals }, 0, HOUR, 2);

describe('trading the signals', () => {
  it('opens at the next candle’s opening price, not at the signal’s', () => {
    const { trades, endBalance, winRate } = run(chart([103, 104, 102.5, 104], [104, 108, 104, 107]), { buys: [13] });
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ position: { entry: 103, initialStop: 101, target: 107, openedAt: 14 * 3600 }, exit: { price: 107 }, reason: 'target', r: 2 });
    expect(endBalance).toBeCloseTo(10_200);
    expect(winRate).toBe(100);
  });

  it('counts the stop when a candle reaches both levels', () => {
    expect(run(chart([100, 110, 90, 105]), { buys: [13] }).trades[0]).toMatchObject({ reason: 'stop', r: -1 });
  });

  it('fills at the open when price jumps past the stop', () => {
    expect(run(chart([100, 100.5, 99.5, 100], [94, 95, 93, 94]), { buys: [13] }).trades[0]).toMatchObject({ exit: { price: 94 }, r: -3 });
  });

  it('ignores a signal on the last candle, which has no next price yet', () => {
    expect(run(chart(), { buys: [13] }).trades).toEqual([]);
  });

  it('takes one trade at a time', () => {
    const quiet = Array.from({ length: 5 }, () => [100, 100.5, 99.5, 100]);
    expect(run(chart(...quiet), { buys: [13, 15, 17] }).trades).toHaveLength(1);
  });

  it('turns around on the opposite signal when asked to', () => {
    const candles = chart([100, 101, 99.5, 101], [101, 101.5, 100.5, 101], [101, 101, 100, 100]);
    const { trades } = run(candles, { buys: [13], sells: [14] }, { exitsOnOpposite: true });
    expect(trades).toMatchObject([
      { position: { direction: 'long' }, exit: { price: 101, time: 15 * 3600 }, reason: 'signal', r: 0.5 },
      { position: { direction: 'short', entry: 101, openedAt: 15 * 3600 }, reason: 'end' },
    ]);
    expect(run(candles, { buys: [13], sells: [14] }, { exitsOnOpposite: true, side: 'buy' }).trades).toHaveLength(1);
    expect(run(candles, { buys: [13], sells: [14] }).trades).toMatchObject([{ reason: 'end' }]);
  });

  it('does nothing when buy and sell come at once', () => {
    expect(run(chart([100, 101, 99, 100]), { buys: [13], sells: [13] }).trades).toEqual([]);
  });

  it('takes costs off both ways', () => {
    const { trades, costs, endBalance } = run(chart([100, 104, 100, 104]), { buys: [13] }, { costPct: 0.1 });
    // 0.1% of 100 and of 104 is 0.204, on a risk of 2
    expect(trades[0].r).toBeCloseTo(2 - 0.102);
    expect(costs).toBeCloseTo(10.2);
    expect(endBalance).toBeCloseTo(10_189.8);
  });

  it('trails the stop from the next candle on', () => {
    const { trades } = run(chart([100, 103, 100, 103], [103, 106, 103, 106], [106, 106, 103, 103]), { buys: [13] }, { targetR: null, trailR: 1 });
    expect(trades[0]).toMatchObject({ exit: { price: 104 }, reason: 'trail', r: 2 });
  });

  it('counts how far open trades were down', () => {
    const { drawdownPct, returnPct } = run(chart([100, 100, 98.5, 99], [99, 104, 99, 104]), { buys: [13] });
    expect(returnPct).toBeCloseTo(2);
    expect(drawdownPct).toBeCloseTo(0.75);
  });

  it('starts at the chosen moment and reports what the market did', () => {
    const candles = chart([100, 104, 100, 104], [104, 105, 103, 104], [104, 110, 104, 110]);
    const result = runStrategy(setup(), candles, { buys: [13, 15], sells: [] }, 15 * 3600, HOUR, 2);
    expect(result.trades.map(t => t.position.openedAt)).toEqual([16 * 3600]);
    expect(result.holdPct).toBeCloseTo((110 / 104 - 1) * 100);
  });

  it('stops when the account is empty', () => {
    const { endBalance, drawdownPct, trades } = run(chart([100, 100, 90, 90], [90, 91, 80, 85], [85, 90, 80, 85]), { buys: [13, 14, 15] }, { riskPct: 100 });
    expect([endBalance, drawdownPct, trades.length]).toEqual([0, 100, 1]);
  });
});

describe('a whole test', () => {
  let price = 100;
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const candles = Array.from({ length: 900 }, (_, i): Candle => {
    const open = price;
    price *= 1 + (random() - 0.5) * 0.02 + Math.sin(i / 25) * 0.003;
    return { time: 1_699_920_000 + i * 3600, open, close: price, high: Math.max(open, price) * 1.002, low: Math.min(open, price) * 0.998, volume: 1000 };
  });
  const test = async (recipe: typeof MICHAELS_BANDS.recipe, shown: Candle[]) => {
    const { buys, sells } = await calculateRecipe(recipe, shown, 3600, { timeframe: '60', timezone: 'Etc/UTC', session: '24x7', tickerid: 'BTC/USD', currency: 'USD', mintick: 0.01, symbolType: 'crypto', lastBarConfirmed: true, now: 0 }, loadIndicator as never);
    return runStrategy(cleanSetup(null), shown, { buys, sells }, 0, HOUR, 2).trades;
  };

  it('gives the same trades when later prices are not there yet', async () => {
    for (const { recipe } of TEMPLATES) {
      const ready = withSignals(recipe, null);
      const full = await test(ready, candles);
      const early = await test(ready, candles.slice(0, 600));
      const settled = early.filter(t => t.reason !== 'end');
      expect(settled.length, recipe.name).toBeGreaterThan(0);
      expect(settled, recipe.name).toEqual(full.slice(0, settled.length));
    }
  });
});

describe('rules for an indicator without signals', () => {
  const texts = (recipe = emptyRecipe()) => { const s = suggestSignals(recipe); return [...s.buy, ...s.sell].map(r => ruleText(recipe, r)); };
  it('trades the band, the crossing or the pattern', () => {
    expect(texts(MICHAELS_BANDS.recipe)).toEqual(['EMA 12 crosses above EMA 21', 'EMA 12 crosses below EMA 21']);
    expect(texts(addPart(emptyRecipe(), 'ema', { inputs: { length: 50 } }))).toEqual(['Price crosses above EMA 50', 'Price crosses below EMA 50']);
    expect(texts(addPart(emptyRecipe(), 'rsi'))).toEqual(['RSI 14 crosses above 30', 'RSI 14 crosses below 70']);
    expect(texts(addPart(emptyRecipe(), 'engulfing-bullish'))).toEqual(['Engulfing (bullish) appears']);
    expect(texts()).toEqual([]);
  });
  it('keeps the indicator’s own rules and drops ones that no longer fit', () => {
    const own = TEMPLATES[2].recipe;
    expect(withSignals(own, null).signals).toEqual(own.signals);
    expect(withSignals(own, { buy: [{ left: 'p9:gone', test: 'rising', right: 0 }], sell: [] }).signals).toEqual({ buy: [], sell: [] });
  });
});

describe('the verdict', () => {
  const base = run(chart([100, 104, 100, 104]), { buys: [13] });
  const many = Array.from({ length: 40 }, () => base.trades[0]);
  const good = { ...base, trades: many, returnPct: 20, endBalance: 12_000, drawdownPct: 8, halves: [{ trades: 20, winRate: 50, totalR: 5 }, { trades: 20, winRate: 50, totalR: 5 }] as typeof base.halves };
  it('is only good for enough, steady trades', () => {
    expect(judge(good).tone).toBe('good');
    expect(judge(base).title).toMatch(/too few/);
    expect(judge({ ...good, halves: [good.halves[0], { trades: 20, winRate: 30, totalR: -2 }] }).title).toMatch(/not steady/);
    expect(judge({ ...good, drawdownPct: 45 }).tone).toBe('mixed');
    expect(judge({ ...good, returnPct: -5, trades: many.map(t => ({ ...t, r: -0.1, costR: 0.2 })) }).title).toMatch(/Fees/);
    expect(judge({ ...good, returnPct: -5, trades: many.map(t => ({ ...t, r: -0.3, costR: 0.2 })) }).title).toMatch(/lost/);
  });
});

describe('what is saved', () => {
  beforeEach(() => localStorage.clear());
  it('comes back, and nonsense does not', () => {
    const mine = cleanSetup({ marketId: 'eth', timeframeId: '4h', days: 730, targetR: null, trailR: 1.5 });
    const kept = { id: 'a', name: 'Mine', setup: mine, from: 1, to: 2, trades: 40, returnPct: 3, winRate: 50, drawdownPct: 4 };
    saveStrategies(mine, [kept]);
    expect(readStrategies()).toEqual({ setup: mine, kept: [kept] });
    localStorage.setItem('strategy_tests', JSON.stringify({ setup: { marketId: 'x', timeframeId: '9', stopSize: -1, days: 'z' }, kept: [null, 5, { id: 'b' }] }));
    expect(readStrategies()).toEqual({ setup: DEFAULT_SETUP, kept: [] });
    localStorage.setItem('strategy_tests', '{oops');
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    expect(readStrategies().kept).toEqual([]);
  });
  it('becomes rows for a trading system, after costs', () => {
    const { trades } = run(chart([100, 104, 100, 104]), { buys: [13] }, { costPct: 0.1 });
    expect(toBacktests(trades, findMarket('btc'), findTimeframe('1h'))).toMatchObject([{ tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, exitPrice: 104, rMultiple: 1.9, outcome: 'win', tags: ['Strategy test'] }]);
  });
});

describe('periods and prices', () => {
  it('offers a period for every market and candle size', () => {
    MARKETS.forEach(m => TIMEFRAMES.forEach(t => expect(periodsFor(m, t).length, `${m.id} ${t.id}`).toBeGreaterThan(0)));
    expect(nearestPeriod(1825, findMarket('btc'), findTimeframe('1m'))).toBe(30);
  });
  it('leaves out periods that a new market has no prices for', () => {
    const fresh = { ...findMarket('btc'), since: '2026-07-01' };
    const labels = (id: string) => periodsFor(fresh, findTimeframe(id), Date.parse('2026-12-29')).map(p => p.label);
    expect(labels('1h')).toEqual(['1 week', '1 month', '3 months', '6 months', '1 year']);
    expect(labels('1d')).toEqual(['3 months', '6 months', '1 year']);
    expect(periodsFor({ ...fresh, since: '2026-12-01' }, findTimeframe('1d'), Date.parse('2026-12-29')).map(p => p.label)).toEqual(['3 months']);
  });
  it('loads more for slow averages on longer candles', () => {
    const slow = addPart(emptyRecipe(), 'ema', { inputs: { length: 200 }, timeframe: 86400 });
    expect(warmUpCandles(slow, findMarket('btc'), findTimeframe('1h'))).toBe(14_400);
    expect(warmUpCandles(emptyRecipe(), findMarket('btc'), findTimeframe('1h'))).toBe(300);
  });
  it('puts the pieces in order and does not load them twice', async () => {
    const fetched = vi.fn(async (url: string) => {
      const q = new URL(url).searchParams;
      const [from, to] = [Number(q.get('startTime')), Number(q.get('endTime'))];
      await new Promise(r => setTimeout(r, Math.random() * 5));
      const rows = [];
      for (let t = Math.ceil(from / 3_600_000) * 3_600_000; t <= to; t += 3_600_000) rows.push([t, '1', '1', '1', '1', '1']);
      return { status: 200, json: async () => rows };
    });
    vi.stubGlobal('fetch', fetched);
    const from = Math.floor(Date.now() / 3_600_000) * 3600 - 4500 * 3600;
    const [btc, hour] = [findMarket('btc'), findTimeframe('1h')];
    const all = await loadRange(btc, hour, from);
    expect(all.map(c => c.time)).toEqual(Array.from({ length: 4500 }, (_, i) => from + i * 3600));
    const calls = fetched.mock.calls.length;
    expect((await loadRange(btc, hour, from + 36_000)).length).toBe(4490);
    expect(fetched.mock.calls.length).toBe(calls);
    vi.unstubAllGlobals();
  });
});
