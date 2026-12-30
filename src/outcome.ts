import type { LiveTradeStatus } from './types';

export const computeOutcomeAndR = (
  trade: { direction: 'long' | 'short'; entryPrice: number; stopLoss?: number },
  exitPrice: number,
  preferredStatus?: LiveTradeStatus
): { status: LiveTradeStatus; rMultiple?: number } => {
  // Without a stop loss the risk is unknown, so there is an outcome but no R
  if (trade.stopLoss === undefined) {
    const move = trade.direction === 'long' ? exitPrice - trade.entryPrice : trade.entryPrice - exitPrice;
    return { status: move > 0 ? 'won' : move < 0 ? 'lost' : 'breakeven' };
  }
  const risk = Math.abs(trade.entryPrice - trade.stopLoss);
  let rMultiple = 0;

  if (risk > 0) {
    const reward = trade.direction === 'long' 
      ? (exitPrice - trade.entryPrice) 
      : (trade.entryPrice - exitPrice);
    rMultiple = Number((reward / risk).toFixed(2));
  }

  // Force a lost status if stop loss or worse is hit, or if rMultiple is negative:
  const isBelowOrAtStopLoss = trade.direction === 'long' 
    ? (exitPrice <= trade.stopLoss) 
    : (exitPrice >= trade.stopLoss);

  const isLoss = trade.direction === 'long'
    ? (exitPrice < trade.entryPrice)
    : (exitPrice > trade.entryPrice);

  let status: LiveTradeStatus = preferredStatus || 'won';

  if (isBelowOrAtStopLoss || isLoss || rMultiple < 0) {
    status = 'lost';
  } else if (exitPrice === trade.entryPrice || rMultiple === 0) {
    status = 'breakeven';
  } else {
    if (preferredStatus === 'lost' || !preferredStatus) {
      status = 'won';
    } else {
      status = preferredStatus;
    }
  }

  return { status, rMultiple };
};
