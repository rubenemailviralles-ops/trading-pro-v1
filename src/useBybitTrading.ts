import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BybitClient, BybitError, BybitRegion } from './bybit';
import {
  AccountRules, checkTradeKey, closePosition, dollars, findOrder, forgetTradeKey, openTrading, OrderPlan, OrderResult, Quote, readClosing, readPosition,
  readPositions, readQuote, readRules, readTradeKeys, saveTradeKey, sendEntry, setExits, sizeOrder, SizedOrder, toStep, TradeAccount, TradeKey, TradeKeys,
} from './bybitTrade';
import { computeOutcomeAndR } from './components/LiveTradesTracker';
import { saveSetting } from './storage';
import { LiveTrade } from './types';

// Kept out of backups
const PENDING_KEYS: Record<TradeAccount, string> = { demo: 'bybit_pending_order', real: 'bybit_pending_order_real' };
const ACCOUNTS: TradeAccount[] = ['demo', 'real'];
const FOLLOW_MS = 5000;
const CLOCK_MS = 5 * 60_000; // Bybit's clock is checked again this often
const LOST_ORDER_MS = 60_000; // an order Bybit does not know after this long never arrived
/** Bybit gave up on these itself, so the order may have gone through all the same. */
const UNSURE_CODES = [10000, 10016];

/** An order that was sent, saved first so that closing the app at that moment loses nothing. */
interface Pending {
  linkId: string;
  symbol: string;
  sentAt: number;
  account: TradeAccount;
  tick: string;
  takerFee: number;
  trade: LiveTrade;
}

export type ExitChange = { stop?: number; target?: number | null; trailR?: number | null };
export type LiveBroker = NonNullable<NonNullable<LiveTrade['broker']>['live']>;

export interface BybitTrading {
  /** Which accounts are connected. Both can be, each with its own key. */
  accounts: Record<TradeAccount, boolean>;
  /** An order is on its way, so nothing else can be sent. */
  isBusy: boolean;
  /** What last happened to a trade, for the trader to read. */
  notice: { text: string; isProblem: boolean } | null;
  clearNotice: () => void;
  connect: (account: TradeAccount, region: BybitRegion, apiKey: string, secret: string) => Promise<void>;
  disconnect: (account: TradeAccount) => Promise<void>;
  quote: (account: TradeAccount, symbol: string) => Promise<Quote>;
  place: (account: TradeAccount, symbol: string, plan: OrderPlan, trade: LiveTrade) => Promise<LiveTrade>;
  setLevels: (trade: LiveTrade, change: ExitChange) => Promise<void>;
  close: (trade: LiveTrade) => Promise<void>;
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const readPending = (account: TradeAccount): Pending | null => {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEYS[account]) ?? 'null');
  } catch {
    return null;
  }
};
const textOf = (e: unknown): string => {
  if (e instanceof BybitError) return e.message;
  console.error('Bybit trading failed', e);
  return 'Something went wrong. Check the trade on Bybit.';
};
const isLiveOn = (trade: LiveTrade, account: TradeAccount) => trade.status === 'active' && trade.broker?.live?.account === account;
const riskOf = (trade: LiveTrade) => Math.abs(trade.entryPrice - trade.stopLoss!);

/** The journal entry for an order that was filled, at the price and size Bybit really gave. */
const toFilledTrade = ({ trade, symbol, account, takerFee }: Pending, filled: OrderResult): LiveTrade => {
  const fee = filled.fee ?? filled.size * filled.price * takerFee;
  const opened = new Date(filled.at).toISOString();
  const stop = trade.stopLoss!;
  return {
    ...trade,
    entryPrice: filled.price,
    date: opened.slice(0, 10),
    time: opened.slice(11, 16),
    chart: { ...trade.chart, stop, since: Math.floor(filled.at / 1000) },
    broker: {
      key: `bybit:${symbol}:${trade.direction}:${filled.orderId}`, name: 'Bybit', volume: filled.size, currency: 'USD', fees: Number(fee.toFixed(4)),
      live: {
        account, symbol, openedAt: filled.at,
        risk: Number((filled.size * Math.abs(filled.price - stop) + fee + filled.size * stop * takerFee).toFixed(2)),
      },
    },
  };
};

/** Places trades on Bybit, and keeps the journal in step with them until they close. */
export function useBybitTrading(liveTrades: LiveTrade[], onChange: (update: (trades: LiveTrade[]) => LiveTrade[]) => void, isOn: boolean): BybitTrading {
  const [keys, setKeys] = useState<TradeKeys>({});
  const [isBusy, setIsBusy] = useState(false);
  const [notice, setNotice] = useState<BybitTrading['notice']>(null);
  const journal = useRef(liveTrades);
  useEffect(() => { journal.current = liveTrades; }, [liveTrades]);
  const sessions = useRef<Partial<Record<TradeAccount, { key: TradeKey; client: Promise<BybitClient>; openedAt: number; rules: Map<string, Promise<AccountRules>> }>>>({});
  const isSending = useRef(false);
  const isFollowing = useRef(false);
  const revision = useRef(0); // goes up with each change made here, so an answer from before it is ignored
  const goneSince = useRef(new Map<string, number>());

  useEffect(() => {
    if (!isOn) {
      sessions.current = {};
      setKeys({});
      return;
    }
    let isCurrent = true;
    readTradeKeys().then(saved => { if (isCurrent) setKeys(saved); }, e => console.error('Could not read the Bybit key', e));
    return () => { isCurrent = false; };
  }, [isOn]);

  const getSession = useCallback(async (account: TradeAccount): Promise<{ client: BybitClient; rulesOf: (symbol: string) => Promise<AccountRules> }> => {
    const tradeKey = keys[account];
    if (!tradeKey) throw new BybitError(`Connect your ${account} Bybit account first.`);
    let now = sessions.current[account];
    if (now?.key !== tradeKey || Date.now() - now.openedAt > CLOCK_MS) {
      now = { key: tradeKey, client: openTrading(tradeKey), openedAt: Date.now(), rules: new Map() };
      const opened = now;
      sessions.current[account] = opened;
      opened.client.catch(() => { if (sessions.current[account] === opened) delete sessions.current[account]; });
    }
    const { rules } = now;
    const client = await now.client;
    return {
      client,
      rulesOf: symbol => {
        const known = rules.get(symbol) ?? readRules(client, symbol);
        rules.set(symbol, known);
        known.catch(() => rules.delete(symbol));
        return known;
      },
    };
  }, [keys]);

  const quote = useCallback(async (account: TradeAccount, symbol: string) => {
    const { client, rulesOf } = await getSession(account);
    return readQuote(client, await rulesOf(symbol));
  }, [getSession]);

  const replace = useCallback((id: string, change: (trade: LiveTrade) => LiveTrade) => {
    onChange(trades => trades.map(t => (t.id === id ? change(t) : t)));
  }, [onChange]);

  /** Makes sure that a new position has its stop, and starts the trailing stop. Bybit then runs both, even with the app closed. */
  const protect = useCallback(async (client: BybitClient, trade: LiveTrade, tick: string): Promise<string | null> => {
    const { symbol } = trade.broker!.live!;
    let position = await readPosition(client, symbol, trade.direction);
    for (let attempt = 0; !position && attempt < 3; attempt++) {
      await wait(500);
      position = await readPosition(client, symbol, trade.direction);
    }
    if (!position) return null; // it hit an exit already, which following it will find
    if (!(Number(position.stopLoss) > 0)) {
      try {
        await setExits(client, position, { stopLoss: toStep(trade.stopLoss!, tick, Math.round) });
      } catch {
        await closePosition(client, position);
        return 'Bybit did not accept the stop, so the trade was closed again straight away.';
      }
    }
    const trailR = trade.chart?.trailR;
    if (trailR) {
      try {
        await setExits(client, position, { trailingStop: toStep(riskOf(trade) * trailR, tick, v => Math.max(1, Math.round(v))) });
      } catch (e) {
        replace(trade.id, t => ({ ...t, chart: { ...t.chart!, trailR: undefined } }));
        return `The trade is open with its stop, but the trailing stop could not be turned on. ${textOf(e)}`;
      }
    }
    return null;
  }, [replace]);

  /** Looks up a sent order. Gives back its trade once filled, or null while that is not known yet. */
  const settle = useCallback(async (client: BybitClient, pending: Pending): Promise<LiveTrade | null> => {
    const result = await findOrder(client, pending.symbol, pending.linkId);
    if (result === null) return null;
    if (result === undefined) {
      if (Date.now() - pending.sentAt < LOST_ORDER_MS) return null;
      localStorage.removeItem(PENDING_KEYS[pending.account]);
      throw new BybitError('The order never reached Bybit, so no trade was opened.');
    }
    if (!(result.size > 0)) {
      localStorage.removeItem(PENDING_KEYS[pending.account]);
      throw new BybitError('The price moved before Bybit could fill the trade, so nothing was opened. Try again.');
    }
    const trade = toFilledTrade(pending, result);
    onChange(trades => (trades.some(t => t.id === trade.id || t.broker?.key === trade.broker!.key) ? trades : [trade, ...trades]));
    localStorage.removeItem(PENDING_KEYS[pending.account]);

    const isSmaller = result.size < (pending.trade.broker?.volume ?? 0) * 0.999;
    try {
      const problem = await protect(client, trade, pending.tick);
      if (problem) setNotice({ text: problem, isProblem: true });
      else setNotice({
        isProblem: false,
        text: `${trade.pair} opened on Bybit${pending.account === 'demo' ? ' demo' : ' with real money'} at ${result.price}, size ${result.size}. Risk ${dollars(trade.broker!.live!.risk)} with fees.${isSmaller ? ' Only part of it could be filled, so you risk less than you chose.' : ''}`,
      });
    } catch (e) {
      setNotice({ text: `${trade.pair} opened on Bybit, but the app could not check its stop. Look at it on Bybit now. ${textOf(e)}`, isProblem: true });
    }
    return trade;
  }, [onChange, protect]);

  const sendOnce = useCallback(async <T,>(work: () => Promise<T>): Promise<T> => {
    if (isSending.current) throw new BybitError('The last order is still on its way.');
    isSending.current = true;
    revision.current++;
    setIsBusy(true);
    try {
      return await work();
    } finally {
      isSending.current = false;
      revision.current++;
      setIsBusy(false);
    }
  }, []);

  const place = useCallback((account: TradeAccount, symbol: string, plan: OrderPlan, trade: LiveTrade) => sendOnce(async () => {
    if (readPending(account)) throw new BybitError('The app is still checking what happened to your last order. Try again in a minute.');
    setNotice(null);
    const { client } = await getSession(account);
    const fresh = await quote(account, symbol); // the size follows the price of this very moment
    const order: SizedOrder | string = sizeOrder(fresh, plan);
    if (typeof order === 'string') throw new BybitError(order);

    const pending: Pending = {
      linkId: `tp-${crypto.randomUUID().replace(/-/g, '')}`.slice(0, 36), symbol, sentAt: Date.now(), account,
      tick: fresh.contract.tick, takerFee: fresh.takerFee,
      trade: {
        ...trade, stopLoss: Number(order.stop), takeProfit: order.target === null ? undefined : Number(order.target),
        broker: { key: '', name: 'Bybit', volume: Number(order.size) },
      },
    };
    saveSetting(PENDING_KEYS[account], JSON.stringify(pending));
    try {
      await sendEntry(client, fresh, plan.direction, order, pending.linkId);
    } catch (e) {
      const isRefused = e instanceof BybitError && e.code !== undefined && !UNSURE_CODES.includes(e.code);
      if (isRefused) {
        localStorage.removeItem(PENDING_KEYS[account]);
        throw e;
      }
      // It may have arrived even so. It is looked up below, and never sent twice.
    }
    for (let attempt = 0; attempt < 8; attempt++) {
      await wait(attempt < 3 ? 300 : 1000);
      try {
        const opened = await settle(client, pending);
        if (opened) return opened;
      } catch (e) {
        if (!readPending(account)) throw e; // it is known how this ended
      }
    }
    throw new BybitError('Bybit has not confirmed the order yet. The app keeps checking and adds the trade if it was filled. Do not place it again.');
  }), [getSession, quote, sendOnce, settle]);

  /** Brings the journal in step with what Bybit holds. */
  const followAccount = useCallback(async (account: TradeAccount) => {
    const pending = readPending(account);
    const mine = journal.current.filter(t => isLiveOn(t, account));
    if (!pending && mine.length === 0) return;
    const startedAt = revision.current;
    try {
      const { client } = await getSession(account);
      if (pending) {
        await settle(client, pending).catch(e => { if (!readPending(account)) setNotice({ text: textOf(e), isProblem: true }); });
      }
      if (mine.length === 0) return;
      const positions = await readPositions(client);
      if (startedAt !== revision.current) return;
      for (const trade of mine) {
        const { symbol, openedAt } = trade.broker!.live!;
        const position = positions.find(p => p.symbol === symbol && p.side === (trade.direction === 'long' ? 'Buy' : 'Sell') && Number(p.size) > 0);
        if (position) {
          goneSince.current.delete(trade.id);
          const stop = Number(position.stopLoss) || trade.chart?.stop || trade.stopLoss!;
          const takeProfit = Number(position.takeProfit) || undefined;
          const trailing = Number(position.trailingStop) / riskOf(trade);
          const wasTrailing = trade.chart?.trailR ?? 0;
          const isTrailSame = Math.abs(trailing - wasTrailing) <= Math.max(0.01, wasTrailing * 0.02);
          const volume = Math.max(Number(position.size), trade.broker!.volume ?? 0);
          if (stop !== trade.chart?.stop || takeProfit !== trade.takeProfit || !isTrailSame || volume !== trade.broker!.volume) {
            replace(trade.id, t => ({
              ...t, takeProfit, broker: { ...t.broker!, volume },
              chart: { since: Math.floor(Date.now() / 1000), stop, trailR: isTrailSame ? t.chart?.trailR : Number(trailing.toFixed(2)) || undefined },
            }));
          }
          continue;
        }
        const gone = goneSince.current.get(trade.id) ?? Date.now();
        goneSince.current.set(trade.id, gone);
        const closing = await readClosing(client, symbol, trade.direction, openedAt);
        // Bybit can write down a large exit in parts, a moment apart
        if (!closing || (closing.size < trade.broker!.volume! * 0.999 && Date.now() - gone < 60_000)) continue;
        const { status, rMultiple } = computeOutcomeAndR(trade, closing.price);
        const fees = Number(closing.fees.toFixed(4));
        const profit = Number(closing.profit.toFixed(2));
        goneSince.current.delete(trade.id);
        replace(trade.id, t => ({
          ...t, status, rMultiple, exitPrice: Number(closing.price.toPrecision(10)), duration: Math.max(0, Math.round((closing.at - openedAt) / 60_000)),
          broker: { ...t.broker!, profit, fees },
        }));
        setNotice({ text: `${trade.pair} closed on Bybit${account === 'demo' ? ' demo' : ''}: ${dollars(profit)} after ${dollars(fees)} in fees.`, isProblem: false });
      }
    } catch (e) {
      if (!(e instanceof BybitError)) console.error('Following Bybit trades failed', e); // tried again in a few seconds
    }
  }, [getSession, replace, settle]);

  const follow = useCallback(async () => {
    if (isFollowing.current || isSending.current) return;
    isFollowing.current = true;
    try {
      for (const account of ACCOUNTS) if (keys[account]) await followAccount(account);
    } finally {
      isFollowing.current = false;
    }
  }, [followAccount, keys]);

  useEffect(() => {
    if (!keys.demo && !keys.real) return;
    const check = () => { if (document.visibilityState === 'visible') void follow(); };
    check();
    const timer = setInterval(check, FOLLOW_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [follow, keys]);

  const setLevels = useCallback((trade: LiveTrade, change: ExitChange) => sendOnce(async () => {
    const { symbol, account } = trade.broker!.live!;
    const { client, rulesOf } = await getSession(account);
    const [{ contract }, position] = await Promise.all([rulesOf(symbol), readPosition(client, symbol, trade.direction)]);
    if (!position) throw new BybitError('This trade is no longer open on Bybit.');
    const price = (value: number) => toStep(value, contract.tick, Math.round);
    await setExits(client, position, {
      ...(change.stop === undefined ? {} : { stopLoss: price(change.stop) }),
      ...(change.target === undefined ? {} : { takeProfit: change.target === null ? '0' : price(change.target) }),
      ...(change.trailR === undefined ? {} : { trailingStop: change.trailR === null ? '0' : toStep(riskOf(trade) * change.trailR, contract.tick, v => Math.max(1, Math.round(v))) }),
    });
    replace(trade.id, t => ({
      ...t,
      ...(change.target === undefined ? {} : { takeProfit: change.target === null ? undefined : Number(price(change.target)) }),
      chart: {
        since: Math.floor(Date.now() / 1000),
        stop: change.stop === undefined ? t.chart?.stop ?? t.stopLoss! : Number(price(change.stop)),
        trailR: change.trailR === undefined ? t.chart?.trailR : change.trailR ?? undefined,
      },
    }));
  }), [getSession, replace, sendOnce]);

  const close = useCallback(async (trade: LiveTrade) => {
    await sendOnce(async () => {
      const { client } = await getSession(trade.broker!.live!.account);
      const position = await readPosition(client, trade.broker!.live!.symbol, trade.direction);
      if (position) await closePosition(client, position);
    });
    // The journal follows once Bybit has written down the result
    for (let attempt = 0; attempt < 5; attempt++) {
      await wait(700);
      await follow();
      if (!journal.current.some(t => t.id === trade.id && t.status === 'active')) return;
    }
  }, [follow, getSession, sendOnce]);

  const connect = useCallback(async (account: TradeAccount, region: BybitRegion, apiKey: string, secret: string) => {
    const key = await checkTradeKey(account, region, apiKey, secret);
    await saveTradeKey(key);
    setKeys(all => ({ ...all, [account]: key }));
  }, []);

  const disconnect = useCallback(async (account: TradeAccount) => {
    await forgetTradeKey(account);
    delete sessions.current[account];
    setKeys(({ [account]: _, ...others }) => others);
  }, []);

  // Good news clears itself. A problem stays until it was read.
  useEffect(() => {
    if (!notice || notice.isProblem) return;
    const timer = setTimeout(() => setNotice(null), 10_000);
    return () => clearTimeout(timer);
  }, [notice]);

  const clearNotice = useCallback(() => setNotice(null), []);
  const accounts = useMemo(() => ({ demo: Boolean(keys.demo), real: Boolean(keys.real) }), [keys]);
  return useMemo(() => ({ accounts, isBusy, notice, clearNotice, connect, disconnect, quote, place, setLevels, close }),
    [accounts, isBusy, notice, clearNotice, connect, disconnect, quote, place, setLevels, close]);
}
