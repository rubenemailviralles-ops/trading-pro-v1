// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { Candle, checkExit, checkLevels, followPrice, groupCandles, Position, rMultiple, toBacktestTrade, trailAfterMove } from './engine';
import { INDICATORS } from './indicators';
import { findMarket, findTimeframe } from './markets';
import { loadAfter, savePriceKey } from './prices';

const candle = (open: number, high: number, low: number, close: number, time = 900): Candle => ({ time, open, high, low, close, volume: 1 });
const long: Position = { direction: 'long', entry: 100, stop: 90, initialStop: 90, target: 120, trailR: null, openedAt: 900 };
const short: Position = { direction: 'short', entry: 100, stop: 110, initialStop: 110, target: 80, trailR: null, openedAt: 900 };

describe('followPrice', () => {
  const open = { ...long, target: null, trailR: 1.5 };

  it('keeps the stop a set distance behind the best price, and never moves it back', () => {
    const moved = followPrice(open, candle(100, 112, 99, 110), 2);
    expect(moved.stop).toBe(97);
    expect(followPrice(moved, candle(110, 111, 104, 105), 2).stop).toBe(97);
    expect(followPrice(open, candle(100, 101, 99, 100), 2).stop).toBe(90);
    expect(followPrice({ ...short, trailR: 1 }, candle(100, 101, 88, 90), 2).stop).toBe(98);
  });

  it('measures by the risk first taken, and leaves a fixed stop alone', () => {
    expect(followPrice({ ...open, stop: 99 }, candle(118, 120, 117, 119), 2).stop).toBe(105);
    expect(followPrice(long, candle(100, 119, 99, 118), 2)).toBe(long);
  });

  it('follows from the new distance after the stop is moved by hand', () => {
    expect(trailAfterMove(open, 110, 105)).toBe(0.5);
    expect(trailAfterMove(long, 110, 105)).toBeNull();
  });

  it('closes a trade without a target at the trailing stop, and says so', () => {
    const moved = followPrice(open, candle(100, 130, 99, 128), 2);
    const exit = checkExit(moved, candle(128, 129, 110, 112), 900)!;
    expect(exit).toMatchObject({ price: 115, reason: 'stop' });
    expect(toBacktestTrade(moved, exit, 'BTC/USD', '15m', 2)).toMatchObject({ rMultiple: 1.5, outcome: 'win', notes: expect.stringContaining('trailing stop') });
  });
});

describe('checkExit', () => {
  it('keeps the trade open between the levels', () => {
    expect(checkExit(long, candle(100, 119, 91, 105), 900)).toBeNull();
    expect(checkExit(short, candle(100, 109, 81, 95), 900)).toBeNull();
  });

  it('closes at the level that was reached', () => {
    expect(checkExit(long, candle(100, 121, 95, 118), 900)).toMatchObject({ price: 120, reason: 'target', time: 1800 });
    expect(checkExit(short, candle(100, 111, 95, 100), 900)).toMatchObject({ price: 110, reason: 'stop' });
  });

  it('counts the stop when one candle reaches both levels', () => {
    expect(checkExit(long, candle(100, 125, 85, 110), 900)).toMatchObject({ price: 90, reason: 'stop' });
    expect(checkExit(short, candle(100, 115, 75, 90), 900)).toMatchObject({ price: 110, reason: 'stop' });
  });

  it('fills at the opening price when the market jumps past a level', () => {
    expect(checkExit(long, candle(84, 88, 80, 86), 900)).toMatchObject({ price: 84, reason: 'stop' });
    expect(checkExit(short, candle(70, 75, 65, 72), 900)).toMatchObject({ price: 70, reason: 'target' });
  });
});

describe('trade results', () => {
  it('measures R against the first stop, even after the stop moves', () => {
    expect(rMultiple({ ...long, stop: 100 } as Position, 115)).toBe(1.5);
    expect(rMultiple(short, 105)).toBe(-0.5);
  });

  it('refuses levels on the wrong side of the price', () => {
    expect(checkLevels('long', 100, 101, null)).toMatch(/below/);
    expect(checkLevels('short', 100, 110, 105)).toMatch(/below/);
    expect(checkLevels('long', 100, NaN, null)).not.toBeNull();
    expect(checkLevels('short', 100, 110, 80)).toBeNull();
  });

  it('writes a row the backtest log understands', () => {
    const openedAt = Date.UTC(2025, 2, 4, 9, 30) / 1000;
    expect(toBacktestTrade({ ...long, openedAt }, { price: 120, time: openedAt + 5400, reason: 'target' }, 'EUR/USD', '15m', 5)).toMatchObject({
      pair: 'EUR/USD', direction: 'long', entryPrice: 100, stopLoss: 90, exitPrice: 120, outcome: 'win', rMultiple: 2,
      date: '2025-03-04', time: '09:30', duration: 90, tags: ['Replay'],
    });
  });
});

it('groups candles without showing hidden prices', () => {
  const candles = [candle(1, 5, 1, 2, 0), candle(2, 9, 2, 3, 900), candle(3, 4, 0, 1, 1800), candle(1, 2, 1, 2, 3600)];
  expect(groupCandles(candles, 3600)).toEqual([
    { time: 0, open: 1, high: 9, low: 0, close: 1, volume: 3 },
    { time: 3600, open: 1, high: 2, low: 1, close: 2, volume: 1 },
  ]);
  expect(candles[0].high).toBe(5);
});

describe('prices', () => {
  afterEach(() => vi.unstubAllGlobals());
  const start = Date.UTC(2025, 0, 6) / 1000;
  const answer = (...bodies: unknown[]) => {
    const fetch = vi.fn(async (_url: string, _options?: RequestInit) => new Response(JSON.stringify(bodies.length > 1 ? bodies.shift() : bodies[0])));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('reads Binance candles', async () => {
    answer([[start * 1000, '1.5', '2', '1', '1.75', '10', 0]]);
    expect(await loadAfter(findMarket('btc'), findTimeframe('15m'), start)).toEqual([{ time: start, open: 1.5, high: 2, low: 1, close: 1.75, volume: 10 }]);
  });

  it('looks past closed days on Twelve Data and reads its times as UTC', async () => {
    savePriceKey('test');
    const fetch = answer(
      { code: 400, message: 'No data is available on the specified dates.', status: 'error' },
      { values: [{ datetime: '2025-01-20 09:15:00', open: '1.1', high: '1.2', low: '1.0', close: '1.15' }] },
    );
    const candles = await loadAfter(findMarket('eurusd'), findTimeframe('15m'), start);
    expect(candles).toEqual([{ time: Date.UTC(2025, 0, 20, 9, 15) / 1000, open: 1.1, high: 1.2, low: 1, close: 1.15, volume: 0 }]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('asks for a new key when Twelve Data refuses it', async () => {
    savePriceKey('wrong');
    answer({ code: 401, message: 'apikey is incorrect', status: 'error' });
    await expect(loadAfter(findMarket('eurusd'), findTimeframe('15m'), start)).rejects.toMatchObject({ needsKey: true });
  });
});

it('can calculate every indicator in the list', async () => {
  let price = 100;
  const bars = Array.from({ length: 1200 }, (_, i) => {
    const open = price;
    price += Math.sin(i / 9) + Math.cos(i * 1.7);
    return { time: (Date.UTC(2025, 0, 6) / 1000 + i * 900) as never, open, high: Math.max(open, price) + 0.5, low: Math.min(open, price) - 0.5, close: price, volume: 100 + (i % 50) };
  });
  const chart = { timeframe: '15', timezone: 'Etc/UTC', session: '24x7', tickerid: 'EUR/USD', mintick: 0.01, lastBarConfirmed: true };
  expect(INDICATORS.length).toBeGreaterThan(150);
  const failures: string[] = [];
  for (const { id, defaultInputs } of INDICATORS) {
    try {
      const loaded = await loadIndicator(id);
      loaded!.calculate(bars, { ...defaultInputs }, chart);
    } catch (e) {
      failures.push(`${id}: ${e}`);
    }
  }
  expect(failures).toEqual([]);
}, 30_000);
