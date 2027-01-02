import { followedPlan, maxDrawdownR, sortChronologically } from './analytics';
import { getSessionForTime } from './sessions';
import { BacktestTrade, JournalEntry, LiveTrade, TradingSystem } from './types';

// The sums behind "Ask about your trades". Claude decides what to look up, and the app works out every figure
// here, so an answer never rests on the AI's own arithmetic. Pictures, prices and money are never handed over.

export type Source = 'live' | 'backtest';
type Result = 'Won' | 'Lost' | 'Breakeven';

interface Row {
  system: string;
  pair: string;
  direction?: 'Long' | 'Short';
  result: Result;
  r?: number;
  date: string;
  time: string;
  duration?: number;
  tags: string[];
  mistakes: string[];
  rulesBroken: string[];
  plan: string;
  account: string;
  notes: string;
  /** How the trade opened before it on the same day went. */
  previous: string;
  place: string;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PLACES = ['1st', '2nd', '3rd', '4th'];

const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? 'No date logged';
const hourOf = (time: string) => (/^\d{2}:/.test(time) ? `${time.slice(0, 2)}:00` : 'No time logged');
const durationOf = (minutes?: number) => {
  if (minutes === undefined) return 'No duration logged';
  if (minutes < 15) return 'Under 15 minutes';
  if (minutes < 60) return '15 to 59 minutes';
  if (minutes < 240) return '1 to 4 hours';
  return minutes < 1440 ? '4 to 24 hours' : 'Over a day';
};

/** Every way trades can be split or narrowed down. */
const SPLITS = {
  system: { name: 'System', of: (t: Row) => [t.system] },
  pair: { name: 'Pair', of: (t: Row) => [t.pair] },
  direction: { name: 'Direction', of: (t: Row) => [t.direction ?? 'No direction logged'] },
  session: { name: 'Session', of: (t: Row) => [getSessionForTime(t.time, t.date).replace('Unknown', 'No time logged')] },
  weekday: { name: 'Weekday', of: (t: Row) => [weekdayOf(t.date)] },
  hour: { name: 'Hour of the day', of: (t: Row) => [hourOf(t.time)] },
  month: { name: 'Month', of: (t: Row) => [t.date.slice(0, 7) || 'No date logged'] },
  tag: { name: 'Tag', of: (t: Row) => (t.tags.length ? t.tags : ['No tags']) },
  mistake: { name: 'Mistake', of: (t: Row) => (t.mistakes.length ? t.mistakes : ['No mistakes logged']) },
  rule_broken: { name: 'Rule not met', of: (t: Row) => (t.rulesBroken.length ? t.rulesBroken : ['None logged']) },
  plan: { name: 'Rules followed', of: (t: Row) => [t.plan] },
  result: { name: 'Result', of: (t: Row) => [t.result] },
  previous_trade: { name: 'Result of the previous trade that day', of: (t: Row) => [t.previous] },
  trade_of_day: { name: 'Trade of the day', of: (t: Row) => [t.place] },
  duration: { name: 'Time held', of: (t: Row) => [durationOf(t.duration)] },
  account: { name: 'Account', of: (t: Row) => [t.account] },
} satisfies Record<string, { name: string; of: (trade: Row) => string[] }>;

export type Split = keyof typeof SPLITS;
export const SPLIT_KEYS = Object.keys(SPLITS) as Split[];
const isSplit = (value: unknown): value is Split => typeof value === 'string' && Object.hasOwn(SPLITS, value);

export interface Score {
  trades: number;
  winRatePct: number;
  netR: number;
  averageR: number | null;
  /** Trades without a recorded R. They count toward the win rate and are left out of every R figure. */
  unknownR: number;
}

export interface ScoreTable {
  by: string;
  rows: (Score & { label: string })[];
  /** Smaller groups that did not fit. */
  leftOut: number;
}

/** One thing that was looked up, kept with the answer so that the trader can check it. */
export interface Check {
  /** What was picked, in parts that are translated one by one. */
  about: { text: string; values?: string[] }[];
  total?: Score;
  tables: ScoreTable[];
}

export interface TradeData {
  trades: LiveTrade[];
  systems: TradingSystem[];
  journals: Record<string, JournalEntry>;
  /** Today's UTC date. */
  today: string;
}

const RESULTS: Record<string, Result> = { won: 'Won', win: 'Won', lost: 'Lost', loss: 'Lost', breakeven: 'Breakeven' };
const accountOf = ({ broker }: LiveTrade) => {
  if (!broker) return 'Logged by hand';
  if (broker.live?.account === 'demo' || broker.source?.endsWith(':demo')) return 'Demo account';
  return broker.live || broker.source ? 'Real account' : 'Imported from a file';
};
const numberOr = (value: number | '' | undefined) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

const AFTER: Record<Result, string> = { Won: 'After a win', Lost: 'After a loss', Breakeven: 'After a breakeven' };

const placeInDay = (rows: Omit<Row, 'previous' | 'place'>[]): Row[] => {
  const days = new Map<string, Result[]>();
  return rows.map(row => {
    if (!row.date || !row.time) return { ...row, previous: 'Order not known', place: 'Order not known' };
    const before = days.get(row.date) ?? [];
    days.set(row.date, [...before, row.result]);
    const last = before.at(-1);
    return {
      ...row,
      previous: last ? AFTER[last] : 'First trade of the day',
      place: PLACES[before.length] ?? '5th or later',
    };
  });
};

const liveRows = ({ trades, systems }: TradeData): Row[] => placeInDay(
  sortChronologically(trades.filter(t => t.status !== 'active')).map(t => {
    const followed = followedPlan(t);
    return {
      system: systems.find(s => s.id === t.systemId)?.name ?? 'Deleted system',
      pair: t.pair || 'No pair',
      direction: t.direction === 'long' ? 'Long' : 'Short',
      result: RESULTS[t.status],
      r: numberOr(t.rMultiple),
      date: t.date ?? '', time: t.time ?? '',
      duration: numberOr(t.duration),
      tags: t.tags ?? [], mistakes: t.mistakes ?? [], rulesBroken: t.rulesBroken ?? [],
      plan: followed === undefined ? 'Checklist not used' : followed ? 'Followed every rule' : 'Broke a rule',
      account: accountOf(t),
      notes: t.notes ?? '',
    };
  }),
);

const backtestRows = ({ systems }: TradeData): Row[] => systems.flatMap(system => placeInDay(
  system.backtests
    .filter((t): t is BacktestTrade & { outcome: 'win' | 'loss' | 'breakeven' } => t.outcome !== '')
    .map(t => ({
      system: system.name,
      pair: t.pair || 'No pair',
      direction: t.direction ? (t.direction === 'long' ? 'Long' as const : 'Short' as const) : undefined,
      result: RESULTS[t.outcome],
      r: numberOr(t.rMultiple),
      date: t.date ?? '', time: t.time ?? '',
      duration: numberOr(t.duration),
      tags: t.tags ?? [], mistakes: [], rulesBroken: [],
      plan: 'Checklist not used', account: 'Backtest', notes: t.notes ?? '',
    }))
    .sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`)),
));

const round = (n: number) => Number(n.toFixed(2));

const scoreOf = (rows: Row[]): Score => {
  const rs = rows.flatMap(t => (t.r === undefined ? [] : [t.r]));
  const netR = rs.reduce((sum, r) => sum + r, 0);
  return {
    trades: rows.length,
    winRatePct: rows.length ? Math.round((rows.filter(t => t.result === 'Won').length / rows.length) * 100) : 0,
    netR: round(netR),
    averageR: rs.length ? round(netR / rs.length) : null,
    unknownR: rows.length - rs.length,
  };
};

const longestRun = (rows: Row[], result: Result) => {
  let run = 0;
  return rows.reduce((longest, t) => Math.max(longest, (run = t.result === result ? run + 1 : 0)), 0);
};

const MAX_GROUPS = 30;
const IN_ORDER: Split[] = ['hour', 'month'];

const tableOf = (rows: Row[], by: Split): ScoreTable => {
  const groups = new Map<string, Row[]>();
  rows.forEach(row => new Set<string>(SPLITS[by].of(row)).forEach(label => {
    const group = groups.get(label);
    if (group) group.push(row);
    else groups.set(label, [row]);
  }));
  const kept = [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, MAX_GROUPS)
    .map(([label, group]) => ({ label, ...scoreOf(group) }))
    .sort((a, b) => (IN_ORDER.includes(by) ? a.label.localeCompare(b.label) : b.netR - a.netR));
  return { by: SPLITS[by].name, rows: kept, leftOut: groups.size - kept.length };
};

// --- What Claude may ask for. Its requests are checked here, and a mistake is answered with what is possible. ---

const asText = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const readDate = (value: unknown, name: string): string | undefined => {
  const date = asText(value);
  if (!date) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${name} must look like 2026-12-31.`);
  return date;
};

interface Request { source?: unknown; filters?: unknown; from?: unknown; to?: unknown }

const datesOf = (from?: string, to?: string): Check['about'] => (from || to ? [{ text: 'Date range', values: [`${from ?? '…'} – ${to ?? '…'}`] }] : []);

/** The trades a request is about, oldest first, and what was picked. */
const pick = (data: TradeData, request: Request) => {
  const source: Source = request.source === 'backtest' ? 'backtest' : 'live';
  const all = source === 'live' ? liveRows(data) : backtestRows(data);
  const from = readDate(request.from, 'from');
  const to = readDate(request.to, 'to');
  const about: Check['about'] = [{ text: source === 'live' ? 'Live trades' : 'Backtests' }];
  let rows = all.filter(t => (!from || t.date >= from) && (!to || (t.date !== '' && t.date <= to)));
  about.push(...datesOf(from, to));

  asList(request.filters).forEach(item => {
    const { by, is } = (item ?? {}) as { by?: unknown; is?: unknown };
    if (!isSplit(by)) throw new Error(`Cannot filter by ${JSON.stringify(by)}. Use one of: ${SPLIT_KEYS.join(', ')}.`);
    const split = SPLITS[by];
    const known = [...new Set(all.flatMap(t => split.of(t) as string[]))];
    const wanted = asList(is).map(asText).map(value => {
      const match = known.find(label => label.toLowerCase() === value.toLowerCase());
      if (!match) throw new Error(`No ${source} trade has ${by} "${value}". These exist: ${known.slice(0, 60).join(', ') || 'none'}.`);
      return match;
    });
    if (!wanted.length) throw new Error(`The filter on ${by} needs at least one value.`);
    rows = rows.filter(t => (split.of(t) as string[]).some(label => wanted.includes(label)));
    about.push({ text: split.name, values: wanted });
  });
  return { rows, about, source };
};

export interface LookUp {
  /** What Claude reads. */
  answer: unknown;
  /** What the trader can open under the answer. */
  check: Check;
}

export const scoreTrades = (data: TradeData, request: Request & { split_by?: unknown }): LookUp => {
  const { rows, about } = pick(data, request);
  const splits = [...new Set(asList(request.split_by))].map(by => {
    if (!isSplit(by)) throw new Error(`Cannot split by ${JSON.stringify(by)}. Use any of: ${SPLIT_KEYS.join(', ')}.`);
    return by;
  });
  const total = scoreOf(rows);
  const tables = rows.length ? splits.map(by => tableOf(rows, by)) : [];
  const rs = rows.flatMap(t => (t.r === undefined ? [] : [t.r]));
  const gains = rs.filter(r => r > 0).reduce((sum, r) => sum + r, 0);
  const losses = -rs.filter(r => r < 0).reduce((sum, r) => sum + r, 0);
  return {
    answer: {
      total: {
        ...total,
        profitFactor: losses ? round(gains / losses) : 'no losses',
        // Backtests of several systems do not follow one another, so a run through all of them means nothing
        ...(new Set(rows.map(t => t.system)).size > 1 && request.source === 'backtest' ? {} : {
          largestDrawdownR: round(maxDrawdownR(rs)), mostLossesInARow: longestRun(rows, 'Lost'), mostWinsInARow: longestRun(rows, 'Won'),
        }),
      },
      tables,
    },
    check: { about, total, tables },
  };
};

const ORDERS = {
  newest: 'newest first', oldest: 'oldest first', worst: 'worst first', best: 'best first',
} as const;
const MAX_LISTED = 40;
const shorten = (text: string, length: number) => (text.length > length ? `${text.slice(0, length)}… (cut)` : text);

export const listTrades = (data: TradeData, request: Request & { order?: unknown; limit?: unknown; notes_contain?: unknown }): LookUp => {
  const { rows, about, source } = pick(data, request);
  const order = Object.hasOwn(ORDERS, asText(request.order)) ? asText(request.order) as keyof typeof ORDERS : 'newest';
  const search = asText(request.notes_contain);
  let found = search ? rows.filter(t => t.notes.toLowerCase().includes(search.toLowerCase())) : rows;
  if (order === 'worst' || order === 'best') {
    const sign = order === 'worst' ? 1 : -1;
    found = found.filter(t => t.r !== undefined).sort((a, b) => (a.r! - b.r!) * sign);
  } else if (order === 'newest') {
    found = [...found].reverse();
  }
  const limit = Math.min(MAX_LISTED, Math.max(1, Math.round(Number(request.limit)) || 20));
  const listed = found.slice(0, limit);
  return {
    answer: {
      matching: found.length,
      listed: listed.length,
      trades: listed.map(t => ({
        date: t.date || undefined, weekday: t.date ? weekdayOf(t.date) : undefined, time: t.time || undefined,
        system: t.system, pair: t.pair, direction: t.direction, result: t.result, r: t.r ?? 'unknown', minutesHeld: t.duration,
        tradeBeforeItThatDay: t.previous,
        tags: t.tags.length ? t.tags : undefined, mistakes: t.mistakes.length ? t.mistakes : undefined,
        rulesNotMet: t.rulesBroken.length ? t.rulesBroken : undefined, notes: t.notes ? shorten(t.notes, 600) : undefined,
      })),
    },
    check: {
      about: [
        { text: source === 'live' ? 'Live trades with their notes' : 'Backtests with their notes', values: [String(listed.length)] },
        { text: ORDERS[order] }, ...about.slice(1), ...(search ? [{ text: 'Words in the notes', values: [search] }] : []),
      ],
      tables: [],
    },
  };
};

const MAX_DAYS = 31;

export const readJournal = (data: TradeData, request: { from?: unknown; to?: unknown }): LookUp => {
  const from = readDate(request.from, 'from');
  const to = readDate(request.to, 'to');
  const found = Object.values(data.journals)
    .filter(j => j.date && (!from || j.date >= from) && (!to || j.date <= to))
    .sort((a, b) => b.date.localeCompare(a.date));
  const days = found.slice(0, MAX_DAYS);
  const words = (text?: string) => (text ? shorten(text, 1000) : undefined);
  return {
    answer: {
      matchingDays: found.length,
      days: days.map(j => ({
        date: j.date, disciplineOutOf10: j.disciplineScore, personal: words(j.personalJournal), marketOpen: words(j.marketOpenThoughts),
        execution: words(j.tradeExecutionThoughts), endOfDay: words(j.endOfDayAnalysis),
      })),
    },
    check: {
      about: [{ text: 'Days in your journal', values: [String(days.length)] }, ...datesOf(from, to)],
      tables: [],
    },
  };
};

/** What there is to ask about, so that the first look-up can already be the right one. */
export const overview = (data: TradeData) => {
  const live = liveRows(data);
  const tested = backtestRows(data);
  const labels = (rows: Row[], by: Split) => tableOf(rows, by).rows.map(r => `${r.label} (${r.trades})`);
  const dates = live.map(t => t.date).filter(Boolean);
  const journalDates = Object.keys(data.journals).sort();
  return {
    today: `${weekdayOf(data.today)} ${data.today}`,
    liveTrades: {
      closed: scoreOf(live), stillOpen: data.trades.length - live.length, from: dates[0], to: dates.at(-1),
      pairs: labels(live, 'pair'), tags: labels(live, 'tag'), mistakes: labels(live, 'mistake'),
    },
    systems: data.systems.slice(0, MAX_GROUPS).map(s => ({
      name: s.name, rules: s.rules?.length ? s.rules : undefined,
      live: scoreOf(live.filter(t => t.system === s.name)), backtest: scoreOf(tested.filter(t => t.system === s.name)),
    })),
    journalDays: { count: journalDates.length, from: journalDates[0], to: journalDates.at(-1) },
  };
};

/** Questions worth asking, led by the trader's own weakest day when there is one. */
export const suggestions = (data: TradeData): string[] => {
  const rows = liveRows(data);
  if (!rows.length) return data.systems.some(s => s.backtests.length) ? ['Which of my systems tested best?', 'At which hours do my backtests lose?'] : [];
  const worstDay = tableOf(rows.filter(t => t.date), 'weekday').rows.filter(r => r.trades >= 3 && r.netR < 0).at(-1);
  const worstDays = worstDay && `${worstDay.label}s`;
  return [
    worstDays ? `Why do I lose on ${worstDays}?` : 'On which days do I trade best?',
    'Do I trade worse after a loss?',
    'What do my worst losses have in common?',
    rows.some(t => t.plan !== 'Checklist not used') ? 'What does breaking my rules cost me?' : 'Which pair should I stop trading?',
  ];
};
