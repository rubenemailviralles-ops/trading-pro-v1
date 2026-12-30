import { useCallback, useEffect, useRef, useState } from 'react';
import { LATE_AFTER, missingSnapshot, SnapshotKind, snapshotMarket } from './snapshots';
import { hasLargeStorage } from './storage';
import { LiveTrade } from './types';

const SETTLE_MS = 800; // the live chart saves a new drawing within this time
const RETRY_MS = 60_000;
const MAX_TRIES = 3; // then again the next time the app opens

export interface SnapshotJob {
  id: string;
  trade: LiveTrade;
  kind: SnapshotKind;
  at: number;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Finds trades that opened or closed and still need a picture, and gives them out one at a time. */
export function useSnapshots(liveTrades: LiveTrade[], onChange: (update: (trades: LiveTrade[]) => LiveTrade[]) => void, isOn: boolean) {
  const [job, setJob] = useState<SnapshotJob | null>(null);
  const [round, setRound] = useState(0);
  const statuses = useRef(new Map<string, LiveTrade['status']>());
  const seenClosing = useRef(new Map<string, number>());
  const tries = useRef(new Map<string, { count: number; nextAt: number }>());

  useEffect(() => {
    liveTrades.forEach(({ id, status }) => {
      if (status === 'active') seenClosing.current.delete(id);
      else if (statuses.current.get(id) === 'active') seenClosing.current.set(id, nowSeconds());
    });
    statuses.current = new Map(liveTrades.map(t => [t.id, t.status]));
  }, [liveTrades]);

  useEffect(() => {
    if (!isOn || job || !hasLargeStorage()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(timer);
      if (document.visibilityState !== 'visible') return;
      let waitUntil = Infinity;
      for (const trade of liveTrades) {
        const missing = missingSnapshot(trade, nowSeconds(), seenClosing.current.get(trade.id));
        if (!missing || !snapshotMarket(trade.pair, trade.chart?.marketId)) continue;
        const id = `${trade.id}:${missing.kind}`;
        const tried = tries.current.get(id);
        if (tried && tried.count >= MAX_TRIES) continue;
        if (tried && tried.nextAt > Date.now()) {
          waitUntil = Math.min(waitUntil, tried.nextAt);
          continue;
        }
        setJob({ id, trade, ...missing });
        return;
      }
      if (waitUntil < Infinity) timer = setTimeout(look, waitUntil - Date.now() + 50);
    };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(look, SETTLE_MS); };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [liveTrades, isOn, job, round]);

  const finish = useCallback((done: SnapshotJob, image: string | null) => {
    setJob(null);
    setRound(n => n + 1);
    if (!image) {
      tries.current.set(done.id, { count: (tries.current.get(done.id)?.count ?? 0) + 1, nextAt: Date.now() + RETRY_MS });
      return;
    }
    tries.current.delete(done.id);
    const snapshot = { image, at: done.at, ...(nowSeconds() - done.at > LATE_AFTER ? { isLate: true } : {}) };
    onChange(trades => trades.map(t => {
      if (t.id !== done.trade.id || (done.kind === 'close' && t.status === 'active')) return t;
      return { ...t, snapshots: { ...t.snapshots, [done.kind]: snapshot } };
    }));
  }, [onChange]);

  return { job: isOn ? job : null, finish };
}
