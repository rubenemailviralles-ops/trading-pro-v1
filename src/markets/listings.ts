import type { Category, Market } from '../replay/markets';

/** What Binance trades against the dollar: its base name there, what people call it, decimals, first full day of prices and kind. */
export type ListedRow = [base: string, name: string, digits: number, since: string, category: Category];
/** A share or fund of Twelve Data. `added` is the day it was first seen, left out for those that were there from the start. */
export type TickerRow = [ticker: string, name: string, digits: number, added?: string];

export interface Listings {
  version: 1;
  updatedAt: number;
  binance: ListedRow[];
  /** Names of meme coins, also of some that Binance does not have yet, so that a new one lands in the right place at once */
  memes: string[];
  /** Shares that were added lately, which are also in the long lists */
  newShares: TickerRow[];
}

/** The long lists, which only the market window needs. */
export interface LongLists {
  version: 1;
  updatedAt: number;
  stocks: TickerRow[];
  funds: TickerRow[];
  forex: [pair: string, name: string][];
}

interface ExchangeInfo {
  symbols: { symbol: string; status: string; baseAsset: string; quoteAsset: string; filters: Record<string, string>[] }[];
}
export interface Traded { base: string; digits: number; isToken: boolean }

const digitsOf = (tick: string) => Math.max(2, (tick.replace(/0+$/, '').split('.')[1] ?? '').length);

/**
 * Coins and share tokens that can be traded now. Digital dollars are left out, as they never move. Binance does not say
 * which is which, but it lets each kind move a different distance from the last price.
 */
export const readExchange = (info: ExchangeInfo): Traded[] => {
  if (!Array.isArray(info?.symbols)) throw new Error('Binance sent no list of markets');
  return info.symbols.filter(s => s.quoteAsset === 'USDT' && s.status === 'TRADING').flatMap((s): Traded[] => {
    const filter = (type: string) => s.filters.find(f => f.filterType === type);
    const band = filter('PERCENT_PRICE_BY_SIDE');
    const [up, down] = [Number(band?.askMultiplierUp ?? 2), Number(band?.bidMultiplierDown ?? 0.5)];
    if (up <= 1.1 && down >= 0.9) return [];
    const isCalm = up <= 1.2 && down >= 0.8;
    const isToken = isCalm && /^[A-Z]{2,}B$/.test(s.baseAsset);
    // Other calm ones are currencies and gold, which the app has already
    if (isCalm && !isToken) return [];
    return [{ base: s.baseAsset, digits: digitsOf(filter('PRICE_FILTER')?.tickSize ?? '0.01'), isToken }];
  });
};

const SHARE_NOTE = 'Prices come from a token on Binance that is backed by the real share. It follows the share closely, but also trades at night and at weekends, and only goes back to 2026.';
const isToken = (category: Category) => category === 'stocks' || category === 'funds' || category === 'indices';

/** Ids are used in web addresses and by the Android app, so they keep to plain letters. */
const plainId = (text: string) => text.replace(/[^A-Za-z0-9]/g, c => `_${c.charCodeAt(0).toString(16)}_`);
const readId = (id: string) => id.replace(/_([0-9a-f]+)_/g, (_, code) => String.fromCharCode(parseInt(code, 16)));

export const binanceMarket = ([base, name, digits, since, category]: ListedRow): Market => ({
  id: `bn-${plainId(base)}`, category, pair: isToken(category) ? base.replace(/B$/, '') : `${base}/USD`, name, source: 'binance', symbol: `${base}USDT`, digits, since,
  ...(isToken(category) ? { note: SHARE_NOTE } : {}),
});

const TWELVE_SINCE = '2021-01-01';
export const tickerMarket = (category: 'stocks' | 'funds', [ticker, name, digits, added]: TickerRow): Market => ({
  id: `td-${category}-${plainId(ticker)}`, category, pair: ticker, name, source: 'twelvedata', symbol: ticker, digits, since: added ?? TWELVE_SINCE,
});

const WHOLE = /(IDR|VND|KRW|CLP|COP|PYG|UGX|TZS|LBP|IRR|LAK|KHR|MMK|GNF|MGA|RWF|BIF|IQD|UZS|SLL|STD|HUF|ISK|CRC|NGN|ARS|KMF|XAF|XOF|XPF|DJF|JPY)$/;
export const forexMarket = ([pair, name]: [string, string]): Market => ({
  id: `td-forex-${pair.replace('/', '')}`, category: 'forex', pair, name, source: 'twelvedata', symbol: pair, digits: WHOLE.test(pair) ? 3 : 5, since: TWELVE_SINCE,
});

/** A market from its id alone, for one that was chosen on another device. Its name is not known there. */
export const marketFromId = (id: string): Market | undefined => {
  const [, source, rest] = /^(bn|td-stocks|td-funds|td-forex)-(.+)$/.exec(id) ?? [];
  if (!source) return undefined;
  const text = readId(rest);
  if (source === 'bn') return binanceMarket([text, text, 4, '2024-01-01', 'crypto']);
  if (source === 'td-forex') return text.length === 6 ? forexMarket([`${text.slice(0, 3)}/${text.slice(3)}`, text]) : undefined;
  return tickerMarket(source === 'td-stocks' ? 'stocks' : 'funds', [text, text, 2]);
};
