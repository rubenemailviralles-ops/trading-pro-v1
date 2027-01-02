// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PropPage } from '../components/prop/PropPage';
import { LiveTrade } from '../types';
import { byRisk, daysOf, fitOf, simulate } from './chances';
import { endingOf } from './lessons';
import { byFirm, totals } from './money';
import { Book, measureProp, propStop, tradesOf } from './prop';
import { NO_RULES, PROP_PROGRAMS, programOf, usualSize } from './programs';
import { GUARDS_KEY, MoneyEntry, parseGuards, PropAccount, readGuards, saveGuard } from './settings';
import { endAccount, newAccount, reopenAccount, startNextStep, withProgram } from './steps';
import { useRiskGuards } from './useRiskGuards';

const NOW = Date.parse('2026-12-29T15:00:00Z');
let count = 0;
const trade = (rMultiple: number, at = '29 12:00', over: Partial<LiveTrade> = {}): LiveTrade => ({
  id: `p${count++}`, systemId: 's', tradeNumber: 1, pair: 'EUR/USD', direction: 'long', entryPrice: 100, stopLoss: 99, status: rMultiple < 0 ? 'lost' : 'won',
  rMultiple, notes: '', date: `2026-12-${at.slice(0, 2)}`, time: at.slice(3), duration: 0, propAccount: 'a', riskPercent: 1, ...over,
});
const account = (over: Partial<PropAccount> = {}): PropAccount => ({ ...newAccount(1), id: 'a', groupId: 'a', name: 'First', since: '2026-12-01', ...over });
const measure = (own: PropAccount, trades: LiveTrade[], book?: Book) => measureProp(own, trades, NOW, book);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  window.scrollTo = vi.fn() as never;
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the challenges', () => {
  it('have whole rules for every step and size', () => {
    PROP_PROGRAMS.forEach(p => (p.sizes.length > 0 ? p.sizes : [usualSize(p)]).forEach(size => {
      const steps = p.steps(size);
      expect(steps.length, p.id).toBeGreaterThan(1);
      steps.forEach((rules, i) => {
        expect(rules.totalLoss, `${p.id} ${size}`).toBeGreaterThan(0);
        expect(rules.target > 0, p.id).toBe(i < steps.length - 1);
        Object.entries(rules).forEach(([name, value]) => expect(value, `${p.id} ${name}`).not.toBeNaN());
      });
    }));
    expect(programOf('topstep')!.steps(150_000)[0]).toMatchObject({ dailyLoss: 2, totalLoss: 3, target: 6 });
    expect(programOf('apex-eod')!.steps(50_000)[0]).toMatchObject({ dailyLoss: 2, totalLoss: 4, maxDays: 30 });
  });

  it('keep a typed name when the size or step changes', () => {
    const first = newAccount(1);
    expect(withProgram(first, 'topstep', 50_000, 1)).toMatchObject({ name: 'Topstep Trading Combine 50K', steps: 1, startBalance: 50_000, totalLoss: 4 });
    expect(withProgram({ ...first, name: 'Mine' }, 'ftmo-2', 100_000, 3)).toMatchObject({ name: 'Mine', step: 3, target: 0, newsMinutes: 2 });
  });

  it('repairs the best day rule that the first version gave to FTMO', () => {
    const old = { id: 'x', name: 'FTMO 2-Step Challenge', size: 100_000, bestDay: 50, bestDayOf: 'profit', minDays: 4, since: '2026-12-01' };
    const [read] = parseGuards(JSON.stringify({ prop: { accounts: [old] } })).prop.accounts;
    expect(read).toMatchObject({ bestDay: 0, firm: 'FTMO', step: 1, steps: 1, status: 'active', groupId: 'x' });
    const [own] = parseGuards(JSON.stringify({ prop: { accounts: [{ ...read, bestDay: 50 }] } })).prop.accounts;
    expect(own.bestDay).toBe(50);
  });
});

describe('an account', () => {
  it('goes on to the next step with a history of its own, and can be taken back', () => {
    saveGuard('prop', { isOn: true, accounts: [account()], activeId: 'a' });
    const next = startNextStep(account(), NOW);
    expect(next).toMatchObject({ step: 2, target: 5, startBalance: 100_000, groupId: 'a' });
    const { prop } = readGuards();
    expect(prop.activeId).toBe(next.id);
    expect(prop.accounts.map(a => a.status)).toEqual(['passed', 'active']);
    const trades = [trade(5, '28 10:00')];
    expect(measure(prop.accounts[0], trades, prop).balance).toBe(105_000);
    expect(measure(prop.accounts[1], trades, prop).balance).toBe(100_000);
    const funded = startNextStep(next, NOW);
    expect(funded).toMatchObject({ step: 3, target: 0, noWeekend: true });
    endAccount(funded, 'daily', NOW);
    expect(readGuards().prop).toMatchObject({ activeId: null, accounts: [{}, {}, { status: 'failed', endReason: 'daily' }] });
    reopenAccount(funded);
    expect(readGuards().prop.accounts[2]).toMatchObject({ status: 'active', endedAt: null });
  });

  it('takes the trades of its broker by itself, also through a key that only reads', () => {
    const own = account({ source: 'okx:real' });
    const from = (source: string, propAccount?: string) => trade(-1, '29 12:00', { propAccount, broker: { key: source, name: 'OKX', source } });
    const trades = [from('okx:real'), from('okx:import'), from('okx:demo'), from('okx:real', '')];
    expect(tradesOf(own, trades, [own])).toHaveLength(2);
  });

  it('copies the trades of another account at its own size', () => {
    const leader = account();
    const copy = account({ id: 'b', groupId: 'b', size: 50_000, startBalance: 50_000, copies: 'a' });
    const book = { accounts: [leader, copy], money: [] };
    const broker = { key: 'k', name: 'MetaTrader', profit: -750 };
    expect(measure(copy, [trade(-1)], book).balance).toBe(49_500);
    expect(measure(copy, [trade(-1, '29 12:00', { broker })], book).balance).toBe(49_625);
  });

  it('lowers the balance after a payout without calling it a loss, and begins counting again', () => {
    const funded = account({ step: 3, steps: 2, target: 0, minDays: 2, bestDay: 60, bestDayOf: 'profit', totalLoss: 4, totalLossMode: 'daily-to-start' });
    const trades = [trade(2, '20 10:00'), trade(2, '21 10:00'), trade(1, '28 10:00')];
    const payout: MoneyEntry = { id: 'm', kind: 'payout', amount: 1800, taken: 2000, currency: 'USD', at: Date.parse('2026-12-22T12:00Z'), firm: 'FTMO', accountId: 'a' };
    const before = measure(funded, trades.slice(0, 2));
    expect(before).toMatchObject({ isPayoutReady: true, tradingDays: 2, balance: 104_000 });
    const after = measure(funded, trades, { accounts: [funded], money: [payout] });
    expect(after).toMatchObject({ balance: 103_000, paidOut: 2000, profit: 5000, cycleProfit: 1000, tradingDays: 1, isPayoutReady: false, totalRoom: 3000, brokenDays: [] });
  });

  it('stops a trailing line where the firm stops it', () => {
    const rules = { totalLoss: 4, lockAbove: 0.1, dailyLoss: 0, bestDay: 0 };
    const up = [trade(3, '20 10:00'), trade(3, '21 10:00'), trade(-1, '22 10:00')];
    expect(measure(account({ ...rules, totalLossMode: 'daily-to-start' }), up).totalRoom).toBeCloseTo(4900);
    expect(measure(account({ ...rules, totalLossMode: 'always-to-start' }), up.slice(0, 1)).totalRoom).toBeCloseTo(4000);
    expect(measure(account({ ...rules, totalLossMode: 'daily' }), up).totalRoom).toBeCloseTo(3000);
  });

  it('counts only days with enough profit where the firm asks for that', () => {
    expect(measure(account({ dayProfit: 0.5, minDays: 3 }), [trade(1, '21 10:00'), trade(0.4, '22 10:00'), trade(-1, '23 10:00')]).tradingDays).toBe(1);
  });

  it('runs out of time', () => {
    const own = account({ maxDays: 20 });
    expect(propStop(own, measure(own, []))).toContain('has run out');
    expect(measure(account({ maxDays: 30 }), []).status).toBe('open');
  });

  it('can go on after a daily limit that only stops the day', () => {
    const days = [trade(-5, '20 10:00'), trade(6, '21 10:00'), trade(5, '22 10:00'), trade(5, '23 10:00')];
    expect(measure(account({ dailyPauses: true, minDays: 0 }), days)).toMatchObject({ brokenDays: [], status: 'passed' });
    expect(measure(account({ minDays: 0 }), days).status).toBe('open');
  });
});

describe('an order', () => {
  const guards = (accounts: PropAccount[], trades: LiveTrade[] = []) => {
    saveGuard('prop', { isOn: true, accounts, activeId: 'a' });
    return renderHook(() => useRiskGuards(trades, [], { isLocked: false, message: '' } as never, 1)).result;
  };
  const order = { systemId: undefined, to: 'demo' as const, riskPercent: 1 };

  it('is refused close to big news, for the markets that it moves', async () => {
    const at = Date.parse('2027-01-08T13:30:00Z'); // US jobs report
    vi.setSystemTime(at - 60_000);
    const { current } = guards([account({ newsMinutes: 2 })]);
    expect(current.check({ ...order, pair: 'EUR/USD' })?.label).toMatch(/Locked for news until/);
    expect(current.check({ ...order, pair: 'AUD/NZD' })).toBeNull();
    vi.setSystemTime(at + 121_000);
    expect(current.check({ ...order, pair: 'EUR/USD' })).toBeNull();
  });

  it('has to fit in every account that copies it', () => {
    const copy = account({ id: 'b', groupId: 'b', name: 'Second', copies: 'a' });
    const trades = [trade(-3.5, '29 10:00', { propAccount: 'b' })];
    const { current } = guards([account(), copy], trades);
    expect(current.check({ ...order, riskPercent: 1 })?.reason).toContain('Second has $500 left');
    expect(current.check({ ...order, riskPercent: 0.5 })).toBeNull();
    const lost = guards([account(), copy], [trade(-5, '29 10:00', { propAccount: 'b' })]).current;
    expect(lost.check(order)?.reason).toContain('It copies your trades.');
  });
});

describe('the chance to pass', () => {
  const rules = { ...NO_RULES, target: 10, dailyLoss: 5, totalLoss: 10 };
  const coin = [[1], [-1]];

  it('matches what can be worked out by hand', () => {
    // A fair coin at 1% between +10 and -10
    const even = simulate(rules, coin, { risk: 1, runs: 4000 });
    expect(even.passed / (even.passed + even.total)).toBeGreaterThan(0.46);
    expect(even.passed / (even.passed + even.total)).toBeLessThan(0.54);
    expect(even.passed + even.daily + even.total + even.open).toBeCloseTo(1);
    expect(simulate(rules, [[1]], { risk: 1 })).toMatchObject({ passed: 1, days: 10 });
    expect(simulate({ ...rules, minDays: 15 }, [[1]], { risk: 1 })).toMatchObject({ passed: 1, days: 15 });
    expect(simulate({ ...rules, maxDays: 7 }, [[1]], { risk: 1 })).toMatchObject({ passed: 0, open: 1 });
  });

  it('knows the daily limit, and that stopping early or a pause avoids it', () => {
    const bad = [[-1, -1, -1, -1, -1], [2, 2]];
    expect(simulate(rules, bad, { risk: 1 }).daily).toBeGreaterThan(0.3);
    expect(simulate(rules, bad, { risk: 1, stopAt: 80 }).daily).toBe(0);
    expect(simulate({ ...rules, dailyPauses: true }, bad, { risk: 1 }).daily).toBe(0);
  });

  it('starts from where the account stands', () => {
    const from = { profit: 8, high: 8, days: 3, bestDay: 2, daysLeft: null };
    expect(simulate(rules, coin, { risk: 1, from }).passed).toBeGreaterThan(simulate(rules, coin, { risk: 1 }).passed + 0.2);
  });

  it('puts the best day rule in the way of one lucky day', () => {
    expect(simulate({ ...rules, bestDay: 50 }, [[12]], { risk: 1 })).toMatchObject({ passed: 1, days: 2 });
    expect(simulate({ ...rules, bestDay: 50, bestDayOf: 'target' }, [[12]], { risk: 1 })).toMatchObject({ passed: 1, days: 2 });
  });

  it('asks a funded account only to survive', () => {
    expect(simulate({ ...rules, target: 0 }, [[1]], { risk: 1 }).passed).toBe(1);
    expect(simulate({ ...rules, target: 0 }, [[-1]], { risk: 1 }).total).toBe(1);
  });

  it('groups trades by day, and compares risks and challenges', () => {
    expect(daysOf([trade(1, '20 10:00'), trade(-1, '20 12:00'), trade(2, '21 10:00'), trade(1, '22 10:00', { status: 'active' })])).toEqual([[1, -1], [2]]);
    const good = [[2], [-1], [1.5], [-1], [2], [-1]];
    const list = byRisk(rules, good, {});
    expect(list.find(l => l.risk === 1)!.chance.passed).toBeGreaterThan(list.find(l => l.risk === 3)!.chance.passed);
    PROP_PROGRAMS.forEach(p => expect(fitOf(p, good, 50).funded, p.id).toBeGreaterThan(0));
  });
});

describe('looking back', () => {
  it('finds what was different on the last day', () => {
    const own = account({ status: 'failed', endedAt: NOW });
    const calm = ['21', '22', '23'].map(d => trade(0.5, `${d} 10:00`));
    const last = [trade(-1, '29 10:00'), trade(-1, '29 10:05', { riskPercent: 2 }), trade(-1, '29 10:10', { riskPercent: 2 })];
    expect(endingOf(own, [...calm, ...last], [own])).toMatchObject({ habits: ['hurried', 'bigger', 'many'], hurried: 2, usualTrades: 1, lasted: 4 });
    expect(endingOf(own, [...calm, trade(-1, '29 10:00')], [own]).habits).toEqual([]);
  });

  it('adds up fees and payouts for each firm and currency', () => {
    const entry = (kind: MoneyEntry['kind'], amount: number, firm = 'FTMO', currency = 'USD'): MoneyEntry => ({ id: String(count++), kind, amount, currency, at: NOW, firm, accountId: null });
    const money = [entry('fee', 500), entry('reset', 100), entry('payout', 1800), entry('fee', 50, 'Apex'), entry('fee', 70, 'FTMO', 'EUR')];
    expect(totals(money)[0]).toMatchObject({ currency: 'USD', spent: 650, earned: 1800, net: 1150 });
    expect(byFirm(money)[0]).toMatchObject({ firm: 'FTMO', net: 1200, currency: 'USD' });
  });
});

describe('the page', () => {
  const Page = ({ trades = [] as LiveTrade[] }) => {
    const guards = useRiskGuards(trades, [], { isLocked: false, message: '' } as never, 1);
    return <PropPage guards={guards} trades={trades} systems={[]} usualRisk={1} onChangeTrades={() => {}} onOpenCoolDown={() => {}} />;
  };
  const press = (name: string | RegExp) => fireEvent.click(screen.getAllByRole('button', { name })[0]);

  it('offers the brokers that trades are only imported from', () => {
    saveGuard('prop', { isOn: true });
    const from = (source: string) => trade(1, '20 10:00', { broker: { key: source, name: source, source } });
    render(<Page trades={[from('topstepx:import'), from('okx:demo'), from('gone:import')]} />);
    press('Add your first account');
    const names = [...(screen.getByLabelText(/Trades come from/) as HTMLSelectElement).options].map(o => o.textContent);
    expect(names).toEqual(['I choose them myself', 'TopstepX real', 'OKX demo', 'gone real']);
  });

  it('adds three accounts that copy each other, with their fees, and shows every view', async () => {
    saveGuard('prop', { isOn: true });
    const trades = Array.from({ length: 24 }, (_, i) => trade(i % 2 ? 1.5 : -1, `${String(1 + Math.floor(i / 2)).padStart(2, '0')} ${10 + (i % 2)}:00`, { propAccount: undefined }));
    render(<Page trades={trades} />);
    press('Add your first account');
    fireEvent.change(screen.getByLabelText(/Accounts to add/), { target: { value: '3' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Fee you paid' }), { target: { value: '100' } });
    const form = document.querySelector('form')!;
    fireEvent.submit(form);
    const { prop } = JSON.parse(localStorage.getItem(GUARDS_KEY)!);
    expect(prop.accounts).toHaveLength(3);
    expect(prop.accounts[1].copies).toBe(prop.accounts[0].groupId);
    expect(prop.money).toHaveLength(3);
    expect(document.querySelectorAll('.prop-card')).toHaveLength(3);
    expect(screen.getByText('Chance to pass from here')).toBeTruthy();
    expect(screen.getByText(/more losses of 1% fit/)).toBeTruthy();

    press('Find a challenge');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(document.querySelectorAll('.prop-fits > li')).toHaveLength(PROP_PROGRAMS.length);
    press('Fees and payouts');
    expect(document.querySelector('.prop-totals')!.textContent).toContain('$300');
    press('My accounts');
    press('This account has ended');
    press('End this account');
    press('Ended accounts');
    expect(screen.getByText('Lost account')).toBeTruthy();
    press('Open it again');
    expect(screen.queryByText('Lost account')).toBeNull();
  });
});
