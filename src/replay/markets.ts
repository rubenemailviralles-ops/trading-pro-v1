import bundled from '../markets/bundled-listings.json';
import { binanceMarket, type Listings, marketFromId, tickerMarket } from '../markets/listings';
import { readStoredLists, type StoredLists } from '../markets/stored';

export type Source = 'binance' | 'twelvedata';

export type Category = 'crypto' | 'memes' | 'forex' | 'commodities' | 'indices' | 'stocks' | 'funds';

export const CATEGORIES: { id: Category; name: string }[] = [
  { id: 'crypto', name: 'Crypto' },
  { id: 'memes', name: 'Meme coins' },
  { id: 'forex', name: 'Forex' },
  { id: 'commodities', name: 'Commodities' },
  { id: 'indices', name: 'Indices' },
  { id: 'stocks', name: 'Stocks' },
  { id: 'funds', name: 'Funds' },
];

export interface Market {
  id: string; // kept in saved charts and settings, so it never changes
  category: Category;
  pair: string; // as written in the trade log
  name: string;
  source: Source;
  symbol: string; // the source's own name for it
  digits: number; // decimals shown
  since: string; // first day offered for replay
  note?: string;
}

const TOKEN_NOTE = 'Prices come from a token on Binance that is backed by the real share. It follows the share closely, but also trades at night and at weekends, and only goes back to 2026.';
const INDEX_NOTE = 'This is a fund that follows the index, so it moves with it but its price is a different number.';
const COMMODITY_NOTE = 'This is a fund that follows the market, so it moves with it but its price is a different number.';

type Row = readonly [pair: string, name: string, digits: number, since: string];
const crypto = ([base, name, digits, since]: Row): Market =>
  ({ id: base.toLowerCase(), category: /^(DOGE|SHIB|PEPE|TRUMP)$/.test(base) ? 'memes' : 'crypto', pair: `${base}/USD`, name, source: 'binance', symbol: `${base}USDT`, digits, since });
const forex = ([pair, name, digits]: readonly [string, string, number]): Market =>
  ({ id: pair.replace('/', '').toLowerCase(), category: 'forex', pair, name, source: 'twelvedata', symbol: pair, digits, since: '2021-01-01' });
/** A share or fund that Binance has as a token, named after the share with a B behind it. */
const token = (category: Category, note: string) => ([ticker, name, since]: readonly [string, string, string]): Market =>
  ({ id: ticker.toLowerCase(), category, pair: ticker, name, source: 'binance', symbol: `${ticker}BUSDT`, digits: 2, since, note });
const fund = (category: Category, note: string) => ([ticker, name]: readonly [string, string]): Market =>
  ({ id: ticker.toLowerCase(), category, pair: ticker, name, source: 'twelvedata', symbol: ticker, digits: 2, since: '2021-01-01', note });

/** The best known markets. The app knows many more: see knownMarkets. */
export const MARKETS: Market[] = [
  ...([
    ['BTC', 'Bitcoin', 2, '2018-01-01'], ['ETH', 'Ethereum', 2, '2018-01-01'], ['SOL', 'Solana', 2, '2020-10-01'], ['XRP', 'XRP', 4, '2018-07-01'],
    ['BNB', 'BNB', 2, '2018-01-01'], ['DOGE', 'Dogecoin', 5, '2019-08-01'], ['ADA', 'Cardano', 4, '2018-05-01'], ['TRX', 'Tron', 4, '2018-07-01'],
    ['LINK', 'Chainlink', 3, '2019-02-01'], ['LTC', 'Litecoin', 2, '2018-01-01'], ['BCH', 'Bitcoin Cash', 2, '2019-12-01'], ['AVAX', 'Avalanche', 3, '2020-10-01'],
    ['DOT', 'Polkadot', 3, '2020-09-01'], ['SUI', 'Sui', 4, '2023-06-01'], ['NEAR', 'Near', 3, '2020-11-01'], ['XLM', 'Stellar', 4, '2018-07-01'],
    ['HBAR', 'Hedera', 5, '2019-10-01'], ['UNI', 'Uniswap', 3, '2020-10-01'], ['AAVE', 'Aave', 2, '2020-11-01'], ['ZEC', 'Zcash', 2, '2019-04-01'],
    ['HYPE', 'Hyperliquid', 2, '2026-09-25'], ['TAO', 'Bittensor', 2, '2024-05-01'], ['ATOM', 'Cosmos', 3, '2019-05-01'], ['ARB', 'Arbitrum', 4, '2023-04-01'],
    ['ENA', 'Ethena', 4, '2024-05-01'], ['ONDO', 'Ondo', 4, '2025-05-01'], ['WLD', 'Worldcoin', 4, '2023-08-01'], ['PEPE', 'Pepe', 8, '2023-06-01'],
    ['SHIB', 'Shiba Inu', 8, '2021-06-01'], ['TRUMP', 'Official Trump', 3, '2025-02-01'],
  ] as const).map(crypto),

  { id: 'eurusdt', category: 'forex', pair: 'EUR/USD', name: 'Euro, on Binance', source: 'binance', symbol: 'EURUSDT', digits: 4, since: '2020-03-01', note: 'This is the euro against a digital dollar on Binance. It follows EUR/USD closely but also trades at weekends.' },
  ...([
    ['EUR/USD', 'Euro', 5], ['GBP/USD', 'Pound', 5], ['USD/JPY', 'Yen', 3], ['AUD/USD', 'Aussie', 5],
    ['USD/CAD', 'Loonie', 5], ['USD/CHF', 'Franc', 5], ['NZD/USD', 'Kiwi', 5], ['EUR/GBP', 'Euro and pound', 5],
    ['EUR/JPY', 'Euro and yen', 3], ['GBP/JPY', 'Pound and yen', 3], ['EUR/CHF', 'Euro and franc', 5], ['EUR/AUD', 'Euro and Aussie', 5],
    ['EUR/CAD', 'Euro and loonie', 5], ['EUR/NZD', 'Euro and kiwi', 5], ['GBP/CHF', 'Pound and franc', 5], ['GBP/AUD', 'Pound and Aussie', 5],
    ['GBP/CAD', 'Pound and loonie', 5], ['AUD/JPY', 'Aussie and yen', 3], ['CAD/JPY', 'Loonie and yen', 3], ['CHF/JPY', 'Franc and yen', 3],
    ['NZD/JPY', 'Kiwi and yen', 3], ['AUD/NZD', 'Aussie and kiwi', 5], ['USD/ZAR', 'Rand', 4], ['EUR/ZAR', 'Euro and rand', 4],
    ['GBP/ZAR', 'Pound and rand', 4], ['USD/MXN', 'Mexican peso', 4], ['USD/TRY', 'Turkish lira', 4], ['USD/CNH', 'Chinese yuan', 4],
    ['USD/SEK', 'Swedish krona', 4], ['USD/NOK', 'Norwegian krone', 4], ['USD/SGD', 'Singapore dollar', 5],
  ] as const).map(forex),

  { id: 'gold', category: 'commodities', pair: 'XAU/USD', name: 'Gold', source: 'binance', symbol: 'PAXGUSDT', digits: 2, since: '2020-10-01', note: 'Gold uses PAX Gold, a coin backed by one ounce of gold. It follows the gold price closely but also trades at weekends.' },
  ...([
    ['SLV', 'Silver'], ['PPLT', 'Platinum'], ['CPER', 'Copper'], ['USO', 'US oil'], ['BNO', 'Brent oil'], ['UNG', 'Natural gas'],
    ['CORN', 'Corn'], ['WEAT', 'Wheat'], ['SOYB', 'Soybeans'],
  ] as const).map(fund('commodities', COMMODITY_NOTE)),

  ...([
    ['SPY', 'S&P 500', '2026-07-08'], ['QQQ', 'Nasdaq 100', '2026-07-01'], ['IWM', 'Russell 2000, small US firms', '2026-11-19'],
    ['EWJ', 'Japan', '2026-11-19'], ['EWY', 'South Korea', '2026-06-24'], ['EWZ', 'Brazil', '2026-11-19'],
  ] as const).map(token('indices', `${INDEX_NOTE} ${TOKEN_NOTE}`)),
  ...([
    ['DIA', 'Dow Jones 30'], ['VGK', 'Europe'], ['EWG', 'Germany'], ['EWU', 'United Kingdom'], ['FXI', 'China'], ['INDA', 'India'], ['EZA', 'South Africa'],
  ] as const).map(fund('indices', INDEX_NOTE)),

  ...([
    ['AAPL', 'Apple', '2026-07-30'], ['NVDA', 'Nvidia', '2026-06-12'], ['TSLA', 'Tesla', '2026-06-12'], ['MSFT', 'Microsoft', '2026-07-01'],
    ['AMZN', 'Amazon', '2026-07-30'], ['GOOGL', 'Google', '2026-07-08'], ['META', 'Meta', '2026-07-01'], ['AMD', 'AMD', '2026-06-24'],
    ['NFLX', 'Netflix', '2026-08-06'], ['PLTR', 'Palantir', '2026-07-01'], ['COIN', 'Coinbase', '2026-07-08'], ['MSTR', 'Strategy', '2026-06-24'],
    ['SPCX', 'SpaceX', '2026-06-13'], ['AVGO', 'Broadcom', '2026-07-16'], ['TSM', 'TSMC', '2026-07-16'], ['INTC', 'Intel', '2026-06-24'],
    ['ORCL', 'Oracle', '2026-07-23'], ['HOOD', 'Robinhood', '2026-07-16'], ['CRCL', 'Circle', '2026-06-12'], ['BABA', 'Alibaba', '2026-07-16'],
    ['JPM', 'JPMorgan', '2026-10-08'], ['LLY', 'Eli Lilly', '2026-10-08'], ['GME', 'GameStop', '2026-08-13'],
  ] as const).map(token('stocks', TOKEN_NOTE)),
];

const DAY = 86_400_000;
const CHOSEN = new Set(MARKETS.map(m => `${m.source}:${m.symbol}`));
let byId = new Map<string, Market>();
let known: Market[] = [];
/** What Binance trades right now, once it was asked */
let tradedNow: Set<string> | null = null;

const publish = (markets: Market[]) => {
  byId = new Map(markets.map(m => [m.id, m]));
  known = [...byId.values()];
};

/** Takes over the newest lists. Markets that are gone stay known, as old trades and charts refer to them. */
export const setListings = ({ listings, found, kept }: StoredLists, traded?: Set<string>) => {
  tradedNow = traded ?? tradedNow;
  const included = bundled as unknown as Listings;
  const newest = listings && listings.updatedAt > included.updatedAt ? listings : included;
  const rows = new Map([...newest.binance, ...found, ...included.binance].reverse().map(row => [row[0], row]));
  publish([
    ...MARKETS,
    ...[...rows.values()].reverse().map(binanceMarket).filter(m => !CHOSEN.has(`binance:${m.symbol}`)),
    ...newest.newShares.map(row => tickerMarket('stocks', row)),
    ...kept,
  ]);
};
setListings(readStoredLists());

/** Every market the app has the details of: all of Binance, and those the user chose from the long lists. */
export const knownMarkets = (): readonly Market[] => known;
export const addMarkets = (markets: Market[]) => publish([...known, ...markets]);
/** Whether a market can still be charted, as far as the app knows. */
export const isOffered = (market: Market) => market.source !== 'binance' || tradedNow === null || tradedNow.has(market.symbol);
export const isNewMarket = (market: Market, now = Date.now(), days = 30) => now - Date.parse(market.since) < days * DAY;
export const isCoin = (market: Market) => market.category === 'crypto' || market.category === 'memes';
export const isChosen = (market: Market) => CHOSEN.has(`${market.source}:${market.symbol}`);

const lookUp = (id: string) => byId.get(id) ?? marketFromId(id);
export const isMarketId = (id: unknown): id is string => typeof id === 'string' && lookUp(id) !== undefined;
export const findMarket = (id: string): Market => lookUp(id) ?? MARKETS[0];

export interface Timeframe {
  id: string;
  label: string;
  seconds: number;
}

/** Each size fits a whole number of times in every longer one, as longer candles are put together from shorter ones. */
export const TIMEFRAMES: Timeframe[] = [
  { id: '1s', label: '1s', seconds: 1 },
  { id: '5s', label: '5s', seconds: 5 },
  { id: '15s', label: '15s', seconds: 15 },
  { id: '30s', label: '30s', seconds: 30 },
  { id: '1m', label: '1m', seconds: 60 },
  { id: '5m', label: '5m', seconds: 300 },
  { id: '15m', label: '15m', seconds: 900 },
  { id: '30m', label: '30m', seconds: 1800 },
  { id: '1h', label: '1h', seconds: 3600 },
  { id: '4h', label: '4h', seconds: 14400 },
  { id: '1d', label: '1D', seconds: 86400 },
];

/** The name of a candle size. Rules can also look at weekly candles, which no chart is loaded in. */
export const sizeLabel = (seconds: number): string | undefined => (seconds === 7 * 86400 ? '1W' : TIMEFRAMES.find(t => t.seconds === seconds)?.label);

const USUAL = TIMEFRAMES.find(t => t.id === '15m')!;
export const MINUTE = TIMEFRAMES.find(t => t.id === '1m')!;
export const findTimeframe = (id: string) => TIMEFRAMES.find(t => t.id === id) ?? USUAL;

/** Only Binance gives prices of every second for free. The others start at one minute. */
export const hasSeconds = (market: Pick<Market, 'source'>) => market.source === 'binance';
const FROM_MINUTES = TIMEFRAMES.filter(t => t.seconds >= 60);
/** The candle sizes that a market can be shown in. */
export const timeframesOf = (market: Pick<Market, 'source'>): Timeframe[] => (hasSeconds(market) ? TIMEFRAMES : FROM_MINUTES);
/** This candle size, or the shortest one that the market has prices for. */
export const fitTimeframe = (market: Pick<Market, 'source'>, timeframe: Timeframe): Timeframe => (timeframe.seconds >= 60 || hasSeconds(market) ? timeframe : MINUTE);
/** Pictures, alerts and stops that follow candles are checked now and then, so they use candles of a minute or longer. */
export const atLeastMinute = (timeframe: Timeframe): Timeframe => (timeframe.seconds < 60 ? MINUTE : timeframe);

/** The candle size as Pine Script writes it: minutes, seconds with an S, or 1D. */
export const pineSize = (seconds: number): string => (seconds >= 86400 ? '1D' : seconds < 60 ? `${seconds}S` : String(seconds / 60));

/**
 * The candles that a replay runs on to show `wanted` ones: short enough to close trades at the right price, but not so
 * short that every step takes hundreds of them.
 */
export const baseFor = (wanted: Timeframe, current: Timeframe): Timeframe => {
  if (current.seconds >= wanted.seconds) return wanted;
  if (wanted.seconds / current.seconds <= 48) return current;
  return TIMEFRAMES.find(t => wanted.seconds / t.seconds <= 48) ?? wanted;
};
