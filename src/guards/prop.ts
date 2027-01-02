import { money } from '../brokers/broker';
import { closedAt } from '../lossLimit';
import { openedAt } from '../replay/live';
import { zoneOffset } from '../replay/zone';
import { LiveTrade } from '../types';
import { isFunded, MoneyEntry, PropAccount } from './settings';

// How a prop firm account stands against the rules of its firm. Everything comes from the trades that count for it, so
// correcting a trade corrects the account.

export interface PropState {
  balance: number;
  profit: number;
  /** Lost since the firm's day began, and the most it was at any moment of that day. Never below 0. */
  lostToday: number;
  mostLostToday: number;
  /** The limits in money, or null without such a rule. */
  dailyLimit: number | null;
  totalLimit: number | null;
  /** What can still be lost before each limit, with open trades not counted. */
  dailyRoom: number | null;
  totalRoom: number | null;
  /** What open trades lose if all of them hit their stops. */
  openRisk: number;
  /** What can still be lost before the nearest limit if every open trade hits its stop. */
  room: number | null;
  /** The same, up to the trader's own earlier stop. */
  safeRoom: number | null;
  targetLeft: number | null;
  /** Days that count. In a funded account these, the best day and its limit begin again after each payout. */
  tradingDays: number;
  bestDay: number;
  /** Everything that was paid out of the account. */
  paidOut: number;
  /** Made since the last payout. */
  cycleProfit: number;
  /** A funded account that meets what the firm asks for a payout. */
  isPayoutReady: boolean;
  /** The results of the firm's days, oldest first. */
  days: { day: number; profit: number; trades: number }[];
  /** The balance after each trade, with the line that it may not reach. */
  curve: { at: number; balance: number; floor: number | null }[];
  /** When the time for the target runs out, in milliseconds, or null without such a rule. */
  endsAt: number | null;
  closedCount: number;
  /** The most that the best day may bring by now, or null without such a rule. */
  bestDayMax: number | null;
  status: 'open' | 'stopped' | 'daily-limit' | 'total-limit' | 'passed' | 'expired';
  /** New trades are open again once the firm's next day begins. */
  isOnlyToday: boolean;
  /** Earlier days on which the daily limit was reached, as the dates of the firm. */
  brokenDays: string[];
  /** Closed trades without a result in R or money. */
  unknown: number;
  /** When the firm's next day begins, in milliseconds. */
  nextDayAt: number;
}

const DAY = 86_400;
const CENT = 0.01; // sums of money in binary numbers end a hair off

/** The number of the firm's day that a moment falls in. */
export const firmDay = (moment: number, { dayStart, dayZone }: Pick<PropAccount, 'dayStart' | 'dayZone'>): number => {
  const [hours, minutes] = dayStart.split(':').map(Number);
  const seconds = Math.floor(moment / 1000);
  return Math.floor((seconds + zoneOffset(seconds, dayZone) - (hours * 60 + minutes) * 60) / DAY);
};

const nextDay = (now: number, account: PropAccount): number => {
  const day = firmDay(now, account);
  const quarter = 15 * 60_000; // no zone is set in smaller steps
  let at = Math.ceil(now / quarter) * quarter;
  while (firmDay(at, account) === day) at += quarter;
  return at;
};

/**
 * A risk in percent of a broker account as money in the prop account. They are often the same account. When their sizes
 * are far apart, such as a demo account used for practice, the share is what counts.
 */
export const scaledRisk = (percent: number, equity: number | null, size: number): number =>
  ((equity !== null && equity > size / 2 && equity < size * 2 ? equity : size) * percent) / 100;

const DAY_MS = DAY * 1000;
/** The connection that a trade came from. A key that only reads and one that trades belong to the same account. */
export const sourceOf = ({ broker }: LiveTrade): string | null => {
  if (!broker) return null;
  if (broker.source) return broker.source.replace(/:import$/, ':real');
  return broker.live ? `${broker.live.broker ?? 'bybit'}:${broker.live.account}` : `file:${broker.name}`;
};

/** When an account or step began, in milliseconds. */
export const startOf = ({ startedAt, since }: PropAccount): number => startedAt ?? Date.parse(`${since}T00:00`);

/** What else the state of an account depends on. */
export interface Book { accounts: PropAccount[]; money: MoneyEntry[] }

/** The trades that count for an account, each with the account that it was made in when it is a copy. */
export const tradesOf = (account: PropAccount, trades: LiveTrade[], accounts: PropAccount[]): { trade: LiveTrade; from: PropAccount }[] => {
  const byId = new Map(accounts.map(a => [a.id, a]));
  const start = startOf(account);
  const end = account.endedAt ?? Infinity;
  return trades.flatMap(trade => {
    const owner = trade.propAccount === undefined ? undefined : byId.get(trade.propAccount);
    const isCopy = account.copies !== null && owner?.groupId === account.copies && owner.id !== account.id;
    const isMatched = trade.propAccount === undefined && account.source !== null && sourceOf(trade) === account.source;
    // A trade that nobody put in the copied account can still belong there by its broker
    const leader = trade.propAccount === undefined && account.copies !== null && !isMatched
      ? accounts.find(a => a.groupId === account.copies && a.source !== null && a.source === sourceOf(trade)) : undefined;
    if (trade.propAccount !== account.id && !isCopy && !isMatched && !leader) return [];
    if (trade.status === 'active') return account.status === 'active' ? [{ trade, from: owner ?? leader ?? account }] : [];
    const at = closedAt(trade);
    return at >= start && at <= end ? [{ trade, from: isCopy ? owner! : leader ?? account }] : [];
  });
};

/** What 1R of a trade is worth in the account. */
const riskMoney = ({ broker, riskPercent }: LiveTrade, account: PropAccount): number => {
  const sent = broker?.live;
  if (sent?.riskPercent && sent.risk > 0) return scaledRisk(sent.riskPercent, (sent.risk / sent.riskPercent) * 100, account.size);
  return (account.size * (riskPercent ?? account.risk)) / 100;
};

/** What a closed trade did to the account, or null when that is not known. */
export const profitOf = (trade: LiveTrade, account: PropAccount): number | null => {
  const { broker, rMultiple } = trade;
  if (broker?.profit !== undefined && !broker.live) return broker.profit;
  if (broker?.profit !== undefined && broker.live!.risk > 0) return (broker.profit / broker.live!.risk) * riskMoney(trade, account);
  return rMultiple === undefined ? null : rMultiple * riskMoney(trade, account);
};

/** What an open trade loses at its stop. One that is already in profit there loses nothing. */
const openRiskOf = (trade: LiveTrade, account: PropAccount): number => {
  const risk = riskMoney(trade, account);
  const distance = Math.abs(trade.entryPrice - (trade.stopLoss ?? trade.entryPrice));
  const stop = trade.chart?.stop ?? trade.stopLoss;
  if (stop === undefined || distance === 0) return risk;
  return Math.max(0, (((trade.entryPrice - stop) * (trade.direction === 'long' ? 1 : -1)) / distance) * risk);
};

const openedMs = (trade: LiveTrade) => trade.broker?.live?.openedAt ?? (trade.time ? openedAt(trade) * 1000 : Date.parse(`${trade.date}T12:00`));

export const measureProp = (account: PropAccount, trades: LiveTrade[], clock: number, { accounts, money }: Book = { accounts: [account], money: [] }): PropState => {
  const { size, startBalance, totalLossMode } = account;
  const now = Math.min(clock, account.endedAt ?? clock); // an account that ended stays as it was
  const since = startOf(account);
  const funded = isFunded(account);
  const own = tradesOf(account, trades, accounts);
  /** A copy takes the same share of its own account. */
  const scale = (from: PropAccount) => size / from.size;
  const open = own.filter(({ trade }) => trade.status === 'active');
  const closed = own.filter(({ trade }) => trade.status !== 'active').map(o => ({ ...o, at: closedAt(o.trade) })).sort((a, b) => a.at - b.at);
  const payouts = money.filter(m => m.kind === 'payout' && m.accountId === account.id && m.at >= since && m.at <= now).map(m => ({ at: m.at, taken: m.taken ?? m.amount })).sort((a, b) => a.at - b.at);
  const limitOf = (percent: number) => (percent > 0 ? (size * percent) / 100 : null);
  const [dailyLimit, totalLimit, target] = [account.dailyLoss, account.totalLoss, account.target].map(limitOf);
  const today = firmDay(now, account);

  let balance = startBalance;
  let high = Math.max(size, startBalance);
  let isTotalBroken = false;
  let day = -Infinity;
  let dayStart = balance;
  let mostLost = 0;
  let unknown = 0;
  let bestDay = 0;
  let paidOut = 0;
  let cycleBase = size;
  let cycleSince = -Infinity;
  const broken = new Set<number>();
  const days: PropState['days'] = [];
  const isToStart = totalLossMode.endsWith('to-start');
  const highest = totalLimit === null ? 0 : totalLimit + (size * account.lockAbove) / 100;
  const floor = () => size - totalLimit! + (totalLossMode === 'fixed' ? 0 : isToStart ? Math.min(high - size, highest) : high - size);
  const isByTrade = totalLossMode.startsWith('always');
  const curve: PropState['curve'] = [];
  const mark = (at: number) => curve.push({ at, balance, floor: totalLimit === null ? null : floor() });
  mark(since);
  const turnTo = (next: number) => {
    bestDay = Math.max(bestDay, balance - dayStart);
    if (!isByTrade) high = Math.max(high, balance);
    day = next;
    dayStart = balance;
    mostLost = 0;
  };
  const payUntil = (moment: number) => {
    while (payouts.length > 0 && payouts[0].at <= moment) {
      const { at, taken } = payouts.shift()!;
      const next = firmDay(at, account);
      if (next !== day) turnTo(next);
      balance -= taken;
      dayStart -= taken; // money that was paid out was not lost
      paidOut += taken;
      if (isToStart) high = Math.max(high, size + highest); // after a payout the line stands at the start
      if (funded) { bestDay = 0; cycleBase = balance; cycleSince = at; }
      mark(at);
    }
  };

  closed.forEach(({ trade, from, at }) => {
    payUntil(at);
    const next = firmDay(at, account);
    if (next !== day) turnTo(next);
    const profit = profitOf(trade, from);
    if (days[days.length - 1]?.day !== next) days.push({ day: next, profit: 0, trades: 0 });
    const results = days[days.length - 1];
    results.trades++;
    if (profit === null) { unknown++; return; }
    balance += profit * scale(from);
    results.profit += profit * scale(from);
    if (isByTrade) high = Math.max(high, balance);
    mostLost = Math.max(mostLost, dayStart - balance);
    if (dailyLimit !== null && mostLost >= dailyLimit - CENT) broken.add(day);
    if (totalLimit !== null && balance <= floor() + CENT) isTotalBroken = true;
    mark(at);
  });
  payUntil(now);
  if (day !== today) turnTo(today);
  bestDay = Math.max(bestDay, balance - dayStart);
  mark(Math.max(now, since));

  const openRisk = open.reduce((sum, { trade, from }) => sum + openRiskOf(trade, from) * scale(from), 0);
  const dailyRoom = dailyLimit === null ? null : balance - (dayStart - dailyLimit);
  const totalRoom = totalLimit === null ? null : balance - floor();
  const kept = 1 - account.stopAt / 100;
  const least = (...rooms: (number | null)[]) => {
    const known = rooms.filter(r => r !== null);
    return known.length === 0 ? null : Math.max(0, Math.min(...known) - openRisk);
  };
  const profit = balance + paidOut - size;
  const cycleProfit = balance - cycleBase;
  const targetLeft = target === null ? null : Math.max(0, target - profit);
  const cycleDay = cycleSince === -Infinity ? -Infinity : firmDay(cycleSince, account);
  const wanted = (size * account.dayProfit) / 100;
  const tradingDays = account.dayProfit > 0 ? days.filter(d => d.day > cycleDay && d.profit >= wanted - CENT).length
    : new Set(own.map(({ trade }) => openedMs(trade)).filter(at => at >= since && at > cycleSince).map(at => firmDay(at, account))).size;
  const bestDayMax = account.bestDay > 0 ? ((account.bestDayOf === 'target' ? target ?? 0 : Math.max(0, cycleProfit)) * account.bestDay) / 100 : null;
  const isDayStopped = dailyLimit !== null && mostLost >= (dailyLimit * account.stopAt) / 100 - CENT;
  const isTotalStopped = totalRoom !== null && totalRoom <= totalLimit! * kept + CENT;
  const isInOrder = tradingDays >= account.minDays && (bestDayMax === null || bestDay <= bestDayMax + CENT);
  const isPassed = targetLeft !== null && targetLeft < CENT && isInOrder && (account.dailyPauses || broken.size === 0);
  const endsAt = account.maxDays > 0 ? since + account.maxDays * DAY_MS : null;

  return {
    balance, profit, lostToday: Math.max(0, dayStart - balance), mostLostToday: mostLost, dailyLimit, totalLimit, dailyRoom, totalRoom, openRisk,
    room: least(dailyRoom, totalRoom),
    safeRoom: least(dailyRoom === null ? null : dailyRoom - dailyLimit! * kept, totalRoom === null ? null : totalRoom - totalLimit! * kept),
    targetLeft, tradingDays, bestDay, bestDayMax, unknown, paidOut, cycleProfit, days, curve, endsAt, closedCount: closed.length,
    isPayoutReady: funded && isInOrder && cycleProfit > CENT && !isTotalBroken,
    status: isTotalBroken ? 'total-limit' : broken.has(today) ? 'daily-limit' : isPassed ? 'passed' : endsAt !== null && now >= endsAt ? 'expired' : isDayStopped || isTotalStopped ? 'stopped' : 'open',
    isOnlyToday: isDayStopped && !isTotalStopped && !isTotalBroken,
    brokenDays: account.dailyPauses ? [] : [...broken].filter(d => d !== today).map(firmDate),
    nextDayAt: nextDay(now, account),
  };
};

/** The date of one of the firm's days. */
export const firmDate = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** Whole amounts, as cents only get in the way of a limit. */
export const wholeMoney = (amount: number, currency: string): string => money(Math.round(amount), currency).replace('.00', '');

/** Why an account takes no new trades, or null when it does. */
export const propStop = (account: PropAccount, state: PropState): string | null => {
  const show = (amount: number) => wholeMoney(amount, account.currency);
  switch (state.status) {
    case 'total-limit': return `${account.name} reached its total loss limit, so it takes no new trades.`;
    case 'daily-limit': return `${account.name} reached its daily loss limit of ${show(state.dailyLimit!)}.`;
    case 'stopped': {
      return state.isOnlyToday
        ? `${account.name} lost ${show(state.mostLostToday)} today, and you chose to stop at ${account.stopAt}% of its ${show(state.dailyLimit ?? 0)} daily limit.`
        : `${account.name} has ${show(Math.max(0, state.totalRoom!))} left before its total loss limit, and you chose to stop at ${account.stopAt}% of it.`;
    }
    case 'expired': return `The time for ${account.name} has run out, so it takes no new trades.`;
    default: return null;
  }
};
