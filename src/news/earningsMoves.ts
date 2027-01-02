import { useEffect, useState } from 'react';
import type { Candle } from '../replay/engine';
import { findTimeframe, type Market } from '../replay/markets';
import { loadBetween, readPriceKey } from '../replay/prices';
import { dayOfReport, momentOfReport, type Report, sessionOfReport } from './earnings';

const DAY = 86400;
const HOUR = 3600;
export const MOST = 4;

/** How far a share moved on its results, as a part of the price. By report. */
export type Moves = Map<Report, number>;

/** From the last daily close that did not know the results to the first that did. */
export const moveByDay = (candles: Candle[], report: Report): number | null => {
  const session = sessionOfReport(report);
  if (session === null || session === 'during') return null; // it is not clear which day reacted
  const time = dayOfReport(report) * DAY;
  const first = candles.findIndex(c => (session === 'before' ? c.time >= time : c.time > time));
  // A gap of a week is missing prices, not a weekend
  if (first < 1 || candles[first].time - time > 6 * DAY) return null;
  return candles[first].close / candles[first - 1].close - 1;
};

/** Over the day after the results, for prices that never rest. */
export const moveByHour = (candles: Candle[], moment: number): number | null => {
  const before = candles.filter(c => c.time + HOUR <= moment).pop();
  const after = candles.filter(c => c.time + HOUR <= moment + DAY).pop();
  return before && after && after.time + HOUR > moment + DAY - 2 * HOUR ? after.close / before.close - 1 : null;
};

const loaded = new Map<string, Promise<Moves>>();
const load = async (market: Market, reports: Report[]): Promise<Moves> => {
  const moves: Moves = new Map();
  const keep = (report: Report, move: number | null) => { if (move !== null) moves.set(report, move); };
  const since = Date.parse(market.since) / 1000;
  const now = Date.now() / 1000;
  const recent = reports.filter(r => momentOfReport(r) > since + DAY && momentOfReport(r) < now - DAY).slice(-MOST);
  if (recent.length === 0) return moves;
  if (market.source === 'binance') {
    await Promise.all(recent.filter(r => r.length > 10).map(async report => {
      const moment = momentOfReport(report);
      keep(report, moveByHour(await loadBetween(market, findTimeframe('1h'), Math.floor(moment / HOUR - 4) * HOUR, moment + DAY), moment));
    }));
  } else {
    const candles = await loadBetween(market, findTimeframe('1d'), momentOfReport(recent[0]) - 10 * DAY, now);
    recent.forEach(report => keep(report, moveByDay(candles, report)));
  }
  return moves;
};

/** What the last results did to the price. Empty until it is known, and when there are no prices of those days. */
export const useEarningsMoves = (market: Market | undefined, reports: Report[], isWanted: boolean): Moves | null => {
  const [moves, setMoves] = useState<Moves | null>(null);
  const key = market && isWanted && reports.length > 0 && (market.source === 'binance' || readPriceKey()) ? `${market.id} ${reports[reports.length - 1]}` : null;
  useEffect(() => {
    setMoves(null);
    if (!key) return;
    let isGone = false;
    if (!loaded.has(key)) loaded.set(key, load(market!, reports));
    loaded.get(key)!.then(m => { if (!isGone) setMoves(m); }, e => {
      loaded.delete(key); // asked again when the share is opened again
      console.warn('Could not load what earlier results did to the price', e);
    });
    return () => { isGone = true; };
  }, [key]);
  return moves;
};

export const usualMove = (moves: Moves) => [...moves.values()].reduce((sum, m) => sum + Math.abs(m), 0) / moves.size;
