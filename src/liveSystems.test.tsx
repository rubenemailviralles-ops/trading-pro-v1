// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SystemResults } from './components/SystemResults';
import { SystemSelect } from './components/SystemSelect';
import { ALL_SYSTEMS, DELETED_SYSTEM, replaceTrade, systemResults, tradesOfSystem, useLiveSystem } from './liveSystems';
import { LiveTrade, TradingSystem } from './types';

const system = (id: string): TradingSystem => ({ id, name: `System ${id}`, description: '', notes: '', images: [], backtests: [], createdAt: '' });
const trade = (id: string, systemId: string, change: Partial<LiveTrade> = {}): LiveTrade => ({
  id, systemId, tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, stopLoss: 90, status: 'won', rMultiple: 2, notes: '', date: '2026-12-29', ...change,
});
const systems = [system('a'), system('b'), system('c')];
const trades = [
  trade('1', 'a'), trade('2', 'a', { status: 'lost', rMultiple: -1 }), trade('3', 'a', { status: 'active', rMultiple: undefined }),
  trade('4', 'b', { status: 'lost', rMultiple: -1 }),
];

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it('scores each system on its own, and leaves open trades out of the result', () => {
  const [all, a, b, c, ...rest] = systemResults(trades, systems);
  expect(all).toMatchObject({ id: ALL_SYSTEMS, trades: 3, totalR: 0, open: 1 });
  expect(a).toMatchObject({ trades: 2, totalR: 1, winRate: 50, avgR: 0.5, open: 1 });
  expect(b).toMatchObject({ trades: 1, totalR: -1, winRate: 0, open: 0 });
  expect(c).toMatchObject({ trades: 0, totalR: 0, winRate: 0, avgR: 0 });
  expect(rest).toEqual([]);
});

it('keeps the trades of deleted systems within reach', () => {
  const left = [system('b')];
  expect(systemResults(trades, left).at(-1)).toMatchObject({ id: DELETED_SYSTEM, trades: 2, open: 1 });
  expect(tradesOfSystem(trades, DELETED_SYSTEM, left).map(t => t.id)).toEqual(['1', '2', '3']);
});

it('gives a trade that moves the next number in its new system', () => {
  // Number 2 was deleted, and 3 and 4 are still there
  const numbered = trades.map((t, i) => ({ ...t, tradeNumber: [1, 3, 4, 1][i] }));
  expect(replaceTrade(numbered, { ...numbered[3], systemId: 'a' })[3]).toMatchObject({ systemId: 'a', tradeNumber: 5 });
  expect(replaceTrade(trades, { ...trades[3], tradeNumber: 7 })[3].tradeNumber).toBe(7);
});

it('sends new trades to the system on show, and remembers it', () => {
  const { result, unmount } = renderHook(() => useLiveSystem(systems));
  expect(result.current).toMatchObject({ view: ALL_SYSTEMS, tradeSystemId: 'a' });
  act(() => result.current.setView('b'));
  expect(result.current).toMatchObject({ view: 'b', tradeSystemId: 'b' });
  act(() => result.current.setTradeSystemId('c'));
  expect(result.current).toMatchObject({ view: 'c', tradeSystemId: 'c' });
  act(() => result.current.setView(ALL_SYSTEMS));
  act(() => result.current.setTradeSystemId('b'));
  expect(result.current).toMatchObject({ view: ALL_SYSTEMS, tradeSystemId: 'b' });
  unmount();
  expect(renderHook(() => useLiveSystem(systems)).result.current.tradeSystemId).toBe('b');
  expect(renderHook(() => useLiveSystem([system('a')])).result.current).toMatchObject({ view: ALL_SYSTEMS, tradeSystemId: 'a' });
});

it('starts with the system that the live chart remembered before', () => {
  localStorage.setItem('live_chart', JSON.stringify({ marketId: 'btc', systemId: 'c' }));
  expect(renderHook(() => useLiveSystem(systems)).result.current).toMatchObject({ view: ALL_SYSTEMS, tradeSystemId: 'c' });
});

it('shows a card for each system and reports a pick', () => {
  const onView = vi.fn();
  render(<SystemResults trades={trades} systems={systems} view="a" onView={onView} tradeSystemId="a" />);
  expect(screen.getByRole('button', { name: /System a/ }).textContent).toBe('System a+1.00R50% won, 2 closed, 1 open');
  expect(screen.getByRole('status').textContent).toBe('Showing only System a. New trades go to this system.');
  fireEvent.click(screen.getByRole('button', { name: /System b/ }));
  expect(onView).toHaveBeenCalledWith('b');
});

it('moves a trade to another system', () => {
  const onUpdate = vi.fn();
  render(<SystemSelect trade={trade('1', 'gone')} systems={systems} onUpdate={onUpdate} />);
  expect(screen.getByRole<HTMLSelectElement>('combobox').selectedOptions[0].text).toBe('Deleted system');
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'b' } });
  expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: '1', systemId: 'b' }));
});
