import { buildTrades, BYBIT_REGIONS, BybitError, BybitRegion, openClient, readHistory } from '../bybit';
import { Broker, BrokerSession, entriesOf, Exits, isDollar, number, OpenPosition, TradeKey } from './broker';

// Places and follows futures trades on Bybit. The requests themselves are in ../bybit.ts, which the import uses too.

const DEMO_API = 'https://api-demo.bybit.com';
const STANDARD_TAKER_FEE = 0.00055;
const category = 'linear';

interface BybitPosition {
  symbol: string;
  side: 'Buy' | 'Sell' | '';
  size: string;
  positionIdx: number;
  leverage: string;
  stopLoss: string;
  takeProfit: string;
  trailingStop: string;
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

interface LogRow { type: string; category: string; currency: string; transactionTime: string; cashFlow: string; fee: string; funding: string; change: string }
/** The longest period that Bybit answers for in one request. */
const WINDOW = 7 * 86_400_000;

const FINISHED = /^(Filled|Cancelled|PartiallyFilledCanceled|Rejected|Deactivated)$/;

async function open({ account, region, apiKey, key }: TradeKey): Promise<BrokerSession> {
  const client = await openClient(account === 'demo' ? DEMO_API : BYBIT_REGIONS[region as BybitRegion].api, apiKey, key!);

  const readRaw = async (symbol: string, side: string): Promise<BybitPosition> => {
    const position = (await client.get<{ list: BybitPosition[] }>('/v5/position/list', { category, symbol })).list.find(p => p.side === side && number(p.size) > 0);
    if (!position) throw new BybitError('This trade is no longer open on Bybit.', 'closed');
    return position;
  };
  const sideOf = (direction: OpenPosition['direction']) => (direction === 'long' ? 'Buy' : 'Sell');

  return {
    check: async () => {
      const info = await client.get<{ readOnly: number; permissions?: Record<string, string[]> }>('/v5/user/query-api');
      if (info.permissions?.Wallet?.length) {
        throw new BybitError('This key can move money out of your account. Create one without any wallet, transfer or withdrawal permission.', 'can-withdraw');
      }
      const contract = info.permissions?.ContractTrade ?? [];
      if (info.readOnly !== 0 || !contract.includes('Order') || !contract.includes('Position')) {
        throw new BybitError('This key cannot place trades. Create one set to Read-Write with Orders and Positions ticked.', 'cannot-trade');
      }
    },

    readRules: async symbol => {
      const [found, fee, info] = await Promise.all([
        client.get<{ list: { symbol: string; status: string; priceFilter: { tickSize: string }; lotSizeFilter: { qtyStep: string; minOrderQty: string; maxOrderQty: string; minNotionalValue?: string } }[] }>('/v5/market/instruments-info', { category, symbol }),
        // Demo accounts do not offer this
        client.get<{ list: { takerFeeRate: string }[] }>('/v5/account/fee-rate', { category, symbol }).catch(() => null),
        client.get<{ marginMode: string }>('/v5/account/info'),
      ]);
      const item = found.list[0];
      if (item?.status !== 'Trading') throw new BybitError(`Bybit does not offer ${symbol} right now.`, 'no-market');
      const { qtyStep, minOrderQty, maxOrderQty, minNotionalValue } = item.lotSizeFilter;
      const rate = fee?.list[0]?.takerFeeRate;
      return {
        contract: { symbol, tick: item.priceFilter.tickSize, step: qtyStep, minSize: number(minOrderQty), maxSize: number(maxOrderQty) || Infinity, minValue: number(minNotionalValue) },
        takerFee: rate ? Number(rate) : STANDARD_TAKER_FEE,
        isFeeExact: Boolean(rate),
        isIsolated: info.marginMode === 'ISOLATED_MARGIN',
      };
    },

    readQuote: async rules => {
      const { symbol } = rules.contract;
      const [ticker, wallet, positions] = await Promise.all([
        client.get<{ list: { bid1Price: string; ask1Price: string }[] }>('/v5/market/tickers', { category, symbol }),
        client.get<{ list: { totalEquity: string; totalAvailableBalance: string; coin: { coin: string; equity: string }[] }[] }>('/v5/account/wallet-balance', { accountType: 'UNIFIED' }),
        client.get<{ list: BybitPosition[] }>('/v5/position/list', { category, symbol }),
      ]);
      const wealth = wallet.list[0];
      const { bid1Price, ask1Price } = ticker.list[0] ?? {};
      if (!number(bid1Price) || !number(ask1Price)) throw new BybitError(`Bybit has no price for ${symbol} right now.`, 'no-price');
      return {
        ...rules,
        bid: number(bid1Price),
        ask: number(ask1Price),
        equity: number(wealth?.totalEquity) || number(wealth?.coin.find(c => c.coin === 'USDT')?.equity),
        available: wealth?.totalAvailableBalance ? Number(wealth.totalAvailableBalance) : null,
        leverage: number(positions.list[0]?.leverage) || null,
        isHedged: positions.list.some(p => p.positionIdx > 0),
        hasPosition: positions.list.some(p => number(p.size) > 0),
        currency: 'USD', rate: 1,
      };
    },

    // The stop goes in with the entry, so there is no moment without one
    sendEntry: (quote, direction, order, linkId) => client.post('/v5/order/create', {
      category, symbol: quote.contract.symbol, side: sideOf(direction), orderType: 'Limit', timeInForce: 'IOC',
      qty: order.size, price: order.limit, orderLinkId: linkId, positionIdx: quote.isHedged ? (direction === 'long' ? 1 : 2) : 0,
      stopLoss: order.stop, ...(order.target === null ? {} : { takeProfit: order.target }), tpslMode: 'Full',
    }),

    findOrder: async (symbol, linkId) => {
      const query = { category, symbol, orderLinkId: linkId };
      const read = async (path: string) => (await client.get<{ list: RawOrder[] }>(path, query)).list[0];
      const order = await read('/v5/order/realtime') ?? await read('/v5/order/history');
      if (!order) return undefined;
      if (!FINISHED.test(order.orderStatus)) return null;
      const fee = order.cumFeeDetail && Object.keys(order.cumFeeDetail).length > 0
        ? Object.values(order.cumFeeDetail).reduce((sum, paid) => sum + number(paid), 0)
        : number(order.cumExecFee) || null;
      return { orderId: order.orderId, size: number(order.cumExecQty), price: number(order.avgPrice), fee, at: Number(order.createdTime) };
    },

    readPositions: async symbols =>
      (await client.get<{ list: BybitPosition[] }>('/v5/position/list', { category, settleCoin: 'USDT', limit: '200' })).list
        .filter(p => symbols.includes(p.symbol) && number(p.size) > 0)
        .map(p => ({
          symbol: p.symbol, direction: p.side === 'Buy' ? 'long' : 'short', size: number(p.size),
          stopLoss: number(p.stopLoss) || null, takeProfit: number(p.takeProfit) || null, trailing: number(p.trailingStop) || null,
        })),

    setExits: async ({ symbol, direction }, { stopLoss, takeProfit, trailingStop }: Exits) => {
      const { positionIdx } = await readRaw(symbol, sideOf(direction));
      try {
        // Zero removes one
        await client.post('/v5/position/trading-stop', {
          category, symbol, positionIdx, tpslMode: 'Full',
          ...(stopLoss !== undefined && { stopLoss }), ...(takeProfit !== undefined && { takeProfit: takeProfit ?? '0' }), ...(trailingStop !== undefined && { trailingStop: trailingStop ?? '0' }),
        });
      } catch (e) {
        if (!(e instanceof BybitError && e.code === 34040)) throw e; // 34040: it was like this already
      }
    },

    closePosition: async ({ symbol, direction }) => {
      const { size, positionIdx } = await readRaw(symbol, sideOf(direction));
      return client.post('/v5/order/create', { category, symbol, side: direction === 'long' ? 'Sell' : 'Buy', orderType: 'Market', qty: size, reduceOnly: true, positionIdx });
    },

    readClosing: async (symbol, direction, openedAt) => {
      const { list } = await client.get<{ list: { closedSize: string; cumEntryValue: string; cumExitValue: string; closedPnl: string; createdTime: string; updatedTime: string }[] }>(
        '/v5/position/closed-pnl', { category, symbol, limit: '100' });
      const rows = list.filter(row => Number(row.createdTime) >= openedAt);
      if (rows.length === 0) return null;
      const sum = (pick: (row: typeof rows[number]) => string) => rows.reduce((total, row) => total + number(pick(row)), 0);
      const size = sum(r => r.closedSize);
      const exitValue = sum(r => r.cumExitValue);
      const profit = sum(r => r.closedPnl);
      const gross = (exitValue - sum(r => r.cumEntryValue)) * (direction === 'long' ? 1 : -1);
      return { size, price: exitValue / size, profit, fees: gross - profit, at: Math.max(...rows.map(r => Number(r.updatedTime))) };
    },

    checkImport: async () => {
      const info = await client.get<{ readOnly: number }>('/v5/user/query-api');
      if (info.readOnly !== 1) throw new BybitError('This key can place trades. For your safety, create one set to Read-Only and use that instead.', 'can-trade');
    },

    readHistory: async (since, until, onProgress) => ({ ...buildTrades(await readHistory(client.get, since, until, onProgress)), currency: 'USD' }),

    readAccount: async () => {
      const { list: [wealth] } = await client.get<{ list: { totalEquity: string; totalAvailableBalance: string; totalPerpUPL: string; coin: { coin: string; equity: string; unrealisedPnl: string }[] }[] }>(
        '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
      const usdt = wealth?.coin.find(c => c.coin === 'USDT');
      return {
        currency: 'USD', equity: number(wealth?.totalEquity) || number(usdt?.equity), openProfit: number(wealth?.totalPerpUPL) || number(usdt?.unrealisedPnl),
        available: wealth?.totalAvailableBalance ? Number(wealth.totalAvailableBalance) : null,
      };
    },

    readLedger: async since => {
      const now = Date.now();
      const starts = Array.from({ length: Math.ceil((now - since) / WINDOW) }, (_, i) => since + i * WINDOW);
      const rows: LogRow[] = [];
      const readWindows = async () => {
        for (let start = starts.shift(); start !== undefined; start = starts.shift()) {
          let cursor: string | undefined;
          do {
            const page = await client.get<{ list: LogRow[]; nextPageCursor?: string }>('/v5/account/transaction-log', {
              accountType: 'UNIFIED', startTime: String(start), endTime: String(Math.min(now, start + WINDOW - 1)), limit: '50', ...(cursor && { cursor }),
            });
            rows.push(...page.list);
            cursor = (page.list.length > 0 && page.nextPageCursor) || undefined;
          } while (cursor);
        }
      };
      await Promise.all([1, 2, 3, 4].map(readWindows));
      // Swapping one coin for another makes the account neither larger nor smaller
      return rows.filter(r => isDollar(r.currency) && r.category !== 'spot' && !/^CURRENCY/.test(r.type)).flatMap(({ type, transactionTime, cashFlow, fee, funding, change }) => {
        const at = Number(transactionTime);
        if (/^(TRADE|SETTLEMENT|DELIVERY|LIQUIDATION|ADL)$/.test(type)) return entriesOf(at, { trade: number(cashFlow), fee: -number(fee), funding: number(funding) });
        return entriesOf(at, { [/INTEREST|FEE/.test(type) ? 'fee' : 'transfer']: number(change) });
      });
    },
  };
}

export const bybit: Broker = {
  id: 'bybit', name: 'Bybit', offers: 'Crypto futures', open, canTrail: true, sendsStopWithEntry: true, demoHasRegions: false, hash: 'SHA-256', standardFee: '0.055%',
  symbols: { btc: 'BTCUSDT', eth: 'ETHUSDT', sol: 'SOLUSDT', xrp: 'XRPUSDT', gold: 'PAXGUSDT' },
  regions: BYBIT_REGIONS,
  labels: { apiKey: 'API key', secret: 'API secret' },
  keyPage: { demo: 'https://www.bybit.com', real: 'https://www.bybit.com/app/user/api-management' },
  steps: {
    demo: ['Log in to Bybit on a computer and switch to Demo Trading.', 'While in demo, point at your profile picture, choose API and create a system-generated key.', 'Set it to Read-Write and tick only Orders and Positions. Leave transfers and withdrawals off, or the app will refuse it.', 'Paste the key and its secret here.'],
    real: ['Open API management on Bybit and create a system-generated key with no IP restriction.', 'Set it to Read-Write and tick only Orders and Positions. Leave transfers and withdrawals off, or the app will refuse it.', 'Paste the key and its secret here.'],
  },
  seesWithdrawals: { demo: true, real: true },
  historyDays: 365,
  importSteps: ['Open API management on Bybit in a browser and create a system-generated key.', 'Set it to Read-Only, with no IP restriction, and tick Orders and Positions.', 'Paste the key and its secret here. Bybit shows the secret only once.'],
};
