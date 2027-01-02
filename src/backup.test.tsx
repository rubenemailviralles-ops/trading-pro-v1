// @vitest-environment jsdom
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataKey } from './storage';
import { BacktestTrade, JournalEntry, LiveTrade, TradingSystem } from './types';

// The first test loads the whole app, which can take over five seconds on a busy machine
vi.setConfig({ testTimeout: 20_000 });

// These tests drive the real app through its Settings window, so they check what
// a trader would see rather than how the code is organised.

const makeTrade = (id: string): BacktestTrade => ({
  id,
  tradeNumber: 1,
  outcome: 'win',
  rMultiple: 2.5,
  notes: `note for ${id}`,
  date: '2026-05-01',
  time: '09:00',
});

const makeSystem = (id: string, name: string): TradingSystem => ({
  id,
  name,
  description: `${name} description`,
  notes: `${name} notes`,
  images: [],
  backtests: [makeTrade(`${id}-trade`)],
  createdAt: '2026-05-01T00:00:00.000Z',
});

const makeLiveTrade = (id: string, systemId: string): LiveTrade => ({
  id,
  systemId,
  tradeNumber: 1,
  pair: 'EUR/USD',
  direction: 'long',
  entryPrice: 1.1,
  stopLoss: 1.09,
  status: 'won',
  rMultiple: 2,
  notes: `note for ${id}`,
  date: '2026-05-02',
  time: '10:00',
});

const makeJournals = (text: string): Record<string, JournalEntry> => ({
  '2026-05-02': {
    date: '2026-05-02',
    personalJournal: text,
    marketOpenThoughts: '',
    tradeExecutionThoughts: '',
    endOfDayAnalysis: '',
  },
});

const makeVault = (label: string) => ({
  systems: [makeSystem(`${label}-system`, `${label} system`)],
  liveTrades: [makeLiveTrade(`${label}-live`, `${label}-system`)],
  journals: makeJournals(`${label} journal`),
});

type Vault = ReturnType<typeof makeVault>;

// Written the way older versions saved it, so these tests also cover moving that
// data into IndexedDB.
const saveToBrowser = (vault: Vault) => {
  localStorage.setItem('trading_systems_data', JSON.stringify(vault.systems));
  localStorage.setItem('live_trades_data', JSON.stringify(vault.liveTrades));
  localStorage.setItem('trading_journals_data', JSON.stringify(vault.journals));
};

// Loads the storage code afresh, as a new page would, and returns what it finds.
const readSaved = async (key: DataKey) => {
  vi.resetModules();
  const storage = await import('./storage');
  await storage.loadAppData();
  return storage.readData(key);
};

const openSettings = () => fireEvent.click(screen.getByTitle('Open Application Settings'));

// Clicks Backup JSON and returns the text of the file the trader would download.
const downloadBackup = async (): Promise<string> => {
  const createObjectURL = vi.mocked(URL.createObjectURL);
  createObjectURL.mockClear();
  openSettings();
  fireEvent.click(screen.getByText('Backup JSON'));
  expect(createObjectURL).toHaveBeenCalledOnce();
  const blob = createObjectURL.mock.calls[0][0] as Blob;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
};

const uploadBackup = (contents: string) => {
  openSettings();
  const input = screen.getByLabelText(/Restore JSON/);
  const file = new File([contents], 'backup.json', { type: 'application/json' });
  fireEvent.change(input, { target: { files: [file] } });
};

// Opens the page: a new app with nothing in memory, reading what is in storage.
const openApp = async () => {
  cleanup();
  vi.resetModules();
  const { loadAppData } = await import('./storage');
  await loadAppData();
  const { default: App } = await import('./App');
  render(<App />);
};

// Closes the page once its saves are written, then opens it again.
const reloadApp = async () => {
  const { flush } = await import('./storage');
  await flush();
  await openApp();
};

// Set when the app announces success, its last step before asking the browser to
// reload. A real reload drops anything not saved yet, so from that moment every
// further write is refused here too.
let unfreezeStorage: (() => void) | null = null;

const freezeStorage = () => {
  const refuse = () => { throw new Error('The page is already reloading'); };
  const spies = [
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(refuse),
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse),
  ];
  unfreezeStorage = () => spies.forEach(spy => spy.mockRestore());
};

// Uploads a valid backup and follows the reload the app asks for.
const restoreBackup = async (contents: string) => {
  uploadBackup(contents);
  await waitFor(() => expect(unfreezeStorage).not.toBeNull());
  cleanup();
  unfreezeStorage!();
  await openApp();
};

beforeEach(() => {
  localStorage.clear();
  unfreezeStorage = null;
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('alert', vi.fn((message: string) => {
    if (message.includes('restored successfully')) freezeStorage();
  }));
  URL.createObjectURL = vi.fn(() => 'blob:backup');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('saving', () => {
  it('keeps systems, live trades and journals across a reload', async () => {
    const vault = makeVault('Mine');
    saveToBrowser(vault);

    await openApp();
    await reloadApp();

    expect(screen.getAllByText('Mine system').length).toBeGreaterThan(0);
    expect(await readSaved('trading_systems_data')).toEqual(vault.systems);
    expect(await readSaved('live_trades_data')).toEqual(vault.liveTrades);
    expect(await readSaved('trading_journals_data')).toEqual(vault.journals);
  });

  it('saves a journal entry as it is typed and shows it after a reload', async () => {
    await openApp();
    fireEvent.click(screen.getByText('Journal'));
    fireEvent.change(await screen.findByPlaceholderText(/^Log sleep quality/), {
      target: { value: 'Slept well, no rush today' },
    });

    await reloadApp();
    fireEvent.click(screen.getByText('Journal'));

    expect(await screen.findByDisplayValue('Slept well, no rush today')).toBeTruthy();
  });

  it('warns when a save fails, keeps the earlier data and saves on retry', async () => {
    const vault = makeVault('Mine');
    saveToBrowser(vault);
    await openApp();
    const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('Storage is full', 'QuotaExceededError');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    fireEvent.click(screen.getByText('Journal'));
    fireEvent.change(await screen.findByPlaceholderText(/^Log sleep quality/), {
      target: { value: 'Written while storage was full' },
    });

    expect(await screen.findByText('Your latest changes are not saved')).toBeTruthy();
    full.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText('Your latest changes are not saved')).toBeNull());

    const journals = await readSaved('trading_journals_data');
    expect(journals).toMatchObject(vault.journals);
    expect(JSON.stringify(journals)).toContain('Written while storage was full');
  });
});

describe('backup and restore', () => {
  it('puts systems, live trades and journals in the backup file', async () => {
    const vault = makeVault('Mine');
    saveToBrowser(vault);
    await openApp();

    expect(JSON.parse(await downloadBackup())).toMatchObject(vault);
  });

  it('restores live trades from a backup file', async () => {
    const backup = makeVault('Backup');
    saveToBrowser(makeVault('Current'));
    await openApp();

    await restoreBackup(JSON.stringify(backup));

    expect(await readSaved('live_trades_data')).toEqual(backup.liveTrades);
  });

  it('restores systems from a backup file', async () => {
    const backup = makeVault('Backup');
    saveToBrowser(makeVault('Current'));
    await openApp();

    await restoreBackup(JSON.stringify(backup));

    expect(await readSaved('trading_systems_data')).toEqual(backup.systems);
  });

  it('restores journals from a backup file', async () => {
    const backup = makeVault('Backup');
    saveToBrowser(makeVault('Current'));
    await openApp();

    await restoreBackup(JSON.stringify(backup));

    expect(await readSaved('trading_journals_data')).toEqual(backup.journals);
  });

  it('leaves saved data alone when the file is not a valid backup', async () => {
    const vault = makeVault('Current');
    saveToBrowser(vault);
    await openApp();

    uploadBackup('this is not JSON');
    await waitFor(() =>
      expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('Failed to restore')),
    );
    await reloadApp();

    expect(await readSaved('trading_systems_data')).toEqual(vault.systems);
    expect(await readSaved('live_trades_data')).toEqual(vault.liveTrades);
    expect(await readSaved('trading_journals_data')).toEqual(vault.journals);
  });

  it('carries written reviews, but never the AI key or its switch', async () => {
    saveToBrowser(makeVault('mine'));
    localStorage.setItem('weekly_reviews', '{"2026-12-21":{}}');
    localStorage.setItem('trade_questions', '[]');
    localStorage.setItem('anthropic_api_key', 'sk-secret');
    localStorage.setItem('ai_review_on', 'true');
    await openApp();
    const backup = await downloadBackup();
    expect(JSON.parse(backup).localData.weekly_reviews).toBe('{"2026-12-21":{}}');
    expect(JSON.parse(backup).localData.trade_questions).toBe('[]');
    expect(backup).not.toContain('sk-secret');
    expect(backup).not.toContain('ai_review_on');
  });
});

describe('clearing live trades', () => {
  const clear = () => {
    openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  };

  it('deletes every live trade for good and keeps everything else', async () => {
    const vault = makeVault('Mine');
    saveToBrowser(vault);
    localStorage.setItem('account_balance', '5000');
    await openApp();

    clear();
    fireEvent.click(screen.getByRole('button', { name: 'Delete 1 live trade' }));
    expect(screen.getByText('1 live trade deleted.')).toBeTruthy();
    await reloadApp();

    expect(await readSaved('live_trades_data')).toEqual([]);
    expect(await readSaved('trading_systems_data')).toEqual(vault.systems);
    expect(await readSaved('trading_journals_data')).toEqual(vault.journals);
    expect(localStorage.getItem('account_balance')).toBe('5000');
  });

  it('deletes nothing when cancelled', async () => {
    const vault = makeVault('Mine');
    saveToBrowser(vault);
    await openApp();

    clear();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await reloadApp();

    expect(await readSaved('live_trades_data')).toEqual(vault.liveTrades);
  });

  it('keeps trades still open at a broker, and stops deleted Bybit trades from being imported again', async () => {
    const vault = makeVault('Mine');
    const closed: LiveTrade = { ...makeLiveTrade('closed', 'Mine-system'), broker: { key: 'bybit:closed', name: 'Bybit' } };
    const open: LiveTrade = {
      ...makeLiveTrade('open', 'Mine-system'), status: 'active',
      broker: { key: 'bybit:open', name: 'Bybit', live: { account: 'real', symbol: 'BTCUSDT', openedAt: 0, risk: 10 } },
    };
    saveToBrowser({ ...vault, liveTrades: [closed, open, ...vault.liveTrades] });
    await openApp();

    clear();
    expect(screen.getByText(/1 live trade still open at your broker will stay/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete 2 live trades' }));
    await reloadApp();

    expect(await readSaved('live_trades_data')).toMatchObject([{ id: 'open' }]);
    expect(JSON.parse(localStorage.getItem('broker_deleted_trades')!)).toEqual(['bybit:closed']);
  });
});

describe('the app open in two tabs', () => {
  // Loads the storage code a second time, as another tab would
  const openOtherTab = async () => {
    vi.resetModules();
    const storage = await import('./storage');
    await storage.loadAppData();
    return storage;
  };

  it('keeps the trades and journal of both tabs, and shows them in the open one', async () => {
    saveToBrowser(makeVault('Mine'));
    await openApp();
    const other = await openOtherTab();
    other.saveData('live_trades_data', [{ ...makeLiveTrade('other-live', 'Mine-system'), pair: 'GBP/JPY' }, ...other.readData<LiveTrade[]>('live_trades_data')!]);
    other.saveData('trading_journals_data', { ...other.readData<object>('trading_journals_data'), ...{ '2026-05-03': { ...makeJournals('From the other tab')['2026-05-02'], date: '2026-05-03' } } });
    expect(await other.flush()).toBe(true);

    fireEvent.click(screen.getByText('Journal'));
    fireEvent.change(await screen.findByPlaceholderText(/^Log sleep quality/), { target: { value: 'From this tab' } });
    await waitFor(async () => {
      const journals = JSON.stringify(await readSaved('trading_journals_data'));
      expect(journals).toContain('From the other tab');
      expect(journals).toContain('From this tab');
    });
    expect((await readSaved('live_trades_data') as LiveTrade[]).map(t => t.id)).toEqual(['other-live', 'Mine-live']);
    fireEvent.click(screen.getByText('Notes'));
    expect((await screen.findAllByText(/GBP\/JPY/)).length).toBeGreaterThan(0);
  });
});

describe('files that are not a good backup', () => {
  it('changes nothing for a file of something else, and repairs damaged records of a real one', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const mine = makeVault('Mine');
    saveToBrowser(mine);
    await openApp();
    uploadBackup('{"hello": 1}');
    await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('not a backup')));
    expect(await readSaved('live_trades_data')).toEqual(mine.liveTrades);

    fireEvent.change(screen.getByLabelText(/Restore JSON/), { target: { files: [new File([JSON.stringify({ systems: [null, { ...mine.systems[0], backtests: null }], liveTrades: [null, { id: 'x', pair: null }] })], 'b.json')] } });
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Backup restored successfully!'));
    expect(await readSaved('trading_systems_data')).toEqual([{ ...mine.systems[0], backtests: [] }]);
    await openApp(); // used to leave an empty page
    expect(screen.getAllByText(/Mine system/).length).toBeGreaterThan(0);
  });
});
