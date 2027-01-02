import { BrokerError as BybitError } from './brokers/broker';
import { findStop, FinishedPosition, History, HistoryTrade, joinFills, roundPrice } from './brokers/history';
import { ask as askBroker, parse, signHex, toSigningKey } from './brokers/http';

// Talks to Bybit straight from this device, so the key is never sent anywhere
// else. Importing uses a read-only key. Placing trades has a key of its own, see brokers/bybit.ts.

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

export { BybitError };
/** Bybit gave up on these itself, so the order may have gone through all the same. */
const UNSURE_CODES = [10000, 10016];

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

export const sign = async (secret: string, message: string): Promise<string> => signHex(await toSigningKey(secret), message);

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

const send = async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ retCode: number; retMsg: string; result: unknown }> =>
  parse('Bybit', await askBroker('Bybit', init.method ?? 'GET', url, init.headers, init.body));

export type Request = <T>(path: string, params?: Record<string, string>) => Promise<T>;
export interface BybitClient {
  get: Request;
  post: <T>(path: string, body: Record<string, unknown>) => Promise<T>;
}

/** Signs with Bybit's own time, because it refuses requests from a device whose clock is off. */
export async function openClient(api: string, apiKey: string, key: CryptoKey): Promise<BybitClient> {
  const time = await send(`${api}/v5/market/time`);
  const offset = Number((time.result as { timeSecond: string }).timeSecond) * 1000 - Date.now();

  const ask = async <T,>(url: string, signed: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      const timestamp = String(Math.round(Date.now() + offset));
      const answer = await send(url, {
        ...init,
        headers: {
          ...init.headers,
          'X-BAPI-API-KEY': apiKey,
          'X-BAPI-TIMESTAMP': timestamp,
          'X-BAPI-RECV-WINDOW': RECV_WINDOW,
          'X-BAPI-SIGN': await signHex(key, timestamp + apiKey + RECV_WINDOW + signed),
        },
      });
      if (answer.retCode === 0) return answer.result as T;
      // Only a request that Bybit turned away is sent again, so an order can never go out twice
      const isTooFast = answer.retCode === 10006;
      if (!isTooFast || attempt === 4) throw new BybitError(explain(answer.retCode, answer.retMsg), answer.retCode, UNSURE_CODES.includes(answer.retCode));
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
export async function readHistory(request: Request, since: number, until: number, onProgress?: (done: number) => void): Promise<BybitHistory> {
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

/** Bybit lists single fills, and the result of each closing order apart from them. */
export function buildTrades({ executions, closed, orders }: BybitHistory): Omit<History, 'currency'> {
  const pnl = new Map<string, number>();
  closed.forEach(({ symbol, orderId, closedPnl }) => {
    const key = `${symbol}/${orderId}`;
    pnl.set(key, (pnl.get(key) ?? 0) + Number(closedPnl));
  });
  const orderById = new Map(orders.map(order => [order.orderId, order]));
  // A stop added after the entry is an order of its own
  const laterStops = orders.filter(o => /^(Partial)?Stop(Loss)?$/.test(o.stopOrderType ?? '')).map(o => ({
    market: o.symbol, direction: o.side === 'Sell' ? 'long' as const : 'short' as const, price: Number(o.triggerPrice), at: Number(o.createdTime),
  }));

  const toTrade = ({ symbol, direction, ...position }: FinishedPosition): HistoryTrade => {
    const results = [...position.closeOrders].map(id => pnl.get(`${symbol}/${id}`));
    const firstOrder = [...position.openOrders][0];
    const entryStop = Number(orderById.get(firstOrder)?.stopLoss) || undefined;
    const profit = results.includes(undefined) ? undefined : results.reduce((sum, r) => sum! + r!, 0)!;
    const gross = (position.closedValue - position.openedValue) * (direction === 'long' ? 1 : -1);
    const trade: HistoryTrade = {
      key: `bybit:${symbol}:${direction}:${firstOrder}`,
      market: symbol,
      symbol: symbol.replace(/PERP$/, 'USDC'),
      direction,
      volume: roundPrice(position.opened),
      entryPrice: roundPrice(position.openedValue / position.opened),
      exitPrice: roundPrice(position.closedValue / position.closed),
      openedAt: position.openedAt,
      closedAt: position.closedAt,
      timesAreUtc: true,
      profit: profit === undefined ? undefined : Number(profit.toFixed(2)),
      // Bybit's result already has the fees taken off
      fees: profit === undefined ? undefined : Number((gross - profit).toFixed(4)),
    };
    return { ...trade, ...(entryStop ? { stopLoss: entryStop, stopIsOriginal: true } : { ...findStop(laterStops, trade), stopIsOriginal: false }) };
  };

  const fills = executions.filter(e => !SKIPPED.has(e.execType))
    .sort((a, b) => Number(a.execTime) - Number(b.execTime) || Number(b.closedSize || 0) - Number(a.closedSize || 0))
    .map(e => ({
      symbol: e.symbol, side: e.side, orderId: e.orderId, price: Number(e.execPrice), size: Number(e.execQty),
      closing: Math.min(Number(e.closedSize) || 0, Number(e.execQty)), at: Number(e.execTime),
    }));
  const { finished, ...rest } = joinFills(fills);
  return { trades: finished.map(toTrade), ...rest };
}
