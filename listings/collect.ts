/**
 * Lists every market that the price sources offer and writes the two files that the app downloads:
 *   node listings/collect.ts <folder with the previous files> <folder for the new files>
 * A source that can't be read keeps what it gave before.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ListedRow, type Listings, type LongLists, readExchange, type TickerRow } from '../src/markets/listings.ts';
import { MEMES, NOT_MEMES, SHARE_NAMES } from './byHand.ts';

const DAY = 86_400_000;
const NEW_FOR = 30 * DAY;
const BINANCE = 'https://data-api.binance.vision/api/v3';
const TWELVE = 'https://api.twelvedata.com';

const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const read = async (url: string, attempts = 3): Promise<any> => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'market-lists/1.0' }, signal: AbortSignal.timeout(90_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (e) {
      if (attempt >= attempts) throw e;
      await wait(attempt * 8000);
    }
  }
};
/** What a source gave, or null with a warning in the log. */
const tryTo = async <T>(what: string, work: () => Promise<T>): Promise<T | null> => {
  try {
    return await work();
  } catch (e) {
    console.log(`::warning::${what} could not be read: ${e instanceof Error ? e.message : e}`);
    return null;
  }
};
const before = <T>(folder: string, file: string): T | null => {
  try {
    return JSON.parse(readFileSync(join(folder, file), 'utf8'));
  } catch {
    return null;
  }
};

/** Names and meme labels from Binance's own product page. It is closed to some countries. */
const binanceLabels = async () => {
  const { data } = await read('https://www.binance.com/bapi/asset/v2/public/asset-service/product/get-products?includeEtf=true', 1);
  const names = new Map<string, string>(), memes = new Set<string>();
  for (const { b, an, tags } of data as { b: string; an: string; tags: string[] }[]) {
    names.set(b, an);
    if (tags?.some(t => /^meme$/i.test(t))) memes.add(b);
  }
  if (memes.size < 10) throw new Error('found hardly any meme coins');
  return { names, memes };
};

/** Names and meme coins from CoinGecko. Many coins share a symbol, so each belongs to the biggest coin of that name. */
const geckoLabels = async () => {
  const url = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250';
  const pages = async (extra: string, count: number) => {
    const all: { id: string; symbol: string; name: string; market_cap: number | null }[] = [];
    for (let page = 1; page <= count; page++) {
      all.push(...await read(`${url}${extra}&page=${page}`, 4));
      await wait(7000); // the free service allows few requests a minute
    }
    return all;
  };
  const biggest = new Map<string, { id: string; name: string }>();
  for (const c of await pages('', 6)) if (!biggest.has(c.symbol.toUpperCase())) biggest.set(c.symbol.toUpperCase(), c);
  const memes = new Set<string>();
  for (const c of await pages('&category=meme-token', 3)) {
    const symbol = c.symbol.toUpperCase();
    if (!biggest.has(symbol)) biggest.set(symbol, c);
    if (biggest.get(symbol)!.id === c.id) memes.add(symbol);
  }
  if (memes.size < 50) throw new Error('found hardly any meme coins');
  return { names: new Map([...biggest].map(([symbol, c]) => [symbol, c.name])), memes };
};

const firstDay = async (base: string): Promise<string> => {
  const [[time]] = await read(`${BINANCE}/klines?symbol=${encodeURIComponent(base)}USDT&interval=1d&startTime=0&limit=1`);
  return day(time + DAY); // the first day is rarely a whole one
};

const KINDS = new Set(['Common Stock', 'American Depositary Receipt', 'REIT', 'Depositary Receipt', 'Limited Partnership', 'Trust', undefined]);
interface TwelveTicker { symbol: string; name: string; exchange: string; type?: string; access?: { plan: string } }
const tickers = async (kind: 'stocks' | 'etfs', old: TickerRow[], now: number): Promise<TickerRow[]> => {
  const { data } = await read(`${TWELVE}/${kind}?country=United%20States&show_plan=true`) as { data: TwelveTicker[] };
  const added = new Map(old.map(([ticker, , , since]) => [ticker, since]));
  const rows = new Map<string, TickerRow>();
  // Only what the free plan includes. Shares outside the exchanges come last, as they often cost cents and hardly trade.
  const isOutside = (t: TwelveTicker) => t.exchange === 'OTC';
  for (const t of data.filter(x => x.access?.plan === 'Basic' && x.name && KINDS.has(x.type)).sort((a, b) => Number(isOutside(a)) - Number(isOutside(b)) || a.symbol.localeCompare(b.symbol))) {
    if (rows.has(t.symbol)) continue;
    const since = added.has(t.symbol) ? added.get(t.symbol) : old.length > 0 ? day(now) : undefined;
    rows.set(t.symbol, [t.symbol, t.name.slice(0, 60), isOutside(t) ? 4 : 2, ...(since ? [since] as const : [])]);
  }
  if (rows.size < old.length * 0.8 || rows.size < 1000) throw new Error(`found only ${rows.size}`);
  return [...rows.values()];
};

const [source, target] = process.argv.slice(2);
const now = Date.now();
const oldListings = before<Listings>(source, 'listings.json');
const oldLong = before<LongLists>(source, 'long-lists.json');

const stocks = await tryTo('The list of shares', () => tickers('stocks', oldLong?.stocks ?? [], now)) ?? oldLong?.stocks ?? [];
const funds = await tryTo('The list of funds', () => tickers('etfs', oldLong?.funds ?? [], now)) ?? oldLong?.funds ?? [];
const forex = await tryTo('The list of currencies', async () => {
  const { data } = await read(`${TWELVE}/forex_pairs`) as { data: { symbol: string; currency_group: string; currency_base: string; currency_quote: string }[] };
  const rank = (group: string) => ['Major', 'Minor', 'Exotic', 'Exotic-Cross'].indexOf(group);
  if (data.length < 100) throw new Error(`found only ${data.length}`);
  return data.filter(p => /^[A-Z]{3}\/[A-Z]{3}$/.test(p.symbol)).sort((a, b) => rank(a.currency_group) - rank(b.currency_group) || a.symbol.localeCompare(b.symbol))
    .map((p): [string, string] => [p.symbol, `${p.currency_base} and ${p.currency_quote}`]);
}) ?? oldLong?.forex ?? [];

const labels = (await Promise.all([tryTo('Binance names', binanceLabels), tryTo('CoinGecko', geckoLabels), tryTo('Twelve Data coins', async () => {
  const { data } = await read(`${TWELVE}/cryptocurrencies`) as { data: { symbol: string; currency_base: string }[] };
  return { names: new Map(data.filter(c => c.symbol.endsWith('/USD')).map(c => [c.symbol.slice(0, -4), c.currency_base])), memes: new Set<string>() };
})])).filter(l => l !== null);
const found = [...new Set(labels.flatMap(l => [...l.memes]))];
const memes = [...new Set([...MEMES, ...(found.length > 0 ? found : oldListings?.memes ?? [])])].filter(m => !NOT_MEMES.includes(m)).sort();

const binance = await tryTo('Binance', async (): Promise<ListedRow[]> => {
  const traded = readExchange(await read(`${BINANCE}/exchangeInfo?permissions=SPOT&showPermissionSets=false&symbolStatus=TRADING`));
  const volume = new Map((await read(`${BINANCE}/ticker/24hr?type=MINI`) as { symbol: string; quoteVolume: string }[]).map(t => [t.symbol, Number(t.quoteVolume)]));
  const old = new Map(oldListings?.binance.map(row => [row[0], row]));
  const shareName = new Map(stocks.map(([ticker, name]) => [ticker, name])), fundName = new Map(funds.map(([ticker, name]) => [ticker, name]));
  // Binance allows plenty of these small requests, as long as they do not come all at once
  const unknown = traded.filter(t => !old.has(t.base)).map(t => t.base);
  const firstDays = new Map<string, string>();
  await Promise.all(Array.from({ length: 10 }, async () => { for (let base = unknown.pop(); base; base = unknown.pop()) firstDays.set(base, await firstDay(base)); }));
  const rows: ListedRow[] = [];
  for (const { base, digits, isToken } of traded.sort((a, b) => (volume.get(`${b.base}USDT`) ?? 0) - (volume.get(`${a.base}USDT`) ?? 0))) {
    const known = old.get(base);
    const ticker = base.slice(0, -1);
    const plain = base.replace(/^(1000|1M)(?=[A-Z])/, '');
    const nameOf = (key: string) => labels.map(l => l.names.get(key)).find(Boolean);
    const name = isToken ? SHARE_NAMES[base] ?? shareName.get(ticker) ?? fundName.get(ticker) ?? known?.[1] ?? ticker : nameOf(base) ?? nameOf(plain) ?? known?.[1] ?? base;
    const category = isToken ? (fundName.has(ticker) && !shareName.has(ticker) ? 'funds' : 'stocks') : memes.includes(base) || memes.includes(plain) ? 'memes' : 'crypto';
    rows.push([base, name, digits, known?.[3] ?? firstDays.get(base)!, category]);
  }
  if (rows.length < 200) throw new Error(`found only ${rows.length}`);
  return rows;
}) ?? oldListings?.binance ?? [];

const listings: Listings = { version: 1, updatedAt: now, binance, memes, newShares: stocks.filter(([, , digits, since]) => digits === 2 && since && now - Date.parse(since) < NEW_FOR) };
const long: LongLists = { version: 1, updatedAt: now, stocks, funds, forex };
if (binance.length === 0 || stocks.length === 0) throw new Error('There is nothing to save');
mkdirSync(target, { recursive: true });
writeFileSync(join(target, 'listings.json'), `${JSON.stringify(listings)}\n`);
writeFileSync(join(target, 'long-lists.json'), `${JSON.stringify(long)}\n`);
const count = (category: string) => binance.filter(row => row[4] === category).length;
console.log(`Binance: ${count('crypto')} coins, ${count('memes')} meme coins, ${count('stocks')} shares, ${count('funds')} funds. Twelve Data: ${stocks.length} shares, ${funds.length} funds, ${forex.length} currency pairs.`);
console.log(`Meme coins on Binance: ${binance.filter(row => row[4] === 'memes').map(row => row[0]).join(' ')}`);
console.log(`Without a name: ${binance.filter(row => row[1] === row[0]).map(row => row[0]).join(' ')}`);
