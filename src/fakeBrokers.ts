import { createHash, createHmac } from 'node:crypto';
import type { LedgerEntry } from './brokers/broker';
import { FAKE_SECRET } from './fakeBybit';

// Small stand-ins for the other brokers, for tests only. They check signatures the way each
// broker documents them, and refuse any address or field that they do not know.

type Side = 'long' | 'short';
interface Exit { name?: string; id: string; kind: 'stop' | 'target'; price: string }
interface Sent { method: string; path: string; query: Record<string, string>; headers: Record<string, string>; body: any; text: string; url: URL }

const FEE = 0.0005;

/** One market with one position, and what all brokers share. */
abstract class FakeBroker {
  bid = 99_990;
  ask = 100_000;
  equity = 10_000;
  position: { side: Side; size: number; price: number; openedAt: number; orderId?: string } | null = null;
  exits: Exit[] = [];
  closed: { side: Side; size: number; entry: number; exit: number; openedAt: number; at: number; orderId: string }[] = [];
  /** Every exit that was ever placed. */
  placed: (Exit & { at: number; side: Side })[] = [];
  canTrade = true;
  orders = new Map<string, { id: string; size: number; price: number; at: number }>();
  requests: Sent[] = [];
  openProfit = 0;
  /** Changes to the balance, oldest first. Each broker lists them in its own words. */
  ledger: LedgerEntry[] = [];
  /** What goes wrong with the next order. */
  fault: 'none' | 'answerLost' | 'stopRefused' | 'notFilled' = 'none';
  account: 'demo' | 'real' = 'demo';
  canWithdraw = false;
  isHedged = false;
  private nextId = 1;

  protected abstract answer(sent: Sent): unknown;
  /** How many entries were sent, to be sure that none went out twice. */
  entries = 0;

  protected newId = () => String(this.nextId++);
  protected enter(linkId: string, side: Side, size: number): { filled: number; price: number; id: string; at: number } {
    this.entries++;
    if (!(size > 0)) throw new Error('An order without a size');
    const price = side === 'long' ? this.ask : this.bid;
    const filled = this.fault === 'notFilled' ? 0 : size;
    const order = { id: this.newId(), size: filled, price, at: Date.now() };
    this.orders.set(linkId, order);
    if (filled) this.position = { side, size, price, openedAt: Date.now(), orderId: order.id };
    return { filled, price, id: order.id, at: order.at };
  }
  protected addExit(kind: Exit['kind'], price: string) {
    const id = this.newId();
    this.exits.push({ id, kind, price });
    this.placed.push({ id, kind, price, at: Date.now(), side: this.position!.side });
    return id;
  }
  closeAt(price: number) {
    const { side, size, price: entry, openedAt, orderId = this.newId() } = this.position!;
    this.closed.push({ side, size, entry, exit: price, openedAt, at: Date.now() + 1, orderId });
    this.position = null;
  }
  /** A trade that was placed somewhere else, with a stop right at its entry. */
  tradeElsewhere(side: Side, size: number, entry: number, exit: number, stop: number, openedAt: number, at: number) {
    this.closed.push({ side, size, entry, exit, openedAt, at, orderId: this.newId() });
    this.placed.push({ id: this.newId(), kind: 'stop', price: String(stop), at: openedAt + 1000, side });
  }
  protected isCloser = (side: Side) => this.position !== null && this.position.side !== side;

  fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const text = (init.body as string) ?? '';
    const sent: Sent = {
      method: init.method ?? 'GET', path: url.pathname, query: Object.fromEntries(url.searchParams), url, text,
      headers: Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v as string])), body: text ? JSON.parse(text) : undefined,
    };
    this.requests.push(sent);
    const before = this.entries;
    const result = this.answer(sent);
    if (this.entries > before) {
      const { fault } = this;
      if (fault !== 'stopRefused') this.fault = 'none';
      if (fault === 'answerLost') throw new TypeError('Failed to fetch');
    }
    if (result instanceof Refusal) return new Response(JSON.stringify(result.body), { status: result.status });
    return new Response(JSON.stringify(result));
  };
}

class Refusal { constructor(readonly status: number, readonly body: unknown) {} }

export class FakeBinance extends FakeBroker {
  protected answer({ method, path, query, headers, url }: Sent): unknown {
    if (url.host !== (this.account === 'demo' ? 'demo-fapi.binance.com' : 'fapi.binance.com') && path !== '/sapi/v1/account/apiRestrictions') throw new Error(`Wrong host ${url.host}`);
    if (path === '/fapi/v1/time') return { serverTime: Date.now() };
    if (path === '/fapi/v1/exchangeInfo') return { symbols: [{ symbol: 'ETHUSDT', status: 'TRADING', filters: [] }, { symbol: 'BTCUSDT', status: 'TRADING', filters: [
      { filterType: 'PRICE_FILTER', tickSize: '0.10' }, { filterType: 'LOT_SIZE', stepSize: '0.001', minQty: '0.001', maxQty: '1000' }, { filterType: 'MARKET_LOT_SIZE', maxQty: '120' }, { filterType: 'MIN_NOTIONAL', notional: '100' },
    ] }] };
    if (path === '/fapi/v1/ticker/bookTicker') return { bidPrice: String(this.bid), askPrice: String(this.ask) };
    const [signed, signature] = url.search.slice(1).split('&signature=');
    if (headers['x-mbx-apikey'] !== 'k') return new Refusal(401, { code: -2015, msg: 'Invalid API-key' });
    if (createHmac('sha256', FAKE_SECRET).update(signed).digest('hex') !== signature) return new Refusal(400, { code: -1022, msg: 'Signature for this request is not valid.' });
    const ids = { symbol: 'BTCUSDT', positionSide: 'BOTH' };
    const trades = () => [...this.closed.flatMap((c, i) => [
      { ...ids, id: i * 2, orderId: Number(c.orderId), side: c.side === 'long' ? 'BUY' : 'SELL', price: String(c.entry), qty: String(c.size), realizedPnl: '0', commission: String(c.entry * c.size * FEE), commissionAsset: 'USDT', time: c.openedAt },
      { ...ids, id: i * 2 + 1, orderId: 9000 + i, side: c.side === 'long' ? 'SELL' : 'BUY', price: String(c.exit), qty: String(c.size), realizedPnl: String((c.exit - c.entry) * c.size * (c.side === 'long' ? 1 : -1)), commission: String(c.exit * c.size * FEE), commissionAsset: 'USDT', time: c.at },
    ]), ...(this.position ? [{
      ...ids, id: 999, orderId: Number(this.position.orderId), side: this.position.side === 'long' ? 'BUY' : 'SELL', price: String(this.position.price), qty: String(this.position.size), quoteQty: String(this.position.price * this.position.size), realizedPnl: '0', commission: '0', commissionAsset: 'USDT', time: this.position.openedAt,
    }] : [])].filter(t => t.time >= Number(query.startTime) && t.time <= Number(query.endTime));
    switch (`${method} ${path}`) {
      case 'GET /sapi/v1/account/apiRestrictions':
        if (url.host !== 'api.binance.com' || this.account !== 'real') throw new Error(`Wrong host ${url.host}`);
        return { enableWithdrawals: this.canWithdraw, enableInternalTransfer: false, permitsUniversalTransfer: false, enableFutures: this.canTrade };
      case 'GET /fapi/v1/positionSide/dual': return { dualSidePosition: this.isHedged };
      case 'GET /fapi/v1/commissionRate': return { takerCommissionRate: String(FEE) };
      case 'GET /fapi/v1/symbolConfig': return [{ symbol: 'BTCUSDT', marginType: 'CROSSED', leverage: 20 }];
      case 'GET /fapi/v3/account': return { totalMarginBalance: String(this.equity), totalUnrealizedProfit: String(this.openProfit), availableBalance: String(this.equity) };
      case 'GET /fapi/v3/positionRisk': return this.position ? [{ symbol: 'BTCUSDT', positionAmt: String(this.position.size * (this.position.side === 'long' ? 1 : -1)) }] : [];
      case 'GET /fapi/v1/openAlgoOrders': return this.exits.map(e => ({ algoId: Number(e.id), orderType: e.kind === 'stop' ? 'STOP_MARKET' : 'TAKE_PROFIT_MARKET', triggerPrice: e.price, reduceOnly: true, closePosition: false }));
      case 'DELETE /fapi/v1/algoOrder': this.exits = this.exits.filter(e => e.id !== query.algoId); return { code: '200' };
      case 'POST /fapi/v1/algoOrder':
        if (query.algoType !== 'CONDITIONAL' || query.reduceOnly !== 'true' || !this.isCloser(query.side === 'BUY' ? 'long' : 'short') || Number(query.quantity) !== this.position!.size) return new Refusal(400, { code: -2022, msg: 'ReduceOnly Order is rejected.' });
        if (this.fault === 'stopRefused' && query.type === 'STOP_MARKET') return new Refusal(400, { code: -2021, msg: 'Order would immediately trigger.' });
        return { algoId: Number(this.addExit(query.type === 'STOP_MARKET' ? 'stop' : 'target', query.triggerPrice)) };
      case 'POST /fapi/v1/order': {
        const side = query.side === 'BUY' ? 'long' : 'short';
        if (query.reduceOnly === 'true') { this.closeAt(side === 'short' ? this.bid : this.ask); return { status: 'FILLED' }; }
        if (query.type !== 'LIMIT' || query.timeInForce !== 'IOC' || !/^[.A-Z:/a-z0-9_-]{1,36}$/.test(query.newClientOrderId)) return new Refusal(400, { code: -1102, msg: 'Bad parameter' });
        const order = this.enter(query.newClientOrderId, side, Number(query.quantity));
        return { orderId: Number(order.id), executedQty: String(order.filled) };
      }
      case 'GET /fapi/v1/order': {
        const order = this.orders.get(query.origClientOrderId);
        return order ? { orderId: Number(order.id), status: order.size ? 'FILLED' : 'EXPIRED', executedQty: String(order.size), avgPrice: String(order.price), time: order.at } : new Refusal(400, { code: -2013, msg: 'Order does not exist.' });
      }
      case 'GET /fapi/v1/userTrades':
        if (query.symbol !== 'BTCUSDT' || Number(query.endTime) - Number(query.startTime) >= 7 * 86_400_000) return new Refusal(400, { code: -4165, msg: 'Invalid time interval' });
        return trades();
      case 'GET /fapi/v1/income': if (this.ledger.length > 0) return this.ledger.map((e, i) => ({
        symbol: '', incomeType: { trade: 'REALIZED_PNL', fee: 'COMMISSION', funding: 'FUNDING_FEE', transfer: 'TRANSFER' }[e.kind], income: String(e.amount), asset: 'USDT', time: e.at, tranId: i, tradeId: '',
      })).filter(e => e.time >= Number(query.startTime)).slice(0, Number(query.limit)); return trades().map(t => ({ symbol: t.symbol, incomeType: 'COMMISSION', time: t.time }));
      case 'GET /fapi/v1/allAlgoOrders': return this.placed.filter(e => e.at >= Number(query.startTime) && e.at <= Number(query.endTime)).map(e => ({
        algoId: Number(e.id), symbol: 'BTCUSDT', side: e.side === 'long' ? 'SELL' : 'BUY', orderType: e.kind === 'stop' ? 'STOP_MARKET' : 'TAKE_PROFIT_MARKET', triggerPrice: e.price, reduceOnly: true, closePosition: false, createTime: e.at,
      }));
      default: throw new Error(`Binance has no ${method} ${path}`);
    }
  }
}

export class FakeOkx extends FakeBroker {
  private ok = (...data: unknown[]) => ({ code: '0', msg: '', data });
  protected answer({ method, path, query, headers, body, text, url }: Sent): unknown {
    if (url.host !== 'openapi.okx.com') throw new Error(`Wrong host ${url.host}`);
    if (path === '/api/v5/public/time') return this.ok({ ts: String(Date.now()) });
    if (path === '/api/v5/public/instruments') return this.ok({ state: 'live', ctVal: '0.01', lotSz: '0.01', minSz: '0.01', maxMktSz: '12000', maxLmtSz: '100000000', tickSz: '0.1' });
    if (path === '/api/v5/market/ticker') return this.ok({ bidPx: String(this.bid), askPx: String(this.ask) });
    const signed = headers['ok-access-timestamp'] + method + path + url.search + text;
    if (headers['ok-access-passphrase'] !== 'pass') return { code: '50105', msg: 'Request header OK-ACCESS-PASSPHRASE incorrect.', data: [] };
    if (createHmac('sha256', FAKE_SECRET).update(signed).digest('base64') !== headers['ok-access-sign']) return { code: '50113', msg: 'Invalid Sign', data: [] };
    if (headers['x-simulated-trading'] !== (this.account === 'demo' ? '1' : undefined)) return { code: '50101', msg: 'APIKey does not match current environment.', data: [] };
    const contracts = (size: number) => String(Number((size / 0.01).toFixed(6)));
    switch (`${method} ${path.replace('/api/v5', '')}`) {
      case 'GET /account/config': return this.ok({ perm: `read_only${this.canTrade ? ',trade' : ''}${this.canWithdraw ? ',withdraw' : ''}`, posMode: this.isHedged ? 'long_short_mode' : 'net_mode', acctLv: '2' });
      case 'GET /account/trade-fee': return this.ok({ takerU: String(-FEE) });
      case 'GET /account/balance': return this.ok({ totalEq: String(this.equity), details: [{ ccy: 'USDT', eq: String(this.equity), availEq: String(this.equity) }] });
      case 'GET /account/bills-archive': {
        const bills = this.ledger.map((e, i) => ({
          billId: String(i), ccy: 'USDT', instType: e.kind === 'transfer' ? '' : 'SWAP', ts: String(e.at), type: { trade: '2', fee: '2', funding: '8', transfer: '1' }[e.kind],
          balChg: String(e.amount), pnl: e.kind === 'trade' || e.kind === 'funding' ? String(e.amount) : '0', fee: e.kind === 'fee' ? String(e.amount) : '0',
        })).reverse();
        // Swapping dollars for a coin is listed too, and is no loss
        const swap = { billId: 'x', ccy: 'USDT', instType: 'SPOT', ts: String(Date.now()), type: '2', balChg: '-500', pnl: '0', fee: '0' };
        return this.ok(...[...(query.after ? [] : [swap]), ...bills.filter(b => Number(b.ts) >= Number(query.begin) && (!query.after || Number(b.billId) < Number(query.after)))].slice(0, Number(query.limit)));
      }
      case 'GET /account/leverage-info': return this.ok({ lever: '20' });
      case 'GET /account/positions': return this.ok(...(this.position ? [{ upl: String(this.openProfit), ccy: 'USDT', instId: 'BTC-USDT-SWAP', posId: '1', cTime: String(this.position.openedAt), pos: `${this.position.side === 'long' ? '' : '-'}${contracts(this.position.size)}` }] : []));
      case 'GET /trade/orders-algo-pending': {
        const [stop, target] = (['stop', 'target'] as const).map(kind => this.exits.filter(e => e.kind === kind));
        const oco = stop.find(s => target.some(t => t.id === s.id));
        if (query.ordType === 'oco') return this.ok(...(oco ? [{ algoId: oco.id, algoClOrdId: oco.name, reduceOnly: 'false', slTriggerPx: oco.price, tpTriggerPx: target.find(t => t.id === oco.id)!.price }] : []));
        return this.ok(...this.exits.filter(e => e.id !== oco?.id).map(e => ({ algoId: e.id, algoClOrdId: e.name ?? '', reduceOnly: String(!e.name), slTriggerPx: e.kind === 'stop' ? e.price : '', tpTriggerPx: e.kind === 'target' ? e.price : '' })));
      }
      case 'GET /trade/orders-algo-history': {
        if (!query.state || !query.ordType) return { code: '50014', msg: 'Parameter state can not be empty.', data: [] };
        return this.ok(...(query.ordType === 'conditional' && query.state === 'canceled' ? this.placed : []).map(e => ({
          algoId: e.id, instId: 'BTC-USDT-SWAP', side: e.side === 'long' ? 'sell' : 'buy', slTriggerPx: e.kind === 'stop' ? e.price : '', tpTriggerPx: e.kind === 'target' ? e.price : '', cTime: String(e.at),
        })));
      }
      case 'POST /trade/cancel-algos': this.exits = this.exits.filter(e => !body.some((b: { algoId: string }) => b.algoId === e.id)); return this.ok({ sCode: '0' });
      case 'POST /trade/order-algo':
        if (!body.reduceOnly || !this.isCloser(body.side === 'buy' ? 'long' : 'short') || body.sz !== contracts(this.position!.size)) return { code: '1', msg: '', data: [{ sCode: '51205', sMsg: 'Reduce Only is not available.' }] };
        if (this.fault === 'stopRefused' && body.slTriggerPx) return { code: '1', msg: '', data: [{ sCode: '51280', sMsg: 'SL trigger price must be less than the last price' }] };
        return this.ok({ sCode: '0', algoId: this.addExit(body.slTriggerPx ? 'stop' : 'target', body.slTriggerPx ?? body.tpTriggerPx) });
      case 'POST /trade/order': {
        const side = body.side === 'buy' ? 'long' : 'short';
        if (body.reduceOnly) { this.closeAt(side === 'short' ? this.bid : this.ask); return this.ok({ sCode: '0' }); }
        if (body.ordType !== 'ioc' || !/^[a-z0-9]{1,32}$/i.test(body.clOrdId) || typeof body.sz !== 'string') return { code: '1', msg: '', data: [{ sCode: '51000', sMsg: 'Parameter error' }] };
        const order = this.enter(body.clOrdId, side, Number((Number(body.sz) * 0.01).toFixed(8)));
        const [exit] = body.attachAlgoOrds;
        if (order.filled && this.fault !== 'stopRefused') {
          const id = this.newId();
          const name = exit.attachAlgoClOrdId;
          if (!/^[a-z0-9]{1,32}$/i.test(name)) throw new Error('A name that OKX refuses');
          this.exits.push({ id, name, kind: 'stop', price: exit.slTriggerPx });
          if (exit.tpTriggerPx) this.exits.push({ id, name, kind: 'target', price: exit.tpTriggerPx });
        }
        return this.ok({ sCode: '0', ordId: order.id });
      }
      case 'GET /trade/order': {
        const order = this.orders.get(query.clOrdId);
        return order
          ? this.ok({ ordId: order.id, state: order.size ? 'filled' : 'canceled', accFillSz: contracts(order.size), avgPx: String(order.price), fee: String(-order.size * order.price * FEE), feeCcy: 'USDT', cTime: String(order.at) })
          : { code: '51603', msg: 'Order does not exist', data: [] };
      }
      case 'GET /account/positions-history': return this.ok(...this.closed.map(c => {
        const pnl = (c.exit - c.entry) * c.size * (c.side === 'long' ? 1 : -1);
        return { instId: 'BTC-USDT-SWAP', posId: '1', openAvgPx: String(c.entry), direction: c.side, closeAvgPx: String(c.exit), closeTotalPos: contracts(c.size), pnl: String(pnl), realizedPnl: String(pnl - (c.entry + c.exit) * c.size * FEE), cTime: String(c.openedAt), uTime: String(c.at) };
      }));
      default: throw new Error(`OKX has no ${method} ${path}`);
    }
  }
}

export class FakeGate extends FakeBroker {
  protected answer({ method, path, query, headers, body, text, url }: Sent): unknown {
    if (url.host !== (this.account === 'demo' ? 'api-testnet.gateapi.io' : 'api.gateio.ws')) throw new Error(`Wrong host ${url.host}`);
    if (path === '/api/v4/spot/time') return { server_time: Date.now() };
    const route = `${method} ${path.replace('/api/v4/futures/usdt', '')}`;
    if (route === 'GET /contracts/BTC_USDT') return { quanto_multiplier: '0.0001', order_price_round: '0.1', order_size_min: 1, order_size_max: 1_000_000, taker_fee_rate: '0.00075', in_delisting: false, status: 'trading' };
    if (route === 'GET /tickers') return [{ highest_bid: String(this.bid), lowest_ask: String(this.ask) }];
    const signed = [method, path, url.search.slice(1), createHash('sha512').update(text).digest('hex'), headers.timestamp].join('\n');
    if (createHmac('sha512', FAKE_SECRET).update(signed).digest('hex') !== headers.sign) return new Refusal(401, { label: 'INVALID_SIGNATURE', message: 'Signature mismatch' });
    const contracts = (size: number) => Math.round(size / 0.0001);
    const id = path.split('/').at(-1)!;
    if (route.startsWith('DELETE /price_orders/')) { this.exits = this.exits.filter(e => e.id !== id); return {}; }
    if (route.startsWith('GET /orders/')) {
      const order = this.orders.get(id);
      return order
        ? { id: Number(order.id), status: 'finished', size: contracts(order.size) || 5, left: order.size ? 0 : 5, fill_price: String(order.price), tkfr: String(FEE), text: id, create_time: order.at / 1000 }
        : new Refusal(404, { label: 'ORDER_NOT_FOUND', message: 'Order not found' });
    }
    switch (route) {
      case 'GET /accounts': return { total: String(this.equity - this.openProfit), unrealised_pnl: String(this.openProfit), available: String(this.equity), in_dual_mode: this.isHedged };
      case 'GET /account_book': return this.ledger.map(e => ({ time: e.at / 1000, change: String(e.amount), type: { trade: 'pnl', fee: 'fee', funding: 'fund', transfer: 'dnw' }[e.kind] })).reverse()
        .filter(e => e.time >= Number(query.from) && e.time <= Number(query.to)).slice(Number(query.offset), Number(query.offset) + Number(query.limit));
      case 'GET /fee': return { BTC_USDT: { taker_fee: String(FEE) } };
      case 'GET /positions/BTC_USDT': return this.position
        ? { size: contracts(this.position.size) * (this.position.side === 'long' ? 1 : -1), leverage: '0', cross_leverage_limit: '20' }
        : new Refusal(400, { label: 'POSITION_NOT_FOUND', message: '' });
      case 'GET /price_orders': if (query.status === 'finished') return this.placed.map(e => ({
        id: Number(e.id), create_time: e.at / 1000, trigger: { price: e.price, rule: (e.kind === 'stop') === (e.side === 'long') ? 2 : 1 }, initial: { contract: 'BTC_USDT', size: 0, is_close: true },
      }));
        return this.exits.map(e => ({ id: Number(e.id), trigger: { price: e.price, rule: (e.kind === 'stop') === (this.position?.side !== 'short') ? 2 : 1 }, initial: { contract: 'BTC_USDT', size: 0, is_close: true } }));
      case 'POST /price_orders': {
        if (!this.position || !body.initial.close || body.initial.size !== 0) return new Refusal(400, { label: 'INVALID_PARAM_VALUE', message: 'Bad exit' });
        const kind = (body.trigger.rule === 2) === (this.position.side === 'long') ? 'stop' : 'target';
        if (this.fault === 'stopRefused' && kind === 'stop') return new Refusal(400, { label: 'AUTO_TRIGGER_PRICE_LESS_LAST', message: 'Trigger price' });
        return { id: Number(this.addExit(kind, body.trigger.price)) };
      }
      case 'POST /orders': {
        if (body.close) { this.closeAt(this.position!.side === 'long' ? this.bid : this.ask); return { size: 0, left: 0 }; }
        if (body.tif !== 'ioc' || !Number.isInteger(body.size) || !/^t-[\w.-]{1,28}$/.test(body.text)) return new Refusal(400, { label: 'INVALID_PARAM_VALUE', message: 'Bad order' });
        const order = this.enter(body.text, body.size > 0 ? 'long' : 'short', Number((Math.abs(body.size) * 0.0001).toFixed(8)));
        return { id: Number(order.id), size: body.size, left: order.filled ? 0 : body.size };
      }
      case 'GET /orders': return [];
      case 'GET /position_close': return this.closed.filter(c => !query.from || (c.at / 1000 >= Number(query.from) && c.at / 1000 <= Number(query.to))).map(c => {
        const fee = (c.entry + c.exit) * c.size * FEE;
        return {
          contract: 'BTC_USDT', side: c.side, accum_size: String(contracts(c.size)), long_price: String(c.side === 'long' ? c.entry : c.exit), short_price: String(c.side === 'long' ? c.exit : c.entry),
          pnl: String((c.exit - c.entry) * c.size * (c.side === 'long' ? 1 : -1) - fee), pnl_fee: String(-fee), first_open_time: Math.floor(c.openedAt / 1000), time: Math.floor(c.at / 1000),
        };
      });
      default: throw new Error(`Gate has no ${method} ${path}`);
    }
  }
}

/** Dollar against yen in a euro account, so that both have to be converted. */
export class FakeOanda extends FakeBroker {
  bid = 149.99;
  ask = 150;
  /** Euros for one yen. */
  yen = 0.006;
  otherAccounts: string[] = [];
  private tradeId = '';
  protected answer({ method, path, query, headers, body, url }: Sent): unknown {
    if (url.host !== (this.account === 'demo' ? 'api-fxpractice.oanda.com' : 'api-fxtrade.oanda.com')) throw new Error(`Wrong host ${url.host}`);
    if (headers.authorization !== 'Bearer token') return new Refusal(401, { errorMessage: 'Insufficient authorization to perform request.' });
    if (path === '/v3/accounts') return { accounts: [{ id: 'mt', tags: ['MT4'] }, { id: '101-1', tags: [] }, ...this.otherAccounts.map(id => ({ id, tags: [] }))] };
    const route = `${method} ${path.replace('/v3/accounts/101-1', '')}`;
    const price = (kind: Exit['kind']) => this.exits.find(e => e.kind === kind)?.price;
    if (route.startsWith('GET /orders/@')) {
      const order = this.orders.get(route.slice(13));
      return order
        ? { order: { id: order.id, state: order.size ? 'FILLED' : 'CANCELLED', createTime: new Date(order.at).toISOString(), ...(order.size && { fillingTransactionID: order.id }) } }
        : new Refusal(404, { errorMessage: 'The order ID specified does not exist' });
    }
    if (route === 'GET /transactions') {
      const ids = this.ledger.flatMap((e, i) => (e.at >= Date.parse(query.from) ? [i + 1] : []));
      const size = Number(query.pageSize);
      return { pages: ids.filter((_, i) => i % size === 0).map(from => `https://api-fxpractice.oanda.com/v3/accounts/101-1/transactions/idrange?from=${from}&to=${Math.min(from + size - 1, ids.at(-1)!)}`) };
    }
    if (route === 'GET /transactions/idrange') return { transactions: this.ledger.slice(Number(query.from) - 1, Number(query.to)).map(e => ({
      time: new Date(e.at).toISOString(), ...{ trade: { pl: String(e.amount), commission: '0' }, fee: { pl: '0', commission: String(-e.amount) }, funding: { financing: String(e.amount) }, transfer: { amount: String(e.amount) } }[e.kind],
    })) };
    if (route.startsWith('GET /transactions/')) {
      const order = [...this.orders.values()].find(o => o.id === route.split('/').at(-1))!;
      return { transaction: { price: String(order.price), units: String(order.size), commission: '0.0000', tradeOpened: { units: String(order.size), price: String(order.price) } } };
    }
    switch (route) {
      case 'GET /summary': return { account: { currency: 'EUR', NAV: String(this.equity), unrealizedPL: String(this.openProfit), marginAvailable: String(this.equity) } };
      case 'GET /instruments': return { instruments: [{ displayPrecision: 3, tradeUnitsPrecision: 0, minimumTradeSize: '1', maximumOrderUnits: '100000000', marginRate: '0.0333' }] };
      case 'GET /pricing': return { prices: [{ status: 'tradeable', bids: [{ price: String(this.bid) }], asks: [{ price: String(this.ask) }] }], homeConversions: [{ currency: 'JPY', accountLoss: String(this.yen) }, { currency: 'USD', accountLoss: '0.9' }] };
      case 'GET /openTrades': return { trades: this.position ? [{
        id: this.tradeId, instrument: 'USD_JPY', currentUnits: `${this.position.side === 'long' ? '' : '-'}${this.position.size}`,
        ...(price('stop') && { stopLossOrder: { price: price('stop') } }), ...(price('target') && { takeProfitOrder: { price: price('target') } }),
      }] : [] };
      case 'POST /orders': {
        const { order } = body;
        if (order.type !== 'MARKET' || order.timeInForce !== 'FOK' || !order.priceBound || !/^-?\d+$/.test(order.units)) return new Refusal(400, { errorMessage: 'Bad order' });
        const filled = this.enter(order.clientExtensions.id, order.units.startsWith('-') ? 'short' : 'long', Math.abs(Number(order.units)));
        this.tradeId = filled.id;
        if (filled.filled && this.fault !== 'stopRefused') {
          this.addExit('stop', order.stopLossOnFill.price);
          if (order.takeProfitOnFill) this.addExit('target', order.takeProfitOnFill.price);
        }
        return {};
      }
      case `PUT /trades/${this.tradeId}/orders`:
        if (this.fault === 'stopRefused') return new Refusal(400, { errorMessage: 'Stop refused' });
        for (const [field, kind] of [['stopLoss', 'stop'], ['takeProfit', 'target']] as const) {
          if (body[field] === undefined) continue;
          this.exits = this.exits.filter(e => e.kind !== kind);
          if (body[field]) this.addExit(kind, body[field].price);
        }
        return {};
      case `PUT /trades/${this.tradeId}/close`: this.closeAt(this.position!.side === 'long' ? this.bid : this.ask); this.exits = []; return {};
      case 'GET /trades': return { trades: this.closed.map(c => ({
        id: `t${c.orderId}`, instrument: 'USD_JPY', price: String(c.entry), ...(this.placed[0] && { stopLossOrder: { price: this.placed[0].price } }), openTime: new Date(c.openedAt).toISOString(), closeTime: new Date(c.at).toISOString(), initialUnits: `${c.side === 'long' ? '' : '-'}${c.size}`,
        averageClosePrice: String(c.exit), realizedPL: String((c.exit - c.entry) * c.size * this.yen * (c.side === 'long' ? 1 : -1)), financing: '-0.5',
      })) };
      default: throw new Error(`OANDA has no ${route}`);
    }
  }
}
