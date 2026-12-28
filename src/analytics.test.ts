import { describe, expect, it } from 'vitest';
import { breakdown, maxDrawdownR, positionSize, sortChronologically } from './analytics';
import { LiveTrade } from './types';

const trade = (id: string, changes: Partial<LiveTrade>): LiveTrade => ({
  id, systemId: 's1', tradeNumber: 1, pair: 'EUR/USD', direction: 'long', entryPrice: 1.1, stopLoss: 1.09,
  status: 'won', rMultiple: 2, notes: '', date: '2026-05-04', time: '10:00', ...changes,
});

describe('positionSize', () => {
  it('sizes the trade so the stop loss costs the chosen risk', () => {
    const size = positionSize(10_000, 1, 1.085, 1.083, 1.091)!;
    expect(size.riskAmount).toBe(100);
    expect(size.units).toBeCloseTo(50_000, 4);
    expect(size.rewardRisk).toBeCloseTo(3, 6);
  });

  it('works for shorts and ignores a target on the losing side', () => {
    expect(positionSize(10_000, 1, 100, 110, 80)!.rewardRisk).toBe(2);
    expect(positionSize(10_000, 1, 100, 110, 120)!.rewardRisk).toBeUndefined();
  });

  it('gives no size when the inputs are incomplete', () => {
    expect(positionSize(NaN, 1, 100, 90)).toBeNull();
    expect(positionSize(10_000, 1, 100, 100)).toBeNull();
  });
});

describe('breakdown', () => {
  const trades = [
    trade('a', { rMultiple: 3, mistakes: ['Chased price'], rulesFollowed: ['Retest'], rulesBroken: [] }),
    trade('b', { status: 'lost', rMultiple: -1, pair: 'XAU/USD', mistakes: ['Chased price', 'Moved stop loss'], rulesFollowed: [], rulesBroken: ['Retest'] }),
    trade('c', { status: 'active', rMultiple: undefined }),
  ];

  it('scores closed trades only, best group first', () => {
    const rows = breakdown(trades, 'pair', []);
    expect(rows.map(r => [r.label, r.trades, r.totalR, r.profitFactor])).toEqual([['EUR/USD', 1, 3, null], ['XAU/USD', 1, -1, 0]]);
  });

  it('counts a trade under each of its mistakes', () => {
    expect(breakdown(trades, 'mistake', []).map(r => [r.label, r.trades, r.totalR])).toEqual([['Chased price', 2, 2], ['Moved stop loss', 1, -1]]);
  });

  it('separates trades that broke a rule', () => {
    expect(breakdown(trades, 'plan', []).map(r => r.label)).toEqual(['Followed every rule', 'Broke a rule']);
  });
});

it('orders live trades by date, whatever their trade number', () => {
  const trades = [trade('new', { date: '2026-05-06' }), trade('old', { date: '2026-05-01', tradeNumber: 9 })];
  expect(sortChronologically(trades).map(t => t.id)).toEqual(['old', 'new']);
});

it('measures drawdown from the highest point reached', () => {
  expect(maxDrawdownR([2, 1, -1, -1.5, 4, -1])).toBe(2.5);
});
