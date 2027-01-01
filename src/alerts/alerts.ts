import { useSyncExternalStore } from 'react';
import { parseDrawings, type Drawing } from 'lightweight-charts-drawing';
import type { Candle } from '../replay/engine';
import { TOOL_NAMES } from '../replay/drawingTools';
import { findRecipe, RECIPES_SETTING } from '../replay/indicators';
import { cleanRecipes, drawnRefs, type Recipe, type Side } from '../replay/recipe';
import { findMarket, findTimeframe, MARKETS } from '../replay/markets';
import { drawnKinds, drawnNoun, drawnSince, hasDrawn } from '../replay/drawn';
import { CHARTS_SETTING, drawnChart, parseCharts } from '../replay/savedCharts';
import { saveSetting } from '../storage';

export const ALERTS_SETTING = 'price_alerts';
/** What the alerts have seen so far. Only the part of the app that checks prices writes it. */
export const PROGRESS_SETTING = 'price_alert_progress';
export const HEALTH_SETTING = 'price_alert_health';

interface AlertBase {
  id: string;
  marketId: string;
  /** The candle size it was made on */
  timeframeId: string;
  /** When it was last switched on, in milliseconds. Prices from before do not count. */
  armedAt: number;
  isOn: boolean;
}
/** Goes off once, when price touches a drawing. It follows the drawing when that is moved. */
export interface LineAlert extends AlertBase {
  kind: 'line';
  chartId: string;
  drawingId: string;
  /** The price when it was switched on, if the chart had it */
  price?: number;
}
/** Goes off at each signal of the user's own indicator, once its candle has closed. */
export interface SignalAlert extends AlertBase { kind: 'signal'; recipeId: string; side: Side | 'both' }
export type PriceAlert = LineAlert | SignalAlert;

export interface Hit { time: number; price: number; what: string }

export interface AlertProgress {
  /** Which switching on this belongs to */
  armedAt: number;
  /** The newest one minute candle that was compared with the line */
  seen?: Candle;
  /** The newest finished candle that was looked at for signals */
  signalAt?: number;
  hit?: Hit;
}
export type ProgressMap = Record<string, AlertProgress>;

/** Since when prices could not be read, and why. */
export interface Health { problem: string; since: number }

const readJson = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};

export const parseAlerts = (saved: unknown): PriceAlert[] => (Array.isArray(saved) ? saved : []).filter((a): a is PriceAlert =>
  a && typeof a.id === 'string' && MARKETS.some(m => m.id === a.marketId) && typeof a.timeframeId === 'string' && typeof a.armedAt === 'number'
  && ((a.kind === 'line' && typeof a.chartId === 'string' && typeof a.drawingId === 'string')
    || (a.kind === 'signal' && typeof a.recipeId === 'string' && ['buy', 'sell', 'both'].includes(a.side))));

export const readAlerts = () => parseAlerts(readJson(ALERTS_SETTING));
export const readProgress = (): ProgressMap => {
  const saved = readJson(PROGRESS_SETTING);
  return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as ProgressMap : {};
};
export const readHealth = (): Health | null => {
  const saved = readJson(HEALTH_SETTING) as Health | null;
  return saved && typeof saved.problem === 'string' ? saved : null;
};

/** Of the minute in which an alert is switched on, only the price at that moment is known. The highs and lows from before it must not count. */
const startingAt = (price: number, armedAt: number): Candle =>
  ({ time: Math.floor(armedAt / 60_000) * 60, open: price, close: price, high: Number.MAX_VALUE, low: 0, volume: 0 });

export const progressOf = (alert: PriceAlert, all: ProgressMap): AlertProgress => {
  if (all[alert.id]?.armedAt === alert.armedAt) return all[alert.id];
  const { armedAt } = alert;
  return alert.kind === 'line' && alert.price !== undefined ? { armedAt, seen: startingAt(alert.price, armedAt) } : { armedAt };
};

/** A touched line is done until the user switches it on again. */
export const isWatching = (alert: PriceAlert, all: ProgressMap) => alert.isOn && !(alert.kind === 'line' && progressOf(alert, all).hit);

/** The drawing of a line alert. The library reads it, so that drawings from older versions work too. */
export const drawingOf = (alert: LineAlert): Drawing | undefined =>
  parseDrawings((parseCharts(localStorage.getItem(CHARTS_SETTING)).charts.find(c => c.id === alert.chartId)?.drawings ?? [])
    .filter(d => (d as Drawing | null)?.id === alert.drawingId))[0];

export const recipeOf = (alert: SignalAlert): Recipe | undefined => findRecipe(alert.recipeId, cleanRecipes(readJson(RECIPES_SETTING)));

/** The drawings that signals in a market use: those on its live chart. */
export const drawingsFor = (marketId: string): unknown[] => drawnChart(parseCharts(localStorage.getItem(CHARTS_SETTING)), marketId, null, 'live')?.drawings ?? [];
/** From when on prices are needed for the signals of an indicator, if it uses drawings */
export const neededSince = (recipe: Recipe, marketId: string): number | undefined => {
  const since = drawnRefs(recipe).length > 0 ? drawnSince(drawingsFor(marketId)) : Infinity;
  return Number.isFinite(since) ? since : undefined;
};

/** Why an alert cannot go off, although it is on. */
export const brokenReason = (alert: PriceAlert): string | null => {
  if (alert.kind === 'line') return drawingOf(alert) ? null : 'The drawing was deleted';
  const recipe = recipeOf(alert);
  if (!recipe) return 'The indicator was deleted';
  const sides: Side[] = alert.side === 'both' ? ['buy', 'sell'] : [alert.side];
  if (!sides.some(side => recipe.signals[side].length > 0)) return 'The indicator has no such signal any more';
  if (drawnRefs(recipe).length === 0) return null;
  const kinds = drawnKinds(drawingsFor(alert.marketId));
  const missing = sides.map(side => drawnRefs({ ...recipe, signals: { buy: [], sell: [], [side]: recipe.signals[side] } }).find(ref => !hasDrawn(ref, kinds)));
  const first = missing.find(Boolean);
  // One side that can still come is enough
  return first && sides.every((side, i) => recipe.signals[side].length === 0 || missing[i]) ? `It needs ${drawnNoun(first)} on ${findMarket(alert.marketId).pair}` : null;
};

export const alertTitle = (alert: PriceAlert): string => {
  if (alert.kind === 'signal') {
    const { side } = alert;
    return `${recipeOf(alert)?.name ?? 'Your indicator'}, ${side === 'both' ? 'buy and sell' : side}`;
  }
  const drawing = drawingOf(alert);
  return (drawing && TOOL_NAMES[drawing.kind]) ?? 'Drawing';
};

export const alertPlace = (alert: PriceAlert) => `${findMarket(alert.marketId).pair}${alert.kind === 'signal' ? ` ${findTimeframe(alert.timeframeId).label}` : ''}`;

// --- For the page ---------------------------------------------------------------

export interface AlertState { alerts: PriceAlert[]; progress: ProgressMap; health: Health | null }

const listeners = new Set<() => void>();
let cache: { key: string; state: AlertState } | null = null;

export const readAlertState = (): AlertState => {
  const key = [ALERTS_SETTING, PROGRESS_SETTING, HEALTH_SETTING].map(name => localStorage.getItem(name) ?? '').join('\n');
  if (cache?.key !== key) cache = { key, state: { alerts: readAlerts(), progress: readProgress(), health: readHealth() } };
  return cache.state;
};

export const notifyAlerts = () => listeners.forEach(notify => notify());

const onStorage = (e: StorageEvent) => {
  if (e.key === null || [ALERTS_SETTING, PROGRESS_SETTING, HEALTH_SETTING].includes(e.key)) notifyAlerts();
};
// Android may hold back what happened elsewhere while the page was out of view
const onVisible = () => { if (document.visibilityState === 'visible') notifyAlerts(); };

export const subscribeAlerts = (notify: () => void) => {
  if (listeners.size === 0) {
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
  }
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    }
  };
};

export const saveAlerts = (change: (alerts: PriceAlert[]) => PriceAlert[]) => {
  saveSetting(ALERTS_SETTING, JSON.stringify(change(readAlerts())));
  notifyAlerts();
  window.dispatchEvent(new Event('price-alerts')); // the part that checks prices may not be loaded yet
};

const newId = () => `alert-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const addAlert = (alert: Omit<LineAlert, 'id' | 'armedAt' | 'isOn'> | Omit<SignalAlert, 'id' | 'armedAt' | 'isOn'>) =>
  saveAlerts(alerts => [...alerts, { ...alert, id: newId(), armedAt: Date.now(), isOn: true } as PriceAlert]);
export const removeAlert = (id: string) => saveAlerts(alerts => alerts.filter(a => a.id !== id));
export const stopAlert = (id: string) => saveAlerts(alerts => alerts.map(a => (a.id === id ? { ...a, isOn: false } : a)));
/** Switches an alert on, also one that went off. `price` is that of now, if known. */
export const startAlert = (id: string, price?: number) =>
  saveAlerts(alerts => alerts.map(a => (a.id !== id ? a : { ...a, isOn: true, armedAt: Date.now(), ...(a.kind === 'line' ? { price } : {}) })));

/** The alerts that prices are being compared with. */
export const watchedAlerts = ({ alerts, progress }: AlertState) => alerts.filter(a => isWatching(a, progress) && !brokenReason(a));

export const useAlertState = () => useSyncExternalStore(subscribeAlerts, readAlertState);
