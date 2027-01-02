import { useCallback, useEffect, useRef, useState } from 'react';
import { brokerOf } from './brokers';
import { AccountState, BrokerError, BrokerId, LedgerEntry, TradeKey } from './brokers/broker';

const DAY = 86_400_000;
const REFRESH_MS = 30_000;
/** Brokers can write a change down a little late, so the last minutes are read again. */
const OVERLAP_MS = 10 * 60_000;
/** How far back is read at first. More takes long, so it comes when it is asked for. */
export const FIRST_DAYS = 90;

interface Reading {
  account: AccountState;
  ledger: LedgerEntry[];
  /** The ledger is complete from here on. */
  since: number;
  at: number;
}

export interface AccountReading {
  reading: Reading | null;
  isLoading: boolean;
  error: string | null;
  refresh: () => void;
}

/** Keeps what is known when a tab is opened again. It is gone when the app is closed, and never saved. */
const known = new WeakMap<TradeKey, Reading>();

/** Reads the balance and history of one account, and keeps both up to date while the page is looked at. */
export function useAccountStats(key: TradeKey | undefined, days: number): AccountReading {
  const [reading, setReading] = useState<Reading | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useRef<() => void>(() => undefined);

  useEffect(() => {
    setError(null);
    setReading((key && known.get(key)) ?? null);
    if (!key) return;
    let isCurrent = true;
    let isRunning = false;
    const broker = brokerOf(key.broker as BrokerId);

    const read = async () => {
      if (isRunning) return;
      isRunning = true;
      setIsLoading(true);
      try {
        const now = Date.now();
        const from = now - Math.min(Math.max(days, FIRST_DAYS), broker.historyDays) * DAY + 60_000;
        const last = known.get(key);
        const isEnough = last !== undefined && last.since <= from;
        const start = isEnough ? last.at - OVERLAP_MS : from;
        const session = await broker.open(key);
        const ledger = await session.readLedger(start);
        const account = await session.readAccount();
        const next = { account, ledger: isEnough ? [...last.ledger.filter(e => e.at < start), ...ledger.filter(e => e.at >= start)] : ledger, since: isEnough ? last.since : from, at: now };
        known.set(key, next);
        if (!isCurrent) return;
        setReading(next);
        setError(null);
      } catch (e) {
        if (!(e instanceof BrokerError)) console.error('Could not read the account', e);
        if (isCurrent) setError(e instanceof BrokerError ? e.message : 'Something went wrong while reading your account. Try again.');
      } finally {
        isRunning = false;
        if (isCurrent) setIsLoading(false);
      }
    };
    const check = () => { if (document.visibilityState === 'visible') void read(); };
    load.current = () => void read();
    void read();
    const timer = setInterval(check, REFRESH_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      isCurrent = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [key, days]);

  return { reading, isLoading, error, refresh: useCallback(() => load.current(), []) };
}
