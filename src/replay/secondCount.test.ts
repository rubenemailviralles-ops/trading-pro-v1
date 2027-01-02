// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { clockIn } from './clock';
import type { Candle } from './engine';
import type { Rule } from './recipe';
import { findSignals } from './recipe';
import { DEFAULT_SETUP, Part, runStrategy, SESSIONS, StrategySetup, StrategySignals } from './strategy';

/**
 * The same trading worked out a second time, in another way: with units bought and dollars paid, where the app counts in
 * shares of a trade and multiples of its risk. Nothing here is shared with the app, so a mistake has to be made twice to
 * go unseen.
 */
const countAgain = (s: StrategySetup, candles: Candle[], signals: StrategySignals, digits: number) => {
  const fee = s.costPct / 100;
  const book: { opened: number; closed: number; money: number; balance: number; units: number; fills: { price: number; units: number }[] }[] = [];
  let cash = s.balance;
  let top = cash;
  let worst = 0;
  const dip = (worth: number) => { worst = Math.max(worst, (top - worth) / top); };
  const endings: ('win' | 'loss')[] = [];
  const balances: number[] = []; // before each of those
  const perDay: Record<string, number> = {};
  let t: null | { way: 1 | -1; at: number; from: number; stop: number; first: number; goal: number | null; units: number; left: number; risk: number; todo: { part: Part; index: number }[]; fills: { price: number; units: number }[] } = null;

  const earned = (trade: NonNullable<typeof t>, rest: number) => {
    const all = [...trade.fills, ...(trade.left > 1e-12 ? [{ price: rest, units: trade.left }] : [])];
    return all.reduce((sum, f) => sum + trade.way * (f.price - trade.from) * f.units - f.price * f.units * fee, 0) - trade.from * trade.units * fee;
  };
  const finish = (price: number, when: number) => {
    const trade = t!;
    const money = Math.max(-cash, earned(trade, price));
    const isBackAtEntry = trade.fills.length === 0 && trade.stop === trade.from && price === trade.stop;
    if (!isBackAtEntry) { endings.push(money > 0 ? 'win' : 'loss'); balances.push(cash); }
    cash += money;
    dip(cash);
    top = Math.max(top, cash);
    book.push({ opened: trade.at, closed: when, money, balance: cash, units: trade.units, fills: [...trade.fills, ...(trade.left > 1e-12 ? [{ price, units: trade.left }] : [])] });
    t = null;
  };
  const sizeOfNext = () => {
    const base = (from: number) => (from * s.riskPct) / 100;
    if (!s.sizing) return Math.min(cash, base(s.isRiskFixed ? s.balance : cash));
    let inRow = 0;
    while (inRow < endings.length && endings[endings.length - 1 - inRow] === s.sizing.after) inRow++;
    let steps = Math.floor(inRow / s.sizing.count);
    if (s.sizing.steps !== null) steps = Math.min(steps, s.sizing.steps);
    const isGrowing = s.sizing.after === 'loss' && s.sizing.kind === 'times' && s.sizing.by > 1 && inRow > 0;
    const start = s.isRiskFixed ? s.balance : isGrowing ? balances[balances.length - inRow] : cash;
    if (s.sizing.kind === 'add') return Math.min(cash, (start * Math.max(s.riskPct / 10, s.riskPct + s.sizing.by * steps)) / 100);
    let risk = base(start);
    for (let k = 0; k < steps; k++) risk *= s.sizing.by;
    return Math.min(cash, risk);
  };

  for (let i = 1; i < candles.length && cash > 0; i++) {
    const c = candles[i];
    const [wantsLong, wantsShort] = [signals.buys.includes(i - 1), signals.sells.includes(i - 1)];
    const way = wantsLong && !wantsShort ? 1 : wantsShort && !wantsLong ? -1 : 0;
    if (t) {
      const isOver = (s.exitsOnOpposite && way === -t.way) || (t.way === 1 ? signals.closeBuys : signals.closeSells)?.includes(i - 1) || (s.maxCandles !== null && (c.time - t.at) / 3600 >= s.maxCandles);
      if (isOver) finish(c.open, c.time);
    }
    const local = s.hours ? clockIn(s.hours.zone, c.time) : clockIn('UTC', c.time);
    const midnight = String(c.time - local.minute * 60);
    const isInHours = (!s.hours || (local.minute >= s.hours.from && local.minute < s.hours.to)) && !s.daysOff.includes(local.day);
    const isWanted = s.side === 'both' || (s.side === 'buy') === (way === 1);
    if (!t && way !== 0 && isInHours && isWanted && (s.maxPerDay === null || (perDay[midnight] ?? 0) < s.maxPerDay)) {
      const back = candles.slice(Math.max(0, i - (s.stopKind === 'swing' ? s.stopSize : 14)), i);
      const stop = s.stopKind === 'percent' ? c.open * (1 - (way * s.stopSize) / 100)
        : s.stopKind === 'pips' ? c.open - way * s.stopSize
        : s.stopKind === 'swing' ? (way === 1 ? Math.min(...back.map(b => b.low)) : Math.max(...back.map(b => b.high)))
        : c.open - (way * s.stopSize * back.reduce((sum, b) => sum + b.high - b.low, 0)) / back.length;
      const gap = (c.open - stop) * way;
      const risk = sizeOfNext();
      if (gap > 0 && stop > 0 && risk > 0) {
        const goal = s.targetR === null ? null : c.open + way * (s.targetKind === 'R' ? gap * s.targetR : s.targetKind === 'pips' ? s.targetR : (c.open * s.targetR) / 100);
        t = { way, at: c.time, from: c.open, stop, first: stop, goal, units: risk / gap, left: risk / gap, risk, todo: s.parts.map((part, index) => ({ part, index })), fills: [] };
        perDay[midnight] = (perDay[midnight] ?? 0) + 1;
      }
    }
    if (!t) continue;
    const { way: w, from } = t;
    const [bad, good] = w === 1 ? [c.low, c.high] : [c.high, c.low];
    // Price opens, goes to its worst and then to its best
    if (w * (c.open - t.stop) <= 0) { finish(c.open, c.time + 3600); continue; }
    const isOpenPastGoal = t.goal !== null && w * (c.open - t.goal) >= 0;
    if (!isOpenPastGoal && w * (bad - t.stop) <= 0) { finish(t.stop, c.time + 3600); continue; }
    const gap = Math.abs(from - t.first);
    const stations = t.todo.map(({ part, index }) => ({
      part, price: part.kind === 'R' ? from + w * gap * part.size : part.kind === 'pips' ? from + w * part.size : part.kind === 'percent' ? from * (1 + (w * part.size) / 100) : signals.partLines![index][w === 1 ? 'long' : 'short']![i - 1],
    })).filter(p => w * (p.price - from) > 0).sort((a, b) => w * (a.price - b.price));
    let isDone = false;
    for (const { part, price } of stations) {
      if (w * (good - price) < 0) break;
      const fill = w * (c.open - price) > 0 ? c.open : price;
      if (t.goal !== null && w * (price - (isOpenPastGoal ? c.open : t.goal)) >= 0) break;
      const units = Math.min(t.left, (t.units * part.pct) / 100);
      t.fills.push({ price: fill, units });
      t.left -= units;
      t.todo = t.todo.filter(x => x.part !== part);
      if (t.left < t.units * 0.001) { t.left = 0; finish(fill, c.time + 3600); isDone = true; break; }
    }
    if (isDone || !t) continue;
    if (t.goal !== null && w * (good - t.goal) >= 0) { finish(isOpenPastGoal ? c.open : t.goal, c.time + 3600); continue; }
    dip(cash + Math.max(-cash, earned(t, bad)));
    // Only what the finished candle showed can move the stop
    if (s.trailR !== null) { const trail = Number((good - w * gap * s.trailR).toFixed(digits)); if (w * (trail - t.stop) > 0) t.stop = trail; }
    const isEven = (s.isEvenAfterPart && t.fills.length > 0) || (s.breakEvenR !== null && w * (good - from) >= gap * s.breakEvenR - 1e-12);
    if (s.isStopToSignals && signals.buys.includes(i) !== signals.sells.includes(i) && signals.buys.includes(i) === (w === 1) && w * (c.close - bad) > 0) t.stop = w === 1 ? Math.max(t.stop, bad) : Math.min(t.stop, bad);
    if (isEven && w * (from - t.stop) > 0) t.stop = from;
  }
  if (t) finish(candles[candles.length - 1].close, candles[candles.length - 1].time + 3600);
  return { book, cash, worst: worst * 100 };
};

/** Numbers that look random and are the same on every run */
const dice = (seed: number) => { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

const market = (roll: () => number, count: number): Candle[] => {
  let price = 1000;
  return Array.from({ length: count }, (_, i) => {
    const open = roll() < 0.1 ? price + (roll() - 0.5) * 40 : price; // some open with a gap
    const close = open + (roll() - 0.5) * 30;
    const [high, low] = [Math.max(open, close) + roll() * 12, Math.min(open, close) - roll() * 12];
    price = close < 200 ? 1000 : close;
    return { time: i * 3600, open, high, low, close, volume: 1 };
  });
};

const randomSetup = (roll: () => number): StrategySetup => {
  const maybe = <T,>(chance: number, value: () => T): T | null => (roll() < chance ? value() : null);
  const pick = <T,>(...from: T[]): T => from[Math.floor(roll() * from.length)];
  const size = (kind: string) => (kind === 'R' ? 0.3 + roll() * 3 : kind === 'pips' ? 5 + roll() * 60 : 0.3 + roll() * 5);
  const stopKind = pick('range', 'percent', 'pips', 'swing') as StrategySetup['stopKind'];
  const targetKind = pick('R', 'percent', 'pips') as StrategySetup['targetKind'];
  const parts = Array.from({ length: roll() < 0.4 ? 0 : 1 + Math.floor(roll() * 4) }, (): Part => {
    const kind = pick('R', 'R', 'percent', 'pips', 'line');
    const pct = pick(10, 20, 25, 30, 50, 70);
    return kind === 'line' ? { kind, pct, ref: 'x' } : { kind: kind as 'R', pct, size: size(kind) };
  });
  return {
    ...DEFAULT_SETUP, marketId: 'btc', side: pick('both', 'both', 'buy', 'sell'), stopKind, stopSize: stopKind === 'swing' ? 1 + Math.floor(roll() * 12) : stopKind === 'pips' ? 5 + roll() * 40 : 0.5 + roll() * 3,
    targetKind, targetR: maybe(0.7, () => size(targetKind)), parts, isEvenAfterPart: roll() < 0.4, breakEvenR: maybe(0.3, () => 0.3 + roll() * 2), trailR: maybe(0.3, () => 0.4 + roll() * 2), isStopToSignals: roll() < 0.3,
    exitsOnOpposite: roll() < 0.5, maxCandles: maybe(0.3, () => 1 + Math.floor(roll() * 30)), maxPerDay: maybe(0.3, () => 1 + Math.floor(roll() * 3)),
    hours: maybe(0.3, () => pick(...SESSIONS)), daysOff: roll() < 0.2 ? [0, 5] : [], costPct: pick(0, 0.02, 0.1), riskPct: pick(0.5, 1, 2, 10), isRiskFixed: roll() < 0.25, balance: 10_000,
    sizing: maybe(0.4, () => { const kind = pick('times', 'add'); return { after: pick('loss', 'win') as 'loss', kind: kind as 'times', count: pick(1, 1, 2, 3), by: kind === 'times' ? pick(0.5, 1.5, 2) : pick(-0.25, 0.5, 1), steps: maybe(0.5, () => pick(1, 2, 4)) }; }),
  };
};

describe('a second count of the same trades', () => {
  it('ends with the same money, on 600 random strategies', () => {
    let trades = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const roll = dice(seed);
      const candles = market(roll, 400);
      const setup = randomSetup(roll);
      const some = (chance: number) => candles.flatMap((_, i) => (roll() < chance ? [i] : []));
      const lines = setup.parts.map(p => (p.kind === 'line' ? { long: candles.map(c => c.close + 5 + roll() * 20), short: candles.map(c => c.close - 5 - roll() * 20) } : {}));
      const signals: StrategySignals = { buys: some(0.08), sells: some(0.08), closeBuys: roll() < 0.3 ? some(0.05) : [], closeSells: roll() < 0.3 ? some(0.05) : [], partLines: lines };
      const result = runStrategy(setup, candles, signals, 0, { seconds: 3600 }, 2);
      const again = countAgain(setup, candles, signals, 2);
      const about = `strategy ${seed}: ${JSON.stringify(setup)}`;
      expect(result.trades.map(t => [t.position.openedAt, t.exit.time]), about).toEqual(again.book.map(t => [t.opened, t.closed]));
      result.trades.forEach((t, i) => {
        expect(t.money, `${about}, trade ${i}`).toBeCloseTo(again.book[i].money, 4);
        // No more is closed than was opened
        const share = (t.parts ?? []).reduce((sum, p) => sum + p.share, 0);
        expect(share, about).toBeLessThan(1);
        expect(again.book[i].fills.reduce((sum, f) => sum + f.units, 0) / again.book[i].units, about).toBeCloseTo(1, 6);
      });
      expect(result.endBalance, about).toBeCloseTo(again.cash, 3);
      expect(result.drawdownPct, about).toBeCloseTo(again.worst, 4);
      trades += result.trades.length;
    }
    expect(trades).toBeGreaterThan(10_000);
  });

  it('makes the same money of sells as of buys when prices are turned over', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const roll = dice(seed * 7);
      const candles = market(roll, 300);
      const turned = candles.map(c => ({ ...c, open: 4000 - c.open, high: 4000 - c.low, low: 4000 - c.high, close: 4000 - c.close }));
      // Percentages and fees are not the same at another price
      const setup = { ...randomSetup(roll), costPct: 0, side: 'both' as const, trailR: null, stopKind: 'range' as const, targetKind: 'R' as const, parts: [{ kind: 'R' as const, size: 1, pct: 30 }, { kind: 'pips' as const, size: 40, pct: 30 }] };
      const [buys, sells] = [0.06, 0.06].map(chance => candles.flatMap((_, i) => (roll() < chance ? [i] : [])));
      const one = runStrategy(setup, candles, { buys, sells }, 0, { seconds: 3600 }, 2);
      const other = runStrategy(setup, turned, { buys: sells, sells: buys }, 0, { seconds: 3600 }, 2);
      expect(other.trades.length).toBe(one.trades.length);
      expect(other.endBalance).toBeCloseTo(one.endBalance, 4);
    }
  });

  it('knows nothing of later candles', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const roll = dice(seed * 13);
      const candles = market(roll, 300);
      const setup = { ...randomSetup(roll), parts: [{ kind: 'R' as const, size: 1, pct: 40 }] };
      const [buys, sells] = [0.06, 0.06].map(chance => candles.flatMap((_, i) => (roll() < chance ? [i] : [])));
      const all = runStrategy(setup, candles, { buys, sells }, 0, { seconds: 3600 }, 2);
      const cut = 200;
      const early = runStrategy(setup, candles.slice(0, cut), { buys: buys.filter(i => i < cut), sells: sells.filter(i => i < cut) }, 0, { seconds: 3600 }, 2);
      const done = (r: typeof all) => r.trades.filter(t => t.exit.time < cut * 3600 && t.reason !== 'end').map(t => [t.position.openedAt, t.exit.time, t.money]);
      expect(done(early)).toEqual(done(all).slice(0, done(early).length));
      expect(done(all).filter(([, closed]) => closed < (cut - 1) * 3600).length).toBeLessThanOrEqual(done(early).length);
    }
  });

  it('finds the candles of rules the slow way as well', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const roll = dice(seed * 31);
      const count = 120;
      const values = Object.fromEntries(['a', 'b', 'c'].map(name => { let v = roll() * 10; return [name, Array.from({ length: count }, (_, i) => (i < 5 ? NaN : Math.round((v += (roll() - 0.5) * 4))))]; }));
      const tests = ['above', 'below', 'crosses-above', 'crosses-below'] as const;
      const rules = Array.from({ length: 1 + Math.floor(roll() * 4) }, (_, n): Rule => ({
        left: 'abc'[Math.floor(roll() * 3)], test: tests[Math.floor(roll() * 4)], right: roll() < 0.4 ? Math.round(roll() * 10) : 'abc'[Math.floor(roll() * 3)],
        ...(n > 0 && roll() < 0.3 ? { or: true } : {}), ...(roll() < 0.3 ? { within: 1 + Math.floor(roll() * 6) } : {}),
      }));
      const at = (ref: Rule['right'], i: number) => (typeof ref === 'number' ? ref : values[ref][i]);
      const isTrueAt = (r: Rule, i: number): boolean => {
        const gap = at(r.left, i) - at(r.right, i);
        if (Number.isNaN(gap)) return false;
        const isUp = r.test.endsWith('above');
        if (!r.test.startsWith('crosses')) return isUp ? gap > 0 : gap < 0;
        if (isUp ? gap <= 0 : gap >= 0) return false;
        // As on TradingView, a line that only touched the other counts as not past it yet
        const before = at(r.left, i - 1) - at(r.right, i - 1);
        return isUp ? before <= 0 : before >= 0;
      };
      const groups: Rule[][] = [];
      rules.forEach(r => { if (r.or || groups.length === 0) groups.push([r]); else groups[groups.length - 1].push(r); });
      const holds = (set: Rule[], i: number) => set.every(r => Array.from({ length: (r.within ?? 0) + 1 }, (_, back) => i - back).some(k => k >= 0 && isTrueAt(r, k)));
      const expected = Array.from({ length: count }, (_, i) => i).filter(i => i > 0 && groups.some(set => holds(set, i) && !holds(set, i - 1)));
      expect(findSignals(rules, values, count), JSON.stringify(rules)).toEqual(expected);
    }
  });
});
