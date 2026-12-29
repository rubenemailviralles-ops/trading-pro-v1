// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { measureDay, useLossLimit } from './lossLimit';
import { LiveTrade } from './types';

// Two hours behind UTC, so the user's day and the UTC day differ
process.env.TZ = 'America/Noronha';
const NOW = Date.parse('2026-12-29T15:00:00Z');

let count = 0;
const trade = (rMultiple: number, over: Partial<LiveTrade> = {}): LiveTrade => ({
  id: `t${count++}`, systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, stopLoss: 99, status: rMultiple < 0 ? 'lost' : 'won',
  rMultiple, notes: '', date: '2026-12-29', time: '12:00', duration: 10, ...over,
});
const sent = (profit: number, riskPercent: number): Partial<LiveTrade> => ({
  broker: { key: 'k', name: 'Bybit', profit, live: { account: 'demo', symbol: 'BTCUSDT', openedAt: 0, risk: 100, riskPercent } },
});
const day = (trades: LiveTrade[], limit = 5, risk = 1) => measureDay(trades, limit, risk, NOW).day;

describe('the daily loss limit', () => {
  it('is a share of the account, so it depends on the risk of each trade', () => {
    const two = [trade(-1), trade(-1)];
    expect(day(two, 2, 1).isLocked).toBe(true);
    expect(day(two, 2, 0.5)).toMatchObject({ isLocked: false, resultR: -2, usedLimit: 0.5, message: '1.0% left before your loss limit' });
    expect(day([trade(-1, sent(-100, 3))], 3, 1).isLocked).toBe(true);
    expect(day([], 0)).toMatchObject({ isLocked: false, message: 'No loss limit set' });
  });

  it('counts sizes that were rounded down, and losses past the stop', () => {
    expect(day(Array.from({ length: 5 }, () => trade(-1, sent(-99.8, 0.9985)))).isLocked).toBe(true);
    expect(day(Array.from({ length: 4 }, () => trade(-1, sent(-99.8, 0.9985)))).isLocked).toBe(false);
    expect(day([trade(-1, sent(-520, 1))]).isLocked).toBe(true);
  });

  it('stays locked after a later win, but not when the win came first', () => {
    expect(day([trade(3, { time: '14:00' }), trade(-5, { time: '12:00' })])).toMatchObject({ isLocked: true, usedLimit: 1, resultR: -2 });
    expect(day([trade(3, { time: '11:00' }), trade(-5, { time: '12:00' })]).isLocked).toBe(false);
  });

  it('counts a trade on the day it closed, by the clock of the user', () => {
    expect(day([trade(-5, { date: '2026-12-28', time: '10:00', duration: 26 * 60 })]).isLocked).toBe(true);
    expect(day([trade(-5, { date: '2026-12-29', time: '01:00' })]).isLocked).toBe(false); // still the 28th here
    expect(day([trade(-5, { date: '2026-12-30', time: '01:00' })]).isLocked).toBe(true); // still the 29th here
    expect(day([trade(-5, { time: undefined })]).isLocked).toBe(true);
    expect(day([trade(-5, { status: 'active' })]).isLocked).toBe(false);
  });
});

describe('the lock', () => {
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ now: NOW }); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });
  const open = (trades: LiveTrade[], limit = 5) =>
    renderHook((p: { trades: LiveTrade[]; limit: number }) => useLossLimit(p.trades, p.limit, 1), { initialProps: { trades, limit } });
  const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  it('cannot be lifted by raising the limit or deleting a broker trade, also after a restart', () => {
    const trades = [trade(-5, sent(-500, 1))];
    const first = open(trades);
    pass(6000);
    first.rerender({ trades, limit: 20 });
    expect(first.result.current.isLocked).toBe(true);
    first.rerender({ trades: [], limit: 20 });
    expect(first.result.current.isLocked).toBe(true);
    cleanup();
    expect(open([], 20).result.current).toMatchObject({ isLocked: true, message: expect.stringContaining('5%') });
  });

  it('is lifted when a mistyped result is corrected', () => {
    const typo = trade(-50);
    const { result, rerender } = open([typo]);
    pass(6000);
    expect(result.current.isLocked).toBe(true);
    rerender({ trades: [{ ...typo, rMultiple: -0.5 }], limit: 5 });
    expect(result.current.isLocked).toBe(false);
    expect(localStorage.getItem('loss_limit_lock')).toBeNull();
  });

  it('does not stick while a higher limit is still being typed', () => {
    const trades = [trade(-1.5)];
    const { result, rerender } = open(trades);
    rerender({ trades, limit: 1 });
    pass(1000);
    rerender({ trades, limit: 10 });
    pass(6000);
    expect(result.current.isLocked).toBe(false);
  });

  it('opens again at midnight without a restart', () => {
    const { result } = open([trade(-5)]);
    pass(6000);
    pass(10.9 * 3_600_000); // 23:54 here
    expect(result.current.isLocked).toBe(true);
    pass(0.2 * 3_600_000);
    expect(result.current).toMatchObject({ isLocked: false, resultR: 0, message: '5.0% left before your loss limit' });
    expect(localStorage.getItem('loss_limit_lock')).toBeNull();
  });
});
