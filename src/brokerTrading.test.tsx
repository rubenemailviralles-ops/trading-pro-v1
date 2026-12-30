// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyImport, planImport } from './brokerImport';
import { buildTrades } from './bybit';
import { BROKERS } from './brokers';
import { OrderPlan, Quote, SizedOrder, sizeOrder } from './brokers/broker';
import { toSigningKey } from './brokers/http';
import type { Connection } from './brokers/keys';
import { FakeBinance, FakeGate, FakeOanda, FakeOkx } from './fakeBrokers';
import { FAKE_SECRET, FakeBybit } from './fakeBybit';
import { useLossLimit } from './lossLimit';
import { LiveTrade } from './types';
import { useBrokerTrading } from './useBrokerTrading';

// The test database cannot hold a signing key, so the key store is replaced
const keys = vi.hoisted(() => ({ saved: {} as Record<string, unknown> }));
vi.mock('./brokers/keys', async original => ({
  ...await original<typeof import('./brokers/keys')>(),
  readTradeKeys: async () => keys.saved,
  saveTradeKey: async (key: { broker: string; account: string }) => { keys.saved[`${key.broker}:${key.account}`] = key; },
  forgetTradeKey: async (connection: string) => { delete keys.saved[connection]; },
}));

const quote: Quote = {
  contract: { symbol: 'BTCUSDT', tick: '0.10', step: '0.001', minSize: 0.001, maxSize: 100, minValue: 5 },
  bid: 99_990, ask: 100_000, equity: 10_000, available: 10_000, takerFee: 0.00055, isFeeExact: false, leverage: 10, isIsolated: false, isHedged: false, hasPosition: false, currency: 'USD', rate: 1,
};
const long: OrderPlan = { direction: 'long', stop: 99_000, target: 102_000, riskPercent: 1 };
const sized = (q: Partial<Quote> = {}, p: Partial<OrderPlan> = {}) => sizeOrder({ ...quote, ...q }, { ...long, ...p }, 'Bybit');

const bybitKey = { region: 'global', apiKey: 'k', secret: FAKE_SECRET, passphrase: '' };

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
  const start = async (trades: LiveTrade[] = [], limit: number | '' = '') => {
    keys.saved['bybit:demo'] ??= { broker: 'bybit', account: 'demo', region: 'global', apiKey: 'k', key: await toSigningKey(FAKE_SECRET) };
    const view = renderHook(() => {
      const [journal, setJournal] = useState(trades);
      const today = useLossLimit(journal, limit, 1);
      return { journal, setJournal, today, trading: useBrokerTrading(journal, setJournal, true, today.isLocked ? today.message : null) };
    });
    await waitFor(() => expect(view.result.current.trading.connected.has('bybit:demo')).toBe(true));
    return view.result;
  };
  type App = Awaited<ReturnType<typeof start>>;
  const place = (app: App, trade = draft, plan = long, account: Connection = 'bybit:demo') => act(async () => { await app.current.trading.place(account, 'BTCUSDT', plan, trade); });
  const refusal = async (app: App) => {
    let message = '';
    await act(async () => { await app.current.trading.place('bybit:demo', 'BTCUSDT', long, draft).catch((e: Error) => { message = e.message; }); });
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

  it('sends nothing more once the daily loss limit is reached, but still changes and closes open trades', async () => {
    const now = new Date().toISOString();
    const open: LiveTrade = { ...draft, id: 'other', systemId: 's' };
    const app = await start([open], 1);
    await place(app);
    expect(app.current.journal[0].broker?.live?.riskPercent).toBeCloseTo(0.9985, 4);
    // A trade logged by hand takes the day over the limit while the one at Bybit is still open
    const { setJournal } = app.current;
    act(() => setJournal(all => all.map(t => (t.id === 'other' ? { ...t, status: 'lost', rMultiple: -1, date: now.slice(0, 10), time: now.slice(11, 16) } : t))));
    expect(app.current.today.isLocked).toBe(true);
    expect(await refusal(app)).toContain('daily loss limit');
    expect(orders()).toHaveLength(1);
    await act(async () => { await app.current.trading.setLevels(app.current.journal[0], { stop: 99_500 }); });
    expect(bybit.position?.stopLoss).toBe('99500.0');
    await act(async () => { await app.current.trading.close(app.current.journal[0]); });
    expect(bybit.position).toBeNull();
    expect(app.current.journal[0].status).toBe('lost');
  });

  it('locks by itself when Bybit closes a trade at a loss that uses up the limit', async () => {
    const app = await start([], 1);
    await place(app);
    expect(app.current.today.isLocked).toBe(false);
    bybit.closeAt(99_000);
    await comeBack();
    await waitFor(() => expect(app.current.today.isLocked).toBe(true));
    expect(await refusal(app)).toContain('locked until tomorrow');
    expect(orders()).toHaveLength(1);
  });

  it('refuses keys that can move money, and that cannot trade', async () => {
    const app = await start();
    const connect = () => app.current.trading.connect('bybit', 'demo', bybitKey);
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
    await act(async () => { await app.current.trading.place('bybit:real', 'BTCUSDT', long, draft).catch((e: Error) => { message = e.message; }); });
    expect(message).toContain('Connect your real');
    await place(app);
    expect([...hosts]).toEqual(['api-demo.bybit.com']);
    bybit.closeAt(102_000);
    await comeBack();
    await waitFor(() => expect(app.current.journal[0].status).toBe('won'));
    hosts.clear();
    await act(async () => { await app.current.trading.connect('bybit', 'real', bybitKey); });
    expect(app.current.trading.connected).toEqual(new Set(['bybit:demo', 'bybit:real']));
    await place(app, { ...draft, id: 'live-2' }, long, 'bybit:real');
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

describe.each([
  { id: 'binance', name: 'Binance', Fake: FakeBinance, symbol: 'BTCUSDT', size: 0.09, currency: 'USDT' },
  { id: 'okx', name: 'OKX', Fake: FakeOkx, symbol: 'BTC-USDT-SWAP', size: 0.0909, currency: 'USDT' },
  { id: 'gate', name: 'Gate', Fake: FakeGate, symbol: 'BTC_USDT', size: 0.0909, currency: 'USDT' },
  // 1 yen per dollar at 0.006 euros: 100 euros at risk is 16,666 dollars
  { id: 'oanda', name: 'OANDA', Fake: FakeOanda, symbol: 'USD_JPY', size: 16_666, currency: 'EUR' },
] as const)('trading on $name', ({ id, name, Fake, symbol, size, currency }) => {
  const on: Connection = `${id}:demo`;
  const isYen = id === 'oanda';
  const [stop, target, nextStop, nextTarget] = isYen ? [149, 152, 149.5, 153] : [99_000, 102_000, 99_500, 103_000];
  const plan: OrderPlan = { direction: 'long', stop, target, riskPercent: 1 };
  const draft: LiveTrade = {
    id: 'live-1', systemId: 's', tradeNumber: 1, pair: isYen ? 'USD/JPY' : 'BTC/USD', direction: 'long', entryPrice: isYen ? 150 : 100_000, stopLoss: stop, takeProfit: target,
    status: 'active', notes: '', date: '2026-01-01', time: '00:00', chart: { stop, since: 0 },
  };
  const access = { region: 'global', apiKey: isYen ? 'token' : 'k', secret: isYen ? '' : FAKE_SECRET, passphrase: 'pass' };
  let broker: InstanceType<typeof Fake>;
  const start = async () => {
    const { result } = renderHook(() => {
      const [journal, setJournal] = useState<LiveTrade[]>([]);
      return { journal, trading: useBrokerTrading(journal, setJournal, true) };
    });
    await act(async () => { await result.current.trading.connect(id, 'demo', access); });
    return result;
  };
  type App = Awaited<ReturnType<typeof start>>;
  const place = (app: App, p = plan, trade = draft) => act(async () => { await app.current.trading.place(on, symbol, p, trade); });
  const comeBack = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); await new Promise(r => setTimeout(r, 100)); });
  const held = (kind: 'stop' | 'target') => broker.exits.filter(e => e.kind === kind).map(e => Number(e.price));

  beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    localStorage.clear();
    keys.saved = {};
    broker = new Fake();
    vi.stubGlobal('fetch', broker.fetch);
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('opens one trade at the chosen risk, with its stop and target at the broker', async () => {
    const app = await start();
    await place(app);
    expect(broker.entries).toBe(1);
    expect(broker.position).toMatchObject({ side: 'long', size });
    expect(held('stop')).toEqual([stop]);
    expect(held('target')).toEqual([target]);
    const [trade] = app.current.journal;
    expect(trade.broker).toMatchObject({ name, volume: size, currency, live: { broker: id, account: 'demo', symbol } });
    expect(trade.broker!.live!.risk).toBeGreaterThan(98);
    expect(trade.broker!.live!.risk).toBeLessThanOrEqual(100);
    expect(app.current.trading.notice).toMatchObject({ isProblem: false });
  });

  it('opens a short with its exits on the right sides', async () => {
    const app = await start();
    await place(app, { ...plan, direction: 'short', stop: target, target: stop }, { ...draft, direction: 'short', stopLoss: target, takeProfit: stop });
    expect(broker.position?.side).toBe('short');
    expect([held('stop'), held('target')]).toEqual([[target], [stop]]);
    await comeBack();
    expect(app.current.journal[0]).toMatchObject({ direction: 'short', takeProfit: stop, chart: { stop: target } });
  });

  it('never sends an order twice when its answer is lost, and still protects it', async () => {
    const app = await start();
    broker.fault = 'answerLost';
    await place(app);
    expect(broker.entries).toBe(1);
    expect(app.current.journal).toHaveLength(1);
    expect([held('stop'), held('target')]).toEqual([[stop], [target]]);
  });

  it('opens nothing when the order cannot be filled', async () => {
    const app = await start();
    broker.fault = 'notFilled';
    let message = '';
    await act(async () => { await app.current.trading.place(on, symbol, plan, draft).catch((e: Error) => { message = e.message; }); });
    expect(message).toContain(`before ${name} could fill`);
    expect(app.current.journal).toHaveLength(0);
    expect(broker.exits).toHaveLength(0);
  });

  it('closes the trade at once when the broker refuses its stop', async () => {
    const app = await start();
    broker.fault = 'stopRefused';
    await place(app);
    expect(broker.position).toBeNull();
    expect(app.current.trading.notice).toMatchObject({ isProblem: true });
  });

  it('moves the stop and leaves the target, and the other way round', async () => {
    const app = await start();
    await place(app);
    await act(async () => { await app.current.trading.setLevels(app.current.journal[0], { stop: nextStop }); });
    expect([held('stop'), held('target')]).toEqual([[nextStop], [target]]);
    await act(async () => { await app.current.trading.setLevels(app.current.journal[0], { target: nextTarget }); });
    expect([held('stop'), held('target')]).toEqual([[nextStop], [nextTarget]]);
    await act(async () => { await app.current.trading.setLevels(app.current.journal[0], { target: null }); });
    expect([held('stop'), held('target')]).toEqual([[nextStop], []]);
    expect(app.current.journal[0]).toMatchObject({ stopLoss: stop, takeProfit: undefined, chart: { stop: nextStop } });
  });

  it('knows its own stop when the trade has no target', async () => {
    const app = await start();
    await place(app, { ...plan, target: null }, { ...draft, takeProfit: undefined });
    expect([held('stop'), held('target')]).toEqual([[stop], []]);
    await act(async () => { await app.current.trading.setLevels(app.current.journal[0], { stop: nextStop }); });
    expect([held('stop'), held('target')]).toEqual([[nextStop], []]);
  });

  it('writes down the result when an exit is hit', async () => {
    const app = await start();
    await place(app);
    broker.closeAt(target);
    await comeBack();
    await waitFor(() => expect(app.current.journal[0].status).toBe('won'));
    const { exitPrice, rMultiple, broker: result } = app.current.journal[0];
    expect([exitPrice, rMultiple]).toEqual([target, 2]);
    if (!isYen) expect(broker.exits).toHaveLength(0); // OANDA ties exits to their trade itself
    // The fees at the crypto brokers are 0.05% each way. OANDA charged half a euro for keeping it open.
    const fees = isYen ? 0.5 : size * (100_000 + target) * 0.0005;
    expect(result!.fees).toBeCloseTo(fees, 3);
    expect(result!.profit).toBeCloseTo(size * (target - (isYen ? 150 : 100_000)) * (isYen ? 0.006 : 1) - fees, 1);
  });

  it('closes on request, and leaves no exit behind for the next trade', async () => {
    const app = await start();
    await place(app);
    await act(async () => { await app.current.trading.close(app.current.journal[0]); });
    expect(broker.position).toBeNull();
    expect(broker.exits).toHaveLength(0);
    expect(app.current.journal[0].status).toBe('lost');
  });

  it('explains a wrong key', async () => {
    const app = await start();
    await expect(app.current.trading.connect(id, 'demo', { ...access, apiKey: isYen ? 'other' : 'k', secret: 'other' })).rejects.toThrow(/does not accept|did not accept/);
  });

  it('trades with real money only on the real account, and follows it there', async () => {
    const app = await start();
    const demo = broker;
    const seen = demo.requests.length;
    broker = new Fake();
    broker.account = 'real';
    broker.equity = 5000;
    vi.stubGlobal('fetch', broker.fetch);
    await act(async () => { await app.current.trading.connect(id, 'real', access); });
    await act(async () => { await app.current.trading.place(`${id}:real`, symbol, plan, draft); });
    expect(broker.entries).toBe(1);
    expect(demo.requests).toHaveLength(seen);
    expect([held('stop'), held('target')]).toEqual([[stop], [target]]);
    const { live } = app.current.journal[0].broker!;
    expect(live!.account).toBe('real');
    expect(live!.risk).toBeGreaterThan(48);
    expect(live!.risk).toBeLessThanOrEqual(50);
    await act(async () => { await app.current.trading.close(app.current.journal[0]); });
    expect(broker.position).toBeNull();
    expect(app.current.journal[0].status).toBe('lost');
  });

  it.runIf(id === 'binance' || id === 'okx')('refuses a real key that can take money out', async () => {
    const app = await start();
    broker = new Fake();
    broker.account = 'real';
    broker.canWithdraw = true;
    vi.stubGlobal('fetch', broker.fetch);
    await expect(app.current.trading.connect(id, 'real', access)).rejects.toThrow(/out of your account/);
    expect(app.current.trading.connected).toEqual(new Set([on]));
  });
});

it('keeps an exit left over from an earlier trade away from the next one', async () => {
  vi.stubGlobal('crypto', webcrypto);
  for (const [Fake, open] of [[FakeBinance, (await import('./brokers/binance')).binance], [FakeGate, (await import('./brokers/gate')).gate]] as const) {
    const fake = new Fake();
    vi.stubGlobal('fetch', fake.fetch);
    fake.exits = [{ id: '900', kind: 'target', price: '100500' }];
    const session = await open.open({ broker: open.id, account: 'demo', region: 'global', apiKey: 'k', key: await toSigningKey(FAKE_SECRET, open.hash) });
    const fresh = await session.readQuote(await session.readRules(open.symbols.btc));
    await session.sendEntry(fresh, 'long', sizeOrder(fresh, long, open.name) as SizedOrder, 'tp-1');
    expect(fake.exits.map(e => Number(e.price))).toEqual([99_000, 102_000]);
  }
  vi.unstubAllGlobals();
});

it('asks which OANDA account to use before real money can go to the wrong one', async () => {
  const fake = new FakeOanda();
  fake.account = 'real';
  fake.otherAccounts = ['101-2'];
  vi.stubGlobal('fetch', fake.fetch);
  const oanda = BROKERS.find(b => b.id === 'oanda')!;
  const open = (accountId?: string) => oanda.open({ broker: 'oanda', account: 'real', region: 'global', apiKey: 'token', accountId });
  await expect(open()).rejects.toThrow('101-1, 101-2');
  await expect(open('101-9')).rejects.toThrow('does not open that account');
  await (await open('101-1')).check();
  expect(fake.requests.at(-1)!.path).toBe('/v3/accounts/101-1/summary');
  vi.unstubAllGlobals();
});
