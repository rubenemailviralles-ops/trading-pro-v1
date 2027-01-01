import { Candle } from './replay/engine';
import { isPairOf, openedAt } from './replay/live';
import { Market, MARKETS, Timeframe, TIMEFRAMES } from './replay/markets';
import { snapshotMarket, snapshotTimeframe } from './snapshots';
import { Again, BacktestTrade, LiveTrade } from './types';

const numberOr = (value: number | '' | undefined) => (typeof value === 'number' ? value : undefined);

/** A row of the backtest log in the shape of a live trade, so that both logs can be replayed the same way. */
export const asLiveTrade = (trade: BacktestTrade, systemId = ''): LiveTrade => ({
  id: trade.id, systemId, tradeNumber: trade.tradeNumber, pair: trade.pair ?? '', direction: trade.direction ?? 'long',
  entryPrice: numberOr(trade.entryPrice) ?? 0, stopLoss: numberOr(trade.stopLoss), exitPrice: numberOr(trade.exitPrice),
  status: trade.outcome === 'win' ? 'won' : trade.outcome === 'loss' ? 'lost' : 'breakeven',
  rMultiple: numberOr(trade.rMultiple), notes: trade.notes, date: trade.date ?? '', time: trade.time, duration: numberOr(trade.duration), tags: trade.tags, again: trade.again,
});

export const isLoss = (trade: LiveTrade): boolean => trade.status !== 'active' && (trade.rMultiple === undefined ? trade.status === 'lost' : trade.rMultiple < 0);
export const isBacktestLoss = (trade: BacktestTrade): boolean => (trade.rMultiple === '' ? trade.outcome === 'loss' : trade.rMultiple < 0);

export const hasMoment = (trade: Pick<LiveTrade, 'date' | 'time'>): boolean => Boolean(trade.time) && openedAt(trade) > 0;

/** Why the app can't show the prices around a trade, or null if it can. */
export const whyNotReplayed = (trade: LiveTrade): string | null => {
  if (!trade.pair.trim()) return 'This trade has no pair. Add it in the log first.';
  if (!hasMoment(trade)) return 'This trade needs a date and a time. Add them in the log first, in UTC.';
  if (snapshotMarket(trade.pair, trade.chart?.marketId)) return null;
  return MARKETS.some(m => isPairOf(m, trade.pair))
    ? `Prices of ${trade.pair} need a free Twelve Data key. Choose ${trade.pair} on the live chart to add one.`
    : `The app has no prices for ${trade.pair}.`;
};

/** The candle size that a trade was most likely taken on. */
export const timeframeOf = (trade: LiveTrade): Timeframe => {
  const written = /^Chart replay, (\w+) chart/.exec(trade.notes)?.[1];
  const known = TIMEFRAMES.find(t => t.label === written);
  if (known) return known;
  if (!trade.duration) return snapshotTimeframe();
  // A losing trade often ends within a few candles
  return [...TIMEFRAMES].reverse().find(t => t.seconds <= Math.max(300, (trade.duration! * 60) / 4))!;
};

/** Some markets use a coin or a fund that follows the real one, so their prices are a little different. */
export const tolerance = (market: Market): number => (market.note ? 0.01 : 0.002);

/** How far a market's price was from the one a trade was entered at. 0 when it traded there during that candle. Null when they don't belong together. */
export const priceGap = (entry: number, candle: Candle, market: Market): number | null => {
  if (entry >= candle.low && entry <= candle.high) return 0;
  const gap = candle.close - entry;
  return Math.abs(gap) <= entry * tolerance(market) ? gap : null;
};

const shuffled = <T,>(list: T[]): T[] => {
  const mixed = [...list];
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  return mixed;
};

/** The losses to trade again, in no order that gives away when they were. Those not done yet come first. */
export const lossQueue = (trades: LiveTrade[]): LiveTrade[] => {
  const losses = trades.filter(t => isLoss(t) && whyNotReplayed(t) === null);
  return [...shuffled(losses.filter(t => !t.again)), ...shuffled(losses.filter(t => t.again))];
};

export interface AgainScore { done: number; skipped: number; better: number; gainedR: number }

/** Sums up what was decided this time against what the trades made the first time. Skipping counts as 0R. */
export const scoreAgain = (answers: { then: number; again: Again }[]): AgainScore => answers.reduce((sum, { then, again }) => ({
  done: sum.done + 1,
  skipped: sum.skipped + (again.r === null ? 1 : 0),
  better: sum.better + (again.r !== null && again.r - then >= 0.05 ? 1 : 0),
  gainedR: sum.gainedR + (again.r ?? 0) - then,
}), { done: 0, skipped: 0, better: 0, gainedR: 0 });
