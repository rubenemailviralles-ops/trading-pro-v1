// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BacktestTrade, JournalEntry, LiveTrade, TradingSystem } from '../types';
import type { CloudApi } from './api';
import { fakeCloud } from './fakeCloud';

vi.stubGlobal('BroadcastChannel', undefined);

/** A phone or PC with its own storage. Every visit starts the app's code afresh, as opening the app does. */
const makeDevice = () => {
  const database = new IDBFactory();
  const local = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => { local.set(key, value); },
    get length() { return local.size; },
    key: (i: number) => [...local.keys()][i] ?? null,
    removeItem: (key: string) => { local.delete(key); },
  };
  const visit = async <T>(work: (app: { storage: typeof import('../storage'); sync: (api?: CloudApi) => Promise<void> }) => Promise<T> | T): Promise<T> => {
    vi.stubGlobal('indexedDB', database);
    vi.stubGlobal('localStorage', localStorage);
    vi.resetModules();
    const storage = await import('../storage');
    const { syncOnce } = await import('./sync');
    await storage.loadAppData();
    const result = await work({ storage, sync: (api = cloud.api) => syncOnce(api) });
    await storage.flush();
    return result;
  };
  return {
    local,
    visit,
    sync: () => visit(app => app.sync()),
    set: (data: { systems?: TradingSystem[]; live?: LiveTrade[]; journals?: Record<string, JournalEntry> }) => visit(({ storage }) => {
      if (data.systems) storage.saveData('trading_systems_data', data.systems);
      if (data.live) storage.saveData('live_trades_data', data.live);
      if (data.journals) storage.saveData('trading_journals_data', data.journals);
    }),
    get: () => visit(({ storage }) => ({
      systems: storage.readData<TradingSystem[]>('trading_systems_data') ?? [],
      live: storage.readData<LiveTrade[]>('live_trades_data') ?? [],
      journals: storage.readData<Record<string, JournalEntry>>('trading_journals_data') ?? {},
    })),
  };
};
type Device = ReturnType<typeof makeDevice>;

const backtest = (id: string, n: number, extra: Partial<BacktestTrade> = {}): BacktestTrade => ({ id, tradeNumber: n, outcome: 'win', rMultiple: 2, notes: '', date: '2026-05-01', time: `0${n % 10}:00`, ...extra });
const system = (id: string, backtests: BacktestTrade[] = []): TradingSystem => ({ id, name: id, description: '', notes: '', images: [], backtests, createdAt: '2026-05-01' });
const live = (id: string, extra: Partial<LiveTrade> = {}): LiveTrade => ({ id, systemId: 's1', tradeNumber: 1, pair: 'EUR/USD', direction: 'long', entryPrice: 1, stopLoss: 0.9, status: 'active', notes: '', date: '2026-05-02', time: '10:00', ...extra });
const day = (date: string, text: string): Record<string, JournalEntry> => ({ [date]: { date, personalJournal: text, marketOpenThoughts: '', tradeExecutionThoughts: '', endOfDayAnalysis: '' } });

let cloud: ReturnType<typeof fakeCloud>;
let pc: Device;
let phone: Device;
/** Enough rounds for every change to reach both. */
const settle = async () => { for (let i = 0; i < 2; i++) { await pc.sync(); await phone.sync(); } };
const expectSame = async () => {
  await settle();
  const [a, b] = [await pc.get(), await phone.get()];
  const sorted = (d: typeof a) => ({ ...d, live: [...d.live].sort((x, y) => (x.id < y.id ? -1 : 1)) });
  expect(sorted(b)).toEqual(sorted(a));
  const head = cloud.head();
  await settle();
  expect(cloud.head()).toBe(head); // nothing keeps going back and forth
  return b;
};
const ids = (list: { id: string }[]) => list.map(item => item.id).sort();

beforeEach(() => {
  cloud = fakeCloud();
  pc = makeDevice();
  phone = makeDevice();
});

describe('the first sync', () => {
  it('combines what two devices already hold', async () => {
    await pc.set({ systems: [system('s1', [backtest('b1', 1)])], live: [live('l1')], journals: day('2026-05-01', 'from the PC') });
    await phone.set({ systems: [system('s2', [backtest('b2', 1)])], live: [live('l2', { time: '11:00' })], journals: { ...day('2026-05-01', 'from the phone'), ...day('2026-05-03', 'later') } });
    const all = await expectSame();
    expect(ids(all.systems)).toEqual(['s1', 's2']);
    expect(ids(all.live)).toEqual(['l1', 'l2']);
    expect(all.live.map(t => t.tradeNumber).sort()).toEqual([1, 2]);
    expect(all.journals['2026-05-01'].personalJournal).toContain('from the PC');
    expect(all.journals['2026-05-01'].personalJournal).toContain('from the phone');
    expect(all.journals['2026-05-03'].personalJournal).toBe('later');
  });

  it('does not pile up the sample systems of a new device', async () => {
    const samples = async (device: Device) => {
      const { INITIAL_SYSTEMS } = await import('../data');
      await device.set({ systems: structuredClone(INITIAL_SYSTEMS) });
    };
    await samples(phone);
    await phone.sync();
    expect(ids((await phone.get()).systems)).toEqual(['system-1', 'system-2']);
    const { INITIAL_SYSTEMS } = await import('../data');
    await pc.set({ systems: [system('s1', [backtest('b1', 1)]), structuredClone(INITIAL_SYSTEMS[0])] });
    const all = await expectSame();
    expect(ids(all.systems)).toEqual(['s1', 'system-1']);
    expect(all.systems.find(s => s.id === 'system-1')!.backtests).toHaveLength(100);
  });

  it('keeps a trade once that both devices imported from the broker', async () => {
    const broker = { key: 'bybit:1', name: 'Bybit' };
    await pc.set({ systems: [system('s1')], live: [live('a', { broker, notes: 'my note' })] });
    await phone.set({ live: [live('b', { broker, status: 'won', exitPrice: 2, rMultiple: 3 })] });
    const all = await expectSame();
    expect(all.live).toHaveLength(1);
    expect(all.live[0]).toMatchObject({ status: 'won', exitPrice: 2, notes: 'my note' });
  });
});

describe('later changes', () => {
  beforeEach(async () => {
    await pc.set({ systems: [system('s1', [backtest('b1', 1), backtest('b2', 2)]), system('s2')], live: [live('l1'), live('l2', { tradeNumber: 2 })] });
    await settle();
  });
  const edit = async (device: Device, change: (data: Awaited<ReturnType<Device['get']>>) => void) => {
    const data = structuredClone(await device.get());
    change(data);
    await device.set(data);
  };

  it('brings new, changed and deleted trades to the other device', async () => {
    await edit(pc, d => { d.live[0].notes = 'moved my stop'; d.live = [live('l3', { tradeNumber: 3 }), d.live[0]]; });
    await settle();
    const all = await phone.get();
    expect(ids(all.live)).toEqual(['l1', 'l3']);
    expect(all.live.find(t => t.id === 'l1')!.notes).toBe('moved my stop');
  });

  it('keeps edits of both devices to one trade, made while offline', async () => {
    await edit(pc, d => { d.live[0].tags = ['News']; d.live[0].notes = 'PC'; });
    await edit(phone, d => { Object.assign(d.live.find(t => t.id === 'l1')!, { status: 'won', exitPrice: 2, notes: 'Phone' }); });
    const trade = (await expectSame()).live.find(t => t.id === 'l1')!;
    expect(trade).toMatchObject({ status: 'won', exitPrice: 2, tags: ['News'] });
    expect(trade.notes).toContain('PC');
    expect(trade.notes).toContain('Phone');
  });

  it('keeps backtests that both devices added, numbered in one line', async () => {
    await edit(pc, d => { d.systems[0].backtests.push(backtest('p3', 3)); });
    await edit(phone, d => { d.systems[0].backtests.push(backtest('q3', 3), backtest('q4', 4)); });
    const all = await expectSame();
    expect(ids(all.systems[0].backtests)).toEqual(['b1', 'b2', 'p3', 'q3', 'q4']);
    expect(all.systems[0].backtests.map(t => t.tradeNumber)).toEqual([1, 2, 3, 4, 5]);
  });

  it('keeps an edit when the other device deleted the trade', async () => {
    await edit(pc, d => { d.live = d.live.filter(t => t.id !== 'l1'); });
    await edit(phone, d => { d.live.find(t => t.id === 'l1')!.notes = 'important'; });
    expect((await expectSame()).live.find(t => t.id === 'l1')?.notes).toBe('important');
  });

  it('always leaves one system, and follows deletions and the order of systems', async () => {
    await edit(pc, d => { d.systems = [d.systems[1], d.systems[0]]; });
    expect((await expectSame()).systems.map(s => s.id)).toEqual(['s2', 's1']);
    await edit(pc, d => { d.systems = d.systems.filter(s => s.id !== 's1'); });
    await edit(phone, d => { d.systems = d.systems.filter(s => s.id !== 's2'); });
    expect((await expectSame()).systems).toHaveLength(1);
  });

  it('recovers when the answer to a save is lost', async () => {
    await edit(pc, d => { d.live[0].notes = 'first version'; });
    await pc.visit(async ({ storage, sync }) => {
      await expect(sync({ ...cloud.api, push: async changes => { await cloud.api.push(changes); throw new Error('offline'); } })).rejects.toThrow();
      const trades = structuredClone(storage.readData<LiveTrade[]>('live_trades_data')!);
      trades[0].notes = 'second try';
      storage.saveData('live_trades_data', trades);
      await sync();
    });
    expect((await expectSame()).live.find(t => t.id === 'l1')!.notes).toBe('second try');
  });

  it('sends a picture once, and never as part of the trade', async () => {
    const image = `data:image/png;base64,${'A'.repeat(5000)}`;
    await edit(pc, d => { d.live[0].image = image; });
    expect((await expectSame()).live.find(t => t.id === 'l1')!.image).toBe(image);
    await edit(phone, d => { d.live.find(t => t.id === 'l1')!.notes = 'nice'; });
    await expectSame();
    expect([...cloud.rows.values()].filter(r => r.data?.includes('AAAAA'))).toHaveLength(1);
  });
});

describe('settings', () => {
  it('combines daily values, keeps keys on the device and survives cleared settings', async () => {
    const key = 'live_daily_balances';
    pc.local.set(key, '{"2026-05-01":100}');
    pc.local.set('anthropic_api_key', 'sk-secret');
    pc.local.set('bybit_connection', '{"secret":"x"}');
    pc.local.set('setting_theme', 'light');
    phone.local.set(key, '{"2026-05-02":200}');
    phone.local.set('setting_theme', 'dark');
    await settle();
    for (const device of [pc, phone]) {
      expect(JSON.parse(device.local.get(key)!)).toEqual({ '2026-05-01': 100, '2026-05-02': 200 });
      expect(device.local.get('setting_theme')).toBe('light');
    }
    expect(phone.local.has('anthropic_api_key')).toBe(false);
    expect(JSON.stringify([...cloud.rows.values()])).not.toMatch(/sk-secret|bybit_connection/);

    phone.local.clear();
    await phone.visit(async () => { await (await import('./sync')).restoreClearedSettings(); });
    expect(JSON.parse(phone.local.get(key)!)).toEqual({ '2026-05-01': 100, '2026-05-02': 200 });
  });

  it('shares saved charts, but not which one is open', async () => {
    const chart = (id: string, updatedAt: number) => ({ id, name: id, marketId: 'btc', drawings: [{ id: `${id}-line` }], updatedAt });
    pc.local.set('saved_charts', JSON.stringify({ charts: [chart('a', 1), chart('b', 2)], open: { 'live:btc': 'a' } }));
    await settle();
    const saved = JSON.parse(phone.local.get('saved_charts')!);
    expect(ids(saved.charts)).toEqual(['a', 'b']);
    expect(saved.open).toEqual({ 'live:btc': 'b' });
    expect(JSON.parse(pc.local.get('saved_charts')!).open).toEqual({ 'live:btc': 'a' });
  });
});

describe('profiles on one device', () => {
  it('puts one profile away while another is used', async () => {
    const inProfile = (id: string, work: (storage: typeof import('../storage')) => void = () => undefined) => pc.visit(async () => {
      await (await import('./profile')).switchTo(id);
      vi.resetModules();
      const storage = await import('../storage');
      await storage.loadAppData();
      work(storage);
      await storage.flush();
      return storage.readData<LiveTrade[]>('live_trades_data');
    });
    await pc.set({ live: [live('mine')] });
    expect(ids((await inProfile('one'))!)).toEqual(['mine']);
    pc.local.set('account_balance', '500');
    const brokerKeys = () => pc.visit(async () => (await import('../brokers/keys')).readAllKeys());
    await pc.visit(async () => (await import('../brokers/keys')).replaceAllKeys([['bybit_real', { apiKey: 'mine' }]]));
    expect(await inProfile('two', s => s.saveData('live_trades_data', [live('theirs')]))).toHaveLength(1);
    expect(pc.local.get('account_balance')).toBeUndefined();
    expect(await brokerKeys()).toEqual([]);
    expect(ids((await inProfile('one'))!)).toEqual(['mine']);
    expect(pc.local.get('account_balance')).toBe('500');
    expect(await brokerKeys()).toEqual([['bybit_real', { apiKey: 'mine' }]]);
    expect(ids((await inProfile('two'))!)).toEqual(['theirs']);
  });
});

describe('two tabs', () => {
  it('keeps the edits of both', async () => {
    await pc.set({ live: [live('l1')] });
    await pc.visit(async ({ storage: first }) => {
      vi.resetModules();
      const second = await import('../storage');
      await second.loadAppData();
      const trades = first.readData<LiveTrade[]>('live_trades_data')!;
      first.saveData('live_trades_data', [live('a'), ...trades]);
      await first.flush();
      second.saveData('live_trades_data', [live('b'), ...second.readData<LiveTrade[]>('live_trades_data')!]);
      await second.flush();
    });
    expect(ids((await pc.get()).live)).toEqual(['a', 'b', 'l1']);
  });
});
