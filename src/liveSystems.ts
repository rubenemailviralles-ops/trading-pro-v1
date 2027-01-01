import { useCallback, useEffect, useState } from 'react';
import { scoreTrades, TradeScore } from './analytics';
import { saveSetting } from './storage';
import { LiveTrade, TradingSystem } from './types';

export const ALL_SYSTEMS = 'all';
/** Stands for every trade whose system no longer exists. */
export const DELETED_SYSTEM = 'deleted';
const SETTING = 'live_system';

export interface SystemResult extends TradeScore {
  id: string;
  name: string;
  open: number;
}

export const tradesOfSystem = (trades: LiveTrade[], view: string, systems: TradingSystem[]): LiveTrade[] => {
  if (view === ALL_SYSTEMS) return trades;
  if (view === DELETED_SYSTEM) return trades.filter(t => !systems.some(s => s.id === t.systemId));
  return trades.filter(t => t.systemId === view);
};

/** Live results for all systems together, then for each one. */
export const systemResults = (trades: LiveTrade[], systems: TradingSystem[]): SystemResult[] => {
  const result = (id: string, name: string): SystemResult => {
    const own = tradesOfSystem(trades, id, systems);
    const closed = own.filter(t => t.status !== 'active');
    return { id, name, open: own.length - closed.length, ...scoreTrades(closed) };
  };
  const rows = [result(ALL_SYSTEMS, 'All systems'), ...systems.map(s => result(s.id, s.name))];
  const deleted = result(DELETED_SYSTEM, 'Deleted systems');
  return deleted.open + deleted.trades > 0 ? [...rows, deleted] : rows;
};

/** One more than the highest number in the system, so a deleted trade's number never ends up on two others. */
export const nextTradeNumber = (trades: LiveTrade[], systemId: string): number =>
  trades.reduce((highest, t) => t.systemId === systemId ? Math.max(highest, t.tradeNumber) : highest, 0) + 1;

/** Saves a trade's changes. A trade that moves to another system gets the next number there. */
export const replaceTrade = (trades: LiveTrade[], next: LiveTrade): LiveTrade[] => trades.map(t => {
  if (t.id !== next.id) return t;
  if (t.systemId === next.systemId) return next;
  return { ...next, tradeNumber: nextTradeNumber(trades, next.systemId) };
});

const readChoice = (): { view?: string; tradeSystemId?: string } => {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTING) ?? 'null');
    // The live chart used to remember the system by itself
    return saved ?? { tradeSystemId: JSON.parse(localStorage.getItem('live_chart') ?? '{}')?.systemId };
  } catch {
    return {};
  }
};

/** Which system the Live page shows, and which one new trades go to. */
export const useLiveSystem = (systems: TradingSystem[]) => {
  const [choice, setChoice] = useState(() => ({ view: ALL_SYSTEMS, tradeSystemId: '', ...readChoice() }));
  useEffect(() => saveSetting(SETTING, JSON.stringify(choice)), [choice]);

  const exists = (id: string) => systems.some(s => s.id === id);
  const view = choice.view === DELETED_SYSTEM || exists(choice.view) ? choice.view : ALL_SYSTEMS;
  const tradeSystemId = exists(choice.tradeSystemId) ? choice.tradeSystemId : systems[0]?.id ?? '';

  /** Shows one system. New trades then go to it too. */
  const setView = useCallback((id: string) => setChoice(prev => ({
    view: id,
    tradeSystemId: id === ALL_SYSTEMS || id === DELETED_SYSTEM ? prev.tradeSystemId : id,
  })), []);

  /** Chooses the system for new trades. A page that shows one system follows, so the new trade can be seen there. */
  const setTradeSystemId = useCallback((id: string) => {
    if (id) setChoice(prev => ({ view: prev.view === ALL_SYSTEMS ? ALL_SYSTEMS : id, tradeSystemId: id }));
  }, []);

  return { view, setView, tradeSystemId, setTradeSystemId };
};
