import { averageRange, type Candle, type Position } from '../replay/engine';
import { StrategyResult, StrategySetup, StrategyTrade, summarise } from '../replay/strategy';
import type { CodeTrade } from './types';

const USUAL_RISK = 2; // average candles

/** The parts of a trade that was closed in steps */
const legsOf = (trades: CodeTrade[]): CodeTrade[][] => {
  const groups = new Map<string, CodeTrade[]>();
  trades.forEach((t, i) => {
    const isPart = t.size < t.entrySize * (1 - 1e-9);
    const key = isPart ? `${t.entryAt}|${t.isLong}|${t.entry}|${t.entrySize}` : `#${i}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  });
  return [...groups.values()];
};

/**
 * The trades that code made itself, with the money and fees of the test. Its own sizes are in contracts of an account
 * that the app does not know, so each trade risks the share that the user chose, like in every other test.
 */
export const resultOfTrades = (setup: StrategySetup, candles: Candle[], made: CodeTrade[], from: number, seconds: number): StrategyResult => {
  const first = Math.max(1, candles.findIndex(c => c.time >= from));
  const cost = setup.costPct / 100;
  const moment = (at: number, isAtOpen: boolean) => candles[Math.min(at, candles.length - 1)].time + (isAtOpen && at < candles.length ? 0 : seconds);
  const known = legsOf(made).filter(legs => legs[0].entryAt >= first && legs[0].entryAt < candles.length && (setup.side === 'both' || (setup.side === 'buy') === legs[0].isLong))
    .map(legs => ({ legs, last: legs[legs.length - 1] })).sort((a, b) => a.last.exitAt - b.last.exitAt || a.last.entryAt - b.last.entryAt);

  let balance = setup.balance;
  let [peak, drawdown, maxLeverage] = [balance, 0, 0];
  const trades: StrategyTrade[] = [];
  for (const { legs, last } of known) {
    if (balance <= 0) break;
    const { isLong, entry, entryAt, target } = last;
    const side = isLong ? 1 : -1;
    const hasStop = last.stop !== null && side * (entry - last.stop) > entry * 1e-6;
    const risk = hasStop ? side * (entry - last.stop!) : averageRange(candles.slice(Math.max(0, entryAt - 14), entryAt)) * USUAL_RISK;
    if (!(risk > 0)) continue;
    const stop = entry - side * risk;
    const whole = legs.reduce((s, l) => s + l.size, 0);
    const rOf = (price: number) => (side * (price - entry)) / risk;
    const gross = legs.reduce((s, l) => s + (l.size / whole) * rOf(l.exit), 0);
    const costR = legs.reduce((s, l) => s + (l.size / whole) * ((cost * (entry + l.exit)) / risk), 0);
    const r = gross - costR;
    const end = Math.min(last.exitAt, candles.length - 1);
    const isAtOpen = last.isAtOpen && last.exitAt < candles.length;
    const atRisk = balance * (setup.riskPct / 100);
    const worst = candles.slice(entryAt, isAtOpen ? end : end + 1).reduce((w, c) => Math.min(w, rOf(isLong ? c.low : c.high)), 0);
    drawdown = Math.max(drawdown, (peak - (balance + Math.max(Math.min(r, hasStop ? Math.max(worst, -1) : worst), -balance / atRisk) * atRisk)) / peak);
    const money = Math.max(-balance, atRisk * r);
    balance += money;
    peak = Math.max(peak, balance);
    drawdown = Math.max(drawdown, (peak - balance) / peak);
    maxLeverage = Math.max(maxLeverage, ((setup.riskPct / 100) * entry) / risk);
    const moved = hasStop ? last.stops.filter(s => s.at < candles.length) : [];
    const before = legs.slice(0, -1);
    const share = before.reduce((s, l) => s + l.size, 0) / whole;
    const position: Position = { direction: isLong ? 'long' : 'short', entry, initialStop: stop, stop: moved[moved.length - 1]?.price ?? stop, target, trailR: null, openedAt: candles[entryAt].time };
    trades.push({
      position, exit: { price: last.exit, time: moment(last.exitAt, last.isAtOpen), reason: last.why === 'stop' || last.why === 'target' ? last.why : 'manual' }, r, costR, money, balance,
      // The rest of the app knows only these as closed at the opening of a candle
      reason: last.why === 'end' || last.exitAt >= candles.length ? 'end' : last.why === 'rule' && !last.isAtOpen ? 'manual' : last.why,
      stops: [{ time: candles[entryAt].time, price: stop }, ...moved.filter(s => s.price !== stop).map(s => ({ time: candles[s.at].time, price: s.price }))],
      asCoded: { stop: hasStop, target: target !== null },
      ...(before.length > 0 ? { part: { time: moment(before[0].exitAt, before[0].isAtOpen), price: before.reduce((s, l) => s + l.exit * l.size, 0) / (share * whole), r: before.reduce((s, l) => s + rOf(l.exit) * l.size, 0) / (share * whole), share } } : {}),
    });
  }
  return summarise({ trades, balance, drawdown, maxLeverage }, setup, candles, first, seconds);
};
