import { BrokerError, number, tidy } from './broker';
import { HistoryTrade } from './history';
import { ask, Params, parse, sha256, signBase64, signHex } from './http';
import { cents, CRYPTO_FUTURES, getJson, Importer, inPeriod, pieces, utc, wait } from './importer';
import { Execution, toHistory } from './roundTrips';

// Crypto exchanges that trades are only imported from.

const KEY_LABELS = { apiKey: 'API key', secret: 'API secret' };
const IP_NOTE = 'with no IP restriction';
/** The same query text goes into the signature and the address, so both are built here. */
const sorted = (params: Params) => Object.entries(params).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
const fail = (name: string, code: string | number, message: string, badKey: RegExp): never => {
  if (badKey.test(`${code} ${message}`)) throw new BrokerError(`${name} did not accept this key. Check that you copied every part of it, and that it may read your futures history.`, code);
  throw new BrokerError(`${name} says: ${message || code}`, code);
};
const BAD_KEY = /api.?key|sign|passphrase|permission|invalid key|authent|unauthor|not exist|40006|40009|40012|40014|40037|400003|400004|400005|400007|152\d{3}|\b(401|402|602)\b/i;

// --- Bitget. https://www.bitget.com/api-doc ------------------------------------------------

interface BitgetPosition {
  positionId?: string; symbol: string; netProfit: string;
  holdSide?: 'long' | 'short'; openAvgPrice?: string; closeAvgPrice?: string; closeTotalPos: string; openFee?: string; closeFee?: string; ctime?: string; utime?: string;
  // The unified account uses other names
  posSide?: 'long' | 'short'; openPriceAvg?: string; closePriceAvg?: string; openFeeTotal?: string; closeFeeTotal?: string; createdTime?: string; updatedTime?: string;
}

export const bitget: Importer = {
  id: 'bitget', name: 'Bitget', offers: 'Crypto futures', covers: CRYPTO_FUTURES, historyDays: 90, hash: 'SHA-256',
  regions: { global: { name: 'Bitget', api: 'https://api.bitget.com', site: 'https://www.bitget.com' } },
  labels: { ...KEY_LABELS, passphrase: 'Passphrase' }, importPage: 'https://www.bitget.com/account/newapi',
  importSteps: [`Open API keys on Bitget and create a key, ${IP_NOTE}.`, 'Choose Read-only, tick Futures, and choose a passphrase for it.', 'Paste the key, its secret and the passphrase here.'],
  open: async key => {
    const call = async <T,>(path: string, params: Params): Promise<T> => {
      const query = sorted(params);
      const at = String(Date.now());
      const answer = await ask('Bitget', 'GET', `https://api.bitget.com${path}?${query}`, {
        'ACCESS-KEY': key.apiKey, 'ACCESS-PASSPHRASE': key.passphrase ?? '', 'ACCESS-TIMESTAMP': at, 'ACCESS-SIGN': await signBase64(key.key!, `${at}GET${path}?${query}`),
      });
      const { code, msg, data } = parse<{ code: string; msg: string; data: T }>('Bitget', answer);
      return code === '00000' ? data : fail('Bitget', code, msg, BAD_KEY);
    };
    // A unified account has an address of its own, and refuses the older one
    let isUnified = false;
    const readPage = async (productType: string, startTime: number, endTime: number, cursor?: string, limit = 100) => {
      if (!isUnified) {
        try {
          const data = await call<{ list: BitgetPosition[] | null; endId?: string }>('/api/v2/mix/position/history-position', { productType, startTime, endTime, limit, idLessThan: cursor });
          return { list: data.list ?? [], cursor: data.endId };
        } catch (e) {
          if (!(e instanceof BrokerError) || e.code === undefined || !/unified|uta|classic|40085/i.test(`${e.code} ${e.message}`)) throw e;
          isUnified = true;
        }
      }
      const data = await call<{ list: BitgetPosition[] | null; cursor?: string }>('/api/v3/position/history-position', { category: productType, startTime, endTime, limit, cursor });
      return { list: data.list ?? [], cursor: data.cursor };
    };
    return {
      checkImport: async () => { await readPage('USDT-FUTURES', Date.now() - 86_400_000, Date.now(), undefined, 10); },
      readHistory: async (since, until, onProgress) => {
        const trades: HistoryTrade[] = [];
        const jobs = ['USDT-FUTURES', 'USDC-FUTURES'].flatMap(type => pieces(since, until, 30).map(piece => [type, ...piece] as const));
        for (const [i, [type, from, to]] of jobs.entries()) {
          for (let cursor: string | undefined; ;) {
            const page = await readPage(type, from, to, cursor);
            trades.push(...page.list.map((p): HistoryTrade => {
              const direction = (p.holdSide ?? p.posSide)!;
              const openedAt = number(p.ctime ?? p.createdTime);
              return {
                key: `bitget:${p.symbol}:${direction}:${openedAt}`, market: p.symbol, symbol: p.symbol.replace(/PERP$/, 'USDC'), direction, volume: number(p.closeTotalPos),
                entryPrice: number(p.openAvgPrice ?? p.openPriceAvg), exitPrice: number(p.closeAvgPrice ?? p.closePriceAvg), openedAt, closedAt: number(p.utime ?? p.updatedTime), ...utc,
                profit: cents(number(p.netProfit)), fees: tidy(-number(p.openFee ?? p.openFeeTotal) - number(p.closeFee ?? p.closeFeeTotal)),
              };
            }));
            if (page.list.length < 100 || !page.cursor || page.cursor === cursor) break;
            cursor = page.cursor;
          }
          onProgress?.((i + 1) / jobs.length);
        }
        return { trades: inPeriod(trades, since), startedEarlier: 0, currency: 'USDT' };
      },
    };
  },
};

// --- KuCoin. https://www.kucoin.com/docs-new/rest/futures-trading/positions/get-positions-history ----

interface KucoinPosition { closeId: string; symbol: string; settleCurrency: string; side: string; pnl: string; tradeFee: string; openTime: number; closeTime: number; openPrice: string; closePrice: string }

export const kucoin: Importer = {
  id: 'kucoin', name: 'KuCoin', offers: 'Crypto futures', covers: CRYPTO_FUTURES, historyDays: 90, hash: 'SHA-256',
  regions: { global: { name: 'KuCoin', api: 'https://api-futures.kucoin.com', site: 'https://www.kucoin.com' } },
  labels: { ...KEY_LABELS, passphrase: 'Passphrase' }, importPage: 'https://www.kucoin.com/account/api',
  importSteps: [`Open API Management on KuCoin and create a key, ${IP_NOTE}.`, 'Leave only General ticked, and choose a passphrase for it.', 'Paste the key, its secret and the passphrase here.'],
  open: async key => {
    const passphrase = await signBase64(key.key!, key.passphrase ?? '');
    const readPage = async (from: number, to: number, pageId: number) => {
      const path = `/api/v1/history-positions?${sorted({ from, to, limit: 100, pageId })}`;
      const at = String(Date.now());
      const answer = await ask('KuCoin', 'GET', `https://api-futures.kucoin.com${path}`, {
        'KC-API-KEY': key.apiKey, 'KC-API-KEY-VERSION': '2', 'KC-API-PASSPHRASE': passphrase, 'KC-API-TIMESTAMP': at, 'KC-API-SIGN': await signBase64(key.key!, `${at}GET${path}`),
      });
      const { code, msg, data } = parse<{ code: string; msg?: string; data: { items: KucoinPosition[]; totalPage: number } }>('KuCoin', answer);
      return code === '200000' ? data : fail('KuCoin', code, msg ?? '', BAD_KEY);
    };
    return {
      checkImport: async () => { await readPage(Date.now() - 86_400_000, Date.now(), 1); },
      readHistory: async (since, until, onProgress) => {
        const trades: HistoryTrade[] = [];
        const jobs = pieces(since, until, 7);
        for (const [i, [from, to]] of jobs.entries()) {
          for (let page = 1, last = 1; page <= last; page++) {
            const { items, totalPage } = await readPage(from, to, page);
            last = totalPage;
            trades.push(...items.filter(p => /^USD/.test(p.settleCurrency)).map((p): HistoryTrade => ({
              key: `kucoin:${p.closeId}`, market: p.symbol, symbol: p.symbol.replace(/^XBT/, 'BTC').replace(/M$/, ''), direction: /short/i.test(p.side) ? 'short' : 'long',
              entryPrice: number(p.openPrice), exitPrice: number(p.closePrice), openedAt: p.openTime, closedAt: p.closeTime, ...utc,
              profit: cents(number(p.pnl)), fees: Math.abs(number(p.tradeFee)), currency: p.settleCurrency,
            })));
          }
          onProgress?.((i + 1) / jobs.length);
        }
        return { trades: inPeriod(trades, since), startedEarlier: 0, currency: 'USDT' };
      },
    };
  },
};

// --- MEXC. https://www.mexc.com/api-docs/futures ---------------------------------------------

interface MexcPosition { positionId: number | string; symbol: string; positionType: number | string; closeVol: number | string; openAvgPrice: number | string; closeAvgPrice: number | string; realised: number | string; fee?: number | string; createTime: number | string; updateTime: number | string }

export const mexc: Importer = {
  id: 'mexc', name: 'MEXC', offers: 'Crypto futures', covers: CRYPTO_FUTURES, historyDays: 90, hash: 'SHA-256',
  regions: { global: { name: 'MEXC', api: 'https://api.mexc.com', site: 'https://www.mexc.com' } },
  labels: KEY_LABELS, importPage: 'https://www.mexc.com/user/openapi',
  importSteps: ['Open API Management on MEXC.', 'Create a key with only View Order Details ticked under Futures. MEXC ends keys without an IP address after 90 days.', 'Paste the key and its secret here.'],
  open: async key => {
    const readPage = async (params: Params) => {
      const query = sorted(params);
      const at = String(Date.now());
      const answer = await ask('MEXC', 'GET', `https://api.mexc.com/api/v1/private/position/list/history_positions?${query}`, {
        ApiKey: key.apiKey, 'Request-Time': at, Signature: await signHex(key.key!, `${key.apiKey}${at}${query}`), 'Content-Type': 'application/json',
      });
      const { success, code, message, data } = parse<{ success: boolean; code: number; message?: string; data: MexcPosition[] | { resultList: MexcPosition[] } }>('MEXC', answer);
      if (!success) return fail('MEXC', code, message ?? '', BAD_KEY);
      return Array.isArray(data) ? data : data?.resultList ?? [];
    };
    return {
      checkImport: async () => { await readPage({ page_num: 1, page_size: 1 }); },
      readHistory: async (since, until, onProgress) => {
        const rows: MexcPosition[] = [];
        for (let page = 1; page <= 100; page++) {
          const list = await readPage({ page_num: page, page_size: 100, start_time: since, end_time: until });
          rows.push(...list);
          if (list.length < 100) break;
        }
        onProgress?.(0.7);
        // Sizes are counted in contracts. Without their worth a trade only misses its size.
        const contracts = rows.length === 0 ? [] : await getJson<{ data: { symbol: string; contractSize: number }[] }>('MEXC', 'https://api.mexc.com/api/v1/contract/detail', {}).then(a => a.data, () => []);
        const worth = new Map(contracts.map(c => [c.symbol, c.contractSize]));
        onProgress?.(1);
        return {
          trades: inPeriod(rows.filter(p => /_USD[TC]$/.test(p.symbol)).map((p): HistoryTrade => ({
            key: `mexc:${p.positionId}`, market: p.symbol, symbol: p.symbol.replace('_', ''), direction: Number(p.positionType) === 2 ? 'short' : 'long',
            volume: worth.has(p.symbol) ? tidy(number(p.closeVol) * worth.get(p.symbol)!) : undefined,
            entryPrice: number(p.openAvgPrice), exitPrice: number(p.closeAvgPrice), openedAt: number(p.createTime), closedAt: number(p.updateTime), ...utc,
            profit: cents(number(p.realised)), fees: number(p.fee),
          })), since), startedEarlier: 0, currency: 'USDT',
        };
      },
    };
  },
};

// --- BloFin. https://docs.blofin.com ---------------------------------------------------------

interface BlofinPosition { historyId: string; instId: string; positionSide: string; closePositions: string; openAveragePrice: string; closeAveragePrice: string; createTime: string; updateTime: string; realizedPnl: string; fee: string }

export const blofin: Importer = {
  id: 'blofin', name: 'BloFin', offers: 'Crypto futures', covers: CRYPTO_FUTURES, historyDays: 90, hash: 'SHA-256',
  regions: { global: { name: 'BloFin', api: 'https://openapi.blofin.com', site: 'https://blofin.com' } },
  labels: { ...KEY_LABELS, passphrase: 'Passphrase' }, importPage: 'https://blofin.com/account/apis',
  importSteps: [`Open API on BloFin and create a key, ${IP_NOTE}.`, 'Tick only Read, and choose a passphrase for it.', 'Paste the key, its secret and the passphrase here.'],
  open: async key => {
    const readPage = async (params: Params) => {
      const path = `/api/v1/account/positions-history?${sorted(params)}`;
      const at = String(Date.now());
      const nonce = crypto.randomUUID();
      const answer = await ask('BloFin', 'GET', `https://openapi.blofin.com${path}`, {
        'ACCESS-KEY': key.apiKey, 'ACCESS-PASSPHRASE': key.passphrase ?? '', 'ACCESS-TIMESTAMP': at, 'ACCESS-NONCE': nonce, 'ACCESS-SIGN': btoa(await signHex(key.key!, `${path}GET${at}${nonce}`)),
      });
      const { code, msg, data } = parse<{ code: string; msg: string; data: BlofinPosition[] | null }>('BloFin', answer);
      return code === '0' ? data ?? [] : fail('BloFin', code, msg, BAD_KEY);
    };
    return {
      checkImport: async () => { await readPage({ limit: 1 }); },
      readHistory: async (since, until, onProgress) => {
        const rows: BlofinPosition[] = [];
        for (let after: string | undefined; ;) {
          const list = await readPage({ begin: since, end: until, limit: 100, after });
          rows.push(...list);
          const next = list.at(-1)?.historyId;
          if (list.length < 100 || next === after) break;
          after = next;
        }
        onProgress?.(1);
        return {
          trades: inPeriod(rows.filter(p => /-USD[TC]$/.test(p.instId)).map((p): HistoryTrade => {
            const entryPrice = number(p.openAveragePrice);
            const exitPrice = number(p.closeAveragePrice);
            // In one-way mode the side is not told, but the result before fees has the same sign as the move of a long
            const isLong = p.positionSide === 'long' || p.positionSide !== 'short' && (number(p.realizedPnl) - number(p.fee)) * (exitPrice - entryPrice) >= 0;
            return {
              key: `blofin:${p.historyId}`, market: p.instId, symbol: p.instId.replace('-', ''), direction: isLong ? 'long' : 'short', volume: Math.abs(number(p.closePositions)) || undefined,
              entryPrice, exitPrice, openedAt: number(p.createTime), closedAt: number(p.updateTime), ...utc, profit: cents(number(p.realizedPnl)), fees: Math.abs(number(p.fee)),
            };
          }), since), startedEarlier: 0, currency: 'USDT',
        };
      },
    };
  },
};

// --- Kraken. https://docs.kraken.com/api-reference/account-history/get-position-update-events ----

interface KrakenUpdate {
  tradeable: string; oldPosition: string; newPosition: string; positionChange: string; updateReason: string; timestamp: number;
  executionPrice?: string; executionSize?: string; fee?: string; realizedPnL?: string; realizedFunding?: string;
}
interface KrakenPage { elements?: { event: { PositionUpdate?: KrakenUpdate } }[]; continuationToken?: string; error?: string; errors?: { message?: string }[] }

export const kraken: Importer = {
  id: 'kraken', name: 'Kraken', offers: 'Crypto futures', covers: 'Covers Kraken Pro futures priced in dollars, not spot.', historyDays: 365, hash: 'SHA-512', isSecretBase64: true,
  regions: { global: { name: 'Kraken', api: 'https://futures.kraken.com', site: 'https://futures.kraken.com' } },
  labels: { apiKey: 'Public key', secret: 'Private key' }, importPage: 'https://futures.kraken.com/trade/settings/api',
  importSteps: ['Open API keys in the settings of Kraken futures and create a key.', 'Set General API to Read Only and Withdrawal API to No Access.', 'Paste the public and the private key here.'],
  open: async key => {
    const PATH = '/api/history/v3/positions';
    const readPage = async (params: Params): Promise<KrakenPage> => {
      const query = sorted(params);
      const answer = await ask('Kraken', 'GET', `https://futures.kraken.com${PATH}?${query}`, { APIKey: key.apiKey, Authent: await signBase64(key.key!, await sha256(`${query}${PATH}`)), Accept: 'application/json' });
      const page = parse<KrakenPage>('Kraken', answer);
      if (answer.status < 400 && !page.error && page.elements) return page;
      return fail('Kraken', answer.status, page.error ?? page.errors?.[0]?.message ?? '', BAD_KEY);
    };
    return {
      checkImport: async () => { await readPage({ count: 1 }); },
      readHistory: async (since, until, onProgress) => {
        const updates: KrakenUpdate[] = [];
        for (let token: string | undefined; ;) {
          const page = await readPage({ since, before: until, sort: 'asc', count: 1000, continuation_token: token });
          updates.push(...page.elements!.flatMap(e => e.event.PositionUpdate ?? []));
          if (!page.continuationToken || page.continuationToken === token) break;
          token = page.continuationToken;
        }
        onProgress?.(1);
        const linear = updates.filter(u => /^PF_/i.test(u.tradeable)).sort((a, b) => a.timestamp - b.timestamp);
        const first = new Map<string, number>();
        linear.forEach(u => { if (!first.has(u.tradeable)) first.set(u.tradeable, number(u.oldPosition)); });
        const executions = linear.flatMap((u): Execution[] => {
          const change = number(u.newPosition) - number(u.oldPosition);
          return change === 0 ? [] : [{
            symbol: u.tradeable, side: change > 0 ? 'buy' : 'sell', size: tidy(Math.abs(change)), price: number(u.executionPrice), at: u.timestamp, pointValue: 1,
            fee: number(u.fee) - number(u.realizedFunding),
          }];
        });
        return toHistory('kraken', executions, 'USD', { heldAtStart: market => first.get(market) ?? 0, nameOf: market => market.slice(3).toUpperCase().replace(/^XBT/, 'BTC').replace(/USD$/, '/USD') });
      },
    };
  },
};

// --- Hyperliquid. https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api ------------

interface HyperliquidFill { coin: string; px: string; sz: string; side: 'A' | 'B'; time: number; startPosition: string; closedPnl: string; fee: string; builderFee?: string; tid: number }

export const hyperliquid: Importer = {
  id: 'hyperliquid', name: 'Hyperliquid', offers: 'Crypto perpetuals', covers: 'Covers perpetuals, not spot. Hyperliquid keeps your newest 10,000 fills.', historyDays: 365, isPublic: true,
  regions: { global: { name: 'Hyperliquid', api: 'https://api.hyperliquid.xyz', site: 'https://app.hyperliquid.xyz' } },
  labels: { apiKey: 'Wallet address' }, importPage: 'https://app.hyperliquid.xyz/portfolio',
  importSteps: ['Open Hyperliquid and copy the address of the wallet you trade with. It starts with 0x.', 'Paste it here. An address is public and lets nobody trade, so there is no key to make.'],
  open: async key => {
    if (!/^0x[0-9a-f]{40}$/i.test(key.apiKey)) throw new BrokerError('This is not a wallet address. It starts with 0x and has 42 characters. Never paste a private key or a seed phrase.', 'bad-key');
    const readFills = (startTime: number, endTime: number) => getJson<HyperliquidFill[]>('Hyperliquid', 'https://api.hyperliquid.xyz/info', {}, { body: { type: 'userFillsByTime', user: key.apiKey, startTime, endTime } });
    return {
      checkImport: async () => { await readFills(Date.now() - 86_400_000, Date.now()); },
      readHistory: async (since, until, onProgress) => {
        const fills = new Map<number, HyperliquidFill>();
        for (let from = since; ;) {
          const page = await readFills(from, until);
          page.forEach(f => fills.set(f.tid, f));
          const last = Math.max(0, ...page.map(f => f.time));
          onProgress?.(Math.min(0.99, (last - since) / (until - since)));
          // A page that is full can stop in the middle of a moment, so that moment is read again
          if (page.length < 500 || last <= from) break;
          from = last;
        }
        const list = [...fills.values()].filter(f => !/^@|\//.test(f.coin)).sort((a, b) => a.time - b.time);
        const first = new Map<string, number>();
        list.forEach(f => { if (!first.has(f.coin)) first.set(f.coin, number(f.startPosition)); });
        return toHistory('hyperliquid', list.map(f => ({
          symbol: f.coin, side: f.side === 'B' ? 'buy' : 'sell', size: number(f.sz), price: number(f.px), at: f.time, fee: number(f.fee), pointValue: 1,
        })), 'USDC', { heldAtStart: coin => first.get(coin) ?? 0, nameOf: coin => `${coin.replace(/^.*:/, '').toUpperCase()}/USDC` });
      },
    };
  },
};

// --- dYdX. https://docs.dydx.xyz/indexer-client/http/accounts -------------------------------------

interface DydxFill { id: string; market: string; side: 'BUY' | 'SELL'; size: string; price: string; fee?: string; createdAt: string }

export const dydx: Importer = {
  id: 'dydx', name: 'dYdX', offers: 'Crypto perpetuals', covers: 'Covers perpetuals on your main account.', historyDays: 365, isPublic: true,
  regions: { global: { name: 'dYdX', api: 'https://indexer.dydx.trade', site: 'https://dydx.trade' } },
  labels: { apiKey: 'dYdX address' }, importPage: 'https://dydx.trade',
  importSteps: ['Open dYdX and copy your dYdX address from the account menu. It starts with dydx1.', 'Paste it here. An address is public and lets nobody trade, so there is no key to make.'],
  open: async key => {
    if (!/^dydx1[0-9a-z]{38}$/.test(key.apiKey)) throw new BrokerError('This is not a dYdX address. It starts with dydx1. Never paste a private key or a seed phrase.', 'bad-key');
    const call = <T,>(path: string, params: Params) => getJson<T>('dYdX', `https://indexer.dydx.trade/v4/${path}`, {}, {
      params: { address: key.apiKey, subaccountNumber: 0, ...params }, refusals: { 404: 'dYdX has no trading account at this address.' },
    });
    return {
      checkImport: async () => { await call('fills', { limit: 1 }); },
      readHistory: async (since, until, onProgress) => {
        const { positions } = await call<{ positions: { market: string; side: 'LONG' | 'SHORT'; size: string }[] }>('perpetualPositions', { status: 'OPEN' });
        const fills = new Map<string, DydxFill>();
        for (let to = until; ;) {
          const page = (await call<{ fills: DydxFill[] }>('fills', { limit: 100, createdBeforeOrAt: new Date(to).toISOString() })).fills;
          page.forEach(f => fills.set(f.id, f));
          const oldest = Math.min(...page.map(f => Date.parse(f.createdAt)));
          onProgress?.(Math.min(0.99, (until - oldest) / (until - since)));
          if (page.length < 100 || oldest < since || oldest >= to) break;
          to = oldest;
          await wait(100);
        }
        return toHistory('dydx', [...fills.values()].filter(f => Date.parse(f.createdAt) >= since).map(f => ({
          symbol: f.market, side: f.side === 'BUY' ? 'buy' : 'sell', size: number(f.size), price: number(f.price), at: Date.parse(f.createdAt), fee: number(f.fee), pointValue: 1,
        })), 'USDC', { heldNow: market => positions.filter(p => p.market === market).reduce((sum, p) => sum + Math.abs(number(p.size)) * (p.side === 'SHORT' ? -1 : 1), 0), nameOf: market => market.replace('-', '/') });
      },
    };
  },
};
