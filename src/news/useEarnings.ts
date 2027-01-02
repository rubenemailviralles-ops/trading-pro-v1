import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { marketOf } from '../replay/live';
import { expectNext, fileOfTicker, momentOfReport, parseEarnings, plainTicker, type Report } from './earnings';
import type { NewsEvent } from './types';

const URL = 'https://raw.githubusercontent.com/rubenemailviralles-ops/trading-pro-v1/earnings-dates/';
const STORE_KEY = 'earnings_dates'; // can be downloaded again, so it is kept out of backups
const ASK_EVERY = 12 * 3600_000;
const RETRY_EVERY = 10 * 60_000;
const KEPT = 40;

/** What is known of one company. Without reports, the SEC has none of it, such as for foreign companies. */
export interface Known { ticker: string; reports: Report[]; checkedAt: number }
export type EarningsState = Known | 'loading' | 'failed';

const readStored = (): Map<string, Known> => {
  try {
    const list = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as Known[];
    return new Map(list.filter(k => parseEarnings({ version: 1, checkedAt: k.checkedAt, companies: { [k.ticker]: k.reports } })).map(k => [k.ticker, k]));
  } catch {
    return new Map();
  }
};

let known: Map<string, Known> | null = null;
let version = 0;
const files = new Map<string, { askedAt: number; hasFailed: boolean; isLoading: boolean }>();
const listeners = new Set<() => void>();
const current = () => (known ??= readStored());
const tell = () => { version++; listeners.forEach(notify => notify()); };

/** Every company that was looked at. The rest of a file is not kept. */
const asked = new Set<string>();
const load = async (file: string) => {
  const mine = () => [...new Set([...asked, ...current().keys()])].filter(t => fileOfTicker(t) === file);
  const before = files.get(file);
  const isMissing = mine().some(t => !current().has(t));
  if (before?.isLoading || (before && !(isMissing && !before.hasFailed) && Date.now() - before.askedAt < (before.hasFailed ? RETRY_EVERY : ASK_EVERY))) return;
  const state = { askedAt: Date.now(), hasFailed: false, isLoading: true };
  files.set(file, state);
  try {
    const response = await fetch(URL + file, { signal: AbortSignal.timeout(20_000) });
    const read = response.ok ? parseEarnings(await response.json()) : null;
    if (!read) throw new Error(`HTTP ${response.status}`);
    mine().forEach(ticker => current().set(ticker, { ticker, reports: read.companies[ticker] ?? [], checkedAt: read.checkedAt }));
    // Losing this copy only means asking again, so a full storage is no reason to alarm anyone
    try { localStorage.setItem(STORE_KEY, JSON.stringify([...current().values()].slice(-KEPT))); } catch { /* asked again next time */ }
  } catch (e) {
    state.hasFailed = true; // the dates already here stay in use, and show their age
    console.warn('Could not load the dates of company results', e);
  }
  state.isLoading = false;
  tell();
};

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

/** The ticker of a share as the SEC writes it. */
export const tickerOf = (pair: string) => plainTicker(marketOf(pair)?.pair ?? pair);

/** When companies published their results. Give the pairs of shares only. */
export const useEarnings = (pairs: string[]): ((pair: string) => EarningsState) => {
  const wanted = [...new Set(pairs.map(tickerOf))].sort().join(' ');
  useEffect(() => {
    if (!wanted) return;
    const tickers = wanted.split(' ');
    tickers.forEach(t => asked.add(t));
    const refresh = () => new Set(tickers.map(fileOfTicker)).forEach(file => void load(file));
    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => clearInterval(timer);
  }, [wanted]);
  const at = useSyncExternalStore(subscribe, () => version);
  return useCallback((pair: string) => {
    const ticker = tickerOf(pair);
    return current().get(ticker) ?? (files.get(fileOfTicker(ticker))?.hasFailed ? 'failed' : 'loading');
  }, [at]);
};

/** Past and coming results as marks for the chart. */
export const earningsEvents = (pair: string, state: EarningsState, now: number): NewsEvent[] => {
  if (typeof state === 'string') return [];
  const currency = marketOf(pair)?.pair ?? pair;
  const past = state.reports.map((r): NewsEvent => ({ time: momentOfReport(r), currency, title: 'results', ...(r.length === 10 ? { isAbout: true } : {}) }));
  const next = expectNext(state.reports, now);
  return next ? [...past, { time: Math.max(next.time, now), currency, title: 'results likely', isAbout: true, likely: { from: next.from, to: next.to } }] : past;
};
