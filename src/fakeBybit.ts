import { createHmac } from 'node:crypto';
import type { LedgerEntry } from './brokers/broker';

// A small stand-in for Bybit's demo account, for tests only. It checks signatures the way Bybit documents them.

const FEE = 0.00055;
export const FAKE_SECRET = 'demo-secret';

export class FakeBybit {
  bid = 99_990;
  ask = 100_000;
  equity = 10_000;
  openProfit = 0;
  /** Changes to the balance, oldest first. */
  ledger: LedgerEntry[] = [];
  leverage = '10';
  /** Bybit's order ids are unique, so a second account in one test needs its own. */
  idPrefix = 'order';
  permissions: Record<string, string[]> = { ContractTrade: ['Order', 'Position'], Wallet: [] };
  readOnly = 0;
  /** What goes wrong with the next order. */
  fault: 'none' | 'answerLost' | 'neverArrived' | 'refused' | 'notFilled' | 'halfFilled' | 'stopIgnored' = 'none';
  isStopRefused = false;
  position: { side: 'Buy' | 'Sell'; size: number; avgPrice: number; stopLoss: string; takeProfit: string; trailingStop: string } | null = null;
  requests: { method: string; path: string; body: Record<string, any> }[] = [];
  private orders = new Map<string, Record<string, unknown>>();
  private closings: Record<string, string>[] = [];

  sent = (path: string) => this.requests.filter(r => r.path === path).map(r => r.body);

  closeAt(price: number) {
    const { side, size, avgPrice } = this.position!;
    const gross = (price - avgPrice) * size * (side === 'Buy' ? 1 : -1);
    this.closings.push({
      closedSize: String(size), cumEntryValue: String(avgPrice * size), cumExitValue: String(price * size),
      closedPnl: String(gross - FEE * size * (avgPrice + price)), createdTime: String(Date.now() + 1), updatedTime: String(Date.now() + 1),
    });
    this.position = null;
  }

  /** Answers like Bybit, or throws when the connection drops. */
  answer(method: string, url: string, headers: Record<string, string>, bodyText = ''): unknown {
    const { pathname: path, search, searchParams } = new URL(url);
    if (path === '/v5/market/time') return this.ok({ timeSecond: String(Math.floor(Date.now() / 1000)) });
    const header = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const signed = header['x-bapi-timestamp'] + header['x-bapi-api-key'] + header['x-bapi-recv-window'] + (method === 'POST' ? bodyText : search.slice(1));
    if (createHmac('sha256', FAKE_SECRET).update(signed).digest('hex') !== header['x-bapi-sign']) return { retCode: 10004, retMsg: 'error sign!', result: {} };
    const body = bodyText ? JSON.parse(bodyText) : Object.fromEntries(searchParams);
    this.requests.push({ method, path, body });

    switch (path) {
      case '/v5/user/query-api': return this.ok({ readOnly: this.readOnly, permissions: this.permissions });
      case '/v5/account/fee-rate': return { retCode: 10032, retMsg: 'Demo trading are not supported.', result: {} };
      case '/v5/account/info': return this.ok({ marginMode: 'REGULAR_MARGIN' });
      case '/v5/market/instruments-info': return this.ok({ list: [{
        symbol: body.symbol, status: 'Trading', priceFilter: { tickSize: '0.10' }, lotSizeFilter: { qtyStep: '0.001', minOrderQty: '0.001', maxOrderQty: '1190.000', minNotionalValue: '5' },
      }] });
      case '/v5/market/tickers': return this.ok({ list: [{ bid1Price: String(this.bid), ask1Price: String(this.ask) }] });
      case '/v5/account/wallet-balance': return this.ok({ list: [{ totalEquity: String(this.equity), totalAvailableBalance: String(this.equity), totalPerpUPL: String(this.openProfit), coin: [] }] });
      case '/v5/account/transaction-log': {
        if (Number(body.endTime) - Number(body.startTime) > 7 * 86_400_000) return { retCode: 10001, retMsg: 'The time range is too long', result: {} };
        const rows = this.ledger.filter(e => e.at >= Number(body.startTime) && e.at <= Number(body.endTime)).map(e => ({
          type: e.kind === 'transfer' ? 'TRANSFER_IN' : e.kind === 'funding' ? 'SETTLEMENT' : 'TRADE', category: 'linear', currency: 'USDT', transactionTime: String(e.at), change: String(e.amount),
          cashFlow: e.kind === 'trade' || e.kind === 'transfer' ? String(e.amount) : '0', fee: e.kind === 'fee' ? String(-e.amount) : '0', funding: e.kind === 'funding' ? String(e.amount) : '',
        }));
        const from = Number(body.cursor ?? 0);
        const to = from + Number(body.limit);
        return this.ok({ list: rows.slice(from, to), nextPageCursor: to < rows.length ? String(to) : '' });
      }
      case '/v5/position/list': {
        const open = this.position && { ...this.position, symbol: 'BTCUSDT', size: String(this.position.size), avgPrice: String(this.position.avgPrice), positionIdx: 0, leverage: this.leverage };
        const empty = { symbol: body.symbol, side: '', size: '0', avgPrice: '0', positionIdx: 0, leverage: this.leverage, stopLoss: '', takeProfit: '', trailingStop: '0' };
        return this.ok({ list: open ? [open] : body.symbol ? [empty] : [] });
      }
      case '/v5/execution/list': return this.ok({ list: [] });
      case '/v5/position/closed-pnl': return this.ok({ list: this.closings });
      case '/v5/order/realtime':
      case '/v5/order/history': {
        const order = this.orders.get(body.orderLinkId);
        return this.ok({ list: order ? [order] : [] });
      }
      case '/v5/position/trading-stop':
        if (this.isStopRefused) return { retCode: 10001, retMsg: 'StopLoss not accepted', result: {} };
        Object.assign(this.position!, Object.fromEntries(['stopLoss', 'takeProfit', 'trailingStop'].filter(k => k in body).map(k => [k, body[k] === '0' ? '' : body[k]])));
        return this.ok({});
      case '/v5/order/create': return this.order(body);
      default: return { retCode: 404, retMsg: `No ${path} here`, result: {} };
    }
  }

  fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> =>
    new Response(JSON.stringify(this.answer(init.method ?? 'GET', String(input), (init.headers ?? {}) as Record<string, string>, init.body as string)));

  private ok = (result: unknown) => ({ retCode: 0, retMsg: 'OK', result });

  private order(body: Record<string, any>): unknown {
    if (body.reduceOnly) {
      this.closeAt(body.side === 'Sell' ? this.bid : this.ask);
      return this.ok({ orderId: 'close' });
    }
    const { fault } = this;
    this.fault = 'none';
    if (fault === 'refused') return { retCode: 110007, retMsg: 'ab not enough for new order', result: {} };
    if (fault === 'neverArrived') throw new TypeError('Failed to fetch');
    const price = body.side === 'Buy' ? this.ask : this.bid;
    const size = fault === 'notFilled' ? 0 : Number(body.qty) * (fault === 'halfFilled' ? 0.5 : 1);
    this.orders.set(body.orderLinkId, {
      orderId: `${this.idPrefix}-${this.orders.size + 1}`, orderStatus: size === Number(body.qty) ? 'Filled' : 'Cancelled', avgPrice: size ? String(price) : '', cumExecQty: String(size),
      cumFeeDetail: { USDT: String(size * price * FEE) }, createdTime: String(Date.now()),
    });
    if (size) {
      this.position = { side: body.side, size, avgPrice: price, stopLoss: fault === 'stopIgnored' ? '' : body.stopLoss, takeProfit: body.takeProfit ?? '', trailingStop: '0' };
    }
    if (fault === 'answerLost') throw new TypeError('Failed to fetch');
    return this.ok({ orderLinkId: body.orderLinkId });
  }
}
