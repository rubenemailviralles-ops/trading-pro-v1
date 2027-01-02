import { useCallback, useEffect, useRef, useState } from 'react';
import { Candle } from './engine';
import { mergeCandles } from './live';
import { Market, Timeframe } from './markets';
import { loadBefore, loadLatest, PriceError, reachOf } from './prices';

// The free Twelve Data plan allows 800 requests a day, so forex is read once a minute
const WAIT_MS = { binance: 1000, twelvedata: 60_000 };
/** With more charts than this, each asks less often, so that together they stay within what the source allows */
const FULL_SPEED = 8;
let following = 0;
const RETRY_MS = 10_000;
const MOST_CANDLES = 10_000; // indicators are worked out again with every price
const OLDER_TRIES = 4; // past closed days
const KEPT_CHARTS = 12;
const KEPT_WITHIN = 900; // candles, as one request brings at most 1000 newer ones

/** Charts seen since the app opened, so that going back to one shows it at once. The newest last. */
const kept = new Map<string, Candle[]>();
const keep = (key: string, candles: Candle[]) => {
  kept.delete(key);
  kept.set(key, candles);
  if (kept.size > KEPT_CHARTS) kept.delete(kept.keys().next().value!);
};
const keptFor = (key: string, seconds: number): Candle[] => {
  const candles = kept.get(key) ?? [];
  const last = candles[candles.length - 1];
  return last && Date.now() / 1000 - last.time < KEPT_WITHIN * seconds ? candles : [];
};

interface LiveState {
  key: string;
  candles: Candle[];
  error: PriceError | null;
}

/** Candles that keep up with the market while the page is in view. None without a market. */
export const useLivePrices = (market: Market | null, timeframe: Timeframe) => {
  const key = market ? `${market.id}-${timeframe.id}` : '';
  const [state, setState] = useState<LiveState>({ key, candles: [], error: null });
  const [attempt, setAttempt] = useState(0);
  const older = useRef<() => void>(() => {});

  useEffect(() => {
    if (!market) return;
    let isStopped = false;
    let isRunning = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let nextAt = 0;
    let candles = keptFor(key, timeframe.seconds);
    let isFresh = false;
    let isLoadingOlder = false;
    let hasOlder = true;

    const show = (next: Candle[]) => {
      candles = next;
      keep(key, next);
      setState(old => (old.key === key && old.candles === next && !old.error ? old : { key, candles: next, error: null }));
    };

    const run = async () => {
      clearTimeout(timer);
      if (isStopped || isRunning || document.visibilityState === 'hidden') return; // continues once the page is back in view
      isRunning = true;
      let wait = WAIT_MS[market.source] * Math.ceil(following / FULL_SPEED);
      try {
        const fresh = await loadLatest(market, timeframe, candles[candles.length - 1]?.time);
        if (isStopped) return;
        if (candles.length === 0 && fresh.length < 5) throw new PriceError('There are not enough prices for this candle size yet. Try a shorter one.');
        isFresh = true;
        show(mergeCandles(candles, fresh));
      } catch (e) {
        if (isStopped) return;
        const error = e instanceof PriceError ? e : new PriceError('Could not read live prices. Trying again.');
        const shown = isFresh ? candles : [];
        setState({ key, candles: shown, error });
        if (error.needsKey) return;
        wait = Math.max(wait, RETRY_MS);
      } finally {
        isRunning = false;
      }
      nextAt = Date.now() + wait;
      timer = setTimeout(run, wait);
    };

    older.current = async () => {
      if (isLoadingOlder || !hasOlder || !isFresh || candles.length >= MOST_CANDLES) return;
      isLoadingOlder = true;
      try {
        let end = candles[0].time;
        let found: Candle[] = [];
        for (let tries = 0; tries < OLDER_TRIES && found.length === 0; tries++) {
          found = await loadBefore(market, timeframe, end);
          end -= reachOf(timeframe);
        }
        if (isStopped) return;
        if (found.length === 0) hasOlder = false;
        else show([...found.filter(c => c.time < candles[0].time), ...candles]);
      } catch (e) {
        console.error('Could not load older prices', e);
        await new Promise(resolve => setTimeout(resolve, RETRY_MS)); // before a further scroll asks again
      } finally {
        isLoadingOlder = false;
      }
    };

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      timer = setTimeout(run, Math.max(0, nextAt - Date.now()));
    };
    following++;
    void run();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      isStopped = true;
      following--;
      older.current = () => {};
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [key, attempt]);

  const isCurrent = state.key === key;
  const candles = isCurrent ? state.candles : [];
  const error = isCurrent ? state.error : null;
  // The effect that loads the prices uses the same ones, so new prices continue the chart that is already shown
  const old = useRef<{ key: string; candles: Candle[] }>({ key: '', candles: [] });
  if (old.current.key !== key) old.current = { key, candles: keptFor(key, timeframe.seconds) };
  return {
    /** Changes with the market and timeframe that the candles belong to */
    key,
    /** Up to date, so trades can be placed and followed on them */
    candles,
    /** For the chart alone: what was seen earlier, until the first new prices arrive */
    drawn: candles.length > 0 || error ? candles : old.current.candles,
    error,
    retry: () => setAttempt(n => n + 1),
    /** Loads what came before the oldest candle */
    loadOlder: useCallback(() => older.current(), []),
  };
};
