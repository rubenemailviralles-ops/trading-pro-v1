// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { LiveTrade } from '../types';
import { Candle } from './engine';
import { advance, drawnStart, isPairOf, marketOf, mergeCandles, pricesBetween, pricesSince, toPosition } from './live';
import { findMarket } from './markets';

const candle = (time: number, open: number, high: number, low: number, close: number): Candle => ({ time, open, high, low, close, volume: 1 });
const trade: LiveTrade = {
  id: 'a', systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, stopLoss: 90, takeProfit: 120,
  status: 'active', notes: '', date: '2026-01-02', time: '03:04',
};

describe('pairs', () => {
  it('knows the ways brokers write a pair', () => {
    expect(['BTCUSDT', 'btc/usd', 'XBTUSD', 'BTC-USD'].every(p => isPairOf(findMarket('btc'), p))).toBe(true);
    expect(marketOf('XAUUSD.r')?.id).toBe('gold');
    expect(marketOf('EURUSDm')?.pair).toBe('EUR/USD');
    expect(marketOf('ETH/USDT')?.id).toBe('eth');
    expect(marketOf('US30')).toBeUndefined();
  });
});

describe('following an open trade', () => {
  it('measures R by the first stop after the stop was moved', () => {
    expect(toPosition({ ...trade, chart: { stop: 105, since: 0 } })).toMatchObject({ stop: 105, initialStop: 90, target: 120, openedAt: Date.parse('2026-01-02T03:04Z') / 1000 });
    expect(toPosition({ ...trade, stopLoss: undefined })).toBeNull();
  });

  it('ignores what the current candle did before the trade was opened', () => {
    const candles = [candle(0, 100, 101, 99, 100), candle(900, 100, 125, 85, 101)];
    expect(advance(toPosition(trade)!, pricesSince(candles, 1000, 2000), 2).hit).toBeNull();
    expect(advance(toPosition(trade)!, pricesSince([...candles, candle(1800, 101, 121, 100, 118)], 1000, 2000), 2).hit).toMatchObject({ price: 120, reason: 'target' });
  });

  it('notices a level that was touched between two updates of one candle', () => {
    const before = candle(900, 100, 125, 95, 101);
    const [quiet] = pricesBetween(before, [candle(900, 100, 125, 95, 103)], 1200);
    expect(quiet).toMatchObject({ open: 101, high: 103, low: 101 });
    const touched = pricesBetween(before, [candle(900, 100, 125, 89, 97)], 1200);
    expect(advance(toPosition(trade)!, touched, 2).hit).toMatchObject({ price: 90, reason: 'stop', time: 1200 });
  });

  it('moves a trailing stop up and closes there', () => {
    const position = toPosition({ ...trade, takeProfit: undefined, chart: { stop: 90, trailR: 1, since: 0 } })!;
    const up = advance(position, [candle(0, 100, 115, 99, 114)], 2);
    expect(up.position.stop).toBe(105);
    expect(advance(up.position, [candle(60, 114, 114, 104, 106)], 2).hit).toMatchObject({ price: 105, reason: 'stop' });
  });
});

describe('mergeCandles', () => {
  const old = [candle(0, 1, 2, 1, 2), candle(60, 2, 3, 2, 3)];
  it('replaces the forming candle and adds new ones', () => {
    expect(mergeCandles(old, [candle(60, 2, 4, 2, 4), candle(120, 4, 5, 4, 5)]).map(c => c.close)).toEqual([2, 4, 5]);
    expect(mergeCandles(old, [old[1]])).toBe(old);
  });
});

describe('trades drawn on the chart', () => {
  const candles = [candle(0, 1, 1, 1, 1), candle(60, 1, 1, 1, 1), candle(120, 1, 1, 1, 1)];
  it('begin at an earlier candle, and are checked from the one after it', () => {
    expect(drawnStart(candles, 60, 60, 150)).toEqual({ openedAt: 60, since: 120 });
    expect(drawnStart(candles, 75, 60, 150)).toEqual({ openedAt: 60, since: 120 }); // drawn on a shorter candle size
  });
  it('begin now on the newest candle or to the right of it', () => {
    expect(drawnStart(candles, 120, 60, 150)).toEqual({ openedAt: 150, since: 150 });
    expect(drawnStart(candles, 600, 60, 150)).toEqual({ openedAt: 150, since: 150 });
  });
});
