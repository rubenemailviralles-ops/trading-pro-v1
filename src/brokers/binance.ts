import { AccountRules, Broker, BrokerError, BrokerSession, entriesOf, isDollar, LedgerEntry, number, OpenPosition, TradeKey } from './broker';
import { HeldExit, stopOf, swapExits, targetOf } from './exits';
import { findStop, HistoryTrade, joinFills, PlacedStop, roundPrice, splitFills } from './history';
import { ask, Params, parse, signHex, toQuery } from './http';

// USDT futures on Binance. https://developers.binance.com/docs/derivatives/usds-margined-futures

const NAME = 'Binance';
const REAL = 'https://fapi.binance.com';
const DEMO = 'https://demo-fapi.binance.com';
const DAY = 86_400_000;
const STANDARD_FEE = 0.0005;

const explain = (code: number, message: string): string => {
  switch (code) {
    case -2014: case -2015: return 'Binance does not accept this key. Check that you copied all of it, that it belongs to this account, that Futures is allowed and that no IP restriction is set.';
    case -1022: return 'Binance did not accept the secret. Copy it again, or create a new key.';
    case -2019: return 'There is not enough free balance on Binance for this trade.';
    case -4061: return 'Binance is in Hedge Mode. Switch the futures position mode to One-way first.';
    case -2021: return 'The price is already past this level, so Binance did not accept it.';
    case -1003: return 'Binance was asked too often and wants a break. Try again in a few minutes.';
    default: return `Binance answered: ${message || `error ${code}`}`;
  }
};
/** Binance gave up on these itself, so the order may have gone through all the same. */
const UNSURE = [-1000, -1006, -1007];

interface Trade { id: number; symbol: string; positionSide?: string; orderId: number; side: string; price: string; qty: string; quoteQty: string; realizedPnl: string; commission: string; commissionAsset: string; time: number }
interface Algo { algoId: number; orderType: string; symbol: string; side: string; createTime: number; triggerPrice: string; reduceOnly: boolean; closePosition: boolean }

interface Rights { enableWithdrawals: boolean; enableInternalTransfer: boolean; permitsUniversalTransfer: boolean; enableFutures: boolean; enableSpotAndMarginTrading?: boolean }
const canMoveMoney = (rights: Rights) => rights.enableWithdrawals || rights.enableInternalTransfer || rights.permitsUniversalTransfer;
const pause = () => new Promise(resolve => setTimeout(resolve, 150));

interface Income { incomeType: string; income: string; asset: string; symbol: string; time: number; tranId: number; tradeId: string }

const kindOf = (incomeType: string): LedgerEntry['kind'] => {
  if (incomeType === 'REALIZED_PNL') return 'trade';
  if (incomeType === 'FUNDING_FEE') return 'funding';
  return /COMMISSION|REBATE|KICKBACK|INSURANCE/.test(incomeType) ? 'fee' : 'transfer';
};

async function open({ account, apiKey, key }: TradeKey): Promise<BrokerSession> {
  const api = account === 'demo' ? DEMO : REAL;
  const time = parse<{ serverTime: number }>(NAME, await ask(NAME, 'GET', `${api}/fapi/v1/time`));
  const offset = time.serverTime - Date.now();

  const read = <T,>(answer: { status: number; text: string }): T => {
    const data = parse<T & { code?: number; msg?: string }>(NAME, answer);
    if (answer.status >= 400) {
      const code = data.code ?? answer.status;
      throw new BrokerError(explain(code, data.msg ?? ''), code, answer.status >= 500 || UNSURE.includes(code));
    }
    return data;
  };
  const call = async <T,>(method: string, path: string, params: Params = {}, host = api): Promise<T> => {
    const query = toQuery({ ...params, recvWindow: 10_000, timestamp: Math.round(Date.now() + offset) });
    return read<T>(await ask(NAME, method, `${host}${path}?${query}&signature=${await signHex(key!, query)}`, { 'X-MBX-APIKEY': apiKey }));
  };
  const publicly = async <T,>(path: string, params: Params): Promise<T> => read<T>(await ask(NAME, 'GET', `${api}${path}?${toQuery(params)}`));

  const heldExits = async (symbol: string): Promise<HeldExit[]> =>
    (await call<Algo[]>('GET', '/fapi/v1/openAlgoOrders', { symbol }))
      .filter(o => (o.reduceOnly || o.closePosition) && /^(STOP|TAKE_PROFIT)_MARKET$/.test(o.orderType))
      .map(o => ({ id: String(o.algoId), [o.orderType === 'STOP_MARKET' ? 'stop' : 'target']: o.triggerPrice }));
  const cancelExits = (ids: string[]) => Promise.all(ids.map(algoId => call('DELETE', '/fapi/v1/algoOrder', { algoId })));
  const placeExit = (symbol: string, closing: 'BUY' | 'SELL', quantity: string | number) => (kind: 'stop' | 'target', price: string) =>
    call('POST', '/fapi/v1/algoOrder', {
      algoType: 'CONDITIONAL', symbol, side: closing, type: kind === 'stop' ? 'STOP_MARKET' : 'TAKE_PROFIT_MARKET', quantity, triggerPrice: price, reduceOnly: 'true',
    });
  /** The fees of a fill. Those paid in BNB are not in the account's currency, so they are worked out at the standard rate. */
  const feeOf = (t: Trade) => (/^USD/.test(t.commissionAsset) ? number(t.commission) : number(t.quoteQty) * STANDARD_FEE);
  const readRaw = (symbol: string) => call<{ symbol: string; positionAmt: string }[]>('GET', '/fapi/v3/positionRisk', { symbol });

  const readRights = () => call<Rights>('GET', '/sapi/v1/account/apiRestrictions', {}, 'https://api.binance.com');
  /** What is held in each market, below zero for a short. In Hedge Mode a market has one entry for each side. */
  const readHeld = async () => new Map((await call<{ symbol: string; positionSide?: string; positionAmt: string }[]>('GET', '/fapi/v3/positionRisk'))
    .filter(p => number(p.positionAmt) !== 0).map(p => [`${p.symbol}/${p.positionSide ?? 'BOTH'}`, number(p.positionAmt)]));

  return {
    check: async () => {
      if (account === 'real') {
        // Demo keys have no such list, and there is nothing to take out
        const rights = await readRights();
        if (canMoveMoney(rights)) {
          throw new BrokerError('This key can move money out of your account. Create one without withdrawals and transfers.', 'can-withdraw');
        }
        if (!rights.enableFutures) throw new BrokerError('This key cannot place trades. Allow Futures for it on Binance.', 'cannot-trade');
      }
      const { dualSidePosition } = await call<{ dualSidePosition: boolean }>('GET', '/fapi/v1/positionSide/dual');
      if (dualSidePosition) throw new BrokerError(explain(-4061, ''), -4061);
    },

    readRules: async symbol => {
      const [info, fee, config] = await Promise.all([
        publicly<{ symbols: { symbol: string; status: string; filters: Record<string, string>[] }[] }>('/fapi/v1/exchangeInfo', { symbol }),
        call<{ takerCommissionRate: string }>('GET', '/fapi/v1/commissionRate', { symbol }).catch(() => null),
        call<{ symbol: string; marginType: string }[]>('GET', '/fapi/v1/symbolConfig', { symbol }),
      ]);
      const item = info.symbols.find(s => s.symbol === symbol);
      if (item?.status !== 'TRADING') throw new BrokerError(`Binance does not offer ${symbol} right now.`, 'no-market');
      const filter = (type: string) => item.filters.find(f => f.filterType === type) ?? {};
      const lot = filter('LOT_SIZE');
      return {
        contract: {
          symbol, tick: filter('PRICE_FILTER').tickSize, step: lot.stepSize, minSize: number(lot.minQty),
          maxSize: Math.min(number(lot.maxQty) || Infinity, number(filter('MARKET_LOT_SIZE').maxQty) || Infinity), minValue: number(filter('MIN_NOTIONAL').notional),
        },
        takerFee: fee ? number(fee.takerCommissionRate) : STANDARD_FEE,
        isFeeExact: fee !== null,
        isIsolated: config.find(c => c.symbol === symbol)?.marginType === 'ISOLATED',
      };
    },

    readQuote: async (rules: AccountRules) => {
      const { symbol } = rules.contract;
      const [book, wallet, config, positions] = await Promise.all([
        publicly<{ bidPrice: string; askPrice: string }>('/fapi/v1/ticker/bookTicker', { symbol }),
        call<{ totalMarginBalance: string; availableBalance: string }>('GET', '/fapi/v3/account'),
        call<{ symbol: string; leverage: number }[]>('GET', '/fapi/v1/symbolConfig', { symbol }),
        readRaw(symbol),
      ]);
      if (!number(book.bidPrice) || !number(book.askPrice)) throw new BrokerError(`Binance has no price for ${symbol} right now.`, 'no-price');
      return {
        ...rules, bid: number(book.bidPrice), ask: number(book.askPrice), equity: number(wallet.totalMarginBalance), available: number(wallet.availableBalance),
        leverage: number(config.find(c => c.symbol === symbol)?.leverage) || null, isHedged: false, hasPosition: positions.some(p => number(p.positionAmt) !== 0),
        currency: 'USDT', rate: 1,
      };
    },

    sendEntry: async ({ contract: { symbol } }, direction, order, linkId) => {
      const side = direction === 'long' ? 'BUY' : 'SELL';
      // An exit left over from an earlier trade would close this one at the wrong price
      const old = await heldExits(symbol);
      if (old.length > 0) await cancelExits(old.map(o => o.id));
      const sent = await call<{ executedQty: string }>('POST', '/fapi/v1/order', {
        symbol, side, type: 'LIMIT', timeInForce: 'IOC', quantity: order.size, price: order.limit, newClientOrderId: linkId, newOrderRespType: 'RESULT',
      });
      if (!number(sent.executedQty)) return;
      // Binance takes no stop with the entry, so it follows at once. The app checks afterwards that it is there.
      const place = placeExit(symbol, side === 'BUY' ? 'SELL' : 'BUY', sent.executedQty);
      try {
        await place('stop', order.stop);
        if (order.target) await place('target', order.target);
      } catch (e) {
        console.error('Binance did not take an exit', e);
      }
    },

    findOrder: async (symbol, linkId) => {
      try {
        const order = await call<{ orderId: number; status: string; executedQty: string; avgPrice: string; time: number }>('GET', '/fapi/v1/order', { symbol, origClientOrderId: linkId });
        if (/^(NEW|PARTIALLY_FILLED)$/.test(order.status)) return null;
        return { orderId: String(order.orderId), size: number(order.executedQty), price: number(order.avgPrice), fee: null, at: order.time };
      } catch (e) {
        if (e instanceof BrokerError && e.code === -2013) return undefined;
        throw e;
      }
    },

    readPositions: symbols => Promise.all(symbols.map(async symbol => {
      const [raw, held] = await Promise.all([readRaw(symbol), heldExits(symbol)]);
      const amount = number(raw.find(p => number(p.positionAmt) !== 0)?.positionAmt);
      return { symbol, direction: amount < 0 ? 'short' : 'long', size: Math.abs(amount), stopLoss: stopOf(held), takeProfit: targetOf(held), trailing: null } satisfies OpenPosition;
    })).then(all => all.filter(p => p.size > 0)),

    setExits: async ({ symbol, direction, size }, exits) =>
      swapExits(await heldExits(symbol), exits, { place: placeExit(symbol, direction === 'long' ? 'SELL' : 'BUY', size), cancel: cancelExits }),

    closePosition: async ({ symbol, direction, size }) => {
      await call('POST', '/fapi/v1/order', { symbol, side: direction === 'long' ? 'SELL' : 'BUY', type: 'MARKET', quantity: size, reduceOnly: 'true' });
      await heldExits(symbol).then(held => cancelExits(held.map(h => h.id))).catch(() => undefined); // tried again before the next trade
    },

    readClosing: async (symbol, direction, openedAt) => {
      const trades: Trade[] = [];
      // One request answers for at most 7 days
      for (let start = openedAt - 1000; start < Date.now(); start += 7 * DAY) {
        trades.push(...await call<Trade[]>('GET', '/fapi/v1/userTrades', { symbol, startTime: start, endTime: start + 7 * DAY - 1, limit: 1000 }));
      }
      const exits = trades.filter(t => t.side === (direction === 'long' ? 'SELL' : 'BUY') && t.time >= openedAt);
      if (exits.length === 0) return null;
      const sum = (list: Trade[], pick: (trade: Trade) => number) => list.reduce((total, trade) => total + pick(trade), 0);
      const size = sum(exits, t => number(t.qty));
      const fees = sum(trades, feeOf);
      await heldExits(symbol).then(held => cancelExits(held.map(h => h.id))).catch(() => undefined);
      return { size, price: sum(exits, t => number(t.price) * number(t.qty)) / size, profit: sum(exits, t => number(t.realizedPnl)) - fees, fees, at: Math.max(...exits.map(t => t.time)) };
    },

    checkImport: async () => {
      const rights = await readRights();
      if (canMoveMoney(rights)) throw new BrokerError('This key can move money out of your account. Create one with only Reading allowed.', 'can-withdraw');
      if (rights.enableFutures || rights.enableSpotAndMarginTrading) throw new BrokerError('This key can place trades. For your safety, create one with only Reading allowed.', 'can-trade');
      await readHeld();
    },

    readHistory: async (since, until, onProgress) => {
      // Trades can only be asked for one market at a time, so the account's ledger tells which markets there were
      const markets = new Set<string>();
      for (let start = since; start < until;) {
        const rows = await call<{ symbol: string; time: number }[]>('GET', '/fapi/v1/income', { startTime: start, endTime: until, limit: 1000 });
        rows.forEach(row => { if (row.symbol) markets.add(row.symbol); });
        if (rows.length < 1000) break;
        start = Math.max(...rows.map(row => row.time), start) + 1;
      }
      const before = await readHeld();
      before.forEach((_size, book) => markets.add(book.split('/')[0]));

      const weeks: [number, number][] = [];
      for (let start = since; start < until; start += 7 * DAY) weeks.push([start, Math.min(start + 7 * DAY - 1, until)]);
      const all: Trade[] = [];
      let done = 0;
      for (const symbol of markets) {
        for (const [from, to] of weeks) {
          for (let start = from; start <= to;) {
            const rows = await call<Trade[]>('GET', '/fapi/v1/userTrades', { symbol, startTime: start, endTime: to, limit: 1000 });
            all.push(...rows);
            if (rows.length < 1000) break;
            start = Math.max(...rows.map(row => row.time), start); // several can share a moment, and doubles are dropped below
            if (rows.every(row => row.time === start)) break;
          }
          onProgress?.((++done / (markets.size * weeks.length)) * 0.8);
          if (markets.size * weeks.length > 30) await pause(); // stays well below what Binance allows in a minute
        }
      }
      const held = await readHeld();
      if (held.size !== before.size || [...held].some(([book, size]) => before.get(book) !== size)) {
        throw new BrokerError('A trade was opened or closed on Binance while the app was reading. It tries again soon.', 'moved');
      }

      const books = new Map<string, Trade[]>();
      new Map(all.map(t => [`${t.symbol}/${t.id}`, t])).forEach(t => {
        const book = `${t.symbol}/${t.positionSide ?? 'BOTH'}`;
        books.set(book, [...books.get(book) ?? [], t]);
      });
      let startedEarlier = 0;
      let openSince: number | undefined;
      const trades: HistoryTrade[] = [];
      books.forEach((list, book) => {
        const fills = list.sort((a, b) => a.time - b.time || a.id - b.id).map(t => ({
          symbol: t.symbol, side: t.side === 'BUY' ? 'Buy' as const : 'Sell' as const, orderId: String(t.orderId), price: number(t.price), size: number(t.qty), at: t.time, profit: number(t.realizedPnl), fee: feeOf(t),
        }));
        const split = splitFills(fills, held.get(book) ?? 0);
        const joined = joinFills(split.fills);
        startedEarlier += split.startedEarlier;
        if (joined.openSince) openSince = Math.min(openSince ?? Infinity, joined.openSince);
        trades.push(...joined.finished.map(p => ({
          key: `binance:${p.symbol}:${p.direction}:${[...p.openOrders][0]}`, market: p.symbol, symbol: p.symbol, direction: p.direction, volume: roundPrice(p.opened),
          entryPrice: roundPrice(p.openedValue / p.opened), exitPrice: roundPrice(p.closedValue / p.closed), openedAt: p.openedAt, closedAt: p.closedAt, timesAreUtc: true,
          profit: Number((p.profit - p.fees).toFixed(2)), fees: Number(p.fees.toFixed(4)),
        })));
      });

      // Only the weeks in which a trade was opened can hold its first stop
      const stops: PlacedStop[] = [];
      const asked = new Map<string, [string, number, number]>();
      trades.forEach(t => weeks.filter(([from, to]) => to >= t.openedAt - 5000 && from <= t.closedAt).slice(0, 2).forEach(([from, to]) => asked.set(`${t.market}/${from}`, [t.market, from, to])));
      for (const [symbol, startTime, endTime] of asked.values()) {
        // A trade without its stop is still worth having
        const rows = await call<Algo[]>('GET', '/fapi/v1/allAlgoOrders', { symbol, startTime, endTime, limit: 1000 }).catch(() => []);
        stops.push(...rows.filter(o => /^STOP(_MARKET)?$/.test(o.orderType) && (o.reduceOnly || o.closePosition)).map(o => ({
          market: o.symbol, direction: o.side === 'SELL' ? 'long' as const : 'short' as const, price: number(o.triggerPrice), at: o.createTime,
        })));
        if (asked.size > 30) await pause();
      }
      onProgress?.(1);
      return { trades: trades.map(t => ({ ...t, ...findStop(stops, t) })), startedEarlier, openSince, currency: 'USDT' };
    },

    readAccount: async () => {
      const wallet = await call<{ totalMarginBalance: string; totalUnrealizedProfit: string; availableBalance: string }>('GET', '/fapi/v3/account');
      return { currency: 'USDT', equity: number(wallet.totalMarginBalance), openProfit: number(wallet.totalUnrealizedProfit), available: number(wallet.availableBalance) };
    },

    readLedger: async since => {
      const found = new Map<string, Income>();
      // Oldest first. The last moment of a page is asked for again, as the page may have ended in the middle of it.
      for (let start = since; ;) {
        const page = await call<Income[]>('GET', '/fapi/v1/income', { startTime: start, limit: 1000 });
        page.forEach(i => found.set([i.incomeType, i.tranId, i.tradeId, i.asset, i.symbol].join(), i));
        if (page.length < 1000) break;
        start = Math.max(start + 1, page[page.length - 1].time);
      }
      const all = [...found.values()];
      // Fees can be paid in BNB, and then count at what it is worth now
      const bnb = all.some(i => i.asset === 'BNB') ? number((await publicly<{ price: string }>('/fapi/v1/ticker/price', { symbol: 'BNBUSDT' })).price) : 0;
      return all.flatMap(({ incomeType, income, asset, time }) => {
        const kind = kindOf(incomeType);
        const worth = isDollar(asset) ? 1 : asset === 'BNB' && kind !== 'transfer' ? bnb : 0;
        return entriesOf(time, { [kind]: number(income) * worth });
      });
    },
  };
}

export const binance: Broker = {
  id: 'binance', name: NAME, offers: 'Crypto futures', open, canTrail: false, sendsStopWithEntry: false, demoHasRegions: false, hash: 'SHA-256', standardFee: '0.05%',
  symbols: { btc: 'BTCUSDT', eth: 'ETHUSDT', sol: 'SOLUSDT', xrp: 'XRPUSDT', gold: 'PAXGUSDT' },
  regions: { global: { name: 'Binance (binance.com)', api: REAL, site: 'https://www.binance.com' } },
  labels: { apiKey: 'API key', secret: 'API secret' },
  keyPage: { demo: 'https://demo.binance.com', real: 'https://www.binance.com/en/my/settings/api-management' },
  steps: {
    demo: ['Log in to Binance Demo Trading and open API Management there.', 'Create a system-generated key with no IP restriction.', 'Paste the key and its secret here.'],
    real: ['Open API Management on Binance and create a system-generated key.', 'Allow Reading and Futures only. Leave withdrawals and transfers off, or the app will refuse it.', 'Paste the key and its secret here.'],
  },
  seesWithdrawals: { demo: true, real: true },
  historyDays: 89, // Binance keeps three months
  importSteps: ['Open API Management on Binance and create a system-generated key.', 'Leave only Reading ticked, with no IP restriction.', 'Paste the key and its secret here.'],
};
