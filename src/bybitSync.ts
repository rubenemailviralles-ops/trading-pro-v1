import { useCallback, useEffect, useRef, useState } from 'react';
import { applyImport, BrokerFile, ImportRow, planImport } from './brokerImport';
import { buildTrades, BybitAccess, BybitError, checkBybitKey, readHistory } from './bybit';
import { saveSetting } from './storage';
import { LiveTrade } from './types';

// Left out of backups on purpose, because it holds the key
const SWITCH_KEY = 'broker_connections';
const CONNECTION_KEY = 'bybit_connection';
const DELETED_KEY = 'broker_deleted_trades';
const AUTO_SYNC_MS = 10 * 60_000;
const DAY = 86_400_000;

export interface BybitConnection extends BybitAccess {
  systemId: string;
  /** Money risked per trade, for trades without a stop loss at entry. */
  risk?: number;
  syncFrom: number;
  lastSync?: number;
}

const load = <T,>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};

const readConnection = (): BybitConnection | null => {
  const saved = load<BybitConnection>(CONNECTION_KEY);
  return saved?.apiKey && saved.region && typeof saved.syncFrom === 'number' ? saved : null;
};
const readDeleted = (): string[] => {
  const saved = load<unknown>(DELETED_KEY);
  return Array.isArray(saved) ? saved.filter(key => typeof key === 'string') : [];
};

/** Whether broker connections are shown and used. Off at first, unless one was already set up before there was a switch. */
export const readBrokerSwitch = (): boolean => {
  const saved = localStorage.getItem(SWITCH_KEY);
  return saved === null ? localStorage.getItem(CONNECTION_KEY) !== null : saved === 'on';
};
export const saveBrokerSwitch = (isOn: boolean): void => saveSetting(SWITCH_KEY, isOn ? 'on' : 'off');

/** Remembers trades the trader deleted, so the next sync does not bring them back. */
export const rememberDeleted = (trades: LiveTrade[]): void => {
  const keys = trades.flatMap(({ broker }) => (broker?.name === 'Bybit' ? [broker.key] : []));
  if (keys.length > 0) saveSetting(DELETED_KEY, JSON.stringify([...new Set([...readDeleted(), ...keys])]));
};

export interface BybitSync {
  connection: BybitConnection | null;
  /** From 0 to 1 while a sync runs. */
  progress: number | null;
  error: string | null;
  message: string | null;
  connect: (connection: BybitConnection) => Promise<void>;
  sync: () => Promise<void>;
  disconnect: () => void;
}

export function useBybitSync(liveTrades: LiveTrade[], onChange: (trades: LiveTrade[]) => void, isOn: boolean): BybitSync {
  const [connection, setConnection] = useState(() => readConnection());
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const journal = useRef(liveTrades);
  const current = useRef(connection);
  const isRunning = useRef(false);
  const lastTry = useRef(connection?.lastSync ?? 0);
  useEffect(() => { journal.current = liveTrades; }, [liveTrades]);

  const store = useCallback((next: BybitConnection | null) => {
    current.current = next;
    setConnection(next);
    if (next) saveSetting(CONNECTION_KEY, JSON.stringify(next));
    else localStorage.removeItem(CONNECTION_KEY);
  }, []);

  const run = useCallback(async (target: BybitConnection) => {
    isRunning.current = true;
    lastTry.current = Date.now();
    setError(null);
    setMessage(null);
    setProgress(0);
    try {
      if (!target.lastSync) await checkBybitKey(target);
      const until = Date.now();
      const history = await readHistory(target, target.syncFrom, until, setProgress);
      // Disconnected, or connected to another account, while this was running
      if (target.lastSync && current.current?.apiKey !== target.apiKey) return;

      const { trades, startedEarlier, openSince } = buildTrades(history);
      const deleted = new Set(readDeleted());
      const file: BrokerFile = {
        format: 'Bybit', trades: trades.filter(t => !deleted.has(t.key)), currency: 'USD', unreadable: 0, dateOrderUnclear: false,
      };
      const { rows } = planImport(file, journal.current, { clock: '0', riskAmount: target.risk });
      const chosen: ImportRow[] = rows.filter(row => row.kind !== 'logged');
      if (chosen.length > 0) {
        journal.current = applyImport(journal.current, chosen, target.systemId);
        onChange(journal.current);
      }
      // Bybit can list a fill a moment late, so the last hour is read again next time
      store({ ...target, lastSync: until, syncFrom: Math.min(openSince ?? until, until - 3_600_000) });

      const count = `${chosen.length} ${chosen.length === 1 ? 'trade' : 'trades'}`;
      const skipped = !target.lastSync && startedEarlier > 0 ? ' Positions opened before that date were left out.' : '';
      if (chosen.length > 0) setMessage(`${count} imported from Bybit.${skipped}`);
      else if (!target.lastSync) setMessage(`Connected. No new closed trades were found.${skipped}`);
    } catch (e) {
      if (!(e instanceof BybitError)) console.error('Bybit sync failed', e);
      setError(e instanceof BybitError ? e.message : 'Something went wrong while reading your trades. Try again.');
    } finally {
      isRunning.current = false;
      setProgress(null);
    }
  }, [onChange, store]);

  const sync = useCallback(async () => {
    if (current.current && !isRunning.current) await run(current.current);
  }, [run]);

  useEffect(() => {
    if (!isOn) return;
    const syncIfDue = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastTry.current > AUTO_SYNC_MS) void sync();
    };
    syncIfDue();
    const timer = setInterval(syncIfDue, 60_000);
    document.addEventListener('visibilitychange', syncIfDue);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', syncIfDue);
    };
  }, [sync, isOn]);

  // Messages clear themselves; errors stay in the import window
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 8000);
    return () => clearTimeout(timer);
  }, [message]);

  return {
    connection, progress, error, message, sync,
    connect: useCallback(async (next: BybitConnection) => { if (!isRunning.current) await run(next); }, [run]),
    disconnect: useCallback(() => {
      store(null);
      setError(null);
    }, [store]),
  };
}

export const daysAgo = (days: number): number => Date.now() - days * DAY;
