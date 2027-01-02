import { Broker, BrokerError, BrokerSession, entriesOf, isDollar, number, OpenPosition, plain, tidy, TradeKey } from './broker';
import { HeldExit, stopOf, swapExits, targetOf } from './exits';
import { findStop, PlacedStop } from './history';
import { ask, Params, parse, signBase64, toQuery } from './http';

// USDT perpetual swaps on OKX. https://www.okx.com/docs-v5/en/

const NAME = 'OKX';
const REGIONS = {
  global: { name: 'OKX (okx.com)', api: 'https://openapi.okx.com', site: 'https://www.okx.com' },
  eea: { name: 'OKX Europe (my.okx.com)', api: 'https://eea.okx.com', site: 'https://my.okx.com' },
  us: { name: 'OKX US and Australia (app.okx.com)', api: 'https://us.okx.com', site: 'https://app.okx.com' },
};
const STANDARD_FEE = 0.0005;

const explain = (code: string, message: string): string => {
  switch (code) {
    case '50101': return 'This key belongs to the other kind of account. Demo needs a key made in Demo Trading, and real one made outside it.';
    case '50105': return 'OKX did not accept the passphrase. It is the one you chose when you created the key.';
    case '50110': return 'This key only works from certain internet addresses. Create one with no IP restriction.';
    case '50111': case '50119': return 'OKX does not know this key. Check that you copied all of it and picked the right region.';
    case '50113': return 'OKX did not accept the secret. Copy it again, or create a new key.';
    case '50120': return 'This key is not allowed to do that. Create a new one with Trade ticked.';
    case '50011': return 'OKX was asked too often and wants a break. Try again in a minute.';
    case '51008': return 'There is not enough free balance on OKX for this trade.';
    case '51010': return 'Your OKX account is in Spot mode. Switch the account mode to Futures on OKX first.';
    default: return `OKX answered: ${message || `error ${code}`}`;
  }
};
/** OKX gave up on these itself, so the order may have gone through all the same. */
const UNSURE = ['50001', '50004', '50026'];

interface PastPosition { instId: string; posId: string; direction: 'long' | 'short'; openAvgPx: string; closeAvgPx: string; closeTotalPos: string; pnl: string; realizedPnl: string; cTime: string; uTime: string }
interface Algo { algoId: string; instId: string; side: string; cTime: string; algoClOrdId?: string; reduceOnly: string; closeFraction: string; slTriggerPx: string; tpTriggerPx: string }

/** OKX answers this one only now and then. */
async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (e) {
      if (!(e instanceof BrokerError) || e.code !== '50011' || attempt === 4) throw e;
      await new Promise(resolve => setTimeout(resolve, 3000 * attempt));
    }
  }
}

interface Bill { billId: string; type: string; instType: string; ccy: string; balChg: string; pnl: string; fee: string; ts: string }
/** Trade, delivery, liquidation, automatic deleveraging and clawback. */
const TRADES = ['2', '3', '5', '9', '10'];
/** Conversions, and margin that goes to or comes from a position. */
const SWAPS = ['4', '6', '11', '27', '28', '29', '30'];

async function open({ account, region, apiKey, key, passphrase }: TradeKey): Promise<BrokerSession> {
  const { api } = REGIONS[region as keyof typeof REGIONS] ?? REGIONS.global;
  const read = <T,>(answer: { status: number; text: string }): T[] => {
    const { code, msg, data } = parse<{ code: string; msg: string; data?: (T & { sCode?: string; sMsg?: string })[] }>(NAME, answer);
    const failed = data?.find(row => row.sCode && row.sCode !== '0');
    if (failed) throw new BrokerError(explain(failed.sCode!, failed.sMsg ?? ''), failed.sCode, UNSURE.includes(failed.sCode!));
    if (code !== '0') throw new BrokerError(explain(code, msg), code, UNSURE.includes(code));
    return data ?? [];
  };
  const publicly = async <T,>(path: string): Promise<T[]> => read<T>(await ask(NAME, 'GET', `${api}${path}`));
  const [{ ts }] = await publicly<{ ts: string }>('/api/v5/public/time');
  const offset = Number(ts) - Date.now();

  const call = async <T,>(method: 'GET' | 'POST', path: string, params: Params = {}, body?: unknown): Promise<T[]> => {
    const query = toQuery(params);
    const target = `/api/v5${path}${query ? `?${query}` : ''}`;
    const json = body === undefined ? undefined : JSON.stringify(body);
    const at = new Date(Date.now() + offset).toISOString();
    return read<T>(await ask(NAME, method, api + target, {
      'OK-ACCESS-KEY': apiKey, 'OK-ACCESS-SIGN': await signBase64(key!, at + method + target + (json ?? '')), 'OK-ACCESS-TIMESTAMP': at, 'OK-ACCESS-PASSPHRASE': passphrase ?? '',
      'Content-Type': 'application/json', ...(account === 'demo' && { 'x-simulated-trading': '1' }),
    }, json));
  };

  // OKX counts in contracts of a fixed part of a coin
  const worths = new Map<string, { worth: number; lot: string }>();
  const readInstrument = async (instId: string) => {
    const [item] = await publicly<{ state: string; ctVal: string; lotSz: string; minSz: string; maxMktSz: string; maxLmtSz: string; tickSz: string }>(`/api/v5/public/instruments?instType=SWAP&instId=${instId}`);
    if (item?.state !== 'live') throw new BrokerError(`OKX does not offer ${instId} right now.`, 'no-market');
    worths.set(instId, { worth: number(item.ctVal), lot: item.lotSz });
    return item;
  };
  const worthOf = async (instId: string) => {
    if (!worths.has(instId)) await readInstrument(instId);
    return worths.get(instId)!.worth;
  };
  const toContracts = async (instId: string, size: number) => plain(tidy(size / await worthOf(instId)));

  const heldExits = async (instId: string): Promise<HeldExit[]> => {
    const lists = await Promise.all(['conditional', 'oco'].map(ordType => call<Algo>('GET', '/trade/orders-algo-pending', { ordType, instType: 'SWAP', instId })));
    return lists.flat().filter(o => o.algoClOrdId?.startsWith(EXIT) || o.reduceOnly === 'true' || Number(o.closeFraction) > 0 || (number(o.slTriggerPx) > 0 && number(o.tpTriggerPx) > 0))
      .map(o => ({ id: o.algoId, stop: o.slTriggerPx, target: o.tpTriggerPx }));
  };
  const cancelExits = (instId: string) => (ids: string[]) => call('POST', '/trade/cancel-algos', {}, ids.map(algoId => ({ algoId, instId })));
  /** An exit that outlives its trade could close the next one, or open one. */
  const clearExits = async (instId: string) => {
    const old = await heldExits(instId);
    if (old.length > 0) await cancelExits(instId)(old.map(o => o.id));
  };

  return {
    check: async () => {
      const [config] = await call<{ perm: string; posMode: string; acctLv: string }>('GET', '/account/config');
      const rights = config.perm.split(',');
      if (rights.includes('withdraw')) throw new BrokerError('This key can take money out of your account. Create one without Withdraw.', 'can-withdraw');
      if (!rights.includes('trade')) throw new BrokerError(explain('50120', ''), 'cannot-trade');
      if (config.acctLv === '1') throw new BrokerError(explain('51010', ''), '51010');
      if (config.posMode !== 'net_mode') throw new BrokerError('OKX is in hedge mode. Switch the position mode to One-way in the trade settings on OKX first.', 'hedged');
    },

    readRules: async symbol => {
      const [item, fees] = await Promise.all([
        readInstrument(symbol),
        call<{ takerU?: string; taker?: string }>('GET', '/account/trade-fee', { instType: 'SWAP', instFamily: symbol.replace(/-SWAP$/, '') }).catch(() => []),
      ]);
      const worth = number(item.ctVal);
      const rate = fees[0]?.takerU || fees[0]?.taker; // OKX writes a fee as a negative number
      return {
        contract: {
          symbol, tick: item.tickSz, step: plain(tidy(number(item.lotSz) * worth)), minSize: tidy(number(item.minSz) * worth),
          maxSize: tidy(Math.min(number(item.maxLmtSz) || Infinity, number(item.maxMktSz) || Infinity) * worth), minValue: 0,
        },
        takerFee: rate ? -number(rate) : STANDARD_FEE, isFeeExact: Boolean(rate), isIsolated: false,
      };
    },

    readQuote: async rules => {
      const { symbol } = rules.contract;
      const [[ticker], [wallet], [leverage], positions] = await Promise.all([
        publicly<{ bidPx: string; askPx: string }>(`/api/v5/market/ticker?instId=${symbol}`),
        call<{ totalEq: string; details: { ccy: string; eq: string; availEq: string; availBal: string }[] }>('GET', '/account/balance'),
        call<{ lever: string }>('GET', '/account/leverage-info', { instId: symbol, mgnMode: 'cross' }),
        call<{ pos: string }>('GET', '/account/positions', { instId: symbol }),
      ]);
      if (!number(ticker?.bidPx) || !number(ticker?.askPx)) throw new BrokerError(`OKX has no price for ${symbol} right now.`, 'no-price');
      const usdt = wallet?.details.find(d => d.ccy === 'USDT');
      return {
        ...rules, bid: number(ticker.bidPx), ask: number(ticker.askPx), equity: number(wallet?.totalEq) || number(usdt?.eq),
        available: usdt ? number(usdt.availEq || usdt.availBal) : 0, leverage: number(leverage?.lever) || null, isHedged: false,
        hasPosition: positions.some(p => number(p.pos) !== 0), currency: 'USDT', rate: 1,
      };
    },

    sendEntry: async ({ contract: { symbol } }, direction, order, linkId) => {
      await clearExits(symbol);
      return call('POST', '/trade/order', {}, {
        instId: symbol, tdMode: 'cross', side: direction === 'long' ? 'buy' : 'sell', ordType: 'ioc', sz: await toContracts(symbol, Number(order.size)), px: order.limit,
        clOrdId: clientId(linkId),
        attachAlgoOrds: [{
          attachAlgoClOrdId: `${EXIT}${clientId(linkId)}`.slice(0, 32),
          slTriggerPx: order.stop, slOrdPx: '-1', slTriggerPxType: 'last', ...(order.target && { tpTriggerPx: order.target, tpOrdPx: '-1', tpTriggerPxType: 'last' }),
        }],
      });
    },

    findOrder: async (symbol, linkId) => {
      try {
        const [order] = await call<{ ordId: string; state: string; accFillSz: string; avgPx: string; fee: string; feeCcy: string; cTime: string }>('GET', '/trade/order', { instId: symbol, clOrdId: clientId(linkId) });
        if (!order) return undefined;
        if (/^(live|partially_filled)$/.test(order.state)) return null;
        return {
          orderId: order.ordId, size: tidy(number(order.accFillSz) * await worthOf(symbol)), price: number(order.avgPx),
          fee: /^USD/.test(order.feeCcy) ? -number(order.fee) : null, at: number(order.cTime),
        };
      } catch (e) {
        if (e instanceof BrokerError && e.code === '51603') return undefined;
        throw e;
      }
    },

    readPositions: async symbols => {
      const all = await call<{ instId: string; pos: string }>('GET', '/account/positions', { instType: 'SWAP' });
      return Promise.all(all.filter(p => symbols.includes(p.instId) && number(p.pos) !== 0).map(async ({ instId, pos }): Promise<OpenPosition> => {
        const held = await heldExits(instId);
        return {
          symbol: instId, direction: number(pos) > 0 ? 'long' : 'short', size: tidy(Math.abs(number(pos)) * await worthOf(instId)),
          stopLoss: stopOf(held), takeProfit: targetOf(held), trailing: null,
        };
      }));
    },

    setExits: async ({ symbol, direction, size }, exits) => {
      const sz = await toContracts(symbol, size);
      await swapExits(await heldExits(symbol), exits, {
        place: (kind, price) => call('POST', '/trade/order-algo', {}, {
          instId: symbol, tdMode: 'cross', side: direction === 'long' ? 'sell' : 'buy', ordType: 'conditional', sz, reduceOnly: true,
          ...(kind === 'stop' ? { slTriggerPx: price, slOrdPx: '-1', slTriggerPxType: 'last' } : { tpTriggerPx: price, tpOrdPx: '-1', tpTriggerPxType: 'last' }),
        }),
        cancel: cancelExits(symbol),
      });
    },

    closePosition: async ({ symbol, direction, size }) => {
      await call('POST', '/trade/order', {}, {
        instId: symbol, tdMode: 'cross', side: direction === 'long' ? 'sell' : 'buy', ordType: 'market', sz: await toContracts(symbol, size), reduceOnly: true,
      });
      await clearExits(symbol).catch(() => undefined); // tried again once the result is read, and before the next trade
    },

    readClosing: async (symbol, direction, openedAt) => {
      const list = await call<{ direction: string; closeAvgPx: string; closeTotalPos: string; pnl: string; realizedPnl: string; cTime: string; uTime: string }>('GET', '/account/positions-history', { instType: 'SWAP', instId: symbol });
      // The position starts with the fill, a moment after the order
      const row = list.filter(p => p.direction === direction && number(p.cTime) >= openedAt - 1000).sort((a, b) => number(a.cTime) - number(b.cTime))[0];
      if (!row) return null;
      await clearExits(symbol).catch(() => undefined);
      const profit = number(row.realizedPnl);
      return { size: tidy(number(row.closeTotalPos) * await worthOf(symbol)), price: number(row.closeAvgPx), profit, fees: number(row.pnl) - profit, at: number(row.uTime) };
    },

    checkImport: async () => {
      const [config] = await call<{ perm: string }>('GET', '/account/config');
      const rights = config.perm.split(',');
      if (rights.includes('withdraw')) throw new BrokerError('This key can take money out of your account. Create one with only Read ticked.', 'can-withdraw');
      if (rights.includes('trade')) throw new BrokerError('This key can place trades. For your safety, create one with only Read ticked.', 'can-trade');
    },

    readHistory: async (since, _until, onProgress) => {
      const open = await call<{ posId: string; cTime: string }>('GET', '/account/positions', { instType: 'SWAP' });
      const rows: PastPosition[] = [];
      // Newest first, so reading stops at the first page that reaches back far enough
      for (let after: string | undefined; ;) {
        const page = await patiently(() => call<PastPosition>('GET', '/account/positions-history', { instType: 'SWAP', limit: 100, after }));
        rows.push(...page);
        const oldest = Math.min(...page.map(p => number(p.uTime)));
        if (page.length < 100 || oldest <= since || String(oldest) === after) break;
        after = String(oldest);
      }
      onProgress?.(0.4);
      // A position that was only made smaller is listed too, and comes again once it is closed
      const closed = rows.filter(p => /-USD[TC]-SWAP$/.test(p.instId) && number(p.uTime) >= since && number(p.closeAvgPx) > 0 && !open.some(o => o.posId === p.posId && o.cTime === p.cTime));
      if (closed.length === 0) return { trades: [], startedEarlier: 0, currency: 'USDT' };

      const oldestOpen = Math.min(...closed.map(p => number(p.cTime))) - 5000;
      const stops: PlacedStop[] = [];
      for (const ordType of ['conditional', 'oco']) {
        for (const state of ['effective', 'canceled']) {
          for (let after: string | undefined; ;) {
            // A trade without its stop is still worth having
            const page = await patiently(() => call<Algo>('GET', '/trade/orders-algo-history', { ordType, state, instType: 'SWAP', limit: 100, after })).catch(() => []);
            stops.push(...page.map(o => ({ market: o.instId, direction: o.side === 'sell' ? 'long' as const : 'short' as const, price: number(o.slTriggerPx), at: number(o.cTime) })));
            const last = page.at(-1);
            if (!last || page.length < 100 || number(last.cTime) < oldestOpen || last.algoId === after) break;
            after = last.algoId;
          }
        }
      }
      onProgress?.(0.9);
      const trades = await Promise.all(closed.map(async p => {
        const profit = number(p.realizedPnl);
        const trade = {
          key: `okx:${p.instId}:${p.direction}:${p.posId}-${p.cTime}`, market: p.instId, symbol: p.instId.replace(/-SWAP$/, '').replace('-', ''), direction: p.direction,
          // A market that OKX has taken down since has no size to give
          volume: await worthOf(p.instId).then(worth => tidy(number(p.closeTotalPos) * worth), () => undefined),
          entryPrice: number(p.openAvgPx), exitPrice: number(p.closeAvgPx), openedAt: number(p.cTime), closedAt: number(p.uTime), timesAreUtc: true,
          profit: Number(profit.toFixed(2)), fees: Number((number(p.pnl) - profit).toFixed(4)),
        };
        return { ...trade, ...findStop(stops, trade) };
      }));
      onProgress?.(1);
      return { trades, startedEarlier: 0, currency: 'USDT' };
    },

    readAccount: async () => {
      const [[wallet], positions] = await Promise.all([
        call<{ totalEq: string; availEq?: string; details: { ccy: string; eq: string; availEq: string; availBal: string }[] }>('GET', '/account/balance'),
        call<{ upl: string; ccy: string }>('GET', '/account/positions'),
      ]);
      const usdt = wallet?.details.find(d => d.ccy === 'USDT');
      return {
        currency: 'USDT', equity: number(wallet?.totalEq) || number(usdt?.eq), available: usdt ? number(usdt.availEq || usdt.availBal) : 0,
        openProfit: positions.reduce((sum, p) => sum + (isDollar(p.ccy) ? number(p.upl) : 0), 0),
      };
    },

    readLedger: async since => {
      const bills: Bill[] = [];
      // Newest first
      for (let after: string | undefined; ;) {
        const page = await call<Bill>('GET', '/account/bills-archive', { begin: since, limit: 100, after });
        bills.push(...page);
        if (page.length < 100) break;
        after = page[page.length - 1].billId;
        await new Promise(resolve => setTimeout(resolve, 400)); // OKX answers this 5 times in 2 seconds
      }
      return bills.filter(b => isDollar(b.ccy) && number(b.ts) >= since).flatMap(({ type, instType, balChg, pnl, fee, ts }) => {
        const at = number(ts);
        // Swapping one coin for another, or moving margin to a position, makes the account neither larger nor smaller
        if (SWAPS.includes(type) || /^(SPOT|MARGIN)$/.test(instType)) return [];
        if (TRADES.includes(type)) return entriesOf(at, { trade: number(pnl), fee: number(fee) });
        if (type === '8') return entriesOf(at, { funding: number(pnl) || number(balChg) });
        return entriesOf(at, { [type === '7' ? 'fee' : 'transfer']: number(balChg) });
      });
    },
  };
}

/** Starts the name of every exit that goes along with an entry, as OKX does not always mark those as closing only. */
const EXIT = 'tpexit';
/** OKX takes only letters and digits, at most 32. */
const clientId = (linkId: string) => linkId.replace(/[^a-z0-9]/gi, '').slice(0, 32);

export const okx: Broker = {
  id: 'okx', name: NAME, offers: 'Crypto futures', open, canTrail: false, sendsStopWithEntry: true, demoHasRegions: true, hash: 'SHA-256', standardFee: '0.05%',
  symbols: { btc: 'BTC-USDT-SWAP', eth: 'ETH-USDT-SWAP', sol: 'SOL-USDT-SWAP', xrp: 'XRP-USDT-SWAP' },
  regions: REGIONS,
  labels: { apiKey: 'API key', secret: 'Secret key', passphrase: 'Passphrase' },
  keyPage: { demo: 'https://www.okx.com/demo-trading', real: 'https://www.okx.com/account/my-api' },
  steps: {
    demo: ['Log in to OKX, switch to Demo Trading and open Demo Trading API from your profile menu.', 'Create a key with Read and Trade ticked, and choose a passphrase for it.', 'On OKX, set the account mode to Futures and the position mode to One-way.', 'Paste the key, its secret and the passphrase here.'],
    real: ['Open API on OKX and create a key for API trading, with no IP restriction.', 'Tick Read and Trade only. Leave Withdraw off, or the app will refuse it.', 'On OKX, set the account mode to Futures and the position mode to One-way.', 'Paste the key, its secret and the passphrase here.'],
  },
  seesWithdrawals: { demo: true, real: true },
  historyDays: 89, // OKX keeps three months
  importSteps: ['Open API on OKX and create a key, with no IP restriction.', 'Tick only Read, and choose a passphrase for it.', 'Paste the key, its secret and the passphrase here.'],
};
