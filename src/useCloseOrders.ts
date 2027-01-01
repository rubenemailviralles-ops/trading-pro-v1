import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { nextTradeNumber } from './analytics';
import { brokerOf } from './brokers';
import { BrokerError, entryPrice, isWorse, NotOpened, OrderCap, OrderPlan, Quote, sizeOrder } from './brokers/broker';
import { Connection, partsOf } from './brokers/keys';
import { exchangeNow, syncClock } from './candleClock';
import { checkLevels } from './replay/engine';
import { Market, Timeframe } from './replay/markets';
import { loadLatest } from './replay/prices';
import { steadyWait } from './steadyWait';
import { LiveTrade } from './types';
import { BrokerTrading } from './useBrokerTrading';

// Trades that wait for the candle to close. They live in memory only: an order that a closed app left behind must not
// go out on its own later.

/** The account is read this long before the close, so that the order itself can go out at once. */
const WARM_MS = 5000;
/** A price read later than this after the close is no longer the closing price. */
const LATE_MS = 1000;
const PRICE_AGE_MS = 3000;
const LOOK_MS = 1000;
/** After this long without a fill the price is looked at less often. */
const EAGER_MS = 60_000;
const MOST_PAUSE_MS = 5000;

export interface CloseOrder {
  trade: LiveTrade;
  market: Market;
  timeframe: Timeframe;
  /** When the candle closes, in seconds. */
  closesAt: number;
  /** Where it is sent. Without this it only goes in the journal. */
  broker?: { connection: Connection; symbol: string; plan: OrderPlan };
}

export interface Waiting extends CloseOrder {
  /** The price at the close once it is known. The trade never opens at a worse one. */
  reference: number | null;
  /** How often the order was sent. */
  tries: number;
  /** Why it is not open yet. */
  reason: string | null;
  isStopping: boolean;
}

export interface CloseOrders {
  waiting: Waiting | null;
  arm: (order: CloseOrder) => void;
  cancel: () => void;
  notice: { text: string; isProblem: boolean } | null;
  clearNotice: () => void;
}

/** Ends the wait, with a reason for the trader. */
class Ended extends Error {}

const textOf = (e: unknown): string => {
  if (e instanceof BrokerError) return e.message;
  console.error('An order at the candle close failed', e);
  return 'Something went wrong. Check your broker before you place it again.';
};

const waitUntil = async (at: number, signal: AbortSignal) => {
  // In steps, as the clock can be set right in the meantime
  while (!signal.aborted && exchangeNow() < at) await steadyWait(Math.min(at - exchangeNow(), 30_000), signal);
};

interface Tools {
  trading: () => BrokerTrading | null;
  number: (trade: LiveTrade) => LiveTrade;
  show: (change: Partial<Waiting>) => void;
  signal: AbortSignal;
}

/**
 * Sends the order as the candle closes, at the price of that moment or a better one. Goes on until it is filled or the
 * next candle has closed too, and only sends again when the broker is known to have opened nothing.
 */
async function runAtBroker({ trade, timeframe, closesAt, broker }: CloseOrder & { broker: NonNullable<CloseOrder['broker']> }, { trading, number, show, signal }: Tools): Promise<void> {
  const { connection, symbol, plan } = broker;
  const { direction } = plan;
  const { name } = brokerOf(partsOf(connection)[0]);
  const closes = closesAt * 1000;
  const givesUp = closes + timeframe.seconds * 1000;
  const connected = () => {
    const now = trading();
    if (!now?.connected.has(connection)) throw new Ended(`${name} was disconnected, so the waiting trade was not placed.`);
    return now;
  };
  const read = async (): Promise<{ quote: Quote; at: number }> => {
    const quote = await connected().quote(connection, symbol);
    return { quote, at: exchangeNow() };
  };

  await waitUntil(closes - WARM_MS, signal);
  if (signal.aborted) return;
  let lag = 500;
  const startedAt = exchangeNow();
  try {
    await read();
    lag = exchangeNow() - startedAt;
  } catch (e) {
    if (e instanceof Ended) throw e; // anything else may be over by the close
  }

  // The last price before the close, read so that it is there just in time
  await waitUntil(closes - Math.min(Math.max(lag * 1.5, 300), WARM_MS / 2), signal);
  let price: { quote: Quote; at: number } | null = null;
  let problem = '';
  while (!price && !signal.aborted && exchangeNow() <= closes + LATE_MS) {
    try {
      price = await read();
    } catch (e) {
      if (e instanceof Ended) throw e;
      problem = ` ${textOf(e)}`;
      await steadyWait(300, signal);
    }
  }
  if (signal.aborted) return;
  if (!price || price.at > closes + LATE_MS) {
    throw new Ended(`The price of ${trade.pair} could not be read as the candle closed, so no trade was placed.${problem || ' Keep the app open and the screen on while a trade waits.'}`);
  }
  const first = sizeOrder(price.quote, plan, name);
  if (typeof first === 'string') throw new Ended(`The candle closed, but the trade was not placed. ${first}`);
  const cap: OrderCap = { price: first.entry, size: Number(first.size) };
  await waitUntil(closes, signal);
  show({ reference: cap.price });

  let tries = 0;
  let refusals = 0;
  while (!signal.aborted) {
    if (exchangeNow() >= givesUp) {
      throw new Ended(`${trade.pair} was not opened. The next candle closed before ${name} could fill it at ${cap.price} or better.`);
    }
    let pause = exchangeNow() - closes > EAGER_MS ? LOOK_MS * 3 : LOOK_MS;
    try {
      if (!price || exchangeNow() - price.at > PRICE_AGE_MS) price = await read();
      if (signal.aborted) return;
      const now = entryPrice(price.quote, direction);
      if (isWorse(now, cap.price, direction)) {
        show({ reason: `The price is ${now} now, which is worse for you.` });
      } else {
        try {
          show({ tries: ++tries, reason: null });
          await connected().place(connection, symbol, plan, number(trade), { quote: price.quote, cap });
          return;
        } catch (e) {
          if (e instanceof Ended) throw e;
          if (e instanceof NotOpened) {
            const isRefused = e.code !== 'not-filled';
            refusals = isRefused ? refusals + 1 : 0;
            pause = isRefused ? Math.min(250 * 2 ** refusals, MOST_PAUSE_MS) : 100;
            show({ reason: isRefused ? e.message : 'The price moved away before it was filled.' });
          } else if (e instanceof BrokerError && e.code === 'busy') {
            show({ tries: --tries, reason: 'Another order is still on its way.' });
          } else {
            // Also when it is not known what became of the order. Sending it again could open the trade twice.
            throw new Ended(textOf(e));
          }
        }
      }
    } catch (e) {
      if (e instanceof Ended || !(e instanceof BrokerError)) throw e;
      if (e.code === 'not-connected') throw new Ended(e.message);
      show({ reason: e.message }); // the price could not be read, and nothing was sent
      pause = LOOK_MS * 2;
    }
    price = null;
    await steadyWait(pause, signal);
  }
}

/** Writes the trade down at the closing price of the candle. */
async function runInJournal({ trade, market, timeframe, closesAt }: CloseOrder, { number, signal }: Tools, add: (trade: LiveTrade) => void): Promise<string | null> {
  const opened = closesAt - timeframe.seconds;
  const isBinance = market.source === 'binance';
  await waitUntil(closesAt * 1000 + 300, signal);
  let problem = '';
  // Twelve Data allows few requests and is later with its candles
  for (let tries = 0; tries < (isBinance ? 20 : 6) && !signal.aborted; tries++) {
    if (tries > 0) await steadyWait(isBinance ? LOOK_MS : 15_000, signal);
    try {
      const candles = await loadLatest(market, timeframe, opened);
      if (signal.aborted) return null;
      const candle = candles.find(c => c.time === opened);
      const isFinal = candles.some(c => c.time > opened) || exchangeNow() > closesAt * 1000 + 3000;
      if (!candle || !isFinal) continue;
      const entry = Number(candle.close.toFixed(market.digits));
      const wrong = checkLevels(trade.direction, entry, trade.stopLoss!, trade.takeProfit ?? null);
      if (wrong) throw new Ended(`The candle closed at ${entry}, but the trade was not added. ${wrong}`);
      const at = new Date(closesAt * 1000).toISOString();
      add({ ...number(trade), entryPrice: entry, date: at.slice(0, 10), time: at.slice(11, 16), chart: { ...trade.chart!, since: closesAt } });
      return `${trade.pair} was added to your journal at ${entry}, the price at the candle close.`;
    } catch (e) {
      if (e instanceof Ended) throw e;
      problem = e instanceof Error ? ` ${e.message}` : '';
    }
  }
  if (signal.aborted) return null;
  throw new Ended(`The closing price of ${trade.pair} could not be read, so the trade was not added.${problem}`);
}

/** Keeps a phone's screen on while a trade waits, as the app stands still behind a dark screen. */
const keepAwake = (signal: AbortSignal) => {
  if (!navigator.wakeLock) return;
  const ask = () => {
    if (signal.aborted || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(held => {
      if (signal.aborted) void held.release();
      else signal.addEventListener('abort', () => void held.release());
    }, () => undefined);
  };
  ask();
  document.addEventListener('visibilitychange', ask, { signal });
};

/** Holds one trade until the candle closes, then places it. `trading` is null while broker connections are off. */
export function useCloseOrders(trading: BrokerTrading | null, liveTrades: LiveTrade[], onAdd: (trade: LiveTrade) => void): CloseOrders {
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [notice, setNotice] = useState<CloseOrders['notice']>(null);
  const latest = useRef({ trading, liveTrades, onAdd });
  latest.current = { trading, liveTrades, onAdd };
  const running = useRef<AbortController | null>(null);

  const arm = useCallback((order: CloseOrder) => {
    if (running.current) return;
    const stop = new AbortController();
    const release = new AbortController(); // ends after the last order has its answer
    running.current = stop;
    setNotice(null);
    setWaiting({ ...order, reference: null, tries: 0, reason: null, isStopping: false });
    void syncClock();
    keepAwake(release.signal);
    const tools: Tools = {
      trading: () => latest.current.trading,
      number: trade => ({ ...trade, tradeNumber: nextTradeNumber(latest.current.liveTrades, trade.systemId) }),
      show: change => setWaiting(now => now && { ...now, ...change }),
      signal: stop.signal,
    };
    const { broker } = order;
    (broker ? runAtBroker({ ...order, broker }, tools).then(() => null) : runInJournal(order, tools, trade => latest.current.onAdd(trade)))
      .then(text => { if (text) setNotice({ text, isProblem: false }); }, e => setNotice({ text: e instanceof Ended ? e.message : textOf(e), isProblem: true }))
      .finally(() => {
        release.abort();
        running.current = null;
        setWaiting(null);
      });
  }, []);

  const cancel = useCallback(() => {
    running.current?.abort();
    setWaiting(now => now && { ...now, isStopping: true });
  }, []);

  useEffect(() => () => running.current?.abort(), []);

  useEffect(() => {
    if (!notice || notice.isProblem) return;
    const timer = setTimeout(() => setNotice(null), 10_000);
    return () => clearTimeout(timer);
  }, [notice]);

  const clearNotice = useCallback(() => setNotice(null), []);
  return useMemo(() => ({ waiting, arm, cancel, notice, clearNotice }), [waiting, arm, cancel, notice, clearNotice]);
}
