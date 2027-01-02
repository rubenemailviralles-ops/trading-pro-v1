import { LiveTrade } from '../types';
import { hurriedTrades } from './coolDown';
import { Book, firmDay, startOf, tradesOf } from './prop';
import { PropAccount } from './settings';
import { closedAt } from '../lossLimit';

// What the last day of a lost account looked like beside the days before it.

export type Habit = 'hurried' | 'bigger' | 'many';
export const HURRIED_MINUTES = 15;

export interface Ending {
  account: PropAccount;
  /** Trades of the last day, oldest first. */
  trades: LiveTrade[];
  /** Trades on an earlier day, in the middle case, or null on the first day. */
  usualTrades: number | null;
  habits: Habit[];
  hurried: number;
  /** Trading days that the account lasted. */
  lasted: number;
}

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

export const endingOf = (account: PropAccount, trades: LiveTrade[], accounts: Book['accounts']): Ending => {
  const own = tradesOf(account, trades, accounts).map(o => o.trade).filter(t => t.status !== 'active').sort((a, b) => closedAt(a) - closedAt(b));
  const byDay = new Map<number, LiveTrade[]>();
  own.forEach(t => { const day = firmDay(closedAt(t), account); byDay.set(day, [...(byDay.get(day) ?? []), t]); });
  const days = [...byDay.values()];
  const last = days[days.length - 1] ?? [];
  const before = days.slice(0, -1);
  const usualTrades = before.length > 0 ? middle(before.map(d => d.length)) : null;
  const riskOf = (t: LiveTrade) => t.broker?.live?.riskPercent ?? t.riskPercent ?? account.risk;
  const usualRisk = before.length > 0 ? middle(before.flat().map(riskOf)) : account.risk;
  const hurried = hurriedTrades(own, HURRIED_MINUTES).filter(t => last.includes(t)).length;
  const habits: Habit[] = [
    ...(hurried > 0 ? ['hurried' as const] : []),
    ...(last.some(t => riskOf(t) > usualRisk * 1.25) ? ['bigger' as const] : []),
    ...(usualTrades !== null && last.length >= 3 && last.length > usualTrades * 1.5 ? ['many' as const] : []),
  ];
  return { account, trades: last, usualTrades, habits, hurried, lasted: days.length };
};

/** Every account that was lost, the newest first. */
export const endings = (trades: LiveTrade[], accounts: PropAccount[]): Ending[] =>
  accounts.filter(a => a.status === 'failed').sort((a, b) => (b.endedAt ?? startOf(b)) - (a.endedAt ?? startOf(a))).map(a => endingOf(a, trades, accounts));
