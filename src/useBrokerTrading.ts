import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { brokerOf, checkCredentials } from './brokers';
import {
  AccountRules, Broker, BrokerError, BrokerId, BrokerSession, Credentials, money, NotOpened, OpenPosition, OrderCap, OrderPlan, OrderResult, Quote, sizeOrder, SizedOrder, toStep, TradeAccount, TradeKey,
} from './brokers/broker';
import { Connection, connectionOf, forgetTradeKey, partsOf, readTradeKeys, saveTradeKey, TradeKeys } from './brokers/keys';
import { computeOutcomeAndR } from './outcome';
import { saveSetting } from './storage';
import { LiveTrade } from './types';

// Kept out of backups
const pendingKey = (connection: Connection) => connection.replace(/:demo$/, '_pending_order').replace(/:real$/, '_pending_order_real');
const CHOICE_KEY = 'trade_broker';
const FOLLOW_MS = 5000;
const CLOCK_MS = 5 * 60_000; // the broker's clock is checked again this often
const LOST_ORDER_MS = 60_000; // an order the broker does not know after this long never arrived

/** An order that was sent, saved first so that closing the app at that moment loses nothing. */
interface Pending {
  linkId: string;
  symbol: string;
  sentAt: number;
  account: TradeAccount;
  tick: string;
  takerFee: number;
  /** Missing from orders sent before there were other brokers. */
  broker?: BrokerId;
  rate?: number;
  currency?: string;
  /** What the whole order would lose at its stop, as a share of the account. */
  lossPercent?: number;
  trade: LiveTrade;
}

export type ExitChange = { stop?: number; target?: number | null; trailR?: number | null };
export type LiveBroker = NonNullable<NonNullable<LiveTrade['broker']>['live']>;

export interface BrokerTrading {
  /** Where new trades go. Trades that are open at another connected broker are still followed. */
  broker: Broker;
  choose: (broker: BrokerId) => void;
  /** Every account that is connected, each with its own key. */
  connected: ReadonlySet<Connection>;
  /** Their keys, for importing what was traded there outside the app. */
  keys: TradeKeys;
  /** An order is on its way, so nothing else can be sent. */
  isBusy: boolean;
  /** What last happened to a trade, for the trader to read. */
  notice: { text: string; isProblem: boolean } | null;
  clearNotice: () => void;
  connect: (broker: BrokerId, account: TradeAccount, credentials: Credentials) => Promise<void>;
  disconnect: (connection: Connection) => Promise<void>;
  quote: (connection: Connection, symbol: string) => Promise<Quote>;
  /** Fails with `NotOpened` when the broker is known to have opened nothing. A cap comes with the price it was checked at. */
  place: (connection: Connection, symbol: string, plan: OrderPlan, trade: LiveTrade, capped?: { quote: Quote; cap: OrderCap }) => Promise<LiveTrade>;
  setLevels: (trade: LiveTrade, change: ExitChange) => Promise<void>;
  close: (trade: LiveTrade) => Promise<void>;
}

/** Looked at right before an order goes out, as one that waited for its candle may no longer fit. */
export type RefuseOrder = (order: { trade: LiveTrade; account: TradeAccount; riskPercent: number; equity: number }) => string | null;

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const readPending = (connection: Connection): Pending | null => {
  try {
    return JSON.parse(localStorage.getItem(pendingKey(connection)) ?? 'null');
  } catch {
    return null;
  }
};
const textOf = (e: unknown): string => {
  if (e instanceof BrokerError) return e.message;
  console.error('Broker trading failed', e);
  return 'Something went wrong. Check the trade at your broker.';
};
/** The account that a trade sent to a broker is in. */
export const homeOf = ({ broker = 'bybit', account }: LiveBroker): Connection => connectionOf(broker, account);
export const brokerNameOf = ({ broker = 'bybit' }: LiveBroker): string => brokerOf(broker).name;
const isLiveOn = (trade: LiveTrade, connection: Connection) => trade.status === 'active' && Boolean(trade.broker?.live) && homeOf(trade.broker!.live!) === connection;
const readChoice = (): BrokerId => {
  const saved = localStorage.getItem(CHOICE_KEY) as BrokerId | null;
  return saved && brokerOf(saved) ? saved : 'bybit';
};
const findPosition = async (client: BrokerSession, trade: LiveTrade): Promise<OpenPosition | undefined> =>
  (await client.readPositions([trade.broker!.live!.symbol])).find(p => p.direction === trade.direction);
const riskOf = (trade: LiveTrade) => Math.abs(trade.entryPrice - trade.stopLoss!);

/** The journal entry for an order that was filled, at the price and size the broker really gave. */
const toFilledTrade = ({ trade, symbol, account, takerFee, broker = 'bybit', rate = 1, currency = 'USD', lossPercent }: Pending, filled: OrderResult): LiveTrade => {
  const fee = filled.fee ?? filled.size * filled.price * takerFee * rate;
  const opened = new Date(filled.at).toISOString();
  const stop = trade.stopLoss!;
  return {
    ...trade,
    entryPrice: filled.price,
    date: opened.slice(0, 10),
    time: opened.slice(11, 16),
    chart: { ...trade.chart, stop, since: Math.floor(filled.at / 1000) },
    broker: {
      key: `${broker}:${symbol}:${trade.direction}:${filled.orderId}`, name: brokerOf(broker).name, volume: filled.size, currency, fees: Number(fee.toFixed(4)),
      live: {
        broker, account, symbol, openedAt: filled.at,
        risk: Number((filled.size * (Math.abs(filled.price - stop) + stop * takerFee) * rate + fee).toFixed(2)),
        ...(lossPercent && trade.broker?.volume ? { riskPercent: Number((lossPercent * filled.size / trade.broker.volume).toFixed(4)) } : {}),
      },
    },
  };
};

/**
 * Places trades at the brokers that are connected, and keeps the journal in step with them until they close.
 * `lockedBy` says why no new trade may be sent, and `refuse` why this one may not. Open trades can always be changed and closed.
 */
export function useBrokerTrading(liveTrades: LiveTrade[], onChange: (update: (trades: LiveTrade[]) => LiveTrade[]) => void, isOn: boolean, lockedBy: string | null = null, refuse?: RefuseOrder): BrokerTrading {
  const [keys, setKeys] = useState<TradeKeys>({});
  const [choice, setChoice] = useState(readChoice);
  const [isBusy, setIsBusy] = useState(false);
  const [notice, setNotice] = useState<BrokerTrading['notice']>(null);
  const journal = useRef(liveTrades);
  useEffect(() => { journal.current = liveTrades; }, [liveTrades]);
  const lock = useRef(lockedBy);
  lock.current = lockedBy;
  const refusal = useRef(refuse);
  refusal.current = refuse;
  const sessions = useRef<Partial<Record<Connection, { key: TradeKey; client: Promise<BrokerSession>; openedAt: number; rules: Map<string, Promise<AccountRules>> }>>>({});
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
    readTradeKeys().then(saved => { if (isCurrent) setKeys(saved); }, e => console.error('Could not read the broker keys', e));
    return () => { isCurrent = false; };
  }, [isOn]);

  const getSession = useCallback(async (connection: Connection): Promise<{ client: BrokerSession; rulesOf: (symbol: string) => Promise<AccountRules> }> => {
    const tradeKey = keys[connection];
    const [id, account] = partsOf(connection);
    if (!tradeKey) throw new BrokerError(`Connect your ${account} ${brokerOf(id).name} account first.`, 'not-connected');
    let now = sessions.current[connection];
    if (now?.key !== tradeKey || Date.now() - now.openedAt > CLOCK_MS) {
      now = { key: tradeKey, client: brokerOf(id).open(tradeKey), openedAt: Date.now(), rules: new Map() };
      const opened = now;
      sessions.current[connection] = opened;
      opened.client.catch(() => { if (sessions.current[connection] === opened) delete sessions.current[connection]; });
    }
    const { rules } = now;
    const client = await now.client;
    return {
      client,
      rulesOf: symbol => {
        const known = rules.get(symbol) ?? client.readRules(symbol);
        rules.set(symbol, known);
        known.catch(() => rules.delete(symbol));
        return known;
      },
    };
  }, [keys]);

  const quote = useCallback(async (connection: Connection, symbol: string) => {
    const { client, rulesOf } = await getSession(connection);
    return client.readQuote(await rulesOf(symbol));
  }, [getSession]);

  const replace = useCallback((id: string, change: (trade: LiveTrade) => LiveTrade) => {
    onChange(trades => trades.map(t => (t.id === id ? change(t) : t)));
  }, [onChange]);

  /** Makes sure that a new position has its stop, and starts the trailing stop. The broker then runs both, even with the app closed. */
  const protect = useCallback(async (client: BrokerSession, trade: LiveTrade, tick: string): Promise<string | null> => {
    let position = await findPosition(client, trade);
    for (let attempt = 0; !position && attempt < 3; attempt++) {
      await wait(500);
      position = await findPosition(client, trade);
    }
    if (!position) return null; // it hit an exit already, which following it will find
    if (!position.stopLoss) {
      try {
        await client.setExits(position, { stopLoss: toStep(trade.stopLoss!, tick, Math.round) });
      } catch {
        await client.closePosition(position);
        return 'The broker did not accept the stop, so the trade was closed again straight away.';
      }
    }
    if (trade.takeProfit && !position.takeProfit) {
      try {
        await client.setExits(position, { takeProfit: toStep(trade.takeProfit, tick, Math.round) });
      } catch (e) {
        return `The trade is open with its stop, but the broker did not accept the target. ${textOf(e)}`;
      }
    }
    const trailR = trade.chart?.trailR;
    if (trailR) {
      try {
        await client.setExits(position, { trailingStop: toStep(riskOf(trade) * trailR, tick, v => Math.max(1, Math.round(v))) });
      } catch (e) {
        replace(trade.id, t => ({ ...t, chart: { ...t.chart!, trailR: undefined } }));
        return `The trade is open with its stop, but the trailing stop could not be turned on. ${textOf(e)}`;
      }
    }
    return null;
  }, [replace]);

  /** Looks up a sent order. Gives back its trade once filled, or null while that is not known yet. */
  const settle = useCallback(async (client: BrokerSession, pending: Pending): Promise<LiveTrade | null> => {
    const { name } = brokerOf(pending.broker ?? 'bybit');
    const savedAs = pendingKey(connectionOf(pending.broker ?? 'bybit', pending.account));
    const result = await client.findOrder(pending.symbol, pending.linkId);
    if (result === null) return null;
    if (result === undefined) {
      if (Date.now() - pending.sentAt < LOST_ORDER_MS) return null;
      localStorage.removeItem(savedAs);
      throw new BrokerError(`The order never reached ${name}, so no trade was opened.`, 'lost');
    }
    if (!(result.size > 0)) {
      localStorage.removeItem(savedAs);
      throw new NotOpened(`The price moved before ${name} could fill the trade, so nothing was opened. Try again.`, 'not-filled');
    }
    const trade = toFilledTrade(pending, result);
    onChange(trades => (trades.some(t => t.id === trade.id || t.broker?.key === trade.broker!.key) ? trades : [trade, ...trades]));
    localStorage.removeItem(savedAs);

    const isSmaller = result.size < (pending.trade.broker?.volume ?? 0) * 0.999;
    try {
      const problem = await protect(client, trade, pending.tick);
      if (problem) setNotice({ text: problem, isProblem: true });
      else setNotice({
        isProblem: false,
        text: `${trade.pair} opened on ${name}${pending.account === 'demo' ? ' demo' : ' with real money'} at ${result.price}, size ${result.size}. Risk ${money(trade.broker!.live!.risk, trade.broker!.currency)} with fees.${isSmaller ? ' Only part of it could be filled, so you risk less than you chose.' : ''}`,
      });
    } catch (e) {
      setNotice({ text: `${trade.pair} opened on ${name}, but the app could not check its stop. Look at it on ${name} now. ${textOf(e)}`, isProblem: true });
    }
    return trade;
  }, [onChange, protect]);

  const sendOnce = useCallback(async <T,>(work: () => Promise<T>): Promise<T> => {
    if (isSending.current) throw new BrokerError('The last order is still on its way.', 'busy');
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

  const place = useCallback((connection: Connection, symbol: string, plan: OrderPlan, trade: LiveTrade, capped?: { quote: Quote; cap: OrderCap }) => sendOnce(async () => {
    if (lock.current) throw new BrokerError(lock.current, 'loss-limit');
    const [id, account] = partsOf(connection);
    const { name, canTrail } = brokerOf(id);
    if (readPending(connection)) throw new BrokerError('The app is still checking what happened to your last order. Try again in a minute.', 'busy');
    if (trade.chart?.trailR && !canTrail) throw new BrokerError(`The app cannot trail a stop on ${name}. Turn trailing off for this trade.`, 'no-trailing');
    setNotice(null);
    const { client } = await getSession(connection).catch(e => { throw e instanceof BrokerError && e.isUnsure ? new NotOpened(e.message, 'offline') : e; });
    const fresh = capped?.quote ?? await quote(connection, symbol); // the size follows the price of this very moment
    const order: SizedOrder | string = sizeOrder(fresh, plan, name, capped?.cap);
    if (typeof order === 'string') throw new BrokerError(order, 'no-size');
    const refused = refusal.current?.({ trade, account, riskPercent: plan.riskPercent, equity: fresh.equity });
    if (refused) throw new BrokerError(refused, 'risk-guard');

    const pending: Pending = {
      linkId: `tp-${crypto.randomUUID().replace(/-/g, '')}`.slice(0, 36), symbol, sentAt: Date.now(), broker: id, account, rate: fresh.rate, currency: fresh.currency,
      tick: fresh.contract.tick, takerFee: fresh.takerFee, lossPercent: order.lossPercent,
      trade: {
        ...trade, stopLoss: Number(order.stop), takeProfit: order.target === null ? undefined : Number(order.target),
        broker: { key: '', name, volume: Number(order.size) },
      },
    };
    saveSetting(pendingKey(connection), JSON.stringify(pending));
    try {
      await client.sendEntry(fresh, plan.direction, order, pending.linkId);
    } catch (e) {
      if (e instanceof BrokerError && !e.isUnsure) {
        localStorage.removeItem(pendingKey(connection));
        throw new NotOpened(e.message, e.code);
      }
      // It may have arrived even so. It is looked up below, and never sent twice.
    }
    for (let attempt = 0; attempt < 8; attempt++) {
      await wait(attempt < 3 ? 300 : 1000);
      try {
        const opened = await settle(client, pending);
        if (opened) return opened;
      } catch (e) {
        if (!readPending(connection)) throw e; // it is known how this ended
      }
    }
    throw new BrokerError(`${name} has not confirmed the order yet. The app keeps checking and adds the trade if it was filled. Do not place it again.`);
  }), [getSession, quote, sendOnce, settle]);

  /** Brings the journal in step with what a broker holds. */
  const followAccount = useCallback(async (connection: Connection) => {
    const pending = readPending(connection);
    const mine = journal.current.filter(t => isLiveOn(t, connection));
    if (!pending && mine.length === 0) return;
    const startedAt = revision.current;
    try {
      const { client } = await getSession(connection);
      if (pending) {
        await settle(client, pending).catch(e => { if (!readPending(connection)) setNotice({ text: textOf(e), isProblem: true }); });
      }
      if (mine.length === 0) return;
      const positions = await client.readPositions([...new Set(mine.map(t => t.broker!.live!.symbol))]);
      if (startedAt !== revision.current) return;
      for (const trade of mine) {
        const { symbol, openedAt } = trade.broker!.live!;
        const position = positions.find(p => p.symbol === symbol && p.direction === trade.direction);
        if (position) {
          goneSince.current.delete(trade.id);
          const stop = position.stopLoss ?? trade.chart?.stop ?? trade.stopLoss!;
          const takeProfit = position.takeProfit ?? undefined;
          const trailing = (position.trailing ?? 0) / riskOf(trade);
          const wasTrailing = trade.chart?.trailR ?? 0;
          const isTrailSame = Math.abs(trailing - wasTrailing) <= Math.max(0.01, wasTrailing * 0.02);
          const volume = Math.max(position.size, trade.broker!.volume ?? 0);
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
        const closing = await client.readClosing(symbol, trade.direction, openedAt);
        // A broker can write down a large exit in parts, a moment apart
        if (!closing || (closing.size < trade.broker!.volume! * 0.999 && Date.now() - gone < 60_000)) continue;
        const { status, rMultiple } = computeOutcomeAndR(trade, closing.price);
        const fees = Number(closing.fees.toFixed(4));
        const profit = Number(closing.profit.toFixed(2));
        goneSince.current.delete(trade.id);
        replace(trade.id, t => ({
          ...t, status, rMultiple, exitPrice: Number(closing.price.toPrecision(10)), duration: Math.max(0, Math.round((closing.at - openedAt) / 60_000)),
          broker: { ...t.broker!, profit, fees }, needsNote: true,
        }));
        setNotice({ text: `${trade.pair} closed on ${trade.broker!.name}${trade.broker!.live!.account === 'demo' ? ' demo' : ''}: ${money(profit, trade.broker!.currency)} after ${money(fees, trade.broker!.currency)} in fees. Add a note about it below the live chart.`, isProblem: false });
      }
    } catch (e) {
      if (!(e instanceof BrokerError)) console.error('Following trades failed', e); // tried again in a few seconds
    }
  }, [getSession, replace, settle]);

  const follow = useCallback(async () => {
    if (isFollowing.current || isSending.current) return;
    isFollowing.current = true;
    try {
      for (const connection of Object.keys(keys) as Connection[]) await followAccount(connection);
    } finally {
      isFollowing.current = false;
    }
  }, [followAccount, keys]);

  useEffect(() => {
    if (Object.keys(keys).length === 0) return;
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
    const { symbol } = trade.broker!.live!;
    const { client, rulesOf } = await getSession(homeOf(trade.broker!.live!));
    const [{ contract }, position] = await Promise.all([rulesOf(symbol), findPosition(client, trade)]);
    if (!position) throw new BrokerError(`This trade is no longer open on ${trade.broker!.name}.`, 'closed');
    const price = (value: number) => toStep(value, contract.tick, Math.round);
    await client.setExits(position, {
      ...(change.stop === undefined ? {} : { stopLoss: price(change.stop) }),
      ...(change.target === undefined ? {} : { takeProfit: change.target === null ? null : price(change.target) }),
      ...(change.trailR === undefined ? {} : { trailingStop: change.trailR === null ? null : toStep(riskOf(trade) * change.trailR, contract.tick, v => Math.max(1, Math.round(v))) }),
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
      const { client } = await getSession(homeOf(trade.broker!.live!));
      const position = await findPosition(client, trade);
      if (position) await client.closePosition(position);
    });
    // The journal follows once the broker has written down the result
    for (let attempt = 0; attempt < 5; attempt++) {
      await wait(700);
      await follow();
      if (!journal.current.some(t => t.id === trade.id && t.status === 'active')) return;
    }
  }, [follow, getSession, sendOnce]);

  const connect = useCallback(async (broker: BrokerId, account: TradeAccount, credentials: Credentials) => {
    const key = await checkCredentials(brokerOf(broker), account, credentials);
    await saveTradeKey(key);
    setKeys(all => ({ ...all, [connectionOf(broker, account)]: key }));
  }, []);

  const disconnect = useCallback(async (connection: Connection) => {
    await forgetTradeKey(connection);
    delete sessions.current[connection];
    setKeys(({ [connection]: _, ...others }) => others);
  }, []);

  const choose = useCallback((broker: BrokerId) => {
    saveSetting(CHOICE_KEY, broker);
    setChoice(broker);
  }, []);

  // Good news clears itself. A problem stays until it was read.
  useEffect(() => {
    if (!notice || notice.isProblem) return;
    const timer = setTimeout(() => setNotice(null), 10_000);
    return () => clearTimeout(timer);
  }, [notice]);

  const clearNotice = useCallback(() => setNotice(null), []);
  const broker = brokerOf(choice);
  const connected = useMemo(() => new Set(Object.keys(keys) as Connection[]), [keys]);
  return useMemo(() => ({ broker, choose, connected, keys, isBusy, notice, clearNotice, connect, disconnect, quote, place, setLevels, close }),
    [broker, choose, connected, keys, isBusy, notice, clearNotice, connect, disconnect, quote, place, setLevels, close]);
}
