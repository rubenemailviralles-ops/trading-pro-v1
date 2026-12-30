// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { Candle } from '../../replay/engine';
import { changeRange } from './chartMoves';
import { indexOfTime } from './ReplayChart';

it('moves and stretches prices around their middle', () => {
  expect(changeRange({ from: 100, to: 200 }, false, { shift: 0.5 })).toEqual({ from: 150, to: 250 });
  expect(changeRange({ from: 100, to: 200 }, false, { stretch: 2 })).toEqual({ from: 50, to: 250 });
});

it('keeps equal ratios on a logarithmic scale, so a price never drops to zero', () => {
  const wide = changeRange({ from: 10, to: 1000 }, true, { stretch: 2 });
  expect(wide.from).toBeCloseTo(1);
  expect(wide.to).toBeCloseTo(10_000);
  const up = changeRange({ from: 10, to: 1000 }, true, { shift: 0.5 });
  expect(up.from).toBeCloseTo(100);
  expect(up.to).toBeCloseTo(10_000);
});

it('finds a candle by its time, also with gaps', () => {
  const candles = [0, 60, 120, 600, 660].map(time => ({ time }) as Candle);
  expect([0, 120, 600, 660, 180, 900].map(t => indexOfTime(candles, t))).toEqual([0, 2, 3, 4, -1, -1]);
});
