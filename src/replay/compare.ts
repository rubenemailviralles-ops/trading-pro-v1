import { useEffect, useMemo, useRef, useState } from 'react';
import { saveSetting } from '../storage';
import { Candle } from './engine';
import { findMarket, Market, Timeframe } from './markets';
import { loadAfter, loadBefore, reachOf } from './prices';

const COMPARE_SETTING = 'chart_compare';
const LOAD_AHEAD = 250; // candles

/** The place of the last candle that opened at this time or before it, or -1. */
export const lastUpTo = (candles: Candle[], time: number): number => {
  let [low, high] = [0, candles.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (candles[middle].time <= time) low = middle + 1; else high = middle;
  }
  return low - 1;
};

/**
 * The close of another market for each of these candles. A market that was closed keeps its last price. Null before its
 * first price, and for a newest candle that the other market does not have yet.
 */
export const closesBeside = (candles: Candle[], others: Candle[]): (number | null)[] => {
  let next = 0;
  return candles.map(({ time }, i) => {
    while (next < others.length && others[next].time <= time) next++;
    const other = others[next - 1];
    return !other || (i === candles.length - 1 && other.time !== time) ? null : other.close;
  });
};

const readChoices = (): Record<string, string> => {
  try {
    const saved = JSON.parse(localStorage.getItem(COMPARE_SETTING) ?? '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
};

/** The market that a chart is compared with, remembered for each place. */
export const useCompareChoice = (place: string, marketId: string | undefined) => {
  const [id, setId] = useState<string | null>(() => readChoices()[place] ?? null);
  const choose = (next: string | null) => {
    const { [place]: _old, ...rest } = readChoices();
    saveSetting(COMPARE_SETTING, JSON.stringify(next ? { ...rest, [place]: next } : rest));
    setId(next);
  };
  const market = id && id !== marketId ? findMarket(id) : null;
  return { market, choose };
};

interface Loaded { key: string; candles: Candle[]; from: number; to: number; error: string | null }
const NOTHING: Loaded = { key: '', candles: [], from: 0, to: 0, error: null };
const NO_CANDLES: Candle[] = [];

/** The finished candles of a market from one moment up to another in the past. More are loaded as the replay moves on. */
export const usePastCandles = (market: Market | null, { seconds, id }: Timeframe, from: number, clock: number) => {
  const key = market ? `${market.id}-${id}` : '';
  const [loaded, setLoaded] = useState<Loaded>(NOTHING);
  const busy = useRef('');
  const { candles, error } = loaded.key === key ? loaded : NOTHING;
  const known = loaded.key === key ? loaded : null;
  const needsNewer = Boolean(known && clock + LOAD_AHEAD * seconds > known.to);
  const needsOlder = Boolean(known && from < known.from);
  const isAway = Boolean(known && (clock < known.from || clock > known.to + LOAD_AHEAD * seconds)); // the replay went to another day

  useEffect(() => {
    if (!market || error || clock <= 0 || busy.current === key || (known && !needsNewer && !needsOlder)) return;
    busy.current = key;
    const load = async (): Promise<Loaded> => {
      const timeframe = { id, seconds, label: id };
      const end = Math.floor(clock / seconds) * seconds;
      const older = (to: number) => loadBefore(market, timeframe, to);
      const newer = async (since: number) => {
        const more = await loadAfter(market, timeframe, since);
        return { more, to: more.length > 0 ? more[more.length - 1].time + seconds : Infinity };
      };
      if (!known || isAway) {
        const [before, after] = await Promise.all([older(end), newer(end)]);
        return { key, candles: [...before, ...after.more], from: end - reachOf(timeframe), to: after.to, error: null };
      }
      if (needsNewer) {
        const { more, to } = await newer(known.to);
        return { ...known, candles: [...known.candles, ...more], to };
      }
      return { ...known, candles: [...await older(known.from), ...known.candles], from: known.from - reachOf(timeframe) };
    };
    load().catch((e: Error): Loaded => ({ key, candles, from: 0, to: Infinity, error: e.message })).then(next => {
      if (busy.current !== key) return; // another market was picked meanwhile
      busy.current = '';
      setLoaded(next);
    });
  }, [key, loaded, needsNewer, needsOlder, isAway, clock > 0]);

  const end = lastUpTo(candles, clock - seconds) + 1;
  return { candles: useMemo(() => (end === 0 ? NO_CANDLES : candles.slice(0, end)), [candles, end]), error };
};
