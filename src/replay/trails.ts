import type { Trail } from '../types';
import type { Candle, ExitPlan, Position } from './engine';

/** The ways in which a stop moves by itself, besides at a distance in R. */
export type TrailKind = Trail['kind'];

/** Those that look at whole candles, and so move the stop as one closes. */
const ON_CLOSE: TrailKind[] = ['atr', 'candles', 'swing', 'average'];
export const movesOnClose = (trail: Trail | null | undefined): trail is Trail => Boolean(trail && ON_CLOSE.includes(trail.kind));

export const TRAIL_SIZES: Record<TrailKind, { usual: number; min: number; max: number; isWhole: boolean }> = {
  percent: { usual: 1, min: 0.05, max: 50, isWhole: false },
  steps: { usual: 1, min: 0.1, max: 20, isWhole: false },
  atr: { usual: 3, min: 0.25, max: 20, isWhole: false },
  candles: { usual: 3, min: 1, max: 100, isWhole: true },
  swing: { usual: 2, min: 1, max: 20, isWhole: true },
  average: { usual: 20, min: 2, max: 500, isWhole: true },
};

/** What moves the stop of a trade by itself. */
export type Moves = Pick<Position, 'trailR' | 'trail' | 'breakEvenR'>;
export const NO_MOVES: Moves = { trailR: null };
/** Only what is set, as open trades are compared by their text and older ones know nothing of the newer kinds. */
export const movesOf = ({ trailR, trail, breakEvenR }: Partial<Moves>): Moves => ({
  trailR: trailR ?? null, ...(trail ? { trail } : {}), ...(breakEvenR ? { breakEvenR } : {}),
});
export const isTrailing = ({ trailR, trail }: Partial<Moves>): boolean => Boolean(trailR || trail);
/** The same as it is kept with a trade in the journal. */
export const keptMoves = (moves: Partial<Moves>) => {
  const { trailR, ...others } = movesOf(moves);
  return { ...(trailR ? { trailR } : {}), ...others } as { trailR?: number; trail?: Trail; breakEvenR?: number };
};
/** The moving stop of a system, on the candles that the trade is taken on. */
export const planMoves = ({ trailR, trail, breakEvenR }: ExitPlan, seconds: number): Moves =>
  movesOf({ trailR, trail: trail && { ...trail, seconds }, breakEvenR });
/** What moves the stop once the take profit is gone: what did so before, or else what the system always does. */
export const movesWithout = (current: Partial<Moves>, plan: ExitPlan, seconds: number): Moves =>
  isTrailing(current) || current.breakEvenR ? movesOf(current) : planMoves(plan, seconds);

const sameTrail = (a: Trail | null | undefined, b: Trail | null | undefined) => a?.kind === b?.kind && a?.size === b?.size;
export const isSamePlan = (a: ExitPlan, b: ExitPlan): boolean =>
  a.targetR === b.targetR && a.trailR === b.trailR && sameTrail(a.trail, b.trail) && (a.breakEvenR ?? null) === (b.breakEvenR ?? null);

export const isTrail = (value: unknown): value is Trail => {
  const trail = value as Trail | null;
  return Boolean(trail && typeof trail === 'object' && trail.kind in TRAIL_SIZES && trail.size > 0 && Number.isFinite(trail.size) && trail.seconds >= 0);
};

/** How the stop moves, in words. */
export const trailText = ({ kind, size }: Omit<Trail, 'seconds'>): string => {
  switch (kind) {
    case 'percent': return `stop trails by ${size}%`;
    case 'steps': return `stop moves in steps of ${size}R`;
    case 'atr': return `stop trails by ${size} average ranges`;
    case 'candles': return size === 1 ? 'stop follows the last candle' : `stop follows the last ${size} candles`;
    case 'swing': return 'stop follows the swings';
    case 'average': return `stop follows the ${size} EMA`;
  }
};

/** Candles from before the trade that the first stop needs. */
export const candlesBefore = ({ kind, size }: Trail): number => (kind === 'average' ? size * 5 : kind === 'atr' ? 100 : kind === 'candles' ? size : 0);

const ATR_LENGTH = 14;

/** Both smooth a row of numbers and start from a plain average. */
const smooth = (values: number[], length: number, weight: number): number[] => {
  const result: number[] = [];
  let sum = 0;
  values.forEach((value, i) => {
    sum += value;
    result.push(i < length - 1 ? NaN : i === length - 1 ? sum / length : result[i - 1] + (value - result[i - 1]) * weight);
  });
  return result;
};

export interface StopStep { time: number; stop: number }

/** The line that a stop is measured from, for each candle. Only some kinds have one. */
export const trailLine = ({ kind, size }: Trail, candles: Candle[]): number[] =>
  kind === 'average' ? smooth(candles.map(c => c.close), size, 2 / (size + 1))
    : kind === 'atr' ? smooth(candles.map((c, i) => Math.max(c.high, candles[i - 1]?.close ?? c.high) - Math.min(c.low, candles[i - 1]?.close ?? c.low)), ATR_LENGTH, 1 / ATR_LENGTH) : [];

/**
 * Says where the stop of a trade belongs once a candle has closed, or null to leave it. Ask it for every candle since
 * the entry, in order, as it remembers the best price and the last swing.
 */
export const stopFollower = ({ direction, entry, openedAt }: Position, { kind, size, seconds }: Trail, candles: Candle[], line: number[], digits: number) => {
  const isLong = direction === 'long';
  const side = isLong ? 1 : -1;
  const tick = 1 / 10 ** digits;
  /** The side of a candle that a stop hides behind, and the one that the price runs to */
  const back = (c: Candle) => (isLong ? c.low : c.high);
  const front = (c: Candle) => (isLong ? c.high : c.low);
  const further = (a: number, b: number) => (isLong ? Math.max(a, b) : Math.min(a, b));
  const nearer = (a: number, b: number) => (isLong ? Math.min(a, b) : Math.max(a, b));

  let best = entry;
  let swing = NaN;
  return (i: number): number | null => {
    const candle = candles[i];
    if (candle.time + seconds <= openedAt) return null;
    let stop = NaN;
    if (kind === 'average') stop = line[i];
    if (kind === 'atr') {
      // Of the candle in which the trade began, only the close is sure to come after that
      best = further(best, candle.time >= openedAt ? front(candle) : candle.close);
      stop = best - side * size * line[i];
    }
    if (kind === 'candles') stop = candles.slice(Math.max(0, i - size + 1), i + 1).map(back).reduce(nearer) - side * tick;
    if (kind === 'swing') {
      const turn = i - size;
      const price = candles[turn] && back(candles[turn]);
      const isTurn = turn >= size && candles[turn].time + seconds > openedAt
        && candles.slice(turn - size, i + 1).every((c, n) => n === size || (back(c) - price) * side > 0 || (n > size && back(c) === price));
      if (isTurn) swing = price - side * tick;
      stop = swing;
    }
    stop = Number(stop.toFixed(digits));
    return stop > 0 && (candle.close - stop) * side > 0 ? stop : null;
  };
};

/**
 * Where the stop belongs after each candle that closed since the trade was opened, for stops that follow candles.
 * A candle only counts once it is finished, so these must all be. A level that the price is already past is left out.
 */
export const stopSteps = (position: Position, candles: Candle[], digits: number): StopStep[] => {
  const { trail } = position;
  if (!movesOnClose(trail)) return [];
  const next = stopFollower(position, trail, candles, trailLine(trail, candles), digits);
  return candles.flatMap((candle, i) => {
    const stop = next(i);
    return stop === null ? [] : [{ time: candle.time + trail.seconds, stop }];
  });
};
