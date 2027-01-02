import { BacktestTrade, ClosedBy, Trail } from '../types';
import { isTrailing, trailText } from './trails';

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
  /** Another way in which the stop moves by itself */
  trail?: Trail | null;
  /** The profit, in R, at which the stop moves to the entry */
  breakEvenR?: number | null;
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

/** Brings the stop closer, never further away. */
export const raiseStop = (position: Position, stop: number): Position =>
  (position.direction === 'long' ? stop > position.stop : stop < position.stop) ? { ...position, stop } : position;

/**
 * Moves a stop after a candle that did not close the trade. It follows the candle's best price and never moves back.
 * The new stop counts from the next candle on, as this one does not show which price came first. Stops that follow
 * whole candles move in `stopSteps`.
 */
export const followPrice = (position: Position, candle: Candle, digits: number): Position => {
  const { trailR, trail, breakEvenR, entry } = position;
  if (trailR === null && !trail && !breakEvenR) return position;
  const risk = Math.abs(entry - position.initialStop);
  const side = position.direction === 'long' ? 1 : -1;
  const best = side === 1 ? candle.high : candle.low;
  const gained = rMultiple(position, best) + 1e-9;
  const wanted: number[] = [];
  // A wide candle can close beyond its own trailing stop. The next candle then closes the trade as it opens.
  if (trailR !== null) wanted.push(best - side * risk * trailR);
  if (trail?.kind === 'percent') wanted.push(best * (1 - side * trail.size / 100));
  // The first step brings the stop to the entry, and each later one a step further
  if (trail?.kind === 'steps' && gained >= trail.size) wanted.push(entry + side * risk * trail.size * (Math.floor(gained / trail.size) - 1));
  if (breakEvenR && gained >= breakEvenR) wanted.push(entry);
  return wanted.reduce((moved, stop) => raiseStop(moved, Number(stop.toFixed(digits))), position);
};

/** The trailing distance after the user puts the stop somewhere else: from then on it follows from that far. */
export const trailAfterMove = (position: Position, price: number, stop: number): number | null => {
  const risk = Math.abs(position.entry - position.initialStop);
  if (position.trailR === null || risk === 0) return position.trailR;
  return Math.max(0.05, Number((Math.abs(price - stop) / risk).toFixed(2)));
};

/** What the stop does by itself after the user puts it somewhere else. */
export const movesAfterMove = (position: Position, price: number, stop: number): Partial<Pick<Position, 'trailR' | 'trail' | 'breakEvenR'>> => ({
  trailR: trailAfterMove(position, price, stop),
  ...(position.trail?.kind === 'percent' ? { trail: { ...position.trail, size: Math.max(0.05, Number((Math.abs(price - stop) / price * 100).toFixed(2))) } } : {}),
  // It has been there already, and would go back at once
  ...(position.breakEvenR && rMultiple(position, price) >= position.breakEvenR ? { breakEvenR: null } : {}),
});

/** How a system leaves its trades: the take profit and what moves the stop, all of them optional. */
export interface ExitPlan {
  targetR: number | null;
  trailR: number | null;
  trail?: Trail | null;
  breakEvenR?: number | null;
}

export const DEFAULT_PLAN: ExitPlan = { targetR: 2, trailR: null };

/** Without a take profit the stop trails if the system says so. Otherwise it stays, for the trader to move. */
export const trailWithout = (current: number | null, plan: ExitPlan): number | null => current ?? plan.trailR;

export const planText = ({ targetR, trailR, trail, breakEvenR }: ExitPlan): string => [
  targetR === null ? 'no take profit' : `take profit at ${targetR}R`,
  ...(breakEvenR ? [`break even at ${breakEvenR}R`] : []),
  ...(trail ? [trailText(trail)] : trailR !== null ? [`stop trails by ${trailR}R`] : breakEvenR ? [] : ['fixed stop']),
].join(', ');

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

/** When a logged practice trade opened and closed, in UTC seconds. */
export const momentsOf = (t: Pick<BacktestTrade, 'date' | 'time' | 'duration' | 'moments'>): [opened: number, closed: number] => {
  if (Array.isArray(t.moments) && t.moments.every(Number.isFinite)) return t.moments;
  const opened = Date.parse(`${t.date}T${t.time}:00Z`) / 1000;
  return [opened, opened + Number(t.duration || 0) * 60];
};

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

/** Which level closed a trade, or undefined when the trader did. */
export const closedByOf = (exit: Pick<Exit, 'reason'>, moves: Partial<Pick<Position, 'trailR' | 'trail'>> | undefined): ClosedBy | undefined =>
  exit.reason === 'manual' ? undefined : exit.reason === 'stop' && moves && isTrailing(moves) ? 'trail' : exit.reason;

const LEVEL_NAMES: Record<ClosedBy, string> = { stop: 'stop', trail: 'trailing stop', target: 'take profit' };
/** The level that closed a trade. A stop that was moved into profit says so, as that is no loss. */
export const levelName = (closedBy: ClosedBy, r: number | undefined): string => {
  const isEven = r !== undefined && Math.abs(r) < 0.005;
  return closedBy !== 'target' && r !== undefined && (isEven || r > 0) ? `${LEVEL_NAMES[closedBy]} ${isEven ? 'at break even' : 'in profit'}` : LEVEL_NAMES[closedBy];
};

/** Turns a finished practice trade into a row for the backtest log. Dates and times are UTC, like the rest of the log. */
export const toBacktestTrade = (position: Position, exit: Exit, pair: string, timeframe: string, digits: number): BacktestTrade => {
  const r = Number(rMultiple(position, exit.price).toFixed(2));
  const opened = new Date(position.openedAt * 1000).toISOString();
  const round = (price: number) => Number(price.toFixed(digits));
  const closedBy = closedByOf(exit, position);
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
    notes: `Chart replay, ${timeframe} chart. ${closedBy ? `Closed at the ${levelName(closedBy, r)}.` : 'Closed by hand.'}`,
    date: opened.slice(0, 10),
    time: opened.slice(11, 16),
    tags: ['Replay'],
    duration: Math.round((exit.time - position.openedAt) / 60),
    ...(position.openedAt % 60 || exit.time % 60 ? { moments: [position.openedAt, exit.time] as [number, number] } : {}),
    ...(closedBy ? { closedBy, needsNote: true } : {}),
  };
};
