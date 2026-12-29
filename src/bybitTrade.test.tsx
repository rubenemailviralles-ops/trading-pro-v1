// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyImport, planImport } from './brokerImport';
import { buildTrades, toSigningKey } from './bybit';
import { OrderPlan, Quote, SizedOrder, sizeOrder } from './bybitTrade';
import { FAKE_SECRET, FakeBybit } from './fakeBybit';
import { LiveTrade } from './types';
import { useBybitTrading } from './useBybitTrading';

// The test database cannot hold a signing key, so the key store is replaced
const keys = vi.hoisted(() => ({ saved: {} as Record<string, unknown> }));
vi.mock('./bybitTrade', async original => ({
  ...await original<typeof import('./bybitTrade')>(),
  readTradeKeys: async () => keys.saved, saveTradeKey: async (key: { account: string }) => { keys.saved[key.account] = key; }, forgetTradeKey: async (account: string) => { delete keys.saved[account]; },
}));

const quote: Quote = {
  contract: { symbol: 'BTCUSDT', tick: '0.10', step: '0.001', minSize: 0.001, maxSize: 100, minValue: 5 },
  bid: 99_990, ask: 100_000, equity: 10_000, available: 10_000, takerFee: 0.00055, isFeeExact: false, leverage: 10, isIsolated: false, isHedged: false, hasPosition: false,
};
const long: OrderPlan = { direction: 'long', stop: 99_000, target: 102_000, riskPercent: 1 };
const sized = (q: Partial<Quote> = {}, p: Partial<OrderPlan> = {}) => sizeOrder({ ...quote, ...q }, { ...long, ...p });

describe('sizing a trade', () => {
  it('loses the chosen share at the stop with both fees, and never more', () => {
    const order = sized() as SizedOrder;
    // 1000 of distance and 109.45 of fees per coin: 100 / 1109.45 = 0.0901
    expect(order.size).toBe('0.090');
    expect(order.loss).toBeCloseTo(0.09 * 1109.45, 6);
    expect(order.loss).toBeCloseTo(0.09 * 1000 + order.entryFee + order.stopFee, 6);
    expect(order.gain).toBeCloseTo(0.09 * 2000 - order.entryFee - order.targetFee!, 6);
    for (const riskPercent of [0.2, 0.37, 1, 2.5]) {
      for (const [direction, stop] of [['long', 98_765.4], ['short', 101_234.5]] as const) {
        const { lossPercent, size } = sized({ available: null }, { direction, stop, target: null, riskPercent }) as SizedOrder;
        expect(lossPercent).toBeLessThanOrEqual(riskPercent);
        // One step more would be too much
        expect(lossPercent * (1 + 0.001 / Number(size))).toBeGreaterThan(riskPercent);
      }
    }
  });

  it('caps the entry price a little beyond the one shown', () => {
    expect((sized() as SizedOrder).limit).toBe('100030.0');
    expect((sized({}, { direction: 'short', stop: 101_000, target: null }) as SizedOrder).limit).toBe('99959.7');
  });

  it('refuses what cannot be placed at that risk', () => {
    expect(sized({ equity: 50 })).toContain('would risk 2.22% of your account');
    expect(sized({ hasPosition: true })).toContain('already have');
    expect(sized({}, { riskPercent: 11 })).toContain('10%');
    expect(sized({}, { riskPercent: NaN })).toContain('Enter how much');
    expect(sized({}, { stop: 99_995 })).toContain('below');
    expect(sized({}, { stop: NaN })).toContain('below');
    expect(sized({ available: 500 })).toContain('leverage');
    expect(sized({ isIsolated: true, leverage: 100 })).toContain('before your stop');
  });
});

describe('trading on Bybit', () => {
  let bybit: FakeBybit;
  const draft: LiveTrade = {
    id: 'live-1', systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100_050, stopLoss: 99_000, takeProfit: 102_000,
    status: 'active', notes: '', date: '2026-01-01', time: '00:00', chart: { stop: 99_000, since: 0 },
  };
  const start = async (trades: LiveTrade[] = []) => {
    keys.saved.demo ??= { account: 'demo', region: 'global', apiKey: 'k', key: await toSigningKey(FAKE_SECRET) };
    const view = renderHook(() => {
      const [journal, setJournal] = useState(trades);
      return { journal, trading: useBybitTrading(journal, setJournal, true) };
    });
    await waitFor(() => expect(view.result.current.trading.accounts.demo).toBe(true));
    return view.result;
  };
  type App = Awaited<ReturnType<typeof start>>;
  const place = (app: App, trade = draft, plan = long, account: 'demo' | 'real' = 'demo') => act(async () => { await app.current.trading.place(account, 'BTCUSDT', plan, trade); });
  const refusal = async (app: App) => {
    let message = '';
    await act(async () => { await app.current.trading.place('demo', 'BTCUSDT', long, draft).catch((e: Error) => { message = e.message; }); });
    return message;
  };
  const orders = () => bybit.sent('/v5/order/create');
  const comeBack = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); await new Promise(r => setTimeout(r, 100)); });

  beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    localStorage.clear();
    keys.saved = {};
    bybit = new FakeBybit();
    vi.stubGlobal('fetch', bybit.fetch);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('sends one order with its stop, and logs the price, size and fee Bybit gave', async () => {
    const app = await start();
    await place(app);
    expect(orders()).toHaveLength(1);
    expect(orders()[0]).toMatchObject({ symbol: 'BTCUSDT', side: 'Buy', timeInForce: 'IOC', qty: '0.090', price: '100030.0', stopLoss: '99000.0', takeProfit: '102000.0', positionIdx: 0 });
    expect(app.current.journal).toHaveLength(1);
    expect(app.current.journal[0]).toMatchObject({ entryPrice: 100_000, stopLoss: 99_000, broker: { key: 'bybit:BTCUSDT:long:order-1', volume: 0.09, fees: 4.95, live: { risk: 99.85 } } });
  });

  it('finds an order whose answer was lost, without sending it twice', async () => {
    const app = await start();
    bybit.fault = 'answerLost';
    await place(app);
    expect(orders()).toHaveLength(1);
    expect(app.current.journal).toHaveLength(1);
  });

  it('opens nothing when Bybit refuses or cannot fill the order', async () => {
    const app = await start();
    bybit.fault = 'refused';
    expect(await refusal(app)).toContain('not enough free balance');
    bybit.fault = 'notFilled';
    expect(await refusal(app)).toContain('nothing was opened');
    expect(app.current.journal).toHaveLength(0);
    expect(localStorage.getItem('bybit_pending_order')).toBeNull();
  });

  it('adds a trade that was filled while the app was closed', async () => {
    const first = await start();
    await place(first);
    cleanup();
    const order = orders()[0];
    localStorage.setItem('bybit_pending_order', JSON.stringify({ linkId: order.orderLinkId, symbol: 'BTCUSDT', sentAt: Date.now(), account: 'demo', tick: '0.10', takerFee: 0.00055, trade: draft }));
    const app = await start();
    await waitFor(() => expect(app.current.journal).toHaveLength(1));
    expect(localStorage.getItem('bybit_pending_order')).toBeNull();
  });

  it('logs the smaller size of a trade that was only partly filled', async () => {
    const app = await start();
    bybit.fault = 'halfFilled';
    await place(app);
    expect(app.current.journal[0].broker).toMatchObject({ volume: 0.045, live: { risk: 49.93 } });
    expect(app.current.trading.notice?.text).toContain('Only part');
  });

  it('puts a missing stop back, and closes the trade when that fails', async () => {
    const app = await start();
    bybit.fault = 'stopIgnored';
    await place(app);
    expect(bybit.position?.stopLoss).toBe('99000.0');

    cleanup();
    bybit.position = null;
    const again = await start();
    bybit.fault = 'stopIgnored';
    bybit.isStopRefused = true;
    await place(again);
    expect(bybit.position).toBeNull();
    expect(again.current.trading.notice).toMatchObject({ isProblem: true });
  });

  it('lets Bybit trail the stop, and changes and removes exits there', async () => {
    const app = await start();
    await place(app, { ...draft, takeProfit: undefined, chart: { stop: 99_000, since: 0, trailR: 1 } }, { ...long, target: null });
    expect(bybit.position).toMatchObject({ trailingStop: '1000.0', takeProfit: '' });
    await act(async () => { await app.current.trading.setLevels(app.current.journal[0], { stop: 99_500, target: 103_000, trailR: null }); });
    expect(bybit.position).toMatchObject({ trailingStop: '', takeProfit: '103000.0', stopLoss: '99500.0' });
    expect(app.current.journal[0]).toMatchObject({ takeProfit: 103_000, stopLoss: 99_000, chart: { stop: 99_500 } });
    expect(app.current.journal[0].chart?.trailR).toBeUndefined();
  });

  it('takes over changes made on Bybit, then the result with its fees', async () => {
    const app = await start();
    await place(app);
    bybit.position!.stopLoss = '99800';
    await comeBack();
    await waitFor(() => expect(app.current.journal[0].chart?.stop).toBe(99_800));
    bybit.closeAt(102_000);
    await comeBack();
    await waitFor(() => expect(app.current.journal[0].status).toBe('won'));
    expect(app.current.journal[0]).toMatchObject({ exitPrice: 102_000, rMultiple: 2, broker: { profit: 170, fees: 9.999 } });
  });

  it('closes the whole position on request', async () => {
    const app = await start();
    await place(app);
    await act(async () => { await app.current.trading.close(app.current.journal[0]); });
    expect(orders()[1]).toMatchObject({ side: 'Sell', orderType: 'Market', qty: '0.09', reduceOnly: true });
    expect(app.current.journal[0]).toMatchObject({ status: 'lost', exitPrice: 99_990 });
  });

  it('refuses keys that can move money, and that cannot trade', async () => {
    const app = await start();
    const connect = () => app.current.trading.connect('demo', 'global', 'k', FAKE_SECRET);
    bybit.permissions.Wallet = ['Withdraw'];
    await expect(connect()).rejects.toThrow('move money');
    bybit.permissions.Wallet = [];
    bybit.readOnly = 1;
    await expect(connect()).rejects.toThrow('cannot place trades');
  });

  it('keeps demo and real apart, and sends each trade only to the account chosen', async () => {
    const hosts = new Set<string>();
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => { hosts.add(new URL(url).host); return bybit.fetch(url, init); });
    const app = await start();
    let message = '';
    await act(async () => { await app.current.trading.place('real', 'BTCUSDT', long, draft).catch((e: Error) => { message = e.message; }); });
    expect(message).toContain('Connect your real');
    await place(app);
    expect([...hosts]).toEqual(['api-demo.bybit.com']);
    bybit.closeAt(102_000);
    await comeBack();
    await waitFor(() => expect(app.current.journal[0].status).toBe('won'));
    hosts.clear();
    await act(async () => { await app.current.trading.connect('real', 'global', 'k', FAKE_SECRET); });
    expect(app.current.trading.accounts).toEqual({ demo: true, real: true });
    await place(app, { ...draft, id: 'live-2' }, long, 'real');
    expect([...hosts]).toEqual(['api.bybit.com']);
    expect(app.current.journal[0].broker?.live?.account).toBe('real');
  });

  it('is not added again by the import, which closes it when the app was not following', async () => {
    const app = await start();
    await place(app);
    const { journal } = app.current;
    const file = (orderId: string) => ({
      format: 'Bybit' as const, unreadable: 0, dateOrderUnclear: false, currency: 'USD',
      trades: buildTrades({
        executions: [['Buy', orderId, 100_000, ''], ['Sell', 'x', 102_000, '0.09']].map(([side, id, price, closedSize], i) => ({
          symbol: 'BTCUSDT', orderId: String(id), side: side as 'Buy', execType: 'Trade', execPrice: String(price), execQty: '0.09', closedSize: String(closedSize), execTime: String(Date.now() + i),
        })),
        closed: [{ symbol: 'BTCUSDT', orderId: 'x', closedPnl: '170' }], orders: [],
      }).trades,
    });
    const { rows } = planImport(file('order-1'), journal, { clock: '0' });
    expect(rows.map(r => r.kind)).toEqual(['closes']);
    const after = applyImport(journal, rows, 's');
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: 'live-1', status: 'won', rMultiple: 2, broker: { profit: 170, fees: 10, live: { risk: 99.85 } } });
    expect(planImport(file('order-1'), after, { clock: '0' }).rows).toHaveLength(0);
  });
});
