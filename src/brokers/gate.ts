import { Broker, BrokerError, BrokerSession, entriesOf, number, OpenPosition, plain, tidy, TradeKey } from './broker';
import { HeldExit, stopOf, swapExits, targetOf } from './exits';
import { findStop, PlacedStop } from './history';
import { ask, Params, parse, sha512Hex, signHex, toQuery } from './http';

// USDT perpetual futures on Gate. https://www.gate.com/docs/developers/apiv4/en/

const NAME = 'Gate';
const REAL = 'https://api.gateio.ws';
const DEMO = 'https://api-testnet.gateapi.io';
const FUTURES = '/futures/usdt';

const explain = (label: string, message: string): string => {
  switch (label) {
    case 'INVALID_KEY': return 'Gate does not know this key. Check that you copied all of it, and that it was made for this account.';
    case 'INVALID_SIGNATURE': return 'Gate did not accept the secret. Copy it again, or create a new key.';
    case 'FORBIDDEN': case 'READ_ONLY': return 'This key is not allowed to do that. Create a new one with Perpetual Futures set to Read and Write.';
    case 'IP_FORBIDDEN': return 'This key only works from certain internet addresses. Create one with no IP restriction.';
    case 'USER_NOT_FOUND': return 'Your Gate futures account is empty. Move some USDT into it first.';
    case 'INSUFFICIENT_AVAILABLE': case 'BALANCE_NOT_ENOUGH': return 'There is not enough free balance on Gate for this trade.';
    default: return `Gate answered: ${message || label}`;
  }
};

interface Position { contract: string; size: number | string; leverage: string; cross_leverage_limit: string; mode: string }
interface PastPosition { contract: string; time: number; side: 'long' | 'short'; pnl: string; pnl_fee: string; pnl_fund?: string; accum_size: string; long_price: string; short_price: string; first_open_time: number }
interface PriceOrder { id: number; create_time?: number; trigger: { price: string; rule: number }; initial: { contract: string; size: number; is_close?: boolean; is_reduce_only?: boolean; close?: boolean; reduce_only?: boolean } }
interface Order { id: number; status: string; size: number; left: number; fill_price: string; tkfr: string; text: string; create_time: number }

async function open({ account, apiKey, key }: TradeKey): Promise<BrokerSession> {
  const api = account === 'demo' ? DEMO : REAL;

  const read = <T,>(answer: { status: number; text: string }): T => {
    const data = parse<T & { label?: string; message?: string }>(NAME, answer);
    if (answer.status >= 400) throw new BrokerError(explain(data.label ?? '', data.message ?? ''), data.label ?? answer.status, answer.status >= 500);
    return data;
  };
  const publicly = async <T,>(path: string, params: Params = {}): Promise<T> => read<T>(await ask(NAME, 'GET', `${api}/api/v4${path}?${toQuery(params)}`));
  const { server_time } = await publicly<{ server_time: number }>('/spot/time');
  const offset = server_time - Date.now();

  const call = async <T,>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Params = {}, body?: unknown): Promise<T> => {
    const query = toQuery(params);
    const json = body === undefined ? undefined : JSON.stringify(body);
    const at = String(Math.floor((Date.now() + offset) / 1000));
    const sign = await signHex(key!, [method, `/api/v4${path}`, query, await sha512Hex(json ?? ''), at].join('\n'));
    return read<T>(await ask(NAME, method, `${api}/api/v4${path}${query ? `?${query}` : ''}`, { KEY: apiKey, Timestamp: at, SIGN: sign, Accept: 'application/json', 'Content-Type': 'application/json' }, json));
  };

  // Gate counts in whole contracts of a fixed part of a coin
  const worths = new Map<string, number>();
  const readContract = async (contract: string) => {
    const item = await publicly<{ quanto_multiplier: string; order_price_round: string; order_size_min: number; order_size_max: number; market_order_size_max?: string; taker_fee_rate: string; in_delisting: boolean; status?: string }>(`${FUTURES}/contracts/${contract}`);
    if (item.in_delisting || (item.status && item.status !== 'trading')) throw new BrokerError(`Gate does not offer ${contract} right now.`, 'no-market');
    worths.set(contract, number(item.quanto_multiplier));
    return item;
  };
  const worthOf = async (contract: string) => {
    if (!worths.has(contract)) await readContract(contract);
    return worths.get(contract)!;
  };
  const toContracts = async (contract: string, size: number) => Math.round(size / await worthOf(contract));

  /** None is an answer too: Gate knows no position before the first trade in a market. */
  const readRaw = (contract: string): Promise<Position | null> => call<Position>('GET', `${FUTURES}/positions/${contract}`)
    .catch(e => { if (e instanceof BrokerError && e.code === 'POSITION_NOT_FOUND') return null; throw e; });
  const heldExits = async (contract: string, direction: 'long' | 'short' | null): Promise<HeldExit[]> =>
    (await call<PriceOrder[]>('GET', `${FUTURES}/price_orders`, { status: 'open', contract }))
      .filter(({ initial: i }) => i.is_close || i.is_reduce_only || i.close || i.reduce_only)
      // Rule 2 waits for a lower price, which is the stop of a long and the target of a short
      .map(o => ({ id: String(o.id), [(o.trigger.rule === 2) === (direction !== 'short') ? 'stop' : 'target']: o.trigger.price }));
  const cancelExits = (ids: string[]) => Promise.all(ids.map(id => call('DELETE', `${FUTURES}/price_orders/${id}`)));
  const placeExit = (contract: string, direction: 'long' | 'short') => (kind: 'stop' | 'target', price: string) => call('POST', `${FUTURES}/price_orders`, {}, {
    initial: { contract, size: 0, close: true, price: '0', tif: 'ioc', reduce_only: true },
    trigger: { strategy_type: 0, price_type: 0, price, rule: (kind === 'stop') === (direction === 'long') ? 2 : 1 },
  });

  return {
    check: async () => {
      const wallet = await call<{ in_dual_mode: boolean }>('GET', `${FUTURES}/accounts`);
      if (wallet.in_dual_mode) throw new BrokerError('Gate is in hedge mode. Switch the futures position mode to One-way first.', 'hedged');
    },

    readRules: async symbol => {
      const [item, fees] = await Promise.all([
        readContract(symbol),
        call<Record<string, { taker_fee: string }>>('GET', `${FUTURES}/fee`, { contract: symbol }).catch(() => null),
      ]);
      const worth = number(item.quanto_multiplier);
      const fee = fees?.[symbol]?.taker_fee;
      return {
        contract: {
          symbol, tick: item.order_price_round, step: plain(worth), minSize: tidy(number(item.order_size_min) * worth),
          maxSize: tidy(Math.min(number(item.order_size_max) || Infinity, number(item.market_order_size_max) || Infinity) * worth), minValue: 0,
        },
        takerFee: number(fee ?? item.taker_fee_rate), isFeeExact: fee !== undefined, isIsolated: false,
      };
    },

    readQuote: async rules => {
      const { symbol } = rules.contract;
      const [[ticker], wallet, position] = await Promise.all([
        publicly<{ highest_bid: string; lowest_ask: string }[]>(`${FUTURES}/tickers`, { contract: symbol }),
        call<{ total: string; unrealised_pnl: string; available: string; in_dual_mode: boolean }>('GET', `${FUTURES}/accounts`),
        readRaw(symbol),
      ]);
      if (!number(ticker?.highest_bid) || !number(ticker?.lowest_ask)) throw new BrokerError(`Gate has no price for ${symbol} right now.`, 'no-price');
      const isolated = number(position?.leverage); // 0 stands for cross margin
      return {
        ...rules, bid: number(ticker.highest_bid), ask: number(ticker.lowest_ask), equity: number(wallet.total) + number(wallet.unrealised_pnl), available: number(wallet.available),
        leverage: isolated || number(position?.cross_leverage_limit) || null, isIsolated: isolated > 0, isHedged: wallet.in_dual_mode, hasPosition: number(position?.size) !== 0,
        currency: 'USDT', rate: 1,
      };
    },

    sendEntry: async ({ contract: { symbol } }, direction, order, linkId) => {
      const old = await heldExits(symbol, null); // left over from an earlier trade, and would close this one
      if (old.length > 0) await cancelExits(old.map(o => o.id));
      const contracts = await toContracts(symbol, Number(order.size));
      const sent = await call<Order>('POST', `${FUTURES}/orders`, {}, {
        contract: symbol, size: direction === 'long' ? contracts : -contracts, price: order.limit, tif: 'ioc', text: textOf(linkId),
      });
      if (sent.size === sent.left) return;
      // Gate takes no stop with the entry, so it follows at once. The app checks afterwards that it is there.
      const place = placeExit(symbol, direction);
      try {
        await place('stop', order.stop);
        if (order.target) await place('target', order.target);
      } catch (e) {
        console.error('Gate did not take an exit', e);
      }
    },

    findOrder: async (symbol, linkId) => {
      const text = textOf(linkId);
      // Gate finds an order by our own name only for a while, so the list is searched too
      const order = await call<Order>('GET', `${FUTURES}/orders/${text}`).catch(async e => {
        if (!(e instanceof BrokerError) || e.code === undefined || e.isUnsure) throw e;
        return (await call<Order[]>('GET', `${FUTURES}/orders`, { contract: symbol, status: 'finished', limit: 100 })).find(o => o.text === text);
      });
      if (!order) return undefined;
      if (order.status === 'open') return null;
      const size = tidy(Math.abs(number(order.size) - number(order.left)) * await worthOf(symbol));
      return { orderId: String(order.id), size, price: number(order.fill_price), fee: size * number(order.fill_price) * number(order.tkfr), at: Math.floor(order.create_time * 1000) };
    },

    readPositions: symbols => Promise.all(symbols.map(async symbol => {
      const raw = await readRaw(symbol);
      const contracts = number(raw?.size);
      if (contracts === 0) return null;
      const direction = contracts > 0 ? 'long' : 'short';
      const held = await heldExits(symbol, direction);
      return { symbol, direction, size: tidy(Math.abs(contracts) * await worthOf(symbol)), stopLoss: stopOf(held), takeProfit: targetOf(held), trailing: null } satisfies OpenPosition;
    })).then(all => all.filter(p => p !== null)),

    setExits: async ({ symbol, direction }, exits) =>
      swapExits(await heldExits(symbol, direction), exits, { place: placeExit(symbol, direction), cancel: cancelExits }),

    closePosition: async ({ symbol }) => {
      await call('POST', `${FUTURES}/orders`, {}, { contract: symbol, size: 0, close: true, price: '0', tif: 'ioc' });
      await heldExits(symbol, null).then(held => cancelExits(held.map(h => h.id))).catch(() => undefined); // tried again before the next trade
    },

    readClosing: async (symbol, direction, openedAt) => {
      const list = await call<PastPosition[]>(
        'GET', `${FUTURES}/position_close`, { contract: symbol, limit: 100 });
      const row = list.filter(p => p.side === direction && p.first_open_time >= Math.floor(openedAt / 1000)).sort((a, b) => a.time - b.time)[0];
      if (!row) return null;
      await heldExits(symbol, null).then(held => cancelExits(held.map(h => h.id))).catch(() => undefined);
      return {
        size: tidy(Math.abs(number(row.accum_size)) * await worthOf(symbol)), price: number(direction === 'long' ? row.short_price : row.long_price),
        profit: number(row.pnl), fees: -number(row.pnl_fee), at: row.time * 1000,
      };
    },

    // Gate does not say what a key may do, so this only shows that it can read
    checkImport: async () => { await call('GET', `${FUTURES}/position_close`, { limit: 1 }); },

    readHistory: async (since, until, onProgress) => {
      const readAll = async <T,>(path: string, params: Params, isEnough: (page: T[]) => boolean = () => false): Promise<T[]> => {
        const rows: T[] = [];
        for (let offset = 0; offset < 10_000; offset += 100) {
          const page = await call<T[]>('GET', `${FUTURES}${path}`, { ...params, limit: 100, offset });
          rows.push(...page);
          if (page.length < 100 || isEnough(page)) break;
        }
        return rows;
      };
      const closed = await readAll<PastPosition>('/position_close', { from: Math.floor(since / 1000), to: Math.ceil(until / 1000) });
      onProgress?.(0.5);
      if (closed.length === 0) return { trades: [], startedEarlier: 0, currency: 'USDT' };

      const oldestOpen = Math.min(...closed.map(p => p.first_open_time)) - 5;
      // A trade without its stop is still worth having
      const exits = await readAll<PriceOrder>('/price_orders', { status: 'finished' }, page => page.every(o => (o.create_time ?? 0) < oldestOpen)).catch(() => []);
      // Rule 2 waits for a lower price, which is the stop of a long. The target of a short does too, but is on the wrong side of a long's entry.
      const stops: PlacedStop[] = exits.filter(({ initial: i }) => i.is_close || i.is_reduce_only || i.close || i.reduce_only).map(o => ({
        market: o.initial.contract, direction: o.trigger.rule === 2 ? 'long' : 'short', price: number(o.trigger.price), at: (o.create_time ?? 0) * 1000,
      }));
      onProgress?.(0.9);
      const trades = await Promise.all(closed.map(async p => {
        const profit = number(p.pnl);
        const trade = {
          key: `gate:${p.contract}:${p.side}:${p.first_open_time}`, market: p.contract, symbol: p.contract.replace('_', ''), direction: p.side,
          // A market that Gate has taken down since has no size to give
          volume: await worthOf(p.contract).then(worth => tidy(Math.abs(number(p.accum_size)) * worth), () => undefined),
          entryPrice: number(p.side === 'long' ? p.long_price : p.short_price), exitPrice: number(p.side === 'long' ? p.short_price : p.long_price),
          openedAt: p.first_open_time * 1000, closedAt: p.time * 1000, timesAreUtc: true, profit: Number(profit.toFixed(2)), fees: Number((-number(p.pnl_fee) - number(p.pnl_fund)).toFixed(4)),
        };
        return { ...trade, ...findStop(stops, trade) };
      }));
      onProgress?.(1);
      return { trades, startedEarlier: 0, currency: 'USDT' };
    },

    readAccount: async () => {
      const wallet = await call<{ total: string; unrealised_pnl: string; available: string }>('GET', `${FUTURES}/accounts`);
      const openProfit = number(wallet.unrealised_pnl);
      return { currency: 'USDT', equity: number(wallet.total) + openProfit, openProfit, available: number(wallet.available) };
    },

    readLedger: async since => {
      const rows: { time: number; change: string; type: string }[] = [];
      const to = Math.ceil((Date.now() + offset) / 1000); // fixed, so that a new row does not move the pages
      for (let isLast = false; !isLast;) {
        const page = await call<typeof rows>('GET', `${FUTURES}/account_book`, { from: Math.floor(since / 1000), to, limit: 1000, offset: rows.length });
        rows.push(...page);
        isLast = page.length < 1000;
      }
      // Points are not money
      return rows.filter(r => !r.type.startsWith('point')).flatMap(({ time, change, type }) =>
        entriesOf(Math.round(time * 1000), { [type === 'pnl' ? 'trade' : type === 'fund' ? 'funding' : type === 'fee' || type === 'refr' ? 'fee' : 'transfer']: number(change) }));
    },
  };
}

/** Gate wants "t-" in front and at most 28 characters after it. */
const textOf = (linkId: string) => `t-${linkId.replace(/[^a-z0-9]/gi, '').slice(0, 28)}`;

export const gate: Broker = {
  id: 'gate', name: NAME, offers: 'Crypto futures', open, canTrail: false, sendsStopWithEntry: false, demoHasRegions: false, hash: 'SHA-512', standardFee: '0.05%',
  symbols: { btc: 'BTC_USDT', eth: 'ETH_USDT', sol: 'SOL_USDT', xrp: 'XRP_USDT', gold: 'PAXG_USDT' },
  regions: { global: { name: 'Gate (gate.com)', api: REAL, site: 'https://www.gate.com' } },
  labels: { apiKey: 'API key', secret: 'API secret' },
  keyPage: { demo: 'https://www.gate.com/myaccount/api_key_manage', real: 'https://www.gate.com/myaccount/api_key_manage' },
  steps: {
    demo: ['Open API Management on Gate and create an API v4 key.', 'Choose Testnet as the account type, and set Perpetual Futures to Read and Write.', 'Paste the key and its secret here.'],
    real: ['Open API Management on Gate and create an API v4 key.', 'Set Perpetual Futures to Read and Write, and leave everything else off. The app cannot see whether withdrawals are allowed, so check that yourself.', 'Paste the key and its secret here.'],
  },
  seesWithdrawals: { demo: true, real: false },
  historyDays: 365,
  importSteps: ['Open API Management on Gate and create an API v4 key.', 'Set Perpetual Futures to Read Only and leave everything else off. The app cannot see what a Gate key may do, so check that yourself.', 'Paste the key and its secret here.'],
};
