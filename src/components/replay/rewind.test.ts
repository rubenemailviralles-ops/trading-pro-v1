// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { Candle } from '../../replay/engine';
import { findMarket, findTimeframe } from '../../replay/markets';
import * as prices from '../../replay/prices';
import { useReplays } from '../../replay/useReplays';
import { spanBack } from './chartMoves';
import { endBeside, endOf, placeOfMoment } from './rewind';

const START = Date.UTC(2026, 0, 5) / 1000;
const made = (from: number, count: number, seconds: number): Candle[] => Array.from({ length: count }, (_, i) => ({ time: from + i * seconds, open: 100, high: 101, low: 99, close: 100, volume: 1 }));

it('finds the moment that a candle ends, and never one that has not been played', () => {
  const hours = made(START, 5, 3600);
  const clock = START + 4 * 3600 + 900; // the fifth is still forming
  expect(endOf(hours, 1.4, 3600, clock)).toBe(START + 7200);
  expect(endOf(hours, 90, 3600, clock)).toBe(clock);
  expect(endOf(hours, -3, 3600, clock)).toBe(START + 3600);
  expect(endBeside(hours, clock, 3600, -1, clock)).toBe(START + 4 * 3600);
  expect(endBeside(hours, START + 7200, 3600, 1, clock)).toBe(START + 3 * 3600);
});

it('cuts a longer candle where the moment is', () => {
  const hours = made(START, 5, 3600);
  expect(placeOfMoment(hours, START + 7200, 3600)).toBe(1.5);
  expect(placeOfMoment(hours, START + 9000, 3600)).toBe(2);
});

it('leaves the picked candle where it was, with room for what led to it', () => {
  expect(spanBack({ from: 0, to: 100 }, 80)).toEqual({ from: 0, to: 100 });
  expect(spanBack({ from: 0, to: 100 }, 20)).toEqual({ from: -30, to: 70 });
  expect(spanBack({ from: 50, to: 150 }, 20)).toBeNull();
});

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.spyOn(prices, 'loadBefore').mockImplementation(async (_, t, end) => made(Math.floor(end / t.seconds) * t.seconds - 300 * t.seconds, 300, t.seconds));
  vi.spyOn(prices, 'loadAfter').mockImplementation(async (_, t, start) => made(start, 300, t.seconds));
});

const ignore = () => {};
const running = async () => {
  const { result } = renderHook(() => useReplays([ignore, ignore, ignore, ignore]));
  const [five, hour] = [findTimeframe('5m'), findTimeframe('1h')];
  await act(() => result.current.begin({ market: findMarket('btc'), timeframe: five, systemId: 's', time: START }, [{ market: findMarket('eth'), view: hour }]));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  return result;
};
const play = (result: Awaited<ReturnType<typeof running>>, steps: number) => act(() => { for (let i = 0; i < steps; i++) result.current.step(); });

it('takes every chart back to the same moment, and plays on from there', async () => {
  const result = await running();
  play(result, 30);
  expect(result.current.clock).toBe(START + 30 * 300);
  await act(async () => { expect(await result.current.rewind(START + 10 * 300, () => true)).toBe(true); });
  const [first, second] = result.current.charts;
  [first, second].forEach(c => expect(c.session!.candles[c.session!.shown - 1].time).toBe(START + 9 * 300));
  play(result, 1);
  expect(result.current.clock).toBe(START + 11 * 300);
});

it('loads older prices when the moment is before those on hand', async () => {
  const result = await running();
  const loads = vi.mocked(prices.loadBefore).mock.calls.length;
  const moment = START - 250 * 300;
  await act(async () => { expect(await result.current.rewind(moment, () => true)).toBe(true); });
  expect(result.current.clock).toBe(moment);
  expect(vi.mocked(prices.loadBefore).mock.calls.length).toBeGreaterThan(loads);
  expect(result.current.charts[0].session!.shown).toBe(300);
});

it('keeps an open trade from before the moment with its first stop, and drops a later one', async () => {
  const result = await running();
  play(result, 5);
  act(() => result.current.charts[0].openTrade('long', 90, 120, { trailR: null }));
  play(result, 5);
  act(() => result.current.charts[0].moveLevels({ stop: 95 }));
  act(() => result.current.charts[1].openTrade('short', 110, 80, { trailR: null }));
  play(result, 5);
  await act(async () => { await result.current.rewind(START + 8 * 300, () => true); });
  expect(result.current.charts[0].session!.position).toMatchObject({ stop: 90, openedAt: START + 5 * 300 });
  expect(result.current.charts[1].session!.position).toBeNull();
  await act(async () => { await result.current.rewind(START + 5 * 300, () => true); });
  expect(result.current.charts[0].session!.position).toBeNull(); // back to the moment of the decision
});
