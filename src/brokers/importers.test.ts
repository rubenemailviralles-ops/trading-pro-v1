// @vitest-environment jsdom
import { createHash, createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { checkImportCredentials, IMPORTERS, importerOf } from './index';
import { Credentials } from './broker';
import { HistoryTrade } from './history';
import { ImportOnlyId } from './importer';

// Answers as in each broker's own documentation, with made-up trades. No broker is asked.

vi.mock('./importer', async original => ({ ...await original<typeof import('./importer')>(), wait: () => Promise.resolve() }));

const HOUR = 3_600_000;
const START = Date.UTC(2026, 0, 14, 9);
const SINCE = START - 24 * HOUR;
const UNTIL = START + 48 * HOUR;
const typed: Credentials = { region: 'global', apiKey: 'my-key', secret: 'my-secret', passphrase: 'my-pass', accountId: 'my-id' };

interface Call { url: URL; path: string; headers: Record<string, string>; body: any }
type Answers = (call: Call) => unknown;
let calls: Call[] = [];

function answerWith(answers: Answers) {
  calls = [];
  vi.stubGlobal('fetch', async (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
    const call = { url, path: url.pathname, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const answer = answers(call);
    const { status = 200, data = answer } = (answer as { status?: number; data?: unknown } | undefined)?.status ? answer as { status: number; data: unknown } : {};
    return { status, text: async () => (typeof data === 'string' ? data : JSON.stringify(data)) };
  });
}
async function read(id: ImportOnlyId, answers: Answers, changes: Partial<Credentials> = {}, since = SINCE) {
  answerWith(answers);
  const broker = importerOf(id);
  const key = await checkImportCredentials(broker, { ...typed, region: Object.keys(broker.regions)[0], ...changes });
  return (await broker.open(key)).readHistory(since, UNTIL);
}
const short = ({ symbol, direction, volume, entryPrice, exitPrice, profit, openedAt, closedAt }: HistoryTrade) => [symbol, direction, volume, entryPrice, exitPrice, profit, (openedAt - START) / HOUR, (closedAt - START) / HOUR];
const iso = (hours: number) => new Date(START + hours * HOUR).toISOString();

afterEach(() => vi.unstubAllGlobals());

describe('crypto exchanges', () => {
  it('reads Bitget, page by page, with a signature it accepts', async () => {
    const row = (i: number) => ({ symbol: 'XRPUSDT', holdSide: 'long', openAvgPrice: '0.6', closeAvgPrice: '0.5', openTotalPos: '10', closeTotalPos: '10', netProfit: '-1.02', openFee: '-0.01', closeFee: '-0.01', ctime: String(START + i), utime: String(START + HOUR) });
    const history = await read('bitget', ({ url }) => ({ code: '00000', msg: 'success', data: url.searchParams.get('productType') !== 'USDT-FUTURES' ? { list: null } : url.searchParams.get('idLessThan') ? { list: [row(200)], endId: '9' } : { list: Array.from({ length: 100 }, (_, i) => row(i)), endId: '5' } }));
    expect(history.trades).toHaveLength(101);
    expect(short(history.trades[0])).toEqual(['XRPUSDT', 'long', 10, 0.6, 0.5, -1.02, 0, 1]);
    const { url, headers } = calls.at(-1)!;
    expect(headers['ACCESS-SIGN']).toBe(createHmac('sha256', 'my-secret').update(`${headers['ACCESS-TIMESTAMP']}GET${url.pathname}${url.search}`).digest('base64'));
  });

  it('turns to the unified account of Bitget when the older address refuses', async () => {
    const history = await read('bitget', ({ path, url }) => (path.includes('/v2/') ? { code: '40085', msg: 'unified account' } : {
      code: '00000', msg: '', data: { list: url.searchParams.get('category') === 'USDT-FUTURES' ? [{ symbol: 'BTCUSDT', posSide: 'short', openPriceAvg: '100', closePriceAvg: '90', closeTotalPos: '1', netProfit: '9.9', openFeeTotal: '-0.05', closeFeeTotal: '-0.05', createdTime: String(START), updatedTime: String(START + HOUR) }] : [] },
    }));
    expect(history.trades.map(short)).toEqual([['BTCUSDT', 'short', 1, 100, 90, 9.9, 0, 1]]);
  });

  it('reads KuCoin a week at a time', async () => {
    const history = await read('kucoin', ({ url }) => ({ code: '200000', data: { totalPage: 1, items: Number(url.searchParams.get('to')) === UNTIL ? [
      { closeId: '1', symbol: 'XBTUSDTM', settleCurrency: 'USDT', side: 'SHORT', type: 'CLOSE_SHORT', pnl: '9.5', tradeFee: '0.5', openTime: START, closeTime: START + HOUR, openPrice: '100', closePrice: '90' },
      { closeId: '2', symbol: 'XBTUSDM', settleCurrency: 'XBT', side: 'LONG', pnl: '0.1', tradeFee: '0', openTime: START, closeTime: START + HOUR, openPrice: '100', closePrice: '90' },
    ] : [] } }), {}, UNTIL - 20 * 24 * HOUR);
    expect(history.trades.map(short)).toEqual([['BTCUSDT', 'short', undefined, 100, 90, 9.5, 0, 1]]);
    expect(calls.slice(1)).toHaveLength(3);
    expect(calls[0].headers['KC-API-PASSPHRASE']).toBe(createHmac('sha256', 'my-secret').update('my-pass').digest('base64'));
  });

  it('reads MEXC and counts its contracts in coins', async () => {
    const history = await read('mexc', ({ path }) => (path.endsWith('/detail') ? { data: [{ symbol: 'BTC_USDT', contractSize: 0.0001 }] } : {
      success: true, code: 0, data: [{ positionId: 7, symbol: 'BTC_USDT', positionType: 2, closeVol: 50, openAvgPrice: 90000, closeAvgPrice: 89000, realised: 4.5, fee: 0.5, createTime: START, updateTime: START + HOUR }],
    }));
    expect(history.trades.map(short)).toEqual([['BTCUSDT', 'short', 0.005, 90000, 89000, 4.5, 0, 1]]);
  });

  it('works out the side on BloFin when it is not told', async () => {
    const row = { instId: 'BTC-USDT', closePositions: '1', openAveragePrice: '100', createTime: String(START), updateTime: String(START + HOUR), fee: '-0.1' };
    const history = await read('blofin', () => ({ code: '0', msg: '', data: [
      { ...row, historyId: '1', positionSide: 'net', closeAveragePrice: '90', realizedPnl: '9.9' },
      { ...row, historyId: '2', positionSide: 'net', closeAveragePrice: '90', realizedPnl: '-10.1' },
      { ...row, historyId: '3', positionSide: 'short', closeAveragePrice: '100', realizedPnl: '-0.1' },
    ] }));
    expect(history.trades.map(t => t.direction)).toEqual(['short', 'long', 'short']);
  });

  it('joins what Kraken writes down about a position, and signs with the decoded key', async () => {
    const secret = Buffer.from('a private key').toString('base64');
    const event = (hours: number, oldPosition: string, newPosition: string, more: object) => ({ event: { PositionUpdate: { tradeable: 'PF_XBTUSD', oldPosition, newPosition, timestamp: START + hours * HOUR, updateReason: 'trade', positionChange: 'x', ...more } } });
    const history = await read('kraken', () => ({ elements: [
      event(0, '5', '0', { executionPrice: '80', executionSize: '5', fee: '0' }), // from before the period
      event(1, '0', '2', { executionPrice: '100', executionSize: '2', fee: '0.1' }),
      event(2, '2', '2', { updateReason: 'fundingRealisation', realizedFunding: '-0.01' }),
      event(3, '2', '0', { executionPrice: '110', executionSize: '2', fee: '0.1' }),
    ] }), { secret });
    expect(history.trades.map(short)).toEqual([['BTC/USD', 'long', 2, 100, 110, 19.8, 1, 3]]);
    expect(history.startedEarlier).toBe(1);
    const { url, headers } = calls.at(-1)!;
    const digest = createHash('sha256').update(`${url.search.slice(1)}/api/history/v3/positions`).digest();
    expect(headers.Authent).toBe(createHmac('sha512', 'a private key').update(digest).digest('base64'));
  });

  it('joins fills on Hyperliquid and dYdX, and refuses anything that is not an address', async () => {
    const fill = (tid: number, hours: number, side: 'A' | 'B', startPosition: string, px: string, sz: string, coin = 'ETH') => ({ tid, time: START + hours * HOUR, side, startPosition, px, sz, coin, fee: '0.5', closedPnl: '0', dir: '' });
    const address = `0x${'a1'.repeat(20)}`;
    const history = await read('hyperliquid', () => [fill(1, 0, 'B', '0', '100', '1'), fill(2, 1, 'B', '1', '110', '1'), fill(3, 2, 'A', '2', '120', '3'), fill(4, 3, 'B', '-1', '110', '1'), fill(5, 3, 'B', '0', '1', '1', '@107')], { apiKey: address });
    expect(history.trades.map(short)).toEqual([['ETH/USDC', 'long', 2, 105, 120, 28.67, 0, 2], ['ETH/USDC', 'short', 1, 120, 110, 9.33, 2, 3]]);
    await expect(read('hyperliquid', () => [], { apiKey: 'a'.repeat(64) })).rejects.toThrow(/Never paste a private key/);
    expect(calls).toHaveLength(0);

    const dydx = await read('dydx', ({ path }) => (path.endsWith('perpetualPositions') ? { positions: [{ market: 'BTC-USD', side: 'LONG', size: '1' }] } : { fills: [
      { id: 'c', market: 'BTC-USD', side: 'BUY', size: '1', price: '95', fee: '0', createdAt: iso(3) },
      { id: 'b', market: 'BTC-USD', side: 'BUY', size: '1', price: '90', fee: '0.1', createdAt: iso(1) },
      { id: 'a', market: 'BTC-USD', side: 'SELL', size: '1', price: '100', fee: '0.1', createdAt: iso(0) },
    ] }), { apiKey: `dydx1${'q'.repeat(38)}` });
    expect(dydx.trades.map(short)).toEqual([['BTC/USD', 'short', 1, 100, 90, 9.8, 0, 1]]);
    expect(dydx.openSince).toBe(START + 3 * HOUR);
  });

  it('explains a key that is refused', async () => {
    await expect(read('bitget', () => ({ code: '40009', msg: 'sign signature error' }))).rejects.toThrow(/did not accept this key/);
    await expect(read('kucoin', () => ({ code: '400003', msg: 'KC-API-KEY not exists' }))).rejects.toThrow(/did not accept this key/);
    await expect(read('kraken', () => ({ elements: [] }), { secret: 'not_base64' })).rejects.toThrow(/secret is not complete/);
  });
});

describe('stock, option and futures brokers', () => {
  it('reads an Interactive Brokers Flex query, and waits while it is made', async () => {
    let asked = 0;
    const trade = (more: string) => `<Trade assetCategory="STK" symbol="AAPL" currency="USD" multiplier="1" levelOfDetail="EXECUTION" ${more} />`;
    const answers: Answers = ({ path }) => (path.endsWith('SendRequest')
      ? '<FlexStatementResponse><Status>Success</Status><ReferenceCode>42</ReferenceCode><Url>x</Url></FlexStatementResponse>'
      : asked++ === 0 ? '<FlexStatementResponse><Status>Warn</Status><ErrorCode>1019</ErrorCode><ErrorMessage>Statement generation in progress</ErrorMessage></FlexStatementResponse>'
        : `<FlexQueryResponse><FlexStatements><FlexStatement><Trades>${trade('dateTime="20260114;093000" quantity="10" buySell="BUY" tradePrice="190" ibCommission="-1" openCloseIndicator="O"')}${trade('dateTime="20260114;103000" quantity="-10" buySell="SELL" tradePrice="192" ibCommission="-1" openCloseIndicator="C"')}</Trades></FlexStatement></FlexStatements></FlexQueryResponse>`);
    const history = await read('ibkr', answers);
    expect(history.trades.map(short)).toEqual([['AAPL', 'long', 10, 190, 192, 18, 5.5, 6.5]]);
    expect(calls.at(-1)!.url.searchParams.get('q')).toBe('42');
    await expect(read('ibkr', () => '<FlexStatementResponse><Status>Fail</Status><ErrorCode>1015</ErrorCode><ErrorMessage>Token is invalid.</ErrorMessage></FlexStatementResponse>')).rejects.toThrow(/does not know this token/);
  });

  it('joins Alpaca fills around what is held now', async () => {
    const fill = (id: string, hours: number, side: string, qty: string, price: string, symbol = 'AAPL') => ({ id, activity_type: 'FILL', transaction_time: iso(hours), side, qty, price, symbol });
    const history = await read('alpaca', ({ path }) => (path.endsWith('positions') ? [{ symbol: 'MSFT', qty: '5', side: 'long' }] : [
      fill('1', 0, 'buy', '10', '190'), fill('2', 1, 'sell', '4', '191'), fill('3', 2, 'sell', '6', '192'), fill('4', 2, 'buy', '5', '400', 'MSFT'),
      fill('5', 3, 'sell_short', '1', '2', 'AAPL260117C00200000'), fill('6', 4, 'buy', '1', '1', 'AAPL260117C00200000'),
    ]));
    expect(history.trades.map(short)).toEqual([['AAPL', 'long', 10, 190, 191.6, 16, 0, 2], ['AAPL 17JAN26 200C', 'short', 1, 2, 1, 100, 3, 4]]);
    expect(calls[0].headers['APCA-API-SECRET-KEY']).toBe('my-pass');
  });

  it('reads Tradier lots, also when there is only one', async () => {
    const lot = { close_date: '2026-01-15T00:00:00.000Z', open_date: '2026-01-14T00:00:00.000Z', cost: 150, proceeds: 200, gain_loss: 50, quantity: 1, symbol: 'AAPL260117C00200000' };
    const answers = (closed: unknown): Answers => ({ path }) => (path.endsWith('profile') ? { profile: { account: { account_number: 'A1' } } } : { gainloss: closed });
    expect((await read('tradier', answers({ closed_position: lot }))).trades.map(short)).toEqual([['AAPL 17JAN26 200C', 'long', 1, 1.5, 2, 50, 3, 27]]);
    expect((await read('tradier', answers({ closed_position: [{ ...lot, quantity: -1, gain_loss: 50, cost: 150, proceeds: 200 }, lot] }))).trades.map(t => [t.direction, t.entryPrice])).toEqual([['short', 2], ['long', 1.5]]);
    expect((await read('tradier', answers('null'))).trades).toEqual([]);
  });

  it('reads tastytrade with costs, an expiry and a future that was turned round', async () => {
    const row = (hours: number, action: string, symbol: string, quantity: string, price: string, more = {}) => ({ 'transaction-type': 'Trade', 'transaction-sub-type': action, action, symbol, quantity, price, 'executed-at': iso(hours), commission: '1.0', 'regulatory-fees': '0.1', ...more });
    const history = await read('tastytrade', ({ path }) => (path.endsWith('/oauth/token') ? { access_token: 't' } : path.endsWith('/accounts') ? { data: { items: [{ account: { 'account-number': 'X1' } }] } }
      : path.endsWith('/positions') ? { data: { items: [] } } : { data: { items: [
        row(0, 'Sell to Open', 'AAPL  260117C00200000', '1', '2'),
        row(1, 'Buy', '/MESH6', '1', '6000'), row(2, 'Sell', '/MESH6', '2', '6010'), row(3, 'Buy', '/MESH6', '1', '6005'),
        { 'transaction-type': 'Money Movement', 'transaction-sub-type': 'Deposit', 'executed-at': iso(3) },
        { 'transaction-type': 'Receive Deliver', 'transaction-sub-type': 'Expiration', action: 'Buy to Close', symbol: 'AAPL  260117C00200000', quantity: '1', 'executed-at': iso(4) },
      ] }, pagination: { 'total-pages': 1 } }));
    expect(history.trades.map(short)).toEqual([['MESH6', 'long', 1, 6000, 6010, 48.35, 1, 2], ['MESH6', 'short', 1, 6010, 6005, 23.35, 2, 3], ['AAPL 17JAN26 200C', 'short', 1, 2, 0, 198.9, 0, 4]]);
    expect(calls[0].body).toEqual({ grant_type: 'refresh_token', refresh_token: 'my-pass', client_secret: 'my-key' });
  });

  it('reads Trading 212 in the currency of the account', async () => {
    const item = (hours: number, side: string, price: number, realisedProfitLoss?: number, quantity = 2) => ({ order: { side, ticker: 'AAPL_US_EQ' }, fill: { type: 'TRADE', filledAt: iso(hours), price, quantity: side === 'SELL' ? -quantity : quantity, walletImpact: { currency: 'GBP', realisedProfitLoss, taxes: [{ quantity: -0.2 }] } } });
    const history = await read('trading212', ({ url }) => (url.searchParams.has('cursor') ? { items: [item(1, 'BUY', 190), item(0, 'SELL', 180, 3, 1)], nextPagePath: null } : { items: [item(2, 'SELL', 195, 7.1)], nextPagePath: '/api/v0/equity/history/orders?limit=50&cursor=9' }));
    expect(history.trades.map(short)).toEqual([['AAPL', 'long', 2, 190, 195, 7.1, 1, 2]]);
    expect(history).toMatchObject({ startedEarlier: 1, currency: 'GBP' });
  });

  it('reads every TopstepX account, without voided trades', async () => {
    const trade = (hours: number, side: 0 | 1, price: number, profitAndLoss: number | null, voided = false) => ({ id: hours, contractId: 'CON.F.US.EP.H26', creationTimestamp: iso(hours), price, profitAndLoss, fees: 1.4, side, size: 1, voided });
    const history = await read('topstepx', ({ path, body }) => (path.endsWith('loginKey') ? { success: body.userName === 'my-id', token: 't' } : path.endsWith('Account/search') ? { success: true, accounts: [{ id: 5 }] }
      : path.endsWith('searchById') ? { success: true, contract: { name: 'ESH6' } } : { success: true, trades: [trade(0, 1, 6000, null), trade(1, 0, 5990, 500), trade(2, 0, 1, null, true)] }));
    expect(history.trades.map(short)).toEqual([['ESH6', 'short', 1, 6000, 5990, 497.2, 0, 1]]);
  });
});

describe('the list of brokers', () => {
  it('has each broker once, with the address of each in the Android app too', () => {
    expect(new Set(IMPORTERS.map(b => b.id)).size).toBe(IMPORTERS.length);
    const java = fs.readFileSync('android/app/src/main/java/com/tradingpro/v1/BrokerRequests.java', 'utf8');
    IMPORTERS.flatMap(b => Object.values(b.regions)).forEach(r => expect(java).toContain(`"${new URL(r.api).host}"`));
  });
});
