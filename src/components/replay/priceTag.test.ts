// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { placeTag } from './priceTag';

it('keeps the price level with its line and the time under it, or above it at the bottom of the chart', () => {
  expect(placeTag(100, 400, 12, true)).toEqual({ line: 17, priceTop: 92, timeTop: 109, top: 92, height: 34 });
  expect(placeTag(390, 400, 12, true)).toEqual({ line: 17, priceTop: 382, timeTop: 365, top: 365, height: 34 });
  expect(placeTag(390, 400, 12, false)).toMatchObject({ top: 382, height: 17 });
});
