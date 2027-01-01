import { useSyncExternalStore } from 'react';
import { saveSetting } from '../storage';
import { Candle } from './engine';

export const CHART_LOOK_SETTING = 'chart_look';

export type ChartType = 'candles' | 'hollow' | 'bars' | 'heikin' | 'line' | 'area';
export type LineLook = 'dashed' | 'dotted' | 'solid';

/** How every price chart looks. An empty colour follows the app: its win and loss colours, and day or night mode. */
export interface ChartLook {
  type: ChartType;
  up: string;
  down: string;
  hasBorders: boolean;
  borderUp: string;
  borderDown: string;
  hasWicks: boolean;
  wickUp: string;
  wickDown: string;
  line: string;
  background: string;
  backgroundEnd: string; // fades to this colour at the bottom
  text: string;
  textSize: number;
  gridVertical: boolean;
  gridHorizontal: boolean;
  grid: string;
  crosshair: string;
  crosshairLine: LineLook;
  hasVolume: boolean;
  hasPrices: boolean; // open, high, low and close in the corner
  hasPriceLine: boolean;
  hasCountdown: boolean;
  hasWatermark: boolean;
  hasNews: boolean; // big economic events, on the live chart
  isLog: boolean;
  timezone: string; // "UTC", "local" or a name such as "Africa/Johannesburg"
}

export const DEFAULT_LOOK: ChartLook = {
  type: 'candles', up: '', down: '', hasBorders: false, borderUp: '', borderDown: '', hasWicks: true, wickUp: '', wickDown: '', line: '',
  background: '', backgroundEnd: '', text: '', textSize: 11, gridVertical: true, gridHorizontal: true, grid: '', crosshair: '', crosshairLine: 'dashed',
  hasVolume: true, hasPrices: true, hasPriceLine: true, hasCountdown: true, hasWatermark: false, hasNews: true, isLog: false, timezone: 'UTC',
};

const TYPES: ChartType[] = ['candles', 'hollow', 'bars', 'heikin', 'line', 'area'];
const LINES: LineLook[] = ['dashed', 'dotted', 'solid'];

/** Ready-made colours. They leave everything else, such as the chart type, as the user has it. */
type LookColors = Pick<ChartLook, 'up' | 'down' | 'borderUp' | 'borderDown' | 'wickUp' | 'wickDown' | 'line' | 'background' | 'backgroundEnd' | 'text' | 'grid' | 'crosshair'>;
const colors = (set: Partial<LookColors>): LookColors => ({
  up: '', down: '', borderUp: '', borderDown: '', wickUp: '', wickDown: '', line: '', background: '', backgroundEnd: '', text: '', grid: '', crosshair: '', ...set,
});

export const LOOK_PRESETS: { id: string; name: string; colors: LookColors }[] = [
  { id: 'app', name: 'App colours', colors: colors({}) },
  { id: 'classic', name: 'Classic dark', colors: colors({ up: '#089981', down: '#f23645', line: '#2962ff', background: '#131722', text: '#b2b5be', grid: '#232733', crosshair: '#9598a1' }) },
  { id: 'paper', name: 'Classic light', colors: colors({ up: '#089981', down: '#f23645', line: '#2962ff', background: '#ffffff', text: '#131722', grid: '#eef0f4', crosshair: '#787b86' }) },
  { id: 'midnight', name: 'Midnight', colors: colors({ up: '#38bdf8', down: '#f472b6', line: '#38bdf8', background: '#0b1026', backgroundEnd: '#1b1440', text: '#a5b4fc', grid: '#1c2350', crosshair: '#818cf8' }) },
  { id: 'neon', name: 'Neon', colors: colors({ up: '#39ff9d', down: '#ff2e88', line: '#22d3ee', background: '#050507', text: '#9ca3af', grid: '#15151c', crosshair: '#22d3ee' }) },
  { id: 'mono', name: 'Black and white', colors: colors({ up: '#f4f4f5', down: '#52525b', wickUp: '#a1a1aa', wickDown: '#71717a', line: '#f4f4f5', background: '#09090b', text: '#a1a1aa', grid: '#18181b', crosshair: '#71717a' }) },
  { id: 'sepia', name: 'Sepia', colors: colors({ up: '#3f7d58', down: '#b4472e', line: '#8a5a2b', background: '#f6efe0', text: '#5c4a32', grid: '#e9dfca', crosshair: '#a08a68' }) },
];

const isTimezone = (value: unknown) => {
  if (value === 'local') return true;
  try {
    return typeof value === 'string' && value !== '' && Boolean(Intl.DateTimeFormat('en', { timeZone: value }));
  } catch {
    return false;
  }
};

const isColor = (value: unknown) => value === '' || (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value));

/** A saved look, with anything missing or damaged replaced by the default. */
export const parseLook = (json: string | null): ChartLook => {
  try {
    const saved = JSON.parse(json ?? 'null');
    if (!saved || typeof saved !== 'object') return DEFAULT_LOOK;
    const look = Object.fromEntries(Object.entries(DEFAULT_LOOK).map(([key, usual]) => {
      const value = saved[key];
      if (key === 'type') return [key, TYPES.includes(value) ? value : usual];
      if (key === 'crosshairLine') return [key, LINES.includes(value) ? value : usual];
      if (key === 'timezone') return [key, isTimezone(value) ? value : usual];
      if (key === 'textSize') return [key, typeof value === 'number' && value >= 8 && value <= 20 ? value : usual];
      if (typeof usual === 'boolean') return [key, typeof value === 'boolean' ? value : usual];
      return [key, isColor(value) ? value : usual];
    }));
    return look as unknown as ChartLook;
  } catch {
    return DEFAULT_LOOK;
  }
};

const listeners = new Set<() => void>();
let cache: { json: string | null; look: ChartLook } = { json: null, look: DEFAULT_LOOK };

export const readLook = (): ChartLook => {
  const json = localStorage.getItem(CHART_LOOK_SETTING);
  if (json !== cache.json) cache = { json, look: parseLook(json) };
  return cache.look;
};

export const saveLook = (look: ChartLook) => {
  saveSetting(CHART_LOOK_SETTING, JSON.stringify(look));
  listeners.forEach(notify => notify());
};

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

/** The look of the charts. Every chart on the page follows a change at once. */
export const useChartLook = () => useSyncExternalStore(subscribe, readLook);

export const isLightColor = (hex: string): boolean => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 150;
};

/** Every colour filled in. Text and lines suit the chosen background, also when that differs from day or night mode. */
export const resolveLook = (look: ChartLook, app: { isLight: boolean; winColor: string; lossColor: string }) => {
  const isLight = look.background ? isLightColor(look.background) : app.isLight;
  const up = look.up || app.winColor;
  const down = look.down || app.lossColor;
  return {
    isLight, up, down,
    borderUp: look.borderUp || up, borderDown: look.borderDown || down,
    wickUp: look.wickUp || up, wickDown: look.wickDown || down,
    line: look.line || (isLight ? '#2563eb' : '#3b82f6'),
    background: look.background || (isLight ? '#ffffff' : '#141820'),
    text: look.text || (isLight ? '#475569' : '#8b95a6'),
    grid: look.grid || (isLight ? '#eef2f7' : '#1a1f29'),
    border: look.grid || (isLight ? '#e2e8f0' : '#262d39'),
    crosshair: look.crosshair || (isLight ? '#94a3b8' : '#6b7588'),
  };
};

/** Smoothed candles: each one opens in the middle of the one before it. */
export const heikinAshi = (candles: Candle[]): Candle[] => {
  let open = 0;
  let close = 0;
  return candles.map((c, i) => {
    open = i === 0 ? (c.open + c.close) / 2 : (open + close) / 2;
    close = (c.open + c.high + c.low + c.close) / 4;
    return { ...c, open, close, high: Math.max(c.high, open, close), low: Math.min(c.low, open, close) };
  });
};

/** A Heikin Ashi candle that is still forming, from the finished one before it. */
export const formingHeikin = (before: Candle | undefined, candle: Candle): Candle => {
  if (!before) return heikinAshi([candle])[0];
  const open = (before.open + before.close) / 2;
  const close = (candle.open + candle.high + candle.low + candle.close) / 4;
  return { ...candle, open, close, high: Math.max(candle.high, open, close), low: Math.min(candle.low, open, close) };
};
