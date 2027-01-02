import { type Candle, groupCandles } from './engine';
import { findTimeframe, hasSeconds, type Market, type Timeframe } from './markets';

const KEY_SETTING = 'twelvedata_api_key';
const CHUNK = 1000; // candles per request, the most Binance sends at once

// The key stays in this browser. It is left out of backups, which people share.
export const readPriceKey = () => localStorage.getItem(KEY_SETTING) ?? '';
export const savePriceKey = (key: string) => {
  if (key) localStorage.setItem(KEY_SETTING, key);
  else localStorage.removeItem(KEY_SETTING);
};

export class PriceError extends Error {
  constructor(message: string, readonly needsKey = false, readonly kind?: 'limit' | 'offline') {
    super(message);
  }
}

const fetchJson = async (url: string, source: string): Promise<{ status: number; body: any }> => {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new PriceError(`Could not reach ${source} for prices. Check your connection and try again.`, false, 'offline');
  }
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
};

const binancePage = async (market: Market, timeframe: Timeframe, from?: number, to?: number): Promise<Candle[]> => {
  const query = new URLSearchParams({ symbol: market.symbol, interval: timeframe.id, limit: String(CHUNK) });
  if (from !== undefined) query.set('startTime', String(from * 1000));
  if (to !== undefined) query.set('endTime', String(to * 1000 - 1));
  const { status, body } = await fetchJson(`https://data-api.binance.vision/api/v3/klines?${query}`, 'Binance');
  if (status === 429 || status === 418) throw new PriceError('Binance is limiting requests. Wait a minute and try again.', false, 'limit');
  if (!Array.isArray(body)) throw new PriceError('Binance did not send prices for this market. Try another one.');
  return body.map(([time, open, high, low, close, volume, , , , bought]) => ({
    time: time / 1000, open: Number(open), high: Number(high), low: Number(low), close: Number(close), volume: Number(volume), ...(bought === undefined ? {} : { bought: Number(bought) }),
  }));
};

const SECOND = findTimeframe('1s');
const PAGES_AT_ONCE = 6;
/** Binance has candles of one second and of one minute, and nothing in between. Those are put together here. */
const isMadeHere = ({ seconds }: Timeframe) => seconds > 1 && seconds < 60;
/** Candles per chunk. Those that are made here take many requests, so a chunk of longer ones is smaller. */
const chunkOf = (timeframe: Timeframe) => (isMadeHere(timeframe) && timeframe.seconds > 5 ? 500 : CHUNK);

const fromBinance = async (market: Market, timeframe: Timeframe, from?: number, to?: number): Promise<Candle[]> => {
  if (!isMadeHere(timeframe)) return binancePage(market, timeframe, from, to);
  const { seconds } = timeframe;
  // Whole candles only. Without an end, a minute more, as the clock of this device can be behind.
  const end = Math.ceil((to ?? Date.now() / 1000 + 60) / seconds) * seconds;
  const start = Math.floor((from ?? end - chunkOf(timeframe) * seconds) / seconds) * seconds;
  const starts = Array.from({ length: Math.max(1, Math.ceil((end - start) / CHUNK)) }, (_, i) => start + i * CHUNK);
  const pages: Candle[][] = [];
  let next = 0;
  const work = async () => {
    while (next < starts.length) {
      const i = next++;
      pages[i] = await binancePage(market, SECOND, starts[i], Math.min(starts[i] + CHUNK, end));
    }
  };
  await Promise.all(Array.from({ length: Math.min(PAGES_AT_ONCE, starts.length) }, work));
  return groupCandles(pages.flat(), seconds);
};

const TWELVE_INTERVALS: Record<string, string> = { '1m': '1min', '5m': '5min', '15m': '15min', '30m': '30min', '1h': '1h', '4h': '4h', '1d': '1day' };
const asUtcText = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 19).replace('T', ' ');

const fromTwelveData = async (market: Market, timeframe: Timeframe, from?: number, to?: number): Promise<Candle[]> => {
  const key = readPriceKey();
  if (!key) throw new PriceError('Add your free Twelve Data key to see this market.', true);
  const query = new URLSearchParams({
    symbol: market.symbol, interval: TWELVE_INTERVALS[timeframe.id],
    outputsize: from === undefined ? String(CHUNK) : '5000', timezone: 'UTC', order: 'asc', apikey: key,
  });
  if (from !== undefined) query.set('start_date', asUtcText(from));
  if (to !== undefined) query.set('end_date', asUtcText(to - 1));
  const { status, body } = await fetchJson(`https://api.twelvedata.com/time_series?${query}`, 'Twelve Data');
  const code = body?.code ?? status;
  if (code === 401 || code === 403) throw new PriceError('Twelve Data did not accept your key. Check it and try again.', true);
  if (code === 429) throw new PriceError('You reached the limit of your Twelve Data plan. The free plan allows 8 requests a minute and 800 a day.', false, 'limit');
  // It reports a range without prices, such as a weekend, as a bad request
  if (code === 400 && /no data/i.test(body?.message ?? '')) return [];
  if (!Array.isArray(body?.values)) throw new PriceError('Twelve Data did not send prices for this market. Try another one.');
  return body.values.map((v: Record<string, string>) => ({
    time: Date.parse(`${v.datetime.length > 10 ? v.datetime.replace(' ', 'T') : `${v.datetime}T00:00:00`}Z`) / 1000,
    open: Number(v.open), high: Number(v.high), low: Number(v.low), close: Number(v.close), volume: Number(v.volume ?? 0),
  }));
};

const readPrices = async (market: Market, timeframe: Timeframe, from?: number, to?: number): Promise<Candle[]> => {
  if (timeframe.seconds < 60 && !hasSeconds(market)) throw new PriceError(`There are no free prices of ${market.pair} below one minute. Pick 1m or longer.`);
  return (market.source === 'binance' ? fromBinance : fromTwelveData)(market, timeframe, from, to);
};

/** Finished candles that open from `from` up to but not including `to`, oldest first. */
const fetchRange = async (market: Market, timeframe: Timeframe, from: number, to: number): Promise<Candle[]> => {
  const candles = await readPrices(market, timeframe, from, to);
  const now = Date.now() / 1000;
  return candles.filter(c => c.time >= from && c.time < to && c.time + timeframe.seconds <= now);
};

/** The most candles that one request for a range gets. */
export const CHUNK_OF: Record<Market['source'], number> = { binance: CHUNK, twelvedata: 5000 };
export const loadBetween = fetchRange;

/** The newest candles, or those from `since` on. The last one is still forming while the market is open. */
export const loadLatest = (market: Market, timeframe: Timeframe, since?: number, until?: number): Promise<Candle[]> =>
  readPrices(market, timeframe, since, until);

/** How many seconds of prices loadBefore looks through. */
export const reachOf = (timeframe: Timeframe) => chunkOf(timeframe) * timeframe.seconds;

/** The chunk of candles that ends just before `end`. */
export const loadBefore = (market: Market, timeframe: Timeframe, end: number) =>
  fetchRange(market, timeframe, end - reachOf(timeframe), end);

/** The next chunk of candles from `start`, looking past closed days. Empty once there is nothing newer. */
export const loadAfter = async (market: Market, timeframe: Timeframe, start: number): Promise<Candle[]> => {
  let from = start;
  for (let tries = 0; tries < 4 && from < Date.now() / 1000; tries++) {
    const to = from + reachOf(timeframe);
    const candles = await fetchRange(market, timeframe, from, to);
    if (candles.length > 0) return candles;
    from = to;
  }
  return [];
};

interface LoadedRange { market: string; timeframe: string; from: number; to: number; loadedAt: number; candles: Candle[] }
const recentRanges: LoadedRange[] = [];

/** All finished candles from `from` until now. Kept for ten minutes, so that trying other settings on them is instant. */
export const loadRange = async (market: Market, timeframe: Timeframe, from: number, onProgress?: (share: number) => void): Promise<Candle[]> => {
  const known = recentRanges.find(r => r.market === market.id && r.timeframe === timeframe.id && r.from <= from && Date.now() - r.loadedAt < 600_000);
  if (known) return known.candles.filter(c => c.time >= from);
  const to = Math.floor(Date.now() / 1000);
  const isMade = isMadeHere(timeframe);
  // Six seconds pages at once for candles that are made here, as for the others
  const step = isMade ? PAGES_AT_ONCE * CHUNK : (market.source === 'binance' ? CHUNK : 5000) * timeframe.seconds;
  const starts = Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => from + i * step);
  const chunks: Candle[][] = [];
  let next = 0;
  let done = 0;
  let hasFailed = false;
  const work = async () => {
    while (next < starts.length && !hasFailed) {
      const i = next++;
      try {
        chunks[i] = await fetchRange(market, timeframe, starts[i], Math.min(starts[i] + step, to));
      } catch (e) {
        hasFailed = true;
        throw e;
      }
      onProgress?.(++done / starts.length);
    }
  };
  await Promise.all(Array.from({ length: isMade ? 2 : market.source === 'binance' ? PAGES_AT_ONCE : 1 }, work));
  const candles = chunks.flat();
  recentRanges.unshift({ market: market.id, timeframe: timeframe.id, from, to, loadedAt: Date.now(), candles });
  recentRanges.length = Math.min(recentRanges.length, 3);
  return candles;
};

/** A random moment with enough history before it and enough candles after it to practise on. */
export const randomStart = (market: Market, timeframe: Timeframe, now = Date.now() / 1000): number => {
  const day = 86400;
  const since = Date.parse(market.since) / 1000;
  const third = Math.max((now - since) / 3, 25 * timeframe.seconds); // for markets with little history
  const earliest = since + Math.min(300 * timeframe.seconds, 365 * day, third);
  const latest = now - Math.min(500 * timeframe.seconds, 365 * day, third);
  let start = earliest + Math.random() * Math.max(0, latest - earliest);
  const weekday = new Date(start * 1000).getUTCDay();
  if (weekday === 0) start += day;
  if (weekday === 6) start += start - day < earliest ? 2 * day : -day; // a new market may have no Friday before it
  return Math.floor(start / timeframe.seconds) * timeframe.seconds;
};
