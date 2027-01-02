import { BrokerError, number, tidy } from './broker';
import { nameOption, readOption, valueOfPoint } from './contracts';
import { HistoryTrade, roundPrice } from './history';
import { flexExecutions } from './flex';
import { ask } from './http';
import { cents, DAY, getJson, Importer, inPeriod, utc, wait } from './importer';
import { Execution, toHistory } from './roundTrips';

// Brokers for stocks, options and futures that trades are only imported from.

const nameOf = (market: string): string => {
  const option = readOption(market);
  return option ? nameOption(option) : market;
};
/** A trade that is only dated counts as noon, so that it stays on its day in every time zone. */
const noonOf = (date: string): number => Date.parse(`${date.slice(0, 10)}T12:00:00Z`);

// --- Interactive Brokers. https://www.interactivebrokers.com/campus/ibkr-api-page/flex-web-service ----

const FLEX = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService';
/** The report is still being made, or too much was asked at once. */
const FLEX_LATER = new Set(['1001', '1004', '1005', '1006', '1007', '1008', '1009', '1018', '1019', '1021']);
const FLEX_ERRORS: Record<string, string> = {
  1012: 'This token has run out. Make a new one in Client Portal.',
  1013: 'This token only works from certain internet addresses. Make one without an IP address.',
  1014: 'Interactive Brokers does not know this query. Copy the Query ID again.',
  1015: 'Interactive Brokers does not know this token. Copy it again.',
};

export const ibkr: Importer = {
  id: 'ibkr', name: 'Interactive Brokers', offers: 'Stocks, options, futures, forex', covers: 'Covers every market in your query. Interactive Brokers adds new trades to it once a day.', historyDays: 365, isAppOnly: true, checkEvery: 240,
  regions: { global: { name: 'Interactive Brokers', api: FLEX, site: 'https://www.interactivebrokers.com' } },
  labels: { apiKey: 'Flex token', accountId: 'Query ID' }, needsAccountId: true, importPage: 'https://www.interactivebrokers.com/sso/Login',
  importSteps: [
    'In Client Portal open Performance & Reports, Flex Queries, and create an Activity Flex Query.',
    'Add the section Trades with Execution and all columns ticked. Choose the format XML and the period Last 365 Calendar Days.',
    'Under Flex Web Service on the same page, turn it on and make a token. Choose one year.',
    'Paste the token here, and the Query ID that the info icon beside your query shows. They can only read.',
  ],
  open: async key => {
    const read = async (path: string, q: string): Promise<Document> => {
      const answer = await ask('Interactive Brokers', 'GET', `${FLEX}/${path}?t=${encodeURIComponent(key.apiKey)}&q=${encodeURIComponent(q)}&v=3`);
      const page = new DOMParser().parseFromString(answer.text, 'text/xml');
      if (answer.status >= 400 || page.querySelector('parsererror')) throw new BrokerError('Interactive Brokers did not answer properly. Try again in a few minutes.', answer.status);
      return page;
    };
    const textOf = (page: Document, name: string) => page.querySelector(name)?.textContent?.trim() ?? '';
    const refuse = (code: string, page: Document): never => {
      throw new BrokerError(FLEX_ERRORS[code] ?? `Interactive Brokers says: ${textOf(page, 'ErrorMessage') || code}`, code || 'flex');
    };
    /** Asks until the report is ready. */
    const patiently = async (path: string, q: string, isReady: (page: Document) => boolean): Promise<Document> => {
      for (let tries = 0; ; tries++) {
        const page = await read(path, q);
        if (isReady(page)) return page;
        const code = textOf(page, 'ErrorCode');
        if (!FLEX_LATER.has(code)) refuse(code, page);
        if (tries >= 8) throw new BrokerError('Interactive Brokers is still making your report. Try again in a few minutes.', code);
        await wait(3000 + tries * 1500);
      }
    };
    const request = () => patiently('SendRequest', key.accountId ?? '', page => textOf(page, 'Status') === 'Success');
    return {
      checkImport: async () => {
        if (!key.accountId) throw new BrokerError('Enter the Query ID too.', 'bad-key');
        await request();
      },
      readHistory: async (since, _until, onProgress) => {
        const reference = textOf(await request(), 'ReferenceCode');
        onProgress?.(0.3);
        await wait(1100);
        const report = await patiently('GetStatement', reference, page => page.documentElement.nodeName === 'FlexQueryResponse');
        onProgress?.(0.9);
        const { executions, hasTrades } = flexExecutions(report);
        if (!hasTrades && report.querySelector('FlexStatement > *:not(Trades)')) throw new BrokerError('This query has no trades section. Edit it and add Trades, with Execution and all columns ticked.', 'no-trades');
        const history = toHistory('ibkr', executions, executions[0]?.currency ?? 'USD');
        // A day's trades come the morning after, so a few days are always looked at again
        return { ...history, openSince: undefined, trades: inPeriod(history.trades, since - 5 * DAY) };
      },
    };
  },
};

// --- Alpaca. https://docs.alpaca.markets/reference/getaccountactivitiesbyactivitytype-1 ------------

interface AlpacaFill { id: string; transaction_time: string; price: string; qty: string; side: string; symbol: string }

export const alpaca: Importer = {
  id: 'alpaca', name: 'Alpaca', offers: 'Stocks, options, crypto', covers: 'Covers stocks, options and crypto. Alpaca has no keys that only read, but this app never trades with it.', historyDays: 365,
  regions: { live: { name: 'Live account', api: 'https://api.alpaca.markets', site: 'https://app.alpaca.markets' }, paper: { name: 'Paper account', api: 'https://paper-api.alpaca.markets', site: 'https://app.alpaca.markets' } },
  labels: { apiKey: 'API key ID', passphrase: 'Secret key' }, importPage: 'https://app.alpaca.markets',
  importSteps: ['Open your Alpaca dashboard, and switch to the account you want.', 'Generate a key under API Keys.', 'Paste the key ID and the secret here.'],
  open: async key => {
    const call = <T,>(path: string, params?: Record<string, string | number | undefined>) =>
      getJson<T>('Alpaca', `${alpaca.regions[key.region].api}/v2/${path}`, { 'APCA-API-KEY-ID': key.apiKey, 'APCA-API-SECRET-KEY': key.passphrase ?? '' }, { params });
    return {
      checkImport: async () => { await call('account/activities/FILL', { page_size: 1 }); },
      readHistory: async (since, until, onProgress) => {
        const positions = await call<{ symbol: string; qty: string; side?: string }[]>('positions');
        const fills: AlpacaFill[] = [];
        for (let token: string | undefined; ;) {
          const page = await call<AlpacaFill[]>('account/activities/FILL', { after: new Date(since).toISOString(), until: new Date(until).toISOString(), direction: 'asc', page_size: 100, page_token: token });
          fills.push(...page);
          if (page.length < 100) break;
          token = page.at(-1)!.id;
          onProgress?.(Math.min(0.99, (Date.parse(page.at(-1)!.transaction_time) - since) / (until - since)));
        }
        const plainName = (symbol: string) => symbol.replace('/', '');
        return toHistory('alpaca', fills.map(f => ({
          symbol: f.symbol, side: f.side === 'buy' ? 'buy' : 'sell', size: number(f.qty), price: number(f.price), at: Date.parse(f.transaction_time), pointValue: valueOfPoint(f.symbol) ?? 1,
        })), 'USD', { dust: 0.005, nameOf, heldNow: market => positions.filter(p => plainName(p.symbol) === plainName(market)).reduce((sum, p) => sum + Math.abs(number(p.qty)) * (p.side === 'short' || number(p.qty) < 0 ? -1 : 1), 0) });
      },
    };
  },
};

// --- Tradier. https://docs.tradier.com/reference/brokerage-api-accounts-get-account-gainloss --------

interface ClosedLot { close_date: string; open_date: string; cost: number; proceeds: number; gain_loss: number; quantity: number; symbol: string }
/** Tradier gives a list of one as the thing itself, and an empty one as the word null. */
const listOf = <T,>(value: T | T[] | undefined): T[] => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);

export const tradier: Importer = {
  id: 'tradier', name: 'Tradier', offers: 'Stocks, options', covers: 'Covers stocks and options. Tradier gives the day of a trade, not the time.', historyDays: 365, checkEvery: 120,
  regions: { global: { name: 'Tradier', api: 'https://api.tradier.com', site: 'https://dash.tradier.com' } },
  labels: { apiKey: 'Access token' }, importPage: 'https://dash.tradier.com/settings/api',
  importSteps: ['Open Settings, API Access on Tradier and create a production access token.', 'Paste it here. A Tradier token can also trade, which this app never does with it.'],
  open: async key => {
    const call = <T,>(path: string, params?: Record<string, string | number>) => getJson<T>('Tradier', `https://api.tradier.com/v1/${path}`, { Authorization: `Bearer ${key.apiKey}`, Accept: 'application/json' }, { params });
    const readAccounts = async () => listOf((await call<{ profile?: { account?: { account_number: string } | { account_number: string }[] } }>('user/profile')).profile?.account).map(a => a.account_number);
    return {
      checkImport: async () => { await readAccounts(); },
      readHistory: async (since, _until, onProgress) => {
        // Lots appear a few days after the sale
        const from = since - 5 * DAY;
        const accounts = await readAccounts();
        const trades: HistoryTrade[] = [];
        const seen = new Map<string, number>();
        for (const [i, account] of accounts.entries()) {
          for (let page = 1; page <= 200; page++) {
            const { gainloss } = await call<{ gainloss?: { closed_position?: ClosedLot | ClosedLot[] } | 'null' | null }>(`accounts/${account}/gainloss`, { page, limit: 100, sortBy: 'closedate', sort: 'desc' });
            const lots = listOf(typeof gainloss === 'object' ? gainloss?.closed_position : undefined);
            lots.forEach(lot => {
              const size = Math.abs(lot.quantity);
              const isShort = lot.quantity < 0;
              const unit = size * (valueOfPoint(lot.symbol) ?? 1);
              const [bought, sold] = [Math.abs(lot.cost) / unit, Math.abs(lot.proceeds) / unit].map(roundPrice);
              const base = `tradier:${account}:${lot.symbol}:${lot.open_date.slice(0, 10)}:${lot.close_date.slice(0, 10)}:${size}:${lot.gain_loss}`;
              const again = seen.get(base) ?? 0;
              seen.set(base, again + 1);
              trades.push({
                key: again ? `${base}#${again}` : base, market: lot.symbol, symbol: nameOf(lot.symbol), direction: isShort ? 'short' : 'long', volume: size,
                entryPrice: isShort ? sold : bought, exitPrice: isShort ? bought : sold, openedAt: noonOf(lot.open_date), closedAt: noonOf(lot.close_date), ...utc, profit: cents(lot.gain_loss),
              });
            });
            if (lots.length < 100 || noonOf(lots.at(-1)!.close_date) < from) break;
          }
          onProgress?.((i + 1) / accounts.length);
        }
        return { trades: inPeriod(trades, from), startedEarlier: 0, currency: 'USD' };
      },
    };
  },
};

// --- tastytrade. https://developer.tastytrade.com -----------------------------------------------------

interface TastyTransaction {
  'transaction-type': string; 'transaction-sub-type': string; action?: string; symbol?: string; quantity?: string; price?: string; 'executed-at': string;
  commission?: string; 'clearing-fees'?: string; 'regulatory-fees'?: string; 'proprietary-index-option-fees'?: string;
}

export const tastytrade: Importer = {
  id: 'tastytrade', name: 'tastytrade', offers: 'Stocks, options, futures', covers: 'Covers stocks, options, futures and crypto on all your accounts.', historyDays: 365, isAppOnly: true,
  regions: { global: { name: 'tastytrade', api: 'https://api.tastyworks.com', site: 'https://my.tastytrade.com' } },
  labels: { apiKey: 'Client secret', passphrase: 'Refresh token' }, importPage: 'https://my.tastytrade.com',
  importSteps: ['On my.tastytrade.com open Manage, My Profile, API, OAuth Applications and create an application with only the scope read.', 'Copy its client secret. Then choose Manage, Create Grant and copy the refresh token.', 'Paste both here. With that scope they cannot trade.'],
  open: async key => {
    const api = 'https://api.tastyworks.com';
    const { access_token } = await getJson<{ access_token: string }>('tastytrade', `${api}/oauth/token`, {}, {
      body: { grant_type: 'refresh_token', refresh_token: key.passphrase, client_secret: key.apiKey },
      refusals: { 400: 'tastytrade did not accept the client secret or the refresh token. Copy both again.', 401: 'tastytrade did not accept the client secret or the refresh token. Copy both again.' },
    });
    const call = <T,>(path: string, params?: Record<string, string | number>) => getJson<{ data: { items: T[] }; pagination?: { 'total-pages': number } }>('tastytrade', `${api}${path}`, { Authorization: `Bearer ${access_token}`, Accept: 'application/json' }, { params });
    const readAccounts = async () => (await call<{ account: { 'account-number': string } }>('/customers/me/accounts')).data.items.map(i => i.account['account-number']);
    return {
      checkImport: async () => { await readAccounts(); },
      readHistory: async (since, _until, onProgress) => {
        const accounts = await readAccounts();
        const all: ReturnType<typeof toHistory>[] = [];
        for (const [i, account] of accounts.entries()) {
          const rows: TastyTransaction[] = [];
          for (let page = 0, pages = 1; page < pages; page++) {
            const answer = await call<TastyTransaction>(`/accounts/${account}/transactions`, { 'start-at': new Date(since).toISOString(), sort: 'Asc', 'per-page': 250, 'page-offset': page });
            rows.push(...answer.data.items);
            pages = answer.pagination?.['total-pages'] ?? 1;
          }
          const positions = (await call<{ symbol: string; quantity: string; 'quantity-direction': string }>(`/accounts/${account}/positions`)).data.items;
          const executions = rows.flatMap((t): Execution[] => {
            const isExpiry = t['transaction-type'] === 'Receive Deliver' && /expir|assign|exercise/i.test(t['transaction-sub-type']);
            if (!t.symbol || (t['transaction-type'] !== 'Trade' && !isExpiry)) return [];
            // The shares of an assignment come as a line of their own, which says Buy or Sell to Open or Close
            const isOption = readOption(t.symbol) !== null || /^\.\//.test(t.symbol);
            if (isExpiry && isOption) return [{ symbol: t.symbol, side: 'sell', size: number(t.quantity), price: 0, at: Date.parse(t['executed-at']), isExpiry, pointValue: readOption(t.symbol) ? 100 : undefined }];
            const effect = /to open/i.test(t.action ?? '') ? 'open' : /to close/i.test(t.action ?? '') ? 'close' : undefined;
            if (!/^(buy|sell)/i.test(t.action ?? '')) return [];
            const fee = [t.commission, t['clearing-fees'], t['regulatory-fees'], t['proprietary-index-option-fees']].reduce((sum, f) => sum + Math.abs(number(f)), 0);
            return [{ symbol: t.symbol, side: /^buy/i.test(t.action!) ? 'buy' : 'sell', size: number(t.quantity), price: number(t.price), at: Date.parse(t['executed-at']), effect, fee: tidy(fee), pointValue: valueOfPoint(t.symbol) }];
          });
          all.push(toHistory(`tastytrade:${account}`, executions, 'USD', {
            dust: 0.005, nameOf: market => nameOf(market).replace(/^\.?\//, ''),
            heldNow: market => positions.filter(p => p.symbol === market).reduce((sum, p) => sum + Math.abs(number(p.quantity)) * (p['quantity-direction'] === 'Short' ? -1 : 1), 0),
          }));
          onProgress?.((i + 1) / accounts.length);
        }
        const open = all.flatMap(h => h.openSince ?? []);
        return { trades: all.flatMap(h => h.trades), startedEarlier: all.reduce((sum, h) => sum + h.startedEarlier, 0), openSince: open.length ? Math.min(...open) : undefined, currency: 'USD' };
      },
    };
  },
};

// --- Trading 212. https://docs.trading212.com/api/historical-events/orders_1 -----------------------------

interface Trading212Item {
  fill?: { filledAt: string; price: number; quantity: number; type: string; walletImpact?: { currency: string; realisedProfitLoss?: number; taxes?: { quantity: number }[] } };
  order: { side?: 'BUY' | 'SELL'; ticker: string; quantity?: number };
}

export const trading212: Importer = {
  id: 'trading212', name: 'Trading 212', offers: 'Stocks, ETFs', covers: 'Covers Invest and Stocks ISA accounts. Trading 212 has no keys for CFD accounts.', historyDays: 365,
  regions: { live: { name: 'Real account', api: 'https://live.trading212.com', site: 'https://app.trading212.com' }, demo: { name: 'Practice account', api: 'https://demo.trading212.com', site: 'https://app.trading212.com' } },
  labels: { apiKey: 'API key ID', passphrase: 'Secret key' }, importPage: 'https://app.trading212.com',
  importSteps: ['In the Trading 212 app open Settings, API and generate a key with no IP restriction.', 'Tick only History, Orders.', 'Paste the key ID and the secret here.'],
  open: async key => {
    const { api } = trading212.regions[key.region];
    const read = (path: string) => getJson<{ items: Trading212Item[]; nextPagePath?: string | null }>('Trading 212', `${api}${path}`, { Authorization: `Basic ${btoa(`${key.apiKey}:${key.passphrase ?? ''}`)}` });
    return {
      checkImport: async () => { await read('/api/v0/equity/history/orders?limit=1'); },
      readHistory: async (since, until, onProgress) => {
        const fills: (Trading212Item & { fill: NonNullable<Trading212Item['fill']> })[] = [];
        for (let path: string | null | undefined = '/api/v0/equity/history/orders?limit=50'; path;) {
          const page = await read(path);
          const filled = page.items.filter((i): i is typeof fills[number] => i.fill?.type === 'TRADE');
          fills.push(...filled);
          const oldest = Math.min(...filled.map(i => Date.parse(i.fill.filledAt)));
          onProgress?.(Math.min(0.99, Math.max(0, (until - oldest) / (until - since)) || 0));
          if (oldest < since) break;
          path = page.nextPagePath && (page.nextPagePath.startsWith('/') ? page.nextPagePath : `/api/v0/equity/history/orders?${page.nextPagePath}`);
          if (path) await wait(3100); // 20 requests a minute are allowed
        }
        return toHistory('trading212', fills.filter(i => Date.parse(i.fill.filledAt) >= since).map(({ fill, order }) => {
          const isSale = order.side ? order.side === 'SELL' : fill.quantity < 0;
          const wallet = fill.walletImpact;
          return {
            symbol: order.ticker, side: isSale ? 'sell' : 'buy', effect: isSale ? 'close' : 'open', size: Math.abs(fill.quantity), price: fill.price, at: Date.parse(fill.filledAt),
            fee: (wallet?.taxes ?? []).reduce((sum, t) => sum + Math.abs(t.quantity), 0), netProfit: isSale ? wallet?.realisedProfitLoss : undefined, currency: wallet?.currency,
          } satisfies Execution;
        }), fills[0]?.fill.walletImpact?.currency ?? '', { dust: 1e-4, nameOf: ticker => ticker.replace(/_.*$/, '') });
      },
    };
  },
};

// --- TopstepX. https://gateway.docs.projectx.com ------------------------------------------------------

interface ProjectXTrade { id: number; contractId: string; creationTimestamp: string; price: number; profitAndLoss: number | null; fees: number; commissions?: number | null; side: 0 | 1; size: number; voided: boolean }

export const topstepx: Importer = {
  id: 'topstepx', name: 'TopstepX', offers: 'Futures, funded accounts', covers: 'Covers every Topstep account on your login. Topstep charges for API access, so importing the file is the free way.', historyDays: 365,
  regions: { global: { name: 'TopstepX', api: 'https://api.topstepx.com', site: 'https://topstepx.com' } },
  labels: { apiKey: 'API key', accountId: 'TopstepX username' }, needsAccountId: true, importPage: 'https://topstepx.com/settings',
  importSteps: ['In TopstepX open Settings, API. Link your ProjectX subscription and add an API key.', 'Paste the key and your TopstepX username here. The key can also trade, which this app never does with it.'],
  open: async key => {
    interface Result { success: boolean; errorCode: number; errorMessage?: string | null }
    const call = async <T,>(path: string, body: unknown, token?: string): Promise<T & Result> => {
      const answer = await getJson<T & Result>('TopstepX', `https://api.topstepx.com/api/${path}`, { Accept: 'text/plain', ...(token && { Authorization: `Bearer ${token}` }) }, { body });
      if (!answer.success) throw new BrokerError(path === 'Auth/loginKey' ? 'TopstepX did not accept the key or the username. Check both, and that your API subscription is active.' : `TopstepX says: ${answer.errorMessage || answer.errorCode}`, answer.errorCode);
      return answer;
    };
    const { token } = await call<{ token: string }>('Auth/loginKey', { userName: key.accountId, apiKey: key.apiKey });
    const readAccounts = async () => (await call<{ accounts: { id: number }[] }>('Account/search', { onlyActiveAccounts: false }, token)).accounts;
    return {
      checkImport: async () => { await readAccounts(); },
      readHistory: async (since, until, onProgress) => {
        const accounts = await readAccounts();
        const names = new Map<string, string>();
        const all: ReturnType<typeof toHistory>[] = [];
        for (const [i, { id }] of accounts.entries()) {
          const trades = (await call<{ trades: ProjectXTrade[] }>('Trade/search', { accountId: id, startTimestamp: new Date(since).toISOString(), endTimestamp: new Date(until).toISOString() }, token)).trades.filter(t => !t.voided);
          for (const contractId of new Set(trades.map(t => t.contractId))) {
            if (names.has(contractId)) continue;
            // Their ids hold codes of their own, such as EP for ES
            const name = await call<{ contract?: { name: string } }>('Contract/searchById', { contractId }, token).then(a => a.contract?.name, () => undefined);
            names.set(contractId, name ?? contractId.split('.').slice(-2).join(''));
          }
          all.push(toHistory(`topstepx:${id}`, trades.map((t): Execution => {
            const isOpening = t.profitAndLoss === null;
            return {
              symbol: names.get(t.contractId)!, side: t.side === 0 ? 'buy' : 'sell', effect: isOpening ? 'open' : 'close', size: t.size, price: t.price, at: Date.parse(t.creationTimestamp),
              fee: Math.abs(t.fees ?? 0) + Math.abs(t.commissions ?? 0), profit: isOpening ? undefined : t.profitAndLoss!,
            };
          }), 'USD'));
          onProgress?.((i + 1) / accounts.length);
        }
        const open = all.flatMap(h => h.openSince ?? []);
        return { trades: all.flatMap(h => h.trades), startedEarlier: all.reduce((sum, h) => sum + h.startedEarlier, 0), openSince: open.length ? Math.min(...open) : undefined, currency: 'USD' };
      },
    };
  },
};

