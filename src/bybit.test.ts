import { describe, expect, it } from 'vitest';
import { buildTrades, BybitHistory, sign } from './bybit';
import { planImport } from './brokerImport';

type Fill = [symbol: string, orderId: string, side: 'Buy' | 'Sell', price: number, quantity: number, closed: number, time: number, type?: string];
const history = (fills: Fill[], pnl: [string, string, number][] = [], orders: BybitHistory['orders'] = []): BybitHistory => ({
  executions: fills.map(([symbol, orderId, side, price, quantity, closed, time, type = 'Trade']) => ({
    symbol, orderId, side, execType: type, execPrice: String(price), execQty: String(quantity), closedSize: closed ? String(closed) : '', execTime: String(time),
  })),
  closed: pnl.map(([symbol, orderId, closedPnl]) => ({ symbol, orderId, closedPnl: String(closedPnl) })),
  orders,
});

describe('Bybit', () => {
  it('signs with HMAC SHA-256 in lowercase hex', async () => {
    // The well-known example for this method
    expect(await sign('key', 'The quick brown fox jumps over the lazy dog')).toBe('f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
  });

  it('joins scaled entries and partial exits into one trade, ignoring funding', () => {
    const { trades, openSince } = buildTrades(history([
      ['BTCUSDT', 'x2', 'Sell', 110, 2, 2, 5000],
      ['BTCUSDT', 'o1', 'Buy', 100, 1, 0, 1000],
      ['BTCUSDT', 'o2', 'Buy', 102, 2, 0, 2000],
      ['BTCUSDT', 'f', 'Buy', 104, 3, 0, 3000, 'Funding'],
      ['BTCUSDT', 'x1', 'Sell', 107, 1, 1, 4000],
    ], [['BTCUSDT', 'x1', 5.5], ['BTCUSDT', 'x2', 17]]));
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ direction: 'long', volume: 3, entryPrice: 101.3333333, exitPrice: 109, profit: 22.5, openedAt: 1000, closedAt: 5000 });
    expect(openSince).toBeUndefined();
  });

  it('handles flips, both sides at once, and positions still open', () => {
    const { trades, openSince } = buildTrades(history([
      ['ETHUSDT', 'a', 'Buy', 10, 1, 0, 1],
      ['ETHUSDT', 'b', 'Sell', 12, 3, 1, 2], // closes the long and opens a short of 2
      ['ETHUSDT', 'c', 'Buy', 11, 2, 2, 3],
      ['SOLUSDT', 'd', 'Buy', 50, 1, 0, 4],
      ['SOLUSDT', 'e', 'Sell', 51, 1, 0, 5],
      ['SOLUSDT', 'f', 'Buy', 49, 1, 1, 6],
    ]));
    expect(trades.map(t => [t.symbol, t.direction, t.entryPrice, t.exitPrice])).toEqual([
      ['ETHUSDT', 'long', 10, 12], ['ETHUSDT', 'short', 12, 11], ['SOLUSDT', 'short', 51, 49],
    ]);
    expect(openSince).toBe(4);
  });

  it('leaves out positions that were opened before the period', () => {
    const result = buildTrades(history([['BTCUSDT', 'x', 'Sell', 110, 1, 1, 1], ['BTCUSDT', 'o', 'Buy', 100, 1, 0, 2], ['BTCUSDT', 'y', 'Sell', 90, 1, 1, 3]]));
    expect(result).toMatchObject({ startedEarlier: 1, trades: [{ entryPrice: 100, exitPrice: 90 }] });
  });

  it('takes R from the stop set at entry, and from the risk amount when there was none', () => {
    const fills: Fill[] = [
      ['BTCUSDT', 'o', 'Buy', 100, 1, 0, 1], ['BTCUSDT', 'x', 'Sell', 110, 1, 1, 9],
      ['ETHUSDC', 'p', 'Buy', 100, 1, 0, 1], ['ETHUSDC', 'q', 'Sell', 98, 1, 1, 9],
    ];
    const order = (symbol: string, orderId: string, extra: object) => ({ symbol, orderId, side: 'Sell' as const, createdTime: '5', ...extra });
    const { trades } = buildTrades(history(fills, [['BTCUSDT', 'x', 9.5], ['ETHUSDC', 'q', -2.2]], [
      order('BTCUSDT', 'o', { stopLoss: '95' }),
      order('ETHUSDC', 'q', { stopOrderType: 'StopLoss', triggerPrice: '98' }),
    ]));
    const file = { format: 'Bybit' as const, trades, unreadable: 0, dateOrderUnclear: false };
    const rs = (riskAmount?: number) => Object.fromEntries(planImport(file, [], { clock: '0', riskAmount }).rows.map(r => [r.trade.pair, r.trade.rMultiple]));
    expect(rs()).toEqual({ 'BTC/USDT': 2, 'ETH/USDC': -1 });
    expect(rs(4)).toEqual({ 'BTC/USDT': 2, 'ETH/USDC': -0.55 });
  });
});
