import { BacktestTrade } from '../types';

export interface Candle {
  time: number; // when the candle opens, in UTC seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type Direction = 'long' | 'short';
export type ExitReason = 'stop' | 'target' | 'manual';

export interface Position {
  direction: Direction;
  entry: number;
  stop: number;
  initialStop: number; // R is always measured against the risk first taken
  target: number | null;
  openedAt: number;
}

export interface Exit {
  price: number;
  time: number;
  reason: ExitReason;
}

export const rMultiple = (position: Pick<Position, 'direction' | 'entry' | 'initialStop'>, price: number): number => {
  const risk = Math.abs(position.entry - position.initialStop);
  if (risk === 0) return 0;
  return (position.direction === 'long' ? price - position.entry : position.entry - price) / risk;
};

/**
 * Whether a new candle closes the position. A candle does not show which price came first, so when it
 * reaches both levels the stop counts. A candle that opens past a level fills at its opening price.
 */
export const checkExit = (position: Position, candle: Candle, seconds: number): Exit | null => {
  const { stop, target } = position;
  const isLong = position.direction === 'long';
  const isPastStop = (price: number) => (isLong ? price <= stop : price >= stop);
  const isPastTarget = (price: number) => target !== null && (isLong ? price >= target : price <= target);
  const exit = (price: number, reason: ExitReason): Exit => ({ price, reason, time: candle.time + seconds });

  if (isPastStop(candle.open)) return exit(candle.open, 'stop');
  if (isPastTarget(candle.open)) return exit(candle.open, 'target');
  if (isPastStop(isLong ? candle.low : candle.high)) return exit(stop, 'stop');
  if (isPastTarget(isLong ? candle.high : candle.low)) return exit(target!, 'target');
  return null;
};

/** What is wrong with these levels, or null when the trade can be placed. */
export const checkLevels = (direction: Direction, price: number, stop: number, target: number | null): string | null => {
  const isLong = direction === 'long';
  if (!(stop > 0) || (isLong ? stop >= price : stop <= price)) return `The stop must be ${isLong ? 'below' : 'above'} the current price.`;
  if (target !== null && (!(target > 0) || (isLong ? target <= price : target >= price))) {
    return `The target must be ${isLong ? 'above' : 'below'} the current price.`;
  }
  return null;
};

/** Average size of the last candles, used to suggest a sensible stop distance. */
export const averageRange = (candles: Candle[], length = 14): number => {
  const recent = candles.slice(-length);
  if (recent.length === 0) return 0;
  return recent.reduce((sum, c) => sum + (c.high - c.low), 0) / recent.length;
};

/** Combines candles into a longer timeframe. The last one only holds what has been revealed so far. */
export const groupCandles = (candles: Candle[], seconds: number): Candle[] => {
  const grouped: Candle[] = [];
  for (const candle of candles) {
    const time = Math.floor(candle.time / seconds) * seconds;
    const last = grouped[grouped.length - 1];
    if (last?.time === time) {
      last.high = Math.max(last.high, candle.high);
      last.low = Math.min(last.low, candle.low);
      last.close = candle.close;
      last.volume += candle.volume;
    } else {
      grouped.push({ ...candle, time });
    }
  }
  return grouped;
};

const EXIT_NOTES: Record<ExitReason, string> = {
  stop: 'Closed at the stop.',
  target: 'Closed at the target.',
  manual: 'Closed by hand.',
};

/** Turns a finished practice trade into a row for the backtest log. Dates and times are UTC, like the rest of the log. */
export const toBacktestTrade = (position: Position, exit: Exit, pair: string, timeframe: string, digits: number): BacktestTrade => {
  const r = Number(rMultiple(position, exit.price).toFixed(2));
  const opened = new Date(position.openedAt * 1000).toISOString();
  const round = (price: number) => Number(price.toFixed(digits));
  return {
    id: `replay-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`,
    tradeNumber: 0, // set when it joins the log
    pair,
    direction: position.direction,
    entryPrice: round(position.entry),
    stopLoss: round(position.initialStop),
    exitPrice: round(exit.price),
    outcome: r > 0 ? 'win' : r < 0 ? 'loss' : 'breakeven',
    rMultiple: r,
    notes: `Chart replay, ${timeframe} chart. ${EXIT_NOTES[exit.reason]}`,
    date: opened.slice(0, 10),
    time: opened.slice(11, 16),
    tags: ['Replay'],
    duration: Math.round((exit.time - position.openedAt) / 60),
  };
};
