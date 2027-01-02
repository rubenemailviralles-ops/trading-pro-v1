// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { isPairOf, marketOf } from './live';
import { CATEGORIES, findMarket, findTimeframe, knownMarkets, MARKETS, TIMEFRAMES } from './markets';
import { randomStart } from './prices';

describe('markets', () => {
  it('has unique ids and markets in every category', () => {
    expect(new Set(MARKETS.map(m => m.id)).size).toBe(MARKETS.length);
    CATEGORIES.forEach(c => expect(knownMarkets().filter(m => m.category === c.id).length).toBeGreaterThan(5));
  });

  it('keeps the markets that saved charts and brokers refer to', () => {
    const ids = ['btc', 'eth', 'sol', 'xrp', 'gold', 'eurusdt', 'eurusd', 'gbpusd', 'usdjpy', 'audusd', 'usdcad', 'usdchf', 'nzdusd', 'eurgbp', 'eurjpy', 'gbpjpy', 'usdzar'];
    expect(ids.map(id => findMarket(id).id)).toEqual(ids);
    expect(findMarket('gold')).toMatchObject({ pair: 'XAU/USD', symbol: 'PAXGUSDT' });
  });

  it('knows a share by its ticker, without mixing it up with longer names', () => {
    expect(['AAPL', 'aapl.us', 'AAPL US', 'AAPLBUSDT'].every(p => isPairOf(findMarket('aapl'), p))).toBe(true);
    expect(['AAPLX', 'DIA/USD', 'DIAUSDT'].some(p => isPairOf(findMarket('aapl'), p) || isPairOf(findMarket('dia'), p))).toBe(false);
    expect(marketOf('1000PEPEUSDT')).toBeUndefined();
  });

  it('starts a random replay inside the history of every market', () => {
    const now = Date.UTC(2026, 11, 29) / 1000;
    for (const share of [0, 0.5, 0.999999]) for (const market of MARKETS) for (const timeframe of TIMEFRAMES) {
      const random = vi.spyOn(Math, 'random').mockReturnValue(share);
      const start = randomStart(market, timeframe, now);
      random.mockRestore();
      expect(start).toBeGreaterThan(Date.parse(market.since) / 1000);
      expect(start).toBeLessThan(now);
    }
    expect(randomStart(findMarket('btc'), findTimeframe('1d'), now)).toBeLessThan(now - 300 * 86400);
  });
});
