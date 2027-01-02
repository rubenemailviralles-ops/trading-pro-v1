// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { Candle } from './engine';
import { findMarket, findTimeframe, MARKETS, TIMEFRAMES } from './markets';
import { loadRange } from './prices';
import { addPart, calculateRecipe, emptyRecipe, MICHAELS_BANDS, Recipe, ruleText, TEMPLATES } from './recipe';
import {
  cleanSetup, DEFAULT_SETUP, describedSetup, isOpenAt, judge, nearestPeriod, periodsFor, pipOf, readStrategies, runStrategy, saveStrategies, SESSIONS, StrategySetup, suggestSignals, toBacktests, warmUpCandles, withSignals,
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

  it('keeps one way of moving the stop, in sizes that make sense', () => {
    expect(cleanSetup({ trail: { kind: 'average', size: 20.4 }, trailR: 2 })).toMatchObject({ trail: { kind: 'average', size: 20 }, trailR: null });
    expect(cleanSetup({ trail: { kind: 'other' as 'atr', size: 3 }, trailR: 2 })).toMatchObject({ trail: null, trailR: 2 });
    expect(cleanSetup({ trail: { kind: 'atr', size: 900 } }).trail).toEqual({ kind: 'atr', size: 20 });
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

describe('ways out and limits', () => {
  const quiet = (count: number) => Array.from({ length: count }, () => [100, 100.5, 99.5, 100]);
  const none = { stopKind: 'percent' as const, stopSize: 10, targetR: null };

  it('puts the stop where it was asked for', () => {
    const entryStop = (change: Partial<StrategySetup>, stopLine?: number[]) => runStrategy(setup(change), chart(...quiet(2)), { buys: [13], sells: [], stopLine }, 0, HOUR, 2).trades[0]?.position.initialStop;
    expect(entryStop({ stopKind: 'swing', stopSize: 5 })).toBe(99);
    expect(entryStop({ stopKind: 'percent', stopSize: 3 })).toBeCloseTo(97);
    expect(entryStop({ stopKind: 'pips', stopSize: 4, marketId: 'btc' })).toBe(96);
    expect(entryStop({ stopKind: 'line', stopRef: 'p1:plot0' }, Array(16).fill(98.5))).toBe(98.5);
    // A line on the wrong side of price can't be a stop
    expect(entryStop({ stopKind: 'line', stopRef: 'p1:plot0' }, Array(16).fill(102))).toBeUndefined();
  });

  it('counts pips the way the market does', () => {
    expect(pipOf(findMarket('eurusdt'))).toBe(0.0001);
    expect(pipOf(MARKETS.find(m => m.pair === 'USD/JPY')!)).toBe(0.01);
    expect(pipOf(findMarket('gold'))).toBe(0.1);
  });

  it('measures the target in percent or pips', () => {
    expect(run(chart(...quiet(1)), { buys: [13] }, { targetR: 4, targetKind: 'percent' }).trades[0].position.target).toBeCloseTo(104);
    expect(run(chart(...quiet(1)), { buys: [13] }, { targetR: 7, targetKind: 'pips' }).trades[0].position.target).toBe(107);
  });

  it('closes on an exit rule at the next opening price', () => {
    const result = runStrategy(setup(none), chart(...quiet(2), [101, 102, 100, 101]), { buys: [13], sells: [], closeBuys: [15] }, 0, HOUR, 2);
    expect(result.trades[0]).toMatchObject({ reason: 'rule', exit: { price: 101, time: 16 * 3600 } });
  });

  it('closes after a number of candles', () => {
    expect(run(chart(...quiet(6)), { buys: [13] }, { ...none, maxCandles: 3 }).trades[0]).toMatchObject({ reason: 'time', exit: { time: 17 * 3600 } });
  });

  it('moves the stop to the entry once it is far enough ahead', () => {
    const candles = chart([100, 102.5, 100, 102], [102, 102, 99, 99.5]);
    expect(run(candles, { buys: [13] }, { targetR: 5, breakEvenR: 1 }).trades[0]).toMatchObject({ reason: 'even', r: 0 });
    expect(run(candles, { buys: [13] }, { targetR: 5 }).trades[0].reason).not.toBe('even');
  });

  it('opens no more trades a day than allowed', () => {
    const candles = chart(...quiet(9));
    const buys = [13, 15, 17, 19];
    expect(run(candles, { buys }, { ...none, maxCandles: 1 }).trades).toHaveLength(4);
    expect(run(candles, { buys }, { ...none, maxCandles: 1, maxPerDay: 2 }).trades).toHaveLength(2);
  });

  it('keeps to the hours of a session, also in summer time', () => {
    const at = (iso: string) => Date.parse(iso) / 1000;
    const london = { hours: SESSIONS.find(s => s.name === 'London')!, daysOff: [] };
    expect(isOpenAt(london, at('2025-01-15T07:30Z'))).toBe(false);
    expect(isOpenAt(london, at('2025-07-15T07:30Z'))).toBe(true);
    expect(isOpenAt({ hours: null, daysOff: [5] }, at('2025-01-17T12:00Z'))).toBe(false);
    const overnight = { hours: { from: 1320, to: 120, zone: 'UTC', name: '' }, daysOff: [] };
    expect(isOpenAt(overnight, at('2025-01-15T23:00Z'))).toBe(true);
    expect(isOpenAt(overnight, at('2025-01-15T12:00Z'))).toBe(false);
  });

  it('starts a described strategy without what is left of the one before', () => {
    const before = { ...DEFAULT_SETUP, marketId: 'gold', riskPct: 3, trailR: 1, hours: SESSIONS[0], maxPerDay: 1 };
    const { setup: next, assumed } = describedSetup(before, 'mine', { stopKind: 'pips', stopSize: 10, targetR: 3 });
    expect(next).toMatchObject({ recipeId: 'mine', marketId: 'gold', riskPct: 3, trailR: null, hours: null, maxPerDay: null, stopKind: 'pips', stopSize: 10, targetR: 3, exitsOnOpposite: false });
    expect(assumed).toEqual([]);
    expect(describedSetup(before, 'mine', {}).assumed).toHaveLength(2);
  });

  it('cleans what an older version saved', () => {
    expect(cleanSetup({ stopKind: 'percent', stopSize: 3 })).toMatchObject({ exits: { buy: [], sell: [] }, targetKind: 'R', hours: null, daysOff: [], maxPerDay: null });
    expect(cleanSetup({ hours: { from: 1, to: 2, zone: 'Not/AZone', name: '' } }).hours).toBeNull();
  });
});

describe('rules on price alone', () => {
  const candles = chart([100, 104, 100, 103], [103, 104, 98, 99]);
  const signals = (buy: Recipe['signals']['buy']) => calculateRecipe({ ...emptyRecipe(), signals: { buy, sell: [] } }, candles, 3600, {}, loadIndicator).then(r => r.buys);

  it('knows the high of the last candles, without the one that breaks it', async () => {
    expect(await signals([{ left: 'close', test: 'crosses-above', right: 'highest@5' }])).toEqual([14]);
    expect(await signals([{ left: 'low', test: 'below', right: 'lowest@5' }])).toEqual([15]);
  });

  it('takes any of the sets, and remembers what came just before', async () => {
    const up = { left: 'close', test: 'crosses-above', right: 'highest@5' } as const;
    const down = { left: 'low', test: 'below', right: 'lowest@5' } as const;
    expect(await signals([up, down])).toEqual([]);
    expect(await signals([up, { ...down, or: true }])).toEqual([14, 15]);
    expect(await signals([{ ...up, within: 3 }, down])).toEqual([15]);
  });
});

it('saves tested trades without asking for a note on each', () => {
  const { trades } = run(chart([100, 110, 90, 105]), { buys: [13] });
  const [saved] = toBacktests(trades, findMarket('btc'), findTimeframe('1h'));
  expect(saved.closedBy).toBe('stop');
  expect(saved.needsNote).toBeUndefined();
});

describe('closing in parts', () => {
  const part = (pct: number, size: number) => ({ pct, kind: 'R' as const, size });

  it('closes each part at its own distance and the rest at the target', () => {
    const [trade] = run(chart([100, 103, 99.5, 102], [102, 105, 101, 104], [104, 109, 103, 108]), { buys: [13] }, { parts: [part(50, 1), part(25, 2)], targetR: 4 }).trades;
    expect(trade.parts?.map(p => [p.price, p.share])).toEqual([[102, 0.5], [104, 0.25]]);
    expect(trade).toMatchObject({ reason: 'target', exit: { price: 108 } });
    expect(trade.r).toBeCloseTo(0.5 * 1 + 0.25 * 2 + 0.25 * 4);
  });

  it('ends the trade when the parts add up to all of it', () => {
    const { trades } = run(chart([100, 103, 99.5, 102], [102, 105, 101, 104]), { buys: [13] }, { parts: [part(50, 1), part(50, 2)], targetR: null });
    expect(trades[0]).toMatchObject({ reason: 'target', exit: { price: 104 } });
    expect(trades[0].r).toBeCloseTo(1.5);
  });

  it('moves the stop to the entry after the first part, and counts a gap past it as a loss', () => {
    const own = { parts: [part(50, 1)], isEvenAfterPart: true, targetR: 5 };
    expect(run(chart([100, 103, 99.5, 102], [102, 102, 99, 100]), { buys: [13] }, own).trades[0]).toMatchObject({ reason: 'even', r: 0.5 });
    const [gapped] = run(chart([100, 103, 99.5, 102], [99, 99.5, 98.5, 99]), { buys: [13] }, own).trades;
    expect(gapped).toMatchObject({ reason: 'stop', exit: { price: 99 } });
    expect(gapped.r).toBeCloseTo(0.25);
  });

  it('closes a part on a line, and never where the line is on the losing side', () => {
    const own = { parts: [{ pct: 50, kind: 'line' as const, ref: 'x' }], targetR: null };
    const candles = chart([100, 103, 99.5, 102], [102, 105, 101, 104]);
    const at = (price: number) => runStrategy(setup(own), candles, { buys: [13], sells: [], partLines: [{ long: candles.map(() => price) }] }, 0, HOUR, 2).trades[0];
    expect(at(104).parts).toMatchObject([{ price: 104 }]);
    expect(at(99.8).parts).toBeUndefined();
  });

  it('keeps what was saved when there could only be one part', () => {
    expect(cleanSetup({ partR: 1.5, partPct: 40 } as never).parts).toEqual([{ kind: 'R', size: 1.5, pct: 40 }]);
    expect(cleanSetup({ partR: null, partPct: 50 } as never).parts).toEqual([]);
    expect(cleanSetup({ parts: [{ pct: -5 }, null, { pct: 50, kind: 'line', ref: 'vwap' }] } as never).parts).toEqual([{ pct: 50, kind: 'line', ref: 'vwap' }]);
  });
});

describe('the size of the next trade', () => {
  const loss = [100, 100.5, 97, 98];
  const win = [100, 105, 99, 104];
  const risks = (own: Partial<StrategySetup>, ...rows: number[][]) => {
    const candles = chart(...rows);
    return run(candles, { buys: rows.map((_, i) => 13 + i) }, { stopKind: 'percent', stopSize: 2, ...own }).trades.map(t => Number(t.riskPct.toFixed(2)));
  };
  const sizing = { after: 'loss' as const, count: 1, kind: 'times' as const, by: 2, steps: null };

  it('doubles after each loss, from the balance before the first, and goes back after a win', () => {
    const [a, b, c, d] = run(chart(loss, loss, win, win), { buys: [13, 14, 15, 16] }, { stopKind: 'percent', stopSize: 2, sizing }).trades;
    expect([a.money, b.money, c.money]).toEqual([-100, -200, 800].map(n => expect.closeTo(n, 6)));
    expect(d.riskPct).toBeCloseTo(1);
  });

  it('stops growing at the most steps, and waits for as many losses as were said', () => {
    expect(risks({ sizing: { ...sizing, kind: 'add', by: 1, steps: 2 } }, loss, loss, loss, loss)).toEqual([1, 2, 3, 3]);
    expect(risks({ sizing: { ...sizing, by: 0.5, count: 2 } }, loss, loss, loss, win, loss)).toEqual([1, 1, 0.5, 0.5, 1]);
  });

  it('keeps trading when each loss takes a part of the risk off', () => {
    expect(risks({ sizing: { ...sizing, kind: 'add', by: -0.5 } }, loss, loss, loss, loss, win, loss)).toEqual([1, 0.5, 0.1, 0.1, 0.1, 1]);
  });

  it('risks the same money each time when asked to, and never more than there is', () => {
    const { trades } = run(chart(loss, loss, loss), { buys: [13, 14, 15] }, { stopKind: 'percent', stopSize: 2, isRiskFixed: true });
    expect(trades.map(t => t.money)).toEqual([-100, -100, -100].map(n => expect.closeTo(n, 6)));
    const ruined = run(chart(...Array.from({ length: 8 }, () => loss)), { buys: [13, 14, 15, 16, 17, 18, 19, 20] }, { stopKind: 'percent', stopSize: 2, riskPct: 10, sizing });
    expect(ruined.endBalance).toBe(0);
    expect(ruined.trades).toHaveLength(4);
  });
});
