import { brokerOf, BROKERS } from './brokers';
import { AccountState, LedgerEntry } from './brokers/broker';
import type { Source } from './brokerSync';
import { closedAt } from './lossLimit';
import { LiveTrade } from './types';

// Works out how an account did from what its broker wrote down. Deposits and withdrawals are not gains or losses.

const DAY = 86_400_000;
/** More points than this cannot be told apart on a chart. */
const MAX_POINTS = 240;

export interface CurvePoint {
  at: number;
  /** Made or lost since the start, in money and as a share of the account. */
  profit: number;
  percent: number;
}

export interface Fall {
  money: number;
  percent: number;
}

export interface DayResult { day: string; profit: number }

export interface AccountStats {
  profit: number;
  percent: number;
  /** How far the account is below its highest point now, as amounts above zero. */
  fallNow: Fall;
  /** The largest falls from a high. The one in money and the one in percent can be from different times. */
  worstFall: Fall;
  worstFallAt: number | null;
  startBalance: number;
  deposits: number;
  withdrawals: number;
  /** Closed trades before costs, then the costs themselves, which are negative when paid. */
  trading: number;
  fees: number;
  funding: number;
  openProfit: number;
  curve: CurvePoint[];
  /** Days with a result, oldest first. Open trades are not counted. */
  days: DayResult[];
}

/** The day on the trader's own clock, such as 2027-01-31. */
export const dayKey = (at: number): string => {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
};

/** Keeps the lows and highs, so that a fall never disappears from the chart. */
function thin(points: CurvePoint[]): CurvePoint[] {
  if (points.length <= MAX_POINTS) return points;
  const size = Math.ceil((points.length * 2) / MAX_POINTS);
  const kept = new Set([0, points.length - 1]);
  for (let start = 0; start < points.length; start += size) {
    let low = start;
    let high = start;
    for (let i = start; i < Math.min(start + size, points.length); i++) {
      if (points[i].profit < points[low].profit) low = i;
      if (points[i].profit > points[high].profit) high = i;
    }
    kept.add(low).add(high);
  }
  return points.filter((_, i) => kept.has(i));
}

export function measureAccount(account: AccountState, ledger: LedgerEntry[], since: number, now: number): AccountStats {
  const entries = ledger.filter(e => e.at >= since).sort((a, b) => a.at - b.at);
  const sum = (pick: (entry: LedgerEntry) => boolean) => entries.reduce((total, e) => (pick(e) ? total + e.amount : total), 0);
  const startBalance = account.equity - account.openProfit - sum(() => true);

  let balance = startBalance;
  let profit = 0;
  let growth = 1;
  let highProfit = 0;
  let highGrowth = 1;
  let worstFallAt: number | null = null;
  const worstFall: Fall = { money: 0, percent: 0 };
  const curve: CurvePoint[] = [{ at: since, profit: 0, percent: 0 }];
  const days = new Map<string, number>();
  const fall = (): Fall => ({ money: highProfit - profit, percent: (1 - growth / highGrowth) * 100 });

  /** Each result counts against what was in the account at that moment, so a deposit does not change the percentage. */
  const gain = (amount: number, at: number) => {
    if (balance >= 1) growth *= Math.max(0, 1 + amount / balance);
    balance += amount;
    profit += amount;
    highProfit = Math.max(highProfit, profit);
    highGrowth = Math.max(highGrowth, growth);
    const { money, percent } = fall();
    if (percent > worstFall.percent) worstFallAt = at;
    worstFall.money = Math.max(worstFall.money, money);
    worstFall.percent = Math.max(worstFall.percent, percent);
    curve.push({ at, profit, percent: (growth - 1) * 100 });
  };

  for (let i = 0; i < entries.length;) {
    // A result and its fee come at the same moment and belong together
    const { at } = entries[i];
    let moved = 0;
    let result = 0;
    let hasResult = false;
    for (; i < entries.length && entries[i].at === at; i++) {
      if (entries[i].kind === 'transfer') moved += entries[i].amount;
      else {
        result += entries[i].amount;
        hasResult = true;
      }
    }
    balance += moved;
    if (!hasResult) continue;
    gain(result, at);
    days.set(dayKey(at), (days.get(dayKey(at)) ?? 0) + result);
  }
  gain(account.openProfit, now);

  return {
    profit, percent: (growth - 1) * 100, fallNow: fall(), worstFall, worstFallAt, startBalance,
    deposits: sum(e => e.kind === 'transfer' && e.amount > 0), withdrawals: -sum(e => e.kind === 'transfer' && e.amount < 0),
    trading: sum(e => e.kind === 'trade'), fees: sum(e => e.kind === 'fee'), funding: sum(e => e.kind === 'funding'), openProfit: account.openProfit,
    curve: thin(curve), days: [...days].map(([day, result]) => ({ day, profit: result })),
  };
}

/** Every day up to today, those without a result included, so gaps show. */
export function lastDays(days: DayResult[], count: number, now: number): DayResult[] {
  const results = new Map(days.map(d => [d.day, d.profit]));
  const noon = new Date(now).setHours(12, 0, 0, 0); // clock changes cannot skip or repeat a day from here
  return Array.from({ length: count }, (_, i) => dayKey(noon - (count - 1 - i) * DAY)).map(day => ({ day, profit: results.get(day) ?? 0 }));
}

// --- The trades behind it --------------------------------------------------------------

/** Whether a journal trade is from this account. A real account can be connected twice, for trading and with a key that only reads. */
export function isFrom({ broker }: LiveTrade, source: Source): boolean {
  if (!broker) return false;
  const [id, account] = source.split(':');
  const [from, kind] = broker.live ? [broker.live.broker ?? 'bybit', broker.live.account]
    : broker.source ? broker.source.split(':')
    : broker.key.startsWith('bybit:') ? ['bybit', 'import'] : ['', ''];
  return from === id && (kind === 'demo') === (account === 'demo');
}

export interface MarketResult { market: string; trades: number; wins: number; profit: number }

export interface TradeStats {
  trades: number;
  wins: number;
  losses: number;
  averageWin: number;
  /** Below zero. */
  averageLoss: number;
  /** Money won for each one lost, or null when nothing was lost. */
  profitFactor: number | null;
  best: LiveTrade | null;
  worst: LiveTrade | null;
  markets: MarketResult[];
}

export const profitOf = (trade: LiveTrade): number => trade.broker?.profit ?? 0;

export function measureTrades(trades: LiveTrade[], source: Source, since: number): TradeStats {
  const closed = trades.filter(t => t.status !== 'active' && t.broker?.profit !== undefined && isFrom(t, source) && closedAt(t) >= since);
  const total = (list: LiveTrade[]) => list.reduce((sum, t) => sum + profitOf(t), 0);
  const won = closed.filter(t => profitOf(t) > 0);
  const lost = closed.filter(t => profitOf(t) < 0);
  const sorted = [...closed].sort((a, b) => profitOf(a) - profitOf(b));
  const markets = new Map<string, LiveTrade[]>();
  closed.forEach(t => markets.set(t.pair, [...(markets.get(t.pair) ?? []), t]));
  return {
    trades: closed.length, wins: won.length, losses: lost.length,
    averageWin: won.length ? total(won) / won.length : 0, averageLoss: lost.length ? total(lost) / lost.length : 0,
    profitFactor: lost.length ? total(won) / -total(lost) : null,
    best: won.length ? sorted[sorted.length - 1] : null, worst: lost.length ? sorted[0] : null,
    markets: [...markets].map(([market, list]) => ({ market, trades: list.length, wins: list.filter(t => profitOf(t) > 0).length, profit: total(list) })).sort((a, b) => b.profit - a.profit),
  };
}

export const accountName = (source: Source): string => {
  const [id, account] = source.split(':');
  return `${brokerOf(id as Parameters<typeof brokerOf>[0]).name} ${account === 'demo' ? 'demo' : 'real'}`;
};
/** The accounts to choose from, real ones first and each one once. Brokers that only send closed trades show no account. */
export const accountsOf = (sources: Source[]): Source[] =>
  sources.filter(s => BROKERS.some(b => s.startsWith(`${b.id}:`)) && !(s.endsWith(':import') && sources.includes(s.replace(':import', ':real') as Source)))
    .sort((a, b) => Number(a.endsWith(':demo')) - Number(b.endsWith(':demo')));
