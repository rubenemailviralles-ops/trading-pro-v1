import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Pause, Play, SkipForward, X } from 'lucide-react';
import { averageRange, DEFAULT_PLAN, Direction, groupCandles } from '../../replay/engine';
import { planMoves } from '../../replay/trails';
import { readExitPlans } from '../../replay/exitPlans';
import { openedAt } from '../../replay/live';
import { baseFor, findTimeframe, fitTimeframe, Timeframe, timeframesOf } from '../../replay/markets';
import { useChartLook } from '../../replay/chartLook';
import { offsetText, zonedText } from '../../replay/timezone';
import { candlesOn, type OnTradeClosed } from '../../replay/useReplay';
import { useReplays } from '../../replay/useReplays';
import { snapshotMarket } from '../../snapshots';
import { priceGap, scoreAgain, timeframeOf, whyNotReplayed } from '../../tradeAgain';
import { Again, LiveTrade } from '../../types';
import { signedR, toneOf } from '../shell/Today';
import type { OnAnswer } from '../TradeAgain';
import { IndicatorButtons, IndicatorChips, IndicatorDialogs, useIndicatorTools } from './IndicatorTools';
import { ChartMarker, Level, ReplayChart } from './ReplayChart';
import { Opening, useReplayPane } from './ReplayPane';
import { SpeedSlider } from './SpeedSlider';
import { TradeTicket } from './TradeTicket';

const SETTING = 'replay_again'; // where the replay keeps its place. Cleared on leaving, as each trade starts anew
const CANDLES_AFTER = 20; // shown after the end, to see what came of it
const NONE: never[] = [];

interface LossReplayProps { losses: LiveTrade[]; onAnswer: OnAnswer; onClose: () => void }

/** Goes through losing trades: the chart as it was at the entry, a new decision, and then how that compares. */
export const LossReplay: React.FC<LossReplayProps> = ({ losses, onAnswer, onClose }) => {
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState<{ then: number; again: Again }[]>([]);
  const trade = losses[at];
  const answer = (again: Again) => {
    setAnswers(list => [...list, { then: trade.rMultiple ?? -1, again }]);
    onAnswer(trade.id, again);
  };
  useEffect(() => () => localStorage.removeItem(SETTING), []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape' && document.querySelectorAll('.replay-dialog').length === 1) onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const score = scoreAgain(answers);
  return (
    <OneLoss
      key={trade.id} trade={trade} place={losses.length > 1 ? `Loss ${at + 1} of ${losses.length}` : 'Trade it again'} onAnswer={answer} onClose={onClose}
      onNext={at + 1 < losses.length ? () => setAt(at + 1) : undefined}
      score={answers.length > 1 && (
        <section className="panel" aria-label="So far"><div className="space-y-1">
          <h3 className="text-[13px] font-semibold text-zinc-100">These {score.done} losses</h3>
          <p className="text-xs text-zinc-400">You skipped {score.skipped} and did better on {score.better}. Together that is <b className={`figure ${toneOf(score.gainedR)}`}>{signedR(score.gainedR)}</b> compared with the first time.</p>
        </div></section>
      )}
    />
  );
};

/** The app's colours. This window opens from deep inside the logs, which do not know them. */
const readAppLook = () => {
  const app = document.getElementById('application-container') ?? document.body;
  const style = getComputedStyle(app);
  return {
    isLight: app.classList.contains('theme-light'),
    winColor: style.getPropertyValue('--win-color').trim() || '#10b981', lossColor: style.getPropertyValue('--loss-color').trim() || '#f43f5e',
  };
};

interface OneLossProps { trade: LiveTrade; place: string; score: React.ReactNode; onAnswer: (again: Again) => void; onNext?: () => void; onClose: () => void }
/** What the trader did this time, and until when the chart is shown with it */
interface Done { r: number | null; direction?: 'long' | 'short'; openedAt?: number; closedAt: number }

const OneLoss: React.FC<OneLossProps> = ({ trade, place, score, onAnswer, onNext, onClose }) => {
  const [app] = useState(readAppLook);
  const { timezone } = useChartLook();
  const [done, setDone] = useState<Done | null>(null);
  const market = useMemo(() => snapshotMarket(trade.pair, trade.chart?.marketId), []);
  const reason = whyNotReplayed(trade);
  const opened = openedAt(trade);

  const onClosed: OnTradeClosed = (_, finished, position, exit) => {
    const r = Number(finished.rMultiple);
    setDone({ r, direction: position.direction, openedAt: position.openedAt, closedAt: exit.time });
    onAnswer({ r, at: Date.now() });
  };
  const replays = useReplays(() => onClosed, SETTING);
  const { charts, isPlaying, setIsPlaying, speed, setSpeed, step, clock } = replays;
  const [replay] = charts;
  const tools = useIndicatorTools(() => setIsPlaying(false));
  const plan = readExitPlans()[trade.systemId] ?? DEFAULT_PLAN;
  const opening = useRef<Opening | null>(null);
  const pane = useReplayPane({ slot: 0, replay, clock, setIsPlaying, tools, timezone, isSelected: false, plan, trades: NONE, opening, isLesson: true });
  const { session, position, digits, view } = pane;

  const begin = (wanted: Timeframe) => {
    const timeframe = market ? fitTimeframe(market, wanted) : wanted;
    // Runs on short candles, so that the chart stops right at the entry, in the middle of a longer one
    if (market && !reason) void replay.begin({ market, timeframe: baseFor(timeframe, findTimeframe('1m')), view: timeframe, systemId: trade.systemId, time: opened });
  };
  useEffect(() => { begin(timeframeOf(trade)); }, []);

  useEffect(() => {
    if (!session || done) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes((e.target as HTMLElement).tagName) || e.ctrlKey || e.metaKey || e.altKey || tools.isDialogOpen) return;
      if (e.key === 'ArrowRight') { setIsPlaying(false); step(); }
      else if (e.key === ' ') setIsPlaying(playing => !playing);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session !== null, done, tools.isDialogOpen, step, setIsPlaying]);

  /** The stop starts as far away as the old one, so that 1R is the same amount both times. */
  const pick = (direction: Direction) => {
    setIsPlaying(false);
    const side = direction === 'long' ? 1 : -1;
    const risk = Math.max(trade.stopLoss && trade.entryPrice > 0 ? Math.abs(trade.entryPrice - trade.stopLoss) : averageRange(pane.candles) * 1.5, 2 / 10 ** digits);
    pane.setDraft({
      direction, stop: (pane.price - side * risk).toFixed(digits),
      target: plan.targetR === null ? '' : (pane.price + side * risk * plan.targetR).toFixed(digits), ...planMoves(plan, view),
    });
  };

  const skip = () => {
    setIsPlaying(false);
    setDone({ r: null, closedAt: clock });
    onAnswer({ r: null, at: Date.now() });
  };

  /** Logged times can be wrong, or from another time zone. The chart then shows another moment than the trade's. */
  const isOff = useMemo(() => {
    if (!session || !(trade.entryPrice > 0)) return false;
    const around = session.candles.filter(c => Math.abs(c.time - opened) <= Math.max(120, session.timeframe.seconds));
    return around.length > 0 && around.every(c => priceGap(trade.entryPrice, c, session.market) === null);
  }, [session?.run]);

  // Once it is decided, the chart goes on past the end of both trades
  const firstClosed = trade.duration === undefined ? opened : opened + trade.duration * 60;
  const revealed = useMemo(() => {
    if (!done || !session) return null;
    const until = Math.max(done.closedAt, firstClosed) + CANDLES_AFTER * view;
    return candlesOn(session, session.candles.filter(c => c.time + session.timeframe.seconds <= until));
  }, [done, session?.candles, session?.view, view]);
  const candles = revealed ?? pane.candles;

  const was = trade.rMultiple;
  const markers = useMemo((): ChartMarker[] => {
    if (!done) return position ? pane.markers : NONE;
    const candleOf = (moment: number) => Math.floor(moment / view) * view;
    const before = (moment: number) => candleOf(moment - 1); // trades here end as a candle closes
    const list: ChartMarker[] = [
      { time: candleOf(opened), direction: trade.direction, text: 'Then' },
      ...(trade.duration === undefined ? [] : [{ time: candleOf(firstClosed), direction: trade.direction, text: was === undefined ? 'Then' : `Then ${signedR(was)}`, isExit: true }]),
      ...(done.r === null ? [] : [
        { time: before(done.openedAt!), direction: done.direction!, text: 'Now' },
        { time: before(done.closedAt), direction: done.direction!, text: `Now ${signedR(done.r)}`, isExit: true },
      ]),
    ];
    // Both trades often open, or close, on the same candle. One mark then names both, as two would cover each other.
    return list.reduce<ChartMarker[]>((marks, mark) => {
      const same = marks.find(m => m.time === mark.time && m.direction === mark.direction && m.isExit === mark.isExit);
      if (!same) return [...marks, mark];
      return marks.map(m => (m === same ? { ...m, text: `${m.text}, ${mark.text.toLowerCase().replace(/r$/, 'R')}` } : m));
    }, []);
  }, [done, pane.markers, position, view]);
  const levels = useMemo((): Level[] => (!done ? pane.levels : [
    ...(trade.entryPrice > 0 ? [{ name: 'entry' as const, price: trade.entryPrice, label: `Then ${trade.direction === 'long' ? 'bought' : 'sold'}`, isDraggable: false }] : []),
    ...(trade.stopLoss ? [{ name: 'stop' as const, price: trade.stopLoss, label: 'Then stop', isDraggable: false }] : []),
  ]), [done, pane.levels]);
  const playing = useMemo(() => ({ isPlaying }), [isPlaying]);

  const problem = reason ?? replay.error?.message;
  return (
    <div className="replay-session">
      <section className="panel replay-main" aria-label="Chart"><div className="replay-layout">
        <header className="replay-toolbar">
          <button type="button" onClick={onClose} className="replay-icon" aria-label="Close" title="Close"><X className="w-4 h-4" /></button>
          <div className="mr-auto min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold leading-tight text-zinc-100">{trade.pair}</h2>
            <p className="text-xs tabular-nums text-zinc-500">{place}, {done ? `${zonedText(opened, timezone, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} ${offsetText(timezone, opened)}` : 'date hidden'}</p>
          </div>
          {session && (
            <div className="replay-segment is-compact replay-views" role="group" aria-label="Candle size">
              {timeframesOf(session.market).map(t => <button key={t.id} type="button" disabled={replay.isLoading} aria-pressed={session.view.timeframe.id === t.id} onClick={() => void replays.changeTimeframe(0, t)}>{t.label}</button>)}
            </div>
          )}
          <IndicatorButtons tools={tools} />
        </header>
        <div className="replay-canvas">
          {session && market ? (
            <div className="replay-stage">
              <ReplayChart
                key={done ? 'revealed' : 'hidden'} viewKey={`${market.id}-${view}-${session.run}-${done ? 'revealed' : 'hidden'}`} isDateHidden={!done}
                candles={candles} digits={digits} seconds={view} pair={market.pair} levels={levels} markers={markers} indicators={tools.shown} recipes={tools.recipes} {...app}
                onMoveLevel={pane.moveLevel} onRemoveLevel={pane.removeLevel} onIndicatorFailed={tools.markFailed} replay={done ? undefined : playing} legend={which => <IndicatorChips tools={tools} {...which} />}
              />
            </div>
          ) : (
            <div className="replay-stage grid place-items-center p-4 text-center">
              {problem ? (
                <div className="space-y-3">
                  <p role="alert" className="text-[13px] text-zinc-300">{problem}</p>
                  {!reason && <button type="button" onClick={() => begin(timeframeOf(trade))} className="replay-button">Try again</button>}
                </div>
              ) : <p className="text-[13px] text-zinc-500">Loading prices…</p>}
            </div>
          )}
        </div>
        {!done && (
          <div className="replay-transport">
            <button type="button" onClick={() => setIsPlaying(!isPlaying)} disabled={!session || replays.isFinished} className="replay-play" aria-label={isPlaying ? 'Pause' : 'Play'} title={`${isPlaying ? 'Pause' : 'Play'} (Space)`}>
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 translate-x-px" />}
            </button>
            <button type="button" onClick={() => { setIsPlaying(false); step(); }} disabled={!session || replays.isFinished} className="replay-button" title="Next candle (right arrow)"><SkipForward className="w-4 h-4" /> Next</button>
            <SpeedSlider speed={speed} min={0.5} max={100} onChange={setSpeed} />
          </div>
        )}
        {session && replay.error && <p role="alert" className="px-4 pb-3 text-xs text-rose-400">{replay.error.message}</p>}
        {!done && replays.isFinished && <p role="alert" className="px-4 pb-3 text-xs text-zinc-400">You have reached today. Close the trade or skip it to see the result.</p>}
      </div></section>

      <aside className="replay-side">
        {done ? <Verdict trade={trade} done={done} onNext={onNext} onClose={onClose} /> : session ? (
          <section className="panel" aria-label="Trade"><div className="space-y-4">
            {!position && !pane.draft && (
              <div className="space-y-1">
                <h3 className="text-[13px] font-semibold text-zinc-100">What do you do now?</h3>
                <p className="text-xs text-zinc-400">You opened one of your losing trades at this moment. Trade it your way, play on and wait, or skip it. The date and your old trade show up afterwards.</p>
              </div>
            )}
            {isOff && !position && <p className="text-xs text-amber-400">The price of your old trade doesn't fit this moment. Check its pair, date and time in the log. Times are in UTC.</p>}
            <TradeTicket
              price={pane.price} digits={digits} draft={pane.draft} position={position} plan={plan} seconds={view} onSavePlan={() => {}}
              onDraft={pane.setDraft} onPick={pick} onPlace={pane.place} onMoveLevels={pane.moveLevels} onClose={replay.closeTrade}
            />
            {!position && !pane.draft && <button type="button" onClick={skip} className="replay-button w-full">Skip this trade</button>}
          </div></section>
        ) : onNext && problem && <button type="button" onClick={onNext} className="replay-button">Next loss <ArrowRight className="w-4 h-4" /></button>}
        {score}
      </aside>
      {session && <IndicatorDialogs tools={tools} pair={trade.pair} candles={candles} seconds={view} digits={digits} {...app} />}
    </div>
  );
};

const Verdict: React.FC<{ trade: LiveTrade; done: Done; onNext?: () => void; onClose: () => void }> = ({ trade, done, onNext, onClose }) => {
  const was = trade.rMultiple;
  const difference = was === undefined ? null : (done.r ?? 0) - was;
  const isSame = difference !== null && Math.abs(difference) < 0.05;
  const title = done.r === null ? 'You skipped it' : difference === null || isSame ? 'About the same result' : difference > 0 ? 'You managed it better' : 'It went worse this time';
  return (
    <section className="panel" aria-label="Result"><div className="space-y-4">
      <div role="status">
        <h3 className="text-[15px] font-semibold text-zinc-100">{title}</h3>
        {difference !== null && !isSame && <p className="text-xs text-zinc-400">{difference > 0 ? (done.r === null ? 'That saves you' : 'That is better by') : 'That is worse by'} {Math.abs(difference).toFixed(2)}R.</p>}
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs text-zinc-400">
        {[
          { name: 'Then', r: was, what: trade.direction === 'long' ? 'Bought' : 'Sold' },
          { name: 'Now', r: done.r ?? undefined, what: done.r === null ? 'Skipped' : done.direction === 'long' ? 'Bought' : 'Sold' },
        ].map(({ name, r, what }) => (
          <div key={name} className="rounded-lg border border-zinc-800 p-3">
            <dt>{name}</dt>
            <dd><strong className={`figure block text-xl font-semibold ${toneOf(r ?? 0)}`}>{r === undefined ? (name === 'Now' ? '0R' : 'No R') : signedR(r)}</strong>{what}</dd>
          </div>
        ))}
      </dl>
      {trade.notes.trim() && <div className="space-y-1 text-xs"><p className="text-zinc-500">Your note from then</p><p translate="no" className="max-h-40 overflow-y-auto whitespace-pre-wrap text-zinc-300">{trade.notes}</p></div>}
      <div className="grid gap-2">
        {onNext && <button type="button" autoFocus onClick={onNext} className="replay-button is-strong w-full">Next loss <ArrowRight className="w-4 h-4" /></button>}
        <button type="button" autoFocus={!onNext} onClick={onClose} className={`replay-button w-full ${onNext ? '' : 'is-strong'}`}>{onNext ? 'Stop here' : 'Done'}</button>
      </div>
    </div></section>
  );
};
