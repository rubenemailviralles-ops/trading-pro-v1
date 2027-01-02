import { sortChronologically } from './analytics';
import { marketOf } from './replay/live';
import { getSessionForTime } from './sessions';
import type { LiveTrade } from './types';

type Direction = LiveTrade['direction'];

/** Only the newest ones count, as an old way of trading says little about today. */
export const MOST_SIMILAR = 20;
/** Fewer trades than this say too little. Then trades from any time of day are looked at too. */
export const ENOUGH = 5;

export interface SimilarTrades {
  /** The session that all of them were opened in, or null when they come from any time of day */
  session: string | null;
  /** Oldest first */
  trades: LiveTrade[];
  winRate: number;
  totalR: number;
  /** Trades whose R is known. Imports without a stop have none. */
  knownR: number;
  /** Enough trades, and they lost money together */
  isLosing: boolean;
  /** The mistake that came back most often, if any did */
  mistake: { label: string; count: number } | null;
}

/** One name for a market, however its pair was written. */
const nameOf = (pair: string) => marketOf(pair)?.pair ?? pair.toUpperCase().replace(/[^A-Z0-9]/g, '');

const mostCommonMistake = (trades: LiveTrade[]): SimilarTrades['mistake'] => {
  const counts = new Map<string, number>();
  trades.forEach(t => new Set(t.mistakes ?? []).forEach(label => counts.set(label, (counts.get(label) ?? 0) + 1)));
  const [label, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  return count >= 2 ? { label, count } : null;
};

/**
 * The user's own closed trades in the same market and direction. Those of the same session come first, and when there
 * are too few of them, those of the whole day. `time` is when the new trade opens, as HH:MM in UTC.
 */
export const findSimilar = (trades: LiveTrade[], pair: string, direction: Direction, time: string): SimilarTrades => {
  const name = nameOf(pair);
  const session = getSessionForTime(time);
  const all = name === '' ? [] : sortChronologically(trades.filter(t => t.status !== 'active' && t.direction === direction && nameOf(t.pair ?? '') === name));
  const inSession = session === 'Unknown' ? [] : all.filter(t => getSessionForTime(t.time) === session);
  const isNarrow = inSession.length >= ENOUGH || (inSession.length > 0 && inSession.length === all.length);
  const found = (isNarrow ? inSession : all).slice(-MOST_SIMILAR);
  const known = found.filter(t => t.rMultiple !== undefined);
  const totalR = known.reduce((sum, t) => sum + t.rMultiple!, 0);
  return {
    session: isNarrow ? session : null,
    trades: found,
    winRate: found.length > 0 ? (found.filter(t => t.status === 'won').length / found.length) * 100 : 0,
    totalR,
    knownR: known.length,
    isLosing: known.length >= ENOUGH && totalR < 0,
    mistake: mostCommonMistake(found),
  };
};
