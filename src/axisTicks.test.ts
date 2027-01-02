import { expect, it } from 'vitest';
import { axisTicks } from './axisTicks';

it('labels a long chart at few places, the last trade included, and leaves a short one alone', () => {
  const points = (n: number) => Array.from({ length: n }, (_, trade) => ({ trade }));
  expect(axisTicks(points(100), 'trade')).toBeUndefined();
  const ticks = axisTicks(points(10_000), 'trade')!;
  expect(ticks.length).toBeLessThan(70);
  expect([ticks[0], ticks.at(-1)]).toEqual([0, 9999]);
});
