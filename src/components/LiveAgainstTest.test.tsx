// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ALL_SYSTEMS, DELETED_SYSTEM } from '../liveSystems';
import { LiveTrade, TradingSystem } from '../types';
import { LiveAgainstTest } from './LiveAgainstTest';

vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
afterEach(cleanup);

const system = (id: string, name: string, count: number): TradingSystem => ({
  id, name, description: '', notes: '', images: [], createdAt: '', backtests: Array.from({ length: count }, (_, i) => ({ id: `${id}${i}`, tradeNumber: i, outcome: i % 2 ? 'win' : 'loss', rMultiple: i % 2 ? 2 : -1, notes: '' })),
});
const systems = [system('a', 'Untested', 0), system('b', 'Failing', 40)];
const trades = Array.from({ length: 15 }, (_, i): LiveTrade => ({ id: `${i}`, systemId: 'b', tradeNumber: i, pair: 'BTC/USDT', direction: 'long', entryPrice: 1, status: 'lost', rMultiple: -1, notes: '', date: '2026-10-01' }));

it('lists the systems that need attention first, and opens one', () => {
  const onView = vi.fn();
  render(<LiveAgainstTest systems={systems} trades={trades} view={ALL_SYSTEMS} onView={onView} />);
  const rows = screen.getAllByRole('button');
  expect(rows.map(r => r.textContent)).toEqual([expect.stringContaining('FailingWorse than test-1.00R'), expect.stringContaining('UntestedNo test')]);
  fireEvent.click(rows[0]);
  expect(onView).toHaveBeenCalledWith('b');
});

it('explains one system', () => {
  const onView = vi.fn();
  render(<LiveAgainstTest systems={systems} trades={trades} view="b" onView={onView} />);
  expect(screen.getByRole('status').textContent).toContain('Doing worse than in its test');
  expect(screen.getByText('You won 0% of trades, against 50% in the test.')).toBeTruthy();
  fireEvent.click(screen.getByText('All systems'));
  expect(onView).toHaveBeenCalledWith(ALL_SYSTEMS);
});

it('has something to say without a test, without systems and for deleted ones', () => {
  const { rerender } = render(<LiveAgainstTest systems={systems} trades={[]} view="a" onView={() => {}} />);
  expect(screen.getByRole('status').textContent).toContain('No test to compare with');
  rerender(<LiveAgainstTest systems={[]} trades={[]} view={ALL_SYSTEMS} onView={() => {}} />);
  expect(screen.getByText(/Add a trading system/)).toBeTruthy();
  rerender(<LiveAgainstTest systems={systems} trades={trades} view={DELETED_SYSTEM} onView={() => {}} />);
  expect(screen.getByText(/Deleted systems have no test/)).toBeTruthy();
});
