// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkLiveTrades } from '../checkData';
import { measureDay, useLossLimit } from '../lossLimit';
import { BacktestTrade, LiveTrade, TradingSystem } from '../types';
import { hurriedScore, hurriedTrades, isBigger, recentLoss, usualRisk } from './coolDown';
import { earnedLevel } from './earned';
import { firmDay, measureProp, propStop } from './prop';
import { DEFAULT_GUARDS, endBreak, GUARDS_KEY, parseGuards, PROP_PRESETS, PropAccount, saveGuard, startBreak } from './settings';
import { useRiskGuards } from './useRiskGuards';

process.env.TZ = 'America/Noronha'; // two hours behind UTC, three behind Prague in winter
const NOW = Date.parse('2026-12-29T15:00:00Z');

let count = 0;
/** Closed at the given UTC moment, such as "29 12:00" for 29 December. */
const trade = (rMultiple: number, at = '29 12:00', over: Partial<LiveTrade> = {}): LiveTrade => ({
  id: `t${count++}`, systemId: 's', tradeNumber: 1, pair: 'EUR/USD', direction: 'long', entryPrice: 100, stopLoss: 99, status: rMultiple < 0 ? 'lost' : rMultiple > 0 ? 'won' : 'breakeven',
  rMultiple, notes: '', date: `2026-12-${at.slice(0, 2)}`, time: at.slice(3), duration: 0, propAccount: 'a', riskPercent: 1, ...over,
});
const account = (over: Partial<PropAccount> = {}): PropAccount => ({
  ...PROP_PRESETS[0].rules, id: 'a', name: 'FTMO', size: 100_000, currency: 'USD', risk: 1, stopAt: 80, since: '2026-12-01', startBalance: 100_000, ...over,
});
const state = (trades: LiveTrade[], over: Partial<PropAccount> = {}, now = NOW) => measureProp(account(over), trades, now);

describe('a prop firm account', () => {
  it('copies the limits of the firm into money', () => {
    expect(state([])).toMatchObject({ balance: 100_000, dailyRoom: 5000, totalRoom: 10_000, room: 5000, safeRoom: 4000, targetLeft: 10_000, status: 'open' });
  });

  it('measures the day from the balance it began with', () => {
    // FTMO: up 3% before today, so today may end 5,000 under 103,000
    const s = state([trade(3, '28 12:00'), trade(-2)]);
    expect(s).toMatchObject({ balance: 101_000, lostToday: 2000, dailyRoom: 3000, totalRoom: 11_000 });
  });

  it('begins a new day on the clock of the firm, also when clocks change', () => {
    const prague = { dayStart: '00:00', dayZone: 'Europe/Prague' };
    const day = (at: string, zone = prague) => firmDay(Date.parse(at), zone);
    expect(day('2026-12-28T23:00Z') - day('2026-12-28T22:59Z')).toBe(1);
    expect(day('2026-07-01T22:00Z') - day('2026-07-01T21:59Z')).toBe(1);
    const chicago = { dayStart: '17:00', dayZone: 'America/Chicago' };
    expect(day('2026-12-29T23:00Z', chicago) - day('2026-12-29T22:59Z', chicago)).toBe(1);
    expect(day('2026-11-01T23:00Z', chicago) - day('2026-11-01T22:59Z', chicago)).toBe(1); // the day the clocks went back
    expect(state([trade(-3, '28 22:30'), trade(-1, '28 23:30')])).toMatchObject({ lostToday: 1000, nextDayAt: Date.parse('2026-12-29T23:00Z') });
  });

  it('stops early, and stays stopped after a win on the same day', () => {
    const s = state([trade(-4, '29 10:00'), trade(3)]);
    expect(s).toMatchObject({ status: 'stopped', lostToday: 1000, isOnlyToday: true });
    expect(propStop(account(), s)).toBe('FTMO lost $4,000 today, and you chose to stop at 80% of its $5,000 daily limit.');
    expect(state([trade(-3.9)]).status).toBe('open');
    expect(state([trade(-4, '28 10:00')]).status).toBe('open');
  });

  it('knows a reached daily limit from a reached total limit', () => {
    expect(state([trade(-5)])).toMatchObject({ status: 'daily-limit', isOnlyToday: true });
    expect(state([trade(-5, '27 10:00'), trade(1)])).toMatchObject({ status: 'open', brokenDays: ['2026-12-27'] });
    const lost = state([trade(-4, '26 10:00'), trade(-4, '27 10:00'), trade(-2, '28 10:00'), trade(5)]);
    expect(lost).toMatchObject({ status: 'total-limit', isOnlyToday: false });
    expect(state([trade(-4, '26 10:00'), trade(-4, '27 10:00')])).toMatchObject({ status: 'stopped', isOnlyToday: false, totalRoom: 2000 });
  });

  it('moves the total limit as each firm does', () => {
    const up = [trade(6, '27 10:00'), trade(-1, '28 10:00'), trade(3, '29 10:00')]; // 106, 105, 108
    expect(state(up, { totalLossMode: 'fixed' }).totalRoom).toBeCloseTo(18_000);
    expect(state(up, { totalLossMode: 'daily' }).totalRoom).toBeCloseTo(12_000); // from 106 at a day's end
    expect(state(up, { totalLossMode: 'always' }).totalRoom).toBeCloseTo(10_000);
    expect(state(up, { totalLoss: 3, totalLossMode: 'daily-to-start' }).totalRoom).toBeCloseTo(8000); // stays at the start
    expect(state(up.slice(0, 1), { totalLoss: 10, totalLossMode: 'daily-to-start' }).totalRoom).toBeCloseTo(10_000);
  });

  it('counts open trades as if they hit their stops', () => {
    const open = (over: Partial<LiveTrade> = {}) => trade(0, '29 14:00', { status: 'active', rMultiple: undefined, ...over });
    expect(state([open()])).toMatchObject({ openRisk: 1000, room: 4000, balance: 100_000 });
    expect(state([open({ chart: { stop: 99.5, since: 0 } })]).openRisk).toBe(500);
    expect(state([open({ chart: { stop: 101, since: 0 } })]).openRisk).toBe(0);
    expect(state([open({ stopLoss: undefined })]).openRisk).toBe(1000);
  });

  it('is passed only with the target, the days and the best day all met', () => {
    const days = ['22', '23', '24', '28'].map(d => trade(2.5, `${d} 10:00`));
    expect(state(days)).toMatchObject({ status: 'passed', tradingDays: 4, bestDay: 2500, bestDayMax: 5000 });
    expect(state(days.slice(1)).status).toBe('open');
    expect(state([trade(6, '21 10:00'), ...days.slice(0, 3).map(t => ({ ...t, rMultiple: 1.4 }))]).status).toBe('open'); // 6,000 of 10,200 in a day
    expect(state(days, { bestDay: 0, minDays: 0 }).status).toBe('passed');
  });

  it('takes the money of an import, and the share of an account with another size', () => {
    const broker = { key: 'k', name: 'MetaTrader', profit: -750 };
    expect(state([trade(-1, '29 12:00', { broker })]).lostToday).toBe(750);
    const live = (risk: number) => ({ key: 'k', name: 'Bybit', profit: -risk, live: { account: 'demo' as const, symbol: 'X', openedAt: NOW, risk, riskPercent: 1 } });
    expect(state([trade(-1, '29 12:00', { broker: live(1050) })]).lostToday).toBeCloseTo(1050); // 105,000 in the account
    expect(state([trade(-1, '29 12:00', { broker: live(50) })]).lostToday).toBeCloseTo(1000); // a small demo account
  });

  it('leaves out other accounts and trades from before the start', () => {
    expect(state([trade(-1, '29 12:00', { propAccount: 'b' }), trade(-1, '29 12:00', { propAccount: undefined }), trade(-1, '27 12:00')], { since: '2026-12-28', startBalance: 104_000 }))
      .toMatchObject({ balance: 104_000, totalRoom: 14_000 });
  });
});

describe('cool-down', () => {
  const at = (time: string) => Date.parse(`2026-12-29T${time}:00Z`);
  it('notices a fresh loss, by when it closed', () => {
    const loss = trade(-1, '29 11:00', { duration: 60 });
    expect(recentLoss([loss], at('12:04'), 15)).toMatchObject({ minutesAgo: 4 });
    expect(recentLoss([loss], at('12:15'), 15)).toBeNull();
    expect(recentLoss([loss], at('11:30'), 15)).toBeNull();
    expect(recentLoss([trade(1, '29 12:00'), trade(-1, '29 12:00', { time: undefined })], at('12:04'), 15)).toBeNull();
  });

  it('finds the trades that followed a loss', () => {
    const list = [trade(-1, '29 10:00'), trade(-1, '29 10:10', { id: 'quick' }), trade(1, '29 10:20', { id: 'quick2' }), trade(-1, '29 12:00'), trade(1, '29 12:15')];
    expect(hurriedTrades(list, 15).map(t => t.id)).toEqual(['quick', 'quick2']);
    expect(hurriedScore(list, 15)).toBeNull();
  });

  it('compares a risk with the middle of the last trades', () => {
    const risks = [0.5, 0.5, 0.5, 0.5, 3].map((riskPercent, i) => trade(1, `2${i} 10:00`, { riskPercent }));
    expect(usualRisk(risks, 1)).toBe(0.5);
    expect(usualRisk(risks.slice(0, 4), 1)).toBe(1);
    expect(isBigger(0.6, 0.5)).toBe(false);
    expect(isBigger(1, 0.5)).toBe(true);
  });
});

describe('earned risk', () => {
  const tests = (...results: number[]) => results.map((rMultiple, i) => ({ id: `b${i}`, tradeNumber: i, outcome: 'win', rMultiple, notes: '' }) as BacktestTrade);
  // Its worst fall is 3R
  const system = (backtests = tests(...Array(17).fill(1), -1, -1, -1)): TradingSystem => ({ id: 's', name: 'Breakout', description: '', notes: '', images: [], createdAt: '', backtests });
  let minute = 0;
  const run = (results: number[], over: Partial<LiveTrade> = {}) => results.map(r => { minute++; return trade(r, `20 ${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`, over); });
  const settings = { ...DEFAULT_GUARDS.earned, isOn: true, trades: 5 };
  const level = (trades: LiveTrade[], s = system(), set = settings) => earnedLevel(s, [...trades].reverse(), set);
  beforeEach(() => { minute = 0; });

  it('goes up after enough trades with a profit', () => {
    expect(level([])).toMatchObject({ level: 'demo', count: 0, allowedDropR: 3, hasTest: true });
    expect(level(run([1, 1, -1, 1]))).toMatchObject({ level: 'demo', count: 4 });
    expect(level(run([1, 1, -1, 1, 1]))).toMatchObject({ level: 'small', count: 0 });
    expect(level(run([-1, -1, 1, 0.5, 0.5]))).toMatchObject({ level: 'demo', count: 5 }); // no profit yet
    expect(level(run(Array(10).fill(1)))).toMatchObject({ level: 'full' });
  });

  it('goes down when its losses get worse than in its test', () => {
    const up = run(Array(10).fill(1));
    expect(level([...up, ...run([-1, -1, -1])]).level).toBe('full');
    expect(level([...up, ...run([-1, -1, -1, -0.5])])).toMatchObject({ level: 'small', count: 0, droppedAt: expect.any(Number) });
    expect(level([...up, ...run(Array(8).fill(-1))])).toMatchObject({ level: 'demo' });
    expect(level([...up, ...run([-1, -1, -1, -1])], system(tests(1, 1)))).toMatchObject({ level: 'full', hasTest: false });
  });

  it('does not count demo trades once it trades real money, and starts again from a level set by hand', () => {
    const demo = { broker: { key: 'k', name: 'Bybit', live: { account: 'demo' as const, symbol: 'X', openedAt: 0, risk: 1 } } };
    expect(level([...run(Array(5).fill(1)), ...run(Array(9).fill(1), demo)])).toMatchObject({ level: 'small', count: 0 });
    const trades = run(Array(10).fill(1));
    expect(level(trades, system(), { ...settings, starts: { s: { level: 'small', at: NOW } } })).toMatchObject({ level: 'small', count: 0 });
  });
});

describe('the guards together', () => {
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ now: NOW }); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });
  const systems: TradingSystem[] = [{ id: 's', name: 'Breakout', description: '', notes: '', images: [], createdAt: '', backtests: [] }];
  const open = (trades: LiveTrade[], limit = 20) => renderHook(() => useRiskGuards(trades, systems, useLossLimit(trades, limit, 1), 1)).result;
  const useProp = (over: Partial<PropAccount> = {}) => act(() => saveGuard('prop', { isOn: true, accounts: [account({ risk: 0.5, ...over })], activeId: 'a' }));

  it('changes nothing until one is switched on', () => {
    const guards = open([trade(-4)]);
    expect(guards.current).toMatchObject({ lock: null, active: null, accounts: [] });
    expect(guards.current.check({ systemId: 's', to: 'real', riskPercent: 9 })).toBeNull();
    const plain = trade(1, '29 12:00', { propAccount: undefined, riskPercent: undefined });
    expect(guards.current.stamp(plain)).toBe(plain);
  });

  it('locks the prop account until the firm begins a new day, and the loss limit comes first', () => {
    useProp();
    const guards = open([trade(-4)]);
    expect(guards.current.lock).toMatchObject({ label: 'Locked until 21:00' }); // 00:00 in Prague
    act(() => { vi.advanceTimersByTime(8 * 3_600_000 + 1000); });
    expect(guards.current.lock).toBeNull();
    cleanup();
    vi.setSystemTime(NOW);
    expect(open([trade(-4)], 4).current.lock?.label).toBe('Locked until tomorrow');
  });

  it('opens again when new trades go to no account', () => {
    useProp();
    const guards = open([trade(-4)]);
    act(() => saveGuard('prop', { activeId: null }));
    expect(guards.current.lock).toBeNull();
    expect(guards.current.riskFor('s', 'real')).toBe(1);
  });

  it('refuses a trade that could lose more than the room left', () => {
    useProp();
    const guards = open([trade(-3)]);
    expect(guards.current.riskFor('s', 'real')).toBe(0.5);
    expect(guards.current.check({ systemId: 's', to: 'demo', riskPercent: 1 })).toBeNull();
    expect(guards.current.check({ systemId: 's', to: 'demo', riskPercent: 1.1 })?.reason).toContain('can lose $1,100, and FTMO has $1,000 left before you stop at 80%');
    expect(guards.current.check({ systemId: 's', to: 'real', riskPercent: 1, equity: 120_000 })).not.toBeNull();
  });

  it('judges a waiting trade by the account it was made for', () => {
    act(() => saveGuard('prop', { isOn: true, accounts: [account(), account({ id: 'b', name: 'Topstep' })], activeId: 'b' }));
    const order = { systemId: 's', to: 'demo' as const, riskPercent: 1.5 };
    const guards = open([trade(-3)]);
    expect(guards.current.check({ ...order, accountId: 'a' })?.reason).toContain('FTMO has $1,000 left');
    expect(guards.current.check({ ...order, accountId: 'b' })).toBeNull();
    expect(guards.current.check({ ...order, accountId: null })).toBeNull();
    expect(open([trade(-4)]).current.check({ ...order, riskPercent: 0.1, accountId: 'a' })?.reason).toContain('stop at 80%');
  });

  it('keeps a system on demo, then at small size', () => {
    act(() => saveGuard('earned', { isOn: true, trades: 5 }));
    expect(open([]).current.check({ systemId: 's', to: 'real', riskPercent: 0.1 })?.label).toBe('Only on demo for now');
    expect(open([]).current.check({ systemId: 's', to: 'demo', riskPercent: 1 })).toBeNull();
    const small = open(['20', '21', '22', '23', '24'].map(d => trade(1, `${d} 10:00`)));
    expect(small.current.riskFor('s', 'real')).toBe(0.5);
    expect(small.current.check({ systemId: 's', to: 'real', riskPercent: 0.5 })).toBeNull();
    expect(small.current.check({ systemId: 's', to: 'real', riskPercent: 0.6 })?.reason).toContain('up to 0.5%');
  });

  it('locks during a break, which ends by itself or by hand', () => {
    const guards = open([]);
    act(() => startBreak(15));
    expect(guards.current.lock).toMatchObject({ isBreak: true, label: 'On a break until 13:15' });
    act(() => { vi.advanceTimersByTime(15 * 60_000 + 1000); });
    expect(guards.current.lock).toBeNull();
    act(() => startBreak(15));
    act(endBreak);
    expect(guards.current.lock).toBeNull();
  });

  it('notes the account and risk of a new trade once, and both survive a backup', () => {
    useProp();
    const { stamp } = open([]).current;
    const plain = trade(1, '29 12:00', { propAccount: undefined, riskPercent: undefined });
    expect(stamp(plain)).toMatchObject({ propAccount: 'a', riskPercent: 0.5 });
    expect(stamp({ ...plain, propAccount: 'b', riskPercent: 2 })).toMatchObject({ propAccount: 'b', riskPercent: 2 });
    expect(stamp(plain, 0.8).riskPercent).toBe(0.8);
    expect(checkLiveTrades([stamp(plain)])[0]).toMatchObject({ propAccount: 'a', riskPercent: 0.5 });
    // The daily loss limit counts the risk that was really taken
    expect(measureDay([trade(-4, '29 12:00', { riskPercent: 0.5 })], 2, 1, NOW).day.isLocked).toBe(true);
    expect(measureDay([trade(-3, '29 12:00', { riskPercent: 0.5 })], 2, 1, NOW).day.isLocked).toBe(false);
  });

  it('reads damaged settings as far as they are sound', () => {
    expect(parseGuards('{')).toEqual(DEFAULT_GUARDS);
    expect(parseGuards(JSON.stringify({ prop: { isOn: true, activeId: 'x', accounts: [null, { id: 'a', size: 'big', dayZone: 'Mars/Base', dayStart: '99:00' }] }, earned: { starts: { s: { level: 'huge', at: 1 } } } })))
      .toMatchObject({ prop: { activeId: null, accounts: [{ id: 'a', size: 100_000, dayZone: 'UTC', dayStart: '00:00' }] }, coolDown: { isOn: true }, earned: { trades: 20, starts: {} } });
    useProp();
    expect(parseGuards(localStorage.getItem(GUARDS_KEY)).prop.accounts).toEqual([account({ risk: 0.5 })]);
  });
});
