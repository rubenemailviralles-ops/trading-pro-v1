import { useEffect, useState } from 'react';
import type { Candle } from '../replay/engine';
import type { Market, Timeframe } from '../replay/markets';
import { loadLatest, PriceError } from '../replay/prices';

export interface PriceJob {
  key: string;
  market: Market;
  timeframe: Timeframe;
  since?: number;
}
export interface Loaded { candles?: Candle[]; problem?: string }

/** The free Twelve Data plan allows 8 requests a minute, and the live chart needs some of them. */
const MOST_LIMITED = 5;
const KEEP_MS = { binance: 55_000, twelvedata: 600_000 };
const REFRESH_MS = 60_000;
const asked = new Map<string, { at: number; answer: Promise<Loaded> }>();

const ask = ({ key, market, timeframe, since }: PriceJob): Promise<Loaded> => {
  const known = asked.get(key);
  if (known && Date.now() - known.at < KEEP_MS[market.source]) return known.answer;
  const answer = loadLatest(market, timeframe, since).then(
    (candles): Loaded => (candles.length > 0 ? { candles } : { problem: 'No prices right now.' }),
    (e): Loaded => {
      if (!(e instanceof PriceError)) console.error('Could not load prices for the morning page', e);
      if (e instanceof PriceError && e.needsKey) asked.delete(key); // it works as soon as there is a key
      return { problem: e instanceof PriceError ? e.message : 'Prices could not be loaded.' };
    },
  );
  asked.set(key, { at: Date.now(), answer });
  return answer;
};

/** Candles for each job by its key, asked for again each minute while the page is in view. */
export const useMorningPrices = (jobs: PriceJob[]): Record<string, Loaded> => {
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const keys = jobs.map(j => j.key).join(' ');
  useEffect(() => {
    let isGone = false;
    const limited = jobs.filter(j => j.market.source === 'twelvedata');
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      jobs.forEach(job => {
        const answer = limited.indexOf(job) >= MOST_LIMITED ? Promise.resolve<Loaded>({ problem: 'Open its chart to see the price.' }) : ask(job);
        void answer.then(result => {
          // A failed refresh keeps the last price
          if (!isGone) setLoaded(all => (result.problem && all[job.key]?.candles ? all : { ...all, [job.key]: result }));
        });
      });
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => { isGone = true; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [keys]);
  return loaded;
};
