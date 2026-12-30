import { useSyncExternalStore } from 'react';
import { type Candle, type Exit, LEVEL_NAMES, type Position, rMultiple, closedByOf } from '../replay/engine';
import { openedAt, toPosition } from '../replay/live';
import { findMarket, MARKETS } from '../replay/markets';
import { snapshotMarket } from '../snapshots';
import { saveSetting } from '../storage';
import type { LiveTrade } from '../types';
import { askPhone, isPhoneApp } from './phone';

// The page writes which trades are open, and the part that checks prices writes how far they got. On Android that part
// goes on while the app is closed. The page closes a trade in the journal once it reads that a level was reached.
const TRADES_SETTING = 'open_trades';
const PROGRESS_SETTING = 'open_trade_progress';
const URGENT_SETTING = 'open_trades_urgent';
/** Trades logged by hand longer ago than this are left alone. */
const MAX_AGE = 30 * 86_400;
export const TRAIL_STEP_R = 0.1; // the journal follows a trailing stop each time it has moved this far

export interface WatchedTrade {
  id: string;
  /** Changes when the trader changes the trade, so that the checks start anew */
  key: string;
  marketId: string;
  position: Position;
  since: number;
  /** Typed in by hand, so its prices may not fit those of the app */
  isTyped: boolean;
}

export interface TradeProgress {
  key: string;
  /** With the stop where it has trailed to */
  position: Position;
  /** The newest one minute candle that was looked at */
  seen?: Candle;
  hit?: Exit;
  /** Its prices do not fit the market, so it is left to the trader */
  isOff?: boolean;
}
export type TradeProgressMap = Record<string, TradeProgress>;

const readJson = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};

export const readOpenTrades = (): WatchedTrade[] => {
  const saved = readJson(TRADES_SETTING);
  return Array.isArray(saved) ? saved.filter(t => t && typeof t.id === 'string' && t.position && MARKETS.some(m => m.id === t.marketId)) : [];
};
export const readTradeProgress = (): TradeProgressMap => {
  const saved = readJson(PROGRESS_SETTING);
  return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as TradeProgressMap : {};
};

export const isTradeWatched = (trade: WatchedTrade, all: TradeProgressMap) => {
  const progress = all[trade.id];
  return progress?.key !== trade.key || !(progress.hit || progress.isOff);
};

/** How the app follows an open trade, or null when it does not. A broker closes the trades that it holds itself. */
export const toWatched = (trade: LiveTrade, now: number, before?: WatchedTrade): WatchedTrade | null => {
  if (trade.status !== 'active' || trade.broker?.live || trade.chart?.hit) return null;
  const position = toPosition(trade);
  if (!position) return null;
  // Its time is only known to the minute, and the price at the start of that minute came first
  const since = trade.chart?.since ?? openedAt(trade) + 60;
  if (!trade.chart && since < now - MAX_AGE) return null;
  const key = JSON.stringify([trade.pair, position, since]);
  // Another market with the same name has slightly different prices, so a trade stays with the one it started on
  const marketId = before?.key === key ? before.marketId : snapshotMarket(trade.pair, trade.chart?.marketId)?.id;
  return marketId ? { id: trade.id, key, marketId, position, since, isTyped: !trade.chart } : null;
};

// --- For the page ---------------------------------------------------------------

const listeners = new Set<() => void>();
let cache: { text: string; progress: TradeProgressMap } | null = null;
const readCached = () => {
  const text = localStorage.getItem(PROGRESS_SETTING) ?? '';
  if (cache?.text !== text) cache = { text, progress: readTradeProgress() };
  return cache.progress;
};
const notifyTrades = () => listeners.forEach(notify => notify());
const onStorage = (e: StorageEvent) => { if (e.key === null || e.key === PROGRESS_SETTING) notifyTrades(); };
// Android may hold back what happened elsewhere while the page was out of view
const onVisible = () => { if (document.visibilityState === 'visible') notifyTrades(); };
const subscribe = (notify: () => void) => {
  if (listeners.size === 0) {
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
  }
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (listeners.size > 0) return;
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', onVisible);
  };
};
export const useTradeProgress = () => useSyncExternalStore(subscribe, readCached);

export const saveTradeProgress = (progress: TradeProgressMap) => {
  saveSetting(PROGRESS_SETTING, JSON.stringify(progress));
  notifyTrades();
};

export const OPEN_TRADES_EVENT = 'open-trades';
export const saveOpenTrades = (trades: WatchedTrade[]) => {
  const text = JSON.stringify(trades);
  if (text === (localStorage.getItem(TRADES_SETTING) ?? '[]')) return;
  saveSetting(TRADES_SETTING, text);
  window.dispatchEvent(new Event(OPEN_TRADES_EVENT));
};

export const CHECK_NOW_EVENT = 'check-trades-now';
export interface Urgent { marketId: string; at: number }
export const readUrgent = (): Urgent | null => {
  const saved = readJson(URGENT_SETTING) as Urgent | null;
  return saved && typeof saved.at === 'number' ? saved : null;
};
/** The chart shows a price at a level, so the check of that market should not wait for its turn. */
export const checkNow = (marketId: string) => {
  saveSetting(URGENT_SETTING, JSON.stringify({ marketId, at: Date.now() / 1000 }));
  if (isPhoneApp()) askPhone('watch');
  else window.dispatchEvent(new Event(CHECK_NOW_EVENT));
};

export const signedResult = (r: number) => `${r > 0 ? '+' : ''}${r.toFixed(2)}R`;

/** The words of a notification that a trade was closed. */
export const exitMessage = (trade: Pick<WatchedTrade, 'id' | 'marketId'>, position: Position, exit: Exit) => {
  const market = findMarket(trade.marketId);
  const level = LEVEL_NAMES[closedByOf(exit, position.trailR) ?? 'stop'];
  return {
    id: `trade-${trade.id}`, marketId: market.id, title: `${market.pair} hit your ${level}`,
    text: `Closed at ${exit.price.toFixed(market.digits)}, ${signedResult(rMultiple(position, exit.price))}. Add a note about this trade.`,
  };
};
