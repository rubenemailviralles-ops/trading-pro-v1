// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readStrategy } from './describe';
import { findMarket, findTimeframe } from './markets';
import { ruleText } from './recipe';
import { sampleRecipe, SAMPLES, sampleSetup } from './samples';
import { cleanSetup, fitSetup, nearestPeriod } from './strategy';

describe('sample systems', () => {
  it('are two that won and one that lost', () => {
    expect(SAMPLES.map(s => s.madeMoney)).toEqual([true, true, false]);
  });

  it.each(SAMPLES)('$name is understood completely and runs as it says', sample => {
    const market = findMarket(sample.marketId);
    expect(market.source).toBe('binance'); // needs no key
    expect(readStrategy(sample.text, market, 'UTC')).toMatchObject({ skipped: [], untestable: [], fixes: [] });
    expect(nearestPeriod(sample.days, market, findTimeframe(sample.timeframeId))).toBe(sample.days);
    const setup = sampleSetup(sample, 2500);
    expect(setup).toMatchObject({ recipeId: sample.id, signals: null, marketId: sample.marketId, timeframeId: sample.timeframeId, balance: 2500, riskPct: 1, costPct: 0.1 });
    expect(cleanSetup(setup)).toEqual(setup); // comes back the same when it is saved
    expect(fitSetup(setup, sampleRecipe(sample.id)!)).toEqual(setup);
  });

  it('have the rules that they were checked with', () => {
    const rules = SAMPLES.map(s => { const r = sampleRecipe(s.id)!; return [r.signals.buy, r.signals.sell, sampleSetup(s, 1).exits.buy].map(list => list.map(rule => ruleText(r, rule))); });
    expect(rules).toEqual([
      [['EMA 20 crosses above EMA 50'], ['EMA 20 crosses below EMA 50'], []],
      [['Price crosses above BB 20, Upper'], [], ['Price crosses below BB 20, Basis']],
      [['EMA 9 crosses above EMA 21'], ['EMA 9 crosses below EMA 21'], []],
    ]);
    expect(SAMPLES.map(s => { const { stopSize, stopKind, targetR, exitsOnOpposite } = sampleSetup(s, 1); return [stopSize, stopKind, targetR, exitsOnOpposite]; })).toEqual([[3, 'range', null, true], [3, 'range', null, false], [2, 'range', 2, false]]);
  });
});
