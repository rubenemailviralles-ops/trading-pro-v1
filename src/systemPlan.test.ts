// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { checkSystems } from './checkData';
import { findMarket, findTimeframe } from './replay/markets';
import type { Candle } from './replay/engine';
import { rulesText, truthOf } from './replay/recipe';
import { SAMPLES, sampleRecipe, sampleSetup } from './replay/samples';
import { saveStrategies, setupLines } from './replay/strategy';
import { makePlan, marketOfPair, planOf, planSignals, planTrades } from './systemPlan';
import type { TradingSystem } from './types';

const [trend] = SAMPLES;
const recipe = sampleRecipe(trend.id)!;
const setup = sampleSetup(trend, 10_000);
const system = (more: Partial<TradingSystem> = {}): TradingSystem => ({ id: 's', name: 'Trend', description: '', notes: '', images: [], backtests: [], createdAt: '2027-01-01T00:00:00Z', ...more });
const wave: Candle[] = Array.from({ length: 900 }, (_, i) => {
  const at = (n: number) => 100 + 20 * Math.sin(n / 40);
  return { time: 1_700_006_400 + i * 14400, open: at(i - 1), close: at(i), high: Math.max(at(i), at(i - 1)) + 0.2, low: Math.min(at(i), at(i - 1)) - 0.2, volume: 1 };
});

beforeEach(() => localStorage.clear());

describe('planOf', () => {
  it('reads back the rules that a system was saved with, also after a backup', () => {
    const [saved] = checkSystems(JSON.parse(JSON.stringify([system({ plan: makePlan(recipe, setup) })])));
    const plan = planOf(saved)!;
    expect(plan.source).toBe('tested');
    expect(plan.recipe.signals).toEqual(recipe.signals);
    expect(plan.setup).toMatchObject({ marketId: 'sol', timeframeId: '4h', stopSize: 3, exitsOnOpposite: true });
  });
  it('finds the kept test that an older system came from', () => {
    saveStrategies(setup, [{ id: 't', name: 'Trend follower', setup, from: 0, to: 1, trades: 9, returnPct: 1, winRate: 50, drawdownPct: 1 }]);
    expect(planOf(system({ name: 'Trend follower (SOL/USD 4h)' }))).toMatchObject({ source: 'tested', setup: { marketId: 'sol' } });
  });
  it.each(SAMPLES.map(s => [s.name, s] as const))('reads the text that the test wrote for an older system: %s', (_, sample) => {
    const own = sampleRecipe(sample.id)!;
    const before = sampleSetup(sample, 10_000);
    const text = [...(['buy', 'sell'] as const).filter(s => own.signals[s].length > 0).map(s => `${s === 'buy' ? 'Buy' : 'Sell'} when ${rulesText(own, own.signals[s])}`), ...setupLines(before, own)].map(l => `${l}.`).join(' ');
    const plan = planOf(system({ name: `${sample.name} (${findMarket(sample.marketId).pair} ${findTimeframe(sample.timeframeId).label})`, description: text }))!;
    expect(plan.source).toBe('words');
    expect(plan.leftOut).toEqual([]);
    expect(plan.setup).toMatchObject({ marketId: before.marketId, timeframeId: before.timeframeId, stopKind: before.stopKind, stopSize: before.stopSize, targetR: before.targetR, exitsOnOpposite: before.exitsOnOpposite });
    expect(['buy', 'sell'].map(s => rulesText(plan.recipe, plan.recipe.signals[s as 'buy']))).toEqual(['buy', 'sell'].map(s => rulesText(own, own.signals[s as 'buy'])));
  });
  it('has nothing for a system without rules it can read', () => {
    expect(planOf(system({ description: 'I wait for the market to look good.' }))).toBeNull();
    expect(planOf(system({ plan: { recipe: {}, setup: {} } as never }))).toBeNull();
  });
});

describe('checking a plan', () => {
  const [market, timeframe] = [findMarket('btc'), findTimeframe('4h')];
  it('gives the signals, and the values to tell which rule was true', async () => {
    const { signals, values, recipe: used } = await planSignals(makePlan(recipe, setup), market, timeframe, wave);
    expect(signals.buys.length).toBeGreaterThan(1);
    const [rule] = used.signals.buy;
    signals.buys.forEach(i => expect(truthOf(rule, values, wave.length)[i]).toBe(true));
  });
  it('trades it on another market, one candle after each signal', async () => {
    const plan = makePlan(recipe, setup);
    const [{ signals }, { trades }] = await Promise.all([planSignals(plan, market, timeframe, wave), planTrades(plan, market, timeframe, wave, wave[300].time)]);
    expect(trades.length).toBeGreaterThan(1);
    const opens = new Set([...signals.buys, ...signals.sells].map(i => wave[i + 1]?.time));
    trades.forEach(t => expect(opens.has(t.position.openedAt)).toBe(true));
  });
  it('knows a pair however it is written', () => {
    expect([marketOfPair('btcusd')?.id, marketOfPair('SOLUSDT')?.id, marketOfPair('XAU/USD')?.id, marketOfPair('')]).toEqual(['btc', 'sol', 'gold', undefined]);
  });
});
