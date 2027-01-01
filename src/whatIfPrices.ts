import { Candle, checkExit, followPrice, Position, rMultiple } from './replay/engine';
import { openedAt } from './replay/live';
import { findTimeframe, Market, Timeframe } from './replay/markets';
import { CHUNK_OF, loadBetween, PriceError } from './replay/prices';
import { snapshotMarket } from './snapshots';
import { hasMoment, priceGap } from './tradeAgain';
import { LiveTrade } from './types';
import { Outcome, Outcomes, PriceRule } from './whatIf';

type Load = (market: Market, timeframe: Timeframe, from: number, to: number) => Promise<Candle[]>;

// A trade is followed in minutes at first. The longer it lasts, the longer the candles, so that a few requests are enough.
const SIZES = ['1m', '5m', '15m', '1h', '4h', '1d'].map(findTimeframe);
const LAST_SIZE = SIZES[SIZES.length - 1];

async function* candlesFrom(market: Market, start: number, now: number, load: Load): AsyncGenerator<{ candles: Candle[]; seconds: number }> {
  let from = start;
  for (let i = 0; from < now; i++) {
    const size = SIZES[i] ?? LAST_SIZE;
    const next = (SIZES[i + 1] ?? LAST_SIZE).seconds;
    // Ends where a candle of the next size begins
    const to = Math.floor((from + CHUNK_OF[market.source] * size.seconds) / next) * next;
    yield { candles: await load(market, size, from, to), seconds: size.seconds };
    from = to;
  }
}

/** What a trade would have made under the rule, from the prices after its entry. */
export const replayTrade = async (trade: LiveTrade, rule: PriceRule, load: Load = loadBetween, now = Date.now() / 1000): Promise<Outcome> => {
  const { entryPrice: entry, stopLoss: stop, exitPrice, direction } = trade;
  if (!(entry > 0) || !stop || stop === entry || (stop < entry) !== (direction === 'long') || !trade.pair.trim() || !hasMoment(trade)) return { problem: 'details' };
  if (rule.kind === 'entry' && (trade.duration === undefined || exitPrice === undefined)) return { problem: 'duration' };
  const base = { direction, entry, initialStop: stop };
  const risk = Math.abs(entry - stop);
  const side = direction === 'long' ? 1 : -1;
  const ownTargetR = trade.takeProfit ? rMultiple(base, trade.takeProfit) : 0;
  const targetR = rule.kind !== 'hold' ? null : rule.targetR ?? ownTargetR;
  if (targetR !== null && targetR <= 0) return { problem: 'target' };
  const market = snapshotMarket(trade.pair, trade.chart?.marketId);
  if (!market) return { problem: 'prices' };

  const opened = openedAt(trade);
  const was = trade.rMultiple ?? 0;
  const exitR = exitPrice === undefined ? null : rMultiple(base, exitPrice);
  const closed = trade.duration === undefined || exitR === null ? null : opened + trade.duration * 60;
  // What a broker charged is lost under any rule
  const cost = trade.broker && exitR !== null && exitR - was > 0 && exitR - was < 0.5 ? exitR - was : 0;
  const result = (r: number, isOpen?: boolean): Outcome => ({ r: Number((r - cost).toFixed(2)) || 0, ...(isOpen ? { isOpen } : {}) });

  /** The trade itself shows that a level was reached when it closed, also if these prices just miss it. */
  const atClose = (): Outcome | null => {
    if (exitR === null || rule.kind === 'entry') return null;
    if (exitR <= -0.98) return { r: was };
    if (targetR !== null && exitR >= targetR - 0.02) return Math.abs(exitR - targetR) < 0.05 ? { r: was } : result(targetR);
    return null;
  };

  let position: Position | null = null;
  let isProtected = false;
  let last: Candle | null = null;
  let isClosePassed = closed === null;
  // Times are logged to the minute, and the price at the start of that minute came first. Practice trades open on the minute.
  const since = trade.tags?.includes('Replay') ? opened : opened + 60;

  /** A trade that was in profit far enough and still closed at a loss came back past its entry on the way. */
  const asItWas = (): Outcome => (isProtected && exitR! < 0 ? result(0) : { r: was });

  for await (const { candles, seconds } of candlesFrom(market, Math.floor(opened / 60) * 60, now, load)) {
    for (const candle of candles) {
      if (!position) {
        // Prices that only start much later belong to a market that was closed, or are missing
        const gap = candle.time > opened + 3 * 86_400 ? null : priceGap(entry, candle, market);
        if (gap === null) return { problem: 'mismatch' };
        position = { direction, entry: entry + gap, stop: stop + gap, initialStop: stop + gap, target: targetR === null ? null : entry + gap + side * risk * targetR, trailR: rule.kind === 'trail' ? rule.byR : null, openedAt: opened };
      }
      if (candle.time < since) continue;
      if (!isClosePassed && candle.time >= closed!) {
        isClosePassed = true;
        const known = atClose();
        if (known) return known;
      }
      if (rule.kind === 'entry') {
        if (candle.time + seconds > closed!) return asItWas();
        const exit = isProtected && checkExit(position, candle, seconds);
        if (exit) return result(rMultiple(position, exit.price));
        if (!isProtected && rMultiple(position, direction === 'long' ? candle.high : candle.low) >= rule.afterR) {
          isProtected = true;
          position = { ...position, stop: position.entry };
        }
      } else {
        const exit = checkExit(position, candle, seconds);
        if (exit) return result(rMultiple(position, exit.price));
        position = followPrice(position, candle, market.digits + 2);
      }
      last = candle;
    }
    if (!position && candles.length === 0 && seconds > 300) return { problem: 'prices' };
  }
  if (rule.kind === 'entry') return position ? asItWas() : { problem: 'prices' };
  const known = position && atClose();
  if (known) return known;
  return position && last ? result(rMultiple(position, last.close), true) : { problem: 'prices' };
};

const KEPT = 300;
const loaded = new Map<string, Promise<Candle[]>>();
/** Keeps what was loaded last, so that trying another rule on the same trades is quick. */
const loadKept: Load = (market, timeframe, from, to) => {
  const key = [market.id, timeframe.id, from, to].join();
  const known = loaded.get(key);
  if (known) return known;
  const loading = loadBetween(market, timeframe, from, to);
  if (to > Date.now() / 1000) return loading; // there will be more
  loaded.set(key, loading);
  loading.catch(() => loaded.delete(key));
  if (loaded.size > KEPT) loaded.delete(loaded.keys().next().value!);
  return loading;
};

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const LIMIT_WAIT = 61_000;

export interface ReplayProgress { done: number; total: number; isWaiting: boolean }

/** Replays all trades under a rule. Stops early, without a result, once `isStale`. */
export const replayTrades = async (trades: LiveTrade[], rule: PriceRule, { onProgress, isStale }: { onProgress: (progress: ReplayProgress) => void; isStale: () => boolean }): Promise<Outcomes | null> => {
  const outcomes: Outcomes = new Map();
  const queues: Record<Market['source'], LiveTrade[]> = { binance: [], twelvedata: [] };
  trades.forEach(t => queues[snapshotMarket(t.pair, t.chart?.marketId)?.source ?? 'binance'].push(t));
  let hasFailed = false;
  const report = (isWaiting = false) => { if (!isStale()) onProgress({ done: outcomes.size, total: trades.length, isWaiting }); };
  const replay = async (trade: LiveTrade): Promise<Outcome | null> => {
    for (let tries = 0; ; tries++) {
      try {
        return await replayTrade(trade, rule, loadKept);
      } catch (e) {
        const kind = e instanceof PriceError ? e.kind : undefined;
        if (kind === 'limit' && tries < 2) {
          report(true);
          for (let waited = 0; waited < LIMIT_WAIT; waited += 1000) { if (isStale() || hasFailed) return null; await wait(1000); }
        } else if (kind || !(e instanceof PriceError)) throw e;
        else return { problem: 'prices' };
      }
    }
  };
  const work = async (queue: LiveTrade[]) => {
    for (let trade = queue.shift(); trade && !hasFailed && !isStale(); trade = queue.shift()) {
      try {
        const outcome = await replay(trade);
        if (outcome) outcomes.set(trade.id, outcome);
        report();
      } catch (e) {
        hasFailed = true;
        throw e;
      }
    }
  };
  report();
  await Promise.all([...Array.from({ length: 6 }, () => work(queues.binance)), work(queues.twelvedata)]);
  return isStale() ? null : outcomes;
};
