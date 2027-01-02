import { useEffect, useMemo, useRef, useState } from 'react';
import { openedAt } from './replay/live';
import { saveSetting } from './storage';
import { LiveTrade } from './types';

// The user's daily loss limit is a share of the account. Reaching it locks new broker trades until midnight on their
// own clock. The lock comes from the trades themselves, so correcting a mistyped result lifts it.

const LOCK_KEY = 'loss_limit_lock'; // on this device only, and left out of backups
/** Sizes are rounded down, so five losses of 1% come to a little under 5%. This share of the limit counts as all of it. */
const NEAR = 0.98;
/** A new lock is only kept after this long, as typing a limit of 10 passes through 1. */
const SETTLE_MS = 5000;

interface Result { id: string; at: number; percent: number }

/** What applied when trading was locked, so raising the limit or deleting a trade cannot lift the lock. */
interface Lock {
  until: number;
  limit: number;
  risk: number;
  /** Results that came from a broker. */
  sent: Result[];
}

export interface LossLimit {
  /** Net result of the trades closed today, in R. */
  resultR: number;
  closedCount: number;
  /** From 0 to 1. */
  usedLimit: number;
  isLocked: boolean;
  message: string;
}

const dayOf = (now: number) => {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1); // not always 24 hours later, as clocks change
  return { start: start.getTime(), end: end.getTime() };
};

/** When a trade ended, or when it was opened if its duration is not known. */
export const closedAt = (trade: LiveTrade): number =>
  (trade.time ? openedAt(trade) * 1000 + (Number(trade.duration) || 0) * 60_000 : Date.parse(`${trade.date}T12:00`));

/** What a closed trade did to the account, in percent. Trades without a stop have no known risk, so they count as 0. */
const percentOf = ({ broker, rMultiple, riskPercent }: LiveTrade, usualRisk: number): number => {
  const sent = broker?.live;
  if (sent?.riskPercent && sent.risk > 0 && broker?.profit !== undefined) return (broker.profit / sent.risk) * sent.riskPercent;
  return (rMultiple ?? 0) * (sent?.riskPercent ?? riskPercent ?? usualRisk);
};

export const measureDay = (trades: LiveTrade[], limit: number, risk: number, now: number, saved: Lock | null = null): { day: LossLimit; lock: Lock | null } => {
  const { start, end } = dayOf(now);
  const held = saved?.until === end ? saved : null;
  const max = held?.limit ?? limit;
  const today = trades.filter(t => t.status !== 'active' && closedAt(t) >= start && closedAt(t) < end);
  const kept = held?.sent ?? [];
  const results = [
    ...kept,
    ...today.filter(t => !kept.some(k => k.id === t.id)).map((t): Result => ({ id: t.id, at: closedAt(t), percent: percentOf(t, held?.risk ?? risk) })),
  ].sort((a, b) => a.at - b.at);

  let total = 0;
  let lowest = 0; // a later win does not open trading again
  results.forEach(({ percent }) => {
    total += percent;
    lowest = Math.min(lowest, total);
  });
  const isLocked = max > 0 && lowest <= -max * NEAR;
  const sentIds = new Set([...kept.map(k => k.id), ...today.filter(t => t.broker?.live).map(t => t.id)]);
  return {
    day: {
      resultR: today.reduce((sum, t) => sum + (t.rMultiple ?? 0), 0),
      closedCount: today.length,
      usedLimit: isLocked ? 1 : max > 0 ? Math.min(1, Math.max(0, -total) / max) : 0,
      isLocked,
      message: isLocked ? `You reached your ${max}% daily loss limit. New broker trades are locked until tomorrow.`
        : max > 0 ? `${(max + Math.min(0, total)).toFixed(1)}% left before your loss limit` : 'No loss limit set',
    },
    lock: isLocked ? { until: end, limit: max, risk: held?.risk ?? risk, sent: results.filter(r => sentIds.has(r.id)) } : null,
  };
};

const readLock = (): Lock | null => {
  try {
    const lock = JSON.parse(localStorage.getItem(LOCK_KEY) ?? 'null');
    return lock && Array.isArray(lock.sent) ? lock : null;
  } catch {
    return null;
  }
};

/** Today's result against the loss limit, both kept up to date past midnight. */
export function useLossLimit(trades: LiveTrade[], limit: number | '', riskPerTrade: number | ''): LossLimit {
  const [now, setNow] = useState(Date.now);
  const saved = useRef<Lock | null | undefined>(undefined);
  if (saved.current === undefined) saved.current = readLock();

  const { end } = dayOf(now);
  useEffect(() => {
    // A device that slept through midnight finds out when the app is looked at again
    const check = () => { if (Date.now() >= end) setNow(Date.now()); };
    const timer = setTimeout(check, Math.max(0, end - Date.now()) + 50);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [end]);

  const { day, lock } = useMemo(() => measureDay(trades, Number(limit) || 0, Number(riskPerTrade) || 1, now, saved.current), [trades, limit, riskPerTrade, now]);
  useEffect(() => {
    if (JSON.stringify(lock) === JSON.stringify(saved.current)) return;
    const save = () => {
      saved.current = lock;
      if (lock) saveSetting(LOCK_KEY, JSON.stringify(lock));
      else localStorage.removeItem(LOCK_KEY);
    };
    if (!lock || saved.current?.until === lock.until) return save();
    const timer = setTimeout(save, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [lock]);
  return day;
}
