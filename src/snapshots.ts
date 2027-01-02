import { isPairOf, openedAt } from './replay/live';
import { atLeastMinute, findTimeframe, knownMarkets, Market, Timeframe } from './replay/markets';
import { readPriceKey } from './replay/prices';
import { openChart, readCharts } from './replay/savedCharts';
import { saveSetting } from './storage';
import { LiveTrade } from './types';

const SWITCH_KEY = 'chart_snapshots';
const DAY = 86_400;
/** Older trades get no picture, so importing years of history does not fill the storage. */
const MAX_AGE = 2 * DAY;
/** Trades that the app or a broker closes can do so long before it is opened again. */
const MAX_AGE_FOLLOWED = 30 * DAY;
export const LATE_AFTER = 5 * 60;

export type SnapshotKind = 'open' | 'close';

export const readSnapshotSwitch = (): boolean => localStorage.getItem(SWITCH_KEY) !== 'off';
export const saveSnapshotSwitch = (isOn: boolean): void => saveSetting(SWITCH_KEY, isOn ? 'on' : 'off');

/** The market and candle size that the trader last had on the live chart. */
const readView = (): { marketId?: string; timeframeId?: string } => {
  try {
    return JSON.parse(localStorage.getItem('live_chart') ?? '{}') ?? {};
  } catch {
    return {};
  }
};
export const snapshotTimeframe = (): Timeframe => atLeastMinute(findTimeframe(readView().timeframeId ?? ''));

/** The market to draw a pair from. Some pairs have two sources, so the one the trader uses goes first. */
export const snapshotMarket = (pair: string, tradedOn?: string): Market | undefined => {
  const fits = knownMarkets().filter(m => isPairOf(m, pair) && (m.source === 'binance' || readPriceKey() !== ''));
  const { marketId } = readView();
  return fits.find(m => m.id === tradedOn) ?? fits.find(m => m.id === marketId) ?? fits.find(m => openChart(readCharts(), 'live', m.id)) ?? fits[0];
};

/** When a trade closed, in UTC seconds, if the journal knows. */
const closedAt = (trade: LiveTrade): number | undefined => (trade.duration === undefined ? undefined : openedAt(trade) + trade.duration * 60);

const isRecent = (trade: LiveTrade, at: number, now: number) => at > now - (trade.broker?.live || trade.closedBy ? MAX_AGE_FOLLOWED : MAX_AGE);

/**
 * The next picture that a trade still needs, or null. It follows from the trade alone, so pictures of trades
 * that opened or closed while the app was shut are made once it runs again.
 * `seenClosing` is when the app saw the trade close, for trades logged without a duration.
 */
export const missingSnapshot = (trade: LiveTrade, now: number, seenClosing?: number): { kind: SnapshotKind; at: number } | null => {
  const opened = Math.min(openedAt(trade), now);
  if (trade.snapshots?.open === undefined && trade.time && isRecent(trade, opened, now)) return { kind: 'open', at: opened };
  if (trade.status === 'active' || trade.snapshots?.close !== undefined) return null;
  const closed = closedAt(trade) ?? seenClosing;
  return closed !== undefined && isRecent(trade, closed, now) ? { kind: 'close', at: Math.min(closed, now) } : null;
};

/** Why a new trade has no picture, worded for the trader, or null if there is nothing to say. */
export const whyNoSnapshot = (trade: LiveTrade, now = Date.now() / 1000): string | null => {
  if (!readSnapshotSwitch() || !missingSnapshot(trade, now) || snapshotMarket(trade.pair, trade.chart?.marketId)) return null;
  return knownMarkets().some(m => isPairOf(m, trade.pair))
    ? `Chart pictures of ${trade.pair} need a free Twelve Data key. Choose ${trade.pair} on the live chart to add one.`
    : `The app has no prices for ${trade.pair}, so it cannot make chart pictures of this trade.`;
};

/**
 * Keeps the pictures when a trade is saved from a copy that was made before they were taken.
 * A trade that is open again loses the picture of its closing.
 */
export const keepSnapshots = (updated: LiveTrade, current: LiveTrade): LiveTrade => {
  const open = updated.snapshots?.open === undefined ? current.snapshots?.open : updated.snapshots.open;
  const saved = updated.snapshots?.close === undefined ? current.snapshots?.close : updated.snapshots.close;
  const close = updated.status === 'active' ? undefined : saved;
  if (open === updated.snapshots?.open && close === updated.snapshots?.close) return updated;
  return { ...updated, snapshots: { ...(open === undefined ? {} : { open }), ...(close === undefined ? {} : { close }) } };
};
