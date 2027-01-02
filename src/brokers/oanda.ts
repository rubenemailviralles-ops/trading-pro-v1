import type { HistoryTrade } from './history';
import { Broker, BrokerError, BrokerSession, entriesOf, number, OpenPosition, plain, TradeKey } from './broker';
import { ask, Params, parse, toQuery } from './http';

// Currencies on OANDA. https://developer.oanda.com/rest-live-v20/introduction/

const NAME = 'OANDA';
const REAL = 'https://api-fxtrade.oanda.com';
const DEMO = 'https://api-fxpractice.oanda.com';

interface Trade {
  id: string;
  instrument: string;
  price: string;
  openTime: string;
  initialUnits: string;
  currentUnits: string;
  realizedPL: string;
  financing: string;
  dividendAdjustment?: string;
  averageClosePrice?: string;
  closeTime?: string;
  stopLossOrder?: { price: string };
  takeProfitOrder?: { price: string };
  trailingStopLossOrder?: { distance: string };
}
interface Reject { errorMessage?: string; errorCode?: string; orderRejectTransaction?: { rejectReason?: string } }

interface Transaction { time: string; pl?: string; commission?: string; guaranteedExecutionFee?: string; financing?: string; dividendAdjustment?: string; amount?: string }

const explain = (status: number, { errorMessage, errorCode, orderRejectTransaction }: Reject): string => {
  if (status === 401) return 'OANDA does not accept this token. Copy it again, and check that it belongs to this account: demo and real each have their own.';
  if (status === 403) return 'This token is not allowed to do that.';
  const reason = orderRejectTransaction?.rejectReason ?? errorCode;
  if (reason === 'INSUFFICIENT_MARGIN') return 'There is not enough free balance on OANDA for this trade.';
  return `OANDA answered: ${errorMessage || reason || `error ${status}`}`;
};

/** A trade that was open for longer than this before the last sync can be missed. */
const KEPT_OPEN_MS = 90 * 86_400_000;

const directionOf = (units: string) => (number(units) < 0 ? 'short' : 'long');

async function open({ account, apiKey, accountId }: TradeKey): Promise<BrokerSession> {
  const api = account === 'demo' ? DEMO : REAL;
  const call = async <T,>(method: 'GET' | 'POST' | 'PUT', path: string, params: Params = {}, body?: unknown): Promise<T> => {
    const query = toQuery(params);
    const answer = await ask(NAME, method, `${api}/v3${path}${query ? `?${query}` : ''}`, { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body === undefined ? undefined : JSON.stringify(body));
    const data = parse<T & Reject>(NAME, answer);
    if (answer.status >= 400) throw new BrokerError(explain(answer.status, data), answer.status, answer.status >= 500);
    return data;
  };

  const { accounts } = await call<{ accounts: { id: string; tags?: string[] }[] }>('GET', '/accounts');
  // Accounts that belong to MetaTrader cannot be used this way
  const usable = accounts.filter(a => !a.tags?.some(tag => /MT[45]/i.test(tag)));
  if (usable.length === 0) throw new BrokerError('This token has no OANDA account that apps can trade on.', 'no-account');
  const own = accountId ? usable.find(a => a.id === accountId) : usable[0];
  // Real money never goes to an account that the trader did not pick
  if (!own || (account === 'real' && !accountId && usable.length > 1)) {
    throw new BrokerError(`${own ? 'This token opens several OANDA accounts' : 'This token does not open that account'}. Connect it again with the number of the one to trade on: ${usable.map(a => a.id).join(', ')}.`, 'which-account');
  }
  const home = `/accounts/${own.id}`;

  const openTrades = async (symbols: string[]): Promise<Trade[]> =>
    (await call<{ trades: Trade[] }>('GET', `${home}/openTrades`)).trades.filter(t => symbols.includes(t.instrument));
  const tradeOf = async ({ symbol, direction }: OpenPosition): Promise<Trade> => {
    const trade = (await openTrades([symbol])).find(t => directionOf(t.currentUnits) === direction);
    if (!trade) throw new BrokerError('This trade is no longer open on OANDA.', 'closed');
    return trade;
  };

  return {
    check: async () => { await call('GET', `${home}/summary`); },

    readRules: async symbol => {
      const { instruments: [item] } = await call<{ instruments: { displayPrecision: number; tradeUnitsPrecision: number; minimumTradeSize: string; maximumOrderUnits: string }[] }>('GET', `${home}/instruments`, { instruments: symbol });
      if (!item) throw new BrokerError(`OANDA does not offer ${symbol} on your account.`, 'no-market');
      return {
        contract: {
          symbol, tick: plain(10 ** -item.displayPrecision), step: plain(10 ** -item.tradeUnitsPrecision), minSize: number(item.minimumTradeSize), maxSize: number(item.maximumOrderUnits) || Infinity, minValue: 0,
        },
        takerFee: 0, isFeeExact: true, isIsolated: false, // its fee is the gap between the two prices, which the size counts already
      };
    },

    readQuote: async rules => {
      const { symbol } = rules.contract;
      const [pricing, { account: wallet }, trades, instrument] = await Promise.all([
        call<{ prices: { status?: string; tradeable?: boolean; bids: { price: string }[]; asks: { price: string }[] }[]; homeConversions?: { currency: string; accountLoss: string }[] }>(
          'GET', `${home}/pricing`, { instruments: symbol, includeHomeConversions: 'true' }),
        call<{ account: { currency: string; NAV: string; marginAvailable: string } }>('GET', `${home}/summary`),
        openTrades([symbol]),
        call<{ instruments: { marginRate: string }[] }>('GET', `${home}/instruments`, { instruments: symbol }),
      ]);
      const [price] = pricing.prices;
      if (!price?.bids.length || !price.asks.length || price.tradeable === false || (price.status && price.status !== 'tradeable')) {
        throw new BrokerError(`The ${symbol.replace('_', '/')} market is closed on OANDA right now.`, 'no-price');
      }
      const marginRate = number(instrument.instruments[0]?.marginRate);
      const quoted = symbol.split('_')[1];
      return {
        ...rules, bid: number(price.bids[0].price), ask: number(price.asks[0].price), equity: number(wallet.NAV), available: number(wallet.marginAvailable),
        leverage: marginRate ? Math.round(1 / marginRate) : null, isHedged: false, hasPosition: trades.length > 0, currency: wallet.currency,
        rate: quoted === wallet.currency ? 1 : number(pricing.homeConversions?.find(c => c.currency === quoted)?.accountLoss),
      };
    },

    sendEntry: ({ contract: { symbol } }, direction, order, linkId) => call('POST', `${home}/orders`, {}, {
      order: {
        type: 'MARKET', instrument: symbol, units: `${direction === 'long' ? '' : '-'}${order.size}`, timeInForce: 'FOK', priceBound: order.limit, positionFill: 'OPEN_ONLY',
        stopLossOnFill: { price: order.stop, timeInForce: 'GTC' }, ...(order.target && { takeProfitOnFill: { price: order.target, timeInForce: 'GTC' } }), clientExtensions: { id: linkId },
      },
    }),

    findOrder: async (_symbol, linkId) => {
      try {
        const { order } = await call<{ order: { id: string; state: string; createTime: string; fillingTransactionID?: string } }>('GET', `${home}/orders/@${linkId}`);
        if (order.state === 'PENDING' || order.state === 'TRIGGERED') return null;
        const at = Date.parse(order.createTime);
        if (!order.fillingTransactionID) return { orderId: order.id, size: 0, price: 0, fee: 0, at };
        const { transaction } = await call<{ transaction: { price: string; units: string; commission?: string; tradeOpened?: { units: string; price?: string } } }>('GET', `${home}/transactions/${order.fillingTransactionID}`);
        return { orderId: order.id, size: Math.abs(number(transaction.tradeOpened?.units ?? transaction.units)), price: number(transaction.tradeOpened?.price ?? transaction.price), fee: Math.abs(number(transaction.commission)), at };
      } catch (e) {
        if (e instanceof BrokerError && e.code === 404) return undefined;
        throw e;
      }
    },

    readPositions: async symbols => (await openTrades(symbols)).map(t => ({
      symbol: t.instrument, direction: directionOf(t.currentUnits), size: Math.abs(number(t.currentUnits)), stopLoss: number(t.stopLossOrder?.price) || null,
      takeProfit: number(t.takeProfitOrder?.price) || null, trailing: number(t.trailingStopLossOrder?.distance) || null,
    })),

    setExits: async (position, { stopLoss, takeProfit, trailingStop }) => {
      const { id } = await tradeOf(position);
      await call('PUT', `${home}/trades/${id}/orders`, {}, {
        ...(stopLoss && { stopLoss: { price: stopLoss, timeInForce: 'GTC' } }),
        ...(takeProfit !== undefined && { takeProfit: takeProfit && { price: takeProfit, timeInForce: 'GTC' } }),
        ...(trailingStop !== undefined && { trailingStopLoss: trailingStop && { distance: trailingStop, timeInForce: 'GTC' } }),
      });
    },

    closePosition: async position => call('PUT', `${home}/trades/${(await tradeOf(position)).id}/close`, {}, { units: 'ALL' }),

    readClosing: async (symbol, direction, openedAt) => {
      const { trades } = await call<{ trades: Trade[] }>('GET', `${home}/trades`, { instrument: symbol, state: 'CLOSED', count: 100 });
      const trade = trades.filter(t => directionOf(t.initialUnits) === direction && Date.parse(t.openTime) >= openedAt - 1000).sort((a, b) => Date.parse(a.openTime) - Date.parse(b.openTime))[0];
      if (!trade) return null;
      const held = number(trade.financing) + number(trade.dividendAdjustment); // the cost of keeping it overnight
      return { size: Math.abs(number(trade.initialUnits)), price: number(trade.averageClosePrice), profit: number(trade.realizedPL) + held, fees: -held, at: Date.parse(trade.closeTime!) };
    },

    // Every OANDA token can trade, so there is nothing to refuse
    checkImport: async () => { await call('GET', `${home}/summary`); },

    readHistory: async (since, _until, onProgress) => {
      const { account: { currency } } = await call<{ account: { currency: string } }>('GET', `${home}/summary`);
      const rows: Trade[] = [];
      // Sorted by when they were opened, so a page further is read in case an older trade was closed only now
      for (let beforeID: string | undefined; ;) {
        const { trades } = await call<{ trades: Trade[] }>('GET', `${home}/trades`, { state: 'CLOSED', count: 500, beforeID });
        rows.push(...trades);
        const last = trades.at(-1);
        if (!last || trades.length < 500 || Date.parse(last.openTime) < since - KEPT_OPEN_MS) break;
        beforeID = last.id;
      }
      onProgress?.(1);
      const trades = rows.filter(t => t.closeTime && Date.parse(t.closeTime) >= since).map((t): HistoryTrade => {
        const held = number(t.financing) + number(t.dividendAdjustment);
        const direction = directionOf(t.initialUnits);
        return {
          key: `oanda:${t.instrument}:${direction}:${t.id}`, market: t.instrument, symbol: t.instrument.replace('_', '/'), direction, volume: Math.abs(number(t.initialUnits)),
          entryPrice: number(t.price), exitPrice: number(t.averageClosePrice), stopLoss: number(t.stopLossOrder?.price) || undefined, takeProfit: number(t.takeProfitOrder?.price) || undefined,
          openedAt: Date.parse(t.openTime), closedAt: Date.parse(t.closeTime!), timesAreUtc: true, profit: Number((number(t.realizedPL) + held).toFixed(2)), fees: Number((-held).toFixed(4)),
        };
      });
      return { trades, startedEarlier: 0, currency };
    },

    readAccount: async () => {
      const { account: wallet } = await call<{ account: { currency: string; NAV: string; unrealizedPL: string; marginAvailable: string } }>('GET', `${home}/summary`);
      return { currency: wallet.currency, equity: number(wallet.NAV), openProfit: number(wallet.unrealizedPL), available: number(wallet.marginAvailable) };
    },

    readLedger: async since => {
      const type = 'ORDER_FILL,TRANSFER_FUNDS,DAILY_FINANCING,DIVIDEND_ADJUSTMENT';
      const { pages } = await call<{ pages: string[] }>('GET', `${home}/transactions`, { from: new Date(since).toISOString(), to: new Date().toISOString(), pageSize: 1000, type });
      const rows: Transaction[] = [];
      for (const page of pages) {
        const { from, to } = Object.fromEntries(new URL(page).searchParams);
        rows.push(...(await call<{ transactions: Transaction[] }>('GET', `${home}/transactions/idrange`, { from, to, type })).transactions);
      }
      return rows.flatMap(t => entriesOf(Date.parse(t.time), {
        trade: number(t.pl), fee: -Math.abs(number(t.commission)) - Math.abs(number(t.guaranteedExecutionFee)),
        funding: number(t.financing) + number(t.dividendAdjustment), transfer: number(t.amount),
      }));
    },
  };
}

export const oanda: Broker = {
  id: 'oanda', name: NAME, offers: 'Currencies', open, canTrail: true, sendsStopWithEntry: true, demoHasRegions: false, standardFee: '0%',
  symbols: {
    eurusd: 'EUR_USD', gbpusd: 'GBP_USD', usdjpy: 'USD_JPY', audusd: 'AUD_USD', usdcad: 'USD_CAD', usdchf: 'USD_CHF', nzdusd: 'NZD_USD', eurgbp: 'EUR_GBP', eurjpy: 'EUR_JPY', gbpjpy: 'GBP_JPY', usdzar: 'USD_ZAR',
  },
  regions: { global: { name: 'OANDA', api: REAL, site: 'https://www.oanda.com' } },
  labels: { apiKey: 'Access token', accountId: 'Account number, if you have several' },
  keyPage: { demo: 'https://www.oanda.com/demo-account/tpa/personal_token', real: 'https://www.oanda.com/account/tpa/personal_token' },
  steps: {
    demo: ['Open a free demo account at OANDA and log in to it.', 'Choose Manage API Access and generate a token.', 'Paste the token here.'],
    real: ['Log in to your OANDA account.', 'Choose Manage API Access and generate a token.', 'Paste the token here.'],
  },
  seesWithdrawals: { demo: true, real: true },
  historyDays: 365,
  importSteps: ['Log in to your OANDA account.', 'Choose Manage API Access and generate a token. OANDA has no read-only tokens, but the app uses this one only to read.', 'Paste the token here.'],
};
