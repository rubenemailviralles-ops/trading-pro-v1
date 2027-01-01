import { useSyncExternalStore } from 'react';
import { saveSetting } from '../storage';

export const CHARTS_SETTING = 'saved_charts';

/** Where a chart is open. The live chart and the replay can each have another one open. */
export type Place = 'live' | 'replay';

export interface SavedChart {
  id: string;
  name: string;
  marketId: string;
  drawings: unknown[];
  updatedAt: number;
}

export interface ChartStore {
  charts: SavedChart[];
  /** The chart that is open for each place and market. Missing while an empty chart has nothing on it yet. */
  open: Record<string, string>;
}

const EMPTY: ChartStore = { charts: [], open: {} };
const slot = (place: Place, marketId: string) => `${place}:${marketId}`;

export const parseCharts = (json: string | null): ChartStore => {
  try {
    const saved = JSON.parse(json ?? 'null');
    if (!saved || !Array.isArray(saved.charts)) return EMPTY;
    const charts = saved.charts.filter((c: Partial<SavedChart> | null) =>
      c && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.marketId === 'string' && Array.isArray(c.drawings));
    return { charts, open: saved.open && typeof saved.open === 'object' ? saved.open : {} };
  } catch {
    return EMPTY;
  }
};

export const chartsOf = (store: ChartStore, marketId: string) => store.charts.filter(c => c.marketId === marketId).sort((a, b) => b.updatedAt - a.updatedAt);

export const openChart = (store: ChartStore, place: Place, marketId: string): SavedChart | undefined =>
  store.charts.find(c => c.id === store.open[slot(place, marketId)] && c.marketId === marketId);

/** The chart whose drawings a test uses: the one that was picked, or else the one that is open, or the newest. */
export const drawnChart = (store: ChartStore, marketId: string, picked: string | null, first: Place = 'replay'): SavedChart | null => {
  const charts = chartsOf(store, marketId).filter(c => c.drawings.length > 0);
  const open = [first, first === 'live' ? 'replay' as const : 'live' as const].map(place => openChart(store, place, marketId)?.id);
  return [picked, ...open].flatMap(id => charts.find(c => c.id === id) ?? [])[0] ?? charts[0] ?? null;
};

/** A name that no other chart of this market has, such as "BTC/USD chart 2". */
export const freeName = (store: ChartStore, marketId: string, base: string): string => {
  const names = new Set(chartsOf(store, marketId).map(c => c.name.toLowerCase()));
  for (let n = 1; ; n++) if (!names.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
};

export const withOpen = (store: ChartStore, place: Place, marketId: string, id: string | null): ChartStore => {
  const open = { ...store.open };
  if (id) open[slot(place, marketId)] = id;
  else delete open[slot(place, marketId)];
  return { ...store, open };
};

export const withChart = (store: ChartStore, chart: SavedChart): ChartStore => ({
  ...store, charts: store.charts.some(c => c.id === chart.id) ? store.charts.map(c => (c.id === chart.id ? chart : c)) : [...store.charts, chart],
});

export const withoutChart = (store: ChartStore, id: string): ChartStore => ({
  charts: store.charts.filter(c => c.id !== id),
  open: Object.fromEntries(Object.entries(store.open).filter(([, openId]) => openId !== id)),
});

export const newChartId = () => `chart-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const listeners = new Set<() => void>();
let cache: { json: string | null; store: ChartStore } = { json: null, store: EMPTY };

export const readCharts = (): ChartStore => {
  const json = localStorage.getItem(CHARTS_SETTING);
  if (json !== cache.json) cache = { json, store: parseCharts(json) };
  return cache.store;
};

export const saveCharts = (store: ChartStore) => {
  saveSetting(CHARTS_SETTING, JSON.stringify(store));
  listeners.forEach(notify => notify());
};

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

export const useChartStore = () => useSyncExternalStore(subscribe, readCharts);
