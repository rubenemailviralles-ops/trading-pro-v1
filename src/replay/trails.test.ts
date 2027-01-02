import { describe, expect, it } from 'vitest';
import type { Trail } from '../types';
import { Candle, checkExit, followPrice, movesAfterMove, planText, Position } from './engine';
import { advance } from './live';
import { isTrail, keptMoves, movesWithout, planMoves, stopSteps } from './trails';

const H = 3600;
const candle = (i: number, open: number, high: number, low: number, close: number): Candle => ({ time: i * H, open, high, low, close, volume: 1 });
/** The same trade the other way round, with prices mirrored at 100 */
const mirror = (c: Candle): Candle => ({ ...c, open: 200 - c.open, high: 200 - c.low, low: 200 - c.high, close: 200 - c.close });
const open = (trail: Partial<Trail> | null, change: Partial<Position> = {}): Position => ({
  direction: 'long', entry: 100, stop: 90, initialStop: 90, target: null, trailR: null, openedAt: 2 * H, ...(trail ? { trail: { kind: 'candles', size: 1, seconds: H, ...trail } } : {}), ...change,
});
const asShort = (p: Position): Position => ({ ...p, direction: 'short', stop: 110, initialStop: 110 });

describe('stops that follow the price', () => {
  it('follows at a percentage, both ways', () => {
    const wide = candle(2, 100, 110, 99, 108);
    expect(followPrice(open({ kind: 'percent', size: 5 }), wide, 2).stop).toBe(104.5);
    expect(followPrice(asShort(open({ kind: 'percent', size: 5 })), mirror(wide), 2).stop).toBe(94.5);
  });

  it('goes up in steps, first to the entry, and never back', () => {
    const position = open({ kind: 'steps', size: 1 });
    const at = (high: number, from = position) => followPrice(from, candle(2, 100, high, 99, 100), 2);
    expect([109.9, 110, 119, 120, 135].map(high => at(high).stop)).toEqual([90, 100, 100, 110, 120]);
    expect(at(112, at(135)).stop).toBe(120);
    expect(followPrice(asShort(position), candle(2, 100, 101, 80, 85), 2).stop).toBe(90);
  });

  it('goes to break even once, beside a trailing stop or alone', () => {
    const even = open(null, { breakEvenR: 1.5 });
    expect(followPrice(even, candle(2, 100, 114, 99, 110), 2).stop).toBe(90);
    expect(followPrice(even, candle(2, 100, 115, 99, 110), 2).stop).toBe(100);
    expect(followPrice({ ...even, trailR: 1 }, candle(2, 100, 120, 99, 110), 2).stop).toBe(110);
    expect(movesAfterMove(even, 116, 95)).toMatchObject({ breakEvenR: null });
    expect(movesAfterMove(even, 105, 95)).not.toHaveProperty('breakEvenR');
  });
});

describe('stops that follow candles', () => {
  const candles = [candle(0, 98, 99, 96, 98), candle(1, 98, 101, 97, 100), candle(2, 100, 104, 99, 103), candle(3, 103, 108, 102, 107), candle(4, 107, 109, 101, 105), candle(5, 105, 112, 104, 111), candle(6, 111, 118, 110, 117)];
  const both = (trail: Partial<Trail>, digits = 1) => {
    const ups = stopSteps(open(trail), candles, digits);
    const downs = stopSteps(asShort(open(trail)), candles.map(mirror), digits);
    expect(downs.map(s => [s.time, Number((200 - s.stop).toFixed(digits))])).toEqual(ups.map(s => [s.time, s.stop]));
    return ups.map(s => [s.time / H, s.stop]);
  };

  it('stays past the last candles, from the close of each', () => {
    expect(both({ kind: 'candles', size: 2 })).toEqual([[3, 96.9], [4, 98.9], [5, 100.9], [6, 100.9], [7, 103.9]]);
  });

  it('moves to a swing once the candles after it confirm it', () => {
    expect(both({ kind: 'swing', size: 1 })).toEqual([[6, 100.9], [7, 100.9]]);
  });

  it('follows an average, and only from the right side of the price', () => {
    expect(both({ kind: 'average', size: 2 }, 2).map(([time]) => time)).toEqual([3, 4, 6, 7]);
  });

  it('keeps a number of average ranges behind the best price since the entry', () => {
    const flat = Array.from({ length: 20 }, (_, i) => candle(i, 100, 101, 99, 100));
    const steps = stopSteps(open({ kind: 'atr', size: 2 }, { openedAt: 19.5 * H }), [...flat, candle(20, 100, 110, 100, 109)], 2);
    // The first counts its close only. Then the range of 10 moves the average from 2 to 2.57
    expect(steps).toEqual([{ time: 20 * H, stop: 96 }, { time: 21 * H, stop: 104.86 }]);
  });

  it('counts from the moment that the candle closed', () => {
    const position = open({ kind: 'candles', size: 1 });
    const steps = [{ time: 3 * H, stop: 98.9 }];
    expect(advance(position, [{ ...candle(0, 103, 103, 98, 99), time: 3 * H - 60 }], 1, steps).hit).toBeNull();
    expect(advance(position, [{ ...candle(0, 103, 103, 98, 99), time: 3 * H }], 1, steps).hit).toMatchObject({ price: 98.9, reason: 'stop' });
    expect(checkExit(position, candle(3, 103, 103, 98, 99), H)).toBeNull();
  });
});

describe('the exits of a system', () => {
  const trail: Trail = { kind: 'atr', size: 3, seconds: 900 };
  it('uses the candles that the trade is taken on', () => {
    expect(planMoves({ targetR: null, trailR: null, trail }, H)).toEqual({ trailR: null, trail: { ...trail, seconds: H } });
  });
  it('leaves the stop alone without a take profit, unless it moved already or the system says so', () => {
    expect(movesWithout({ trailR: null }, { targetR: 2, trailR: null }, H)).toEqual({ trailR: null });
    expect(movesWithout({ trailR: null }, { targetR: 2, trailR: 1.5 }, H)).toEqual({ trailR: 1.5 });
    expect(movesWithout({ trailR: null, trail }, { targetR: 2, trailR: 1.5 }, H)).toEqual({ trailR: null, trail });
  });
  it('keeps only what is set, and knows a damaged one', () => {
    expect(keptMoves({ trailR: null, trail: null, breakEvenR: null })).toEqual({});
    expect([trail, { kind: 'x', size: 1, seconds: 0 }, { ...trail, size: -1 }, null].map(isTrail)).toEqual([true, false, false, false]);
    expect(planText({ targetR: null, trailR: null, trail, breakEvenR: 1 })).toBe('no take profit, break even at 1R, stop trails by 3 average ranges');
    expect(planText({ targetR: 2, trailR: null })).toBe('take profit at 2R, fixed stop');
  });
});
