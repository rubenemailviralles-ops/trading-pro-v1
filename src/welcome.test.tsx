// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveTrade, TradingSystem } from './types';

vi.setConfig({ testTimeout: 20_000 });

const own: TradingSystem = {
  id: 'mine', name: 'My own way', description: '', notes: '', images: [], createdAt: '2026-05-01T00:00:00.000Z',
  backtests: [{ id: 'm1', tradeNumber: 1, outcome: 'win', rMultiple: 2, notes: 'note' }],
};
const live = { id: 'l1', systemId: 'system-1', tradeNumber: 1, pair: 'EUR/USD', direction: 'long', entryPrice: 1, status: 'won', rMultiple: 1, notes: '', date: '2026-05-02' } as LiveTrade;

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  globalThis.indexedDB = new IDBFactory();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as never;
  window.scrollTo = vi.fn() as never;
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(cleanup);

const openApp = async () => {
  const storage = await import('./storage');
  await storage.loadAppData();
  const { default: App } = await import('./App');
  render(<App />);
  return { systems: () => storage.readData<TradingSystem[]>('trading_systems_data')!, flush: storage.flush };
};
const press = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('the welcome', () => {
  it('starts empty with the name the user gives, and does not come back', async () => {
    const app = await openApp();
    press(/^Start empty/);
    fireEvent.change(screen.getByLabelText('Name of your system'), { target: { value: 'Gold at noon' } });
    press(/^Start my journal/);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(app.systems().map(s => [s.name, s.backtests.length])).toEqual([['Gold at noon', 0]]);
    expect(screen.queryByText(/These are sample trades/)).toBeNull();
    expect(screen.getByText('1 of 4 done')).toBeTruthy();
    await app.flush();
    cleanup();
    vi.resetModules();
    await openApp();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('marks the samples when looking around, and takes them out on request', async () => {
    const app = await openApp();
    press(/^Look around first/);
    expect(screen.getByText(/These are sample trades/)).toBeTruthy();
    expect(screen.getAllByText('Sample').length).toBeGreaterThan(0);
    press(/^Remove samples/);
    press(/^Start my journal/);
    expect(app.systems().map(s => s.name)).toEqual(['My first system']);
  });

  it('opens the existing import on a system of its own', async () => {
    const app = await openApp();
    press(/^Import my trades/);
    press(/^At my broker/);
    expect(await screen.findByLabelText('Broker history file', {}, { timeout: 10_000 })).toBeTruthy();
    expect(app.systems().map(s => s.name)).toEqual(['My trades']);
  });

  it('does not show to someone with trades, and keeps their trades when it is opened from Settings', async () => {
    localStorage.setItem('trading_systems_data', JSON.stringify([own]));
    const app = await openApp();
    expect(screen.queryByRole('dialog')).toBeNull();
    const openWelcome = () => { fireEvent.click(screen.getByTitle('Open Application Settings')); press(/^Open the welcome page/); };
    openWelcome();
    press(/^Look around first/);
    expect(app.systems()).toHaveLength(3);
    openWelcome();
    expect(within(screen.getByRole('dialog')).getByText(/Your own systems and trades stay/)).toBeTruthy();
    press(/^Start empty/);
    expect(app.systems()).toEqual([own]);
  });
});

describe('the first steps', () => {
  const steps = [
    { title: 'One', text: 'a', isDone: true, onPress: () => {} },
    { title: 'Two', text: 'b', isDone: false, onPress: () => {} },
  ];
  it('fold to one line with the next step, and open on a tap', async () => {
    const { FirstSteps } = await import('./components/FirstSteps');
    render(<FirstSteps steps={steps} onClose={() => {}} isFolded />);
    expect(screen.queryByText('One')).toBeNull();
    press(/^Two.*1 of 2 done/);
    expect(screen.getByText('One')).toBeTruthy();
    press(/^Your first steps/);
    expect(screen.queryByText('One')).toBeNull();
  });
  it('always show that everything is done', async () => {
    const { FirstSteps } = await import('./components/FirstSteps');
    render(<FirstSteps steps={steps.map(s => ({ ...s, isDone: true }))} onClose={() => {}} isFolded />);
    expect(screen.getByText(/You did it/)).toBeTruthy();
  });
});

describe('samples', () => {
  it('only takes out what the app made up', async () => {
    const { INITIAL_SYSTEMS } = await import('./data');
    const { isSampleTrade, withoutSamples } = await import('./welcome');
    expect(INITIAL_SYSTEMS.every(s => s.backtests.every(isSampleTrade))).toBe(true);
    expect(withoutSamples(INITIAL_SYSTEMS, [])).toEqual([]);

    const mixed = { ...INITIAL_SYSTEMS[0], backtests: [...INITIAL_SYSTEMS[0].backtests, own.backtests[0]] };
    expect(withoutSamples([mixed, own], []).map(s => s.backtests.map(t => t.id))).toEqual([['m1'], ['m1']]);
    const withRules = { ...INITIAL_SYSTEMS[1], rules: ['Wait for the close'] };
    expect(withoutSamples([withRules], [])).toEqual([{ ...withRules, backtests: [] }]);
    // A live trade needs its system
    expect(withoutSamples(INITIAL_SYSTEMS, [live]).map(s => s.id)).toEqual(['system-1']);
    expect(isSampleTrade({ ...INITIAL_SYSTEMS[0].backtests[0], tags: ['News'] })).toBe(false);
  });
});
