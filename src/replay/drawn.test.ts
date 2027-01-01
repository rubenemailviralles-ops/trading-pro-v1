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
    ['Buy at the demand zone. Stop 1%', [], ['price comes back to a demand zone', '', null, '']],
  ] as const)('%s', (text, kinds, expected) => { expect(read(text, [...kinds])).toEqual(expected); });
});

describe('trading on pitchforks, patterns and freehand drawings', () => {
  const shape = (kind: string, points: [number, number][], more = {}) => ({ id: kind, kind, points: points.map(([i, price]) => ({ time: at(i), price })), ...more });
  const flat = from(Array.from({ length: 60 }, () => 100));
  const lines = (d: unknown, i: number) => piecesOf([d], flat, M15).map(p => Number(p.low(i).toFixed(4)));

  it('follows the lines of a pitchfork from its third point on', () => {
    const fork = shape('pitchfork', [[0, 100], [10, 110], [10, 90]]);
    expect(lines(fork, 30)).toEqual([100, 95, 105, 90, 110]);
    expect(piecesOf([fork], flat, M15).every(p => p.from === 10)).toBe(true);
    // Steeper when it starts halfway up the first move
    expect(lines(shape('schiff-pitchfork', [[0, 90], [10, 110], [10, 110]], { style: { levels: [] } }), 20)).toEqual([120]);
    expect(lines(shape('pitchfan', [[0, 100], [10, 110], [10, 90]]), 20)).toEqual([100, 90, 110, 80, 120]);
  });

  it('trades a break of the neckline once the right shoulder is there', () => {
    const closes = [100, 105, 100, 110, 100, 105, 102, 99, 98];
    const pattern = shape('head-and-shoulders', [[0, 95], [1, 105], [2, 100], [3, 110], [4, 100], [5, 105], [8, 96]]);
    expect(fired('drawn-break-down.pattern', from(closes), [pattern])).toEqual([7]);
  });

  it('gives the sides of a triangle until they meet', () => {
    const [top, bottom] = piecesOf([shape('triangle-pattern', [[0, 110], [5, 91], [10, 106], [15, 95]])], flat, M15);
    expect([top.low(10), bottom.low(15), top.from]).toEqual([106, 95, 15]);
    expect(top.until).toBeCloseTo(26.25);
  });

  it('trades the turn at the end of a pattern after a candle has shown it', () => {
    const closes = [100, 110, 104, 108, 98, 97.9, 99, 101, 103];
    const pattern = shape('abcd-pattern', [[1, 110.1], [2, 103.9], [3, 108.1], [4, 97.9]]);
    expect(fired('drawn-bounce-up.pattern', from(closes), [pattern])).toEqual([6]); // not turned yet, but it came back to the point and bounced
    expect(fired('drawn-bounce-up.pattern', from([100, 110, 104, 108, 98, 98.5, 109, 110]), [pattern])).toEqual([5, 6]);
    expect(fired('drawn-bounce-down.pattern', from([100, 110, 104, 108, 98, 98.5, 109, 110]), [pattern])).toEqual([]);
  });

  it('reads a stroke as the line that it follows, or as the zone that it fills', () => {
    const stroke = shape('brush', Array.from({ length: 11 }, (_, i): [number, number] => [i, 100 + i + (i % 2 ? 0.02 : -0.02)]));
    const [line] = piecesOf([stroke], flat, M15);
    expect(line.low(20)).toBeCloseTo(120, 1);
    const scribble = shape('highlighter', [[0, 100], [3, 105], [6, 100], [9, 105], [12, 100], [15, 105]]);
    const [zone] = piecesOf([scribble], flat, M15);
    expect([zone.low(20), zone.high(20)]).toEqual([100, 105]);
    const loop = shape('polyline', [[0, 100], [5, 104], [9, 99], [0, 100]]);
    expect(piecesOf([loop], flat, M15).map(p => [p.low(20), p.high(20)])).toEqual([[99, 104]]);
    expect(lines(shape('path', [[0, 100], [5, 110], [10, 105]]), 20)).toEqual([95]);
  });

  it('knows the other shapes', () => {
    const ellipse = piecesOf([shape('ellipse', [[0, 100], [10, 100], [5, 103]])], flat, M15)[0];
    expect([ellipse.low(0), ellipse.high(0)]).toEqual([97, 103]);
    expect(lines(shape('flat-top-bottom', [[0, 90], [10, 95], [10, 110]]), 20)).toEqual([100, 110]);
    expect(lines(shape('trend-based-fib-extension', [[0, 100], [5, 110], [8, 104]], { style: { levels: [{ coeff: 1 }, { coeff: 1.618 }] } }), 20)).toEqual([114, 120.18]);
    expect(lines(shape('anchored-vwap', [[5, 100]]), 20)).toEqual([100]);
    expect(piecesOf([shape('table', [[0, 1], [5, 2]])], flat, M15)).toEqual([]);
  });

  it('never looks ahead', () => {
    const wave = from(Array.from({ length: 300 }, (_, i) => 100 + Math.sin(i / 7) * 3 + Math.sin(i / 31) * 2));
    const spot = (i: number, k: 'low' | 'high' | 'close' = 'close'): [number, number] => [i, wave[i][k]];
    const drawings = [
      shape('pitchfork', [spot(10), spot(33, 'low'), spot(55, 'high')]), shape('head-and-shoulders', [10, 20, 30, 40, 50, 60, 70].map(i => spot(i))), shape('triangle-pattern', [20, 40, 60, 75].map(i => spot(i))),
      shape('abcd-pattern', [spot(30), spot(50), spot(70), spot(78, 'low')]), shape('brush', [20, 21, 22, 23, 24, 30, 40].map(i => spot(i))), shape('circle', [spot(50), [60, wave[50].close + 2]]),
      shape('regression-trend', [spot(20), spot(90)]), shape('anchored-vwap', [spot(15)]), shape('gann-fan', [spot(10), spot(30)]),
    ];
    const refs = ['drawn-bounce-up.any', 'drawn-bounce-down.any', 'drawn-break-up.fork', 'drawn-touch.pattern', 'drawn-over.freehand', 'drawn-stop.any'];
    const all = refs.map(ref => drawnValues(ref, wave, piecesOf(drawings, wave, M15)));
    expect(all[0].filter(Boolean).length).toBeGreaterThan(3);
    for (const count of [30, 62, 80, 84, 120, 290]) {
      const early = wave.slice(0, count);
      refs.forEach((ref, k) => expect(drawnValues(ref, early, piecesOf(drawings, early, M15))).toEqual(all[k].slice(0, count)));
    }
  });

  it('reads them in words', () => {
    const read = (text: string) => readStrategy(text, findMarket('btc'), 'UTC', ['fork', 'pattern', 'freehand', 'line']).recipe.signals;
    expect(read('buy when price bounces from my pitchfork').buy[0].left).toBe('drawn-bounce-up.fork');
    expect(read('sell when price breaks below the neckline').sell[0].left).toBe('drawn-break-down.pattern');
    expect(read('sell when price breaks my head and shoulders').sell[0].left).toBe('drawn-break-down.pattern');
    expect(read('sell when price breaks below my pichfork').sell[0].left).toBe('drawn-break-down.fork');
    expect(read('buy when price breaks above my brush stroke').buy[0].left).toBe('drawn-break-up.freehand');
    expect(read('buy when price breaks above my triangle, stop below my triangle').buy.map(r => r.left)).toEqual(['drawn-break-up.pattern']);
    expect(read('buy when price touches my trendline').buy[0].left).toBe('drawn-touch.line');
  });
});

describe('trading on notes, moments, volume and trades', () => {
  const shape = (kind: string, points: [number, number][], more = {}) => ({ id: kind, kind, points: points.map(([i, price]) => ({ time: at(i), price })), ...more });
  const flat = from(Array.from({ length: 60 }, () => 100));
  const at20 = (d: unknown) => piecesOf([d], flat, M15).map(p => Number(p.low(20).toFixed(2)));

  it('takes a note as a level, or as a trade when it says which way', () => {
    expect(at20(shape('text', [[3, 104]], { text: 'Watch this' }))).toEqual([104]);
    expect(fired('drawn-bounce-up.any', flat, [shape('note', [[8, 104]], { text: 'Buy here' })])).toEqual([8]);
    expect(fired('drawn-bounce-down.note', flat, [shape('arrow-mark-down', [[9, 104]])])).toEqual([9]);
    expect(fired('drawn-bounce-down.note', flat, [shape('font-icon', [[9, 104]], { glyph: '📉' })])).toEqual([9]);
    expect(at20(shape('text', [[3, 104]], { text: 'Buy or sell?' }))).toEqual([104]);
    expect(at20(shape('text', [[3, 104]], { text: 'x', anchored: { x: 0, y: 0 } }))).toEqual([]);
  });

  it('trades the first way that price shows after a time line', () => {
    const closes = [110, 108, 106, 104, 102, 101.9, 102, 103, 104, 103, 102, 100];
    expect(fired('drawn-bounce-up.time', from(closes), [shape('vertical-line', [[5, 90]])])).toEqual([7]);
    expect(fired('drawn-break-down.time', from(closes), [shape('vertical-line', [[8, 90]])])).toEqual([10]);
    expect(fired('drawn-touch.time', from(closes), [shape('vertical-line', [[5, 90]])])).toEqual([5]);
    // The lines that come after the two that were drawn
    expect(fired('drawn-touch.time', flat, [shape('cyclic-lines', [[10, 100], [20, 100]])])).toEqual([30, 40, 50]);
    expect(fired('drawn-touch.time', flat, [shape('fib-time-zone', [[10, 100], [15, 100]])])).toEqual([20, 25, 35, 50]);
  });

  it('finds where most was traded', () => {
    const moves = from([100, 101, 102, 103, 104, 104, 104, 104, 104, 104, 105, 106, 107, 106, 105, 104, 103, 102]);
    const [most, top, bottom] = piecesOf([shape('fixed-range-volume-profile', [[0, 100], [12, 107]])], moves, M15);
    expect(most.low(15)).toBeGreaterThan(103.7);
    expect(most.low(15)).toBeLessThan(104.3);
    expect(top.low(15)).toBeGreaterThan(most.low(15));
    expect(bottom.low(15)).toBeLessThan(most.low(15));
    expect(most.from).toBe(12);
  });

  it('follows curved Fib tools', () => {
    const circle = piecesOf([shape('fib-circles', [[0, 90], [10, 110]], { fmt: 2, style: { levels: [{ coeff: 2 }] } })], flat, M15);
    // Centred on candle 5 at 100, 10 candles wide and 20 high on each side
    expect(circle.map(p => Number(p.low(11).toFixed(0))).sort((a, b) => a - b)).toEqual([84, 116]);
    expect(circle.every(p => p.from === 10 && p.until === 15)).toBe(true);
    for (const kind of ['fib-spiral', 'fib-speed-resistance-arcs', 'fib-speed-resistance-fan']) expect(piecesOf([shape(kind, [[2, 99.95], [6, 100.05]])], flat, M15).length).toBeGreaterThan(0);
    expect(piecesOf([shape('fib-wedge', [[2, 100], [6, 100.05], [6, 99.95]])], flat, M15).length).toBeGreaterThanOrEqual(2);
  });

  it('takes a drawn position with its own stop and target, and a forecast to its end', async () => {
    const wave = from([100, 101, 102, 103, 102, 101, 100, 101, 102, 103, 104, 105, 106, 107, 108, 107, 106]);
    const recipe = { ...emptyRecipe('Mine'), signals: { buy: [{ left: 'drawn-bounce-up.any', test: 'appears' as const, right: 0 }], sell: [{ left: 'drawn-bounce-down.any', test: 'appears' as const, right: 0 }] } };
    const setup = { ...DEFAULT_SETUP, stopKind: 'percent' as const, stopSize: 5, exitsOnOpposite: false, costPct: 0, timeframeId: '15m' };
    const test = async (drawing: unknown) => {
      const pieces = piecesOf([drawing], wave, M15);
      const calculated = await calculateRecipe(recipe, wave, M15, {}, async () => null, pieces);
      return runStrategy(setup, wave, signalsFor(setup, wave, calculated, pieces, recipe), at(1), findTimeframe('15m'), 2).trades;
    };
    const [long] = await test(shape('long-position', [[4, 100.5], [12, 100.5]], { style: { stopLevel: 2, profitLevel: 5 } }));
    expect([long.position.direction, long.position.initialStop, long.position.target, long.reason]).toEqual(['long', 98.5, 105.5, 'target']);
    expect(long.asDrawn).toEqual({ stop: true, target: true });
    expect(await test(shape('long-position', [[4, 90], [12, 90]], { style: { stopLevel: 2, profitLevel: 5 } }))).toEqual([]); // price never came to it
    const [up] = await test(shape('position-forecast', [[6, 100], [14, 107]]));
    expect([up.position.target, up.reason, up.asDrawn]).toEqual([107, 'target', { stop: false, target: true }]);
  });

  it('never looks ahead', () => {
    const wave = from(Array.from({ length: 300 }, (_, i) => 100 + Math.sin(i / 7) * 3 + Math.sin(i / 31) * 2));
    const spot = (i: number): [number, number] => [i, wave[i].close];
    const drawings = [
      shape('note', [spot(40)]), shape('text', [spot(70)], { text: 'sell' }), shape('vertical-line', [spot(60)]), shape('time-cycles', [spot(20), spot(43)]), shape('trend-based-fib-time', [spot(10), spot(40), spot(55)]),
      shape('fixed-range-volume-profile', [spot(20), spot(80)]), shape('anchored-volume-profile', [spot(30)]), shape('long-position', [[50, 100], [150, 100]], { style: { stopLevel: 2, profitLevel: 4 } }), shape('ghost-feed', [spot(90), spot(110)]),
      shape('fib-circles', [spot(20), spot(60)], { fmt: 2 }), shape('fib-spiral', [spot(30), spot(50)]), shape('fib-speed-resistance-arcs', [spot(30), spot(48)]), shape('fib-wedge', [spot(30), spot(50), spot(56)]), shape('sine-line', [spot(20), spot(42)]),
    ];
    const refs = ['drawn-bounce-up.any', 'drawn-bounce-down.any', 'drawn-break-up.time', 'drawn-touch.profile', 'drawn-break-down.fib', 'drawn-over.note', 'drawn-stop.any', 'drawn-stopsell.any'];
    const all = refs.map(ref => drawnValues(ref, wave, piecesOf(drawings, wave, M15)));
    expect(all[0].filter(Boolean).length).toBeGreaterThan(3);
    for (const count of [35, 64, 82, 95, 130, 290]) {
      const early = wave.slice(0, count);
      refs.forEach((ref, k) => expect(drawnValues(ref, early, piecesOf(drawings, early, M15)), `${ref} ${count}`).toEqual(all[k].slice(0, count)));
    }
  });

  it.each([
    ['buy when price bounces from the point of control', 'buy', 'drawn-bounce-up.profile'],
    ['sell when price breaks below my volume profile', 'sell', 'drawn-break-down.profile'],
    ['buy when price breaks above my vertical line', 'buy', 'drawn-break-up.time'],
    ['buy at my note', 'buy', 'drawn-bounce-up.note'],
    ['buy at my forecast', 'buy', 'drawn-bounce-up.trade'],
    ['sell at my drawn short position', 'sell', 'drawn-bounce-down.trade'],
    ['buy the long position I drew', 'buy', 'drawn-bounce-up.trade'],
    ['take the long position I drew', 'buy', 'drawn-bounce-up.trade'],
    ['buy when price bounces from my fib circles', 'buy', 'drawn-bounce-up.fib'],
  ] as const)('reads "%s"', (text, side, ref) => {
    expect(readStrategy(text, findMarket('btc'), 'UTC', ['note', 'time', 'profile', 'trade', 'fib']).recipe.signals[side].map(r => r.left)).toEqual([ref]);
  });

  it('leaves the words for an open trade alone', () => {
    const { recipe, setup } = readStrategy('Buy when RSI crosses above 30. Close my long position when RSI is above 70. Stop 2%', findMarket('btc'), 'UTC', ['trade', 'note']);
    expect([recipe.signals.buy.length, setup.exits?.buy.length]).toEqual([1, 1]);
    expect(JSON.stringify([recipe.signals, setup.exits])).not.toContain('drawn');
  });
});
