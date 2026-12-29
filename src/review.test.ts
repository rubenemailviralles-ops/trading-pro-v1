import { describe, expect, it } from 'vitest';
import { buildReview, defaultWeek, fingerprint, reviewFacts, weekStartOf, weeksWithTrades } from './review';
import { LiveTrade, TradingSystem } from './types';

const trade = (id: string, changes: Partial<LiveTrade>): LiveTrade => ({
  id, systemId: 's1', tradeNumber: 1, pair: 'EUR/USD', direction: 'long', entryPrice: 1.1, stopLoss: 1.09,
  status: 'won', rMultiple: 2, notes: '', date: '2026-12-22', time: '10:00', ...changes,
});
const systems = [{ id: 's1', name: 'Breakout' } as TradingSystem];

it('starts weeks on Monday', () => {
  expect(['2026-12-21', '2026-12-27', '2026-12-28', '', 'soon'].map(weekStartOf)).toEqual(['2026-12-21', '2026-12-21', '2026-12-28', null, null]);
});

it('opens on the last finished week, or the current one when nothing has finished', () => {
  const weeks = weeksWithTrades([trade('a', { date: '2026-12-29' }), trade('b', {}), trade('c', { date: '2026-12-01', status: 'active' })]);
  expect(weeks).toEqual(['2026-12-21', '2026-12-28']);
  expect(defaultWeek(weeks, '2026-12-29')).toBe('2026-12-21');
  expect(defaultWeek(['2026-12-28'], '2026-12-29')).toBe('2026-12-28');
});

describe('buildReview', () => {
  const lost = { status: 'lost' as const, rMultiple: -1 };
  const trades = [
    trade('a', {}),
    trade('b', { ...lost, date: '2026-12-23', mistakes: ['Chased price'], rulesBroken: ['Retest'] }),
    trade('c', { ...lost, date: '2026-12-15', mistakes: ['Chased price', 'Moved stop loss'] }),
    trade('d', { rMultiple: 3, date: '2026-12-08' }),
    trade('open', { status: 'active', rMultiple: undefined, mistakes: ['Chased price'] }),
    trade('too old', { ...lost, date: '2026-10-25', mistakes: ['Moved stop loss'] }),
    trade('no R', { rMultiple: undefined, pair: 'XAU/USD', date: '2026-12-24' }),
  ];
  const review = buildReview(trades, systems, '2026-12-21');

  it('sums up the week beside the one before, leaving unknown R out', () => {
    expect(review.result).toMatchObject({ trades: 3, unknownR: 1, netR: 1, plan: { followed: 0, checked: 1 } });
    expect(review.previous).toMatchObject({ trades: 1, netR: -1 });
    expect(review.days).toEqual([null, 2, -1, null, null, null, null]);
  });

  it('lists only mistakes made more than once in the last eight weeks', () => {
    expect(review.habits.map(h => [h.label, h.thisWeek, h.total, h.netR, h.weeks])).toEqual([['Chased price', 1, 2, -2, [0, 0, 0, 0, 0, 0, 1, 1]]]);
  });

  it('ranks profitable setups with enough trades', () => {
    expect(review.setups).toMatchObject([{ system: 'Breakout', pair: 'EUR/USD', session: 'London', trades: 4, netR: 3 }]);
  });

  it('notices when the facts behind a written review change', () => {
    const facts = fingerprint(reviewFacts(review, systems, {}));
    expect(fingerprint(reviewFacts(buildReview(trades, systems, '2026-12-21'), systems, {}))).toBe(facts);
    const edited = trades.map(t => t.id === 'a' ? { ...t, notes: 'Waited for the retest' } : t);
    expect(fingerprint(reviewFacts(buildReview(edited, systems, '2026-12-21'), systems, {}))).not.toBe(facts);
  });
});
