// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mergeHistory, rememberDeleted, useBrokerSync } from './brokerSync';
import { findStop, Fill, joinFills, splitFills } from './brokers/history';
import { FakeBinance, FakeGate, FakeOanda, FakeOkx } from './fakeBrokers';
import { FAKE_SECRET, FakeBybit } from './fakeBybit';
import { LiveTrade } from './types';
import { useBrokerTrading } from './useBrokerTrading';

// The test database cannot hold a signing key, so the key store is replaced
const keys = vi.hoisted(() => ({ trade: {} as Record<string, unknown>, read: {} as Record<string, any> }));
vi.mock('./brokers/keys', async original => ({
  ...await original<typeof import('./brokers/keys')>(),
  readTradeKeys: async () => ({ ...keys.trade }),
  saveTradeKey: async (key: { broker: string; account: string }) => { keys.trade[`${key.broker}:${key.account}`] = key; },
  readImportKeys: async () => ({ ...keys.read }),
  saveImportKey: async (key: { broker: string }) => { keys.read[`${key.broker}:import`] = key; },
  forgetImportKey: async (broker: string) => { delete keys.read[`${broker}:import`]; },
}));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  localStorage.clear();
  keys.trade = {};
  keys.read = {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const start = (first: LiveTrade[] = []) => {
  const imported = vi.fn();
  const { result } = renderHook(() => {
    const [journal, setJournal] = useState(first);
    const trading = useBrokerTrading(journal, setJournal, true);
    return { journal, setJournal, trading, sync: useBrokerSync({ liveTrades: journal, onChange: setJournal, systems: [{ id: 's' }, { id: 's2' }], isOn: true, tradeKeys: trading.keys, onImported: imported }) };
  });
  return { get current() { return result.current; }, imported };
};
type App = ReturnType<typeof start>;
const source = (app: App, id: string) => app.current.sync.sources.find(s => s.id === id);
const syncNow = async (app: App, id: string, days?: number) => {
  await waitFor(() => expect(app.current.sync.isBusy).toBe(false)); // it may be reading on its own
  await act(async () => { await app.current.sync.sync(id as 'okx:demo', days); });
};

describe.each([
  { id: 'binance', name: 'Binance', Fake: FakeBinance, symbol: 'BTCUSDT', pair: 'BTC/USDT' },
  { id: 'okx', name: 'OKX', Fake: FakeOkx, symbol: 'BTC-USDT-SWAP', pair: 'BTC/USDT' },
  { id: 'gate', name: 'Gate', Fake: FakeGate, symbol: 'BTC_USDT', pair: 'BTC/USDT' },
  { id: 'oanda', name: 'OANDA', Fake: FakeOanda, symbol: 'USD_JPY', pair: 'USD/JPY' },
] as const)('importing from $name', ({ id, name, Fake, symbol, pair }) => {
  const isYen = id === 'oanda';
  const access = { region: 'global', apiKey: isYen ? 'token' : 'k', secret: isYen ? '' : FAKE_SECRET, passphrase: 'pass' };
  const [entry, exit, stop] = isYen ? [150, 148, 151] : [100_000, 98_000, 101_000];
  let broker: InstanceType<typeof Fake>;
  /** A short that made twice its risk. */
  const tradeElsewhere = (daysAgo: number) => broker.tradeElsewhere('short', isYen ? 1000 : 0.1, entry, exit, stop, Math.floor((Date.now() - daysAgo * DAY) / 1000) * 1000, Math.floor((Date.now() - daysAgo * DAY + HOUR) / 1000) * 1000);
  beforeEach(() => {
    broker = new Fake();
    vi.stubGlobal('fetch', broker.fetch);
  });

  it('reads the chosen period with a key that can only read, and adds every trade once', async () => {
    broker.account = 'real';
    broker.canTrade = false;
    tradeElsewhere(50);
    tradeElsewhere(9);
    const app = start();
    await act(async () => { await app.current.sync.connect(id, access, { systemId: 's2', days: 30 }); });
    await waitFor(() => expect(app.current.journal).toHaveLength(1));
    const [trade] = app.current.journal;
    expect(trade).toMatchObject({ pair, direction: 'short', entryPrice: entry, exitPrice: exit, stopLoss: stop, rMultiple: 2, status: 'won', duration: 60, systemId: 's2', broker: { name, volume: isYen ? 1000 : 0.1 } });
    const fees = isYen ? 0.5 : 198_000 * 0.1 * 0.0005;
    expect(trade.broker!.fees).toBeCloseTo(fees, 3);
    expect(trade.broker!.profit).toBeCloseTo((isYen ? 2000 * 0.006 : 200) - fees, 2);
    expect(source(app, `${id}:import`)).toMatchObject({ message: '1 trade imported.', error: null, progress: null });

    await syncNow(app, `${id}:import`, 30);
    expect(app.current.journal).toHaveLength(1);
    await syncNow(app, `${id}:import`, 60);
    expect(app.current.journal).toHaveLength(2);
  });

  it('imports from an account that is connected for trading, from that moment on', async () => {
    tradeElsewhere(5);
    const app = start();
    await act(async () => { await app.current.trading.connect(id, 'demo', access); });
    await syncNow(app, `${id}:demo`);
    expect(app.current.journal).toHaveLength(0);
    tradeElsewhere(1.5 / 24);
    broker.closed.at(-1)!.at = Date.now();
    broker.closed.at(-1)!.openedAt = Date.now();
    await syncNow(app, `${id}:demo`);
    expect(app.current.journal).toHaveLength(1);
    expect(app.current.journal[0]).toMatchObject({ systemId: 's', broker: { name: `${name} demo`, source: `${id}:demo` } });
    await syncNow(app, `${id}:demo`, 30);
    expect(app.current.journal).toHaveLength(2);
  });

  it('never doubles a trade the app placed, and never brings back a deleted one', async () => {
    const app = start();
    await act(async () => { await app.current.trading.connect(id, 'demo', access); });
    const target = isYen ? 152 : 102_000;
    const draft: LiveTrade = { id: 'live-1', systemId: 's', tradeNumber: 1, pair, direction: 'long', entryPrice: entry, stopLoss: isYen ? 149 : 99_000, status: 'active', notes: 'Mine', date: '2026-01-01', time: '00:00' };
    await act(async () => { await app.current.trading.place(`${id}:demo`, symbol, { direction: 'long', stop: isYen ? 149 : 99_000, target, riskPercent: 1 }, draft); });
    await syncNow(app, `${id}:demo`, 30);
    expect(app.current.journal.map(t => t.status)).toEqual(['active']);
    broker.closeAt(target);
    await syncNow(app, `${id}:demo`, 30);
    // The app follows its own trades, so the import leaves this one alone
    expect(app.current.journal).toHaveLength(1);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(app.current.journal[0].status).toBe('won'));
    await syncNow(app, `${id}:demo`, 30);
    expect(app.current.journal).toHaveLength(1);
    expect(app.current.journal[0]).toMatchObject({ id: 'live-1', notes: 'Mine' });

    tradeElsewhere(3);
    await syncNow(app, `${id}:demo`, 30);
    expect(app.current.journal).toHaveLength(2);
    act(() => { rememberDeleted(app.current.journal); app.current.setJournal([]); });
    await syncNow(app, `${id}:demo`, 30);
    expect(app.current.journal).toHaveLength(0);
  });

  it.runIf(id === 'binance' || id === 'okx')('refuses a key for importing that can trade or take money out', async () => {
    broker.account = 'real';
    const app = start();
    const connect = () => app.current.sync.connect(id, access, { systemId: 's', days: 30 });
    await expect(connect()).rejects.toThrow('can place trades');
    broker.canWithdraw = true;
    await expect(connect()).rejects.toThrow(/(move|take) money out/);
    expect(app.current.sync.sources).toHaveLength(0);
  });
});

describe('syncing', () => {
  it('moves the Bybit connection from before, and goes on where it stopped', async () => {
    const bybit = new FakeBybit();
    bybit.readOnly = 1;
    const fetch = vi.fn(bybit.fetch);
    vi.stubGlobal('fetch', fetch);
    const syncFrom = Date.now() - 2 * DAY;
    localStorage.setItem('bybit_connection', JSON.stringify({ region: 'eu', apiKey: 'k', secret: FAKE_SECRET, systemId: 's2', risk: 50, syncFrom, lastSync: syncFrom }));
    const app = start();
    await waitFor(() => expect(source(app, 'bybit:import')?.lastSync).toBeGreaterThan(syncFrom));
    expect(source(app, 'bybit:import')).toMatchObject({ systemId: 's2', risk: 50, error: null });
    expect(localStorage.getItem('bybit_connection')).toBeNull();
    expect(JSON.stringify(localStorage)).not.toContain(FAKE_SECRET);
    expect(keys.read['bybit:import'].region).toBe('eu');
    const asked = fetch.mock.calls.map(([url]) => new URL(String(url))).find(u => u.pathname === '/v5/execution/list')!;
    expect(asked.host).toBe('api.bybit.eu');
    expect(Number(asked.searchParams.get('startTime'))).toBe(syncFrom);
  });

  it('reads new trades by itself, and says so', async () => {
    const okx = new FakeOkx();
    okx.canTrade = false;
    okx.account = 'real';
    vi.stubGlobal('fetch', okx.fetch);
    const app = start();
    await act(async () => { await app.current.sync.connect('okx', { region: 'global', apiKey: 'k', secret: FAKE_SECRET, passphrase: 'pass' }, { systemId: 's', days: 30 }); });
    await waitFor(() => expect(app.current.sync.isBusy).toBe(false));
    okx.tradeElsewhere('long', 1, 100, 101, 99, Date.now(), Date.now());
    const later = Date.now() + 11 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(app.current.journal).toHaveLength(1));
    expect(app.imported).toHaveBeenCalledWith(1, 'OKX');
    vi.restoreAllMocks();
    await act(async () => { await app.current.sync.disconnect('okx:import'); });
    expect(app.current.sync.sources).toHaveLength(0);
    expect(app.current.journal).toHaveLength(1);
  });

  it('shows what went wrong, and keeps the time it was read up to', async () => {
    const gate = new FakeGate();
    vi.stubGlobal('fetch', gate.fetch);
    const app = start();
    await act(async () => { await app.current.trading.connect('gate', 'demo', { region: 'global', apiKey: 'k', secret: FAKE_SECRET, passphrase: '' }); });
    await waitFor(() => expect(app.current.sync.isBusy).toBe(false));
    const before = localStorage.getItem('broker_sync');
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60_000); // past the time a session is kept
    await syncNow(app, 'gate:demo');
    vi.restoreAllMocks();
    expect(source(app, 'gate:demo')?.error).toContain('Could not reach Gate');
    expect(localStorage.getItem('broker_sync')).toBe(before);
  });

  it('closes a trade the app placed when only the import is still connected', () => {
    const openedAt = Date.now() - HOUR;
    const mine: LiveTrade = {
      id: 'live-1', systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, stopLoss: 90, status: 'active', notes: '', date: '2026-01-01', time: '00:00',
      broker: { key: 'gate:BTC_USDT:long:7', name: 'Gate', live: { broker: 'gate', account: 'real', symbol: 'BTC_USDT', openedAt, risk: 10 } },
    };
    const history = { startedEarlier: 0, currency: 'USDT', trades: [{
      key: 'gate:BTC_USDT:long:123', market: 'BTC_USDT', symbol: 'BTCUSDT', direction: 'long' as const, entryPrice: 100, exitPrice: 120, openedAt: openedAt - 900, closedAt: openedAt + 60_000, timesAreUtc: true, profit: 19,
    }] };
    expect(mergeHistory([mine], history, 'gate:real', { systemId: 's' }).count).toBe(0);
    const { journal, count } = mergeHistory([mine], history, 'gate:import', { systemId: 's' });
    expect(count).toBe(1);
    expect(journal).toHaveLength(1);
    expect(journal[0]).toMatchObject({ id: 'live-1', status: 'won', rMultiple: 2, broker: { key: 'gate:BTC_USDT:long:7', profit: 19 } });
    expect(mergeHistory(journal, history, 'gate:import', { systemId: 's' }).count).toBe(0);
  });
});

describe('joining fills', () => {
  const fill = (side: 'Buy' | 'Sell', size: number, price: number, at: number): Omit<Fill, 'closing'> => ({ symbol: 'X', side, orderId: `o${at}`, size, price, at, profit: 0, fee: size });
  const run = (fills: Omit<Fill, 'closing'>[], held: number) => {
    const split = splitFills(fills, held);
    const joined = joinFills(split.fills);
    return { ...joined, startedEarlier: split.startedEarlier, trades: joined.finished.map(p => [p.direction, p.opened, p.openedValue / p.opened, p.closedValue / p.closed, p.fees]) };
  };

  it('splits a fill that turns a position round, with its fee', () => {
    const { trades, openSince } = run([fill('Buy', 1, 10, 1), fill('Sell', 3, 12, 2), fill('Buy', 2, 11, 3), fill('Buy', 0.1, 10, 4), fill('Buy', 0.2, 10, 5)], 0.3);
    expect(trades).toEqual([['long', 1, 10, 12, 2], ['short', 2, 12, 11, 4]]);
    expect(openSince).toBe(4);
  });

  it('leaves out a position from before the period, also when it was added to', () => {
    expect(run([fill('Buy', 1, 10, 1), fill('Sell', 1, 11, 2), fill('Sell', 1, 12, 3), fill('Buy', 2, 10, 4), fill('Sell', 2, 13, 5)], 0)).toMatchObject({ startedEarlier: 1, trades: [['long', 2, 10, 13, 4]] });
    // Turned round: what is left of that fill opens the first trade that is known in full
    expect(run([fill('Sell', 3, 11, 1), fill('Buy', 1, 9, 2)], 0)).toMatchObject({ startedEarlier: 1, trades: [['short', 1, 11, 9, 2]] });
    expect(run([fill('Sell', 1, 11, 1)], 2)).toMatchObject({ startedEarlier: 1, trades: [], openSince: undefined });
  });

  it('takes the first stop on the losing side, and knows one that came with the entry', () => {
    const trade = { market: 'X', direction: 'long' as const, entryPrice: 100, openedAt: 100_000, closedAt: 900_000 };
    const stop = (price: number, at: number, market = 'X') => ({ market, direction: 'long' as const, price, at });
    expect(findStop([stop(98, 400_000), stop(95, 101_000), stop(101, 99_000), stop(90, 99_000, 'Y')], trade)).toEqual({ stopLoss: 95, stopIsOriginal: true });
    expect(findStop([stop(98, 400_000)], trade)).toEqual({ stopLoss: 98, stopIsOriginal: false });
    expect(findStop([stop(95, 10_000)], trade)).toEqual({});
  });
});
