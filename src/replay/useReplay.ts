import { useCallback, useEffect, useRef, useState } from 'react';
import { BacktestTrade } from '../types';
import { saveSetting } from '../storage';
import { Candle, checkExit, Exit, followPrice, Position, toBacktestTrade } from './engine';
import { baseFor, findMarket, findTimeframe, Market, Timeframe } from './markets';
import { loadAfter, loadBefore, PriceError } from './prices';

const SESSION_SETTING = 'replay_session';
const LOAD_AHEAD = 250; // fetch more once fewer hidden candles than this are left

interface SavedSession {
  marketId: string;
  timeframeId: string;
  viewId?: string;
  systemId: string;
  time: number; // everything before this moment has been revealed
  position: Position | null;
  tradeIds: string[];
}

export interface Session {
  market: Market;
  timeframe: Timeframe;
  systemId: string;
  candles: Candle[]; // includes candles that are still hidden
  shown: number; // how many of them have been revealed
  position: Position | null;
  tradeIds: string[]; // trades logged in this session
  isAtEnd: boolean;
  /** Changes when the candles start anew */
  run: number;
  view: View;
}

/** The candles on screen can be longer than the ones that the replay runs on. */
export interface View {
  timeframe: Timeframe;
  from: number; // from here on they are put together from the shorter ones
  older: Candle[];
}

export interface ReplayStart {
  market: Market;
  timeframe: Timeframe;
  systemId: string;
  time: number;
  view?: Timeframe;
}

/** Gets ready to show longer candles: older ones as they are, and the shorter ones that the current candle is made of. */
const loadView = async (market: Market, base: Timeframe, timeframe: Timeframe, shown: Candle[]): Promise<{ early: Candle[]; view: View }> => {
  if (timeframe.seconds <= base.seconds) return { early: [], view: { timeframe: base, from: 0, older: [] } };
  const { seconds } = timeframe;
  const forming = Math.floor(shown[shown.length - 1].time / seconds) * seconds;
  let early: Candle[] = [];
  for (let tries = 0; tries < 3 && (early[0] ?? shown[0]).time > forming; tries++) {
    const more = await loadBefore(market, base, (early[0] ?? shown[0]).time);
    if (more.length === 0) break;
    early = [...more, ...early];
  }
  const from = Math.min(forming, Math.ceil((early[0] ?? shown[0]).time / seconds) * seconds);
  return { early, view: { timeframe, from, older: await loadBefore(market, timeframe, from) } };
};

const readSaved = (setting: string): SavedSession | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(setting) ?? 'null');
    return saved && typeof saved.time === 'number' && Array.isArray(saved.tradeIds) ? saved : null;
  } catch {
    return null;
  }
};

/**
 * Runs one replay: loads prices, reveals candles one at a time and closes the open trade when a level
 * is hit. `onTradeClosed` gets every finished trade.
 */
export const useReplay = (onTradeClosed: (systemId: string, trade: BacktestTrade, position: Position, exit: Exit) => void, setting = SESSION_SETTING) => {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<PriceError | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(2); // candles a second
  const [saved, setSaved] = useState(() => readSaved(setting));

  // The newest state, for steps that come faster than React renders
  const latest = useRef<Session | null>(null);
  const loadingMore = useRef(false);
  const startCount = useRef(0);
  const logTrade = useRef(onTradeClosed);
  logTrade.current = onTradeClosed;

  const update = useCallback((next: Session | null) => {
    latest.current = next;
    setSession(next);
  }, []);

  const loadMore = useCallback(async () => {
    const before = latest.current;
    if (!before || before.isAtEnd || loadingMore.current) return;
    loadingMore.current = true;
    const run = startCount.current;
    try {
      const last = before.candles[before.candles.length - 1];
      const more = await loadAfter(before.market, before.timeframe, last.time + before.timeframe.seconds);
      const now = latest.current;
      if (run !== startCount.current || !now) return;
      update({ ...now, candles: [...now.candles, ...more], isAtEnd: more.length === 0 });
      setError(null);
    } catch (e) {
      if (run !== startCount.current) return;
      setIsPlaying(false);
      setError(e as PriceError);
    } finally {
      loadingMore.current = false;
    }
  }, [update]);

  const begin = useCallback(async (start: ReplayStart, restored?: Pick<SavedSession, 'position' | 'tradeIds'>) => {
    const run = ++startCount.current;
    setIsLoading(true);
    setIsPlaying(false);
    setError(null);
    try {
      const { market, timeframe, systemId } = start;
      const time = Math.floor(start.time / timeframe.seconds) * timeframe.seconds;
      const [history, future] = await Promise.all([loadBefore(market, timeframe, time), loadAfter(market, timeframe, time)]);
      if (run !== startCount.current) return;
      if (history.length < 20) throw new PriceError('There are not enough prices before that date. Pick a later one.');
      if (future.length === 0 && !restored) throw new PriceError('There are no prices after that date yet. Pick an earlier one.');
      const { early, view } = await loadView(market, timeframe, start.view ?? timeframe, history);
      if (run !== startCount.current) return;
      update({
        market, timeframe, systemId, view, run,
        candles: [...early, ...history, ...future],
        shown: early.length + history.length,
        // Sessions saved before trailing stops existed have none
        position: restored?.position ? { ...restored.position, trailR: restored.position.trailR ?? null } : null,
        tradeIds: restored?.tradeIds ?? [],
        isAtEnd: future.length === 0,
      });
    } catch (e) {
      if (run === startCount.current) setError(e instanceof PriceError ? e : new PriceError('Could not start the replay. Try again.'));
    } finally {
      if (run === startCount.current) setIsLoading(false);
    }
  }, [update]);

  const resume = useCallback(() => {
    if (!saved) return;
    void begin({ market: findMarket(saved.marketId), timeframe: findTimeframe(saved.timeframeId), systemId: saved.systemId, time: saved.time, view: saved.viewId ? findTimeframe(saved.viewId) : undefined }, saved);
  }, [begin, saved]);

  const finishTrade = (current: Session, exit: Exit): Session => {
    const trade = toBacktestTrade(current.position!, exit, current.market.pair, current.view.timeframe.label, current.market.digits);
    logTrade.current(current.systemId, trade, current.position!, exit);
    setIsPlaying(false);
    return { ...current, position: null, tradeIds: [...current.tradeIds, trade.id] };
  };

  /** Reveals the next short candle, and says whether to go on. */
  const revealOne = useCallback((): boolean => {
    const current = latest.current;
    if (!current) return false;
    if (current.shown >= current.candles.length) {
      if (current.isAtEnd) setIsPlaying(false);
      else void loadMore();
      return false;
    }
    let next: Session = { ...current, shown: current.shown + 1 };
    const candle = next.candles[next.shown - 1];
    const exit = next.position && checkExit(next.position, candle, next.timeframe.seconds);
    if (exit) next = finishTrade(next, exit);
    else if (next.position) next = { ...next, position: followPrice(next.position, candle, next.market.digits) };
    update(next);
    if (next.candles.length - next.shown < LOAD_AHEAD) void loadMore();
    return !exit;
  }, [loadMore, update]);

  /** Reveals the next candle on screen. The shorter candles in it are run through one by one, to close trades at the right price. */
  const step = useCallback((): boolean => {
    const bucket = (candle?: Candle) => candle && Math.floor(candle.time / latest.current!.view.timeframe.seconds);
    while (revealOne()) {
      const { candles, shown } = latest.current!;
      if (bucket(candles[shown]) !== bucket(candles[shown - 1])) return true;
    }
    return false;
  }, [revealOne]);

  /** Shows other candles from the same moment on, with the open trade kept. */
  const changeTimeframe = useCallback(async (wanted: Timeframe) => {
    if (!latest.current || latest.current.view.timeframe.id === wanted.id) return;
    setIsPlaying(false);
    const base = baseFor(wanted, latest.current.timeframe);
    const now = () => { const { candles, shown, timeframe } = latest.current!; return candles[shown - 1].time + timeframe.seconds; };
    // Longer steps can only start where one of them ends
    if (base.seconds > latest.current.timeframe.seconds) for (let i = 0; i < 60 && now() % base.seconds !== 0 && revealOne(); i++);
    const { market, timeframe, systemId, position, tradeIds } = latest.current;
    if (base.id !== timeframe.id) {
      await begin({ market, timeframe: base, systemId, time: now(), view: wanted }, { position, tradeIds });
      return;
    }
    const run = startCount.current;
    setIsLoading(true);
    try {
      const { early, view } = await loadView(market, timeframe, wanted, latest.current.candles.slice(0, latest.current.shown));
      const current = latest.current;
      if (run !== startCount.current || !current) return;
      update({ ...current, view, candles: [...early, ...current.candles], shown: current.shown + early.length });
      setError(null);
    } catch (e) {
      if (run === startCount.current) setError(e as PriceError);
    } finally {
      if (run === startCount.current) setIsLoading(false);
    }
  }, [begin, revealOne, update]);

  useEffect(() => {
    if (!isPlaying) return;
    // Above 20 a second, several candles come at once, as the screen can't be drawn that often
    const pause = Math.max(50, 1000 / speed);
    let owed = 0;
    const timer = setInterval(() => {
      for (owed += (speed * pause) / 1000; owed > 0.999; owed--) if (!step()) { owed = 0; break; }
    }, pause);
    return () => clearInterval(timer);
  }, [isPlaying, speed, step]);

  // Remembers the place, so leaving the page does not lose the session
  useEffect(() => {
    if (!session) return;
    const { market, timeframe, view, systemId, candles, shown, position, tradeIds } = session;
    const next: SavedSession = {
      marketId: market.id, timeframeId: timeframe.id, viewId: view.timeframe.id, systemId, position, tradeIds, time: candles[shown - 1].time + timeframe.seconds,
    };
    saveSetting(setting, JSON.stringify(next));
    setSaved(next);
  }, [session, setting]);

  const openTrade = (direction: Position['direction'], stop: number, target: number | null, trailR: number | null) => {
    const current = latest.current;
    if (!current || current.position) return;
    const candle = current.candles[current.shown - 1];
    update({
      ...current,
      position: { direction, entry: candle.close, stop, initialStop: stop, target, trailR, openedAt: candle.time + current.timeframe.seconds },
    });
  };

  const moveLevels = (levels: Partial<Pick<Position, 'stop' | 'target' | 'trailR'>>) => {
    const current = latest.current;
    if (current?.position) update({ ...current, position: { ...current.position, ...levels } });
  };

  const closeTrade = () => {
    const current = latest.current;
    if (!current?.position) return;
    const candle = current.candles[current.shown - 1];
    update(finishTrade(current, { price: candle.close, time: candle.time + current.timeframe.seconds, reason: 'manual' }));
  };

  /** Back to the start screen. The place is kept, so the session can be continued. */
  const leave = () => {
    startCount.current++;
    setIsPlaying(false);
    setIsLoading(false);
    setError(null);
    update(null);
  };

  return {
    session, saved, isLoading, error, isPlaying, setIsPlaying, speed, setSpeed,
    begin, resume, step, openTrade, moveLevels, closeTrade, leave, loadMore, changeTimeframe,
  };
};
