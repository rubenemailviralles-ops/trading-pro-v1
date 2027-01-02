// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { SimilarTradesCheck } from './components/SimilarTradesCheck';
import { findSimilar } from './similarTrades';
import type { LiveTrade } from './types';

afterEach(cleanup);

let count = 0;
const trade = (change: Partial<LiveTrade> = {}): LiveTrade => ({
  id: `t${++count}`, systemId: 's', tradeNumber: count, pair: 'XAU/USD', direction: 'long', entryPrice: 100, stopLoss: 99, status: 'lost', rMultiple: -1,
  notes: '', date: `2026-11-${String((count % 28) + 1).padStart(2, '0')}`, time: '17:00', ...change,
});
const many = (n: number, change: Partial<LiveTrade> = {}) => Array.from({ length: n }, () => trade(change));

it('compares with the same market, direction and session, however the pair is written', () => {
  const trades = [...many(3), ...many(2, { pair: 'XAUUSD.m', status: 'won', rMultiple: 2 }), ...many(4, { direction: 'short' }), ...many(4, { time: '09:00' }), ...many(4, { pair: 'BTC/USD' }), trade({ status: 'active', rMultiple: undefined })];
  const found = findSimilar(trades, 'XAU/USD', 'long', '18:30');
  expect(found).toMatchObject({ session: 'New York', winRate: 40, totalR: 1, isLosing: false });
  expect(found.trades).toHaveLength(5);
});

it('looks at the whole day when the session has too few trades, and keeps to the newest', () => {
  expect(findSimilar([...many(2), ...many(4, { time: '09:00' })], 'XAU/USD', 'long', '17:00')).toMatchObject({ session: null, totalR: -6, isLosing: true });
  const old = many(10, { date: '2025-01-01', rMultiple: 5, status: 'won' });
  expect(findSimilar([...many(20), ...old], 'XAU/USD', 'long', '17:00')).toMatchObject({ totalR: -20, winRate: 0 });
  // Without a time it cannot know the session
  expect(findSimilar(many(6), 'XAU/USD', 'long', '').session).toBeNull();
});

it('does not count an unknown R as zero, or warn about it', () => {
  const found = findSimilar([...many(4), ...many(3, { rMultiple: undefined })], 'XAU/USD', 'long', '17:00');
  expect(found).toMatchObject({ knownR: 4, totalR: -4, isLosing: false });
  render(<SimilarTradesCheck trades={[...many(4), ...many(3, { rMultiple: undefined })]} pair="XAU/USD" direction="long" time="17:00" />);
  expect(screen.getByText(/3 of them had no stop/)).toBeTruthy();
});

it('warns before a trade that usually loses, and never claims much from a few', () => {
  const { rerender, container } = render(<SimilarTradesCheck trades={many(6, { mistakes: ['Entered early'] })} pair="XAU/USD" direction="long" time="17:00" />);
  expect(container.textContent).toContain('Trades like this lost you money');
  expect(container.textContent).toContain('Your last 6 XAU/USD buy trades in the New York session: 0% were winners, -6.00R.');
  expect(container.textContent).toContain('Most common mistake: Entered early, 6 times.');
  rerender(<SimilarTradesCheck trades={many(1)} pair="XAU/USD" direction="long" time="17:00" />);
  expect(container.textContent).toBe('Your last XAU/USD buy trade in the New York session: 0% were winners, -1.00R. Too few to say much.');
  rerender(<SimilarTradesCheck trades={many(6)} pair="XAU/USD" direction={null} time="17:00" />);
  expect(container.textContent).toContain('You have no closed XAU/USD sell trades yet.');
  rerender(<SimilarTradesCheck trades={[]} pair="XAU/USD" direction={null} time="17:00" />);
  expect(container.textContent).toContain('nothing to compare with');
});
