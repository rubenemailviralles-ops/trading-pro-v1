// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountsOf, isFrom, lastDays, measureAccount, measureTrades } from './accountStats';
import { brokerOf } from './brokers';
import { AccountState, LedgerEntry, TradeKey } from './brokers/broker';
import { toSigningKey } from './brokers/http';
import { AccountPage } from './components/AccountPage';
import { FakeBinance, FakeGate, FakeOanda, FakeOkx } from './fakeBrokers';
import { FAKE_SECRET, FakeBybit } from './fakeBybit';
import { LiveTrade } from './types';

const DAY = 86_400_000;
const now = new Date(2027, 0, 1, 15).getTime();
const ago = (days: number) => now - days * DAY;
const account = (equity: number, openProfit = 0): AccountState => ({ currency: 'USDT', equity, openProfit, available: equity });
const entry = (days: number, kind: LedgerEntry['kind'], amount: number): LedgerEntry => ({ at: ago(days), kind, amount });

describe('measuring an account', () => {
  it('gives the gain and the drawdown in money and percent', () => {
    // 1000, 1100, 880, 990
    const stats = measureAccount(account(990), [entry(3, 'trade', 100), entry(2, 'trade', -220), entry(1, 'trade', 110)], ago(30), now);
    expect(stats.startBalance).toBeCloseTo(1000);
    expect(stats.profit).toBeCloseTo(-10);
    expect(stats.percent).toBeCloseTo(-1);
    expect(stats.worstFall.money).toBeCloseTo(220);
    expect(stats.worstFall.percent).toBeCloseTo(20);
    expect(stats.worstFallAt).toBe(ago(2));
    expect(stats.fallNow.money).toBeCloseTo(110);
    expect(stats.fallNow.percent).toBeCloseTo(10);
  });

  it('does not count deposits and withdrawals as results', () => {
    const stats = measureAccount(account(5500), [entry(5, 'trade', 100), entry(4, 'transfer', 8900), entry(3, 'transfer', -4500)], ago(30), now);
    expect(stats.startBalance).toBeCloseTo(1000);
    expect(stats.profit).toBeCloseTo(100);
    expect(stats.percent).toBeCloseTo(10);
    expect(stats.worstFall).toEqual({ money: 0, percent: 0 });
    expect(stats).toMatchObject({ deposits: 8900, withdrawals: 4500 });
  });

  it('counts a result with its fee, and open trades at their value now', () => {
    const stats = measureAccount(account(1040, -50), [entry(2, 'fee', -10), entry(2, 'trade', 100)], ago(30), now);
    expect(stats.startBalance).toBeCloseTo(1000);
    expect(stats.profit).toBeCloseTo(40);
    expect(stats.worstFall.money).toBeCloseTo(50); // the fee alone was no fall
    expect(stats.fallNow.money).toBeCloseTo(50);
    expect(stats).toMatchObject({ trading: 100, fees: -10, openProfit: -50 });
  });

  it('starts from nothing when the first deposit came within the period, and survives an empty account', () => {
    const stats = measureAccount(account(1100), [entry(5, 'transfer', 1000), entry(4, 'trade', 100)], ago(30), now);
    expect(stats.startBalance).toBeCloseTo(0);
    expect(stats.percent).toBeCloseTo(10);
    expect(measureAccount(account(0), [], ago(30), now)).toMatchObject({ profit: 0, percent: 0, worstFallAt: null });
  });

  it('keeps the lowest point of a long history on the chart', () => {
    const ledger = Array.from({ length: 3000 }, (_, i) => entry(29 - i / 110, 'trade', i === 1500 ? -400 : i === 1501 ? 400 : 1));
    const { curve, worstFall } = measureAccount(account(10_000), ledger, ago(30), now);
    expect(curve.length).toBeLessThan(300);
    expect(worstFall.money).toBeCloseTo(400);
    const low = curve.findIndex((p, i) => i > 0 && curve[i - 1].profit - p.profit > 350);
    expect(low).toBeGreaterThan(0);
  });

  it('lists days without a result too', () => {
    const { days } = measureAccount(account(1000), [entry(2, 'trade', 5), entry(2, 'trade', 6), entry(0, 'trade', -3)], ago(30), now);
    expect(lastDays(days, 4, now).map(d => d.profit)).toEqual([0, 11, 0, -3]);
    expect(lastDays(days, 4, now)[3].day).toBe('2027-01-01');
  });
});

const trade = (id: string, profit: number, broker: Partial<NonNullable<LiveTrade['broker']>>, pair = 'BTC/USDT'): LiveTrade => ({
  id, systemId: 's', tradeNumber: 1, pair, direction: 'long', entryPrice: 1, status: profit > 0 ? 'won' : 'lost', notes: '', date: '2026-12-30', time: '10:00', duration: 60,
  broker: { key: id, name: 'OKX', profit, ...broker },
});

it('takes only the trades of the chosen account, whichever way they came in', () => {
  const live = { broker: 'okx' as const, account: 'real' as const, symbol: 'x', openedAt: 0, risk: 1 };
  const trades = [
    trade('a', 30, { source: 'okx:import' }), trade('b', -10, { live }), trade('c', 50, { source: 'okx:demo' }), trade('d', 7, { key: 'bybit:1', name: 'Bybit' }),
    { ...trade('e', 0, { source: 'okx:real', profit: undefined }), status: 'active' as const }, trade('f', 20, { source: 'okx:real' }, 'ETH/USDT'),
  ];
  const stats = measureTrades(trades, 'okx:real', ago(30));
  expect(stats).toMatchObject({ trades: 3, wins: 2, losses: 1, averageWin: 25, averageLoss: -10, profitFactor: 5 });
  expect(stats.markets.map(m => [m.market, m.profit])).toEqual([['BTC/USDT', 20], ['ETH/USDT', 20]]);
  expect(isFrom(trades[3], 'bybit:import')).toBe(true);
  expect(measureTrades(trades, 'okx:demo', ago(30)).trades).toBe(1);
  expect(measureTrades(trades, 'okx:real', ago(1)).trades).toBe(0);
  expect(accountsOf(['okx:demo', 'okx:import', 'okx:real', 'gate:import', 'topstepx:import'])).toEqual(['okx:real', 'gate:import', 'okx:demo']);
});

describe.each([
  { id: 'binance', Fake: FakeBinance, rows: 1100, currency: 'USDT' },
  { id: 'okx', Fake: FakeOkx, rows: 230, currency: 'USDT' },
  { id: 'bybit', Fake: FakeBybit, rows: 230, currency: 'USD' },
  { id: 'gate', Fake: FakeGate, rows: 1100, currency: 'USDT' },
  { id: 'oanda', Fake: FakeOanda, rows: 1100, currency: 'EUR' },
] as const)('reading an account at $id', ({ id, Fake, rows, currency }) => {
  let broker: InstanceType<typeof Fake>;
  let key: TradeKey;
  beforeEach(async () => {
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    localStorage.clear();
    broker = new Fake();
    vi.stubGlobal('fetch', broker.fetch);
    key = { broker: id, account: 'demo', region: 'global', apiKey: id === 'oanda' ? 'token' : 'k', passphrase: 'pass', ...(id !== 'oanda' && { key: await toSigningKey(FAKE_SECRET, brokerOf(id).hash) }) };
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('reads every change to the balance once, over all pages', async () => {
    const start = Date.now() - 20 * DAY;
    const kinds = ['trade', 'fee', 'funding', 'transfer'] as const;
    broker.ledger = Array.from({ length: rows }, (_, i) => ({ at: start + i * 60_000, kind: kinds[i % 4], amount: i % 4 === 1 ? -1 - i : 1 + i }));
    const session = await brokerOf(id).open(key);
    const got = (await session.readLedger(start)).sort((a, b) => a.at - b.at);
    expect(got).toEqual(broker.ledger);
    expect(await session.readLedger(start + 10 * 60_000)).toHaveLength(rows - 10);
  });

  it('shows gain, drawdown and account value', async () => {
    const at = Date.now();
    broker.equity = 1200;
    broker.openProfit = id === 'okx' ? 0 : -40; // the stand-in for OKX has no open trade
    const closed = id === 'okx' ? 200 : 240;
    broker.ledger = [{ at: at - 3 * DAY, kind: 'trade', amount: closed + 10 }, { at: at - 3 * DAY, kind: 'fee', amount: -10 }];
    render(<AccountPage keys={{ [`${id}:demo`]: key }} trades={[]} />);
    const result = await screen.findByLabelText('Account result');
    const sign = currency === 'EUR' ? (n: string) => `${n} EUR` : (n: string) => n.replace(/^([+-]?)/, '$1$');
    expect(within(result).getByText(sign('1,200.00'))).toBeTruthy();
    expect(within(result).getByText('Gain').parentElement!.textContent).toContain(`${sign('+200.00')}+20.00%`);
    expect(within(result).getByText('Drawdown now').parentElement!.textContent).toContain(id === 'okx' ? `${sign('0.00')}0.00%` : `${sign('-40.00')}-3.23%`);
    expect(screen.getByText('Balance at the start').parentElement!.textContent).toContain(sign('1,000.00'));
    expect(screen.queryByText('1 year') !== null).toBe(brokerOf(id).historyDays > 364);
  });
});

it('says why an account cannot be read, and reads it again when asked', async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const broker = new FakeGate();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockImplementation(broker.fetch));
  const key: TradeKey = { broker: 'gate', account: 'demo', region: 'global', apiKey: 'k', key: await toSigningKey(FAKE_SECRET, 'SHA-512') };
  render(<AccountPage keys={{ 'gate:demo': key }} trades={[]} />);
  expect((await screen.findByRole('alert')).textContent).toContain('Could not reach Gate');
  fireEvent.click(screen.getByLabelText('Refresh'));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(screen.getByText('$10,000.00', { selector: 'span' })).toBeTruthy();
  cleanup();
  vi.unstubAllGlobals();
});
