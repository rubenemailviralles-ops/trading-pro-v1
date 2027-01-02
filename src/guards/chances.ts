import { BacktestTrade, LiveTrade } from '../types';
import { PropProgram, usualSize } from './programs';
import { PropRules } from './settings';

// How often a challenge is passed when the trader goes on as before. Whole days are drawn from the trader's own results,
// so that bad streaks within a day stay together, and every draw runs through the rules of the firm. Amounts are in
// percent of the account size.

/** With fewer trades the outcome says more about luck than about the trader. */
export const ENOUGH_TRADES = 20;
const RUNS = 1000;
/** A challenge without a deadline is given up after half a year of trading. */
const MOST_DAYS = 125;
/** A funded account has no target, so the question is whether it is still there after a month of trading. */
export const FUNDED_DAYS = 21;
export const RISKS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3];

export interface StartPoint { profit: number; high: number; days: number; bestDay: number; daysLeft: number | null }
export interface Chance {
  /** Shares from 0 to 1 that together make 1. */
  passed: number;
  daily: number;
  total: number;
  /** Neither passed nor lost within the time. */
  open: number;
  /** Trading days that a passed challenge took in the middle case, or null when none passed. */
  days: number | null;
}

/** The results in R of each trading day. Trades without a date are put together in days of an average length. */
export const daysOf = (trades: (LiveTrade | BacktestTrade)[]): number[][] => {
  const dated = new Map<string, number[]>();
  const loose: number[] = [];
  trades.forEach(t => {
    if (('status' in t && t.status === 'active') || t.rMultiple === undefined || t.rMultiple === '') return;
    if (t.date) dated.set(t.date, [...(dated.get(t.date) ?? []), t.rMultiple]);
    else loose.push(t.rMultiple);
  });
  const days = [...dated.values()];
  const length = Math.max(1, Math.round(days.length > 0 ? days.flat().length / days.length : 2));
  for (let i = 0; i < loose.length; i += length) days.push(loose.slice(i, i + length));
  return days;
};

/** The same draws every time, so that a figure only moves when something behind it did. */
const dice = (seed: number) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** `stopAt` is the share of the daily limit at which the trader stops for the day, or null to trade on until it is reached. */
export const simulate = (rules: PropRules, days: number[][], { risk, stopAt = null, runs = RUNS, from }: { risk: number; stopAt?: number | null; runs?: number; from?: StartPoint }): Chance => {
  const { target, dailyLoss, totalLoss, totalLossMode, minDays, dayProfit } = rules;
  const roll = dice(7);
  const isByTrade = totalLossMode.startsWith('always');
  const isToStart = totalLossMode.endsWith('to-start');
  const shareOf = rules.bestDay / 100;
  const counts = { passed: 0, daily: 0, total: 0, open: 0 };
  const lengths: number[] = [];
  const time = target === 0 ? FUNDED_DAYS : from?.daysLeft ?? (rules.maxDays > 0 ? Math.max(1, Math.round((rules.maxDays * 5) / 7)) : MOST_DAYS);
  /** A limit on one day that does not grow with the profit is a reason to stop for that day. */
  const dayCap = rules.bestDay > 0 && rules.bestDayOf === 'target' && target > 0 ? target * shareOf : Infinity;

  for (let run = 0; run < runs; run++) {
    let profit = from?.profit ?? 0;
    let high = Math.max(0, from?.high ?? 0);
    let counted = from?.days ?? 0;
    let best = from?.bestDay ?? 0;
    let end: keyof typeof counts | null = null;
    const isMet = () => profit >= target - 1e-9 && counted >= minDays && (shareOf === 0 || best <= (rules.bestDayOf === 'target' ? target : profit) * shareOf + 1e-9);
    const floor = () => -totalLoss + (totalLossMode === 'fixed' ? 0 : isToStart ? Math.min(high, totalLoss + rules.lockAbove) : high);
    let day = 0;
    if (target > 0 && isMet()) end = 'passed';
    for (; day < time && !end; day++) {
      // With the target in hand only tiny trades are left to fill the days
      if (target > 0 && profit >= target && counted < minDays && dayProfit === 0) {
        counted++;
      } else {
        const start = profit;
        for (const r of days[Math.floor(roll() * days.length)]) {
          profit = Math.min(profit + r * risk, start + dayCap);
          if (isByTrade) high = Math.max(high, profit);
          if (totalLoss > 0 && profit <= floor() + 1e-9) { end = 'total'; break; }
          const lost = start - profit;
          if (dailyLoss > 0 && lost >= dailyLoss - 1e-9) { if (!rules.dailyPauses) end = 'daily'; break; }
          if (dailyLoss > 0 && stopAt !== null && lost >= (dailyLoss * stopAt) / 100 - 1e-9) break;
          if ((target > 0 && start < target && profit >= target) || profit >= start + dayCap) break;
        }
        if (dayProfit === 0 || profit - start >= dayProfit) counted++;
        best = Math.max(best, profit - start);
        if (!isByTrade) high = Math.max(high, profit);
      }
      if (!end && target > 0 && isMet()) end = 'passed';
    }
    if (end === 'passed') lengths.push(day);
    counts[end ?? (target === 0 ? 'passed' : 'open')]++;
  }
  lengths.sort((a, b) => a - b);
  return { passed: counts.passed / runs, daily: counts.daily / runs, total: counts.total / runs, open: counts.open / runs, days: lengths.length > 0 ? lengths[Math.floor(lengths.length / 2)] : null };
};

/** The same challenge at each size of risk. */
export const byRisk = (rules: PropRules, days: number[][], options: { stopAt?: number | null; from?: StartPoint; runs?: number }): { risk: number; chance: Chance }[] =>
  RISKS.map(risk => ({ risk, chance: simulate(rules, days, { ...options, risk }) }));
/** The one that passes most often. Of those that pass about as often it is the quickest, and then the one with the smallest risk. */
const bestOf = <T,>(list: T[], passed: (item: T) => number, days: (item: T) => number | null): T => {
  const most = Math.max(...list.map(passed));
  return list.filter(item => passed(item) >= most - 0.01).reduce((best, next) => ((days(next) ?? Infinity) < (days(best) ?? Infinity) ? next : best));
};
export const bestRisk = (list: { risk: number; chance: Chance }[]) => bestOf(list, l => l.chance.passed, l => l.chance.days);

export interface Fit { program: PropProgram; size: number; risk: number; /** The chance to get through every step to the funded account. */ funded: number; /** Trading days over all steps. */ days: number | null }

/** One challenge with the risk that suits these results best. All steps before the funded account have to be passed. */
export const fitOf = (program: PropProgram, days: number[][], runs = 400): Fit => {
  const size = usualSize(program);
  const steps = program.steps(size).slice(0, -1);
  const tries = RISKS.map(risk => {
    const chances = steps.map(rules => simulate(rules, days, { risk, runs, stopAt: 80 }));
    return { risk, funded: chances.reduce((all, c) => all * c.passed, 1), days: chances.some(c => c.days === null) ? null : chances.reduce((sum, c) => sum + c.days!, 0) };
  });
  return { program, size, ...bestOf(tries, t => t.funded, t => t.days) };
};
