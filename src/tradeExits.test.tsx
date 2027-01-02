// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readOpenTrades, saveTradeProgress, toWatched } from './alerts/trades';
import { missingSnapshot } from './snapshots';
import { LiveTrade } from './types';
import { keepExit, reopen, useTradeExits } from './useTradeExits';

const NOW = Date.parse('2026-12-29T14:30:00Z') / 1000;
const trade = (change: Partial<LiveTrade> = {}): LiveTrade => ({
  id: 't1', systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, stopLoss: 90, takeProfit: 120, status: 'active', notes: 'Breakout',
  date: '2026-12-29', time: '14:00', chart: { stop: 90, since: NOW - 1800, marketId: 'btc' }, ...change,
});
beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ now: NOW * 1000 }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const start = (first: LiveTrade[]) => {
  const told = vi.fn();
  const { result } = renderHook(() => {
    const [trades, setTrades] = useState(first);
    useTradeExits(trades, setTrades, told);
    return { trades, setTrades };
  });
  /** What the part that checks prices writes, here or in the Android app while this page was closed. */
  const reach = (price: number, reason: 'stop' | 'target', stop = 90) => act(() => {
    const [watch] = readOpenTrades();
    saveTradeProgress({ t1: { key: watch.key, position: { ...watch.position, stop }, hit: { price, reason, time: NOW - 60 } } });
  });
  return { result, told, reach };
};

it('records the result, asks for a note, and tells the user once', () => {
  const { result, told, reach } = start([trade()]);
  reach(120, 'target');
  expect(result.current.trades[0]).toMatchObject({ status: 'won', exitPrice: 120, rMultiple: 2, duration: 29, closedBy: 'target', needsNote: true, notes: 'Breakout' });
  expect(told).toHaveBeenCalledTimes(1);
  expect(told.mock.calls[0][0]).toMatchObject({ tradeId: 't1', title: 'BTC/USD hit your take profit' });
  expect(told.mock.calls[0][0].text).toContain('+2.00R');
  expect(readOpenTrades()).toEqual([]);
  expect(missingSnapshot({ ...result.current.trades[0], snapshots: { open: null } }, NOW)).toEqual({ kind: 'close', at: NOW - 60 });
});

it('names a trailing stop, and shows where it has moved to while the trade is open', () => {
  const { result, told, reach } = start([trade({ chart: { stop: 90, trailR: 1, since: NOW - 1800 } })]);
  act(() => saveTradeProgress({ t1: { key: readOpenTrades()[0].key, position: { ...readOpenTrades()[0].position, stop: 105 } } }));
  expect(result.current.trades[0].chart).toMatchObject({ stop: 90, trailedTo: 105, since: NOW - 1800 });
  reach(105, 'stop', 105);
  expect(result.current.trades[0]).toMatchObject({ status: 'won', closedBy: 'trail', rMultiple: 0.5, chart: { stop: 105 } });
  expect(told.mock.calls[0][0].title).toBe('BTC/USD hit your trailing stop in profit');
});

it('leaves trades alone that a broker holds, that are old, or that changed since', () => {
  const live = { account: 'real' as const, symbol: 'BTCUSDT', openedAt: 0, risk: 1 };
  expect(toWatched(trade({ broker: { key: 'k', name: 'Bybit', live } }), NOW)).toBeNull();
  expect(toWatched(trade({ chart: undefined, date: '2026-11-01' }), NOW)).toBeNull();
  expect(toWatched(trade({ chart: undefined }), NOW)).toMatchObject({ isTyped: true, since: NOW - 1740, marketId: 'btc' });
  const { result, told } = start([trade()]);
  act(() => saveTradeProgress({ t1: { key: 'before the stop was moved', position: readOpenTrades()[0].position, hit: { price: 90, reason: 'stop', time: NOW } } }));
  expect(result.current.trades[0].status).toBe('active');
  expect(told).not.toHaveBeenCalled();
});

it('closes trades whose level was reached before the app did this by itself', () => {
  const { result } = start([trade({ chart: { stop: 90, since: 0, hit: { price: 90, reason: 'stop', time: NOW - 600 } } })]);
  expect(result.current.trades[0]).toMatchObject({ status: 'lost', rMultiple: -1, closedBy: 'stop', needsNote: true });
});

it('opens a trade again for good, also when its status is changed by hand', () => {
  const { result, reach } = start([trade()]);
  reach(90, 'stop');
  const closed = result.current.trades[0];
  act(() => result.current.setTrades([reopen(closed)]));
  expect(result.current.trades[0].status).toBe('active');
  expect(result.current.trades[0]).not.toHaveProperty('exitPrice');
  expect(readOpenTrades()).toEqual([]);
  expect(keepExit({ ...closed, status: 'active' }, closed)).toEqual(reopen(closed));
});

it('no longer asks for a note once one was written elsewhere', () => {
  const closed = trade({ status: 'lost', needsNote: true });
  expect(keepExit({ ...closed, notes: 'Too early' }, closed).needsNote).toBeUndefined();
  expect(keepExit({ ...closed, tags: ['x'] }, closed).needsNote).toBe(true);
});

it('records the profit of a trade without a take profit whose stop was moved into profit', () => {
  for (const [direction, stopLoss, stop, rMultiple] of [['long', 90, 115, 1.5], ['short', 110, 92, 0.8]] as const) {
    localStorage.clear();
    const { result, told, reach } = start([trade({ direction, stopLoss, takeProfit: undefined, chart: { stop, since: NOW - 1800, marketId: 'btc' } })]);
    reach(stop, 'stop', stop);
    expect(result.current.trades[0]).toMatchObject({ status: 'won', rMultiple, exitPrice: stop, closedBy: 'stop' });
    expect(told.mock.calls[0][0]).toMatchObject({ title: 'BTC/USD hit your stop in profit' });
    cleanup();
  }
  const { result, told, reach } = start([trade({ chart: { stop: 100, since: NOW - 1800, marketId: 'btc', breakEvenR: 1 } })]);
  reach(100, 'stop', 100);
  expect(result.current.trades[0]).toMatchObject({ status: 'breakeven', rMultiple: 0 });
  expect(told.mock.calls[0][0].title).toBe('BTC/USD hit your stop at break even');
});
