import { useSyncExternalStore } from 'react';
import { saveSetting } from '../storage';

// What the trader set for prop firm mode, cool-down and earned risk.

export const GUARDS_KEY = 'risk_guards';
/** On this device only, as a break ends by itself. */
const BREAK_KEY = 'risk_break_until';

/** How the line of the total loss moves: not at all, with the balance at the end of a day, or with every new high. */
export type TotalLossMode = 'fixed' | 'daily' | 'daily-to-start' | 'always';

/** One account at a prop firm. Limits are shares of its size in percent, and 0 means that the firm has no such rule. */
export interface PropRules {
  target: number;
  dailyLoss: number;
  totalLoss: number;
  totalLossMode: TotalLossMode;
  minDays: number;
  /** The most that one day may bring, as a share of the profit made or of the target. */
  bestDay: number;
  bestDayOf: 'profit' | 'target';
  /** When the firm's day starts, such as 00:00 in Prague. */
  dayStart: string;
  dayZone: string;
}

export interface PropAccount extends PropRules {
  id: string;
  name: string;
  size: number;
  currency: string;
  /** Usual risk of a trade in this account, in percent. */
  risk: number;
  /** New trades stop at this share of a loss limit, as reaching the limit itself can end the account. */
  stopAt: number;
  /** Trades closed from this day on count, on top of the balance of that moment. */
  since: string;
  startBalance: number;
}

export type Level = 'demo' | 'small' | 'full';
export const LEVELS: Level[] = ['demo', 'small', 'full'];

export interface GuardSettings {
  prop: { isOn: boolean; accounts: PropAccount[]; /** The account that new trades count for, or none. */ activeId: string | null };
  coolDown: { isOn: boolean; minutes: number };
  earned: {
    isOn: boolean;
    /** Trades needed to go up a level. */
    trades: number;
    /** Small size, as a share of the usual risk in percent. */
    smallShare: number;
    /** Levels set by hand, from a moment on. */
    starts: Record<string, { level: Level; at: number }>;
  };
}

export const DEFAULT_GUARDS: GuardSettings = {
  prop: { isOn: false, accounts: [], activeId: null },
  coolDown: { isOn: true, minutes: 15 },
  earned: { isOn: false, trades: 20, smallShare: 50, starts: {} },
};

export const PROP_ZONES: [string, string][] = [
  ['Europe/Prague', 'Prague'], ['America/Chicago', 'Chicago'], ['America/New_York', 'New York'], ['Europe/London', 'London'],
  ['Europe/Athens', 'Athens (MetaTrader time)'], ['UTC', 'UTC'], ['local', 'My time'],
];

const FTMO = { dayStart: '00:00', dayZone: 'Europe/Prague', bestDay: 50, bestDayOf: 'profit' } as const;
const TOPSTEP = { target: 6, totalLossMode: 'daily-to-start', minDays: 0, bestDay: 55, bestDayOf: 'target', dayStart: '17:00', dayZone: 'America/Chicago' } as const;

/** Copied by hand from the firms' own pages, which the form links to. */
export const PRESETS_CHECKED = '1 January 2027';
export const PROP_PRESETS: { id: string; name: string; size: number; url?: string; rules: PropRules }[] = [
  { id: 'ftmo-2', name: 'FTMO 2-Step Challenge', size: 100_000, url: 'https://ftmo.com/en/trading-objectives', rules: { ...FTMO, target: 10, dailyLoss: 5, totalLoss: 10, totalLossMode: 'fixed', minDays: 4 } },
  { id: 'ftmo-2v', name: 'FTMO 2-Step Verification', size: 100_000, url: 'https://ftmo.com/en/trading-objectives', rules: { ...FTMO, target: 5, dailyLoss: 5, totalLoss: 10, totalLossMode: 'fixed', minDays: 4 } },
  { id: 'ftmo-1', name: 'FTMO 1-Step Challenge', size: 100_000, url: 'https://ftmo.com/en/trading-objectives', rules: { ...FTMO, target: 10, dailyLoss: 3, totalLoss: 10, totalLossMode: 'daily', minDays: 0 } },
  { id: 'topstep-50', name: 'Topstep 50K Combine', size: 50_000, url: 'https://help.topstep.com/en/articles/8284197-what-is-the-trading-combine', rules: { ...TOPSTEP, dailyLoss: 2, totalLoss: 4 } },
  { id: 'topstep-100', name: 'Topstep 100K Combine', size: 100_000, url: 'https://help.topstep.com/en/articles/8284197-what-is-the-trading-combine', rules: { ...TOPSTEP, dailyLoss: 2, totalLoss: 3 } },
  { id: 'own', name: 'Another firm', size: 100_000, rules: { ...FTMO, target: 10, dailyLoss: 5, totalLoss: 10, totalLossMode: 'fixed', minDays: 0, bestDay: 0 } },
];

// --- Reading what was saved ---------------------------------------------------------

type Fields = Record<string, unknown>;
const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const within = (value: unknown, min: number, max: number, usual: number) => (typeof value === 'number' && value >= min && value <= max ? value : usual);
const oneOf = <T,>(value: unknown, options: readonly T[], usual: T) => (options.includes(value as T) ? value as T : usual);
const textOr = (value: unknown, usual: string) => (typeof value === 'string' && value !== '' ? value : usual);
const isZone = (zone: string) => {
  if (zone === 'local') return true;
  try {
    return Boolean(Intl.DateTimeFormat('en', { timeZone: zone }));
  } catch {
    return false;
  }
};

const readAccount = (saved: unknown): PropAccount[] => {
  if (!isRecord(saved) || typeof saved.id !== 'string') return [];
  const size = within(saved.size, 1, 1e12, 100_000);
  const zone = textOr(saved.dayZone, 'UTC');
  return [{
    id: saved.id, name: textOr(saved.name, 'Prop account'), size, currency: textOr(saved.currency, 'USD'),
    risk: within(saved.risk, 0.01, 10, 0.5), stopAt: within(saved.stopAt, 10, 100, 80),
    since: /^\d{4}-\d{2}-\d{2}$/.test(String(saved.since)) ? String(saved.since) : '2000-01-01', startBalance: within(saved.startBalance, 0, 1e12, size),
    target: within(saved.target, 0, 1000, 0), dailyLoss: within(saved.dailyLoss, 0, 100, 0), totalLoss: within(saved.totalLoss, 0, 100, 0),
    totalLossMode: oneOf(saved.totalLossMode, ['fixed', 'daily', 'daily-to-start', 'always'], 'fixed'),
    minDays: within(saved.minDays, 0, 365, 0), bestDay: within(saved.bestDay, 0, 100, 0), bestDayOf: oneOf(saved.bestDayOf, ['profit', 'target'], 'profit'),
    dayStart: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(saved.dayStart)) ? String(saved.dayStart) : '00:00', dayZone: isZone(zone) ? zone : 'UTC',
  }];
};

/** The saved settings, with anything missing or damaged replaced by the default. */
export const parseGuards = (json: string | null): GuardSettings => {
  let saved: unknown;
  try {
    saved = JSON.parse(json ?? 'null');
  } catch {
    return DEFAULT_GUARDS;
  }
  if (!isRecord(saved)) return DEFAULT_GUARDS;
  const [prop, coolDown, earned] = [saved.prop, saved.coolDown, saved.earned].map(part => (isRecord(part) ? part : {}));
  const accounts = Array.isArray(prop.accounts) ? prop.accounts.flatMap(readAccount) : [];
  const starts = Object.entries(isRecord(earned.starts) ? earned.starts : {})
    .filter((entry): entry is [string, { level: Level; at: number }] => isRecord(entry[1]) && LEVELS.includes(entry[1].level as Level) && typeof entry[1].at === 'number');
  return {
    prop: { isOn: prop.isOn === true, accounts, activeId: accounts.some(a => a.id === prop.activeId) ? prop.activeId as string : null },
    coolDown: { isOn: coolDown.isOn !== false, minutes: within(coolDown.minutes, 1, 24 * 60, DEFAULT_GUARDS.coolDown.minutes) },
    earned: {
      isOn: earned.isOn === true, trades: within(earned.trades, 5, 500, DEFAULT_GUARDS.earned.trades),
      smallShare: within(earned.smallShare, 1, 100, DEFAULT_GUARDS.earned.smallShare), starts: Object.fromEntries(starts),
    },
  };
};

const listeners = new Set<() => void>();
const tell = () => listeners.forEach(notify => notify());
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  window.addEventListener('storage', notify); // changed in another tab
  return () => { listeners.delete(notify); window.removeEventListener('storage', notify); };
};

let cache: { json: string | null; settings: GuardSettings } = { json: null, settings: DEFAULT_GUARDS };
export const readGuards = (): GuardSettings => {
  const json = localStorage.getItem(GUARDS_KEY);
  if (json !== cache.json) cache = { json, settings: parseGuards(json) };
  return cache.settings;
};
/** Changes one of the three guards. */
export const saveGuard = <K extends keyof GuardSettings>(name: K, change: Partial<GuardSettings[K]>): void => {
  const settings = readGuards();
  saveSetting(GUARDS_KEY, JSON.stringify({ ...settings, [name]: { ...settings[name], ...change } }));
  tell();
};
export const useGuardSettings = () => useSyncExternalStore(subscribe, readGuards);

const readBreak = () => Number(localStorage.getItem(BREAK_KEY)) || 0;
/** The moment that the trader's break ends, in milliseconds, or one in the past. */
export const useBreakEnd = () => useSyncExternalStore(subscribe, readBreak);
export const startBreak = (minutes: number) => { saveSetting(BREAK_KEY, String(Date.now() + minutes * 60_000)); tell(); };
export const endBreak = () => { localStorage.removeItem(BREAK_KEY); tell(); };
