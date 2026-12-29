import { saveSetting } from '../storage';

const EVENT = 'open-market';
const VIEW_SETTING = 'live_chart';

/** Shows a market on the live chart, wherever the user is. The Android app calls this through the event as well. */
export const openMarket = (marketId: string) => window.dispatchEvent(new CustomEvent(EVENT, { detail: marketId }));

export const onOpenMarket = (listener: (marketId: string) => void) => {
  const listen = (e: Event) => listener(String((e as CustomEvent).detail));
  window.addEventListener(EVENT, listen);
  return () => window.removeEventListener(EVENT, listen);
};

/** The live chart opens on this market when it is next shown. */
export const rememberMarket = (marketId: string) => {
  let view = {};
  try {
    view = JSON.parse(localStorage.getItem(VIEW_SETTING) ?? '{}') ?? {};
  } catch { /* starts afresh */ }
  saveSetting(VIEW_SETTING, JSON.stringify({ ...view, marketId }));
};

/** The market of the notification that opened the app, once. */
export const takeStartMarket = (): string | null => {
  const marketId = /^#market=([\w-]+)$/.exec(window.location.hash)?.[1] ?? null;
  if (marketId) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return marketId;
};
