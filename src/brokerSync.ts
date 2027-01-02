import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyImport, planImport } from './brokerImport';
import { checkImportCredentials, importerOf, IMPORTERS } from './brokers';
import { BrokerError, Credentials, TradeAccount } from './brokers/broker';
import { History, HistoryTrade } from './brokers/history';
import { toSigningKey } from './brokers/http';
import { Importer, ImporterId, ImportKey } from './brokers/importer';
import { Connection, forgetImportKey, ImportConnection, ImportKeys, readImportKeys, saveImportKey, TradeKeys } from './brokers/keys';
import { saveSetting } from './storage';
import { LiveTrade } from './types';

// Brings closed trades into the journal from every broker that is connected, on its own.

const SWITCH_KEY = 'broker_connections';
const SOURCES_KEY = 'broker_sync';
const DELETED_KEY = 'broker_deleted_trades';
/** Where Bybit's import kept its key before the other brokers could be imported from. */
const OLD_BYBIT_KEY = 'bybit_connection';
const AUTO_SYNC_MS = 10 * 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
/** Brokers can write down the opening of a position a little before or after the order. */
const SAME_MOMENT_MS = 5000;

const load = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether broker connections are shown and used. Off at first, unless one was already set up before there was a switch. */
export const readBrokerSwitch = (): boolean => {
  const saved = localStorage.getItem(SWITCH_KEY);
  return saved === null ? localStorage.getItem(OLD_BYBIT_KEY) !== null : saved === 'on';
};
export const saveBrokerSwitch = (isOn: boolean): void => saveSetting(SWITCH_KEY, isOn ? 'on' : 'off');

// --- Deleted trades ------------------------------------------------------------------

export const readDeleted = (): string[] => {
  const saved = load(DELETED_KEY);
  return Array.isArray(saved) ? saved.filter(key => typeof key === 'string') : [];
};
/** Names a trade by when it opened, as some brokers have no number that the order and the closed position share. */
const momentOf = (broker: ImporterId, market: string, direction: string, openedAt: number) => `${broker}:${market}:${direction}:@${openedAt}`;

/** The keys of trades that would come in again on their own. */
const COMES_BACK = new RegExp(`^(${IMPORTERS.map(b => b.id).join('|')}|mt\\d+):`);

/** Remembers trades the trader deleted, so the next sync does not bring them back. */
export const rememberDeleted = (trades: LiveTrade[]): void => {
  const keys = trades.flatMap(({ broker, direction }) => {
    if (!broker || !COMES_BACK.test(broker.key)) return [];
    const { live } = broker;
    return live ? [broker.key, momentOf(live.broker ?? 'bybit', live.symbol, direction, live.openedAt)] : [broker.key];
  });
  if (keys.length > 0) saveSetting(DELETED_KEY, JSON.stringify([...new Set([...readDeleted(), ...keys])]));
};

const wasDeleted = (deleted: Set<string>, broker: ImporterId, { key, market, direction, openedAt }: HistoryTrade): boolean => {
  if (deleted.has(key)) return true;
  const start = momentOf(broker, market, direction, 0).slice(0, -1);
  return [...deleted].some(k => k.startsWith(start) && Math.abs(Number(k.slice(start.length)) - openedAt) <= SAME_MOMENT_MS);
};

// --- Sources -------------------------------------------------------------------------

/** An account that trades are imported from: one that is connected for trading, or one with a key that only reads. */
export type Source = Connection | ImportConnection;
export const sourceParts = (source: Source) => source.split(':') as [ImporterId, TradeAccount | 'import'];

interface SourceState {
  /** Where its trades go. The first system when it is missing or was deleted. */
  systemId?: string;
  /** Money risked per trade, for trades without a stop loss at entry. */
  risk?: number;
  syncFrom: number;
  lastSync?: number;
}
type SourceStates = Partial<Record<Source, SourceState>>;

const readStates = (): SourceStates => {
  const saved = load(SOURCES_KEY);
  return isObject(saved) ? Object.fromEntries(Object.entries(saved).filter(([, s]) => isObject(s) && typeof s.syncFrom === 'number')) : {};
};

/** Moves a Bybit key from before into the key store, where its secret can no longer be read back. */
async function moveOldBybit(): Promise<SourceState | null> {
  const old = load(OLD_BYBIT_KEY);
  if (!isObject(old) || typeof old.apiKey !== 'string' || typeof old.secret !== 'string' || typeof old.region !== 'string' || typeof old.syncFrom !== 'number') return null;
  await saveImportKey({ broker: 'bybit', account: 'real', region: old.region, apiKey: old.apiKey, key: await toSigningKey(old.secret) });
  const { systemId, risk, syncFrom, lastSync } = old as unknown as SourceState;
  return { systemId, risk, syncFrom, lastSync };
}

/** Puts what a broker reported into the journal. Trades that the app follows itself are left to it. */
export function mergeHistory(journal: LiveTrade[], { trades, currency }: History, source: Source, settings: { systemId: string; risk?: number }): { journal: LiveTrade[]; count: number } {
  const [id, account] = sourceParts(source);
  const deleted = new Set(readDeleted());
  const placed = journal.filter(t => t.broker?.live && (t.broker.live.broker ?? 'bybit') === id && t.broker.live.account === (account === 'demo' ? 'demo' : 'real'));
  const fresh = trades.filter(t => !wasDeleted(deleted, id, t)).flatMap(trade => {
    const mine = placed.find(t => t.broker!.key === trade.key
      || (t.broker!.live!.symbol === trade.market && t.direction === trade.direction && Math.abs(t.broker!.live!.openedAt - trade.openedAt) <= SAME_MOMENT_MS));
    if (mine?.status === 'active' && account !== 'import') return [];
    return [mine ? { ...trade, key: mine.broker!.key } : trade];
  });
  const { rows } = planImport(
    { format: `${importerOf(id).name}${account === 'demo' ? ' demo' : ''}`, trades: fresh, currency, source, unreadable: 0, dateOrderUnclear: false }, journal, { clock: '0', riskAmount: settings.risk });
  const chosen = rows.filter(row => row.kind !== 'logged');
  return { journal: chosen.length > 0 ? applyImport(journal, chosen, settings.systemId) : journal, count: chosen.length };
}

export interface SourceView {
  id: Source;
  broker: Importer;
  account: TradeAccount | 'import';
  systemId: string;
  risk?: number;
  lastSync?: number;
  /** From 0 to 1 while it is being read. */
  progress: number | null;
  error: string | null;
  message: string | null;
}

export interface BrokerSync {
  sources: SourceView[];
  /** The key of each source. */
  keys: Partial<Record<Source, ImportKey>>;
  isBusy: boolean;
  /** Connects an account with a key that only reads, and imports its last days. */
  connect: (broker: ImporterId, credentials: Credentials, settings: { systemId: string; risk?: number; days: number }) => Promise<void>;
  disconnect: (source: Source) => Promise<void>;
  change: (source: Source, settings: { systemId?: string; risk?: number }) => void;
  /** Reads what is new, or with `days` also everything since then. */
  sync: (source: Source, days?: number) => Promise<void>;
}

interface Status { progress: number | null; error: string | null; message: string | null }
const IDLE: Status = { progress: null, error: null, message: null };

interface Options {
  liveTrades: LiveTrade[];
  onChange: (update: (trades: LiveTrade[]) => LiveTrade[]) => void;
  systems: { id: string }[];
  isOn: boolean;
  /** The accounts that are connected for trading. They are imported from without another key. */
  tradeKeys: TradeKeys;
  /** Trades came in on their own. */
  onImported?: (count: number, source: string) => void;
}

export function useBrokerSync({ liveTrades, onChange, systems, isOn, tradeKeys, onImported }: Options): BrokerSync {
  const [importKeys, setImportKeys] = useState<ImportKeys>({});
  const [states, setStates] = useState<SourceStates>(readStates);
  const [statuses, setStatuses] = useState<Partial<Record<Source, Status>>>({});
  const [isBusy, setIsBusy] = useState(false);
  const isRunning = useRef(false);
  const lastTry = useRef(new Map<Source, number>());
  const keys = useMemo(() => ({ ...tradeKeys, ...importKeys }) as Partial<Record<Source, ImportKey>>, [tradeKeys, importKeys]);
  const now = useRef({ liveTrades, systems, keys, states, onChange, onImported });
  now.current = { ...now.current, liveTrades, systems, keys, onChange, onImported };

  const store = useCallback((source: Source, next: SourceState | null) => {
    const { [source]: _, ...others } = now.current.states;
    now.current.states = next ? { ...others, [source]: next } : others;
    setStates(now.current.states);
    saveSetting(SOURCES_KEY, JSON.stringify(now.current.states));
  }, []);
  const tell = useCallback((source: Source, status: Partial<Status>) => setStatuses(all => ({ ...all, [source]: { ...(all[source] ?? IDLE), ...status } })), []);

  useEffect(() => {
    if (!isOn) {
      setImportKeys({});
      return;
    }
    let isCurrent = true;
    (async () => {
      const moved = await moveOldBybit();
      if (moved) {
        store('bybit:import', moved);
        localStorage.removeItem(OLD_BYBIT_KEY);
      }
      const saved = await readImportKeys();
      if (isCurrent) setImportKeys(saved);
    })().catch(e => console.error('Could not read the import keys', e));
    return () => { isCurrent = false; };
  }, [isOn, store]);

  // An account that is connected for trading is imported from that moment on. Older trades only come when asked for.
  useEffect(() => {
    (Object.keys(tradeKeys) as Connection[]).forEach(source => { if (!now.current.states[source]) store(source, { syncFrom: Date.now() }); });
  }, [tradeKeys, store]);

  const systemOf = (state?: SourceState) => now.current.systems.find(s => s.id === state?.systemId)?.id ?? now.current.systems[0]?.id ?? '';

  const run = useCallback(async (source: Source, { days, isAuto = false }: { days?: number; isAuto?: boolean } = {}) => {
    const key = now.current.keys[source];
    const state = now.current.states[source];
    if (!key || !state || isRunning.current) return;
    const broker = importerOf(sourceParts(source)[0]);
    const name = `${broker.name}${sourceParts(source)[1] === 'demo' ? ' demo' : ''}`;
    if (!systemOf(state)) {
      if (!isAuto) tell(source, { error: 'Create a system first, so there is a place for the trades.' });
      return;
    }
    isRunning.current = true;
    setIsBusy(true);
    lastTry.current.set(source, Date.now());
    tell(source, { progress: 0, error: null, message: null });
    try {
      const until = Date.now();
      const since = Math.max(days ? Math.min(state.syncFrom, until - days * DAY) : state.syncFrom, until - broker.historyDays * DAY);
      const session = await broker.open(key);
      const history = await session.readHistory(since, until, progress => tell(source, { progress }));
      // Disconnected, or connected to another account, while this was running
      const latest = now.current.states[source];
      if (!latest || now.current.keys[source] !== key) return;

      const settings = { systemId: systemOf(latest), risk: latest.risk };
      const { count } = mergeHistory(now.current.liveTrades, history, source, settings);
      if (count > 0) now.current.onChange(journal => mergeHistory(journal, history, source, settings).journal);
      // A broker can list a trade a moment late, so the last hour is read again next time
      store(source, { ...latest, lastSync: until, syncFrom: Math.min(history.openSince ?? until, until - HOUR) });

      const skipped = days && history.startedEarlier > 0 ? ' Positions opened before that date were left out.' : '';
      if (count > 0) {
        tell(source, { message: `${count} ${count === 1 ? 'trade' : 'trades'} imported.${skipped}` });
        if (isAuto) now.current.onImported?.(count, name);
      } else if (!isAuto) tell(source, { message: `You're up to date. No new closed trades were found.${skipped}` });
    } catch (e) {
      if (!(e instanceof BrokerError)) console.error('Importing from a broker failed', e);
      tell(source, { error: e instanceof BrokerError ? e.message : 'Something went wrong while reading your trades. Try again.' });
    } finally {
      isRunning.current = false;
      setIsBusy(false);
      tell(source, { progress: null });
    }
  }, [store, tell]);

  useEffect(() => {
    if (!isOn) return;
    const syncDue = async () => {
      for (const source of Object.keys(now.current.keys) as Source[]) {
        if (document.visibilityState !== 'visible') return;
        const last = Math.max(lastTry.current.get(source) ?? 0, now.current.states[source]?.lastSync ?? 0);
        if (Date.now() - last > Math.max(AUTO_SYNC_MS, (importerOf(sourceParts(source)[0]).checkEvery ?? 0) * 60_000)) await run(source, { isAuto: true });
      }
    };
    void syncDue();
    const timer = setInterval(() => void syncDue(), 60_000);
    const onShow = () => void syncDue();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [run, isOn, keys]);

  const connect = useCallback<BrokerSync['connect']>(async (id, credentials, { days, ...settings }) => {
    const key = await checkImportCredentials(importerOf(id), credentials);
    await saveImportKey(key);
    const source = `${id}:import` as ImportConnection;
    lastTry.current.set(source, Date.now()); // read right below, with the chosen period
    store(source, { ...settings, syncFrom: Date.now() });
    now.current.keys = { ...now.current.keys, [source]: key };
    setImportKeys(all => ({ ...all, [source]: key }));
    void run(source, { days });
  }, [run, store]);

  const disconnect = useCallback(async (source: Source) => {
    await forgetImportKey(sourceParts(source)[0]);
    store(source, null);
    setImportKeys(({ [source as ImportConnection]: _, ...others }) => others);
    setStatuses(({ [source]: _, ...others }) => others);
  }, [store]);

  const change = useCallback<BrokerSync['change']>((source, settings) => {
    const state = now.current.states[source];
    if (state) store(source, { ...state, ...settings });
  }, [store]);

  const sync = useCallback((source: Source, days?: number) => run(source, { days }), [run]);

  const sources = (Object.keys(keys) as Source[]).map((id): SourceView => {
    const [broker, account] = sourceParts(id);
    const state = states[id];
    return { id, broker: importerOf(broker), account, systemId: systemOf(state), risk: state?.risk, lastSync: state?.lastSync, ...(statuses[id] ?? IDLE) };
  });
  return { sources, keys, isBusy, connect, disconnect, change, sync };
}
