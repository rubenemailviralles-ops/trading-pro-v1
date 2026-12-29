import type { Candle } from '../replay/engine';
import { mergeCandles, pricesBetween } from '../replay/live';
import { findMarket, findTimeframe, type Market, type Source, type Timeframe } from '../replay/markets';
import { PriceError } from '../replay/prices';
import type { Recipe, Side } from '../replay/recipe';
import type { Drawing } from 'lightweight-charts-drawing';
import {
  type AlertProgress, type Hit, isWatching, type LineAlert, type PriceAlert, progressOf, type ProgressMap, type SignalAlert,
} from './alerts';
import { firstTouch, isSloped, tracksOf } from './lines';

const MINUTE = findTimeframe('1m');
/** The free Twelve Data plan has 800 requests a day, and the charts need some of them too */
const TWELVE_GAP = 180;
const TWELVE_EVERY = 300;
const RETRY = 30;
/** How long candles of the chart are used to place a sloped line before they are read again */
const SCALE_AGE = 12 * 3600;
const PAGES = 12; // of 1000 candles, to catch up after a long time without a connection
const PAGE = 1000;
/** A phone's clock can be a little ahead, so the newest candle only counts as finished some time after its end */
const CLOCK_SLACK = 60;

export interface CheckerDeps {
  now: () => number; // UTC seconds
  load: (market: Market, timeframe: Timeframe, since?: number) => Promise<Candle[]>;
  readAlerts: () => PriceAlert[];
  readProgress: () => ProgressMap;
  saveProgress: (progress: ProgressMap) => void;
  drawingOf: (alert: LineAlert) => Drawing | undefined;
  recipeOf: (alert: SignalAlert) => Recipe | undefined;
  /** The candles at which the indicator gave a signal */
  signalsOf: (recipe: Recipe, candles: Candle[], market: Market, timeframe: Timeframe) => Promise<Record<Side, number[]>>;
  /** Its drawing or indicator is gone */
  isBroken: (alert: PriceAlert) => boolean;
  isLog: () => boolean;
  onHit: (alert: PriceAlert, hit: Hit, count: number) => void;
}

interface Job { key: string; source: Source; market: Market; timeframe: Timeframe; lines: LineAlert[]; signals: SignalAlert[] }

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
  const failures = new Map<Source, string>();
  let twelveAt = 0;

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

    let candles: Candle[] = [];
    let from = Math.min(...starts);
    for (let page = 0; page < PAGES; page++) {
      const fresh = await deps.load(market, MINUTE, from);
      candles = mergeCandles(candles, fresh);
      if (fresh.length !== PAGE) break;
      from = fresh[fresh.length - 1].time;
    }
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
    const candles = mergeCandles(known ?? [], await deps.load(market, timeframe, known?.at(-1)?.time)).slice(-3 * PAGE);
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

  const jobsOf = (alerts: PriceAlert[]): Job[] => {
    const jobs = new Map<string, Job>();
    alerts.forEach(alert => {
      const market = findMarket(alert.marketId);
      const timeframe = alert.kind === 'line' ? MINUTE : findTimeframe(alert.timeframeId);
      const key = `${alert.kind}-${market.id}-${timeframe.id}`;
      const job = jobs.get(key) ?? { key, source: market.source, market, timeframe, lines: [], signals: [] };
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
    if (job.lines.length > 0) return soonest;
    const last = histories.get(`${job.market.id}-${job.timeframe.id}`)?.at(-1);
    // The newest candle is unfinished, and the one after it shows that it has closed
    return last ? Math.max(soonest, last.time + job.timeframe.seconds + 1) : soonest;
  };

  const run = async (job: Job) => {
    try {
      if (job.lines.length > 0) await checkLines(job.market, job.lines);
      else await checkSignals(job.market, job.timeframe, job.signals);
      failures.delete(job.source);
      nextAt.set(job.key, nextTime(job));
    } catch (e) {
      if (!(e instanceof PriceError)) console.error('Could not check price alerts', e);
      failures.set(job.source, e instanceof PriceError ? e.message : 'Something went wrong while checking your alerts.');
      nextAt.set(job.key, deps.now() + (job.source === 'twelvedata' ? TWELVE_EVERY : RETRY));
    }
  };

  return {
    /** One round. Gives the number of alerts being watched, and what is wrong, if anything. */
    check: async (): Promise<{ watching: number; problem: string | null }> => {
      const listWatched = () => {
        const all = deps.readProgress();
        return deps.readAlerts().filter(a => isWatching(a, all) && !deps.isBroken(a));
      };
      const jobs = jobsOf(listWatched());
      [...failures.keys()].filter(source => !jobs.some(j => j.source === source)).forEach(source => failures.delete(source));
      const now = deps.now();
      const due = jobs.filter(j => (nextAt.get(j.key) ?? 0) <= now);
      await Promise.all(due.filter(j => j.source === 'binance').map(run));

      const limited = due.filter(j => j.source === 'twelvedata' && !isResting(j.market, now)).sort((a, b) => (nextAt.get(a.key) ?? 0) - (nextAt.get(b.key) ?? 0));
      if (limited.length > 0 && now - twelveAt >= TWELVE_GAP) {
        twelveAt = now;
        await run(limited[0]);
      }
      return { watching: listWatched().length, problem: failures.values().next().value ?? null };
    },
  };
};
