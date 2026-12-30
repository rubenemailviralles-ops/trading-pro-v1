// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StagedPanel } from './components/StagedPanel';
import { StreakProgress } from './components/StreakProgress';
import { TradeLogTable } from './components/TradeLogTable';
import { BacktestTrade } from './types';

const makeTrades = (count: number): BacktestTrade[] => Array.from({ length: count }, (_, i) => ({
  id: `t${i + 1}`, tradeNumber: i + 1, pair: 'EUR/USD', direction: 'long', outcome: 'win', rMultiple: 1, notes: '', tags: i === 59 ? ['Rare'] : [],
}));

let saved: BacktestTrade[] = [];
const Log = ({ count }: { count: number }) => {
  const [trades, setTrades] = useState(() => makeTrades(count));
  saved = trades;
  return <TradeLogTable trades={trades} onUpdateTrades={setTrades} />;
};
const numbers = () => screen.getAllByRole('button', { name: /^Delete trade/ }).map(b => Number(b.getAttribute('aria-label')!.split(' ')[2]));

beforeEach(() => { window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as never; });
afterEach(cleanup);

it('shows a long trade log in pages', () => {
  render(<Log count={60} />);
  expect(numbers()).toHaveLength(25);
  fireEvent.click(screen.getByLabelText('Next page'));
  fireEvent.click(screen.getByLabelText('Next page'));
  expect(numbers()).toEqual([51, 52, 53, 54, 55, 56, 57, 58, 59, 60]);
  expect(screen.getByText('51 to 60 of 60')).toBeTruthy();
});

it('edits and deletes the right trade on a later page', () => {
  render(<Log count={60} />);
  fireEvent.click(screen.getByLabelText('Next page'));
  fireEvent.change(screen.getAllByPlaceholderText('R')[0], { target: { value: '7' } });
  expect(saved.filter(t => t.rMultiple === 7).map(t => t.id)).toEqual(['t26']);
  fireEvent.click(screen.getByLabelText('Delete trade 26'));
  expect(saved).toHaveLength(59);
  expect(saved.some(t => t.id === 't26')).toBe(false);
});

it('goes to new rows, and back a page when the last one empties', () => {
  render(<Log count={50} />);
  fireEvent.click(screen.getByText('Rows'));
  fireEvent.click(screen.getByText('+5 Rows'));
  expect(numbers()).toEqual([51, 52, 53, 54, 55]);
  [55, 54, 53, 52, 51].forEach(n => fireEvent.click(screen.getByLabelText(`Delete trade ${n}`)));
  expect(numbers().at(-1)).toBe(50);
});

it('finds trades by tag on every page', () => {
  render(<Log count={60} />);
  fireEvent.click(screen.getByText('Select Tags'));
  fireEvent.click(screen.getByText('Rare'));
  expect(numbers()).toEqual([60]);
});

it('draws the first panels at once and the rest after them, in order', async () => {
  const order: number[] = [];
  const Content = ({ rank }: { rank: number }) => {
    if (!order.includes(rank)) order.push(rank);
    return <p>Panel {rank}</p>;
  };
  render(<>{[5, 4, 3, 2, 1, 0].map(rank => <div key={rank}><StagedPanel id={`p${rank}`} rank={rank}><Content rank={rank} /></StagedPanel></div>)}</>);
  expect(screen.getAllByText(/Panel/)).toHaveLength(3);
  await waitFor(() => expect(screen.getAllByText(/Panel/)).toHaveLength(6));
  expect(order.slice(3)).toEqual([3, 4, 5]);
});

it('keeps the bars of a long history wide enough to see', () => {
  const { container } = render(<StreakProgress trades={makeTrades(497)} />);
  expect(container.querySelectorAll('.result-bars > span')).toHaveLength(100);
  expect(screen.getByTitle('Trade #497: 1R')).toBeTruthy();
  expect(screen.getByText(/your last 100 trades/)).toBeTruthy();
});
