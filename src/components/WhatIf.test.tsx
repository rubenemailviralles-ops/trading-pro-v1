// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LiveTrade } from '../types';
import { AgainButton, LossesButton } from './TradeAgain';
import { WhatIf } from './WhatIf';

const trade = (id: string, r: number, time: string, change: Partial<LiveTrade> = {}): LiveTrade => ({
  id, systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, stopLoss: 90, exitPrice: 100 + r * 10,
  status: r > 0 ? 'won' : 'lost', rMultiple: r, notes: '', date: '2026-03-02', time, duration: 5, ...change,
});
// Live trades are kept newest first
const trades = [trade('d', -2, '11:00', { tags: ['News'] }), trade('c', -1, '10:00'), trade('b', -1, '09:00'), trade('a', 3, '08:00')];

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('shows the difference in R, and answers again for another rule', () => {
  render(<WhatIf trades={trades} />);
  expect(screen.getByRole('status').textContent).toContain('+2.00Rbetter with this rule, with 1 trade not taken');
  fireEvent.change(screen.getByLabelText('Losses'), { target: { value: '1' } });
  expect(screen.getByRole('status').textContent).toContain('+3.00R');
  fireEvent.change(screen.getByLabelText('Losses'), { target: { value: '5' } });
  expect(screen.getByRole('status').textContent).toContain('No change');
  fireEvent.change(screen.getByLabelText('Rule to change'), { target: { value: 'leave' } });
  fireEvent.change(screen.getByLabelText('Trades to leave out'), { target: { value: 'tag|News' } });
  const row = within(screen.getByText('Net result').closest('tr')!);
  expect(row.getByText('-1.00R')).toBeTruthy();
  expect(row.getByText('+1.00R')).toBeTruthy();
  expect(screen.getByText(/4 trades can't prove a rule/)).toBeTruthy();
});

it('loads no prices until it is asked to', () => {
  const fetched = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal('fetch', fetched);
  render(<WhatIf trades={trades} />);
  fireEvent.change(screen.getByLabelText('Rule to change'), { target: { value: 'hold' } });
  expect(fetched).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Replay my trades'));
  expect(fetched).toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toContain('Replaying trade 1 of 4');
});

it('offers losses to trade again only when there are some with prices', () => {
  const { rerender } = render(<LossesButton losses={trades.slice(0, 3)} onAnswer={() => {}} />);
  expect(screen.getByText('Trade 3 losses again')).toBeTruthy();
  rerender(<LossesButton losses={[trade('x', -1, '')]} onAnswer={() => {}} />);
  expect(screen.queryByRole('button')).toBeNull();
  rerender(<AgainButton trade={trade('y', -1, '08:00', { again: { r: null, at: 1 } })} onAnswer={() => {}} />);
  expect(screen.getByRole('button').title).toContain('Last time: skipped');
});
