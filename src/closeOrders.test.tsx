// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderPlan, Quote, SizedOrder, sizeOrder } from './brokers/broker';
import { toSigningKey } from './brokers/http';
import { closeOf, timeLeftText } from './candleClock';
import { FAKE_SECRET, FakeBybit } from './fakeBybit';
import { findMarket, Timeframe } from './replay/markets';
import { LiveTrade } from './types';
import { useBrokerTrading } from './useBrokerTrading';
import { CloseOrder, useCloseOrders } from './useCloseOrders';

const keys = vi.hoisted(() => ({ saved: {} as Record<string, unknown> }));
vi.mock('./brokers/keys', async original => ({
  ...await original<typeof import('./brokers/keys')>(),
  readTradeKeys: async () => keys.saved,
}));

const plan: OrderPlan = { direction: 'long', stop: 99_000, target: 102_000, riskPercent: 1 };
const trade: LiveTrade = {
  id: 'live-1', systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100_050, stopLoss: 99_000, takeProfit: 102_000,
  status: 'active', notes: '', date: '2026-01-01', time: '00:00', chart: { stop: 99_000, since: 0 },
};

describe('the candle clock', () => {
  it('knows when the forming candle closes, also when its first price is still to come', () => {
    expect(closeOf(600, 300, 700)).toBe(900);
    expect(closeOf(600, 300, 900)).toBe(1200);
    expect(closeOf(600, 300, 1200)).toBeNull();
  });
  it('writes the time left', () => {
    expect([timeLeftText(0), timeLeftText(4.2), timeLeftText(245), timeLeftText(3845), timeLeftText(86_400)]).toEqual(['00:00', '00:05', '04:05', '1:04:05', '24:00:00']);
  });
});

describe('a price cap', () => {
  const quote: Quote = {
    contract: { symbol: 'BTCUSDT', tick: '0.10', step: '0.001', minSize: 0.001, maxSize: 100, minValue: 5 },
    bid: 99_990, ask: 100_000, equity: 10_000, available: null, takerFee: 0.00055, isFeeExact: false, leverage: 10, isIsolated: false, isHedged: false, hasPosition: false, currency: 'USD', rate: 1,
  };
  const size = (q: Partial<Quote>, p: Partial<OrderPlan>, cap: { price: number; size: number }) => sizeOrder({ ...quote, ...q }, { ...plan, ...p }, 'Bybit', cap) as SizedOrder;
  it('never lets a buy pay more or a sell get less, and never makes the trade larger', () => {
    expect(size({}, {}, { price: 100_000, size: 1 }).limit).toBe('100000.0');
    expect(size({ bid: 99_490, ask: 99_500 }, {}, { price: 100_000, size: 0.09 })).toMatchObject({ limit: '99515.0', size: '0.090' });
    expect(size({}, { direction: 'short', stop: 101_000, target: null }, { price: 99_990, size: 1 }).limit).toBe('99990.0');
  });
});

describe('an order at the candle close', () => {
  let bybit: FakeBybit;
  const start = async () => {
    keys.saved['bybit:demo'] = { broker: 'bybit', account: 'demo', region: 'global', apiKey: 'k', key: await toSigningKey(FAKE_SECRET) };
    const { result } = renderHook(() => {
      const [journal, setJournal] = useState<LiveTrade[]>([]);
      const [lock, setLock] = useState<string | null>(null);
      const [refused, setRefused] = useState<string | null>(null);
      const trading = useBrokerTrading(journal, setJournal, true, lock, () => refused);
      return { journal, setLock, setRefused, trading, orders: useCloseOrders(trading, journal, t => setJournal(all => [t, ...all])) };
    });
    await waitFor(() => expect(result.current.trading.connected.size).toBe(1));
    return result;
  };
  type App = Awaited<ReturnType<typeof start>>;
  const arm = (app: App, { inMs = 800, seconds = 20, ...change }: Partial<CloseOrder> & { inMs?: number; seconds?: number } = {}) => {
    const closesAt = (Date.now() + inMs) / 1000;
    const timeframe: Timeframe = { id: '1m', label: '1m', seconds };
    act(() => app.current.orders.arm({ trade, market: findMarket('btc'), timeframe, closesAt, broker: { connection: 'bybit:demo', symbol: 'BTCUSDT', plan }, ...change }));
    return closesAt * 1000;
  };
  const sent = () => bybit.sent('/v5/order/create');
  const ended = (app: App) => waitFor(() => expect(app.current.orders.waiting).toBeNull(), { timeout: 14_000 });
  const pause = (ms: number) => act(async () => { await new Promise(r => setTimeout(r, ms)); });

  beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    localStorage.clear();
    keys.saved = {};
    bybit = new FakeBybit();
    vi.stubGlobal('fetch', bybit.fetch);
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('goes out once as the candle closes, and not at a worse price', async () => {
    const app = await start();
    let at = 0;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => { if (url.includes('/order/create')) at = Date.now(); return bybit.fetch(url, init); });
    const closes = arm(app);
    await pause(400);
    expect(sent()).toHaveLength(0);
    await ended(app);
    expect(at).toBeGreaterThanOrEqual(closes);
    expect(at - closes).toBeLessThan(250);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ price: '100000.0', stopLoss: '99000.0', takeProfit: '102000.0', timeInForce: 'IOC' });
    expect(app.current.journal).toHaveLength(1);
  });

  it('tries again after a rejection and after a missed price, until it is filled', async () => {
    const app = await start();
    bybit.fault = 'refused';
    arm(app);
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 3000 });
    bybit.fault = 'notFilled';
    await ended(app);
    expect(sent()).toHaveLength(3);
    expect(new Set(sent().map(o => o.orderLinkId)).size).toBe(3);
    expect(sent().every(o => Number(o.price) <= 100_000)).toBe(true);
    expect(app.current.journal).toHaveLength(1);
  });

  it('waits while the price is worse, and takes a better one without a larger size', async () => {
    const app = await start();
    bybit.fault = 'notFilled';
    arm(app);
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 3000 });
    bybit.bid = 100_190; bybit.ask = 100_200;
    await pause(2500);
    expect(sent()).toHaveLength(1);
    expect(app.current.orders.waiting?.reason).toContain('100200');
    bybit.bid = 99_790; bybit.ask = 99_800;
    await ended(app);
    expect(sent()).toHaveLength(2);
    expect(Number(sent()[1].price)).toBeLessThanOrEqual(100_000);
    expect(Number(sent()[1].qty)).toBeLessThanOrEqual(Number(sent()[0].qty));
    expect(app.current.journal[0].entryPrice).toBe(99_800);
  });

  it.each(['answerLost', 'neverArrived'] as const)('never sends again when the answer is missing (%s)', async fault => {
    const app = await start();
    bybit.fault = fault;
    arm(app);
    await ended(app);
    await pause(500);
    expect(sent()).toHaveLength(1);
    expect(app.current.journal).toHaveLength(fault === 'answerLost' ? 1 : 0);
    if (fault === 'neverArrived') expect(app.current.orders.notice?.text).toContain('Do not place it again');
  }, 15_000);

  it('gives up when the next candle closes', async () => {
    const app = await start();
    bybit.fault = 'notFilled';
    arm(app, { seconds: 3 });
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 3000 });
    bybit.bid = 100_190; bybit.ask = 100_200;
    await ended(app);
    expect(sent()).toHaveLength(1);
    expect(app.current.orders.notice).toMatchObject({ isProblem: true });
  });

  it('sends nothing once cancelled, locked, or when the app was asleep at the close', async () => {
    const app = await start();
    arm(app);
    act(() => app.current.orders.cancel());
    await ended(app);
    await pause(900);
    expect(sent()).toHaveLength(0);

    arm(app);
    act(() => app.current.setLock('You reached your daily loss limit.'));
    await ended(app);
    expect(app.current.orders.notice?.text).toContain('loss limit');
    act(() => app.current.setLock(null));

    arm(app);
    act(() => app.current.setRefused('This trade can lose more than the room left.')); // while it waits
    await ended(app);
    expect(app.current.orders.notice?.text).toContain('room left');
    act(() => app.current.setRefused(null));

    arm(app, { inMs: -5000 });
    await ended(app);
    expect(app.current.orders.notice?.text).toContain('could not be read');
    expect(sent()).toHaveLength(0);
  });

  it('adds a journal trade at the closing price', async () => {
    const app = await start();
    const closesAt = Math.ceil(Date.now() / 1000) + 1;
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify([[(closesAt - 60) * 1000, '1', '1', '1', '100100.5', '1'], [closesAt * 1000, '1', '1', '1', '100200', '1']])));
    arm(app, { broker: undefined, closesAt, seconds: 60 });
    await ended(app);
    expect(app.current.journal[0]).toMatchObject({ entryPrice: 100_100.5, chart: { since: closesAt } });
  });
});
