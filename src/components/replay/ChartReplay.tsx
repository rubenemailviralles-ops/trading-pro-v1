import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Maximize2, Minimize2, Pause, Play, SkipForward, Trash2, X } from 'lucide-react';
import { hasLargeStorage } from '../../storage';
import { readSnapshotSwitch } from '../../snapshots';
import { BacktestTrade, LiveTrade, TradingSystem } from '../../types';
import { averageRange, checkLevels, DEFAULT_PLAN, Direction, Exit, ExitPlan, groupCandles, trailAfterMove, trailWithout } from '../../replay/engine';
import { TIMEFRAMES } from '../../replay/markets';
import { readExitPlans, saveExitPlans } from '../../replay/exitPlans';
import { useChartLook } from '../../replay/chartLook';
import { offsetText, zonedText } from '../../replay/timezone';
import { useDrawings } from '../../replay/useDrawings';
import { useReplay } from '../../replay/useReplay';
import { closeToast } from '../../toasts';
import { addNote, NotesNeeded, replayNotesNeeded } from '../NotesNeeded';
import { signedR, toneOf } from '../shell/Today';
import { draftLevels, positionLevels } from './levels';
import { ChartFooter } from './ChartFooter';
import { DrawButton, DrawingBar, DrawingLayer, DrawnTrade, useDrawingKeys } from './DrawingLayer';
import { IndicatorButtons, IndicatorChips, IndicatorDialogs, useIndicatorTools } from './IndicatorTools';
import { ChartMarker, Level, LevelName, ReplayChart } from './ReplayChart';
import { ReplayStart } from './ReplayStart';
import { Draft, TradeTicket } from './TradeTicket';

const ReplayCamera = lazy(() => import('./SnapshotCamera').then(m => ({ default: m.ReplayCamera })));

const SPEEDS = [1, 2, 5, 10];
const PICTURE_CANDLES = 1500; // enough for the indicators

interface ChartReplayProps {
  systems: TradingSystem[];
  activeSystemId: string;
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onLogTrade: (systemId: string, trade: BacktestTrade) => void;
  onUpdateTrade: (systemId: string, tradeId: string, change: (trade: BacktestTrade) => BacktestTrade) => void;
  onRemoveTrade: (systemId: string, tradeId: string) => void;
}

/** A practice trade as the camera reads it. */
const asLiveTrade = ({ trade, stop, target }: { trade: BacktestTrade; stop: number; target: number | null }): LiveTrade => ({
  id: trade.id, systemId: '', tradeNumber: 0, pair: trade.pair!, direction: trade.direction!, entryPrice: Number(trade.entryPrice), stopLoss: Number(trade.stopLoss), takeProfit: target ?? undefined,
  exitPrice: Number(trade.exitPrice), status: trade.outcome === 'win' ? 'won' : trade.outcome === 'loss' ? 'lost' : 'breakeven', rMultiple: Number(trade.rMultiple), notes: '',
  date: trade.date!, time: trade.time, chart: { stop, since: 0 },
});

const formatMoment = (seconds: number, zone: string) => zonedText(seconds, zone, {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export const ChartReplay: React.FC<ChartReplayProps> = ({ systems, activeSystemId, isLight, winColor, lossColor, onLogTrade, onUpdateTrade, onRemoveTrade }) => {
  // Finished trades that still need a picture, one at a time
  const [toPicture, setToPicture] = useState<{ systemId: string; trade: BacktestTrade; exit: Exit; stop: number; target: number | null }[]>([]);
  const replay = useReplay((systemId, trade, position, exit) => {
    onLogTrade(systemId, trade);
    if (readSnapshotSwitch() && hasLargeStorage()) setToPicture(list => [...list, { systemId, trade, exit, stop: position.stop, target: position.target }]);
  });
  const { session, isPlaying, setIsPlaying, speed, setSpeed, step, error, loadMore } = replay;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [isFocused, setIsFocused] = useState(false);

  const tools = useIndicatorTools(() => setIsPlaying(false));
  const { indicators, recipes, isDialogOpen, markFailed } = tools;

  const market = session?.market;
  const seconds = session?.timeframe.seconds ?? 0;
  const view = session?.view.timeframe.seconds ?? 0;
  const { timezone } = useChartLook();
  const candles = useMemo(() => {
    const shown = session?.candles.slice(0, session.shown) ?? [];
    if (!session || view <= seconds) return shown;
    return [...session.view.older, ...groupCandles(shown.filter(c => c.time >= session.view.from), view)];
  }, [session?.candles, session?.shown, session?.view, view, seconds]);

  const drawings = useDrawings({ place: 'replay', marketId: market?.id ?? '', pair: market?.pair ?? '', candles, timezone, isIntraday: view < 86400 });
  useDrawingKeys(drawings, isDialogOpen);

  const trades = useMemo(() => {
    if (!session) return [];
    const log = systems.find(s => s.id === session.systemId)?.backtests ?? [];
    return session.tradeIds.flatMap(id => log.find(t => t.id === id) ?? []);
  }, [systems, session?.systemId, session?.tradeIds]);

  const price = session ? session.candles[session.shown - 1].close : 0;
  const digits = market?.digits ?? 2;
  const position = session?.position ?? null;

  const [plans, setPlans] = useState(readExitPlans);
  const plan = plans[session?.systemId ?? ''] ?? DEFAULT_PLAN;
  const savePlan = (next: ExitPlan) => {
    if (!session) return;
    const all = { ...plans, [session.systemId]: next };
    setPlans(all);
    saveExitPlans(all);
  };

  const pick = useCallback((direction: Direction) => {
    if (!session || session.position) return;
    setIsPlaying(false);
    const revealed = session.candles.slice(0, session.shown);
    const entry = revealed[revealed.length - 1].close;
    const side = direction === 'long' ? 1 : -1;
    const risk = Math.max(averageRange(revealed) * 1.5, 2 / 10 ** digits);
    setDraft({ direction, stop: (entry - side * risk).toFixed(digits), target: plan.targetR === null ? '' : (entry + side * risk * plan.targetR).toFixed(digits), trailR: plan.targetR === null ? trailWithout(null, plan) : plan.trailR });
  }, [session, digits, plan, setIsPlaying]);

  /** A long or short position drawn on the chart becomes the trade. It is entered at the current price. */
  const takeDrawnTrade = ({ direction, stop, target }: DrawnTrade) => {
    setIsPlaying(false);
    setDraft({ direction, stop: stop.toFixed(digits), target: target.toFixed(digits), trailR: null });
    drawings.setTool(null);
  };

  const place = () => {
    if (!draft) return;
    replay.openTrade(draft.direction, parseFloat(draft.stop), draft.target.trim() === '' ? null : parseFloat(draft.target), draft.trailR);
    setDraft(null);
  };

  const levels = useMemo((): Level[] => {
    if (position) return positionLevels(position);
    return draft ? draftLevels(draft, price) : [];
  }, [position, draft, price]);

  const moveLevel = (name: LevelName, value: number) => {
    if (position) {
      const next = { stop: position.stop, target: position.target, [name]: value };
      if (checkLevels(position.direction, price, next.stop, next.target) === null) {
        replay.moveLevels({ [name]: value, ...(name === 'stop' ? { trailR: trailAfterMove(position, price, value) } : {}) });
      }
    } else {
      setDraft(current => current && { ...current, [name]: value.toFixed(digits) });
    }
  };

  const removeLevel = (name: LevelName) => {
    if (name !== 'target') return;
    if (position) replay.moveLevels({ target: null, trailR: trailWithout(position.trailR, plan) });
    else setDraft(current => current && { ...current, target: '', trailR: trailWithout(current.trailR, plan) });
  };

  const markers = useMemo((): ChartMarker[] => {
    // Trades happen as a candle closes, so they belong to the candle before that moment
    const candleOf = (moment: number) => Math.floor((moment - seconds) / view) * view;
    const list = trades.flatMap((t): ChartMarker[] => {
      if (!t.date || !t.time || !t.direction) return [];
      const opened = Date.parse(`${t.date}T${t.time}:00Z`) / 1000;
      return [
        { time: candleOf(opened), direction: t.direction, text: '' },
        { time: candleOf(opened + Number(t.duration || 0) * 60), direction: t.direction, text: signedR(Number(t.rMultiple)), isExit: true },
      ];
    });
    if (position) list.push({ time: candleOf(position.openedAt), direction: position.direction, text: '' });
    return list;
  }, [trades, position?.openedAt, position?.direction, seconds, view]);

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
      else if (e.key === 'Escape' && !drawings.isBusy) setIsFocused(false);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session !== null, isDialogOpen, drawings.isBusy, pick, step, setIsPlaying]);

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

  if (!session || !market) return <><ReplayStart replay={replay} systems={systems} activeSystemId={activeSystemId} />{notesFor(activeSystemId)}</>;

  const picture = toPicture[0];
  const lastCandle = session.candles[session.shown - 1];
  const isFinished = session.isAtEnd && session.shown >= session.candles.length;
  const totalR = trades.reduce((sum, t) => sum + Number(t.rMultiple || 0), 0);
  const wins = trades.filter(t => t.outcome === 'win').length;
  const system = systems.find(s => s.id === session.systemId);

  return (
    <div className={`replay-session ${isFocused ? 'is-focused fixed inset-0 z-50' : ''}`}>
      <section className="panel replay-main" aria-label="Replay chart">
        <div className="replay-layout">
          <header className="replay-toolbar">
            <button type="button" onClick={() => { setDraft(null); setIsFocused(false); replay.leave(); }} className="replay-icon" title="Choose another market or day" aria-label="Choose another market or day"><X className="w-4 h-4" /></button>
            <div className="mr-auto min-w-0 flex-1">
              <h2 className="text-[15px] font-semibold leading-tight text-zinc-100">{market.pair}</h2>
              <p className="text-xs tabular-nums text-zinc-500 sm:truncate">{formatMoment(lastCandle.time + seconds, timezone)} {offsetText(timezone, lastCandle.time)}</p>
            </div>
            <div className="replay-segment is-compact replay-views" role="group" aria-label="Candle size">
              {TIMEFRAMES.map(t => <button key={t.id} type="button" disabled={replay.isLoading} aria-pressed={view === t.seconds} onClick={() => void replay.changeTimeframe(t)}>{t.label}</button>)}
            </div>
            <DrawButton drawings={drawings} />
            <IndicatorButtons tools={tools} />
            <button type="button" onClick={() => setIsFocused(!isFocused)} className="replay-icon" aria-label={isFocused ? 'Leave full screen' : 'Full screen'} title={isFocused ? 'Leave full screen (Esc)' : 'Full screen'}>
              {isFocused ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </header>

          <IndicatorChips tools={tools} />

          <div className={`replay-canvas ${replay.isLoading ? 'is-loading' : ''}`}>
            {drawings.prefs.isBarShown && <DrawingBar drawings={drawings} />}
            <div className="replay-stage">
            <ReplayChart
              viewKey={`${market.id}-${view}-${session.run}`} onReady={drawings.attach}
              candles={candles} digits={digits} seconds={view} pair={market.pair} levels={levels} markers={markers} indicators={indicators} recipes={recipes}
              isLight={isLight} winColor={winColor} lossColor={lossColor} onMoveLevel={moveLevel} onRemoveLevel={removeLevel} onIndicatorFailed={markFailed}
            />
            <DrawingLayer drawings={drawings} digits={digits} onTrade={position ? undefined : takeDrawnTrade} />
            </div>
          </div>
          <ChartFooter drawings={drawings} pair={market.pair} />

          <div className="replay-transport">
            <button type="button" onClick={() => setIsPlaying(!isPlaying)} disabled={isFinished} className="replay-play" aria-label={isPlaying ? 'Pause' : 'Play'} title={`${isPlaying ? 'Pause' : 'Play'} (Space)`}>
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 translate-x-px" />}
            </button>
            <button type="button" onClick={() => { setIsPlaying(false); step(); }} disabled={isFinished} className="replay-button" title="Next candle (right arrow)"><SkipForward className="w-4 h-4" /> Next<span className="hidden sm:inline -ml-1">candle</span></button>
            <div className="replay-segment is-compact ml-auto" role="group" aria-label="Speed">
              {SPEEDS.map(s => <button key={s} type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)} title={`${s} candle${s > 1 ? 's' : ''} a second`}>{s}×</button>)}
            </div>
          </div>
          {(error || isFinished) && (
            <p role="alert" className="px-4 pb-3 text-xs text-rose-400">
              {error ? <>{error.message} <button type="button" onClick={() => void loadMore()} className="underline cursor-pointer">Try again</button></> : 'You have reached today. There are no more candles to replay.'}
            </p>
          )}
        </div>
      </section>

      <aside className="replay-side">
        {notesFor(session.systemId)}
        <section className="panel" aria-label="Trade">
          <TradeTicket
            price={price} digits={digits} draft={draft} position={position} plan={plan} systemName={system?.name} onSavePlan={savePlan}
            onDraft={setDraft} onPick={pick} onPlace={place} onMoveLevels={replay.moveLevels} onClose={replay.closeTrade}
          />
        </section>

        <section className="panel" aria-label="This session">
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
                    <span className="mr-auto text-zinc-400">{t.date} {t.time}</span>
                    <span className={`font-semibold ${toneOf(Number(t.rMultiple))}`}>{signedR(Number(t.rMultiple))}</span>
                    <button type="button" aria-label="Delete this practice trade" title="Delete from the log" onClick={() => onRemoveTrade(session.systemId, t.id)} className="replay-delete"><Trash2 className="w-3.5 h-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-zinc-500">{system ? `Finished trades are saved to ${system.name}, tagged Replay.` : 'The system these trades belong to was deleted, so new ones are not saved.'}</p>
          </div>
        </section>

        <p className="replay-credit">
          Prices: {market.source === 'binance'
            ? <a href="https://data.binance.vision" target="_blank" rel="noreferrer">Binance Vision (CC BY-NC-SA 4.0)</a>
            : <a href="https://twelvedata.com" target="_blank" rel="noreferrer">Data provided by Twelve Data</a>}.
          If a candle touches both your stop and target, the stop counts.
        </p>
      </aside>

      {picture && (
        <Suspense fallback={null}>
          <ReplayCamera
            key={picture.trade.id} trade={asLiveTrade(picture)} at={picture.exit.time} market={market} timeframe={session.view.timeframe} step={seconds}
            candles={candles.slice(-PICTURE_CANDLES)} isLight={isLight} winColor={winColor} lossColor={lossColor}
            onPicture={image => {
              if (image) onUpdateTrade(picture.systemId, picture.trade.id, t => ({ ...t, snapshots: { close: { image, at: picture.exit.time } } }));
              setToPicture(list => list.filter(p => p !== picture));
            }}
          />
        </Suspense>
      )}
      <IndicatorDialogs tools={tools} candles={candles} digits={digits} seconds={view} pair={market.pair} isLight={isLight} winColor={winColor} lossColor={lossColor} />
    </div>
  );
};
