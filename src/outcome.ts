import type { LiveTradeStatus } from './types';

/**
 * The result of a trade that closed at this price. Only the entry and the exit decide whether it made money, as a stop
 * that was moved into profit closes a trade with a win.
 */
export const computeOutcomeAndR = (
  trade: { direction: 'long' | 'short'; entryPrice: number; stopLoss?: number },
  exitPrice: number,
  preferredStatus?: LiveTradeStatus
): { status: LiveTradeStatus; rMultiple?: number } => {
  const side = trade.direction === 'long' ? 1 : -1;
  const move = (exitPrice - trade.entryPrice) * side;
  // Without the first stop the risk is unknown, so there is an outcome but no R. One in profit cannot be the first.
  const risk = trade.stopLoss === undefined ? 0 : (trade.entryPrice - trade.stopLoss) * side;
  const rMultiple = risk > 0 ? Number((move / risk).toFixed(2)) || 0 : undefined;

  if (move < 0) return { status: 'lost', rMultiple };
  if (move === 0 || rMultiple === 0) return { status: 'breakeven', rMultiple };
  return { status: preferredStatus === 'breakeven' ? 'breakeven' : 'won', rMultiple };
};
