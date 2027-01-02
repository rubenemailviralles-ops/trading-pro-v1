import { LiveTrade } from '../types';
import { Candle, checkExit, Exit, followPrice, Position, raiseStop } from './engine';
import { knownMarkets, Market } from './markets';
import { movesOf, StopStep } from './trails';

const plain = (pair: string) => pair.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^XBT/, 'BTC').replace(/^GOLD/, 'XAUUSD');

/** Whether a logged pair is this market. Brokers write it in many ways, such as BTCUSDT, EUR/USD, EURUSD.m or AAPL.US. */
export const isPairOf = (market: Market, pair: string) => {
  // Some coins are not written in our letters
  if (/[^\x00-\x7f]/.test(market.pair)) return pair.toUpperCase().replace('/', '').startsWith(market.pair.replace('/', ''));
  if (market.pair.includes('/')) return plain(pair).startsWith(plain(market.pair));
  // A share has a short name that other names can start with, so only an ending such as .US may follow it
  const written = pair.trim().toUpperCase();
  return written === market.pair || plain(pair) === `${market.pair}BUSDT` || /^[.\s]/.test(written.slice(market.pair.length)) && written.startsWith(market.pair);
};

let remembered = new Map<string, Market | undefined>();
let rememberedFor: readonly Market[] = [];
export const marketOf = (pair: string): Market | undefined => {
  const known = knownMarkets();
  if (known !== rememberedFor || remembered.size > 2000) [remembered, rememberedFor] = [new Map(), known];
  if (!remembered.has(pair)) remembered.set(pair, known.find(m => isPairOf(m, pair)));
  return remembered.get(pair);
};

/** When a logged trade was opened, in UTC seconds. */
export const openedAt = (trade: Pick<LiveTrade, 'date' | 'time'>): number =>
  Date.parse(`${trade.date}T${(trade.time || '00:00').slice(0, 5)}:00Z`) / 1000 || 0;

/** A logged trade as the chart follows it, or null without a stop, as there is no risk to measure by. */
export const toPosition = (trade: LiveTrade): Position | null => {
  if (!trade.stopLoss || trade.stopLoss === trade.entryPrice) return null;
  return {
    direction: trade.direction,
    entry: trade.entryPrice,
    stop: trade.chart?.stop ?? trade.stopLoss,
    initialStop: trade.stopLoss,
    target: trade.takeProfit ?? null,
    ...movesOf(trade.chart ?? {}),
    openedAt: openedAt(trade),
  };
};

export interface Progress {
  position: Position;
  hit: Exit | null;
}

/**
 * Runs prices past an open trade: its stop trails, until one of its levels is reached. `steps` says where a stop that
 * follows whole candles belongs from each moment on.
 */
export const advance = (position: Position, prices: Candle[], digits: number, steps: StopStep[] = []): Progress => {
  let current = position;
  let next = 0;
  for (const price of prices) {
    for (; steps[next]?.time <= price.time; next++) current = raiseStop(current, steps[next].stop);
    const hit = checkExit(current, price, 0);
    if (hit) return { position: current, hit };
    current = followPrice(current, price, digits);
  }
  return { position: current, hit: null };
};

/**
 * What the price did since `since`, from candles alone. A candle that opened earlier may have reached its high or low
 * before that moment, so only its last price counts.
 */
export const pricesSince = (candles: Candle[], since: number, now: number): Candle[] => {
  const after = candles.filter(c => c.time >= since);
  const last = candles[candles.length - 1];
  return after.length > 0 || !last ? after : [{ ...last, time: now, open: last.close, high: last.close, low: last.close }];
};

/** What the price did between two updates of the chart. A new high or low of the same candle happened in between. */
export const pricesBetween = (before: Candle, candles: Candle[], now: number): Candle[] => candles.filter(c => c.time >= before.time).map(c => {
  if (c.time !== before.time) return c;
  return {
    ...c,
    time: now,
    open: before.close,
    high: c.high > before.high ? c.high : Math.max(before.close, c.close),
    low: c.low < before.low ? c.low : Math.min(before.close, c.close),
  };
});

/** Adds newer candles, replacing the one that was still forming. Gives back the same list if nothing changed. */
export const mergeCandles = (candles: Candle[], fresh: Candle[]): Candle[] => {
  if (fresh.length === 0) return candles;
  if (candles.length === 0) return fresh;
  const last = candles[candles.length - 1];
  const newest = fresh[fresh.length - 1];
  if (newest.time < last.time) return candles;
  if (newest.time === last.time && newest.close === last.close && newest.volume === last.volume && newest.high === last.high && newest.low === last.low) return candles;
  return [...candles.filter(c => c.time < fresh[0].time), ...fresh];
};

/**
 * When a trade that was drawn on the chart was entered. Drawn on an earlier candle it began then, and prices count
 * from the next candle on, as nobody knows what came first within that one. Anywhere later, it begins now.
 */
export const drawnStart = (candles: Candle[], drawnAt: number, seconds: number, now: number): { openedAt: number; since: number } => {
  const last = candles[candles.length - 1];
  const candle = Math.floor(drawnAt / seconds) * seconds;
  return !last || candle >= last.time || candle + seconds > now ? { openedAt: now, since: now } : { openedAt: candle, since: candle + seconds };
};
