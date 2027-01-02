// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepSnapshots, missingSnapshot, snapshotMarket, whyNoSnapshot } from './snapshots';
import { positionOf, tradeOf } from './replay/useDrawings';
import { LiveTrade } from './types';
import { useSnapshots } from './useSnapshots';

const NOW = Date.parse('2026-12-29T14:30:00Z') / 1000;
const shot = (image = 'data:image/webp;base64,AAAA') => ({ image, at: NOW });
const trade = (change: Partial<LiveTrade> = {}): LiveTrade => ({
  id: 't1', systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, stopLoss: 90, status: 'active', notes: '',
  date: '2026-12-29', time: '14:29', ...change,
});
const broker = (openedAt: number): LiveTrade['broker'] => ({ key: 'k', name: 'Bybit', live: { account: 'demo', symbol: 'BTCUSDT', openedAt, risk: 1 } });

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ now: NOW * 1000 });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('which picture a trade still needs', () => {
  it('asks for the opening first, then for the closing', () => {
    expect(missingSnapshot(trade(), NOW)).toEqual({ kind: 'open', at: NOW - 60 });
    expect(missingSnapshot(trade({ snapshots: { open: shot() } }), NOW)).toBeNull();
    expect(missingSnapshot(trade({ status: 'won', duration: 1, snapshots: { open: shot() } }), NOW)).toEqual({ kind: 'close', at: NOW });
  });

  it('leaves old imported trades alone, but not trades that the broker closed while the app was shut', () => {
    const old = { status: 'won' as const, date: '2026-12-20', duration: 60 };
    expect(missingSnapshot(trade(old), NOW)).toBeNull();
    expect(missingSnapshot(trade({ ...old, broker: broker(0), snapshots: { open: shot() } }), NOW))
      .toEqual({ kind: 'close', at: Date.parse('2026-12-20T15:29:00Z') / 1000 });
  });

  it('uses the moment the app saw a trade close when no duration was logged', () => {
    const closed = trade({ status: 'lost', snapshots: { open: shot() } });
    expect(missingSnapshot(closed, NOW)).toBeNull();
    expect(missingSnapshot(closed, NOW, NOW - 5)).toEqual({ kind: 'close', at: NOW - 5 });
  });

  it('does not make a deleted picture again', () => {
    expect(missingSnapshot(trade({ snapshots: { open: null } }), NOW)).toBeNull();
  });
});

it('draws from the source the trader uses, and says why a pair has no picture', () => {
  expect(snapshotMarket('BTCUSDT')?.id).toBe('btc');
  expect(snapshotMarket('EUR/USD')?.id).toBe('eurusdt');
  expect(whyNoSnapshot(trade({ pair: 'GBP/USD' }))).toMatch(/Twelve Data/);
  expect(whyNoSnapshot(trade({ pair: 'US30' }))).toMatch(/no prices for US30/);
  localStorage.setItem('twelvedata_api_key', 'x');
  localStorage.setItem('live_chart', JSON.stringify({ marketId: 'eurusd' }));
  expect(snapshotMarket('EUR/USD')?.id).toBe('eurusd');
  expect(whyNoSnapshot(trade({ pair: 'GBP/USD' }))).toBeNull();
});

it('keeps pictures when an older copy of the trade is saved, and drops the closing one when it is open again', () => {
  const current = trade({ status: 'won', snapshots: { open: shot(), close: shot() } });
  expect(keepSnapshots(trade({ status: 'won', notes: 'new' }), current)).toMatchObject({ notes: 'new', snapshots: { open: shot(), close: shot() } });
  expect(keepSnapshots(trade(), current).snapshots).toEqual({ open: shot() });
  expect(keepSnapshots({ ...current, snapshots: { ...current.snapshots, close: null } }, current).snapshots).toEqual({ open: shot(), close: null });
});

describe('useSnapshots', () => {
  const start = (first: LiveTrade[], isOn = true) => renderHook(() => {
    const [trades, setTrades] = useState(first);
    return { trades, setTrades, ...useSnapshots(trades, setTrades, isOn) };
  });
  const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  it('takes a picture at the opening and another at the closing', () => {
    const { result } = start([trade()]);
    pass(1000);
    expect(result.current.job).toMatchObject({ kind: 'open' });
    act(() => result.current.finish(result.current.job!, 'data:open'));
    expect(result.current.trades[0].snapshots?.open).toEqual({ image: 'data:open', at: NOW - 60 });
    pass(1000);
    expect(result.current.job).toBeNull();

    act(() => result.current.setTrades(list => list.map(t => ({ ...t, status: 'won', exitPrice: 120 }))));
    pass(1000);
    expect(result.current.job).toMatchObject({ kind: 'close' });
    act(() => result.current.finish(result.current.job!, 'data:close'));
    expect(result.current.trades[0].snapshots?.close?.image).toBe('data:close');
  });

  it('tries again after a failure, and gives up after three', () => {
    const { result } = start([trade()]);
    for (let i = 0; i < 3; i++) {
      pass(61_000);
      expect(result.current.job).not.toBeNull();
      act(() => result.current.finish(result.current.job!, null));
      pass(5000);
      expect(result.current.job).toBeNull();
    }
    pass(600_000);
    expect(result.current.job).toBeNull();
  });

  it('marks pictures made long afterwards, and does nothing while switched off', () => {
    const late = start([trade({ time: '10:00' })]);
    pass(1000);
    act(() => late.result.current.finish(late.result.current.job!, 'data:x'));
    expect(late.result.current.trades[0].snapshots?.open?.isLate).toBe(true);
    const off = start([trade()], false);
    pass(5000);
    expect(off.result.current.job).toBeNull();
  });
});

it('writes only the newest version while a large journal is edited quickly, and at once when asked', async () => {
  vi.useRealTimers();
  const { IDBFactory, IDBObjectStore } = await import('fake-indexeddb');
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.resetModules();
  const storage = await import('./storage');
  await storage.loadAppData();
  let writes = 0;
  const put = IDBObjectStore.prototype.put;
  const slow = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: any) {
    if (args[1] !== 'live_trades_data') return put.apply(this as any, args); // the small number that counts the saves
    writes++;
    const until = performance.now() + 60; // a journal with many pictures
    while (performance.now() < until) { /* copying */ }
    return put.apply(this as any, args);
  } as any);
  for (let i = 1; i <= 20; i++) {
    storage.saveData('live_trades_data', [i]);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  const startedAt = performance.now();
  expect(await storage.flush()).toBe(true);
  expect(performance.now() - startedAt).toBeLessThan(250);
  expect(writes).toBeLessThanOrEqual(3);
  expect(storage.readData('live_trades_data')).toEqual([20]);
  slow.mockRestore();
  vi.resetModules();
  const again = await import('./storage');
  await again.loadAppData();
  expect(again.readData('live_trades_data')).toEqual([20]);
  vi.unstubAllGlobals();
});

it('draws a trade as the long or short position that it was', () => {
  const colors = { win: '#00ff00', loss: '#ff0000' };
  const draw = (trade: Parameters<typeof positionOf>[0]) => { const d = positionOf(trade, 100, 200, colors); return d && tradeOf(d); };
  expect(draw({ direction: 'long', entry: 100, stop: 90, target: 130 })).toMatchObject({ direction: 'long', entry: 100, stop: 90, target: 130 });
  expect(draw({ direction: 'short', entry: 100, stop: 105, target: 80 })).toMatchObject({ direction: 'short', entry: 100, stop: 105, target: 80 });
  expect(draw({ direction: 'long', entry: 100, stop: 90 })).toMatchObject({ stop: 90, target: null });
  expect(draw({ direction: 'long', entry: 100 })).toBeNull();
});
