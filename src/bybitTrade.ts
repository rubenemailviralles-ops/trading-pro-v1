import { BYBIT_REGIONS, BybitClient, BybitError, BybitRegion, openClient, toSigningKey } from './bybit';
import { checkLevels, Direction } from './replay/engine';

// Places and follows futures trades on Bybit. See useBybitTrading.ts for how the app uses it.

export type TradeAccount = 'demo' | 'real';
const DEMO_API = 'https://api-demo.bybit.com';

export interface TradeKey {
  account: TradeAccount;
  region: BybitRegion;
  apiKey: string;
  /** Signs orders. The browser never gives the secret back, so it cannot be copied out of the app. */
  key: CryptoKey;
}

/** The Bybit contract for a market of the live chart. The others have none. */
const SYMBOLS: Record<string, string> = { btc: 'BTCUSDT', eth: 'ETHUSDT', sol: 'SOLUSDT', xrp: 'XRPUSDT', gold: 'PAXGUSDT' };
export const symbolOf = (marketId: string): string | undefined => SYMBOLS[marketId];

// --- The key, kept apart from the app's data and never in a backup ----------------

const KEY_DB = 'trading_pro_keys';

async function withKeys<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(KEY_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('keys', mode);
      const request = work(tx.objectStore('keys'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Demo keeps the name it had when it was the only one
const KEY_NAMES: Record<TradeAccount, string> = { demo: 'bybit', real: 'bybit_real' };

export type TradeKeys = Partial<Record<TradeAccount, TradeKey>>;
export const readTradeKeys = async (): Promise<TradeKeys> => {
  const [demo, real] = await Promise.all((['demo', 'real'] as const).map(account => withKeys<TradeKey | undefined>('readonly', store => store.get(KEY_NAMES[account]))));
  return { ...(demo && { demo }), ...(real && { real }) };
};
export const saveTradeKey = (key: TradeKey) => withKeys('readwrite', store => store.put(key, KEY_NAMES[key.account]));
export const forgetTradeKey = (account: TradeAccount) => withKeys('readwrite', store => store.delete(KEY_NAMES[account]));

export const openTrading = ({ account, region, apiKey, key }: TradeKey): Promise<BybitClient> =>
  openClient(account === 'demo' ? DEMO_API : BYBIT_REGIONS[region].api, apiKey, key);

/** Checks that a key can trade but cannot take money out, and turns its secret into one that only signs. */
export async function checkTradeKey(account: TradeAccount, region: BybitRegion, apiKey: string, secret: string): Promise<TradeKey> {
  const tradeKey: TradeKey = { account, region, apiKey, key: await toSigningKey(secret) };
  const client = await openTrading(tradeKey);
  const info = await client.get<{ readOnly: number; permissions?: Record<string, string[]> }>('/v5/user/query-api');
  if (info.permissions?.Wallet?.length) {
    throw new BybitError('This key can move money out of your account. Create one without any wallet, transfer or withdrawal permission.');
  }
  const contract = info.permissions?.ContractTrade ?? [];
  if (info.readOnly !== 0 || !contract.includes('Order') || !contract.includes('Position')) {
    throw new BybitError('This key cannot place trades. Create one set to Read-Write with Orders and Positions ticked.');
  }
  return tradeKey;
}

// --- Prices and the account -----------------------------------------------------

export interface Contract {
  symbol: string;
  tick: string;
  step: string;
  minSize: number;
  maxSize: number;
  minValue: number;
}

export interface Quote {
  contract: Contract;
  bid: number;
  ask: number;
  /** Everything in the trading account, in USD. The risk is a share of this. */
  equity: number;
  /** What is free for new trades, or null when Bybit does not say. */
  available: number | null;
  takerFee: number;
  /** Bybit gave the fee of this account. Otherwise it is the standard one. */
  isFeeExact: boolean;
  leverage: number | null;
  isIsolated: boolean;
  isHedged: boolean;
  hasPosition: boolean;
}

export interface BybitPosition {
  symbol: string;
  side: 'Buy' | 'Sell' | '';
  size: string;
  avgPrice: string;
  positionIdx: number;
  leverage: string;
  stopLoss: string;
  takeProfit: string;
  trailingStop: string;
  unrealisedPnl?: string;
}

const STANDARD_TAKER_FEE = 0.00055;
const number = (text?: string): number => Number(text) || 0;

export interface AccountRules {
  contract: Contract;
  takerFee: number;
  isFeeExact: boolean;
  isIsolated: boolean;
}

/** What rarely changes, so it is asked once per connection. */
export async function readRules(client: BybitClient, symbol: string): Promise<AccountRules> {
  const category = 'linear';
  const [found, fee, account] = await Promise.all([
    client.get<{ list: { symbol: string; status: string; priceFilter: { tickSize: string }; lotSizeFilter: { qtyStep: string; minOrderQty: string; maxOrderQty: string; minNotionalValue?: string } }[] }>('/v5/market/instruments-info', { category, symbol }),
    // Demo accounts do not offer this
    client.get<{ list: { takerFeeRate: string }[] }>('/v5/account/fee-rate', { category, symbol }).catch(() => null),
    client.get<{ marginMode: string }>('/v5/account/info'),
  ]);
  const item = found.list[0];
  if (item?.status !== 'Trading') throw new BybitError(`Bybit does not offer ${symbol} right now.`);
  const { qtyStep, minOrderQty, maxOrderQty, minNotionalValue } = item.lotSizeFilter;
  const rate = fee?.list[0]?.takerFeeRate;
  return {
    contract: {
      symbol, tick: item.priceFilter.tickSize, step: qtyStep, minSize: number(minOrderQty),
      maxSize: number(maxOrderQty) || Infinity, minValue: number(minNotionalValue),
    },
    takerFee: rate ? Number(rate) : STANDARD_TAKER_FEE,
    isFeeExact: Boolean(rate),
    isIsolated: account.marginMode === 'ISOLATED_MARGIN',
  };
}

export async function readQuote(client: BybitClient, rules: AccountRules): Promise<Quote> {
  const { symbol } = rules.contract;
  const category = 'linear';
  const [ticker, wallet, positions] = await Promise.all([
    client.get<{ list: { bid1Price: string; ask1Price: string }[] }>('/v5/market/tickers', { category, symbol }),
    client.get<{ list: { totalEquity: string; totalAvailableBalance: string; coin: { coin: string; equity: string }[] }[] }>('/v5/account/wallet-balance', { accountType: 'UNIFIED' }),
    client.get<{ list: BybitPosition[] }>('/v5/position/list', { category, symbol }),
  ]);
  const account = wallet.list[0];
  const { bid1Price, ask1Price } = ticker.list[0] ?? {};
  if (!number(bid1Price) || !number(ask1Price)) throw new BybitError(`Bybit has no price for ${symbol} right now.`);
  return {
    ...rules,
    bid: number(bid1Price),
    ask: number(ask1Price),
    equity: number(account?.totalEquity) || number(account?.coin.find(c => c.coin === 'USDT')?.equity),
    available: account?.totalAvailableBalance ? Number(account.totalAvailableBalance) : null,
    leverage: number(positions.list[0]?.leverage) || null,
    isHedged: positions.list.some(p => p.positionIdx > 0),
    hasPosition: positions.list.some(p => number(p.size) > 0),
  };
}

// --- Size -------------------------------------------------------------------------

/** The most that can be risked on one trade, so a slip such as 10 for 1.0 is caught. */
export const MAX_RISK_PERCENT = 10;
/** An entry may cost this share of the stop distance more than the price shown. Beyond that it is not filled. */
const ENTRY_SLACK = 0.03;

export interface OrderPlan {
  direction: Direction;
  stop: number;
  target: number | null;
  riskPercent: number;
}

export interface SizedOrder {
  size: string;
  /** The price it should fill at, and the worst one it may fill at. */
  entry: number;
  limit: string;
  stop: string;
  target: string | null;
  value: number;
  /** Money lost at the stop with fees, and as a share of the account. */
  loss: number;
  lossPercent: number;
  /** Money made at the target after fees. */
  gain: number | null;
  entryFee: number;
  stopFee: number;
  targetFee: number | null;
}

const placesOf = (step: string): number => (step.replace(/0+$/, '').split('.')[1] ?? '').length;
/** Rounds to a step of Bybit's, down unless told otherwise. */
export const toStep = (value: number, step: string, round: (value: number) => number = v => Math.floor(v + 1e-9)): string =>
  (round(value / Number(step)) * Number(step)).toFixed(placesOf(step));

export const dollars = (amount: number): string =>
  `${amount < 0 ? '-' : ''}$${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The largest size that loses no more than the chosen share of the account at the stop, with the fees of both the
 * entry and the exit counted. Gives a text instead when the trade cannot be placed like this.
 */
export function sizeOrder(quote: Quote, { direction, stop: wantedStop, target: wantedTarget, riskPercent }: OrderPlan): SizedOrder | string {
  const { contract, bid, ask, equity, takerFee } = quote;
  const isLong = direction === 'long';
  const side = isLong ? 1 : -1;
  const entry = isLong ? ask : bid;

  if (quote.hasPosition) return `You already have a ${contract.symbol} trade open on Bybit. Close it first, as Bybit would merge the two and change what you risk.`;
  if (!(riskPercent > 0)) return 'Enter how much of your account to risk.';
  if (riskPercent > MAX_RISK_PERCENT) return `The most you can risk on one trade is ${MAX_RISK_PERCENT}%.`;
  if (!(equity > 0)) return 'Your Bybit trading account is empty.';
  const stop = toStep(wantedStop, contract.tick, Math.round);
  const target = wantedTarget === null ? null : toStep(wantedTarget, contract.tick, Math.round);
  // A stop triggers on the other side of the spread
  const wrong = checkLevels(direction, isLong ? bid : ask, Number(stop), target === null ? null : Number(target));
  if (wrong) return wrong;

  const distance = Math.abs(entry - Number(stop));
  const lossPerUnit = distance + takerFee * (entry + Number(stop));
  const size = toStep((equity * riskPercent) / 100 / lossPerUnit, contract.step);
  const amount = Number(size);
  if (amount < contract.minSize || amount * entry < contract.minValue) {
    const smallest = Math.max(contract.minSize, Number(toStep(contract.minValue / entry, contract.step, Math.ceil)));
    return `Bybit's smallest trade here would risk ${((smallest * lossPerUnit * 100) / equity).toFixed(2)}% of your account (${dollars(smallest * lossPerUnit)}). Use a closer stop or a higher risk.`;
  }
  if (amount > contract.maxSize) return 'This is larger than Bybit allows in one trade. Use a wider stop or a lower risk.';
  if (quote.isIsolated && quote.leverage && distance / entry >= 0.9 / quote.leverage) {
    return `At ${quote.leverage}x leverage Bybit would close this trade before your stop. Lower the leverage on Bybit or use a closer stop.`;
  }
  const value = amount * entry;
  const margin = quote.leverage ? value / quote.leverage + value * takerFee * 2 : 0;
  if (quote.available !== null && margin > quote.available) {
    return `This trade needs about ${dollars(margin)} free at ${quote.leverage}x leverage, and you have ${dollars(quote.available)}. Use a wider stop, a lower risk, or raise the leverage on Bybit.`;
  }

  const loss = amount * lossPerUnit;
  const targetFee = target === null ? null : amount * Number(target) * takerFee;
  const entryFee = value * takerFee;
  return {
    size, entry, stop, target, value, loss,
    limit: toStep(entry + side * Math.max(distance * ENTRY_SLACK, Number(contract.tick)), contract.tick, isLong ? v => Math.floor(v + 1e-9) : v => Math.ceil(v - 1e-9)),
    lossPercent: (loss * 100) / equity,
    entryFee,
    stopFee: amount * Number(stop) * takerFee,
    targetFee,
    gain: target === null ? null : amount * Math.abs(Number(target) - entry) - entryFee - targetFee!,
  };
}

// --- Orders -----------------------------------------------------------------------

export const sideOf = (direction: Direction) => (direction === 'long' ? 'Buy' : 'Sell');

/**
 * Sends an entry with its stop attached, so there is no moment without one. It fills at once within the price
 * limit, or whatever is left of it is cancelled. Bybit only confirms that it got the order: see findOrder.
 */
export const sendEntry = (client: BybitClient, quote: Quote, direction: Direction, order: SizedOrder, orderLinkId: string) =>
  client.post('/v5/order/create', {
    category: 'linear', symbol: quote.contract.symbol, side: sideOf(direction), orderType: 'Limit', timeInForce: 'IOC',
    qty: order.size, price: order.limit, orderLinkId, positionIdx: quote.isHedged ? (direction === 'long' ? 1 : 2) : 0,
    stopLoss: order.stop, ...(order.target === null ? {} : { takeProfit: order.target }), tpslMode: 'Full',
  });

export interface OrderResult {
  orderId: string;
  size: number;
  price: number;
  /** Paid for this order, or null when Bybit did not say. */
  fee: number | null;
  at: number;
}

interface RawOrder {
  orderId: string;
  orderStatus: string;
  avgPrice: string;
  cumExecQty: string;
  cumExecFee?: string;
  cumFeeDetail?: Record<string, string>;
  createdTime: string;
}

const FINISHED = /^(Filled|Cancelled|PartiallyFilledCanceled|Rejected|Deactivated)$/;

/** How an order ended, null while it is still being worked on, or undefined when Bybit has no such order. */
export async function findOrder(client: BybitClient, symbol: string, orderLinkId: string): Promise<OrderResult | null | undefined> {
  const query = { category: 'linear', symbol, orderLinkId };
  const read = async (path: string) => (await client.get<{ list: RawOrder[] }>(path, query)).list[0];
  const order = await read('/v5/order/realtime') ?? await read('/v5/order/history');
  if (!order) return undefined;
  if (!FINISHED.test(order.orderStatus)) return null;
  const fee = order.cumFeeDetail && Object.keys(order.cumFeeDetail).length > 0
    ? Object.values(order.cumFeeDetail).reduce((sum, paid) => sum + number(paid), 0)
    : number(order.cumExecFee) || null;
  return { orderId: order.orderId, size: number(order.cumExecQty), price: number(order.avgPrice), fee, at: Number(order.createdTime) };
}

export const readPositions = async (client: BybitClient): Promise<BybitPosition[]> =>
  (await client.get<{ list: BybitPosition[] }>('/v5/position/list', { category: 'linear', settleCoin: 'USDT', limit: '200' })).list;

export const readPosition = async (client: BybitClient, symbol: string, direction: Direction): Promise<BybitPosition | undefined> =>
  (await client.get<{ list: BybitPosition[] }>('/v5/position/list', { category: 'linear', symbol })).list
    .find(p => p.side === sideOf(direction) && number(p.size) > 0);

/** Changes the exits that Bybit holds. Zero removes one. Those left out stay as they are. */
export async function setExits(client: BybitClient, position: BybitPosition, exits: { stopLoss?: string; takeProfit?: string; trailingStop?: string }): Promise<void> {
  try {
    await client.post('/v5/position/trading-stop', { category: 'linear', symbol: position.symbol, positionIdx: position.positionIdx, tpslMode: 'Full', ...exits });
  } catch (e) {
    if (!(e instanceof BybitError && e.code === 34040)) throw e; // 34040: it was like this already
  }
}

export const closePosition = (client: BybitClient, position: BybitPosition) =>
  client.post('/v5/order/create', {
    category: 'linear', symbol: position.symbol, side: position.side === 'Buy' ? 'Sell' : 'Buy', orderType: 'Market',
    qty: position.size, reduceOnly: true, positionIdx: position.positionIdx,
  });

export interface Closing {
  size: number;
  price: number;
  /** After fees. */
  profit: number;
  fees: number;
  at: number;
}

/** What Bybit has written down about the exits of a trade since it opened. */
export async function readClosing(client: BybitClient, symbol: string, direction: Direction, openedAt: number): Promise<Closing | null> {
  const { list } = await client.get<{ list: { closedSize: string; cumEntryValue: string; cumExitValue: string; closedPnl: string; createdTime: string; updatedTime: string }[] }>(
    '/v5/position/closed-pnl', { category: 'linear', symbol, limit: '100' });
  const rows = list.filter(row => Number(row.createdTime) >= openedAt);
  if (rows.length === 0) return null;
  const sum = (pick: (row: typeof rows[number]) => string) => rows.reduce((total, row) => total + number(pick(row)), 0);
  const size = sum(r => r.closedSize);
  const exitValue = sum(r => r.cumExitValue);
  const profit = sum(r => r.closedPnl);
  const gross = (exitValue - sum(r => r.cumEntryValue)) * (direction === 'long' ? 1 : -1);
  return { size, price: exitValue / size, profit, fees: gross - profit, at: Math.max(...rows.map(r => Number(r.updatedTime))) };
}
