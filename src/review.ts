import { followedPlan } from './analytics';
import { getSessionForTime } from './sessions';
import { JournalEntry, LiveTrade, TradingSystem } from './types';

/** How many weeks, ending with the reviewed one, count toward habits and setups. */
export const REVIEW_WEEKS = 8;
/** Fewer trades than this say too little about a setup to call it one of the best. */
export const MIN_SETUP_TRADES = 3;

const DAY_MS = 86_400_000;
const toDate = (date: string) => new Date(`${date}T00:00:00Z`);
const toKey = (date: Date) => date.toISOString().split('T')[0];

export const addDays = (date: string, days: number): string => toKey(new Date(toDate(date).getTime() + days * DAY_MS));

/** The Monday that starts a date's week, or null when the date is missing or unreadable. */
export const weekStartOf = (date: string | undefined): string | null => {
  const day = date ? toDate(date) : null;
  if (!day || Number.isNaN(day.getTime())) return null;
  return toKey(new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY_MS));
};

const isClosed = (trade: LiveTrade) => trade.status !== 'active';
const inWeek = (trades: LiveTrade[], weekStart: string) => trades.filter(t => isClosed(t) && weekStartOf(t.date) === weekStart);

/** Weeks holding at least one closed trade, oldest first. */
export const weeksWithTrades = (trades: LiveTrade[]): string[] =>
  [...new Set(trades.filter(isClosed).map(t => weekStartOf(t.date)))].filter((w): w is string => w !== null).sort();

/** The newest finished week with trades, or the newest of any kind if none has finished. */
export const defaultWeek = (weeks: string[], today: string): string | undefined => {
  const current = weekStartOf(today)!;
  return weeks.filter(w => w < current).at(-1) ?? weeks.at(-1);
};

export interface WeekResult {
  trades: number;
  /** Trades whose R is not known, such as imports without a stop loss. They are left out of every R figure. */
  unknownR: number;
  netR: number;
  winRate: number;
  /** Trades that met every entry rule, out of those logged with the checklist. */
  plan: { followed: number; checked: number };
}

export interface Habit {
  id: string;
  label: string;
  kind: 'mistake' | 'rule';
  thisWeek: number;
  total: number;
  netR: number;
  /** Count in each of the last REVIEW_WEEKS weeks, oldest first. */
  weeks: number[];
}

export interface Setup {
  id: string;
  system: string;
  pair: string;
  session: string;
  trades: number;
  thisWeek: number;
  winRate: number;
  netR: number;
  avgR: number;
}

export interface WeekReview {
  weekStart: string;
  weekEnd: string;
  result: WeekResult;
  previous: WeekResult | null;
  /** Net R for Monday to Sunday; null on days without a closed trade. */
  days: (number | null)[];
  habits: Habit[];
  setups: Setup[];
  trades: LiveTrade[];
}

const sumR = (trades: LiveTrade[]) => trades.reduce((sum, t) => sum + (t.rMultiple ?? 0), 0);
const winRateOf = (trades: LiveTrade[]) => (trades.filter(t => t.status === 'won').length / trades.length) * 100;

const resultOf = (trades: LiveTrade[]): WeekResult => {
  const plans = trades.map(followedPlan).filter(p => p !== undefined);
  return {
    trades: trades.length,
    unknownR: trades.filter(t => t.rMultiple === undefined).length,
    netR: sumR(trades),
    winRate: trades.length ? winRateOf(trades) : 0,
    plan: { followed: plans.filter(Boolean).length, checked: plans.length },
  };
};

const groupBy = (trades: LiveTrade[], keysOf: (trade: LiveTrade) => string[]) => {
  const groups = new Map<string, LiveTrade[]>();
  trades.forEach(trade => new Set(keysOf(trade)).forEach(key => groups.set(key, [...(groups.get(key) ?? []), trade])));
  return [...groups];
};

export const buildReview = (trades: LiveTrade[], systems: TradingSystem[], weekStart: string): WeekReview => {
  const weekStarts = Array.from({ length: REVIEW_WEEKS }, (_, i) => addDays(weekStart, (i - REVIEW_WEEKS + 1) * 7));
  const byWeek = weekStarts.map(start => inWeek(trades, start));
  const recent = byWeek.flat();
  const week = byWeek[REVIEW_WEEKS - 1];
  const before = byWeek[REVIEW_WEEKS - 2];

  const habitsOf = (kind: Habit['kind'], labelsOf: (t: LiveTrade) => string[]): Omit<Habit, 'id'>[] =>
    groupBy(recent, labelsOf).map(([label, group]) => {
      const weeks = byWeek.map(list => list.filter(t => group.includes(t)).length);
      return { label, kind, total: group.length, thisWeek: weeks[REVIEW_WEEKS - 1], netR: sumR(group), weeks };
    });

  const habits = [...habitsOf('mistake', t => t.mistakes ?? []), ...habitsOf('rule', t => t.rulesBroken ?? [])]
    .filter(h => h.total >= 2)
    .sort((a, b) => b.total - a.total || a.netR - b.netR)
    .slice(0, 5)
    .map((habit, i) => ({ id: `m${i + 1}`, ...habit }));

  // Only trades with a known R can show whether a setup pays
  const setups = groupBy(recent.filter(t => t.rMultiple !== undefined), t => [JSON.stringify([t.systemId, t.pair, getSessionForTime(t.time, t.date)])])
    .map(([key, group]) => {
      const [systemId, pair, session] = JSON.parse(key) as [string, string, string];
      return {
        system: systems.find(s => s.id === systemId)?.name ?? 'Deleted system',
        pair: pair || 'No pair',
        session: session === 'Unknown' ? 'No time logged' : session,
        trades: group.length,
        thisWeek: group.filter(t => week.includes(t)).length,
        winRate: winRateOf(group),
        netR: sumR(group),
        avgR: sumR(group) / group.length,
      };
    })
    .filter(s => s.trades >= MIN_SETUP_TRADES && s.netR > 0)
    .sort((a, b) => b.netR - a.netR)
    .slice(0, 4)
    .map((setup, i) => ({ id: `s${i + 1}`, ...setup }));

  return {
    weekStart,
    weekEnd: addDays(weekStart, 6),
    result: resultOf(week),
    previous: before.length ? resultOf(before) : null,
    days: Array.from({ length: 7 }, (_, i) => {
      const day = week.filter(t => t.date === addDays(weekStart, i) && t.rMultiple !== undefined);
      return day.length ? sumR(day) : null;
    }),
    habits,
    setups,
    trades: week,
  };
};

const round = (n: number) => Number(n.toFixed(2));

/** Everything the AI is given. Screenshots, prices and account balances are left out. */
export const reviewFacts = (review: WeekReview, systems: TradingSystem[], journals: Record<string, JournalEntry>) => {
  const result = (r: WeekResult) => ({
    closedTrades: r.trades, tradesWithUnknownR: r.unknownR, netR: round(r.netR), winRatePct: Math.round(r.winRate),
    tradesThatMetEveryRule: `${r.plan.followed} of ${r.plan.checked} checked`,
  });
  return {
    week: { from: review.weekStart, to: review.weekEnd, ...result(review.result) },
    previousWeek: review.previous ? result(review.previous) : null,
    repeatedMistakes: review.habits.map(h => ({
      id: h.id, mistake: h.label, type: h.kind === 'rule' ? 'entry rule not met' : 'mistake',
      timesThisWeek: h.thisWeek, timesInLast8Weeks: h.total, netROfThoseTrades: round(h.netR),
    })),
    bestSetups: review.setups.map(s => ({
      id: s.id, system: s.system, pair: s.pair, session: s.session, tradesInLast8Weeks: s.trades,
      timesThisWeek: s.thisWeek, winRatePct: Math.round(s.winRate), netR: round(s.netR), averageR: round(s.avgR),
    })),
    tradesThisWeek: review.trades.map(t => ({
      date: t.date, time: t.time, pair: t.pair, direction: t.direction, result: t.status,
      r: t.rMultiple ?? 'unknown', system: systems.find(s => s.id === t.systemId)?.name,
      mistakes: t.mistakes, rulesNotMet: t.rulesBroken, tags: t.tags, notes: t.notes || undefined,
    })),
    journalThisWeek: Array.from({ length: 7 }, (_, i) => journals[addDays(review.weekStart, i)]).filter(Boolean).map(j => ({
      date: j.date, disciplineOutOf10: j.disciplineScore, personal: j.personalJournal || undefined,
      marketOpen: j.marketOpenThoughts || undefined, execution: j.tradeExecutionThoughts || undefined, endOfDay: j.endOfDayAnalysis || undefined,
    })),
  };
};

export type ReviewFacts = ReturnType<typeof reviewFacts>;

/** Changes whenever the facts do, which shows that a written review is out of date. */
export const fingerprint = (facts: ReviewFacts): string => {
  let hash = 5381;
  for (const char of JSON.stringify(facts)) hash = (hash * 33 + char.codePointAt(0)!) | 0;
  return String(hash);
};
