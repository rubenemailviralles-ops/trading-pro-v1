import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Columns2, Dices, Maximize2, Minimize2, Pause, Play, Rewind, SkipForward, Trash2, X } from 'lucide-react';
import { hasLargeStorage } from '../../storage';
import { readSnapshotSwitch } from '../../snapshots';
import { BacktestTrade, TradingSystem } from '../../types';
import { DEFAULT_PLAN, ExitPlan, momentsOf, rMultiple, toBacktestTrade } from '../../replay/engine';
import { Example, EXAMPLES_NEEDED } from '../../replay/examples';
import { findMarket, findTimeframe, Market, Timeframe, timeframesOf } from '../../replay/markets';
import { randomStart } from '../../replay/prices';
import { readExitPlans, saveExitPlans } from '../../replay/exitPlans';
import { useChartLook } from '../../replay/chartLook';
import { offsetText, zonedText } from '../../replay/timezone';
import type { OnTradeClosed } from '../../replay/useReplay';
import { Slot, useReplays } from '../../replay/useReplays';
import { closeToast } from '../../toasts';
import { addNote, NotesNeeded, replayNotesNeeded } from '../NotesNeeded';
import { signedR, toneOf } from '../shell/Today';
import { createLink } from './chartLink';
import { ChartFooter, TradePanelButton } from './ChartFooter';
import { CompareButton } from './CompareTools';
import { DrawButton, DrawingBar } from './DrawingLayer';
import { IndicatorButtons, IndicatorDialogs, useIndicatorTools, useMainTools } from './IndicatorTools';
import { Opening, Pane, PaneCamera, PaneChart, PaneHeader, PaneKeeper, Picture, useReplayPane } from './ReplayPane';
import { createPicker, endBeside } from './rewind';
import { RewindBar } from './RewindBar';
import { ReplayStart } from './ReplayStart';
import { SpeedSlider } from './SpeedSlider';
import { useFullScreen } from '../../hooks/useFullScreen';
import { useKept } from '../../hooks/useKept';
import { TradeTicket } from './TradeTicket';

const [SLOWEST, FASTEST] = [0.5, 100]; // candles a second

interface ChartReplayProps {
  systems: TradingSystem[];
  activeSystemId: string;
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onLogTrade: (systemId: string, trade: BacktestTrade) => void;
  onUpdateTrade: (systemId: string, tradeId: string, change: (trade: BacktestTrade) => BacktestTrade) => void;
  onRemoveTrade: (systemId: string, tradeId: string) => void;
  /** Collects example trades for a strategy test instead of trades for a system */
  lesson?: Lesson;
}

export interface Lesson {
  market: Market;
  timeframe: Timeframe;
  examples: Example[];
  onExample: (example: Example) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

const formatMoment = (seconds: number, zone: string, hasSeconds = false) => zonedText(seconds, zone, {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', ...(hasSeconds ? { second: '2-digit' } : {}),
});

const closedAt = (t: BacktestTrade) => momentsOf(t)[1];
/** From this many charts on, the one to trade on is picked from a list */
const MANY = 5;

export const ChartReplay: React.FC<ChartReplayProps> = ({ systems, activeSystemId, isLight, winColor, lossColor, onLogTrade, onUpdateTrade, onRemoveTrade, lesson }) => {
  /** Finished trades that still need a picture, for each chart */
  const [toPicture, setToPicture] = useState<(Picture & { slot: Slot })[]>([]);
  const opening = useRef<Opening | null>(null); // a lesson has one chart
  const closedOn = (slot: Slot): OnTradeClosed => (systemId, trade, position, exit) => {
    if (lesson) {
      const { indicators: on, lines, moves } = opening.current ?? { ...firstPane.onChart(position.openedAt), moves: [] };
      lesson.onExample({ id: trade.id, marketId: lesson.market.id, timeframeId: lesson.timeframe.id, position, exit, indicators: on, lines, moves });
      opening.current = null;
      return;
    }
    onLogTrade(systemId, trade);
    if (readSnapshotSwitch() && hasLargeStorage()) setToPicture(list => [...list, { slot, systemId, trade, exit, stop: position.stop, target: position.target }]);
  };
  const replays = useReplays(closedOn, lesson ? 'replay_lesson' : undefined);
  const { charts, others, isPlaying, setIsPlaying, speed, setSpeed, step, isLoading, isFinished, clock } = replays;
  const { session } = charts[0];
  const [kept, keepPane] = useKept<Pane>();
  /** The places that have a chart */
  const visible: Slot[] = [0, ...others.flatMap((o, i) => (o && kept.has(i + 1) ? [i + 1] : []))];
  const isSplit = visible.length > 1;
  /** The chart that the trade form, the tools and the keys belong to */
  const [chosen, setChosen] = useState<Slot>(0);
  const selected: Slot = visible.includes(chosen) ? chosen : 0;
  const [notice, setNotice] = useState<string | null>(null);

  const frame = useRef<HTMLDivElement>(null);
  const full = useFullScreen(frame, session !== null);
  const { isFull: isFocused } = full;
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [link] = useState(createLink);

  const pause = useCallback(() => setIsPlaying(false), [setIsPlaying]);
  const firstTools = useIndicatorTools(pause);
  const mainTools = useMainTools(firstTools);
  const { timezone } = useChartLook();

  const tradeIds: string[] = charts.flatMap(c => c.session?.tradeIds ?? []);
  const trades = useMemo(() => {
    const ids = tradeIds;
    if (!session) return [];
    if (lesson) return lesson.examples.filter(e => ids.includes(e.id)).map(e => ({ ...toBacktestTrade(e.position, e.exit, session.market.pair, '', session.market.digits), id: e.id }));
    const log = new Map<string, BacktestTrade>((systems.find(s => s.id === session.systemId)?.backtests ?? []).map(t => [t.id, t]));
    const list = ids.flatMap(id => log.get(id) ?? []);
    return isSplit ? list.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)) : list;
  }, [systems, session?.systemId, tradeIds.join(), lesson?.examples, isSplit]);

  const [plans, setPlans] = useState(readExitPlans);
  const plan = plans[session?.systemId ?? ''] ?? DEFAULT_PLAN;
  const savePlan = (next: ExitPlan) => {
    if (!session) return;
    const all = { ...plans, [session.systemId]: next };
    setPlans(all);
    saveExitPlans(all);
  };

  const paneOf = (slot: Slot) => ({ slot, isSelected: selected === slot, replay: charts[slot], clock, setIsPlaying, timezone, plan, trades, opening, isLesson: Boolean(lesson) });
  const firstPane = useReplayPane({ ...paneOf(0), tools: firstTools });
  const panes = new Map<Slot, Pane>(visible.map(slot => [slot, slot === 0 ? firstPane : kept.get(slot)!]));
  const allPanes = [...panes.values()];
  const isDialogOpen = allPanes.some(p => p.tools.isDialogOpen);
  const active = panes.get(selected)!;
  const { drawings, tools, pick } = active;

  const select = (slot: Slot) => {
    if (!isSplit || slot === selected) return;
    // A tool that was picked draws on the chart that is touched next
    const { tool } = drawings;
    if (tool) { drawings.setTool(null); panes.get(slot)!.drawings.setTool(tool); }
    setChosen(slot);
  };

  /** Says why not, as long as a trade is open there. */
  const isFree = (slot: Slot) => {
    const isOpen = panes.get(slot)!.position !== null;
    setNotice(isOpen ? `Close your trade on ${isSplit ? `chart ${visible.indexOf(slot) + 1}` : 'the chart'} first.` : null);
    return !isOpen;
  };
  const addChart = () => {
    setNotice(null);
    const slot = replays.add();
    if (slot !== null) setChosen(slot);
  };
  const closeChart = (slot: Slot) => {
    if (!isFree(slot)) return;
    panes.get(slot)!.setDraft(null);
    replays.close(slot);
  };
  const changeMarket = (slot: Slot, id: string) => {
    if (!isFree(slot)) return;
    panes.get(slot)!.setDraft(null);
    void replays.changeMarket(slot, findMarket(id));
  };
  const changeTimeframe = (slot: Slot, timeframe: Timeframe) => { setNotice(null); void replays.changeTimeframe(slot, timeframe); };

  const anotherDay = () => { firstPane.setDraft(null); if (lesson) void replays.begin({ market: lesson.market, timeframe: lesson.timeframe, systemId: 'lesson', time: randomStart(lesson.market, lesson.timeframe) }); };
  useEffect(anotherDay, []);

  const [picker] = useState(createPicker);
  const [isPicking, setIsPicking] = useState(false);
  /** What going back did to the trades, and those that can be put back in the log */
  const [rewound, setRewound] = useState<{ text: string; systemId: string; trades: BacktestTrade[]; examples: Example[] } | null>(null);
  const startPicking = () => {
    setIsPlaying(false);
    setNotice(null);
    setRewound(null);
    allPanes.forEach(p => p.drawings.setTool(null));
    picker.put(null);
    setIsPicking(true);
  };
  const rewindTo = async (at: number) => {
    setIsPicking(false);
    if (!session || at >= clock) return;
    const examples = (lesson?.examples ?? []).filter(e => trades.some(t => t.id === e.id) && e.exit.time > at);
    const undone = trades.filter(t => closedAt(t) > at);
    const ids = new Set(undone.map(t => t.id));
    const open = allPanes.flatMap(p => p.position ?? []);
    allPanes.forEach(p => p.setDraft(null));
    if (!await replays.rewind(at, id => !ids.has(id))) return; // the chart says what went wrong
    const cancelled = open.filter(p => p.openedAt >= at).length;
    if (cancelled > 0) opening.current = null;
    setToPicture(list => list.filter(p => !ids.has(p.trade.id)));
    undone.forEach(t => { if (lesson) lesson.onDelete(t.id); else onRemoveTrade(session.systemId, t.id); closeToast(`trade-${t.id}`); });
    const text = [
      undone.length > 0 && `${undone.length === 1 ? 'The trade that closed' : `The ${undone.length} trades that closed`} after this point ${undone.length === 1 ? 'was' : 'were'} taken out of your ${lesson ? 'examples' : 'log'}.`,
      cancelled > 0 && `Your open ${cancelled === 1 ? 'trade was' : 'trades were'} cancelled, as you opened ${cancelled === 1 ? 'it' : 'them'} later.`,
      open.length > cancelled && `Your open ${open.length - cancelled === 1 ? 'trade goes' : 'trades go'} on with the first stop.`,
    ].filter(Boolean).join(' ');
    if (text) setRewound({ text, systemId: session.systemId, trades: lesson ? [] : undone, examples });
  };
  const putBack = () => {
    rewound?.trades.forEach(t => { onLogTrade(rewound.systemId, t); closeToast(`trade-${t.id}`); });
    rewound?.examples.forEach(e => lesson?.onExample(e));
    setRewound(null);
  };

  const leave = () => {
    setIsPicking(false);
    setRewound(null);
    allPanes.forEach(p => p.setDraft(null));
    setNotice(null);
    setChosen(0);
    full.leave();
    if (lesson) lesson.onClose(); else replays.leave();
  };

  useEffect(() => {
    if (!session || isDialogOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.replay-dialog')) return;
      if (document.querySelector('.fixed.inset-0:not(.replay-session)')) return; // another window is open
      if (e.key === 'ArrowRight') { setIsPlaying(false); step(); }
      else if (e.key === ' ') setIsPlaying(playing => !playing);
      else if (e.key.toLowerCase() === 'b') pick('long');
      else if (e.key.toLowerCase() === 's') pick('short');
      else if (e.key === 'Escape' && !drawings.isBusy) full.leave();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session !== null, isDialogOpen, drawings.isBusy, pick, step, setIsPlaying, full]);

  const notesFor = (systemId: string) => {
    const change = (id: string, next: (trade: BacktestTrade) => BacktestTrade) => {
      onUpdateTrade(systemId, id, next);
      closeToast(`trade-${id}`);
    };
    const waiting = replayNotesNeeded(systems.find(s => s.id === systemId)?.backtests ?? []);
    return waiting.length > 0 && (
      <div className="panel replay-notes">
        <NotesNeeded
          trades={waiting} onSkip={id => change(id, t => ({ ...t, needsNote: undefined }))}
          onSave={(id, note) => change(id, t => ({ ...t, notes: addNote(t.notes, note), needsNote: undefined }))}
        />
      </div>
    );
  };

  const { error } = charts[0];
  if (lesson && !session) {
    return (
      <section className="panel lesson-wait"><div>
        {error ? <p role="alert" className="text-[13px] text-rose-400">{error.message}</p> : <p className="text-[13px] text-zinc-400">Loading prices…</p>}
        <div className="flex justify-center gap-2">
          {error && <button type="button" onClick={anotherDay} className="replay-button">Try again</button>}
          <button type="button" onClick={lesson.onClose} className="replay-button">Back to the test</button>
        </div>
      </div></section>
    );
  }
  if (!session) return <><ReplayStart replays={replays} systems={systems} activeSystemId={activeSystemId} />{notesFor(activeSystemId)}</>;

  const totalR = trades.reduce((sum, t) => sum + Number(t.rMultiple || 0), 0);
  const wins = trades.filter(t => t.outcome === 'win').length;
  const system = systems.find(s => s.id === session.systemId);
  const shownOn = (slot: Slot) => ({ market: panes.get(slot)!.market ?? others[slot - 1]?.market ?? session.market, view: panes.get(slot)!.session?.view.timeframe ?? others[slot - 1]?.view ?? session.view.timeframe });
  const markets = visible.map(slot => shownOn(slot).market);
  const sources = new Set(markets.map(m => m.source));
  const isReady = visible.length === 1 + others.filter(Boolean).length && visible.every(slot => charts[slot].session !== null);
  const hasSeconds = charts.some(c => c.session && c.session.timeframe.seconds < 60);
  const failed = charts.find(c => c.error && c.session);
  const comparisonError = allPanes.find(p => p.compared.error)?.compared.error;
  const app = { isLight, winColor, lossColor };

  return (
    <div ref={frame} className={`replay-session ${isFocused ? 'is-focused fixed inset-0 z-50' : ''} ${isPanelOpen ? 'has-panel' : ''} ${isSplit ? `is-split has-${visible.length} ${visible.length >= MANY ? 'is-many' : ''}` : ''}`}>
      {others.map((o, i) => o && <PaneKeeper key={i} {...paneOf(i + 1)} main={mainTools} onOpenMaker={pause} publish={keepPane} />)}
      <section className="panel replay-main" aria-label="Replay chart">
        <div className="replay-layout">
          <header className="replay-toolbar">
            <button type="button" onClick={leave} className="replay-icon" title={lesson ? 'Back to the test' : 'Choose another market or day'} aria-label={lesson ? 'Back to the test' : 'Choose another market or day'}><X className="w-4 h-4" /></button>
            <div className="mr-auto min-w-0 flex-1">
              <h2 className="text-[15px] font-semibold leading-tight text-zinc-100 truncate">{[...new Set(markets.map(m => m.pair))].join(', ')}</h2>
              <p className="text-xs tabular-nums text-zinc-500 sm:truncate">{lesson && <span className="text-zinc-400">{lesson.examples.length < EXAMPLES_NEEDED ? `Trade ${lesson.examples.length + 1} of ${EXAMPLES_NEEDED}` : `${lesson.examples.length} trades shown`}, </span>}{formatMoment(clock, timezone, hasSeconds)} {offsetText(timezone, clock)}</p>
            </div>
            {lesson
              ? <button type="button" onClick={anotherDay} disabled={isLoading || active.position !== null} className="replay-button lesson-day" title={active.position ? 'Close your trade first' : undefined}><Dices className="w-4 h-4" /> Another day</button>
              : !isSplit && (
                <div className="replay-segment is-compact replay-views" role="group" aria-label="Candle size">
                  {timeframesOf(session.market).map(t => <button key={t.id} type="button" disabled={isLoading} aria-pressed={session.view.timeframe.id === t.id} onClick={() => changeTimeframe(0, t)}>{t.label}</button>)}
                </div>
              )}
            {!lesson && (
              <button type="button" disabled={isLoading} onClick={addChart} className="replay-button is-tool" aria-label="Add a chart" title="Show one more chart. You can add as many as you like">
                <Columns2 className="w-4 h-4" /><span className="hidden sm:inline">Add chart</span>
              </button>
            )}
            <DrawButton drawings={drawings} />
            <IndicatorButtons tools={tools} />
            {!lesson && active.market && <CompareButton market={active.market} compared={active.compare.market} onPick={active.compare.choose} />}
            {isFocused && <TradePanelButton isOpen={isPanelOpen} onToggle={() => setIsPanelOpen(!isPanelOpen)} />}
            <button type="button" onClick={full.toggle} className="replay-icon is-full" aria-label={isFocused ? 'Leave full screen' : 'Full screen'} title={isFocused ? 'Leave full screen (Esc)' : 'Full screen'}>
              {isFocused ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </header>

          <div className="replay-canvas">
            {drawings.prefs.isBarShown && <DrawingBar drawings={drawings} />}
            <div className="replay-panes">
              {visible.map((slot, i) => {
                const pane = panes.get(slot)!;
                const { market, view } = shownOn(slot);
                const problem = charts[slot].error;
                return (
                  <section
                    key={slot} aria-label={isSplit ? `Chart ${i + 1}, ${market.pair} ${view.label}` : undefined} className={`replay-pane ${isSplit && selected === slot ? 'is-selected' : ''} ${charts[slot].isLoading && pane.session ? 'is-loading' : ''}`}
                    onPointerDownCapture={() => select(slot)} onFocusCapture={() => select(slot)}
                  >
                    {isSplit && <PaneHeader pane={pane} market={market} viewId={view.id} number={i + 1} isLoading={isLoading} onMarket={id => changeMarket(slot, id)} onTimeframe={id => changeTimeframe(slot, findTimeframe(id))} onClose={slot === 0 ? undefined : () => closeChart(slot)} />}
                    <PaneChart pane={pane} isPlaying={isPlaying} full={slot === 0 ? full : undefined} link={link} picking={isPicking ? { picker, onPick: at => void rewindTo(at), clock } : undefined} {...app}>
                      {problem && !charts[slot].isLoading ? (
                        <div className="space-y-3">
                          <p role="alert" className="text-[13px] text-zinc-300">{market.pair}: {problem.message}</p>
                          <p className="text-xs text-zinc-500">Pick another market or candle size above{problem.needsKey ? ', or add your key on the start page' : ''}.</p>
                          <button type="button" onClick={() => changeMarket(slot, market.id)} className="replay-button">Try again</button>
                        </div>
                      ) : <p className="text-[13px] text-zinc-500">Loading prices…</p>}
                    </PaneChart>
                  </section>
                );
              })}
            </div>
          </div>
          <ChartFooter drawings={drawings} pair={shownOn(selected).market.pair} />

          {isPicking && (
            <RewindBar
              picker={picker} onPick={at => void rewindTo(at)} onCancel={() => setIsPicking(false)} format={at => formatMoment(at, timezone, hasSeconds)}
              beside={(at, by) => (active.candles.length > 0 ? endBeside(active.candles, at ?? clock, active.view, by, clock) : clock)}
            />
          )}
          {!isPicking && <div className="replay-transport">
            <button type="button" onClick={startPicking} disabled={isLoading || !isReady} className="replay-button rewind-button" aria-label="Rewind" title="Pick an earlier candle on the chart and go on from there"><Rewind className="w-4 h-4" /><span className="hidden sm:inline">Rewind</span></button>
            <button type="button" onClick={() => setIsPlaying(!isPlaying)} disabled={isFinished || !isReady} className="replay-play" aria-label={isPlaying ? 'Pause' : 'Play'} title={`${isPlaying ? 'Pause' : 'Play'} (Space)`}>
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 translate-x-px" />}
            </button>
            <button type="button" onClick={() => { setIsPlaying(false); step(); }} disabled={isFinished || !isReady} className="replay-button" title="Next candle (right arrow)"><SkipForward className="w-4 h-4" /> Next<span className="hidden sm:inline -ml-1">candle</span></button>
            {replays.sizes.length > 1 && (
              <label className="replay-pace" title="One step is one of these candles. The other charts follow.">
                <span>Play</span>
                <select aria-label="Candle size to play" value={replays.pace.id} onChange={e => replays.setPace(e.target.value)} className="pane-size">
                  {replays.sizes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </label>
            )}
            <SpeedSlider speed={speed} min={SLOWEST} max={FASTEST} onChange={setSpeed} />
          </div>}
          {rewound && (
            <p role="status" className="px-4 pb-3 text-xs text-zinc-400">
              {rewound.text}
              {rewound.trades.length + rewound.examples.length > 0 && <> <button type="button" onClick={putBack} className="underline cursor-pointer text-zinc-200">Put {rewound.trades.length + rewound.examples.length === 1 ? 'it' : 'them'} back</button></>}
            </p>
          )}
          {(notice || failed || comparisonError || isFinished) && (
            <p role="alert" className="px-4 pb-3 text-xs text-rose-400">
              {notice ?? (failed
                ? <>{isSplit && `${failed.session!.market.pair}: `}{failed.error!.message} <button type="button" onClick={() => void failed.loadMore()} className="underline cursor-pointer">Try again</button></>
                : comparisonError ?? 'You have reached today. There are no more candles to replay.')}
            </p>
          )}
        </div>
      </section>

      <aside className="replay-side">
        {lesson ? <LessonPanel lesson={lesson} /> : notesFor(session.systemId)}
        <section className="panel" aria-label="Trade">
          <div className="space-y-4">
            {visible.length >= MANY && (
              <label className="block text-xs text-zinc-500">
                <span className="block mb-1.5">Chart to trade on</span>
                <select value={selected} onChange={e => select(Number(e.target.value))} className="live-field">
                  {visible.map((slot, i) => {
                    const { market, view } = shownOn(slot);
                    const { position, price } = panes.get(slot)!;
                    return <option key={slot} value={slot}>{`${i + 1}. ${market.pair} ${view.label}${position ? `, ${signedR(rMultiple(position, price))}` : ''}`}</option>;
                  })}
                </select>
              </label>
            )}
            {isSplit && visible.length < MANY && (
              <div className="replay-segment pane-choice" role="group" aria-label="Chart to trade on">
                {visible.map(slot => {
                  const { market, view } = shownOn(slot);
                  const { position, price } = panes.get(slot)!;
                  const r = position && rMultiple(position, price);
                  return <button key={slot} type="button" aria-pressed={selected === slot} onClick={() => select(slot)}><span className="truncate">{market.pair} {view.label}</span>{r !== null && <b className={toneOf(r)}>{signedR(r)}</b>}</button>;
                })}
              </div>
            )}
            {active.session
              ? (
                <TradeTicket
                  key={selected} price={active.price} digits={active.digits} draft={active.draft} position={active.position} plan={plan} seconds={active.view} systemName={system?.name} onSavePlan={savePlan}
                  onDraft={active.setDraft} onPick={pick} onPlace={active.place} onMoveLevels={active.moveLevels} onClose={active.replay.closeTrade}
                />
              ) : <p className="text-xs text-zinc-500">You can trade here once the prices have loaded.</p>}
          </div>
        </section>

        {!lesson && <section className="panel" aria-label="This session">
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <div><span className="block text-xs text-zinc-500">Session</span><span className={`text-lg font-semibold tabular-nums ${toneOf(totalR)}`}>{signedR(totalR)}</span></div>
              <div><span className="block text-xs text-zinc-500">Win rate</span><span className="text-lg font-semibold tabular-nums text-zinc-100">{trades.length ? `${Math.round((wins / trades.length) * 100)}%` : '–'}</span></div>
              <div><span className="block text-xs text-zinc-500">Trades</span><span className="text-lg font-semibold tabular-nums text-zinc-100">{trades.length}</span></div>
            </div>
            {trades.length > 0 && (
              <ul className="max-h-64 overflow-y-auto -mx-2">
                {[...trades].reverse().map(t => (
                  <li key={t.id} className="group flex items-center gap-3 px-2 py-1.5 rounded-lg text-xs tabular-nums">
                    <span className={t.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}>{t.direction === 'long' ? 'Buy' : 'Sell'}</span>
                    <span className="mr-auto min-w-0 truncate text-zinc-400">{isSplit && <b className="font-medium text-zinc-200">{t.pair} </b>}{t.date} {t.time}</span>
                    <span className={`font-semibold ${toneOf(Number(t.rMultiple))}`}>{signedR(Number(t.rMultiple))}</span>
                    <button type="button" aria-label="Delete this practice trade" title="Delete from the log" onClick={() => onRemoveTrade(session.systemId, t.id)} className="replay-delete"><Trash2 className="w-3.5 h-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-zinc-500">{system ? `Finished trades are saved to ${system.name}, tagged Replay.` : 'The system these trades belong to was deleted, so new ones are not saved.'}</p>
          </div>
        </section>}

        <p className="replay-credit">
          Prices: {[
            sources.has('binance') && <a key="binance" href="https://data.binance.vision" target="_blank" rel="noreferrer">Binance Vision (CC BY-NC-SA 4.0)</a>,
            sources.size > 1 && ' and ',
            sources.has('twelvedata') && <a key="twelvedata" href="https://twelvedata.com" target="_blank" rel="noreferrer">Data provided by Twelve Data</a>,
          ]}.
          If a candle touches both your stop and target, the stop counts.{isSplit && ' All charts always stand at the same moment.'}{hasSeconds && markets.some(m => m.source !== 'binance') && ' Markets without seconds prices move once a minute.'}
        </p>
      </aside>

      {visible.map(slot => {
        const picture = toPicture.find(p => p.slot === slot);
        return picture && (
          <PaneCamera
            key={slot} pane={panes.get(slot)!} picture={picture} {...app}
            onPicture={image => {
              if (image) onUpdateTrade(picture.systemId, picture.trade.id, t => ({ ...t, snapshots: { close: { image, at: picture.exit.time } } }));
              setToPicture(list => list.filter(p => p !== picture));
            }}
          />
        );
      })}
      {active.market && <IndicatorDialogs tools={tools} drawings={active.drawings.chart?.drawings} candles={active.candles} digits={active.digits} seconds={active.view} pair={active.market.pair} {...app} />}
    </div>
  );
};

/** What the user is asked to do, and the trades that they have shown so far. */
const LessonPanel: React.FC<{ lesson: Lesson }> = ({ lesson: { examples, onDelete, onClose } }) => {
  const done = examples.length;
  const isEnough = done >= EXAMPLES_NEEDED;
  return (
    <section className="panel" aria-label="Your example trades">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="mr-auto text-sm font-semibold text-zinc-100">Show how you trade</h3>
          <span className="lesson-steps" role="img" aria-label={`${done} of ${EXAMPLES_NEEDED} trades done`}>
            {Array.from({ length: EXAMPLES_NEEDED }, (_, i) => <i key={i} className={i < done ? 'is-done' : ''}>{i < done ? <Check className="w-3 h-3" /> : i + 1}</i>)}
          </span>
        </div>
        <p className="text-[13px] text-zinc-400">Put on the indicators you use and draw your lines. Then press play, and buy or sell where your system says so. Move your stop and close as you always do.</p>
        {done > 0 && (
          <ul className="-mx-2 max-h-48 overflow-y-auto">
            {examples.map((e, i) => {
              const r = rMultiple(e.position, e.exit.price);
              return (
                <li key={e.id} className="group flex items-center gap-3 px-2 py-1.5 rounded-lg text-xs tabular-nums">
                  <span className="text-zinc-500">{i + 1}</span>
                  <span className={e.position.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}>{e.position.direction === 'long' ? 'Buy' : 'Sell'}</span>
                  <span className="mr-auto text-zinc-400">{findMarket(e.marketId).pair}, {findTimeframe(e.timeframeId).label}</span>
                  <span className={`font-semibold ${toneOf(r)}`}>{signedR(r)}</span>
                  <button type="button" aria-label={`Delete example ${i + 1}`} onClick={() => onDelete(e.id)} className="replay-delete"><Trash2 className="w-3.5 h-3.5" /></button>
                </li>
              );
            })}
          </ul>
        )}
        <button type="button" onClick={onClose} className={isEnough ? 'sidebar-primary w-full h-10 rounded-lg text-[13px] font-semibold cursor-pointer' : 'replay-button w-full justify-center'}>
          {isEnough ? 'Compare with my rules' : 'Finish later'}
        </button>
        {isEnough && <p className="text-xs text-zinc-500">More trades make the comparison more certain.</p>}
      </div>
    </section>
  );
};
