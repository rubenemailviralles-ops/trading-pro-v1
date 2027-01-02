// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The first test loads the whole app, which can take over five seconds on a busy machine
vi.setConfig({ testTimeout: 20_000 });

const system = { id: 's1', name: 'London breakout', description: '', notes: '', images: [], createdAt: '2026-05-01T00:00:00.000Z', backtests: [{ id: 'b1', tradeNumber: 1, pair: 'GBP/USD', direction: 'short', outcome: 'win', rMultiple: 2, notes: '' }] };
const live = [
  { id: 'l1', systemId: 's1', tradeNumber: 1, pair: 'EUR/USD', direction: 'long', entryPrice: 1, status: 'won', rMultiple: 1, notes: 'Waited for the close', date: '2026-05-02' },
  { id: 'l2', systemId: 's1', tradeNumber: 2, pair: 'XAU/USD', direction: 'short', entryPrice: 2600, stopLoss: 2610, status: 'active', notes: '', date: '2026-05-03' },
];

const open = async (isPhone: boolean) => {
  window.matchMedia = vi.fn((query: string) => ({ matches: query.includes('max-width') === isPhone, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never;
  vi.resetModules();
  const storage = await import('./storage');
  await storage.loadAppData();
  const { default: App } = await import('./App');
  render(<App />);
};
const press = (name: string | RegExp, within_?: HTMLElement) => fireEvent.click((within_ ? within(within_) : screen).getAllByRole('button', { name })[0]);
const go = (tab: string) => fireEvent.click(document.querySelector(`button[data-tab="${tab}"]`)!);
const panels = () => [...document.querySelectorAll('.dashboard .panel')].map(p => p.id.replace('block-', ''));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('trading_systems_data', JSON.stringify([system]));
  localStorage.setItem('live_trades_data', JSON.stringify(live));
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.scrollTo = vi.fn() as never;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('keeps every live panel within one click, and remembers the view', async () => {
  await open(false);
  fireEvent.keyDown(window, { key: '2' });
  const views = () => document.querySelector<HTMLElement>('.result-views')!;
  await waitFor(() => expect(views().textContent).toContain('History'));
  const seen = new Set<string>();
  for (const name of ['Trade', 'History', 'Results', 'Timing']) {
    press(name, views());
    panels().forEach(id => seen.add(id));
  }
  press('Everything', views());
  expect([...seen].sort()).toEqual([...new Set(panels())].sort());
  expect(localStorage.getItem('live_view')).toContain('all');
});

it('reaches every page from the bar of a phone', async () => {
  await open(true);
  const bar = document.querySelector<HTMLElement>('.mobile-nav')!;
  expect(within(bar).queryByText('Trade notes')).toBeNull();
  for (const page of ['Morning page', 'Trade notes', 'Review']) {
    press('More', bar);
    press(page, bar);
    expect(document.querySelector('.mobile-header h1')!.textContent).toBe(page);
    expect(document.querySelector('#more-pages')).toBeNull();
  }
  press('More', bar);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(document.querySelector('#more-pages')).toBeNull();
});

it('opens a noted trade on a phone and goes back to the list', async () => {
  await open(true);
  press('More');
  go('notes');
  const page = await waitFor(() => { const found = document.querySelector<HTMLElement>('.notes-page'); expect(found).toBeTruthy(); return found!; });
  expect(page.dataset.picked).toBe('false');
  press(/EUR\/USD/, page);
  expect(page.dataset.picked).toBe('true');
  expect(within(page).getByDisplayValue('Waited for the close')).toBeTruthy();
  press('All trades', page.querySelector<HTMLElement>('.notes-trade')!);
  expect(page.dataset.picked).toBe('false');
});

it('opens a closed trade from its row on a phone', async () => {
  await open(true);
  go('backtesting');
  const row = await waitFor(() => { const found = document.querySelector<HTMLElement>('.trade-row'); expect(found).toBeTruthy(); return found!; });
  expect(row.textContent).toContain('GBP/USD');
  expect(row.textContent).toContain('Sell');
  expect(row.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(row);
  expect(row.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByDisplayValue('GBP/USD')).toBeTruthy();
});

it('names the panels of a saved layout the way the app does now', async () => {
  localStorage.setItem('app_block_layouts', JSON.stringify([{ id: 'system-details', name: 'System Details', visible: true, color: '#27272a', neon: false, order: 5, tab: 'backtesting', zone: 'top' }]));
  await open(false);
  fireEvent.click(screen.getByTitle('Open Application Settings'));
  press(/layout/i, document.querySelector<HTMLElement>('#settings-modal')!);
  const layout = screen.getByRole('dialog', { name: 'Change the layout' });
  expect(within(layout).getByText('Summary')).toBeTruthy();
  expect(within(layout).queryByText('System Details')).toBeNull();
});

/** Pictures load here only when their type says so, as a browser does with their content. */
const loadPictures = () => vi.stubGlobal('Image', class {
  naturalWidth = 100;
  naturalHeight = 50;
  onload = () => {};
  onerror = () => {};
  set src(source: string) { queueMicrotask(() => (source.startsWith('data:image/') ? this.onload() : this.onerror())); }
});

it('shows the pictures that the trader added to a system, and nothing for the ready-made ones', async () => {
  const { SystemPictures } = await import('./components/SystemPictures');
  const { container, rerender } = render(<SystemPictures pictures={['breakout_pattern', 'data:image/png;base64,eA==', 'https://example.com/a.png']} />);
  expect([...container.querySelectorAll('img')].map(i => i.getAttribute('src'))).toEqual(['data:image/png;base64,eA==', 'https://example.com/a.png']);
  rerender(<SystemPictures pictures={['breakout_pattern', 'reversal_pattern']} />);
  expect(container.innerHTML).toBe('');
});

it('keeps pictures picked at the same moment, refuses other files, and keeps the ready-made ones when those are chosen', async () => {
  loadPictures();
  const { AddSystemModal } = await import('./components/AddSystemModal');
  const onSave = vi.fn();
  const { container } = render(<AddSystemModal onClose={() => {}} onSave={onSave} />);
  press('My own');
  const pick = (i: number, type = 'image/png') => fireEvent.change(screen.getByLabelText(`File for picture ${i}`), { target: { files: [new File([`x${i}`], 'a', { type })] } });
  pick(3, 'text/plain');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('could not be read'));
  pick(1); pick(2); pick(3);
  await waitFor(() => expect(container.querySelectorAll('img')).toHaveLength(3));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mine' } });
  fireEvent.change(screen.getByLabelText('What is the setup?'), { target: { value: 'Breakouts' } });
  press('Save system');
  expect(new Set(onSave.mock.lastCall![0].images.filter((i: string) => i.startsWith('data:image/png'))).size).toBe(3);
  press('Ready-made');
  press('Save system');
  expect(onSave.mock.lastCall![0].images).toEqual(['breakout_pattern', 'reversal_pattern', 'trend_pullback_pattern']);
});

it.each([['cleared', '', 'With notes'], ['changed so that the search no longer finds it', 'Sold the spike', 'All trades']])('goes on in the same trade when its note is %s', async (_, next, shown) => {
  const { TradingNotesCenter } = await import('./components/TradingNotesCenter');
  const trades = [3, 2, 1].map(n => ({ ...live[0], id: `n${n}`, tradeNumber: n, notes: `Waited ${n}` })) as never[];
  const Page = () => {
    const [list, setList] = useState<any[]>(trades);
    return <TradingNotesCenter systems={[system] as never} liveTrades={list} onUpdateLiveTrade={t => setList(all => all.map(x => (x.id === t.id ? t : x)))} />;
  };
  render(<Page />);
  press(new RegExp(`^${shown}`));
  fireEvent.change(screen.getByPlaceholderText('Search trades and notes'), { target: { value: 'Waited' } });
  press(/Waited 2/);
  const note = () => screen.getByLabelText<HTMLTextAreaElement>('Notes');
  fireEvent.change(note(), { target: { value: next } });
  expect(note().value).toBe(next);
  fireEvent.change(note(), { target: { value: 'New words' } });
  expect(screen.getByText('Waited 3')).toBeTruthy();
  expect(screen.getByText('Waited 1')).toBeTruthy();
  expect(screen.queryByText('Waited 2')).toBeNull();
});

it('refuses an Excel workbook instead of importing its bytes', async () => {
  const { ImportSpreadsheetModal } = await import('./components/ImportSpreadsheetModal');
  const { container } = render(<ImportSpreadsheetModal onClose={() => {}} />);
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['PK\u0003\u0004\u0014\0\u0006\0'], 'trades.csv')] } });
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('save it as CSV first'));
});

it('leaves out damaged weekly reviews', async () => {
  const { loadReviews } = await import('./reviewStore');
  const sound = { text: { headline: 'h', summary: 's', focus: ['f'], comments: {} }, costUsd: 0.1, fingerprint: 'x' };
  localStorage.setItem('weekly_reviews', JSON.stringify({ '2026-12-21': sound, '2026-12-14': {}, '2026-12-07': null, '2026-11-30': { text: 'x' } }));
  expect(loadReviews()).toEqual({ '2026-12-21': sound });
});

it('keeps an uploaded picture when a system is added with pictures of its own', async () => {
  loadPictures();
  const { AddSystemModal } = await import('./components/AddSystemModal');
  const onSave = vi.fn();
  render(<AddSystemModal onClose={() => {}} onSave={onSave} />);
  press('My own');
  fireEvent.change(screen.getByLabelText('File for picture 2'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mine' } });
  fireEvent.change(screen.getByLabelText('What is the setup?'), { target: { value: 'Breakouts' } });
  await waitFor(() => { press('Save system'); expect(onSave.mock.lastCall![0].images[1]).toMatch(/^data:image\/png/); });
  expect(onSave.mock.lastCall![0].images[0]).toBe('breakout_pattern');
});
