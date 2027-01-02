import { money } from '../brokers/broker';
import { closedAt } from '../lossLimit';
import { openedAt } from '../replay/live';
import { zoneOffset } from '../replay/zone';
import { LiveTrade } from '../types';
import { PropAccount } from './settings';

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
  tradingDays: number;
  bestDay: number;
  /** The most that the best day may bring by now, or null without such a rule. */
  bestDayMax: number | null;
  status: 'open' | 'stopped' | 'daily-limit' | 'total-limit' | 'passed';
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

export const measureProp = (account: PropAccount, trades: LiveTrade[], now: number): PropState => {
  const { size, startBalance, totalLossMode } = account;
  const since = Date.parse(`${account.since}T00:00`);
  const own = trades.filter(t => t.propAccount === account.id);
  const open = own.filter(t => t.status === 'active');
  const closed = own.filter(t => t.status !== 'active' && closedAt(t) >= since).sort((a, b) => closedAt(a) - closedAt(b));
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
  const broken = new Set<number>();
  const floor = () => size - totalLimit! + (totalLossMode === 'fixed' ? 0 : totalLossMode === 'daily-to-start' ? Math.min(high - size, totalLimit!) : high - size);
  const turnTo = (next: number) => {
    bestDay = Math.max(bestDay, balance - dayStart);
    if (totalLossMode !== 'always') high = Math.max(high, balance);
    day = next;
    dayStart = balance;
    mostLost = 0;
  };

  closed.forEach(trade => {
    const next = firmDay(closedAt(trade), account);
    if (next !== day) turnTo(next);
    const profit = profitOf(trade, account);
    if (profit === null) { unknown++; return; }
    balance += profit;
    if (totalLossMode === 'always') high = Math.max(high, balance);
    mostLost = Math.max(mostLost, dayStart - balance);
    if (dailyLimit !== null && mostLost >= dailyLimit - CENT) broken.add(day);
    if (totalLimit !== null && balance <= floor() + CENT) isTotalBroken = true;
  });
  if (day !== today) turnTo(today);
  bestDay = Math.max(bestDay, balance - dayStart);

  const openRisk = open.reduce((sum, t) => sum + openRiskOf(t, account), 0);
  const dailyRoom = dailyLimit === null ? null : balance - (dayStart - dailyLimit);
  const totalRoom = totalLimit === null ? null : balance - floor();
  const kept = 1 - account.stopAt / 100;
  const least = (...rooms: (number | null)[]) => {
    const known = rooms.filter(r => r !== null);
    return known.length === 0 ? null : Math.max(0, Math.min(...known) - openRisk);
  };
  const profit = balance - size;
  const targetLeft = target === null ? null : Math.max(0, target - profit);
  const tradingDays = new Set(own.map(openedMs).filter(at => at >= since).map(at => firmDay(at, account))).size;
  const bestDayMax = account.bestDay > 0 ? ((account.bestDayOf === 'target' ? target ?? 0 : Math.max(0, profit)) * account.bestDay) / 100 : null;
  const isDayStopped = dailyLimit !== null && mostLost >= (dailyLimit * account.stopAt) / 100 - CENT;
  const isTotalStopped = totalRoom !== null && totalRoom <= totalLimit! * kept + CENT;
  const isPassed = targetLeft !== null && targetLeft < CENT && tradingDays >= account.minDays && (bestDayMax === null || bestDay <= bestDayMax + CENT);

  return {
    balance, profit, lostToday: Math.max(0, dayStart - balance), mostLostToday: mostLost, dailyLimit, totalLimit, dailyRoom, totalRoom, openRisk,
    room: least(dailyRoom, totalRoom),
    safeRoom: least(dailyRoom === null ? null : dailyRoom - dailyLimit! * kept, totalRoom === null ? null : totalRoom - totalLimit! * kept),
    targetLeft, tradingDays, bestDay, bestDayMax, unknown,
    status: isTotalBroken ? 'total-limit' : broken.has(today) ? 'daily-limit' : isDayStopped || isTotalStopped ? 'stopped' : isPassed ? 'passed' : 'open',
    isOnlyToday: isDayStopped && !isTotalStopped && !isTotalBroken,
    brokenDays: [...broken].filter(d => d !== today).map(d => new Date(d * DAY * 1000).toISOString().slice(0, 10)),
    nextDayAt: nextDay(now, account),
  };
};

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
    default: return null;
  }
};
