import { useCallback, useEffect, useRef, useState } from 'react';
import { saveSetting } from '../storage';
import { findMarket, findTimeframe, Market, Timeframe, TIMEFRAMES } from './markets';
import { clockOf, sharedBase, stepTogether, tick } from './together';
import { momentOf, OnTradeClosed, ReplayStart, SESSION_SETTING, useReplay } from './useReplay';

const LAYOUT_SETTING = 'replay_layout';

/** The places for charts on screen. The first always has one. */
export const SLOTS = [0, 1, 2, 3] as const;
export type Slot = (typeof SLOTS)[number];

/** What a chart shows, or is loading. */
export interface Shown { market: Market; view: Timeframe }
/** What is in each place beside the first chart */
type Others = (Shown | null)[];
const ALONE: Others = [null, null, null];

/** What was beside the first chart when the user last had several. */
export const readLayout = (): { isSplit: boolean; others: Others } => {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_SETTING) ?? 'null');
    if (!saved || !Array.isArray(saved.others)) return { isSplit: false, others: ALONE };
    const others = ALONE.map((_, i) => {
      const chart = saved.others[i];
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
export const nextView = (taken: Timeframe[]): Timeframe => {
  const isFree = (t: Timeframe) => !taken.some(other => other.id === t.id);
  const longest = Math.max(...taken.map(t => t.seconds));
  return TIMEFRAMES.find(t => t.seconds >= longest * 4 && isFree(t)) ?? TIMEFRAMES.find(t => t.seconds > longest) ?? [...TIMEFRAMES].reverse().find(isFree) ?? taken[0];
};

/**
 * A replay of one to four charts. They run on one clock: all of them always stand at the same moment, and longer
 * candles are built from the same prices as shorter ones. An hour candle closes after twelve of five minutes.
 */
export const useReplays = (onTradeClosed: OnTradeClosed[], setting = SESSION_SETTING) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(2); // candles a second
  /** The candle size that a step is as long as. Null is the shortest on screen. */
  const [pace, setPace] = useState<string | null>(null);
  const stop = useCallback(() => setIsPlaying(false), []);
  const charts = [
    useReplay(onTradeClosed[0], stop, setting), useReplay(onTradeClosed[1], stop, `${setting}_2`),
    useReplay(onTradeClosed[2], stop, `${setting}_3`), useReplay(onTradeClosed[3], stop, `${setting}_4`),
  ] as const;
  const [first] = charts;
  const [others, setOthers] = useState<Others>(ALONE);

  const views = charts.flatMap(c => c.session?.view.timeframe ?? []);
  const sizes = [...new Map(views.map(v => [v.id, v] as const)).values()].sort((a, b) => a.seconds - b.seconds);
  const played = sizes.find(v => v.id === pace) ?? sizes[0];

  const now = useRef({ charts, isBusy: false, paceSeconds: 0 });
  now.current = { charts, isBusy: charts.some(c => c.isLoading), paceSeconds: played?.seconds ?? 0 };

  const step = useCallback((): boolean => {
    if (now.current.isBusy) return false; // a chart that comes in later would stay behind
    const result = stepTogether(now.current.charts, now.current.paceSeconds);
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
  const withOther = (slot: Slot, shown: Shown | null) => others.map((o, i) => (i === slot - 1 ? shown : o));

  /** Starts anew, with these charts beside the first one. */
  const begin = async (start: ReplayStart, beside: Shown[] = []) => {
    charts.slice(1).forEach(c => c.forget());
    setPace(null);
    const all = [start.timeframe, ...beside.map(b => b.view)];
    const base = sharedBase(all, all);
    change(ALONE.map((_, i) => beside[i] ?? null));
    await Promise.all([{ market: start.market, view: start.timeframe }, ...beside].map(({ market, view }, i) =>
      charts[i].begin({ market, systemId: start.systemId, time: start.time, timeframe: base, view })));
  };

  const last = readLayout();
  const savedOthers: Others = last.isSplit
    ? last.others.map((o, i) => { const { saved } = charts[i + 1]; return o && saved ? { market: findMarket(saved.marketId), view: findTimeframe(saved.viewId ?? saved.timeframeId) } : null; }) : ALONE;
  const resume = async () => {
    setPace(null);
    setOthers(savedOthers);
    await Promise.all([first.resume(), ...savedOthers.map((o, i) => o && charts[i + 1].resume())]);
  };

  /** Lets the charts that are there run on candles that suit what each is to show, and gives the size of those. */
  const arrange = async (wanted: (Timeframe | null | undefined)[]) => {
    stop();
    const running = charts.flatMap(c => c.latest.current ?? []);
    const base = sharedBase(wanted.flatMap(v => v ?? []), running.map(s => s.timeframe));
    // Longer candles can only start where one of them ends. That is at most a few steps away.
    const isBetween = () => charts.some(c => c.latest.current && momentOf(c.latest.current) % base.seconds !== 0);
    if (running.some(s => s.timeframe.seconds < base.seconds)) for (let i = 0; i < 120 && isBetween(); i++) tick(charts);
    await Promise.all(charts.map((c, i) => { const view = wanted[i]; return view ? c.changeTimeframe(view, base) : undefined; }));
    return base;
  };
  const viewsNow = () => charts.map(c => c.latest.current?.view.timeframe);

  /** Shows a market in a place beside the first chart, from the moment that the others have reached. */
  const show = async (slot: Slot, next: Shown) => {
    const { current } = first.latest;
    const chart = charts[slot];
    if (!current || chart.latest.current?.position) return;
    change(withOther(slot, next));
    const tradeIds = chart.latest.current?.tradeIds ?? [];
    chart.leave(); // the old market must not run on while the new one loads
    const wanted = viewsNow();
    wanted[slot] = next.view;
    const base = await arrange(wanted);
    if (!first.latest.current) return;
    await chart.begin({ market: next.market, systemId: current.systemId, time: clockOf(charts), timeframe: base, view: next.view }, { position: null, tradeIds });
  };

  /** One more chart, of the same market as the first. Gives its place, or null when there is no more room. */
  const add = (): Slot | null => {
    const slot = SLOTS.find(s => s > 0 && !others[s - 1]);
    const { current } = first.latest;
    if (!slot || !current) return null;
    void show(slot, { market: current.market, view: nextView([current.view.timeframe, ...others.flatMap(o => o?.view ?? [])]) });
    return slot;
  };

  const close = (slot: Slot) => {
    if (charts[slot].latest.current?.position) return;
    first.addTrades(charts[slot].latest.current?.tradeIds ?? []);
    charts[slot].forget();
    change(withOther(slot, null));
  };

  const changeTimeframe = async (slot: Slot, view: Timeframe) => {
    const other = others[slot - 1];
    if (other) {
      if (!charts[slot].latest.current) return show(slot, { ...other, view });
      change(withOther(slot, { ...other, view }));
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
    await first.begin({ market, systemId: current.systemId, time: clockOf(charts), timeframe: current.timeframe, view: current.view.timeframe }, { position: null, tradeIds: current.tradeIds });
  };

  /** Takes every chart back to one earlier moment, without the trades that are not kept. Says whether all got there. */
  const rewind = async (moment: number, isKept: (tradeId: string) => boolean): Promise<boolean> => {
    if (now.current.isBusy) return false;
    stop();
    return (await Promise.all(charts.map(c => c.rewind(moment, isKept)))).every(Boolean);
  };

  const leave = () => {
    charts.forEach(c => c.leave());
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
    clock: shown.length > 0 ? clockOf(charts) : 0,
  };
};
