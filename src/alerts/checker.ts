import { type Candle, checkExit, type Exit, followPrice, type Position, raiseStop, rMultiple } from '../replay/engine';
import { advance, mergeCandles, pricesBetween } from '../replay/live';
import { findMarket, findTimeframe, type Market, type Source, type Timeframe, TIMEFRAMES } from '../replay/markets';
import { PriceError } from '../replay/prices';
import { candlesBefore, movesOnClose, stopSteps, type StopStep } from '../replay/trails';
import type { Recipe, Side } from '../replay/recipe';
import type { Drawing } from 'lightweight-charts-drawing';
import {
  type AlertProgress, type Hit, isWatching, type LineAlert, type PriceAlert, progressOf, type ProgressMap, type SignalAlert,
} from './alerts';
import { firstTouch, isSloped, tracksOf } from './lines';
import { isTradeWatched, type TradeProgress, type TradeProgressMap, type Urgent, type WatchedTrade } from './trades';

const MINUTE = findTimeframe('1m');
const QUARTER = findTimeframe('15m');
/** The free Twelve Data plan has 800 requests a day, and the charts need some of them too */
const TWELVE_GAP = 180;
const TWELVE_EVERY = 300;
const RETRY = 30;
/** How long candles of the chart are used to place a sloped line before they are read again */
const SCALE_AGE = 12 * 3600;
const PAGES = 12; // of 1000 candles, to catch up after a long time without a connection
const PAGE = 1000;
const DRAWN_BACK = 4900; // candles, which Twelve Data sends at once
/** After this long without checks, longer candles first show where to look */
const LONG_AGO = 2 * 86_400;
const SAME_MOMENT = 5;
/** A phone's clock can be a little ahead, so the newest candle only counts as finished some time after its end */
const CLOCK_SLACK = 60;

export interface CheckerDeps {
  now: () => number; // UTC seconds
  load: (market: Market, timeframe: Timeframe, since?: number, until?: number) => Promise<Candle[]>;
  readAlerts: () => PriceAlert[];
  readProgress: () => ProgressMap;
  saveProgress: (progress: ProgressMap) => void;
  drawingOf: (alert: LineAlert) => Drawing | undefined;
  recipeOf: (alert: SignalAlert) => Recipe | undefined;
  /** The candles at which the indicator gave a signal */
  signalsOf: (recipe: Recipe, candles: Candle[], market: Market, timeframe: Timeframe) => Promise<Record<Side, number[]>>;
  /** From when on its signals need prices, if they use drawings */
  neededSince: (recipe: Recipe, market: Market) => number | undefined;
  /** Its drawing or indicator is gone */
  isBroken: (alert: PriceAlert) => boolean;
  isLog: () => boolean;
  onHit: (alert: PriceAlert, hit: Hit, count: number) => void;
  readTrades: () => WatchedTrade[];
  readTradeProgress: () => TradeProgressMap;
  saveTradeProgress: (progress: TradeProgressMap) => void;
  /** A market that the chart wants looked at now */
  readUrgent: () => Urgent | null;
  /** The price reached the stop or target of an open trade */
  onExit: (trade: WatchedTrade, position: Position, exit: Exit) => void;
}

interface Job { key: string; source: Source; market: Market; timeframe: Timeframe; lines: LineAlert[]; signals: SignalAlert[]; trades: WatchedTrade[] }

/** Forex rests from Friday 22:00 to Sunday 21:00 UTC, the shorter of the summer and winter weekend. */
export const isForexClosed = (now: number): boolean => {
  const date = new Date(now * 1000);
  const [day, hour] = [date.getUTCDay(), date.getUTCHours()];
  return day === 6 || (day === 5 && hour >= 22) || (day === 0 && hour < 21);
};

/**
 * US funds trade from 13:30 or 14:30 to 20:00 or 21:00 UTC. The checks go on until 01:00, when the last candle of the day
 * has finished on every timeframe.
 */
export const isFundClosed = (now: number): boolean => {
  const date = new Date((now - 3600) * 1000);
  const day = date.getUTCDay();
  return day === 0 || day === 6 || date.getUTCHours() * 60 + date.getUTCMinutes() < 12.5 * 60;
};

/** Whether new prices can come for a market that uses the Twelve Data key. */
const isResting = (market: Market, now: number) => (market.category === 'forex' ? isForexClosed : isFundClosed)(now);

/** Compares prices with the alerts. Nothing is missed between two checks, as candles keep the highest and lowest price. */
export const createChecker = (deps: CheckerDeps) => {
  const nextAt = new Map<string, number>();
  const scales = new Map<string, { from: number; at: number; candles: Candle[] }>();
  const histories = new Map<string, Candle[]>();
  /** How far back those were asked for, for signals from drawings */
  const reached = new Map<string, number>();
  const failures = new Map<Source, string>();
  const minutes = new Map<string, { from: number; at: number; candles: Candle[] }>();
  /** Finished candles that the stops of open trades follow */
  const followed = new Map<string, { from: number; candles: Candle[]; until: number }>();
  let twelveAt = 0;
  let urgentAt = 0;

  /** One minute candles. Lines and trades in one market share a request, as Twelve Data counts them and sends all candles at once. */
  const loadMinutes = async (market: Market, from: number): Promise<Candle[]> => {
    if (market.source === 'binance') return deps.load(market, MINUTE, from);
    const known = minutes.get(market.id);
    if (known && known.from <= from && deps.now() - known.at < SAME_MOMENT) return known.candles.filter(c => c.time >= from);
    // It sends 5000 at most. After a longer time the next check goes on from where this one ends.
    const until = from + (market.category === 'forex' ? 3 : 10) * 86_400;
    const candles = await (until < deps.now() ? deps.load(market, MINUTE, from, until) : deps.load(market, MINUTE, from));
    minutes.set(market.id, { from, at: deps.now(), candles });
    return candles;
  };

  /** All of them from a moment on, in as many requests as that takes. */
  const loadPages = async (load: (from: number) => Promise<Candle[]>, start: number): Promise<Candle[]> => {
    let candles: Candle[] = [];
    let from = start;
    for (let page = 0; page < PAGES; page++) {
      const fresh = await load(from);
      candles = mergeCandles(candles, fresh);
      if (fresh.length !== PAGE) break;
      from = fresh[fresh.length - 1].time;
    }
    return candles;
  };

  /** Saves one step at a time, because alerts can be switched on, off or deleted during a check. */
  const save = (alert: PriceAlert, change: Partial<AlertProgress>): boolean => {
    const current = deps.readAlerts();
    if (!current.some(a => a.id === alert.id && a.armedAt === alert.armedAt && a.isOn)) return false;
    const all = deps.readProgress();
    const kept = Object.fromEntries(Object.entries(all).filter(([id]) => current.some(a => a.id === id)));
    deps.saveProgress({ ...kept, [alert.id]: { ...progressOf(alert, all), ...change } });
    return true;
  };

  /** What the lines of the drawing are placed on. */
  const scaleFor = async (drawing: Drawing, alert: LineAlert, market: Market): Promise<Candle[]> => {
    if (market.source === 'binance' || !isSloped(drawing.kind)) return []; // prices around the clock need no candles to count
    const timeframe = findTimeframe(alert.timeframeId);
    const key = `${market.id}-${timeframe.id}`;
    const from = Math.min(...drawing.points.map(p => Number(p.time)));
    const known = scales.get(key);
    if (known && known.from <= from && deps.now() - known.at < SCALE_AGE) return known.candles;
    const start = Math.min(from, known?.from ?? from);
    const candles = await deps.load(market, timeframe, start);
    scales.set(key, { from: start, at: deps.now(), candles });
    return candles;
  };

  const checkLines = async (market: Market, alerts: LineAlert[]) => {
    const all = deps.readProgress();
    const seen = alerts.map(alert => progressOf(alert, all).seen);
    // One that was switched on without a price at hand starts from the newest one
    if (seen.some(s => !s)) {
      const newest = (await deps.load(market, MINUTE, deps.now() - 600)).at(-1) ?? (await deps.load(market, MINUTE)).at(-1);
      if (newest) alerts.forEach((alert, i) => { if (!seen[i]) save(alert, { seen: newest }); });
    }
    const starts = seen.filter(s => s !== undefined).map(s => s.time);
    if (starts.length === 0) return;

    const candles = await loadPages(from => loadMinutes(market, from), Math.min(...starts));
    const last = candles.at(-1);
    if (!last) return;

    for (const [i, alert] of alerts.entries()) {
      const before = seen[i];
      const drawing = deps.drawingOf(alert);
      if (!before || !drawing || last.time < before.time) continue;
      const tracks = tracksOf(drawing, { candles: await scaleFor(drawing, alert, market), seconds: findTimeframe(alert.timeframeId).seconds, isLog: deps.isLog() });
      const touch = firstTouch(tracks, pricesBetween(before, candles, Math.max(before.time, Math.min(deps.now(), last.time + 59))), before.close);
      const hit = touch && { time: touch.time, price: touch.price, what: touch.name };
      if (save(alert, { seen: last, ...(hit ? { hit } : {}) }) && hit) deps.onHit(alert, hit, 1);
    }
  };

  const checkSignals = async (market: Market, timeframe: Timeframe, alerts: SignalAlert[]) => {
    const key = `${market.id}-${timeframe.id}`;
    const known = histories.get(key);
    // Drawings are placed by counting candles, so those since the first drawing are needed
    const needs = alerts.flatMap(alert => { const recipe = deps.recipeOf(alert); return (recipe && deps.neededSince(recipe, market)) ?? []; });
    const since = needs.length > 0 ? Math.max(Math.min(...needs) - 20 * timeframe.seconds, deps.now() - DRAWN_BACK * timeframe.seconds) : undefined;
    const isShort = since !== undefined && since < (reached.get(key) ?? known?.[0]?.time ?? Infinity);
    const older = isShort ? await loadPages(from => deps.load(market, timeframe, from), since) : [];
    if (isShort) reached.set(key, since);
    const candles = mergeCandles(mergeCandles(known ?? [], older), older.length > 0 ? [] : await deps.load(market, timeframe, known?.at(-1)?.time)).slice(-(since === undefined ? 3 : 5) * PAGE);
    histories.set(key, candles);
    const isFinished = (c: Candle, i: number) => i < candles.length - 1 || c.time + timeframe.seconds + CLOCK_SLACK <= deps.now();
    const finished = candles.filter(isFinished);
    const last = finished.at(-1);
    if (!last) return;

    const results = new Map<string, Promise<Record<Side, number[]>>>();
    for (const alert of alerts) {
      const signalAt = progressOf(alert, deps.readProgress()).signalAt
        ?? finished.filter(c => c.time + timeframe.seconds <= alert.armedAt / 1000).at(-1)?.time ?? last.time;
      const recipe = deps.recipeOf(alert);
      if (!recipe || signalAt >= last.time) continue;
      let result = results.get(recipe.id);
      if (!result) results.set(recipe.id, result = deps.signalsOf(recipe, finished, market, timeframe));
      const signals = await result;
      const sides: Side[] = alert.side === 'both' ? ['buy', 'sell'] : [alert.side];
      const fresh = sides.flatMap(side => signals[side].map(i => ({ side, candle: finished[i] }))).filter(s => s.candle.time > signalAt).sort((a, b) => a.candle.time - b.candle.time);
      const newest = fresh.at(-1);
      const hit = newest && { time: newest.candle.time + timeframe.seconds, price: newest.candle.close, what: newest.side };
      if (save(alert, { signalAt: last.time, ...(hit ? { hit } : {}) }) && hit) deps.onHit(alert, hit, fresh.length);
    }
  };

  const saveTrade = (trade: WatchedTrade, progress: Omit<TradeProgress, 'key'>): boolean => {
    const current = deps.readTrades();
    if (!current.some(t => t.id === trade.id && t.key === trade.key)) return false; // changed or closed during the check
    const kept = Object.fromEntries(Object.entries(deps.readTradeProgress()).filter(([id]) => current.some(t => t.id === id)));
    deps.saveTradeProgress({ ...kept, [trade.id]: { key: trade.key, ...progress } });
    return true;
  };

  /**
   * Where the stop belongs after each candle that it follows, and until when that is known. Prices after that have to
   * wait for the next candle, so that none goes by a stop that should have moved.
   */
  const stepsOf = async (market: Market, { position, since }: WatchedTrade): Promise<{ steps: StopStep[]; until: number }> => {
    const { trail } = position;
    const timeframe = movesOnClose(trail) && TIMEFRAMES.find(t => t.seconds === trail.seconds);
    if (!timeframe) return { steps: [], until: Infinity };
    const { seconds } = timeframe;
    const key = `${market.id}-${timeframe.id}`;
    // Most markets rest on some days, and then candles reach back further
    const reach = candlesBefore(trail) * seconds * (market.source === 'binance' ? 1 : 2) + (market.source === 'binance' ? 0 : 4 * 86_400);
    const from = Math.floor((position.openedAt - reach) / seconds) * seconds;
    let known = followed.get(key);
    if (known && known.from > from) known = undefined;
    if (!known || deps.now() >= known.until) {
      const fresh = await loadPages(start => deps.load(market, timeframe, start), known?.candles.at(-1)?.time ?? from);
      const all = mergeCandles(known?.candles ?? [], fresh);
      const candles = all.filter((c, i) => i < all.length - 1 || c.time + seconds + CLOCK_SLACK <= deps.now());
      // A candle that has begun ends at its time. Without one, the next begins after a rest and ends at the soonest then.
      const open = all.length > candles.length ? all[all.length - 1].time + seconds : (Math.floor(deps.now() / seconds) + 1) * seconds;
      followed.set(key, known = { from, candles, until: open });
    }
    return { steps: stopSteps(position, known.candles, market.digits).filter(s => s.time > since), until: known.until };
  };

  /**
   * Goes past the time in which nothing can have happened, by longer candles. Stops at the first one that reaches a level,
   * so that the short ones can tell what came first in it.
   */
  const skipAhead = async (market: Market, position: Position, from: number, steps: StopStep[]): Promise<{ position: Position; from: number }> => {
    const { seconds } = QUARTER;
    const candles = await loadPages(start => deps.load(market, QUARTER, start), Math.floor(from / seconds) * seconds);
    let current = position;
    let reached = from;
    let next = 0;
    const raise = (stop: Position, until: number) => {
      let raised = stop;
      for (; steps[next]?.time <= until; next++) raised = raiseStop(raised, steps[next].stop);
      return raised;
    };
    for (const candle of candles.slice(0, -1)) {
      current = raise(current, candle.time);
      // The stop can also move within this candle
      const moved = raise(current, candle.time + seconds - 1);
      if (checkExit(moved, candle, 0)) return { position: current, from: Math.max(from, candle.time) };
      current = candle.time >= from ? followPrice(moved, candle, market.digits) : moved;
      reached = candle.time + seconds;
    }
    return { position: current, from: reached };
  };

  /** Follows open trades: moves trailing stops, and sees when a stop or target is reached. */
  const checkTrades = async (market: Market, trades: WatchedTrade[]) => {
    const all = deps.readTradeProgress();
    const states: { trade: WatchedTrade; position: Position; from: number; seen?: Candle; steps: StopStep[]; until: number }[] = [];
    for (const trade of trades) {
      const known = all[trade.id]?.key === trade.key ? all[trade.id] : undefined;
      let state = { trade, position: known?.position ?? trade.position, from: known?.seen?.time ?? trade.since, seen: known?.seen };
      if (!known && trade.isTyped) {
        const first = (await loadMinutes(market, trade.since))[0];
        if (!first) continue;
        // A price that starts far beyond a level never came by it, so this trade was not made at the prices of this market
        const beyond = checkExit(trade.position, { ...first, high: first.open, low: first.open }, 0);
        const level = beyond?.reason === 'target' ? trade.position.target! : trade.position.stop;
        if (beyond && Math.abs(rMultiple(trade.position, first.open)) > 1.5 * Math.abs(rMultiple(trade.position, level))) {
          saveTrade(trade, { position: trade.position, isOff: true });
          continue;
        }
      }
      const moves = await stepsOf(market, trade);
      if (deps.now() - state.from > LONG_AGO) state = { trade, seen: undefined, ...await skipAhead(market, state.position, state.from, moves.steps) };
      states.push({ ...state, ...moves });
    }
    if (states.length === 0) return;

    const candles = await loadPages(from => loadMinutes(market, from), Math.min(...states.map(s => Math.floor(s.from / 60) * 60)));
    const last = candles.at(-1);
    if (!last) return;
    const end = Math.min(deps.now(), last.time + 59);
    for (const { trade, position, from, seen, steps, until } of states) {
      const known = candles.filter(c => c.time < until);
      const newest = known.at(-1);
      if (!newest || newest.time < Math.floor(from / 60) * 60) continue;
      const prices = seen ? pricesBetween(seen, known, Math.max(seen.time, Math.min(deps.now(), seen.time + 59)))
        // Of the minute in which the trade began, only the last price is sure to come after that
        : known.filter(c => c.time >= Math.floor(from / 60) * 60).map(c => (c.time >= from ? c : { ...c, time: Math.max(from, Math.min(end, c.time + 59)), open: c.close, high: c.close, low: c.close }));
      const result = advance(position, prices, market.digits, steps);
      const hit = result.hit ?? undefined;
      if (saveTrade(trade, { position: result.position, seen: newest, hit }) && hit) deps.onExit(trade, result.position, hit);
    }
  };

  const jobsOf = (alerts: PriceAlert[], trades: WatchedTrade[]): Job[] => {
    const jobs = new Map<string, Job>();
    trades.forEach(trade => {
      const market = findMarket(trade.marketId);
      const key = `line-${market.id}-${MINUTE.id}`;
      const job = jobs.get(key) ?? { key, source: market.source, market, timeframe: MINUTE, lines: [], signals: [], trades: [] };
      job.trades.push(trade);
      jobs.set(key, job);
    });
    alerts.forEach(alert => {
      const market = findMarket(alert.marketId);
      const timeframe = alert.kind === 'line' ? MINUTE : findTimeframe(alert.timeframeId);
      const key = `${alert.kind}-${market.id}-${timeframe.id}`;
      const job = jobs.get(key) ?? { key, source: market.source, market, timeframe, lines: [], signals: [], trades: [] };
      if (alert.kind === 'line') job.lines.push(alert);
      else job.signals.push(alert);
      jobs.set(key, job);
    });
    return [...jobs.values()];
  };

  /** When a job has something new to look at. */
  const nextTime = (job: Job): number => {
    const now = deps.now();
    const soonest = job.source === 'twelvedata' ? now + TWELVE_EVERY : now;
    if (job.signals.length === 0) return soonest;
    const last = histories.get(`${job.market.id}-${job.timeframe.id}`)?.at(-1);
    // The newest candle is unfinished, and the one after it shows that it has closed
    return last ? Math.max(soonest, last.time + job.timeframe.seconds + 1) : soonest;
  };

  const run = async (job: Job) => {
    try {
      if (job.trades.length > 0) await checkTrades(job.market, job.trades);
      if (job.lines.length > 0) await checkLines(job.market, job.lines);
      if (job.signals.length > 0) await checkSignals(job.market, job.timeframe, job.signals);
      failures.delete(job.source);
      nextAt.set(job.key, nextTime(job));
    } catch (e) {
      if (!(e instanceof PriceError)) console.error('Could not check price alerts', e);
      failures.set(job.source, e instanceof PriceError ? e.message : 'Something went wrong while checking your alerts.');
      nextAt.set(job.key, deps.now() + (job.source === 'twelvedata' ? TWELVE_EVERY : RETRY));
    }
  };

  return {
    /** One round. Gives the number of alerts and trades being watched, and what is wrong, if anything. */
    check: async (): Promise<{ watching: number; problem: string | null }> => {
      const listWatched = () => {
        const all = deps.readProgress();
        return deps.readAlerts().filter(a => isWatching(a, all) && !deps.isBroken(a));
      };
      const listTrades = () => {
        const all = deps.readTradeProgress();
        return deps.readTrades().filter(t => isTradeWatched(t, all));
      };
      const jobs = jobsOf(listWatched(), listTrades());
      [...failures.keys()].filter(source => !jobs.some(j => j.source === source)).forEach(source => failures.delete(source));
      const now = deps.now();
      const urgent = deps.readUrgent();
      if (urgent && urgent.at > urgentAt && now - urgent.at < 60) {
        urgentAt = urgent.at;
        const job = jobs.find(j => j.trades.length > 0 && j.market.id === urgent.marketId);
        if (job) nextAt.set(job.key, 0);
        if (job?.source === 'twelvedata') twelveAt = 0;
      }
      const due = jobs.filter(j => (nextAt.get(j.key) ?? 0) <= now);
      await Promise.all(due.filter(j => j.source === 'binance').map(run));

      const limited = due.filter(j => j.source === 'twelvedata' && !isResting(j.market, now)).sort((a, b) => (nextAt.get(a.key) ?? 0) - (nextAt.get(b.key) ?? 0));
      if (limited.length > 0 && now - twelveAt >= TWELVE_GAP) {
        twelveAt = now;
        await run(limited[0]);
      }
      return { watching: listWatched().length + listTrades().length, problem: failures.values().next().value ?? null };
    },
  };
};
