import { openedAt } from '../replay/live';
import { BacktestTrade, LiveTrade } from '../types';
import { BoardTrade, Competition, Entry } from './types';

/** What the database is told about a trade. It decides what the trade counts for. */
export interface TradeReport {
  trade_id: string; pair: string; direction?: string; entry?: number; stop?: number; target?: number; exit?: number; r?: number;
  money?: number; currency?: string; account?: string; source: 'broker' | 'typed' | 'test'; is_open: boolean; opened_at: string; closed_at?: string;
}

/** Trades that the app read from a connected account itself. Those from a statement file name the file's account instead. */
const isFromBroker = (trade: LiveTrade) => !!trade.broker?.live || /^(binance|okx|bybit|gate|oanda):/.test(trade.broker?.key ?? '');

const number = (value: number | '' | undefined) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

export const reportLive = (trade: LiveTrade): TradeReport => {
  const opened = trade.broker?.live?.openedAt ?? openedAt(trade) * 1000;
  const isOpen = trade.status === 'active';
  return {
    trade_id: trade.id, pair: trade.pair, direction: trade.direction, entry: number(trade.entryPrice), stop: number(trade.stopLoss), target: number(trade.takeProfit),
    source: isFromBroker(trade) ? 'broker' : 'typed', account: trade.broker?.live?.account, currency: trade.broker?.currency,
    is_open: isOpen, opened_at: new Date(opened).toISOString(),
    ...(!isOpen && {
      exit: number(trade.exitPrice), r: number(trade.rMultiple), money: number(trade.broker?.profit),
      closed_at: trade.duration === undefined ? undefined : new Date(opened + trade.duration * 60_000).toISOString(),
    }),
  };
};

/** A backtest counts once it has a result. */
export const reportTest = (trade: BacktestTrade): TradeReport[] => (trade.outcome === '' || trade.rMultiple === '' ? [] : [{
  trade_id: trade.id, pair: trade.pair ?? '', direction: trade.direction, entry: number(trade.entryPrice), stop: number(trade.stopLoss), exit: number(trade.exitPrice),
  r: number(Number(trade.rMultiple)), source: 'test', is_open: false, opened_at: new Date().toISOString(),
}]);

/** Trades worth telling a live competition about: open now, or opened since joining. */
export const sinceJoining = (trades: LiveTrade[], entry: Pick<Entry, 'joined_at'>): LiveTrade[] => {
  const from = Math.floor(Date.parse(entry.joined_at) / 60_000) * 60_000;
  return trades.filter(t => (t.broker?.live?.openedAt ?? openedAt(t) * 1000) >= from);
};

/** The system that collects a backtest competition's trades. */
export const contestSystemId = (competitionId: string) => `competition-${competitionId}`;

export type Phase = 'soon' | 'running' | 'over';
export const phaseOf = (c: Competition, now: number): Phase => {
  const end = Math.min(c.ended_at ? Date.parse(c.ended_at) : Infinity, c.ends_at ? Date.parse(c.ends_at) : Infinity);
  return end <= now ? 'over' : Date.parse(c.starts_at) > now ? 'soon' : 'running';
};

/** What an open trade stands at, in R. Null without a stop or a price. */
export const floatingR = (trade: BoardTrade, price: number | undefined): number | null => {
  if (price === undefined || trade.entry === null || trade.stop === null || trade.entry === trade.stop) return null;
  return (trade.direction === 'long' ? price - trade.entry : trade.entry - price) / Math.abs(trade.entry - trade.stop);
};

export interface Standing {
  userId: string;
  place: number;
  score: number; // in R, or in dollars
  trades: number;
  won: number;
  open: BoardTrade[];
  floating: number; // R of the open trades together
  curve: number[];
  hasLeft: boolean;
}

/** Best score first. The same score shares a place, and who left comes last. */
export const standings = (competition: Competition, entries: Entry[], board: BoardTrade[], prices: Map<string, number>): Standing[] => {
  const score = (t: BoardTrade) => (competition.scoring === 'money' ? t.score_money : t.score_r);
  const rows = entries.filter(e => !e.is_removed).map((entry): Standing => {
    const own = board.filter(t => t.user_id === entry.user_id && t.counts);
    const closed = own.filter(t => !t.is_open).sort((a, b) => Date.parse(a.closed_at ?? a.opened_at) - Date.parse(b.closed_at ?? b.opened_at));
    const open = own.filter(t => t.is_open);
    let total = 0;
    const curve = closed.map(t => (total += score(t)));
    return {
      userId: entry.user_id, place: 0, score: total, trades: closed.length, won: closed.filter(t => score(t) > 0).length, open, curve, hasLeft: entry.has_left,
      floating: open.reduce((sum, t) => sum + (floatingR(t, prices.get(t.pair)) ?? 0), 0),
    };
  });
  // Someone without a trade has not done better than someone who lost a little, so they wait below
  rows.sort((a, b) => Number(a.hasLeft) - Number(b.hasLeft) || Number(b.trades > 0) - Number(a.trades > 0) || b.score - a.score);
  rows.forEach((row, i) => { row.place = i > 0 && rows[i - 1].score === row.score && (rows[i - 1].trades > 0) === (row.trades > 0) ? rows[i - 1].place : i + 1; });
  return rows;
};

/** Milliseconds left for an open trade, or null without a limit. */
export const timeLeft = (competition: Pick<Competition, 'minutes_per_trade'>, opened_at: string, now: number): number | null =>
  competition.minutes_per_trade === null ? null : Date.parse(opened_at) + competition.minutes_per_trade * 60_000 - now;

/** Such as 2d 4h, 3h 12m or 04:59 */
export const shortTime = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const [d, h, m, s] = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
  if (d > 0) return h ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m ? `${h}h ${m}m` : `${h}h`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
/** Such as 90 minutes, 2 hours or 1 day */
export const spoken = (minutes: number): string => {
  const [count, unit] = minutes % 1440 === 0 ? [minutes / 1440, 'day'] : minutes % 60 === 0 ? [minutes / 60, 'hour'] : [minutes, 'minute'];
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
};
