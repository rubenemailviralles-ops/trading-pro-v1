// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readStrategy } from './describe';
import { drawnValues, piecesFor, piecesOf } from './drawn';
import { Candle } from './engine';
import { findMarket, findTimeframe } from './markets';
import { calculateRecipe, emptyRecipe, rulesText } from './recipe';
import { DEFAULT_SETUP, drawnIn, runStrategy, signalsFor } from './strategy';

const M15 = 900;
const START = 1_700_006_400;
const from = (closes: number[]): Candle[] => closes.map((close, i) => { const open = closes[i - 1] ?? close; return { time: START + i * M15, open, close, high: Math.max(open, close) + 0.1, low: Math.min(open, close) - 0.1, volume: 1 }; });
const at = (i: number) => START + i * M15;
const level = (i: number, price: number) => ({ id: 'level', kind: 'horizontal-line', points: [{ time: at(i), price }] });
const fired = (ref: string, candles: Candle[], drawings: unknown[], isAlways = false) => drawnValues(ref, candles, piecesOf(drawings, candles, M15, isAlways)).flatMap((v, i) => (v === 1 ? [i] : []));

describe('trading on drawings', () => {
  // Above 100, back to it, up, and then through it and back under it
  const candles = from([103, 102, 101, 100.05, 101, 102, 101, 99, 98, 99.95, 98, 97]);

  it('sees a bounce, a break and a turn at a level', () => {
    expect(fired('drawn-bounce-up.any', candles, [level(0, 100)])).toEqual([3, 4]);
    expect(fired('drawn-break-down.level', candles, [level(0, 100)])).toEqual([7]);
    expect(fired('drawn-bounce-down.level', candles, [level(0, 100)])).toEqual([9, 10]);
    expect(fired('drawn-break-down.box', candles, [level(0, 100)])).toEqual([]);
  });

  it('does not use a level before it was drawn, unless asked to', () => {
    expect(fired('drawn-bounce-up.any', candles, [level(6, 100)])).toEqual([]);
    expect(fired('drawn-bounce-up.any', candles, [level(6, 100)], true)).toEqual([3, 4]);
  });

  it('knows a box once price has been through it', () => {
    const moves = from([100, 100, 102, 104, 105, 104.5, 103, 104.5, 106]);
    const box = { id: 'b', kind: 'rectangle', points: [{ time: at(1), price: 104 }, { time: at(8), price: 100 }] };
    const [piece] = piecesOf([box], moves, M15);
    expect([piece.from, piece.low(5), piece.high(5)]).toEqual([3, 100, 104]);
    expect(fired('drawn-bounce-up.box', moves, [box])).toEqual([7]);
  });

  it('gives the levels of a Fib, from its second point on', () => {
    const pieces = piecesOf([{ id: 'f', kind: 'fib-retracement', points: [{ time: at(0), price: 100 }, { time: at(4), price: 110 }] }], candles, M15);
    const [golden] = piecesFor(['drawn-touch.fib0.618'], pieces);
    expect(golden.low(5)).toBeCloseTo(103.82);
    expect(golden.from).toBe(4);
  });

  it('never looks ahead', () => {
    const wave = from(Array.from({ length: 400 }, (_, i) => 100 + i * 0.05 + Math.sin(i / 7) * 3 + Math.sin(i / 31) * 2));
    const drawings = [
      { id: 'l', kind: 'trend-line', points: [{ time: at(33), price: wave[33].low }, { time: at(300), price: wave[33].low + 267 * 0.05 }] },
      { id: 'b', kind: 'rectangle', points: [{ time: at(60), price: wave[60].close - 1 }, { time: at(380), price: wave[60].close + 1 }] }, level(90, wave[90].close),
      { id: 'c', kind: 'parallel-channel', points: [{ time: at(20), price: 101 }, { time: at(120), price: 106 }, { time: at(20), price: 105 }] },
    ];
    const refs = ['drawn-bounce-up.any', 'drawn-bounce-down.any', 'drawn-break-up.line', 'drawn-touch.box', 'drawn-over.any', 'drawn-stop.any', 'drawn-stopsell.any'];
    const all = refs.map(ref => drawnValues(ref, wave, piecesOf(drawings, wave, M15)));
    expect(all[0].filter(Boolean).length).toBeGreaterThan(3);
    for (const count of [40, 95, 130, 250, 390]) {
      const early = wave.slice(0, count);
      refs.forEach((ref, k) => expect(drawnValues(ref, early, piecesOf(drawings, early, M15))).toEqual(all[k].slice(0, count)));
    }
  });

  it('opens trades with the stop behind the drawing, for buys and sells', async () => {
    const wave = from(Array.from({ length: 300 }, (_, i) => 100 + Math.sin(i / 8) * 3));
    const drawings = [level(5, 98), { ...level(5, 102), id: 'top' }];
    const recipe = { ...emptyRecipe('Mine'), signals: { buy: [{ left: 'drawn-bounce-up.any', test: 'appears' as const, right: 0 }], sell: [{ left: 'drawn-bounce-down.any', test: 'appears' as const, right: 0 }] } };
    const setup = { ...DEFAULT_SETUP, stopKind: 'line' as const, stopRef: 'drawn-stop.any', exitsOnOpposite: false, timeframeId: '15m' };
    expect(drawnIn(setup, recipe)).toEqual(['drawn-bounce-up.any', 'drawn-bounce-down.any', 'drawn-stop.any']);
    const pieces = piecesOf(drawings, wave, M15);
    const calculated = await calculateRecipe(recipe, wave, M15, {}, async () => null, pieces);
    const { trades } = runStrategy(setup, wave, signalsFor(setup, wave, calculated, pieces), at(20), findTimeframe('15m'), 2);
    const sides = new Set(trades.map(t => t.position.direction));
    expect([...sides].sort()).toEqual(['long', 'short']);
    trades.forEach(({ position: p }) => expect(p.direction === 'long' ? p.initialStop < p.entry : p.initialStop > p.entry).toBe(true));
  });
});

describe('drawings in words', () => {
  const read = (text: string, kinds: Parameters<typeof readStrategy>[3] = []) => {
    const { recipe, setup, untestable, skipped } = readStrategy(text, findMarket('btc'), 'UTC', kinds);
    return [rulesText(recipe, recipe.signals.buy), rulesText(recipe, recipe.signals.sell), setup.stopRef ?? null, [...untestable, ...skipped].join()];
  };
  it.each([
    ['Buy when price bounces from my trendline, sell the opposite. Stop below the trendline, target 2R', [], ['price bounces up from one of your trend lines', 'price turns down at one of your trend lines', 'drawn-stop.line', '']],
    ['Buy when price breaks above the level I drew. Stop 2%', [], ['price breaks above one of your levels', '', null, '']],
    ['Buy at the demand zone when RSI is under 40. Stop below the zone', ['box'], ['price bounces up from one of your boxes and RSI 14 is below 40', '', 'drawn-stop.box', '']],
    ['Buy at the 0.618 fib. Stop 1%', ['fib'], ['price bounces up from your Fib 0.618', '', null, '']],
    // Nothing of the kind was drawn
    ['Buy at the demand zone. Stop 1%', [], ['', '', null, 'supply and demand zones']],
  ] as const)('%s', (text, kinds, expected) => { expect(read(text, [...kinds])).toEqual(expected); });
});
