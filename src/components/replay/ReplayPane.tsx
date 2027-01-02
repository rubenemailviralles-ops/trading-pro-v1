import React, { lazy, memo, Suspense, useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { BacktestTrade, LiveTrade } from '../../types';
import { FullScreen } from '../../hooks/useFullScreen';
import { useCompareChoice, usePastCandles } from '../../replay/compare';
import { averageRange, checkLevels, momentsOf, Direction, Exit, ExitPlan, Position, movesAfterMove, rMultiple } from '../../replay/engine';
import { Example, linesAt } from '../../replay/examples';
import { indicatorsSettingOf } from '../../replay/indicators';
import { findTimeframe, Market, timeframesOf } from '../../replay/markets';
import { Moves, movesWithout, NO_MOVES, planMoves } from '../../replay/trails';
import { useDrawings } from '../../replay/useDrawings';
import { candlesOn, type Replay } from '../../replay/useReplay';
import type { Slot } from '../../replay/useReplays';
import { signedR, toneOf } from '../shell/Today';
import { ChartLink } from './chartLink';
import { DrawingLayer, DrawnTrade, useDrawingKeys } from './DrawingLayer';
import { IndicatorChips, MainTools, Tools, useIndicatorTools } from './IndicatorTools';
import { draftLevels, positionLevels } from './levels';
import { MarketPicker } from './MarketPicker';
import { ChartMarker, Level, LevelName, ReplayChart } from './ReplayChart';
import { Picking } from './rewind';
import { Draft } from './TradeTicket';

const ReplayCamera = lazy(() => import('./SnapshotCamera').then(m => ({ default: m.ReplayCamera })));

const PICTURE_CANDLES = 1500; // enough for the indicators
const NO_MARKET: Market | null = null;

/** A finished trade that still needs a picture */
export interface Picture { systemId: string; trade: BacktestTrade; exit: Exit; stop: number; target: number | null }

/** A practice trade as the camera reads it. */
const asLiveTrade = ({ trade, stop, target }: Picture): LiveTrade => ({
  id: trade.id, systemId: '', tradeNumber: 0, pair: trade.pair!, direction: trade.direction!, entryPrice: Number(trade.entryPrice), stopLoss: Number(trade.stopLoss), takeProfit: target ?? undefined,
  exitPrice: Number(trade.exitPrice), status: trade.outcome === 'win' ? 'won' : trade.outcome === 'loss' ? 'lost' : 'breakeven', rMultiple: Number(trade.rMultiple), notes: '',
  date: trade.date!, time: trade.time, chart: { stop, since: 0 },
});

/** What was on the chart when the open trade was placed, and where its stop was put since */
export type Opening = Pick<Example, 'indicators' | 'lines' | 'moves'>;

interface PaneOptions {
  slot: Slot;
  replay: Replay;
  /** The moment that all charts have reached */
  clock: number;
  setIsPlaying: (isPlaying: boolean) => void;
  tools: Tools;
  timezone: string;
  /** Keys go to the chart that the user works on */
  isSelected: boolean;
  plan: ExitPlan;
  /** The finished trades of this replay, from all charts */
  trades: BacktestTrade[];
  opening: React.RefObject<Opening | null>;
  isLesson: boolean;
}

/** One chart of the replay: what it shows, and the trade on it. */
export const useReplayPane = ({ slot, replay, clock, setIsPlaying, tools, timezone, isSelected, plan, trades, opening, isLesson }: PaneOptions) => {
  const { session } = replay;
  const [draft, setDraft] = useState<Draft | null>(null);
  const market = session?.market ?? NO_MARKET;
  const seconds = session?.timeframe.seconds ?? 0;
  const view = session?.view.timeframe.seconds ?? 0;
  const digits = market?.digits ?? 2;

  const candles = useMemo(() => {
    const shown = session?.candles.slice(0, session.shown) ?? [];
    return session ? candlesOn(session, shown) : shown;
  }, [session?.candles, session?.shown, session?.view, view, seconds]);
  const price = session ? session.candles[session.shown - 1].close : 0;
  const position = session?.position ?? null;

  const drawings = useDrawings({ place: 'replay', marketId: market?.id ?? '', pair: market?.pair ?? '', candles, timezone, isIntraday: view < 86400 });
  useDrawingKeys(drawings, tools.isDialogOpen || !isSelected || !session);
  const onChart = (time: number) => ({ indicators: tools.shown.map(({ id, inputs }) => ({ id, inputs })), lines: linesAt(drawings.all(), time) });

  const choice = useCompareChoice(slot === 0 ? 'replay' : `replay-${slot + 1}`, market?.id);
  const compared = usePastCandles(session && !isLesson ? choice.market : null, session?.view.timeframe ?? findTimeframe('15m'), candles[0]?.time ?? 0, clock);

  const pick = useCallback((direction: Direction) => {
    if (!session || session.position) return;
    setIsPlaying(false);
    const revealed = session.candles.slice(0, session.shown);
    const entry = revealed[revealed.length - 1].close;
    const side = direction === 'long' ? 1 : -1;
    const risk = Math.max(averageRange(revealed) * 1.5, 2 / 10 ** digits);
    setDraft({ direction, stop: (entry - side * risk).toFixed(digits), target: plan.targetR === null ? '' : (entry + side * risk * plan.targetR).toFixed(digits), ...planMoves(plan, view) });
  }, [session, digits, plan, view, setIsPlaying]);

  /** A long or short position drawn on the chart becomes the trade. It is entered at the current price. */
  const takeDrawnTrade = ({ direction, stop, target }: DrawnTrade) => {
    setIsPlaying(false);
    setDraft({ direction, stop: stop.toFixed(digits), target: target === null ? '' : target.toFixed(digits), ...(target === null ? planMoves(plan, view) : NO_MOVES) });
    drawings.setTool(null);
  };

  const place = () => {
    if (!draft || !session) return;
    if (isLesson) opening.current = { ...onChart(session.candles[session.shown - 1].time), moves: [] };
    replay.openTrade(draft.direction, parseFloat(draft.stop), draft.target.trim() === '' ? null : parseFloat(draft.target), draft);
    setDraft(null);
  };

  const levels = useMemo((): Level[] => {
    if (position) return positionLevels(position);
    return draft ? draftLevels(draft, price) : [];
  }, [position, draft, price]);

  const moveLevels = (next: Partial<Pick<Position, 'stop' | 'target'> & Moves>) => {
    // A drag passes many prices on the way to the one that counts
    if (opening.current && next.stop !== undefined) opening.current.moves = [...opening.current.moves.filter(m => m.price !== price), { stop: next.stop, price }];
    replay.moveLevels(next);
  };
  const moveLevel = (name: LevelName, value: number) => {
    if (position) {
      const next = { stop: position.stop, target: position.target, [name]: value };
      if (checkLevels(position.direction, price, next.stop, next.target) === null) {
        moveLevels({ [name]: value, ...(name === 'stop' ? movesAfterMove(position, price, value) : {}) });
      }
    } else {
      setDraft(current => current && { ...current, [name]: value.toFixed(digits) });
    }
  };
  const removeLevel = (name: LevelName) => {
    if (name !== 'target') return;
    if (position) replay.moveLevels({ target: null, ...movesWithout(position, plan, view) });
    else setDraft(current => current && { ...current, target: '', ...movesWithout(current, plan, view) });
  };

  const markers = useMemo((): ChartMarker[] => {
    if (!market) return [];
    // Trades happen as a candle closes, so they belong to the candle before that moment
    const candleOf = (moment: number) => Math.floor((moment - seconds) / view) * view;
    const list = trades.flatMap((t): ChartMarker[] => {
      if (!t.date || !t.time || !t.direction || t.pair !== market.pair) return [];
      const [opened, closed] = momentsOf(t);
      return [
        { time: candleOf(opened), direction: t.direction, text: '' },
        { time: candleOf(closed), direction: t.direction, text: signedR(Number(t.rMultiple)), isExit: true },
      ];
    });
    if (position) list.push({ time: candleOf(position.openedAt), direction: position.direction, text: '' });
    return list;
  }, [trades, market, position?.openedAt, position?.direction, seconds, view]);

  return {
    slot, replay, session, market, candles, seconds, view, digits, price, position, draft, setDraft, drawings, tools, levels, markers, pick, place, moveLevels, moveLevel, removeLevel, takeDrawnTrade, onChart,
    compare: choice, compared,
  };
};
export type Pane = ReturnType<typeof useReplayPane>;

/** Gives what a chart beside the first one holds, and null once the chart is taken away. */
type Publish = (slot: Slot, pane: Pane | null) => void;
/**
 * Keeps one chart beside the first. React only lets a part of the page hold a fixed number of states, so each of these
 * charts is a part of its own, which hands over its pane before the screen is drawn. It draws nothing itself.
 */
export const PaneKeeper: React.FC<Omit<PaneOptions, 'tools'> & { main: MainTools; onOpenMaker: () => void; publish: Publish }> = memo(({ main, onOpenMaker, publish, ...options }: Omit<PaneOptions, 'tools'> & { main: MainTools; onOpenMaker: () => void; publish: Publish }) => {
  const { slot } = options;
  const pane = useReplayPane({ ...options, tools: useIndicatorTools(onOpenMaker, main, slot) });
  useLayoutEffect(() => publish(slot, pane));
  useLayoutEffect(() => () => publish(slot, null), [publish, slot]);
  return null;
});

interface PaneChartProps {
  pane: Pane;
  isPlaying: boolean;
  isLight: boolean;
  winColor: string;
  lossColor: string;
  full?: FullScreen;
  link: ChartLink;
  picking?: Picking & { clock: number };
  /** In the middle of a chart without prices: that they are loading, or what went wrong */
  children?: React.ReactNode;
}

/** The chart itself, with its drawings. */
export const PaneChart: React.FC<PaneChartProps> = ({ pane, isPlaying, isLight, winColor, lossColor, full, link, picking, children }) => {
  const { session, market, candles, digits, view, levels, markers, tools, drawings, position, compare, compared } = pane;
  const playing = useMemo(() => ({ isPlaying }), [isPlaying]);
  if (!session || !market) return <div className="replay-stage grid place-items-center p-4 text-center">{children}</div>;
  return (
    <div className="replay-stage">
      <ReplayChart
        viewKey={`${market.id}-${view}-${session.run}`} onReady={drawings.attach}
        candles={candles} digits={digits} seconds={view} pair={market.pair} levels={levels} markers={markers} indicators={tools.shown} recipes={tools.recipes} drawings={drawings.chart?.drawings}
        isLight={isLight} winColor={winColor} lossColor={lossColor} onMoveLevel={pane.moveLevel} onRemoveLevel={pane.removeLevel} onIndicatorFailed={tools.markFailed}
        replay={playing} legend={which => <IndicatorChips tools={tools} {...which} />} full={full} link={link} picking={picking}
        compare={compare.market ? { pair: compare.market.pair, candles: compared.candles, onRemove: () => compare.choose(null) } : undefined}
      />
      <DrawingLayer drawings={drawings} digits={digits} onTrade={position ? undefined : pane.takeDrawnTrade} />
    </div>
  );
};

interface PaneHeaderProps {
  pane: Pane;
  market: Market;
  viewId: string;
  number: number;
  isLoading: boolean;
  onMarket: (id: string) => void;
  onTimeframe: (id: string) => void;
  onClose?: () => void;
}

/** Above each of several charts: its market and candle size, and how its trade is doing. */
export const PaneHeader: React.FC<PaneHeaderProps> = ({ pane: { position, price }, market, viewId, number, isLoading, onMarket, onTimeframe, onClose }) => {
  const r = position && rMultiple(position, price);
  return (
    <header className="pane-header">
      <MarketPicker market={market} onPick={onMarket} />
      <select aria-label={`Candle size of chart ${number}`} value={viewId} disabled={isLoading} onChange={e => onTimeframe(e.target.value)} className="pane-size">
        {timeframesOf(market).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
      {r !== null && <span className={`figure ml-auto text-[13px] font-semibold ${toneOf(r)}`}>{signedR(r)}</span>}
      {onClose && <button type="button" onClick={onClose} className={`replay-icon ${r === null ? 'ml-auto' : ''}`} aria-label="Take this chart away" title="Take this chart away"><X className="w-4 h-4" /></button>}
    </header>
  );
};

/** Takes the pictures of finished trades on this chart, one at a time and out of sight. */
export const PaneCamera: React.FC<{ pane: Pane; picture: Picture; isLight: boolean; winColor: string; lossColor: string; onPicture: (image: string | null) => void }> = ({ pane: { slot, market, session, candles, seconds }, picture, ...rest }) => {
  if (!market || !session) return null;
  return (
    <Suspense fallback={null}>
      <ReplayCamera
        key={picture.trade.id} trade={asLiveTrade(picture)} at={picture.exit.time} market={market} timeframe={session.view.timeframe} step={seconds}
        candles={candles.slice(-PICTURE_CANDLES)} indicatorsSetting={indicatorsSettingOf(slot)} {...rest}
      />
    </Suspense>
  );
};

