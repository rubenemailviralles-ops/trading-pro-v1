import { scoreTrades, TradeScore } from '../analytics';
import { closedAt } from '../lossLimit';
import { openedAt } from '../replay/live';
import { LiveTrade } from '../types';

// Notices trades that are opened soon after a loss, or with more risk than usual.

const RECENT = 20;
const FEWEST = 5;
/** Sizes are rounded and risks vary a little, so a trade counts as bigger from this much above the usual risk. */
const BIGGER = 1.25;

const isLoss = (trade: LiveTrade) => trade.status === 'lost' || (trade.status !== 'active' && (trade.rMultiple ?? 0) < 0);
/** When a trade was opened, or null when only its day is known. */
export const openedMs = (trade: LiveTrade): number | null => trade.broker?.live?.openedAt ?? (trade.time ? openedAt(trade) * 1000 : null);

/** The last loss, when it is so recent that the next trade may be an answer to it. */
export const recentLoss = (trades: LiveTrade[], now: number, minutes: number): { trade: LiveTrade; minutesAgo: number } | null => {
  let last: LiveTrade | null = null;
  trades.forEach(t => {
    if (!isLoss(t) || openedMs(t) === null) return;
    const at = closedAt(t);
    if (at <= now && now - at < minutes * 60_000 && (!last || at > closedAt(last))) last = t;
  });
  return last && { trade: last, minutesAgo: Math.floor((now - closedAt(last)) / 60_000) };
};

const riskOf = (trade: LiveTrade) => trade.broker?.live?.riskPercent ?? trade.riskPercent;

/** The risk that the trader normally takes, in percent: the middle one of their last trades, or their setting with too few. */
export const usualRisk = (trades: LiveTrade[], setting: number): number => {
  const known = trades.filter(t => riskOf(t) !== undefined).sort((a, b) => (openedMs(b) ?? 0) - (openedMs(a) ?? 0)).slice(0, RECENT).map(t => riskOf(t)!).sort((a, b) => a - b);
  return known.length < FEWEST ? setting : known[Math.floor(known.length / 2)];
};
export const isBigger = (risk: number, usual: number): boolean => risk > usual * BIGGER;

/** Closed trades that were opened within so many minutes of a loss. */
export const hurriedTrades = (trades: LiveTrade[], minutes: number): LiveTrade[] => {
  const losses = trades.filter(t => isLoss(t) && openedMs(t) !== null).map(t => ({ id: t.id, at: closedAt(t) })).sort((a, b) => a.at - b.at);
  const opened = trades.flatMap(trade => { const at = openedMs(trade); return at === null || trade.status === 'active' ? [] : [{ trade, at }]; }).sort((a, b) => a.at - b.at);
  let next = 0;
  return opened.flatMap(({ trade, at }) => {
    while (next < losses.length && losses[next].at <= at) next++;
    // A trade without a duration closes the moment it opened, so it could be taken for its own cause
    const before = losses[next - 1]?.id === trade.id ? losses[next - 2] : losses[next - 1];
    return before && at - before.at < minutes * 60_000 ? [trade] : [];
  });
};

/** How those trades went, or null while there are too few to say anything. */
export const hurriedScore = (trades: LiveTrade[], minutes: number): TradeScore | null => {
  const hurried = hurriedTrades(trades, minutes);
  return hurried.length < FEWEST ? null : scoreTrades(hurried);
};
