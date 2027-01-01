import { useCallback, useEffect, useRef, useState } from 'react';
import { applyImport, BrokerTrade, planImport, toUtc } from './brokerImport';
import { readDeleted } from './brokerSync';
import { saveSetting } from './storage';
import { LiveTrade } from './types';

// Reads the trades that the MetaTrader add-on (public/metatrader) has sent to the online storage.

/** Calls a function or reads rows of the online storage as the profile that is signed in. */
export type CloudRequest = <T>(path: string, body?: unknown) => Promise<T>;

/** A closed trade as the add-on writes it. Times are the broker's own clock, in seconds. */
export interface SentTrade {
  id: string;
  symbol: string;
  side: 'long' | 'short';
  size: number;
  entry: number;
  exit: number;
  opened: number;
  closed: number;
  /** The stop that the entry was sent with, and the last one the trade had. Zero stands for none. */
  stop: number;
  lastStop: number;
  target: number;
  profit: number;
  costs: number;
  currency: string;
  /** Hours the broker's clock was ahead of UTC when this was sent. */
  offset: number;
}
export interface SentRow { account: string; rev: number; data: SentTrade }

const PAGE = 1000;
const HOUR = 3_600_000;

/** A new secret for the add-on. Whoever has it can add trades, but read nothing. */
export const makeCode = (): string => [...crypto.getRandomValues(new Uint8Array(20))].map(b => b.toString(16).padStart(2, '0')).join('');

export const linkMetaTrader = (request: CloudRequest, code: string | null): Promise<unknown> => request('rpc/metatrader_link', { code });

/** What was sent after a number, oldest first. */
export async function readSent(request: CloudRequest, after: number): Promise<SentRow[]> {
  const rows: SentRow[] = [];
  for (let from = after; ;) {
    const page = await request<SentRow[]>(`metatrader_trades?select=account,rev,data&rev=gt.${from}&order=rev&limit=${PAGE}`);
    rows.push(...page);
    if (page.length < PAGE) return rows;
    from = page[page.length - 1].rev;
  }
}

/**
 * Most brokers run MetaTrader 7 hours ahead of New York, which changes between summer and winter. Any other clock
 * is taken to be the same all year.
 */
const toRealTime = (brokerTime: number, offset: number, now: number): number => {
  const common = (now + offset * HOUR) - toUtc(now + offset * HOUR, 'metatrader');
  return common === offset * HOUR ? toUtc(brokerTime, 'metatrader') : brokerTime - offset * HOUR;
};

/** The key is the same as that of a saved report, so importing a trade both ways adds it once. */
export function toBrokerTrade({ account, data: t }: SentRow, now = Date.now()): BrokerTrade {
  return {
    key: [`mt${account}`, t.id, t.opened * 1000, t.closed * 1000].join(':'),
    symbol: t.symbol, direction: t.side, volume: t.size, entryPrice: t.entry, exitPrice: t.exit,
    stopLoss: t.stop || t.lastStop || undefined, stopIsOriginal: t.stop > 0, takeProfit: t.target || undefined,
    openedAt: toRealTime(t.opened * 1000, t.offset, now), closedAt: toRealTime(t.closed * 1000, t.offset, now), timesAreUtc: true,
    profit: Number(t.profit.toFixed(2)), fees: Number(t.costs.toFixed(2)),
  };
}

/** Puts what was sent into the journal, each account in its own currency. */
export function mergeSent(journal: LiveTrade[], rows: SentRow[], settings: { systemId: string; risk?: number; from: number }): { journal: LiveTrade[]; count: number } {
  const deleted = new Set(readDeleted());
  let next = journal;
  let count = 0;
  new Set(rows.map(r => r.account)).forEach(account => {
    const own = rows.filter(r => r.account === account);
    const trades = own.map(r => toBrokerTrade(r)).filter(t => t.closedAt >= settings.from && !deleted.has(t.key));
    const plan = planImport(
      { format: 'MetaTrader', trades, currency: own[0].data.currency, source: `metatrader:${account}`, unreadable: 0, dateOrderUnclear: false }, next, { clock: '0', riskAmount: settings.risk });
    const chosen = plan.rows.filter(row => row.kind !== 'logged');
    if (chosen.length > 0) next = applyImport(next, chosen, settings.systemId);
    count += chosen.length;
  });
  return { journal: next, count };
}

// --- Keeping the journal up to date --------------------------------------------------

const STATE_KEY = 'metatrader_sync';
const CHECK_MS = 60_000;

export interface MetaTraderLink {
  code: string;
  systemId: string;
  risk?: number;
  /** Trades closed before this stay out of the journal. */
  from: number;
  /** The number of the newest trade that was read. */
  rev: number;
  /** When the add-on first got through. */
  seenAt?: number;
}

const readLink = (): MetaTraderLink | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null');
    return typeof saved?.code === 'string' && typeof saved.rev === 'number' && typeof saved.from === 'number' ? saved : null;
  } catch {
    return null;
  }
};

export interface MetaTraderSync {
  link: MetaTraderLink | null;
  error: string | null;
  connect: (settings: { systemId: string; risk?: number; from: number }) => Promise<void>;
  disconnect: () => Promise<void>;
}

interface Options {
  /** Null while nobody is signed in, or without online storage. */
  request: CloudRequest | null;
  liveTrades: LiveTrade[];
  onChange: (update: (trades: LiveTrade[]) => LiveTrade[]) => void;
  systems: { id: string }[];
  onImported?: (count: number, source: string) => void;
}

export function useMetaTraderSync({ request, ...rest }: Options): MetaTraderSync {
  const [link, setLink] = useState(readLink);
  const [error, setError] = useState<string | null>(null);
  const now = useRef({ ...rest, link });
  now.current = { ...rest, link: now.current.link };
  const isRunning = useRef(false);

  const store = useCallback((next: MetaTraderLink | null) => {
    now.current.link = next;
    setLink(next);
    if (next) saveSetting(STATE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STATE_KEY);
  }, []);

  const check = useCallback(async () => {
    const { link: asked, systems } = now.current;
    const systemId = systems.find(s => s.id === asked?.systemId)?.id ?? systems[0]?.id;
    if (!request || !asked || !systemId || isRunning.current || document.visibilityState !== 'visible') return;
    isRunning.current = true;
    try {
      const rows = await readSent(request, asked.rev);
      const seen = asked.seenAt || rows.length > 0 ? null : await request<{ last_push: string | null }[]>('metatrader_links?select=last_push');
      if (now.current.link?.code !== asked.code) return; // disconnected meanwhile
      const settings = { ...asked, systemId };
      const { count } = mergeSent(now.current.liveTrades, rows, settings);
      if (count > 0) {
        now.current.onChange(journal => mergeSent(journal, rows, settings).journal);
        now.current.onImported?.(count, 'MetaTrader');
      }
      const isSeen = rows.length > 0 || Boolean(seen?.[0]?.last_push);
      if (isSeen) store({ ...asked, rev: rows.at(-1)?.rev ?? asked.rev, seenAt: asked.seenAt ?? Date.now() });
      setError(null);
    } catch (e) {
      console.error('Reading from MetaTrader failed', e);
      setError('Could not read your MetaTrader trades. The app keeps trying.');
    } finally {
      isRunning.current = false;
    }
  }, [request, store]);

  const code = link?.code;
  useEffect(() => {
    if (!request || !code) return;
    void check();
    const timer = setInterval(() => void check(), CHECK_MS);
    const onShow = () => void check();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [check, request, code]);

  const connect = useCallback<MetaTraderSync['connect']>(async settings => {
    const fresh = makeCode();
    await linkMetaTrader(request!, fresh);
    store({ ...settings, code: fresh, rev: 0 });
  }, [request, store]);

  const disconnect = useCallback(async () => {
    await linkMetaTrader(request!, null);
    store(null);
    setError(null);
  }, [request, store]);

  return { link, error, connect, disconnect };
}
