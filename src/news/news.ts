import { marketOf } from '../replay/live';
import type { NewsEvent, NewsFile, NewsSource } from './types';
import { localeOr } from '../i18n';

const HOUR = 3600;
const DAY = 24 * HOUR;
export const SOON = HOUR; // from here on a warning stands out
export const JUST_NOW = 15 * 60; // prices are often still wild this long after
const LOOK_AHEAD = DAY;
const OLD_AFTER = 4 * DAY; // the calendars are read daily

/** The app has dates for the first line only. The others are known, so that it can say what is missing. */
const CURRENCIES = [
  'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD', 'ZAR',
  'MXN', 'TRY', 'CNH', 'CNY', 'SEK', 'NOK', 'DKK', 'SGD', 'HKD', 'PLN', 'HUF', 'CZK', 'INR', 'BRL', 'KRW', 'THB', 'ILS',
];
/** Funds that follow another country. They trade in dollars, so US news moves them as well. */
const COUNTRY_FUNDS: Record<string, string[]> = {
  VGK: ['EUR', 'GBP', 'CHF'], EWG: ['EUR'], EWU: ['GBP'], EWJ: ['JPY'], EZA: ['ZAR'], EWY: ['KRW'], EWZ: ['BRL'], FXI: ['CNH'], INDA: ['INR'],
};
const NAMES: [RegExp, string][] = [
  [/^(US\d|SPX|SP500|NAS|NDX|DJI|DOW|ES\d|NQ|YM|WTI|USOIL|UKOIL|BRENT|XAU|XAG|GOLD|SILVER|BTC|XBT|ETH|SOL|XRP)/, 'USD'],
  [/^(GER|DE\d|DAX|EU\d|EUSTX|FRA|CAC)/, 'EUR'], [/^(UK\d|FTSE)/, 'GBP'], [/^(JP\d|JPN|NIK)/, 'JPY'], [/^(AUS\d)/, 'AUD'],
];

/** The currencies whose news moves a market, however its pair is written. Empty when the market is not known. */
export const currenciesOf = (pair: string): string[] => {
  const market = marketOf(pair);
  if (market && !market.pair.includes('/')) return ['USD', ...(COUNTRY_FUNDS[market.pair] ?? [])];
  const name = pair.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const parts = [name.slice(0, 3), name.slice(3, 6)].filter(part => CURRENCIES.includes(part));
  // Coins, metals and indices follow the currency they are priced in, or that of their country
  const byName = NAMES.filter(([pattern]) => pattern.test(name)).map(([, currency]) => currency);
  // Longer coin names, such as DOGEUSDT
  const priced = /(USD|EUR|GBP|JPY|AUD)[TC]?$/.exec(name)?.[1];
  return [...new Set([...parts, ...byName, ...(priced ? [priced] : [])])];
};

/** Shares also move on their company's own news, which the calendars leave out. */
export const isShare = (pair: string) => marketOf(pair)?.category === 'stocks';

export interface Gap {
  currency: string;
  text: string;
}

export interface NewsView {
  /** Up to a day ahead, and those that came out moments ago */
  events: NewsEvent[];
  /** Why the list may be incomplete */
  gaps: Gap[];
}

const isOld = (source: NewsSource, now: number) => source.isAutomatic && now - source.checkedAt > OLD_AFTER;
const dayText = (moment: number) => new Date(moment * 1000).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** What is wrong with one calendar, or null. */
export const problemOf = (source: NewsSource, now: number): string | null => {
  if (source.until < now + LOOK_AHEAD) return `${source.name} dates are only known up to ${dayText(source.until)}`;
  if (isOld(source, now)) return `${source.name} dates were last checked on ${dayText(source.checkedAt)} and may have changed`;
  return null;
};

export const eventsFor = (file: NewsFile, currencies: string[]): NewsEvent[] =>
  file.sources.filter(s => currencies.includes(s.currency)).flatMap(s => s.events).sort((a, b) => a.time - b.time);

export const viewNews = (file: NewsFile, currencies: string[], now: number): NewsView => ({
  events: eventsFor(file, currencies).filter(e => e.time > now - JUST_NOW && e.time <= now + LOOK_AHEAD),
  gaps: currencies.flatMap((currency): Gap[] => {
    const sources = file.sources.filter(s => s.currency === currency);
    if (sources.length === 0) return [{ currency, text: `No news dates for ${currency}` }];
    return sources.flatMap(s => { const text = problemOf(s, now); return text ? [{ currency, text }] : []; });
  }),
});

/** Such as "US interest rate decision". */
const PLACES: Record<string, string> = { USD: 'US', EUR: 'Eurozone', GBP: 'UK', JPY: 'Japan', AUD: 'Australia', CAD: 'Canada', CHF: 'Swiss', NZD: 'New Zealand', ZAR: 'South Africa' };
export const nameOf = ({ currency, title }: Pick<NewsEvent, 'currency' | 'title'>) => {
  const isAcronym = /^[A-Z]{2}/.test(title);
  return `${PLACES[currency] ?? currency} ${isAcronym ? title : title[0].toLowerCase() + title.slice(1)}`;
};

/** Such as "28 Jan to 2 Feb", for days since 1970. */
export const daysText = ({ from, to }: { from: number; to: number }) => {
  const text = (day: number) => new Date(day * DAY * 1000).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${text(from)} to ${text(to)}`;
};

export const waitText = (seconds: number): string => {
  const minutes = Math.ceil(Math.abs(seconds) / 60);
  const text = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`;
  return seconds > 0 ? `in ${text}` : minutes === 0 ? 'now' : `${text} ago`;
};

const isEvent = (e: any): e is NewsEvent => Number.isFinite(e?.time) && typeof e.title === 'string' && e.title !== '' && typeof e.currency === 'string';
/** A downloaded or stored file, or null when it is damaged. */
export const parseNews = (value: any): NewsFile | null =>
  value?.version === 1 && Array.isArray(value.sources) && value.sources.length > 0 && value.sources.every((s: any) =>
    ['id', 'name', 'currency', 'covers'].every(key => typeof s?.[key] === 'string') && /^https:\/\//.test(s.url) && typeof s.isAutomatic === 'boolean'
    && Number.isFinite(s.checkedAt) && Number.isFinite(s.until) && Array.isArray(s.events) && s.events.every(isEvent)) ? value : null;

/** Each calendar from whichever file read it last. */
export const newest = (a: NewsFile, b: NewsFile): NewsFile => ({
  version: 1,
  sources: [
    ...a.sources.map(s => { const other = b.sources.find(o => o.id === s.id); return other && other.checkedAt > s.checkedAt ? other : s; }),
    ...b.sources.filter(s => !a.sources.some(o => o.id === s.id)),
  ],
});
