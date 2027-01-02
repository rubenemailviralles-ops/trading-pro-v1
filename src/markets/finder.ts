import { useEffect, useSyncExternalStore } from 'react';
import { addMarkets, isNewMarket, knownMarkets, Market, setListings } from '../replay/markets';
import { ListedRow, LongLists, forexMarket, readExchange, tickerMarket } from './listings';
import { isListings, readStoredLists, saveStoredLists } from './stored';

const FILES = 'https://raw.githubusercontent.com/rubenemailviralles-ops/trading-pro-v1/market-lists';
const BINANCE = 'https://data-api.binance.vision/api/v3';
const ANNOUNCED_KEY = 'markets_announced';
const LISTS_EVERY = 6 * 3600_000;
const LOOK_EVERY = 30 * 60_000;
const ANNOUNCE_DAYS = 7;
const DAY = 86_400_000;

let version = 0;
const listeners = new Set<() => void>();
const changed = () => { version++; listeners.forEach(notify => notify()); };
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};
/** Draws again when markets were found or removed. */
export const useMarketLists = () => useSyncExternalStore(subscribe, () => version);

const getJson = async (url: string) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};

const downloadLists = async () => {
  const listings = await getJson(`${FILES}/listings.json`);
  if (!isListings(listings)) throw new Error('The market lists are damaged');
  const stored = readStoredLists();
  if (stored.listings && stored.listings.updatedAt >= listings.updatedAt) return;
  const listed = new Set(listings.binance.map(([base]) => base));
  const lists = { ...stored, listings, found: stored.found.filter(([base]) => !listed.has(base)) };
  saveStoredLists(lists);
  setListings(lists);
  changed();
};

/** Asks Binance itself, so that a coin can be charted minutes after it starts to trade. */
const lookOnBinance = async () => {
  const info = await getJson(`${BINANCE}/exchangeInfo?permissions=SPOT&showPermissionSets=false&symbolStatus=TRADING`);
  const traded = readExchange(info);
  if (traded.length < 100) throw new Error('Binance sent hardly any markets');
  const stored = readStoredLists();
  const symbols = new Set(knownMarkets().map(m => m.symbol));
  const unknown = traded.filter(t => !symbols.has(`${t.base}USDT`));
  const memes = new Set(stored.listings?.memes);
  const found: ListedRow[] = [];
  for (const { base, digits, isToken } of unknown) {
    const candles = await getJson(`${BINANCE}/klines?symbol=${encodeURIComponent(base)}USDT&interval=1d&startTime=0&limit=1`).catch(() => null);
    if (!candles?.[0]) continue; // not trading yet, so it is found next time
    const since = new Date(candles[0][0]).toISOString().slice(0, 10);
    found.push([base, isToken ? base.slice(0, -1) : base, digits, since, isToken ? 'stocks' : memes.has(base) ? 'memes' : 'crypto']);
  }
  const lists = { ...stored, found: [...stored.found, ...found] };
  if (found.length > 0) saveStoredLists(lists);
  setListings(lists, new Set(info.symbols.map((s: { symbol: string }) => s.symbol)));
  changed();
};

/** Keeps a market that was chosen from the long lists. */
export const keepMarket = (market: Market) => {
  if (knownMarkets().some(m => m.id === market.id)) return;
  const stored = readStoredLists();
  saveStoredLists({ ...stored, kept: [...stored.kept.filter(m => m.id !== market.id), market].slice(-200) });
  addMarkets([market]);
  changed();
};

const readAnnounced = (): string[] => {
  try {
    const ids = JSON.parse(localStorage.getItem(ANNOUNCED_KEY) ?? '[]');
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
};

/** Markets of the last days that the user was not told about yet. Each is given once. */
export const takeUnannounced = (now = Date.now()): Market[] => {
  const recent = knownMarkets().filter(m => isNewMarket(m, now, ANNOUNCE_DAYS));
  const announced = new Set(readAnnounced());
  const fresh = recent.filter(m => !announced.has(m.id));
  if (fresh.length > 0) {
    try { localStorage.setItem(ANNOUNCED_KEY, JSON.stringify(recent.map(m => m.id))); } catch { return []; }
  }
  return fresh;
};

/** Looks for new markets now and then while the app is in view. */
export const useMarketFinder = (onFound: (markets: Market[]) => void) => {
  useEffect(() => {
    let listsAt = 0, lookedAt = 0, isLooking = false;
    const look = async () => {
      const now = Date.now();
      if (isLooking || document.visibilityState === 'hidden' || (now - listsAt < LISTS_EVERY && now - lookedAt < LOOK_EVERY)) return;
      isLooking = true;
      // The lists first, as they know the names and kinds. Without them the app still finds new ones itself.
      if (now - listsAt >= LISTS_EVERY) await downloadLists().then(() => { listsAt = now; }, e => { listsAt = now - LISTS_EVERY + LOOK_EVERY; console.warn('Could not download the market lists', e); });
      await lookOnBinance().catch(e => console.warn('Could not look for new markets', e));
      lookedAt = now;
      isLooking = false;
      const fresh = takeUnannounced();
      if (fresh.length > 0) onFound(fresh);
    };
    void look();
    const timer = setInterval(() => void look(), 60_000);
    const onVisible = () => void look();
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
};

let long: Promise<Market[]> | null = null;
/** Every share, fund and currency pair of Twelve Data, which is too much to keep on the device. */
export const loadLongLists = (): Promise<Market[]> => (long ??= getJson(`${FILES}/long-lists.json`).then((file: LongLists) => {
  if (file?.version !== 1) throw new Error('The long lists are damaged');
  return [...file.forex.map(forexMarket), ...file.stocks.map(row => tickerMarket('stocks', row)), ...file.funds.map(row => tickerMarket('funds', row))];
}).catch(e => { long = null; throw e; }));
