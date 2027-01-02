import { useEffect, useState } from 'react';

// When candles close. Device clocks can be seconds off, so the time comes from the exchange that the prices come from.

const SYNC_MS = 10 * 60_000;
const MOST_LAG_MS = 2000; // a slower answer says too little about the time
let offset = 0;
let syncedAt = -Infinity;

/** Now in milliseconds, by the exchange's clock once it is known. */
export const exchangeNow = () => Date.now() + offset;

/** Asks the exchange for its time, at most once every ten minutes. Without an answer the device's clock stays in use. */
export async function syncClock(): Promise<void> {
  if (performance.now() - syncedAt < SYNC_MS) return;
  syncedAt = performance.now();
  try {
    const sentAt = Date.now();
    const response = await fetch('https://data-api.binance.vision/api/v3/time', { signal: AbortSignal.timeout(5000) });
    const { serverTime } = await response.json() as { serverTime?: number };
    const lag = Date.now() - sentAt;
    if (typeof serverTime === 'number' && lag >= 0 && lag < MOST_LAG_MS) offset = serverTime - (sentAt + lag / 2);
  } catch {
    syncedAt = performance.now() - SYNC_MS + 60_000; // tried again in a minute
  }
}

/**
 * When the candle that is forming closes, in seconds, or null while the market is closed. Some prices come once a
 * minute, so the newest candle can be the one before it.
 */
export const closeOf = (lastOpened: number, seconds: number, now = exchangeNow() / 1000): number | null => {
  const closes = lastOpened + seconds;
  if (now < closes) return closes;
  return now < closes + seconds ? closes + seconds : null;
};

/** Writes a time left as 4:05, or 1:04:05 from an hour on. */
export const timeLeftText = (left: number): string => {
  const whole = Math.max(0, Math.ceil(left));
  const pad = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(whole / 3600);
  return `${hours > 0 ? `${hours}:${pad(Math.floor(whole / 60) % 60)}` : pad(Math.floor(whole / 60))}:${pad(whole % 60)}`;
};

/** The time left until a moment in seconds, kept up to date. Changes right as each second passes. */
export const useCountdown = (until: number | null): string | null => {
  const [, tick] = useState(0);
  useEffect(() => {
    if (until === null) return;
    void syncClock();
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      tick(n => n + 1);
      timer = setTimeout(next, 1000 - (exchangeNow() % 1000) + 5);
    };
    timer = setTimeout(next, 1000 - (exchangeNow() % 1000) + 5);
    return () => clearTimeout(timer);
  }, [until]);
  return until === null ? null : timeLeftText(until - exchangeNow() / 1000);
};

/** The time left on the candle that is forming, or null while the market is closed. */
export const useTimeLeft = (lastOpened: number, seconds: number): string | null => {
  const until = seconds < 15 ? null : closeOf(lastOpened, seconds); // shorter ones are gone before anyone has read it
  return useCountdown(until);
};
