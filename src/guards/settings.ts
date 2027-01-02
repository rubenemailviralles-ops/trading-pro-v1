import { useSyncExternalStore } from 'react';
import { saveSetting } from '../storage';

// What the trader set for prop firm mode, cool-down and earned risk.

export const GUARDS_KEY = 'risk_guards';
/** On this device only, as a break ends by itself. */
const BREAK_KEY = 'risk_break_until';

/**
 * How the line of the total loss moves: not at all, with the balance at the end of a day, or with every new high. With
 * "to-start" it stops at the starting size.
 */
export const LOSS_MODES = ['fixed', 'daily', 'daily-to-start', 'always', 'always-to-start'] as const;
export type TotalLossMode = typeof LOSS_MODES[number];

/** The rules of one step. Limits are shares of the account size in percent, and 0 means that the firm has no such rule. */
export interface PropRules {
  target: number;
  dailyLoss: number;
  /** Reaching the daily limit only stops the day, where at other firms it ends the account. */
  dailyPauses: boolean;
  totalLoss: number;
  totalLossMode: TotalLossMode;
  /** How far above the starting size a line that goes "to start" stops. */
  lockAbove: number;
  minDays: number;
  /** A day only counts with at least this much profit. */
  dayProfit: number;
  /** The most that one day may bring, as a share of the profit made or of the target. */
  bestDay: number;
  bestDayOf: 'profit' | 'target';
  /** Calendar days to reach the target. */
  maxDays: number;
  /** No orders within this many minutes of big news. */
  newsMinutes: number;
  /** Trades have to be closed before the weekend. */
  noWeekend: boolean;
  /** When the firm's day starts, such as 00:00 in Prague. */
  dayStart: string;
  dayZone: string;
}

export type EndReason = 'daily' | 'total' | 'time' | 'other';

/** One step of one account at a prop firm. Going on to the next step makes a new one, so that each keeps its own history. */
export interface PropAccount extends PropRules {
  id: string;
  name: string;
  firm: string;
  /** The challenge in the app's own list that it was made from. */
  programId: string | null;
  /** The same for all steps of one challenge. */
  groupId: string;
  /** Counted from 1. The step after the last one is the funded account. */
  step: number;
  steps: number;
  status: 'active' | 'passed' | 'failed';
  endedAt: number | null;
  endReason: EndReason | null;
  /** Trades that come in from this broker connection count by themselves. */
  source: string | null;
  /** The group whose trades are copied to this account. */
  copies: string | null;
  size: number;
  currency: string;
  /** Usual risk of a trade in this account, in percent. */
  risk: number;
  /** New trades stop at this share of a loss limit, as reaching the limit itself can end the account. */
  stopAt: number;
  /** Trades closed from this day on count, on top of the balance of that moment. */
  since: string;
  /** The exact moment, for a step that began when the one before it was passed. */
  startedAt: number | null;
  startBalance: number;
}
export const isFunded = ({ step, steps }: Pick<PropAccount, 'step' | 'steps'>): boolean => step > steps;

export const MONEY_KINDS = ['fee', 'reset', 'activation', 'payout', 'refund'] as const;
export type MoneyKind = typeof MONEY_KINDS[number];
/** Something paid to a firm, or received from one. */
export interface MoneyEntry {
  id: string;
  kind: MoneyKind;
  /** Always above 0. What a payout or refund brought, or what the rest cost. */
  amount: number;
  currency: string;
  at: number;
  firm: string;
  accountId: string | null;
  /** What a payout took out of the account, before the firm's share. */
  taken?: number;
}
export const isIncome = (kind: MoneyKind): boolean => kind === 'payout' || kind === 'refund';

export type Level = 'demo' | 'small' | 'full';
export const LEVELS: Level[] = ['demo', 'small', 'full'];

export interface GuardSettings {
  prop: { isOn: boolean; accounts: PropAccount[]; money: MoneyEntry[]; /** The account that new trades count for, or none. */ activeId: string | null };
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
  prop: { isOn: false, accounts: [], money: [], activeId: null },
  coolDown: { isOn: true, minutes: 15 },
  earned: { isOn: false, trades: 20, smallShare: 50, starts: {} },
};

export const PROP_ZONES: [string, string][] = [
  ['Europe/Prague', 'Prague'], ['America/Chicago', 'Chicago'], ['America/New_York', 'New York'], ['Europe/London', 'London'],
  ['Europe/Athens', 'Athens (MetaTrader time)'], ['UTC', 'UTC'], ['local', 'My time'],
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

const moment = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Accounts from before the steps of a challenge existed know their firm only by name. */
const FIRST_FIRMS = ['FTMO', 'Topstep'];

const readAccount = (saved: unknown): PropAccount[] => {
  if (!isRecord(saved) || typeof saved.id !== 'string') return [];
  const size = within(saved.size, 1, 1e12, 100_000);
  const zone = textOr(saved.dayZone, 'UTC');
  const name = textOr(saved.name, 'Prop account');
  const steps = within(saved.steps, 0, 5, 1);
  // The first version gave this challenge a best day rule that the firm does not have
  const isWrongFtmo = saved.step === undefined && name.startsWith('FTMO 2-Step') && saved.bestDay === 50 && saved.bestDayOf === 'profit';
  return [{
    id: saved.id, name, size, currency: textOr(saved.currency, 'USD'),
    firm: textOr(saved.firm, FIRST_FIRMS.find(f => name.startsWith(f)) ?? name), programId: typeof saved.programId === 'string' ? saved.programId : null, groupId: textOr(saved.groupId, saved.id),
    step: within(saved.step, 1, steps + 1, 1), steps,
    status: oneOf(saved.status, ['active', 'passed', 'failed'], 'active'), endedAt: moment(saved.endedAt), endReason: oneOf<EndReason | null>(saved.endReason, ['daily', 'total', 'time', 'other'], null),
    source: typeof saved.source === 'string' ? saved.source : null, copies: typeof saved.copies === 'string' ? saved.copies : null,
    risk: within(saved.risk, 0.01, 10, 0.5), stopAt: within(saved.stopAt, 10, 100, 80),
    since: /^\d{4}-\d{2}-\d{2}$/.test(String(saved.since)) ? String(saved.since) : '2000-01-01', startedAt: moment(saved.startedAt), startBalance: within(saved.startBalance, 0, 1e12, size),
    target: within(saved.target, 0, 1000, 0), dailyLoss: within(saved.dailyLoss, 0, 100, 0), dailyPauses: saved.dailyPauses === true, totalLoss: within(saved.totalLoss, 0, 100, 0),
    totalLossMode: oneOf(saved.totalLossMode, LOSS_MODES, 'fixed'), lockAbove: within(saved.lockAbove, 0, 100, 0),
    minDays: within(saved.minDays, 0, 365, 0), dayProfit: within(saved.dayProfit, 0, 100, 0),
    bestDay: isWrongFtmo ? 0 : within(saved.bestDay, 0, 100, 0), bestDayOf: oneOf(saved.bestDayOf, ['profit', 'target'], 'profit'),
    maxDays: within(saved.maxDays, 0, 3650, 0), newsMinutes: within(saved.newsMinutes, 0, 120, 0), noWeekend: saved.noWeekend === true,
    dayStart: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(saved.dayStart)) ? String(saved.dayStart) : '00:00', dayZone: isZone(zone) ? zone : 'UTC',
  }];
};

const readMoney = (saved: unknown): MoneyEntry[] => {
  if (!isRecord(saved) || typeof saved.id !== 'string' || !MONEY_KINDS.includes(saved.kind as MoneyKind) || moment(saved.at) === null) return [];
  const amount = within(saved.amount, 0, 1e12, 0);
  return [{
    id: saved.id, kind: saved.kind as MoneyKind, amount, currency: textOr(saved.currency, 'USD'), at: saved.at as number, firm: textOr(saved.firm, 'Another firm'),
    accountId: typeof saved.accountId === 'string' ? saved.accountId : null, ...(saved.kind === 'payout' && typeof saved.taken === 'number' && saved.taken >= 0 ? { taken: saved.taken } : {}),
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
    prop: { isOn: prop.isOn === true, accounts, money: Array.isArray(prop.money) ? prop.money.flatMap(readMoney) : [], activeId: accounts.some(a => a.id === prop.activeId && a.status === 'active') ? prop.activeId as string : null },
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
