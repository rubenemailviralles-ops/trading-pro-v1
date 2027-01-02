import { Broker, BrokerError, BrokerSession, TradeKey } from './broker';
import { HistoryTrade } from './history';
import { ask, Params, parse, toQuery } from './http';

// Brokers that trades can be imported from, but not placed at. Each has a few lines in crypto.ts or stocks.ts.

export type ImportOnlyId = 'bitget' | 'kucoin' | 'mexc' | 'blofin' | 'kraken' | 'hyperliquid' | 'dydx'
  | 'ibkr' | 'alpaca' | 'tradier' | 'tastytrade' | 'trading212' | 'topstepx';
export type ImporterId = Broker['id'] | ImportOnlyId;

/** Reaches one account at one broker, to read from it. */
export type ImportKey = Omit<TradeKey, 'broker'> & { broker: ImporterId };

export interface Importer extends Pick<Broker, 'name' | 'offers' | 'regions' | 'hash' | 'labels' | 'historyDays' | 'importSteps'> {
  id: ImporterId;
  /** Where the trader makes a key. */
  importPage: string;
  /** What is and is not imported, in one sentence. */
  covers: string;
  /** The secret is written in base64. */
  isSecretBase64?: boolean;
  /** What is typed in is a public address and no secret, so it can be shown. */
  isPublic?: boolean;
  /** Nothing works without the last field. */
  needsAccountId?: boolean;
  /** It only answers apps, so the website cannot reach it. */
  isAppOnly?: boolean;
  /** Minutes between two looks on its own, for brokers that publish trades once a day. */
  checkEvery?: number;
  open: (key: ImportKey) => Promise<Pick<BrokerSession, 'checkImport' | 'readHistory'>>;
}

export const CRYPTO_FUTURES = 'Covers crypto futures, not spot.';
export const DAY = 86_400_000;
export const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
export const cents = (amount: number): number => Number(amount.toFixed(2));
export const utc = { timesAreUtc: true } as const;

/** Sends a request and reads the answer. Turns a refusal into words. */
export async function getJson<T>(name: string, url: string, headers: Record<string, string>, { body, params, refusals = {} }: { body?: unknown; params?: Params; refusals?: Partial<Record<number, string>> } = {}): Promise<T> {
  const query = params ? toQuery(params) : '';
  const answer = await ask(name, body === undefined ? 'GET' : 'POST', query ? `${url}?${query}` : url, body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' }, body === undefined ? undefined : JSON.stringify(body));
  const { status } = answer;
  const known = refusals[status] ?? {
    401: `${name} does not know this key. Check that you copied all of it, and that it has not run out.`,
    403: `${name} refused this key. Check that it may read your history, and that it has no IP restriction.`,
    429: `${name} is getting too many requests from you. Wait a minute and try again.`,
  }[status];
  if (known) throw new BrokerError(known, status);
  if (status >= 500) throw new BrokerError(`${name} has a problem on its side. Try again in a few minutes.`, status);
  const data = parse<T>(name, answer);
  if (status >= 400) throw new BrokerError(`${name} did not accept the request (${status}).`, status);
  return data;
}

/** Splits a period into pieces that a broker answers in one go, newest first. */
export function pieces(since: number, until: number, days: number): [number, number][] {
  const result: [number, number][] = [];
  for (let end = until; end > since; end -= days * DAY) result.push([Math.max(since, end - days * DAY), end]);
  return result;
}

/** Leaves out what was listed twice, and what closed outside the period. */
export const inPeriod = (trades: HistoryTrade[], since: number): HistoryTrade[] =>
  [...new Map(trades.map(t => [t.key, t])).values()].filter(t => t.closedAt >= since);
