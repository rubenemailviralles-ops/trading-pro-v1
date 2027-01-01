import { momentOf, type Session } from './useReplay';
import { baseFor, Timeframe } from './markets';

/** A chart of a replay, as the clock that moves them all sees it. */
export interface Runner {
  latest: { readonly current: Session | null };
  /** False when a trade closed on the new candle */
  revealOne: () => boolean;
  loadMore: () => unknown;
}

const WAIT = null; // the next candles have not been loaded yet

/** When the next candle of a chart ends. Infinity once there are no more. */
export const nextEnd = ({ candles, shown, timeframe, isAtEnd }: Session): number | typeof WAIT =>
  shown < candles.length ? candles[shown].time + timeframe.seconds : isAtEnd ? Infinity : WAIT;

/** When the candle of this many seconds that comes next, or that is still forming, ends. */
export const nextViewEnd = (session: Session, seconds = session.view.timeframe.seconds): number | typeof WAIT => {
  const { candles, shown, timeframe } = session;
  if (shown >= candles.length) return nextEnd(session);
  const candleOf = (i: number) => Math.floor(candles[i].time / seconds);
  let last = shown;
  while (last + 1 < candles.length && candleOf(last + 1) === candleOf(shown)) last++;
  return candles[last].time + timeframe.seconds;
};

/** The earliest of these moments over all charts, or WAIT while one of them still has to load. */
const earliest = (runners: readonly Runner[], read: (session: Session) => number | typeof WAIT): number | typeof WAIT => {
  let first = Infinity;
  let isWaiting = false;
  runners.forEach(r => {
    if (!r.latest.current) return;
    const at = read(r.latest.current);
    if (at === WAIT) { isWaiting = true; void r.loadMore(); } else first = Math.min(first, at);
  });
  return isWaiting ? WAIT : first;
};

/**
 * Moves every chart to the next moment that any of them has a price for, up to `until`. No chart ever shows a price
 * from after that moment, so one cannot give away what happens next on another. Says whether to go on.
 */
export const tick = (runners: readonly Runner[], until = Infinity): boolean => {
  const moment = earliest(runners, nextEnd);
  if (moment === WAIT || moment === Infinity || moment > until) return false;
  let goesOn = true;
  runners.forEach(r => {
    if (r.latest.current && nextEnd(r.latest.current) === moment && !r.revealOne()) goesOn = false;
  });
  return goesOn;
};

/** Reveals the next candle of this many seconds. Every chart follows to the same moment, whatever the size of its own candles. */
export const stepTogether = (runners: readonly Runner[], seconds: number): 'done' | 'stopped' | 'waiting' | 'end' => {
  const until = earliest(runners, s => nextViewEnd(s, seconds));
  if (until === WAIT) return 'waiting';
  if (until === Infinity) return 'end';
  for (;;) {
    const next = earliest(runners, nextEnd);
    if (next === WAIT) return 'waiting';
    if (next > until) return 'done';
    if (!tick(runners, until)) return 'stopped';
  }
};

/** The latest moment that any chart has reached. A market that is closed stays behind it. */
export const clockOf = (runners: readonly Runner[]): number =>
  Math.max(...runners.flatMap(r => (r.latest.current ? momentOf(r.latest.current) : [])));

const shortest = (timeframes: Timeframe[]) => timeframes.reduce((a, b) => (b.seconds < a.seconds ? b : a));

/**
 * The candles that all charts run on to show these sizes. They share one size, so that after each step they stand at
 * the same moment and a trade on either is filled at the price of that moment.
 */
export const sharedBase = (views: Timeframe[], current: Timeframe[]): Timeframe => baseFor(shortest(views), shortest(current));
