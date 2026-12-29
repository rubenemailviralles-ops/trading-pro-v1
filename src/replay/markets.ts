export type Source = 'binance' | 'twelvedata';

export interface Market {
  id: string;
  pair: string; // as written in the trade log
  name: string;
  source: Source;
  symbol: string; // the source's own name for it
  digits: number; // decimals shown
  since: string; // first day offered for replay
  note?: string;
}

export const MARKETS: Market[] = [
  { id: 'btc', pair: 'BTC/USD', name: 'Bitcoin', source: 'binance', symbol: 'BTCUSDT', digits: 2, since: '2018-01-01' },
  { id: 'eth', pair: 'ETH/USD', name: 'Ethereum', source: 'binance', symbol: 'ETHUSDT', digits: 2, since: '2018-01-01' },
  { id: 'sol', pair: 'SOL/USD', name: 'Solana', source: 'binance', symbol: 'SOLUSDT', digits: 2, since: '2020-10-01' },
  { id: 'xrp', pair: 'XRP/USD', name: 'XRP', source: 'binance', symbol: 'XRPUSDT', digits: 4, since: '2018-07-01' },
  { id: 'gold', pair: 'XAU/USD', name: 'Gold', source: 'binance', symbol: 'PAXGUSDT', digits: 2, since: '2020-10-01', note: 'Gold uses PAX Gold, a coin backed by one ounce of gold. It follows the gold price closely but also trades at weekends.' },
  { id: 'eurusdt', pair: 'EUR/USD', name: 'Euro', source: 'binance', symbol: 'EURUSDT', digits: 4, since: '2020-03-01', note: 'This is the euro against a digital dollar on Binance. It follows EUR/USD closely but also trades at weekends.' },
  ...([
    ['EUR/USD', 'Euro', 5], ['GBP/USD', 'Pound', 5], ['USD/JPY', 'Yen', 3], ['AUD/USD', 'Aussie', 5],
    ['USD/CAD', 'Loonie', 5], ['USD/CHF', 'Franc', 5], ['NZD/USD', 'Kiwi', 5], ['EUR/GBP', 'Euro and pound', 5],
    ['EUR/JPY', 'Euro and yen', 3], ['GBP/JPY', 'Pound and yen', 3], ['USD/ZAR', 'Rand', 4],
  ] as const).map(([pair, name, digits]): Market => ({
    id: pair.replace('/', '').toLowerCase(), pair, name, source: 'twelvedata', symbol: pair, digits, since: '2021-01-01',
  })),
];

export const findMarket = (id: string) => MARKETS.find(m => m.id === id) ?? MARKETS[0];

export interface Timeframe {
  id: string;
  label: string;
  seconds: number;
}

export const TIMEFRAMES: Timeframe[] = [
  { id: '1m', label: '1m', seconds: 60 },
  { id: '5m', label: '5m', seconds: 300 },
  { id: '15m', label: '15m', seconds: 900 },
  { id: '30m', label: '30m', seconds: 1800 },
  { id: '1h', label: '1h', seconds: 3600 },
  { id: '4h', label: '4h', seconds: 14400 },
  { id: '1d', label: '1D', seconds: 86400 },
];

export const findTimeframe = (id: string) => TIMEFRAMES.find(t => t.id === id) ?? TIMEFRAMES[2];

/**
 * The candles that a replay runs on to show `wanted` ones: short enough to close trades at the right price, but not so
 * short that every step takes hundreds of them.
 */
export const baseFor = (wanted: Timeframe, current: Timeframe): Timeframe => {
  if (current.seconds >= wanted.seconds) return wanted;
  if (wanted.seconds / current.seconds <= 48) return current;
  return TIMEFRAMES.find(t => wanted.seconds / t.seconds <= 48) ?? wanted;
};
