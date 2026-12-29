import { useEffect, useState } from 'react';
import { Candle } from './engine';
import { mergeCandles } from './live';
import { Market, Timeframe } from './markets';
import { loadLatest, PriceError } from './prices';

// The free Twelve Data plan allows 800 requests a day, so forex is read once a minute
const WAIT_MS = { binance: 1000, twelvedata: 60_000 };
const RETRY_MS = 10_000;

interface LiveState {
  key: string;
  candles: Candle[];
  error: PriceError | null;
}

/** Candles that keep up with the market while the page is in view. */
export const useLivePrices = (market: Market, timeframe: Timeframe) => {
  const key = `${market.id}-${timeframe.id}`;
  const [state, setState] = useState<LiveState>({ key, candles: [], error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isStopped = false;
    let isRunning = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let nextAt = 0;
    let candles: Candle[] = [];

    const run = async () => {
      clearTimeout(timer);
      if (isStopped || isRunning || document.visibilityState === 'hidden') return; // continues once the page is back in view
      isRunning = true;
      let wait = WAIT_MS[market.source];
      try {
        const fresh = await loadLatest(market, timeframe, candles[candles.length - 1]?.time);
        if (isStopped) return;
        if (candles.length === 0 && fresh.length < 20) throw new PriceError('There are not enough prices for this market yet. Try another one.');
        candles = mergeCandles(candles, fresh);
        const next = candles;
        setState(old => (old.key === key && old.candles === next && !old.error ? old : { key, candles: next, error: null }));
      } catch (e) {
        if (isStopped) return;
        const error = e instanceof PriceError ? e : new PriceError('Could not read live prices. Trying again.');
        const shown = candles;
        setState({ key, candles: shown, error });
        if (error.needsKey) return;
        wait = Math.max(wait, RETRY_MS);
      } finally {
        isRunning = false;
      }
      nextAt = Date.now() + wait;
      timer = setTimeout(run, wait);
    };

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      timer = setTimeout(run, Math.max(0, nextAt - Date.now()));
    };
    void run();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      isStopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [key, attempt]);

  const isCurrent = state.key === key;
  return {
    /** Changes with the market and timeframe that the candles belong to */
    key,
    candles: isCurrent ? state.candles : [],
    error: isCurrent ? state.error : null,
    retry: () => setAttempt(n => n + 1),
  };
};
