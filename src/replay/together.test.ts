// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { closesBeside, lastUpTo } from './compare';
import { Candle, groupCandles } from './engine';
import { findMarket, findTimeframe } from './markets';
import { clockOf, Runner, sharedBase, stepTogether } from './together';
import { momentOf, Session } from './useReplay';
import { nextView } from './useReplays';

const size = findTimeframe;
const START = Date.UTC(2026, 0, 5) / 1000; // the start of an hour and of a day
const candlesFrom = (from: number, count: number, seconds: number): Candle[] =>
  Array.from({ length: count }, (_, i) => ({ time: from + i * seconds, open: i, high: i + 1, low: i - 1, close: i + 0.5, volume: 1 }));

const chart = (view: string, candles: Candle[], shown: number, base = '5m', closesAt = -1) => {
  const latest = { current: { market: findMarket('btc'), timeframe: size(base), view: { timeframe: size(view), from: 0, older: [] }, systemId: '', candles, shown, position: null, tradeIds: [], isAtEnd: true, run: 1 } as Session };
  const runner: Runner = { latest, loadMore: () => {}, revealOne: () => { latest.current = { ...latest.current, shown: latest.current.shown + 1 }; return latest.current.shown - 1 !== closesAt; } };
  return { runner, now: () => momentOf(latest.current), formed: () => groupCandles(latest.current.candles.slice(0, latest.current.shown), size(view).seconds) };
};

describe('charts on one clock', () => {
  it('closes an hour candle after twelve of five minutes, built from the same prices', () => {
    const prices = candlesFrom(START, 60, 300);
    const five = chart('5m', prices, 12);
    const hour = chart('1h', prices, 12);
    const both = [five.runner, hour.runner];
    for (let i = 1; i <= 12; i++) {
      expect(stepTogether(both, 300)).toBe('done');
      expect(hour.now()).toBe(five.now());
      expect(hour.formed()).toHaveLength(2); // one candle forms during all twelve steps
      expect(hour.formed()[1].close).toBe(five.formed().pop()!.close);
    }
    expect(hour.now()).toBe(START + 7200);
    stepTogether(both, 300);
    expect(hour.formed()).toHaveLength(3);
  });

  it('can play a longer size, and the shorter charts run through it', () => {
    const prices = candlesFrom(START, 60, 300);
    const [five, hour] = [chart('5m', prices, 13), chart('1h', prices, 13)];
    stepTogether([five.runner, hour.runner], 3600);
    expect(five.now()).toBe(START + 7200); // finishes the hour that had begun
    stepTogether([five.runner, hour.runner], 3600);
    expect(five.now()).toBe(START + 10_800);
  });

  it('never lets a market that was closed run ahead', () => {
    const open = chart('5m', candlesFrom(START, 40, 300), 12);
    const closed = chart('5m', [...candlesFrom(START, 12, 300), ...candlesFrom(START + 7200, 20, 300)], 12);
    const both = [open.runner, closed.runner];
    for (let i = 0; i < 12; i++) stepTogether(both, 300);
    expect(closed.now()).toBe(START + 3600);
    expect(clockOf(both)).toBe(START + 7200);
    stepTogether(both, 300);
    expect(closed.now()).toBe(open.now());
  });

  it('stops every chart at the moment that a trade closes on one of them', () => {
    const prices = candlesFrom(START, 60, 300);
    const [five, hour] = [chart('5m', prices, 12), chart('1h', prices, 12, '5m', 15)];
    expect(stepTogether([five.runner, hour.runner], 3600)).toBe('stopped');
    expect(five.now()).toBe(hour.now());
    expect(hour.now()).toBe(START + 16 * 300);
  });

  it('stops at the end, and runs on candles that fit the shortest chart', () => {
    const done = chart('5m', candlesFrom(START, 12, 300), 12);
    expect(stepTogether([done.runner], 300)).toBe('end');
    expect(sharedBase([size('1d'), size('5m')], [size('15m')]).id).toBe('5m');
    expect(sharedBase([size('1h'), size('4h')], [size('15m')]).id).toBe('15m');
    expect(sharedBase([size('1d')], [size('1m')]).id).toBe('30m');
  });

  it('offers a longer candle size for each next chart', () => {
    const taken = [size('5m')];
    while (taken.length < 4) taken.push(nextView(taken));
    expect(taken.map(t => t.id)).toEqual(['5m', '30m', '4h', '1d']);
    expect(nextView([size('1d')]).id).toBe('4h');
  });
});

describe('another market on the same chart', () => {
  it('has one price for each candle, and none from later on', () => {
    const own = candlesFrom(START, 5, 300);
    const other = [{ ...own[1], close: 7 }, { ...own[2], close: 8 }];
    expect(closesBeside(own, other)).toEqual([null, 7, 8, 8, null]);
    expect(lastUpTo(own, START - 1)).toBe(-1);
    expect(lastUpTo(own, START + 700)).toBe(2);
  });
});
