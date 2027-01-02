// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Drawing } from 'lightweight-charts-drawing';
import { MorningPage } from '../components/MorningPage';
import { measureProp } from '../guards/prop';
import { PROP_PRESETS, type PropAccount } from '../guards/settings';
import type { Candle } from '../replay/engine';
import type { LiveTrade } from '../types';
import { dayNews, distanceTo, focusIdeas, roomLeft, usualDay, weekOf } from './morning';
import { FOCUS_SETTING, opensFirst, readFocus, rememberSeen, saveFocus, saveMorningSwitch } from './settings';

const HOUR = 3600;
/** Ten days that each move from 95 to 105, now at 100 */
const hours: Candle[] = Array.from({ length: 240 }, (_, i) => ({ time: 20_000 * 86_400 + i * HOUR, open: 100, close: 100, high: i % 24 === 3 ? 105 : 101, low: i % 24 === 9 ? 95 : 99, volume: 1 }));
vi.mock('../replay/prices', async original => ({ ...await original<object>(), loadLatest: vi.fn(async () => hours) }));

beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); })); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const trade = (change: Partial<LiveTrade> = {}): LiveTrade => ({
  id: 'a', systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 98, stopLoss: 97, status: 'active', notes: '', date: '2027-01-01', time: '08:00', ...change,
});
const line = (price: number, id = 'd'): Drawing => ({ id, kind: 'horizontal-line', points: [{ time: 1, price }], style: {} }) as unknown as Drawing;
const today = { resultR: -1, closedCount: 1, usedLimit: 0.2, isLocked: false, message: '' };

it('opens first once a day, only with something to show, and not when switched off', () => {
  const morning = new Date(2027, 0, 1, 7);
  expect(opensFirst(false, morning)).toBe(false);
  expect(opensFirst(true, morning)).toBe(true);
  rememberSeen(morning);
  expect(opensFirst(true, new Date(2027, 0, 1, 22))).toBe(false);
  expect(opensFirst(true, new Date(2027, 0, 2, 6))).toBe(true);
  saveMorningSwitch(false);
  expect(opensFirst(true, new Date(2027, 0, 2, 6))).toBe(false);
});

it('keeps a focus for each week, and suggests last week’s and repeated mistakes', () => {
  const week = weekOf(new Date(2027, 0, 3, 12)); // a Sunday still belongs to the week before it
  expect(week).toBe('2026-12-28');
  saveFocus('2026-12-21', 'Wait for the close');
  saveFocus(week, '  Two trades a day ');
  expect(readFocus()).toEqual({ '2026-12-21': 'Wait for the close', [week]: 'Two trades a day' });
  const lost = ['2026-12-21', '2026-12-22'].map((date, i) => trade({ id: `m${i}`, date, status: 'lost', rMultiple: -1, mistakes: ['Moved my stop'] }));
  expect(focusIdeas(lost, [], {}, week)).toEqual(['Wait for the close', 'Avoid this mistake: Moved my stop']);
  saveFocus(week, '');
  expect(readFocus()[week]).toBeUndefined();
  localStorage.setItem(FOCUS_SETTING, '{"2026-12-28": 5, "x"');
  expect(readFocus()).toEqual({});
});

it('measures the room left with the open trades taken off', () => {
  expect(roomLeft([trade()], 5, 0.2, 1)).toEqual({ left: 4, atRisk: 1, unknown: 0, losses: 3 });
  // A stop past the entry cannot lose, and one without a stop is not known
  expect(roomLeft([trade({ chart: { stop: 99, since: 0 } }), trade({ stopLoss: undefined })], 5, 0, 1)).toEqual({ left: 5, atRisk: 0, unknown: 1, losses: 5 });
  expect(roomLeft([trade(), trade()], 2, 0.5, 1).losses).toBe(0);
});

it('calls an alert close when the market usually moves that far in a day', () => {
  expect(usualDay(hours)).toBe(10);
  const scale = { candles: [], seconds: HOUR, isLog: false };
  expect(distanceTo(line(108), scale, 100, 10, 0)).toMatchObject({ price: 108, percent: 8, isAbove: true, isClose: true });
  expect(distanceTo(line(85), scale, 100, 10, 0)).toMatchObject({ isAbove: false, isClose: false });
});

it('lists the news of the day on the chosen clock', () => {
  const at = (text: string) => Date.parse(text) / 1000;
  const event = (time: string, title: string) => ({ time: at(time), title, currency: 'USD' });
  const file = { version: 1 as const, sources: [{ id: 'x', name: 'X', currency: 'USD', covers: '', url: 'https://x', isAutomatic: true, checkedAt: 0, until: 0, events: [event('2027-01-04T01:00Z', 'GDP'), event('2027-01-04T19:00Z', 'Jobs report'), event('2027-01-05T13:30Z', 'CPI')] }] };
  const titles = (zone: string) => { const { today: list, next } = dayNews(file, ['USD'], zone, at('2027-01-04T12:00Z')); return [list.map(e => e.title), next?.title]; };
  expect(titles('UTC')).toEqual([['GDP', 'Jobs report'], 'CPI']);
  expect(titles('America/New_York')).toEqual([['Jobs report'], 'CPI']);
});

it('shows everything on one page', async () => {
  localStorage.setItem('saved_charts', JSON.stringify({ charts: [{ id: 'c', name: 'C', marketId: 'btc', timeframeId: '1h', drawings: [line(103, 'near'), line(150, 'far')], updatedAt: 1 }] }));
  const alert = (drawingId: string) => ({ id: drawingId, kind: 'line', marketId: 'btc', timeframeId: '1h', chartId: 'c', drawingId, armedAt: 1, isOn: true });
  localStorage.setItem('price_alerts', JSON.stringify([alert('far'), alert('near')]));
  const openSettings = vi.fn();
  const page = (limit: number) => <MorningPage trades={[trade()]} systems={[]} today={today} limit={limit} riskPerTrade={1} onStart={() => {}} onOpenSettings={openSettings} />;
  const { rerender } = render(page(5));
  expect(await screen.findByText('+2.00R')).toBeTruthy();
  expect(screen.getByText('3.00% above')).toBeTruthy();
  expect(screen.queryByText('50.00% above')).toBeNull();
  fireEvent.click(screen.getByText('Show the alert that is further away'));
  expect(screen.getByText('50.00% above')).toBeTruthy();
  expect(screen.getByText(/After that there is room for 3 more losses of 1%/)).toBeTruthy();
  expect(screen.getByText('Today’s news')).toBeTruthy();

  fireEvent.change(screen.getByLabelText('Your focus this week', { selector: 'input' }), { target: { value: 'Be patient' } });
  fireEvent.click(screen.getByText('Save'));
  expect(screen.getByText('Be patient')).toBeTruthy();
  expect(readFocus()[weekOf(new Date())]).toBe('Be patient');

  rerender(page(0));
  fireEvent.click(screen.getByText('Set a limit'));
  expect(openSettings).toHaveBeenCalled();
});

it('shows what is left in the prop firm account', () => {
  const account: PropAccount = { ...PROP_PRESETS[0].rules, id: 'a', name: 'My challenge', size: 100_000, currency: 'USD', risk: 1, stopAt: 80, since: '2027-01-01', startBalance: 100_000 };
  const page = (trades: LiveTrade[]) => <MorningPage trades={[]} systems={[]} today={today} prop={{ account, state: measureProp(account, trades, Date.now()) }} limit={0} riskPerTrade={1} onStart={() => {}} onOpenSettings={() => {}} />;
  const { container } = render(page([]));
  expect(screen.getByText('My challenge')).toBeTruthy();
  expect(container.textContent).toContain('$5,000 left today');
  expect(container.textContent).toContain('$10,000 left in total');
});
