// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Candle, groupCandles } from './engine';
import { countOn, formingAt, frameOf, isWhole, sizesOf, startOf, valuesOn, viewsOf } from './frames';
import { findMarket, findTimeframe } from './markets';
import { addExtras, calculateRecipe, emptyRecipe, impulseFrom, Ref, Rule } from './recipe';
import { storyTeller } from './story';
import { DEFAULT_SETUP, runStrategy, signalsFor } from './strategy';
import { readStrategy } from './describe';
import { placeTrades } from '../components/replay/tradeZones';

const M5 = 300;
/** Quiet candles with a jump now and then, and a gap in the prices */
const candles: Candle[] = Array.from({ length: 600 }, (_, i) => {
  const base = 100 + Math.sin(i / 9) * 2 + Math.floor(i / 60) * 1.5;
  const close = 100 + Math.sin((i + 1) / 9) * 2 + Math.floor((i + 1) / 60) * 1.5;
  return { time: 1_700_006_400 + i * M5 + (i >= 250 ? 4 * M5 : 0), open: base, close, high: Math.max(base, close) + 0.1, low: Math.min(base, close) - 0.1, volume: 1 + (i % 7) };
});

describe('longer candles beside the tested ones', () => {
  const frame = frameOf(candles, M5, 3600);

  it('only show what has been played', () => {
    for (let count = 1; count <= candles.length; count += 7) {
      const soFar = groupCandles(candles.slice(0, count), 3600);
      expect(countOn(frame, count)).toBe(soFar.length);
      const forming = formingAt(frame, candles, count);
      const last = soFar[soFar.length - 1];
      expect([forming.time, forming.open, forming.high, forming.low, forming.close]).toEqual([last.time, last.open, last.high, last.low, last.close]);
      expect(forming.volume).toBeCloseTo(last.volume);
    }
  });

  it('are whole after their last candle', () => {
    expect(isWhole(frame, candles, M5, startOf(frame, 3))).toBe(true);
    expect(isWhole(frame, candles, M5, startOf(frame, 3) + 1)).toBe(false);
    expect(frameOf(candles, M5, M5).candles).toBe(candles);
  });

  it('give values back to the candles that they came from', () => {
    const values: Record<Ref, number[]> = {};
    addExtras(values, candles, ['highest@3~3600', 'highest@3']);
    const longer: Record<Ref, number[]> = {};
    addExtras(longer, frame.candles, ['highest@3']);
    const back = valuesOn(frame, candles, M5, values['highest@3~3600']);
    back.slice(3, -1).forEach((v, i) => expect(v).toBe(longer['highest@3'][i + 3]));
    // Nothing changes when later candles are not there yet
    const early: Record<Ref, number[]> = {};
    addExtras(early, candles.slice(0, 307), ['highest@3~3600']);
    expect(early['highest@3~3600']).toEqual(values['highest@3~3600'].slice(0, 307));
  });
});

describe('impulse moves', () => {
  it('are found from their first candle', () => {
    const flat = Array.from({ length: 30 }, (_, i): Candle => ({ time: i * M5, open: 100, close: 100.1, high: 100.5, low: 99.5, volume: 1 }));
    const moved = [...flat, { time: 30 * M5, open: 100, close: 102, high: 102.1, low: 99.9, volume: 1 }, { time: 31 * M5, open: 102, close: 104, high: 104.1, low: 101.9, volume: 1 }];
    expect(impulseFrom(moved, 29, true)).toBeNull();
    expect(impulseFrom(moved, 30, true)).toBeNull();
    expect(impulseFrom(moved, 31, true)).toBe(30);
    expect(impulseFrom(moved, 31, false)).toBeNull();
  });
});

describe('a strategy on several candle sizes', () => {
  const said = 'On the 1h wait for an impulse move up, on the 5m buy when price breaks above the 20 candle high. Stop below the last 5 candles low, target 2R.';
  const { recipe, setup } = readStrategy(said, findMarket('btc'), 'UTC');
  const timeframe = findTimeframe(setup.timeframeId!);

  it('reads the move on its own candle size', () => {
    expect(timeframe.id).toBe('5m');
    expect(recipe.signals.buy.map(r => r.left)).toEqual(['impulse-up~3600', 'close']);
    expect(recipe.signals.buy[0].within).toBe(240);
    expect(sizesOf(recipe, recipe.signals.buy, timeframe).map(t => t.id)).toEqual(['5m', '1h']);
  });

  it('tells why each trade was opened, with nothing from after its signal', async () => {
    const rules: Rule[] = [{ left: 'close', test: 'crosses-above', right: 'highest@20' }];
    const tested = { ...emptyRecipe('Breakout'), signals: { buy: rules, sell: [] } };
    const full = { ...DEFAULT_SETUP, stopKind: 'swing' as const, stopSize: 5, exitsOnOpposite: false, timeframeId: '5m' };
    const drawing = await calculateRecipe(tested, candles, M5, {}, async () => null);
    const result = runStrategy(full, candles, signalsFor(full, candles, drawing), candles[50].time, timeframe, 2);
    const placed = placeTrades(result.trades, candles, M5);
    expect(placed.length).toBeGreaterThan(2);
    const tell = storyTeller({ setup: full, recipe: tested, market: findMarket('btc'), timeframe, candles, values: drawing.values, drawn: [] });
    placed.forEach(({ trade, opened, closed }) => {
      const story = tell(trade, opened, closed);
      expect(story.signal).toBe(opened - 1);
      expect(story.setup).toEqual(['Price crosses above Highest high of the last 20 candles']);
      const box = story.marks.find(m => m.kind === 'box')!;
      expect(box).toMatchObject({ from: opened - 21, to: opened - 2, high: Math.max(...candles.slice(opened - 21, opened - 1).map(c => c.high)) });
      story.marks.forEach(m => expect(m.kind === 'dot' ? m.at : m.to).toBeLessThanOrEqual(opened));
      expect(story.stop).toContain('lowest low of the last 5 candles');
    });
    expect(viewsOf(tested, drawing, candles, [timeframe, findTimeframe('1h')])[1].frame.candles.length).toBe(groupCandles(candles, 3600).length);
  });
});
