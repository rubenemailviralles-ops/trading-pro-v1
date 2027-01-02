// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

it('keeps an uploaded picture when a system is added with pictures of its own', async () => {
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
