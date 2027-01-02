import { useCallback, useEffect, useRef, useState } from 'react';
import { saveSetting } from '../storage';
import { findMarket, findTimeframe, fitTimeframe, Market, Timeframe, TIMEFRAMES, timeframesOf } from './markets';
import { clockOf, sharedBase, stepTogether, tick } from './together';
import { createReplay, momentOf, OnTradeClosed, ReplayStart, SESSION_SETTING } from './useReplay';

const LAYOUT_SETTING = 'replay_layout';
/** Loads of prices on the way to the end of a longer candle, so that a chart without more prices ends the wait */
const MOST_LOADS = 40;

/** The place of a chart, from 0. There is no end to them, and the first always has one. */
export type Slot = number;

/** What a chart shows, or is loading. */
export interface Shown { market: Market; view: Timeframe }
/** What is in each place beside the first chart. A place in between is empty after its chart was taken away. */
export type Others = (Shown | null)[];
const ALONE: Others = [];

/** The first place without a chart. */
export const freeSlot = (others: Others): Slot => { const at = others.findIndex(o => !o); return (at < 0 ? others.length : at) + 1; };
/** The same charts with another one in this place, or none. */
export const withShown = (others: Others, slot: Slot, shown: Shown | null): Others => {
  const next = Array.from({ length: Math.max(others.length, slot) }, (_, i) => (i === slot - 1 ? shown : others[i] ?? null));
  while (next.length > 0 && !next[next.length - 1]) next.pop();
  return next;
};

/** What was beside the first chart when the user last had several. */
export const readLayout = (): { isSplit: boolean; others: Others } => {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_SETTING) ?? 'null');
    if (!saved || !Array.isArray(saved.others)) return { isSplit: false, others: ALONE };
    const others = (saved.others as { marketId?: unknown; viewId?: unknown }[]).map(chart => {
      return chart && typeof chart.marketId === 'string' && typeof chart.viewId === 'string' ? { market: findMarket(chart.marketId), view: findTimeframe(chart.viewId) } : null;
    });
    return { isSplit: saved.isSplit === true, others };
  } catch {
    return { isSplit: false, others: ALONE };
  }
};
const saveLayout = (isSplit: boolean, others: Others) =>
  saveSetting(LAYOUT_SETTING, JSON.stringify({ isSplit, others: others.map(o => o && { marketId: o.market.id, viewId: o.view.id }) }));

/**
 * The candle size for one more chart: longer than those that are there, to see the trend behind them. About four times
 * as long if there is one, and a shorter one once the longest is taken.
 */
export const nextView = (taken: Timeframe[], offered = TIMEFRAMES): Timeframe => {
  const isFree = (t: Timeframe) => !taken.some(other => other.id === t.id);
  const longest = Math.max(...taken.map(t => t.seconds));
  return offered.find(t => t.seconds >= longest * 4 && isFree(t)) ?? offered.find(t => t.seconds > longest) ?? [...offered].reverse().find(isFree) ?? taken[0];
};

/**
 * A replay of any number of charts. They run on one clock: all of them always stand at the same moment, and longer
 * candles are built from the same prices as shorter ones. An hour candle closes after twelve of five minutes.
 */
export const useReplays = (onTradeClosed: (slot: Slot) => OnTradeClosed, setting = SESSION_SETTING) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(2); // candles a second
  /** The candle size that a step is as long as. Null is the shortest on screen. */
  const [pace, setPace] = useState<string | null>(null);
  const stop = useCallback(() => setIsPlaying(false), []);
  const [others, setOthers] = useState<Others>(ALONE);

  const [, redraw] = useState(0);
  const logTrade = useRef(onTradeClosed);
  logTrade.current = onTradeClosed;
  const runners = useRef<ReturnType<typeof createReplay>[]>([]);
  /** The chart in a place, which begins to exist when it is first asked for. */
  const at = (slot: Slot) => {
    for (let i = runners.current.length; i <= slot; i++) {
      runners.current.push(createReplay(i === 0 ? setting : `${setting}_${i + 1}`, {
        onTradeClosed: (...closed) => logTrade.current(i)(...closed), stop, onChange: () => redraw(n => n + 1),
      }));
    }
    return runners.current[slot];
  };
  at(others.length);
  const charts = runners.current.map(c => c.read());
  const [first] = charts;
  // Written down when the screen was drawn, not for each of the steps in between
  useEffect(() => runners.current.forEach(c => c.remember()));

  const views: Timeframe[] = charts.flatMap(c => (c.session ? [c.session.view.timeframe] : []));
  const sizes = [...new Map(views.map(v => [v.id, v] as const)).values()].sort((a, b) => a.seconds - b.seconds);
  const played = sizes.find(v => v.id === pace) ?? sizes[0];

  const now = useRef({ isBusy: false, paceSeconds: 0 });
  now.current = { isBusy: charts.some(c => c.isLoading), paceSeconds: played?.seconds ?? 0 };

  const step = useCallback((): boolean => {
    if (now.current.isBusy) return false; // a chart that comes in later would stay behind
    const result = stepTogether(runners.current, now.current.paceSeconds);
    if (result === 'end') stop();
    return result === 'done';
  }, [stop]);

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

  const change = (next: Others) => {
    setOthers(next);
    if (setting !== SESSION_SETTING) return;
    const isSplit = next.some(Boolean);
    saveLayout(isSplit, isSplit ? next : readLayout().others);
  };
  /** The candles that a chart runs on, when together they run on these. Some markets have none that are so short. */
  const baseOf = (market: Market, view: Timeframe, base: Timeframe) => { const own = fitTimeframe(market, base); return own.seconds > view.seconds ? view : own; };
  const forgetOthers = () => {
    at(readLayout().others.length); // also those that were left in an earlier visit
    runners.current.slice(1).forEach(c => c.forget());
  };

  /** Starts anew, with these charts beside the first one. */
  const begin = async (start: ReplayStart, beside: Shown[] = []) => {
    forgetOthers();
    setPace(null);
    const shown = [{ market: start.market, view: start.timeframe }, ...beside].map(({ market, view }) => ({ market, view: fitTimeframe(market, view) }));
    const all = shown.map(s => s.view);
    const base = sharedBase(all, all);
    change(shown.slice(1));
    await Promise.all(shown.map(({ market, view }, i) =>
      at(i).begin({ market, systemId: start.systemId, time: start.time, timeframe: baseOf(market, view, base), view })));
  };

  const last = readLayout();
  const savedOthers: Others = last.isSplit
    ? last.others.map((o, i) => { const { saved } = at(i + 1).read(); return o && saved ? { market: findMarket(saved.marketId), view: findTimeframe(saved.viewId ?? saved.timeframeId) } : null; }) : ALONE;
  const resume = async () => {
    setPace(null);
    setOthers(savedOthers);
    await Promise.all([first.resume(), ...savedOthers.map((o, i) => o && at(i + 1).resume())]);
  };

  /** Lets the charts that are there run on candles that suit what each is to show, and gives the size of those. */
  const arrange = async (wanted: (Timeframe | null | undefined)[]) => {
    stop();
    const all = runners.current;
    const running = all.flatMap(c => c.latest.current ?? []);
    const base = sharedBase(wanted.flatMap(v => v ?? []), running.map(s => s.timeframe));
    // Longer candles can only start where one of them ends. That is at most a few steps away.
    const isBetween = () => all.some(c => c.latest.current && momentOf(c.latest.current) % base.seconds !== 0);
    if (running.some(s => s.timeframe.seconds < base.seconds)) {
      for (let loads = 0; loads < MOST_LOADS && isBetween();) {
        if (tick(all)) continue;
        loads++;
        await Promise.all(all.map(c => c.latest.current && c.latest.current.shown >= c.latest.current.candles.length ? c.loadMore() : undefined));
      }
    }
    await Promise.all(all.map((c, i) => {
      const view = wanted[i];
      return view && c.latest.current ? c.changeTimeframe(view, baseOf(c.latest.current.market, view, base)) : undefined;
    }));
    return base;
  };
  const viewsNow = (): (Timeframe | undefined)[] => runners.current.map(c => c.latest.current?.view.timeframe);

  /** Shows a market in a place beside the first chart, from the moment that the others have reached. */
  const show = async (slot: Slot, { market, view }: Shown) => {
    const next = { market, view: fitTimeframe(market, view) };
    const { current } = first.latest;
    const chart = at(slot);
    if (!current || chart.latest.current?.position) return;
    change(withShown(others, slot, next));
    const tradeIds = chart.latest.current?.tradeIds ?? [];
    chart.leave(); // the old market must not run on while the new one loads
    const wanted = viewsNow();
    wanted[slot] = next.view;
    const base = await arrange(wanted);
    if (!first.latest.current) return;
    await chart.begin({ market: next.market, systemId: current.systemId, time: clockOf(runners.current), timeframe: baseOf(market, next.view, base), view: next.view }, { position: null, tradeIds });
  };

  /** One more chart, of the same market as the first. Gives its place, or null before the first has prices. */
  const add = (): Slot | null => {
    const slot = freeSlot(others);
    const { current } = first.latest;
    if (!current) return null;
    void show(slot, { market: current.market, view: nextView([current.view.timeframe, ...others.flatMap(o => o?.view ?? [])], timeframesOf(current.market)) });
    return slot;
  };

  const close = (slot: Slot) => {
    if (charts[slot].latest.current?.position) return;
    first.addTrades(charts[slot].latest.current?.tradeIds ?? []);
    charts[slot].forget();
    change(withShown(others, slot, null));
  };

  const changeTimeframe = async (slot: Slot, view: Timeframe) => {
    const other = others[slot - 1];
    if (other) {
      if (!charts[slot].latest.current) return show(slot, { ...other, view });
      change(withShown(others, slot, { ...other, view }));
    }
    const wanted = viewsNow();
    wanted[slot] = view;
    await arrange(wanted);
  };

  /** Another market in the same place, from the same moment on. */
  const changeMarket = async (slot: Slot, market: Market) => {
    const other = others[slot - 1];
    if (other) return show(slot, { ...other, market });
    const { current } = first.latest;
    if (!current || current.position) return;
    const view = fitTimeframe(market, current.view.timeframe);
    await first.begin({ market, systemId: current.systemId, time: clockOf(runners.current), timeframe: baseOf(market, view, sharedBase([view], runners.current.flatMap(c => c.latest.current?.timeframe ?? []))), view }, { position: null, tradeIds: current.tradeIds });
  };

  /** Takes every chart back to one earlier moment, without the trades that are not kept. Says whether all got there. */
  const rewind = async (moment: number, isKept: (tradeId: string) => boolean): Promise<boolean> => {
    if (now.current.isBusy) return false;
    stop();
    return (await Promise.all(runners.current.map(c => c.rewind(moment, isKept)))).every(Boolean);
  };

  const leave = () => {
    runners.current.forEach(c => c.leave());
    setOthers(ALONE);
  };

  const shown = charts.flatMap(c => c.session ?? []);
  return {
    charts, others, savedOthers, isPlaying, setIsPlaying, speed, setSpeed, step, begin, resume, add, close, changeTimeframe, changeMarket, rewind, leave,
    /** The candle sizes on screen, and the one that plays. The others follow it. */
    sizes, pace: played, setPace,
    isLoading: charts.some(c => c.isLoading),
    isFinished: shown.length > 0 && shown.every(s => s.isAtEnd && s.shown >= s.candles.length),
    /** The moment that the replay has reached */
    clock: shown.length > 0 ? clockOf(runners.current) : 0,
  };
};
