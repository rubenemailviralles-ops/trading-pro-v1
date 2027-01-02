import { BacktestTrade } from '../types';
import { saveSetting } from '../storage';
import { lastUpTo } from './compare';
import { Candle, checkExit, Exit, followPrice, groupCandles, Position, raiseStop, toBacktestTrade } from './engine';
import { findMarket, findTimeframe, Market, MINUTE, Timeframe } from './markets';
import { loadAfter, loadBefore, loadBetween, PriceError } from './prices';
import { Moves, movesOf, movesOnClose, stopSteps } from './trails';

export const SESSION_SETTING = 'replay_session';
const ENOUGH_BEFORE = 100; // candles left to see what led to a moment that the user goes back to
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
  /** How the candle before `from` began, in candles of some minutes. Short ones do not reach back to the start of a long one. */
  lead?: Candle[];
}

/** The candles on screen, with what has been revealed of the newest one. */
export const candlesOn = ({ view, timeframe }: Pick<Session, 'view' | 'timeframe'>, shown: Candle[]): Candle[] =>
  (view.timeframe.seconds <= timeframe.seconds ? shown : [...view.older, ...groupCandles([...view.lead ?? [], ...shown.filter(c => c.time >= view.from)], view.timeframe.seconds)]);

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
  if (base.seconds < 60 && shown[0].time > forming) {
    // A day has 86400 seconds, so what came before the ones on hand is read in minutes
    const part = seconds > 900 * 60 ? findTimeframe('5m') : MINUTE;
    // Never up to a moment that has not been played yet
    const from = Math.min(Math.ceil(shown[0].time / part.seconds), Math.floor(shown[shown.length - 1].time / part.seconds)) * part.seconds;
    const [lead, older] = await Promise.all([from > forming ? loadBetween(market, part, forming, from) : [], loadBefore(market, timeframe, forming)]);
    return { early: [], view: { timeframe, from, older, lead } };
  }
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

export type OnTradeClosed = (systemId: string, trade: BacktestTrade, position: Position, exit: Exit) => void;

/** The moment up to which a session has been revealed. */
export const momentOf = ({ candles, shown, timeframe }: Session) => candles[shown - 1].time + timeframe.seconds;

/** Moves a stop that follows whole candles, as the newest of those has closed. */
const followClose = (session: Session, size: number): Session => {
  const { position, view, market } = session;
  const shown = session.candles.slice(0, session.shown);
  // The candles on screen reach back further than the short ones that they are put together from
  const isOnScreen = view.older.length > 0 && view.timeframe.seconds === size;
  const candles = isOnScreen ? candlesOn(session, shown) : groupCandles(shown, size);
  const step = stopSteps({ ...position!, trail: { ...position!.trail!, seconds: size } }, candles, market.digits).at(-1);
  return step?.time === candles[candles.length - 1].time + size ? { ...session, position: raiseStop(position!, step.stop) } : session;
};

export interface ReplayState {
  session: Session | null;
  /** Where the user left off */
  saved: SavedSession | null;
  isLoading: boolean;
  error: PriceError | null;
}

/**
 * One chart of a replay: loads prices, reveals candles one at a time and closes the open trade when a level
 * is hit. `onTradeClosed` gets every finished trade. What plays it is in useReplays, which runs as many of these as
 * the user wants, so this is no hook. `onChange` is called after every change.
 */
export const createReplay = (setting: string, { onTradeClosed, stop, onChange }: { onTradeClosed: OnTradeClosed; stop: () => void; onChange: () => void }) => {
  // The newest state, for steps that come faster than React renders
  const latest: { current: Session | null } = { current: null };
  let state: ReplayState = { session: null, saved: readSaved(setting), isLoading: false, error: null };
  let loadingMore: Promise<void> | null = null;
  const startCount = { current: 0 };

  const put = (next: Partial<ReplayState>) => {
    state = { ...state, ...next };
    onChange();
  };
  const update = (session: Session | null) => {
    latest.current = session;
    put({ session });
  };
  const setIsLoading = (isLoading: boolean) => { if (state.isLoading !== isLoading) put({ isLoading }); };
  const setError = (error: PriceError | null) => { if (state.error !== error) put({ error }); };

  const loadNext = async () => {
    const before = latest.current;
    if (!before || before.isAtEnd) return;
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
      stop();
      setError(e as PriceError);
    }
  };
  /** Gets more candles to come. Ends once they are there. */
  const loadMore = (): Promise<void> => (loadingMore ??= loadNext().finally(() => { loadingMore = null; }));

  const begin = async (start: ReplayStart, restored?: Pick<SavedSession, 'position' | 'tradeIds'>) => {
    const run = ++startCount.current;
    setIsLoading(true);
    stop();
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
  };

  const resume = () => {
    const { saved } = state;
    if (saved) return begin({ market: findMarket(saved.marketId), timeframe: findTimeframe(saved.timeframeId), systemId: saved.systemId, time: saved.time, view: saved.viewId ? findTimeframe(saved.viewId) : undefined }, saved);
    return Promise.resolve();
  };

  const finishTrade = (current: Session, exit: Exit): Session => {
    const trade = toBacktestTrade(current.position!, exit, current.market.pair, current.view.timeframe.label, current.market.digits);
    onTradeClosed(current.systemId, trade, current.position!, exit);
    stop();
    return { ...current, position: null, tradeIds: [...current.tradeIds, trade.id] };
  };

  /** Reveals the next short candle, and says whether to go on: not at the end of the prices, or after a trade closed. */
  const revealOne = (): boolean => {
    const current = latest.current;
    if (!current) return false;
    if (current.shown >= current.candles.length) {
      if (current.isAtEnd) stop();
      else void loadMore();
      return false;
    }
    let next: Session = { ...current, shown: current.shown + 1 };
    const candle = next.candles[next.shown - 1];
    const before = current.candles[current.shown - 1];
    const base = next.timeframe.seconds;
    const trail = next.position?.trail;
    /** The candles that the stop follows. None are shorter than those that the replay runs on. */
    const size = movesOnClose(trail) ? Math.max(trail.seconds, base) : 0;
    // After a break in trading, the candle before it only turns out to have ended now
    if (size && (before.time + base) % size !== 0 && Math.floor(before.time / size) !== Math.floor(candle.time / size)) next = { ...followClose(current, size), shown: next.shown };
    const exit = next.position && checkExit(next.position, candle, next.timeframe.seconds);
    if (exit) next = finishTrade(next, exit);
    else if (next.position) {
      next = { ...next, position: followPrice(next.position, candle, next.market.digits) };
      if (size && (candle.time + base) % size === 0) next = followClose(next, size);
    }
    update(next);
    if (next.candles.length - next.shown < LOAD_AHEAD) void loadMore();
    return !exit;
  };

  /**
   * Shows other candles from the same moment on, with the open trade kept. `base` is what they are put together from.
   * A longer one has to end at this moment too.
   */
  const changeTimeframe = async (wanted: Timeframe, base: Timeframe) => {
    if (!latest.current || (latest.current.view.timeframe.id === wanted.id && latest.current.timeframe.id === base.id)) return;
    stop();
    const { market, timeframe, systemId, position, tradeIds } = latest.current;
    if (base.id !== timeframe.id) {
      await begin({ market, timeframe: base, systemId, time: momentOf(latest.current), view: wanted }, { position, tradeIds });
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
  };

  let remembered: Session | null = null;
  /** Remembers the place, so leaving the page does not lose the session. Called after steps, not for each of them. */
  const remember = () => {
    const { session } = state;
    if (!session || session === remembered) return;
    remembered = session;
    const { market, timeframe, view, systemId, position, tradeIds } = session;
    const saved: SavedSession = {
      marketId: market.id, timeframeId: timeframe.id, viewId: view.timeframe.id, systemId, position, tradeIds, time: momentOf(session),
    };
    saveSetting(setting, JSON.stringify(saved));
    state = { ...state, saved }; // only shown after leaving, which is a change of its own
  };

  /**
   * Goes back to an earlier moment, and says whether that worked. A trade that was opened by then goes on with its first
   * stop, as how it was moved later is not known yet. One that was opened after it never happened.
   */
  const rewind = async (moment: number, isKept: (tradeId: string) => boolean): Promise<boolean> => {
    const current = latest.current;
    if (!current) return true;
    const tradeIds = current.tradeIds.filter(isKept);
    // A market that was closed can still stand before that moment
    if (momentOf(current) <= moment) { update({ ...current, tradeIds }); return true; }
    const { candles, timeframe, view, market, systemId } = current;
    const position = current.position && current.position.openedAt < moment ? { ...current.position, stop: current.position.initialStop } : null;
    const shown = lastUpTo(candles, moment - timeframe.seconds) + 1;
    const isLonger = view.timeframe.seconds > timeframe.seconds;
    if (shown > 0 && candles[shown - 1].time >= view.from && (isLonger ? view.older.length : shown) >= ENOUGH_BEFORE) {
      update({ ...current, shown, position, tradeIds, run: ++startCount.current });
      setError(null);
      return true;
    }
    await begin({ market, timeframe, systemId, time: moment, view: view.timeframe }, { position, tradeIds });
    return latest.current !== null && momentOf(latest.current) <= moment;
  };

  const openTrade = (direction: Position['direction'], stop: number, target: number | null, moves: Moves) => {
    const current = latest.current;
    if (!current || current.position) return;
    const candle = current.candles[current.shown - 1];
    update({
      ...current,
      position: { direction, entry: candle.close, stop, initialStop: stop, target, ...movesOf(moves), openedAt: candle.time + current.timeframe.seconds },
    });
  };

  const moveLevels = (levels: Partial<Pick<Position, 'stop' | 'target'> & Moves>) => {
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
    remember();
    startCount.current++;
    stop();
    setIsLoading(false);
    setError(null);
    update(null);
  };

  /** Takes over the trades of a chart that is taken away. */
  const addTrades = (ids: string[]) => {
    if (latest.current && ids.length > 0) update({ ...latest.current, tradeIds: [...latest.current.tradeIds, ...ids] });
  };

  /** Forgets the place, for a chart that is taken away. */
  const forget = () => {
    leave();
    remembered = null;
    localStorage.removeItem(setting);
    put({ saved: null });
  };

  const methods = { latest, begin, resume, revealOne, openTrade, moveLevels, closeTrade, rewind, leave, forget, addTrades, loadMore, changeTimeframe, remember };
  let shown: ReplayState & typeof methods = { ...state, ...methods };
  let shownState = state;
  /** The chart as it is now. The same one until something changes. */
  const read = () => {
    if (shownState !== state) { shownState = state; shown = { ...state, ...methods }; }
    return shown;
  };
  return { ...methods, read };
};
export type Replay = ReturnType<ReturnType<typeof createReplay>['read']>;
