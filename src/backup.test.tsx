// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { BacktestTrade, JournalEntry, LiveTrade, TradingSystem } from './types';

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

const saveToBrowser = (vault: Vault) => {
  localStorage.setItem('trading_systems_data', JSON.stringify(vault.systems));
  localStorage.setItem('live_trades_data', JSON.stringify(vault.liveTrades));
  localStorage.setItem('trading_journals_data', JSON.stringify(vault.journals));
};

const readSaved = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');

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

// A browser reload: a new app reading the same storage.
const reloadApp = () => {
  cleanup();
  render(<App />);
};

// What was in storage when the app announced success, its last step before
// asking the browser to reload.
let storageAtReload: Record<string, string> | null = null;

// Uploads a valid backup and follows the reload the app asks for. A real reload
// drops any state React has not saved yet, so anything written to storage after
// that moment is discarded here too.
const restoreBackup = async (contents: string) => {
  uploadBackup(contents);
  await waitFor(() => expect(storageAtReload).not.toBeNull());
  cleanup();
  localStorage.clear();
  Object.entries(storageAtReload!).forEach(([key, value]) => localStorage.setItem(key, value));
  render(<App />);
};

beforeEach(() => {
  localStorage.clear();
  storageAtReload = null;
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('alert', vi.fn((message: string) => {
    if (message.includes('restored successfully')) storageAtReload = { ...localStorage };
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
  it('keeps systems, live trades and journals across a reload', () => {
    const vault = makeVault('Mine');
    saveToBrowser(vault);

    render(<App />);
    reloadApp();

    expect(screen.getAllByText('Mine system').length).toBeGreaterThan(0);
    expect(readSaved('trading_systems_data')).toEqual(vault.systems);
    expect(readSaved('live_trades_data')).toEqual(vault.liveTrades);
    expect(readSaved('trading_journals_data')).toEqual(vault.journals);
  });

  it('saves a journal entry as it is typed and shows it after a reload', () => {
    render(<App />);
    fireEvent.click(screen.getByText('TRADING JOURNAL'));
    fireEvent.change(screen.getByPlaceholderText(/^Log sleep quality/), {
      target: { value: 'Slept well, no rush today' },
    });

    reloadApp();
    fireEvent.click(screen.getByText('TRADING JOURNAL'));

    expect(screen.getByDisplayValue('Slept well, no rush today')).toBeTruthy();
  });
});

describe('backup and restore', () => {
  it('puts systems, live trades and journals in the backup file', async () => {
    const vault = makeVault('Mine');
    saveToBrowser(vault);
    render(<App />);

    expect(JSON.parse(await downloadBackup())).toMatchObject(vault);
  });

  it('restores live trades from a backup file', async () => {
    const backup = makeVault('Backup');
    saveToBrowser(makeVault('Current'));
    render(<App />);

    await restoreBackup(JSON.stringify(backup));

    expect(readSaved('live_trades_data')).toEqual(backup.liveTrades);
  });

  // KNOWN BUG: restore writes systems and journals under storage keys the app
  // never reads (trading_systems_data_v3 and trading_journals), so the old ones
  // come back after the reload. `it.fails` passes only while the bug exists. Once
  // restore is fixed these two go red: change `it.fails` to `it`.
  it.fails('restores systems from a backup file', async () => {
    const backup = makeVault('Backup');
    saveToBrowser(makeVault('Current'));
    render(<App />);

    await restoreBackup(JSON.stringify(backup));

    expect(readSaved('trading_systems_data')).toEqual(backup.systems);
  });

  it.fails('restores journals from a backup file', async () => {
    const backup = makeVault('Backup');
    saveToBrowser(makeVault('Current'));
    render(<App />);

    await restoreBackup(JSON.stringify(backup));

    expect(readSaved('trading_journals_data')).toEqual(backup.journals);
  });

  it('leaves saved data alone when the file is not a valid backup', async () => {
    const vault = makeVault('Current');
    saveToBrowser(vault);
    render(<App />);

    uploadBackup('this is not JSON');
    await waitFor(() =>
      expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('Failed to restore')),
    );
    reloadApp();

    expect(readSaved('trading_systems_data')).toEqual(vault.systems);
    expect(readSaved('live_trades_data')).toEqual(vault.liveTrades);
    expect(readSaved('trading_journals_data')).toEqual(vault.journals);
  });
});
