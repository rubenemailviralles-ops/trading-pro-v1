import { BrokerTrade } from './brokerImport';

// Talks to Bybit straight from this device, so the key is never sent anywhere
// else. Importing uses a read-only key. Placing trades has a key of its own, see bybitTrade.ts.

/** Each region has its own address, and a key works only at the one it was made for. */
export const BYBIT_REGIONS = {
  global: { name: 'Bybit Global (bybit.com)', api: 'https://api.bybit.com', site: 'https://www.bybit.com' },
  eu: { name: 'Bybit EU (bybit.eu)', api: 'https://api.bybit.eu', site: 'https://www.bybit.eu' },
  ae: { name: 'UAE', api: 'https://api.bybit.ae', site: 'https://www.bybit.ae' },
  tr: { name: 'Türkiye', api: 'https://api.bybit.tr', site: 'https://www.bybit.tr' },
  kz: { name: 'Kazakhstan', api: 'https://api.bybit.kz', site: 'https://www.bybit.kz' },
  id: { name: 'Indonesia', api: 'https://api.bybit.id', site: 'https://www.bybit.id' },
} as const;
export type BybitRegion = keyof typeof BYBIT_REGIONS;

export interface BybitAccess {
  region: BybitRegion;
  apiKey: string;
  secret: string;
}

/** A failure worded for the trader. */
export class BybitError extends Error {
  /** Bybit's own number for it, or none when Bybit never answered. */
  constructor(message: string, readonly code?: number) { super(message); }
}

const DAY = 86_400_000;
const WINDOW = 7 * DAY; // the longest period Bybit answers for in one request
const RECV_WINDOW = '10000';
const PARALLEL = 4;

interface Execution {
  symbol: string;
  orderId: string;
  side: 'Buy' | 'Sell';
  execType: string;
  execPrice: string;
  execQty: string;
  closedSize?: string;
  execTime: string;
}

interface ClosedPnl {
  symbol: string;
  orderId: string;
  closedPnl: string;
}

interface Order {
  symbol: string;
  orderId: string;
  side: 'Buy' | 'Sell';
  stopLoss?: string;
  triggerPrice?: string;
  stopOrderType?: string;
  createdTime: string;
}

export interface BybitHistory {
  executions: Execution[];
  closed: ClosedPnl[];
  orders: Order[];
}

// --- Requests ----------------------------------------------------------------

const encoder = new TextEncoder();

/** The secret as a key that can sign but never be read back, not even by this app. */
export const toSigningKey = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);

async function signWith(key: CryptoKey, message: string): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(signature)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export const sign = async (secret: string, message: string): Promise<string> => signWith(await toSigningKey(secret), message);

const explain = (code: number, message: string): string => {
  switch (code) {
    case 10003: return 'Bybit does not know this key. Check that you copied all of it and picked the right account and region.';
    case 10004: return 'Bybit did not accept the secret. Copy it again. Bybit shows it only once, so you may need a new key.';
    case 10005: return 'This key is not allowed to do that. Create a new one with Orders and Positions ticked.';
    case 10009: case 10024: case 110132: return 'Bybit does not allow this in your region or for your account.';
    case 10010: return 'This key only works from certain internet addresses. Create one with no IP restriction.';
    case 33004: return 'This key has expired. Create a new one on Bybit and connect again.';
    case 110004: case 110007: case 110012: return 'There is not enough free balance on Bybit for this trade.';
    case 110123: return 'Accept the trading terms on Bybit first, then try again.';
    default: return `Bybit answered: ${message || `error ${code}`}`;
  }
};

async function send(url: string, init?: RequestInit): Promise<{ retCode: number; retMsg: string; result: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new BybitError('Could not reach Bybit. Check your internet connection and that you picked the right region.');
  }
  if (response.status === 403) throw new BybitError('Bybit refused the connection. It blocks some countries and VPNs, and pauses devices that ask too often.', 403);
  try {
    return await response.json();
  } catch {
    throw new BybitError('Bybit did not answer properly. Try again in a few minutes.');
  }
}

type Request = <T>(path: string, params?: Record<string, string>) => Promise<T>;
export interface BybitClient {
  get: Request;
  post: <T>(path: string, body: Record<string, unknown>) => Promise<T>;
}

/** Signs with Bybit's own time, because it refuses requests from a device whose clock is off. */
export async function openClient(api: string, apiKey: string, key: CryptoKey): Promise<BybitClient> {
  const time = await send(`${api}/v5/market/time`);
  const offset = Number((time.result as { timeSecond: string }).timeSecond) * 1000 - Date.now();

  const ask = async <T,>(url: string, signed: string, init: RequestInit = {}): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      const timestamp = String(Math.round(Date.now() + offset));
      const answer = await send(url, {
        ...init,
        headers: {
          ...init.headers,
          'X-BAPI-API-KEY': apiKey,
          'X-BAPI-TIMESTAMP': timestamp,
          'X-BAPI-RECV-WINDOW': RECV_WINDOW,
          'X-BAPI-SIGN': await signWith(key, timestamp + apiKey + RECV_WINDOW + signed),
        },
      });
      if (answer.retCode === 0) return answer.result as T;
      // Only a request that Bybit turned away is sent again, so an order can never go out twice
      const isTooFast = answer.retCode === 10006;
      if (!isTooFast || attempt === 4) throw new BybitError(explain(answer.retCode, answer.retMsg), answer.retCode);
      await new Promise(resolve => setTimeout(resolve, attempt * 1000));
    }
  };

  return {
    get: (path, params = {}) => {
      const query = new URLSearchParams(params).toString();
      return ask(`${api}${path}${query ? `?${query}` : ''}`, query);
    },
    post: (path, body) => {
      const json = JSON.stringify(body);
      return ask(`${api}${path}`, json, { method: 'POST', body: json, headers: { 'Content-Type': 'application/json' } });
    },
  };
}

const connect = async ({ region, apiKey, secret }: BybitAccess): Promise<Request> =>
  (await openClient(BYBIT_REGIONS[region].api, apiKey, await toSigningKey(secret))).get;

/** Confirms that a key works and cannot trade or withdraw. */
export async function checkBybitKey(access: BybitAccess): Promise<void> {
  const request = await connect(access);
  const info = await request<{ readOnly: number }>('/v5/user/query-api');
  if (info.readOnly !== 1) {
    throw new BybitError('This key can place trades. For your safety, create one set to Read-Only and use that instead.');
  }
}

async function readAll<T>(request: Request, path: string, startTime: number, endTime: number, limit: number): Promise<T[]> {
  const items: T[] = [];
  let cursor = '';
  do {
    const page = await request<{ list: T[]; nextPageCursor?: string }>(path, {
      category: 'linear', startTime: String(startTime), endTime: String(endTime), limit: String(limit), ...(cursor && { cursor }),
    });
    items.push(...page.list);
    cursor = page.list.length > 0 ? page.nextPageCursor ?? '' : '';
  } while (cursor);
  return items;
}

/** Reads USDT and USDC futures activity since a moment. */
export async function readHistory(access: BybitAccess, since: number, until: number, onProgress?: (done: number) => void): Promise<BybitHistory> {
  const request = await connect(access);
  const history: BybitHistory = { executions: [], closed: [], orders: [] };
  const jobs: (() => Promise<void>)[] = [];
  for (let start = since; start < until; start += WINDOW) {
    const end = Math.min(start + WINDOW - 1, until);
    jobs.push(
      async () => { history.executions.push(...await readAll<Execution>(request, '/v5/execution/list', start, end, 100)); },
      async () => { history.closed.push(...await readAll<ClosedPnl>(request, '/v5/position/closed-pnl', start, end, 100)); },
      async () => { history.orders.push(...await readAll<Order>(request, '/v5/order/history', start, end, 50)); },
    );
  }
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < jobs.length) {
      await jobs[next++]();
      onProgress?.(++done / jobs.length);
    }
  }));
  return history;
}

// --- Building trades ---------------------------------------------------------

const SKIPPED = new Set(['Funding', 'SessionSettlePnL', 'MovePosition', 'ForwardSplitSettle', 'ReverseSplitSettle']);

interface OpenPosition {
  openedAt: number;
  opened: number;
  openedValue: number;
  closed: number;
  closedValue: number;
  openOrders: Set<string>;
  closeOrders: Set<string>;
}

export interface BybitTrades {
  trades: BrokerTrade[];
  /** Positions that were opened before the period, so their entry is unknown. */
  startedEarlier: number;
  /** When the oldest position that is still open began. The next sync starts there. */
  openSince?: number;
}

/**
 * Bybit lists single fills. A trade here runs from the first fill that opens a
 * position until it is fully closed, however many orders that took.
 */
export function buildTrades({ executions, closed, orders }: BybitHistory): BybitTrades {
  const pnl = new Map<string, number>();
  closed.forEach(({ symbol, orderId, closedPnl }) => {
    const key = `${symbol}/${orderId}`;
    pnl.set(key, (pnl.get(key) ?? 0) + Number(closedPnl));
  });
  const orderById = new Map(orders.map(order => [order.orderId, order]));
  const positions = new Map<string, OpenPosition>();
  const earlier = new Set<string>();
  const trades: BrokerTrade[] = [];

  const finish = (symbol: string, direction: 'long' | 'short', position: OpenPosition, closedAt: number) => {
    const results = [...position.closeOrders].map(id => pnl.get(`${symbol}/${id}`));
    const firstOrder = [...position.openOrders][0];
    const entryStop = Number(orderById.get(firstOrder)?.stopLoss) || undefined;
    // A stop added after the entry is an order of its own
    const laterStop = orders
      .filter(o => o.symbol === symbol && /^(Partial)?Stop(Loss)?$/.test(o.stopOrderType ?? '') && Number(o.triggerPrice) > 0
        && o.side === (direction === 'long' ? 'Sell' : 'Buy')
        && Number(o.createdTime) >= position.openedAt && Number(o.createdTime) <= closedAt)
      .sort((a, b) => Number(a.createdTime) - Number(b.createdTime))[0];
    const round = (price: number) => Number(price.toPrecision(10));
    const profit = results.includes(undefined) ? undefined : results.reduce((sum, r) => sum! + r!, 0)!;
    const gross = (position.closedValue - position.openedValue) * (direction === 'long' ? 1 : -1);
    trades.push({
      key: `bybit:${symbol}:${direction}:${firstOrder}`,
      symbol: symbol.replace(/PERP$/, 'USDC'),
      direction,
      volume: round(position.opened),
      entryPrice: round(position.openedValue / position.opened),
      exitPrice: round(position.closedValue / position.closed),
      stopLoss: entryStop ?? (Number(laterStop?.triggerPrice) || undefined),
      stopIsOriginal: entryStop !== undefined,
      openedAt: position.openedAt,
      closedAt,
      timesAreUtc: true,
      profit: profit === undefined ? undefined : Number(profit.toFixed(2)),
      // Bybit's result already has the fees taken off
      fees: profit === undefined ? undefined : Number((gross - profit).toFixed(4)),
    });
  };

  [...executions].filter(e => !SKIPPED.has(e.execType))
    .sort((a, b) => Number(a.execTime) - Number(b.execTime) || Number(b.closedSize || 0) - Number(a.closedSize || 0))
    .forEach(({ symbol, orderId, side, execPrice, execQty, closedSize, execTime }) => {
      const quantity = Number(execQty);
      const price = Number(execPrice);
      const at = Number(execTime);
      const closing = Math.min(Number(closedSize) || 0, quantity);
      const opening = quantity - closing;

      if (closing > 0) {
        const direction = side === 'Sell' ? 'long' : 'short';
        const key = `${symbol}/${direction}`;
        const position = positions.get(key);
        const left = position ? position.opened - position.closed : 0;
        if (!position || closing > left * 1.000001) {
          earlier.add(`${key}/${orderId}`);
          positions.delete(key);
        } else {
          position.closed += closing;
          position.closedValue += closing * price;
          position.closeOrders.add(orderId);
          if (position.opened - position.closed <= position.opened * 1e-6) {
            finish(symbol, direction, position, at);
            positions.delete(key);
          }
        }
      }
      if (opening > quantity * 1e-6) {
        const key = `${symbol}/${side === 'Buy' ? 'long' : 'short'}`;
        const position = positions.get(key) ?? {
          openedAt: at, opened: 0, openedValue: 0, closed: 0, closedValue: 0, openOrders: new Set<string>(), closeOrders: new Set<string>(),
        };
        position.opened += opening;
        position.openedValue += opening * price;
        position.openOrders.add(orderId);
        positions.set(key, position);
      }
    });

  const openTimes = [...positions.values()].map(p => p.openedAt);
  return { trades, startedEarlier: earlier.size, openSince: openTimes.length ? Math.min(...openTimes) : undefined };
}
