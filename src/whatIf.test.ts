// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { checkLiveTrades, checkSystems } from './checkData';
import { Candle } from './replay/engine';
import { asLiveTrade, lossQueue, scoreAgain, timeframeOf, whyNotReplayed } from './tradeAgain';
import { LiveTrade } from './types';
import { applyToLog, compareOutcomes, PriceRule } from './whatIf';
import { replayTrade } from './whatIfPrices';

const trade = (id: string, r: number, time: string, change: Partial<LiveTrade> = {}): LiveTrade => ({
  id, systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, stopLoss: 90, exitPrice: 100 + r * 10,
  status: r > 0 ? 'won' : r < 0 ? 'lost' : 'breakeven', rMultiple: r, notes: '', date: '2026-03-02', time, duration: 10, ...change,
});
const resultOf = (trades: LiveTrade[], rule: Parameters<typeof applyToLog>[1]) => [...applyToLog(trades, rule).values()].map(o => ('r' in o ? o.r : o.problem));

beforeEach(() => localStorage.clear());

it('stops for the day once the losses are known, and starts again the next day', () => {
  const day = [trade('a', -1, '08:00'), trade('b', -1, '09:00', { duration: 120 }), trade('c', 2, '10:00'), trade('d', 3, '11:00'), trade('e', -1, '12:00'), trade('f', 1, '08:00', { date: '2026-03-03' })];
  // Trade c was opened while b was still running, so the second loss had not happened yet
  expect(resultOf(day, { kind: 'losses', count: 2 })).toEqual([-1, -1, 2, null, null, 1]);
  expect(resultOf(day, { kind: 'most', count: 1 })).toEqual([-1, null, null, null, null, 1]);
  expect(resultOf([trade('a', -1, '', { date: '' })], { kind: 'losses', count: 1 })).toEqual(['date']);
  // Without times, the order of the log counts
  expect(resultOf([trade('a', -1, ''), trade('b', 1, '')], { kind: 'losses', count: 1 })).toEqual([-1, null]);
});

it('counts a loss on the day it closed', () => {
  const night = [trade('a', -1, '23:00', { duration: 120 }), trade('b', 1, '23:30'), trade('c', 1, '09:00', { date: '2026-03-03' })];
  expect(resultOf(night, { kind: 'losses', count: 1 })).toEqual([-1, 1, null]);
});

it('leaves out trades and compares both sides', () => {
  const trades = [trade('a', -1, '08:00', { tags: ['News'] }), trade('b', 2, '09:00'), trade('c', -1, '10:00', { tags: ['News'] })];
  const { was, now, changes, problems } = compareOutcomes(trades, applyToLog(trades, { kind: 'leave', by: 'tag', label: 'News' }));
  expect(was).toMatchObject({ totalR: 0, trades: 3, worstFall: 1, curve: [0, -1, 1, 0] });
  expect(now).toMatchObject({ totalR: 2, trades: 1, winRate: 100, worstFall: 0, curve: [0, 0, 2, 2] });
  expect(changes.map(c => c.now)).toEqual([null, null]);
  expect(problems).toEqual({});
});

const OPENED = Date.parse('2026-03-02T08:00:00Z') / 1000;
/** Prices for each minute from the entry on. They stay at the last one. */
const along = (...closes: number[]) => vi.fn(async (_m: unknown, size: { seconds: number }, from: number, to: number): Promise<Candle[]> => {
  const at = (t: number) => closes[Math.min(closes.length - 1, Math.max(0, Math.floor((t - OPENED) / 60)))];
  const list: Candle[] = [];
  for (let time = from; time < Math.min(to, OPENED + 30 * 86_400); time += size.seconds) {
    const [open, close] = [at(time - 60), at(time + size.seconds - 60)];
    list.push({ time, open, close, high: Math.max(open, close), low: Math.min(open, close), volume: 0 });
  }
  return list;
});
const now = OPENED + 20 * 86_400;
const run = (t: LiveTrade, rule: PriceRule, ...closes: number[]) => replayTrade(t, rule, along(...closes) as never, now);

it('holds to the target or the stop', async () => {
  const early = trade('a', 0.5, '08:00', { takeProfit: 120, duration: 2 });
  expect(await run(early, { kind: 'hold', targetR: null }, 100, 102, 105, 112, 121)).toEqual({ r: 2 });
  expect(await run(early, { kind: 'hold', targetR: 1 }, 100, 102, 105, 112, 121)).toEqual({ r: 1 });
  expect(await run(early, { kind: 'hold', targetR: null }, 100, 102, 105, 95, 89)).toMatchObject({ r: -1 });
  expect(await run(early, { kind: 'hold', targetR: null }, 100, 102, 105, 106)).toEqual({ r: 0.6, isOpen: true });
  expect(await run({ ...early, takeProfit: undefined }, { kind: 'hold', targetR: null }, 100)).toEqual({ problem: 'target' });
});

it('trusts the log when the trade was stopped out at prices that this market just missed', async () => {
  const stopped = trade('a', -1, '08:00', { takeProfit: 120, duration: 3 });
  expect(await run(stopped, { kind: 'hold', targetR: null }, 100, 95, 90.1, 90.1, 100, 130)).toEqual({ r: -1 });
});

it('moves the stop to the entry, and keeps the real exit if it is not reached', async () => {
  const lost = trade('a', -1, '08:00', { duration: 6 });
  expect(await run(lost, { kind: 'entry', afterR: 1 }, 100, 105, 111, 104, 99, 95, 89)).toEqual({ r: 0 });
  expect(await run(lost, { kind: 'entry', afterR: 2 }, 100, 105, 111, 104, 99, 95, 89)).toEqual({ r: -1 });
  expect(await run({ ...lost, duration: undefined }, { kind: 'entry', afterR: 1 }, 100)).toEqual({ problem: 'duration' });
});

it('trails the stop, and takes the fees of the broker off', async () => {
  const won = trade('a', 0.9, '08:00', { exitPrice: 110, duration: 2, broker: { key: 'k', name: 'Bybit' } });
  expect(await run(won, { kind: 'trail', byR: 1 }, 100, 110, 120, 130, 125, 119)).toEqual({ r: 1.9 });
});

it('follows a short trade, and prices that are a little different', async () => {
  const short = trade('a', -1, '08:00', { direction: 'short', entryPrice: 100.1, stopLoss: 110.1, exitPrice: 110.1, duration: 600, takeProfit: 80.1 });
  expect(await run(short, { kind: 'hold', targetR: null }, 100, 95, 80)).toEqual({ r: 2 });
  expect(await run({ ...short, entryPrice: 104 }, { kind: 'hold', targetR: 1 }, 100)).toEqual({ problem: 'mismatch' });
  expect(await run({ ...short, stopLoss: undefined }, { kind: 'hold', targetR: 1 }, 100)).toEqual({ problem: 'details' });
  expect(await run({ ...short, pair: 'GBP/JPY' }, { kind: 'hold', targetR: 1 }, 100)).toEqual({ problem: 'prices' }); // needs a key
});

it('follows a long trade with few requests', async () => {
  const load = along(100, 101);
  await replayTrade(trade('a', 1, '08:00'), { kind: 'hold', targetR: 3 }, load as never, now);
  expect(load.mock.calls.length).toBeLessThan(6);
  const spans = load.mock.calls.map(([, , from, to]) => [from, to]);
  spans.slice(1).forEach(([from], i) => expect(from).toBe(spans[i][1]));
});

it('offers the losses that have prices, new ones first', () => {
  const again = { r: null, at: 1 };
  const trades = [trade('done', -1, '08:00', { again }), trade('won', 1, '08:00'), trade('new', -1, '08:00'), trade('odd', -1, '08:00', { pair: 'ABC/XYZ' }), trade('timeless', -1, '')];
  expect(lossQueue(trades).map(t => t.id)).toEqual(['new', 'done']);
  expect(whyNotReplayed(trades[3])).toContain('no prices for ABC/XYZ');
  expect(whyNotReplayed(trades[4])).toContain('date and a time');
  expect(scoreAgain([{ then: -1, again }, { then: -1, again: { r: 2, at: 1 } }, { then: -1, again: { r: -1, at: 1 } }])).toEqual({ done: 3, skipped: 1, better: 1, gainedR: 4 });
});

it('opens a trade on the candles it was taken on', () => {
  expect(timeframeOf(trade('a', -1, '08:00', { notes: 'Chart replay, 1h chart. Closed at the stop.' })).id).toBe('1h');
  expect(timeframeOf(trade('a', -1, '08:00', { duration: 200 })).id).toBe('30m');
  expect(timeframeOf(trade('a', -1, '08:00', { duration: 1 })).id).toBe('5m');
});

it('keeps the second try when data is read back', () => {
  const saved = [trade('a', -1, '08:00', { again: { r: 2, at: 5 } }), trade('b', -1, '08:00', { again: 'x' as never })];
  expect(checkLiveTrades(saved).map(t => t.again)).toEqual([{ r: 2, at: 5 }, undefined]);
  const backtest = { id: 'b', tradeNumber: 1, outcome: 'loss' as const, rMultiple: -1, notes: '', again: { r: null, at: 5 } };
  const system = { id: 's', name: 'S', description: '', notes: '', images: [], createdAt: '2026-01-01', backtests: [backtest] };
  expect(asLiveTrade(checkSystems([system])[0].backtests[0])).toMatchObject({ status: 'lost', rMultiple: -1, again: { r: null, at: 5 } });
});
