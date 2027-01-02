import { useEffect, useRef, useState } from 'react';
import { findTimeframe } from '../replay/markets';
import { loadLatest } from '../replay/prices';
import { snapshotMarket } from '../snapshots';

const EVERY_MS = { binance: 4000, twelvedata: 60_000 };

/** The latest price of each pair, for the ones this app has prices of. */
export const usePrices = (pairs: string[]): Map<string, number> => {
  const [prices, setPrices] = useState<Map<string, number>>(new Map());
  const key = [...new Set(pairs)].sort().join('|');
  const current = useRef(key);
  current.current = key;
  useEffect(() => {
    if (!key) return;
    let isStopped = false;
    const timers = key.split('|').flatMap(pair => {
      const market = snapshotMarket(pair);
      if (!market) return [];
      const run = async () => {
        if (isStopped || document.visibilityState === 'hidden') return;
        const candles = await loadLatest(market, findTimeframe('1m')).catch(() => []);
        const last = candles[candles.length - 1];
        if (!isStopped && last) setPrices(old => (old.get(pair) === last.close ? old : new Map(old).set(pair, last.close)));
      };
      void run();
      return [setInterval(run, EVERY_MS[market.source])];
    });
    return () => { isStopped = true; timers.forEach(clearInterval); };
  }, [key]);
  return prices;
};
