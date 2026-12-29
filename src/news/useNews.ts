import { useEffect, useSyncExternalStore } from 'react';
import { newest, parseNews } from './news';
import bundled from './bundled-news.json';
import type { NewsFile } from './types';

const URL = 'https://raw.githubusercontent.com/rubenemailviralles-ops/trading-pro-v1/news-dates/news.json';
const STORE_KEY = 'news_dates'; // can be downloaded again, so it is kept out of backups
const ASK_EVERY = 6 * 3600_000;
const RETRY_EVERY = 10 * 60_000;

const readStored = (): NewsFile => {
  const included = bundled as NewsFile;
  try {
    const stored = parseNews(JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null'));
    return stored ? newest(included, stored) : included;
  } catch {
    return included;
  }
};

let news: NewsFile | null = null;
let askedAt = 0;
let hasFailed = false;
const listeners = new Set<() => void>();
const current = () => (news ??= readStored());

const refresh = async () => {
  if (Date.now() - askedAt < (hasFailed ? RETRY_EVERY : ASK_EVERY)) return;
  askedAt = Date.now();
  try {
    const response = await fetch(URL, { signal: AbortSignal.timeout(20_000) });
    const file = response.ok ? parseNews(await response.json()) : null;
    if (!file) throw new Error(`HTTP ${response.status}`);
    hasFailed = false;
    news = newest(current(), file);
    listeners.forEach(notify => notify());
    // Losing this copy only means asking again, so a full storage is no reason to alarm anyone
    try { localStorage.setItem(STORE_KEY, JSON.stringify(news)); } catch { /* asked again next time */ }
  } catch (e) {
    hasFailed = true; // the dates already here stay in use, and show their age
    console.warn('Could not refresh the news dates', e);
  }
};

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

/** The dates of big economic events. They are there at once and refresh in the background. */
export const useNews = (): NewsFile => {
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 60_000);
    return () => clearInterval(timer);
  }, []);
  return useSyncExternalStore(subscribe, current);
};
