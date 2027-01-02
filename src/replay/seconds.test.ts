// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Candle, momentsOf, toBacktestTrade } from './engine';
import { findMarket, findTimeframe, fitTimeframe, pineSize, TIMEFRAMES, timeframesOf } from './markets';
import { loadBetween, loadLatest, loadRange } from './prices';
import { periodsFor } from './strategy';
import { zonedFormats } from './timezone';
import { candlesOn } from './useReplay';
import { useReplays } from './useReplays';

const DAY = Date.UTC(2026, 0, 6) / 1000;
/** A price for every second, so that any longer candle can be worked out */
const priceAt = (t: number) => 100 + Math.sin(t / 50) * 5 + Math.sin(t / 9000) * 20;
const candle = (time: number, seconds: number): Candle => {
  const all = Array.from({ length: seconds }, (_, i) => priceAt(time + i));
  return { time, open: all[0], high: Math.max(...all), low: Math.min(...all), close: all[seconds - 1], volume: seconds };
};
const SIZES: Record<string, number> = { '1s': 1, '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400 };

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', async (address: string) => {
    const q = new URL(address).searchParams;
    const seconds = SIZES[q.get('interval')!];
    expect(seconds, `Binance has no ${q.get('interval')} candles`).toBeDefined();
    const to = q.has('endTime') ? Number(q.get('endTime')) / 1000 : Infinity;
    // A few long candles are enough here, as each is worked out from all of its seconds
    const from = Math.ceil(Math.max(Number(q.get('startTime')) / 1000, seconds >= 900 && to < Infinity ? to - 5 * seconds : 0) / seconds) * seconds;
    const rows = [];
    for (let t = from; t <= to && rows.length < Number(q.get('limit')); t += seconds) {
      const c = candle(t, seconds);
      rows.push([t * 1000, c.open, c.high, c.low, c.close, c.volume]);
    }
    return { status: 200, json: async () => rows } as Response;
  });
});
afterEach(() => vi.unstubAllGlobals());

const btc = findMarket('btc');
const size = findTimeframe;

describe('candles of seconds', () => {
  it('has sizes that each fit in every longer one', () => {
    TIMEFRAMES.forEach((t, i) => TIMEFRAMES.slice(i + 1).forEach(longer => expect(longer.seconds % t.seconds, `${longer.id} of ${t.id}`).toBe(0)));
  });

  it('only offers them where prices are free', async () => {
    expect(timeframesOf(btc)[0].id).toBe('1s');
    expect(timeframesOf(findMarket('eurusd'))[0].id).toBe('1m');
    expect(fitTimeframe(findMarket('eurusd'), size('5s')).id).toBe('1m');
    await expect(loadLatest(findMarket('eurusd'), size('1s'))).rejects.toThrow('below one minute');
  });

  it('puts 15 second candles together from single seconds, all of them whole', async () => {
    const got = await loadBetween(btc, size('15s'), DAY + 7, DAY + 3007);
    expect(got[0].time).toBe(DAY + 15);
    expect(got).toHaveLength(200);
    got.forEach(c => expect(c).toMatchObject(candle(c.time, 15)));
  });

  it('has no halves where the pages of a long range meet', async () => {
    vi.useFakeTimers({ now: (DAY + 20_011) * 1000, toFake: ['Date'] });
    const got = await loadRange(btc, size('30s'), DAY + 11);
    vi.useRealTimers();
    expect(got.map(c => c.time)).toEqual(Array.from({ length: got.length }, (_, i) => DAY + 30 + i * 30));
    got.forEach(c => expect(c.volume).toBe(30));
  });

  it('writes sizes and times with seconds', () => {
    expect([1, 30, 60, 3600, 86400].map(pineSize)).toEqual(['1S', '30S', '1', '60', '1D']);
    expect(zonedFormats('UTC', () => true, false, true).timeFormatter((DAY + 3723) as never)).toContain('01:02:03');
    expect(periodsFor(btc, size('1s'))[0].label).toBe('1 hour');
    expect(periodsFor(btc, size('1m'))[0].label).toBe('1 week');
  });

  it('remembers the second that a trade was opened and closed', () => {
    const position = { direction: 'long' as const, entry: 100, stop: 99, initialStop: 99, target: 101, trailR: null, openedAt: DAY + 7 };
    const trade = toBacktestTrade(position, { price: 101, time: DAY + 41, reason: 'target' }, 'BTC/USD', '1s', 2);
    expect(momentsOf(trade)).toEqual([DAY + 7, DAY + 41]);
    expect(toBacktestTrade({ ...position, openedAt: DAY }, { price: 101, time: DAY + 60, reason: 'target' }, 'BTC/USD', '1m', 2).moments).toBeUndefined();
  });
});

describe('a replay by the second', () => {
  const START = DAY + 50_000; // in the middle of a minute, an hour and a day
  const run = async (first: string, beside: [string, string][]) => {
    const { result } = renderHook(() => useReplays(() => () => {}));
    await act(() => result.current.begin({ market: btc, timeframe: size(first), systemId: 's', time: START }, beside.map(([id, view]) => ({ market: findMarket(id), view: size(view) }))));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    return result;
  };
  const shownOn = (result: Awaited<ReturnType<typeof run>>, i: number) => { const s = result.current.charts[i].session!; return candlesOn(s, s.candles.slice(0, s.shown)); };

  it('shows the whole of a longer candle that is forming, and nothing of what comes next', async () => {
    const result = await run('1s', [['btc', '1m'], ['btc', '1h'], ['btc', '4h'], ['btc', '1d']]);
    for (let i = 0; i < 25; i++) act(() => { result.current.step(); });
    const now = START + 25;
    expect(result.current.clock).toBe(now);
    [60, 3600, 14400, 86400].forEach((seconds, i) => {
      const last = shownOn(result, i + 1).at(-1)!;
      const from = Math.floor(now / seconds) * seconds;
      expect(last).toMatchObject(candle(from, now - from));
    });
  });

  it('runs more charts than anyone has screens for, all at the same moment', async () => {
    const beside = Array.from({ length: 19 }, (_, i): [string, string] => [i % 2 ? 'eth' : 'btc', ['1s', '5s', '30s', '1m', '5m'][i % 5]]);
    const result = await run('1s', beside);
    expect(result.current.charts).toHaveLength(20);
    act(() => { for (let i = 0; i < 90; i++) result.current.step(); });
    expect(new Set(result.current.charts.map(c => c.session!.candles[c.session!.shown - 1].time))).toEqual(new Set([START + 89]));
    act(() => { result.current.add(); });
    await waitFor(() => expect(result.current.charts[20].session).not.toBeNull());
    act(() => result.current.close(7));
    expect(result.current.others[6]).toBeNull();
    act(() => { expect(result.current.add()).toBe(7); }); // fills the gap
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => result.current.leave());
    expect(result.current.savedOthers.filter(Boolean)).toHaveLength(20);
  });

  it('goes to longer candles at the end of one, never back in time', async () => {
    const result = await run('1s', []);
    await act(() => result.current.changeTimeframe(0, size('1h')));
    const { session } = result.current.charts[0];
    expect(session!.timeframe.seconds).toBeGreaterThan(1);
    expect(result.current.clock).toBeGreaterThanOrEqual(START);
    expect(result.current.clock - START).toBeLessThan(session!.timeframe.seconds);
    const last = shownOn(result, 0).at(-1)!;
    expect(last.close).toBeCloseTo(priceAt(result.current.clock - 1));
  });
});
