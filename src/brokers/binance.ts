import { AccountRules, Broker, BrokerError, BrokerSession, number, OpenPosition, TradeKey } from './broker';
import { HeldExit, stopOf, swapExits, targetOf } from './exits';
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
    default: return `Binance answered: ${message || `error ${code}`}`;
  }
};
/** Binance gave up on these itself, so the order may have gone through all the same. */
const UNSURE = [-1000, -1006, -1007];

interface Trade { orderId: number; side: string; price: string; qty: string; quoteQty: string; realizedPnl: string; commission: string; commissionAsset: string; time: number }
interface Algo { algoId: number; orderType: string; triggerPrice: string; reduceOnly: boolean; closePosition: boolean }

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
  const readRaw = (symbol: string) => call<{ symbol: string; positionAmt: string }[]>('GET', '/fapi/v3/positionRisk', { symbol });

  return {
    check: async () => {
      if (account === 'real') {
        // Demo keys have no such list, and there is nothing to take out
        const rights = await call<{ enableWithdrawals: boolean; enableInternalTransfer: boolean; permitsUniversalTransfer: boolean; enableFutures: boolean }>('GET', '/sapi/v1/account/apiRestrictions', {}, 'https://api.binance.com');
        if (rights.enableWithdrawals || rights.enableInternalTransfer || rights.permitsUniversalTransfer) {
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
      // Fees paid in BNB are not in the account's currency, so those are worked out at the standard rate
      const fees = sum(trades, t => (/^USD/.test(t.commissionAsset) ? number(t.commission) : number(t.quoteQty) * STANDARD_FEE));
      await heldExits(symbol).then(held => cancelExits(held.map(h => h.id))).catch(() => undefined);
      return { size, price: sum(exits, t => number(t.price) * number(t.qty)) / size, profit: sum(exits, t => number(t.realizedPnl)) - fees, fees, at: Math.max(...exits.map(t => t.time)) };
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
};
