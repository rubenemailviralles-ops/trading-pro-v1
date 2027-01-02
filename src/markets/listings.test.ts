// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeNew } from '../components/NewMarkets';
import { isPairOf, marketOf } from '../replay/live';
import { findMarket, isMarketId, isOffered, knownMarkets, setListings } from '../replay/markets';
import { keepMarket, takeUnannounced } from './finder';
import { binanceMarket, forexMarket, marketFromId, readExchange, tickerMarket } from './listings';
import { readStoredLists } from './stored';

const symbol = (baseAsset: string, band: [string, string], tickSize = '0.01000000', more = {}) => ({
  symbol: `${baseAsset}USDT`, status: 'TRADING', baseAsset, quoteAsset: 'USDT', ...more,
  filters: [{ filterType: 'PRICE_FILTER', tickSize }, { filterType: 'PERCENT_PRICE_BY_SIDE', askMultiplierUp: band[0], bidMultiplierDown: band[1] }],
});
const COIN: [string, string] = ['2', '0.5'], CALM: [string, string] = ['1.2', '0.8'], DOLLAR: [string, string] = ['1.1', '0.9'];
const NONE = { listings: null, found: [], kept: [] };

beforeEach(() => localStorage.clear());
afterEach(() => setListings(NONE));

describe('reading Binance', () => {
  it('tells coins, share tokens, currencies and digital dollars apart', () => {
    const info = { symbols: [symbol('ARB', COIN, '0.00010000'), symbol('SHIB', COIN, '0.00000001'), symbol('TSLAB', CALM), symbol('EUR', CALM), symbol('USDC', DOLLAR), symbol('OLD', COIN, '0.01', { status: 'BREAK' }), symbol('ETH', COIN, '0.01', { quoteAsset: 'BTC' })] };
    expect(readExchange(info)).toEqual([{ base: 'ARB', digits: 4, isToken: false }, { base: 'SHIB', digits: 8, isToken: false }, { base: 'TSLAB', digits: 2, isToken: true }]);
    expect(() => readExchange({ msg: 'busy' } as never)).toThrow();
  });
});

describe('all markets', () => {
  it('have their own id, which the Android app can pass on and another device can read', () => {
    const ids = knownMarkets().map(m => m.id);
    expect(ids.length).toBeGreaterThan(500);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every(id => /^[\w-]+$/.test(id))).toBe(true);
    for (const market of [binanceMarket(['币安人生', 'x', 4, '2026-01-01', 'memes']), tickerMarket('stocks', ['BRK.A', 'Berkshire', 2]), tickerMarket('funds', ['VTI', 'Total', 2]), forexMarket(['EUR/PLN', 'Zloty'])]) {
      expect(marketFromId(market.id)).toMatchObject({ id: market.id, pair: market.pair, symbol: market.symbol, source: market.source });
    }
    expect(isMarketId('td-stocks-XOM')).toBe(true);
    expect(isMarketId('nonsense')).toBe(false);
  });

  it('list every pair once for each source', () => {
    const symbols = knownMarkets().map(m => `${m.source}:${m.symbol}`);
    expect(symbols.filter((s, i) => symbols.indexOf(s) !== i)).toEqual([]);
  });

  it('are found by the pair of a trade', () => {
    expect(marketOf('WIFUSDT')?.pair).toBe('WIF/USD');
    expect(marketOf('USD/JPY')?.id).toBe('usdjpy');
    expect(isPairOf(binanceMarket(['币安人生', 'x', 4, '2026-01-01', 'memes']), 'USD/JPY')).toBe(false);
    expect(isPairOf(binanceMarket(['币安人生', 'x', 4, '2026-01-01', 'memes']), '币安人生USDT')).toBe(true);
    expect(marketOf('XOM')).toBeUndefined();
    keepMarket(tickerMarket('stocks', ['XOM', 'Exxon', 2]));
    expect(marketOf('XOM')?.name).toBe('Exxon');
    expect(readStoredLists().kept).toHaveLength(1);
  });

  it('stay known after Binance drops them, but are no longer offered', () => {
    setListings(NONE, new Set(['BTCUSDT']));
    expect(isOffered(findMarket('btc'))).toBe(true);
    expect(isOffered(findMarket('eth'))).toBe(false);
    expect(findMarket('eth').pair).toBe('ETH/USD');
    setListings(NONE, new Set(knownMarkets().map(m => m.symbol)));
  });
});

describe('new listings', () => {
  const today = new Date().toISOString().slice(0, 10);

  it('are announced once', () => {
    takeUnannounced();
    setListings({ ...NONE, found: [['BLOWUP', 'Blow Up', 6, today, 'memes']] });
    expect(takeUnannounced().map(m => m.pair)).toEqual(['BLOWUP/USD']);
    expect(takeUnannounced()).toEqual([]);
  });

  it('are described by kind', () => {
    expect(describeNew([['A', 'memes'], ['B', 'crypto'], ['C', 'memes'], ['D', 'crypto'], ['E', 'crypto']].map(([b, c]) => binanceMarket([b, b, 2, today, c as 'memes'])))).toBe('B/USD, D/USD (crypto), A/USD, C/USD (meme coins) and 1 more');
  });

  it('are found on Binance itself, with the day they started', async () => {
    vi.resetModules();
    const { useMarketFinder } = await import('./finder');
    const { knownMarkets: known } = await import('../replay/markets');
    const { renderHook, waitFor, cleanup } = await import('@testing-library/react');
    const traded = [...known().filter(m => m.source === 'binance').map(m => symbol(m.symbol.replace('USDT', ''), COIN)), symbol('FRESH', COIN, '0.00001000')];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('exchangeInfo')) return new Response(JSON.stringify({ symbols: traded }));
      if (url.includes('FRESHUSDT')) return new Response(JSON.stringify([[Date.now()]]));
      return new Response('', { status: 404 });
    }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const found = vi.fn();
    renderHook(() => useMarketFinder(found));
    await waitFor(() => expect(found).toHaveBeenCalled());
    expect(['gold', 'eurusdt'].every(id => known().some(m => m.id === id))).toBe(true);
    expect(found.mock.calls[0][0]).toContainEqual(expect.objectContaining({ pair: 'FRESH/USD', digits: 5, since: today, category: 'crypto' }));
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});
