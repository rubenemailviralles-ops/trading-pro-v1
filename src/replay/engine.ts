import { BacktestTrade, ClosedBy } from '../types';

export const WEEK = 7 * 86400;

export interface Candle {
  time: number; // when the candle opens, in UTC seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** The part of the volume that buyers took at the asking price. Only Binance tells. */
  bought?: number;
}

export type Direction = 'long' | 'short';
export type ExitReason = 'stop' | 'target' | 'manual';

export interface Position {
  direction: Direction;
  entry: number;
  stop: number;
  initialStop: number; // R is always measured against the risk first taken
  target: number | null;
  /** How far the stop follows behind the best price, in R. Null keeps the stop where it is. */
  trailR: number | null;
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

/**
 * Moves a trailing stop after a candle that did not close the trade. It follows the candle's best price and never
 * moves back. The new stop counts from the next candle on, as this one does not show which price came first.
 */
export const followPrice = (position: Position, candle: Candle, digits: number): Position => {
  if (position.trailR === null) return position;
  const distance = Math.abs(position.entry - position.initialStop) * position.trailR;
  const isLong = position.direction === 'long';
  const wanted = Number((isLong ? candle.high - distance : candle.low + distance).toFixed(digits));
  // A wide candle can close beyond its own trailing stop. The next candle then closes the trade as it opens.
  return (isLong ? wanted > position.stop : wanted < position.stop) ? { ...position, stop: wanted } : position;
};

/** The trailing distance after the user puts the stop somewhere else: from then on it follows from that far. */
export const trailAfterMove = (position: Position, price: number, stop: number): number | null => {
  const risk = Math.abs(position.entry - position.initialStop);
  if (position.trailR === null || risk === 0) return position.trailR;
  return Math.max(0.05, Number((Math.abs(price - stop) / risk).toFixed(2)));
};

/** How a system leaves its trades: the take profit and the trailing stop, both in R and both optional. */
export interface ExitPlan {
  targetR: number | null;
  trailR: number | null;
}

export const DEFAULT_PLAN: ExitPlan = { targetR: 2, trailR: null };

/** Without a take profit the stop trails, so that a winning trade still has an exit. */
export const trailWithout = (current: number | null, plan: ExitPlan): number => current ?? plan.trailR ?? 1;

export const planText = ({ targetR, trailR }: ExitPlan): string =>
  `${targetR === null ? 'no take profit' : `take profit at ${targetR}R`}, ${trailR === null ? 'fixed stop' : `stop trails by ${trailR}R`}`;

/** What is wrong with these levels, or null when the trade can be placed. */
export const checkLevels = (direction: Direction, price: number, stop: number, target: number | null, against: 'current' | 'entry' = 'current'): string | null => {
  const isLong = direction === 'long';
  if (!(stop > 0) || (isLong ? stop >= price : stop <= price)) return `The stop must be ${isLong ? 'below' : 'above'} the ${against} price.`;
  if (target !== null && (!(target > 0) || (isLong ? target <= price : target >= price))) {
    return `The target must be ${isLong ? 'above' : 'below'} the ${against} price.`;
  }
  return null;
};

/** Average size of the last candles, used to suggest a sensible stop distance. */
export const averageRange = (candles: Candle[], length = 14): number => {
  const recent = candles.slice(-length);
  if (recent.length === 0) return 0;
  return recent.reduce((sum, c) => sum + (c.high - c.low), 0) / recent.length;
};

const MONDAY = 4 * 86400; // the first one in 1970

/** Combines candles into a longer timeframe. The last one only holds what has been revealed so far. */
export const groupCandles = (candles: Candle[], seconds: number): Candle[] => {
  const grouped: Candle[] = [];
  for (const candle of candles) {
    const time = seconds === WEEK ? Math.floor((candle.time - MONDAY) / WEEK) * WEEK + MONDAY : Math.floor(candle.time / seconds) * seconds;
    const last = grouped[grouped.length - 1];
    if (last?.time === time) {
      last.high = Math.max(last.high, candle.high);
      last.low = Math.min(last.low, candle.low);
      last.close = candle.close;
      last.volume += candle.volume;
      if (last.bought !== undefined) last.bought = candle.bought === undefined ? undefined : last.bought + candle.bought;
    } else {
      grouped.push({ ...candle, time });
    }
  }
  return grouped;
};

const EXIT_NOTES: Record<ExitReason | 'trail', string> = {
  stop: 'Closed at the stop.',
  trail: 'Closed at the trailing stop.',
  target: 'Closed at the target.',
  manual: 'Closed by hand.',
};

/** Which level closed a trade, or undefined when the trader did. */
export const closedByOf = (exit: Pick<Exit, 'reason'>, trailR: number | null | undefined): ClosedBy | undefined =>
  exit.reason === 'manual' ? undefined : exit.reason === 'stop' && trailR ? 'trail' : exit.reason;

export const LEVEL_NAMES: Record<ClosedBy, string> = { stop: 'stop', trail: 'trailing stop', target: 'take profit' };

/** Turns a finished practice trade into a row for the backtest log. Dates and times are UTC, like the rest of the log. */
export const toBacktestTrade = (position: Position, exit: Exit, pair: string, timeframe: string, digits: number): BacktestTrade => {
  const r = Number(rMultiple(position, exit.price).toFixed(2));
  const opened = new Date(position.openedAt * 1000).toISOString();
  const round = (price: number) => Number(price.toFixed(digits));
  const closedBy = closedByOf(exit, position.trailR);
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
    notes: `Chart replay, ${timeframe} chart. ${EXIT_NOTES[closedBy ?? 'manual']}`,
    date: opened.slice(0, 10),
    time: opened.slice(11, 16),
    tags: ['Replay'],
    duration: Math.round((exit.time - position.openedAt) / 60),
    ...(closedBy ? { closedBy, needsNote: true } : {}),
  };
};
