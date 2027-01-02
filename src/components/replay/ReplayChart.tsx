import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AreaSeries, AutoscaleInfo, BarSeries, CandlestickSeries, ColorType, createChartEx, DeepPartial, TimeScaleOptions, createSeriesMarkers, CrosshairMode, HistogramSeries, IChartApi, ISeriesApi,
  ISeriesMarkersPluginApi, LineSeries, LineStyle, MismatchDirection, PriceScaleMode, SeriesMarker, UTCTimestamp,
} from 'lightweight-charts';
import { X } from 'lucide-react';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { IndicatorRenderer } from 'lightweight-charts-indicators/render';
import type { Bar } from 'oakscriptjs';
import { Candle, Direction } from '../../replay/engine';
import { ChartType, heikinAshi, isLightColor, LineLook, resolveLook, useChartLook } from '../../replay/chartLook';
import { offsetText, zonedFormats, zonedScale, zonedText } from '../../replay/timezone';
import { ActiveIndicator, findIndicator, findRecipe } from '../../replay/indicators';
import { NewsEvent } from '../../news/types';
import { nameOf } from '../../news/news';
import { calculateRecipe, drawnForRecipe, drawsOnPrice, Recipe, RecipeDrawing } from '../../replay/recipe';
import { NewsMark, NewsMarks, placeNews } from './newsMarks';
import { FullScreen } from '../../hooks/useFullScreen';
import { useTimeLeft } from '../../candleClock';
import { ChartControls } from './ChartControls';
import { ChartLink, LinkedPoint } from './chartLink';
import { endOf, listenForPick, placeCut, placeOfMoment, Picking } from './rewind';
import { closesBeside, lastUpTo } from '../../replay/compare';
import { ChartMoves, freeMoves, samePlace, Span, spanBack, START_PLACE } from './chartMoves';

export type LevelName = 'stop' | 'target';

export interface Level {
  name: LevelName | 'entry';
  price: number;
  label: string;
  isDraggable: boolean;
  canRemove?: boolean;
}

export interface ChartMarker {
  time: number;
  direction: Direction;
  text: string;
  isExit?: boolean;
}

interface ReplayChartProps {
  /** Changes when the chart shows something else, such as another market or timeframe */
  viewKey: string;
  candles: Candle[];
  digits: number;
  seconds: number;
  pair: string;
  levels: Level[];
  markers: ChartMarker[];
  indicators: ActiveIndicator[];
  /** The user's own indicators, which "indicators" can name */
  recipes: Recipe[];
  /** The saved drawings on this chart, which signals can use */
  drawings?: unknown[];
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onMoveLevel: (name: LevelName, price: number) => void;
  onRemoveLevel?: (name: LevelName) => void;
  onIndicatorFailed: (key: string, failed: boolean) => void;
  onRecipeDrawn?: (drawing: RecipeDrawing) => void;
  /** Called with each new chart, for the drawings. What it returns is called before the chart goes. */
  onReady?: (chart: IChartApi, series: ISeriesApi<any>) => () => void;
  /** Big economic events, drawn as upright lines. Coming ones are drawn ahead of the candles. */
  news?: NewsEvent[];
  /** The last candle is still forming */
  isLive?: boolean;
  /** In a replay new candles appear where the user put the newest one, and bring it back when it was out of view */
  replay?: { isPlaying: boolean };
  /** While the user picks the candle to go back to, and the moment that the replay has reached */
  picking?: Picking & { clock: number };
  /** Names of indicators, laid over the part of the chart that they are drawn in: one with its own part, or all others */
  legend?: (which: { only: string } | { except: string[] }) => React.ReactNode;
  full?: FullScreen;
  /** Another market drawn as a line, from the same price on at the left edge so that the two can be compared */
  compare?: Comparison;
  /** Shows the moment under the pointer on the other chart too */
  link?: ChartLink;
  /** Keeps to weekdays and hours, so that nobody can tell when this was */
  isDateHidden?: boolean;
  /** Asked for when the user nears the oldest candle */
  onNeedOlder?: () => void;
}

export interface Comparison { pair: string; candles: Candle[]; onRemove: () => void }

const COMPARE_COLOR = '#e879f9';
const asPercent = (share: number) => `${share >= 0 ? '+' : ''}${(share * 100).toFixed(2)}%`;

const NO_NEWS: NewsEvent[] = [];
const NO_DRAWINGS: unknown[] = [];
const OLDER_WITHIN = 40; // candles from the oldest one
const VALUES_SHOWN = 4;
const asBar = (c: Candle): Bar => ({ ...c, time: c.time as Bar['time'] });
const asPoint = (c: Candle) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close });
const asValue = (c: Candle) => ({ time: c.time as UTCTimestamp, value: c.close });
/** The chart is made for one kind of series, so another kind needs a new chart */
const seriesKind = (type: ChartType) => (type === 'line' || type === 'area' || type === 'bars' ? type : 'candles');
const SERIES = { candles: CandlestickSeries, bars: BarSeries, line: LineSeries, area: AreaSeries };
const LINE_STYLES: Record<LineLook, LineStyle> = { dashed: LineStyle.Dashed, dotted: LineStyle.Dotted, solid: LineStyle.Solid };

const formatVolume = (v: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
const chartTimeframe = (seconds: number) => (seconds >= 86400 ? '1D' : String(seconds / 60));

/** The place of a candle in the list, or -1. */
export const indexOfTime = (candles: Candle[], time: number): number => {
  let [low, high] = [0, candles.length - 1];
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (candles[middle].time === time) return middle;
    if (candles[middle].time < time) low = middle + 1; else high = middle - 1;
  }
  return -1;
};

interface PricesProps { candles: Candle[]; digits: number; up: string; down: string; listen: React.RefObject<((time: number | null) => void) | null> }

/** The prices of the candle under the pointer. On its own, so that moving the pointer does not draw the whole chart again. */
const Prices: React.FC<PricesProps> = ({ candles, digits, up, down, listen }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  useEffect(() => {
    listen.current = setHovered;
    return () => { listen.current = null; };
  }, [listen]);
  const shown = (hovered !== null && candles[indexOfTime(candles, hovered)]) || candles[candles.length - 1];
  const change = ((shown.close - shown.open) / shown.open) * 100;
  const tone = change >= 0 ? up : down;
  return (
    <>
      {([['O', shown.open], ['H', shown.high], ['L', shown.low], ['C', shown.close]] as const).map(([name, price]) => (
        <span key={name}>{name} <span style={{ color: tone }}>{price.toFixed(digits)}</span></span>
      ))}
      <span className="hidden sm:inline" style={{ color: tone }}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span>
      {shown.volume > 0 && <span className="hidden sm:inline">Vol {formatVolume(shown.volume)}</span>}
    </>
  );
};

/** A table of an indicator stays empty where there are too few candles to say anything, instead of showing NaN. */
const withoutGaps = <T extends { tables?: { cells: { text: string }[] }[] }>(result: T): T => (result.tables ? {
  ...result, tables: result.tables.map(table => ({ ...table, cells: table.cells.map(cell => (/\bNaN\b/.test(cell.text) ? { ...cell, text: '' } : cell)) })),
} : result);

/** What a chart showed when it went, for the one that takes its place after going back in time */
interface Kept { pair: string; seconds: number; first: number; newest: number; span: Span }
/** Time left until the forming candle closes, below the last price on the price scale. The chart puts it in its place. */
const Countdown: React.FC<{ candle: Candle; seconds: number; fontSize: number; place: React.RefObject<HTMLSpanElement | null> }> = ({ candle, seconds, fontSize, place }) => {
  const left = useTimeLeft(candle.time, seconds);
  return left === null ? null : <span ref={place} className="price-countdown" style={{ fontSize }} role="timer" aria-label={`This candle closes in ${left}`}>{left}</span>;
};

export const ReplayChart: React.FC<ReplayChartProps> = props => {
  const { type, timezone } = useChartLook();
  // Other candles get a new chart too: indicators follow a moment later, and until then their old times would push the candles aside
  const kept = useRef<Kept | null>(null);
  return <ChartOfKind key={`${seriesKind(type)}-${timezone}-${props.viewKey}`} kept={kept} {...props} />;
};

const ChartOfKind: React.FC<ReplayChartProps & { kept: React.RefObject<Kept | null> }> = ({
  kept, picking,
  viewKey, candles, digits, seconds, pair, levels, markers, indicators, recipes, drawings = NO_DRAWINGS, isLight: isLightApp, winColor, lossColor, onMoveLevel, onRemoveLevel, onIndicatorFailed, onRecipeDrawn, onReady, news = NO_NEWS, isLive = false, replay, legend, full, onNeedOlder, compare, link, isDateHidden = false,
}) => {
  const look = useChartLook();
  const kind = seriesKind(look.type);
  const colors = resolveLook(look, { isLight: isLightApp, winColor, lossColor });
  const { isLight } = colors;
  const isBars = kind === 'candles' || kind === 'bars';
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<any> | null>(null);
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markerLayer = useRef<ISeriesMarkersPluginApi<any> | null>(null);
  const renderers = useRef(new Map<string, { id: string; renderer: IndicatorRenderer }>());
  const drawn = useRef<{ viewKey: string; candles: Candle[] }>({ viewKey: '', candles: [] });
  const lineElements = useRef(new Map<string, HTMLDivElement>());
  const levelsRef = useRef(levels);
  levelsRef.current = levels;
  const secondsRef = useRef(seconds);
  secondsRef.current = seconds;
  const hover = useRef<((time: number | null) => void) | null>(null);
  const moves = useRef<ChartMoves | null>(null);
  const [place, setPlace] = useState(START_PLACE);
  const now = useRef({ isLog: look.isLog, isFull: false, candles, digits, onNeedOlder, picking });
  now.current = { isLog: look.isLog, isFull: Boolean(full?.isFull), candles, digits, onNeedOlder, picking };
  const cut = useRef<HTMLDivElement>(null);
  const legendRef = useRef(legend);
  legendRef.current = legend;
  const paneLegends = useRef(new Map<number, HTMLDivElement>());
  const frame = useRef<HTMLDivElement>(null);
  const comparison = useRef<{ line: ISeriesApi<'Line'>; closes: (number | null)[]; from: number } | null>(null);
  const newsLayer = useRef<NewsMarks | null>(null);
  const countdown = useRef<HTMLSpanElement>(null);
  const [pointed, setPointed] = useState<NewsMark | null>(null);

  const digitsOptions = { type: 'price' as const, precision: digits, minMove: 1 / 10 ** digits };

  // The chart itself
  useLayoutEffect(() => {
    const isIntraday = () => secondsRef.current < 86400;
    const { timeFormatter, tickMarkFormatter } = zonedFormats(look.timezone, isIntraday, isDateHidden);
    // The type of createChartEx leaves out the formatter, which the time scale does use
    const timeScale: DeepPartial<TimeScaleOptions> = { tickMarkFormatter, timeVisible: true, secondsVisible: false, rightOffset: 12, barSpacing: 9, minBarSpacing: 0.4, enableConflation: true };
    const created = createChartEx(host.current!, zonedScale(look.timezone, isIntraday), {
      localization: { timeFormatter },
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        fontFamily: '"Inter Variable", ui-sans-serif, system-ui, sans-serif',
        fontSize: 11,
        panes: { enableResize: true },
        // The licence of the library needs the credit in the app's settings while this is off
        attributionLogo: false,
      },
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: timeScale as object,
      // Lets a finger scroll the page past the chart. The moves switch this on while the chart fills the screen.
      handleScroll: { vertTouchDrag: false },
    }) as IChartApi;
    const candleSeries = created.addSeries(SERIES[kind] as typeof CandlestickSeries, {
      priceLineStyle: LineStyle.Dotted,
      // Keeps the stop and target in view along with the candles
      autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
        const info = original();
        if (!info?.priceRange) return info;
        const { minValue, maxValue } = info.priceRange;
        // A mistyped level must not squash the candles
        const room = maxValue - minValue;
        const prices = levelsRef.current.map(l => l.price).filter(p => p > minValue - room && p < maxValue + room);
        return { ...info, priceRange: { minValue: Math.min(minValue, ...prices), maxValue: Math.max(maxValue, ...prices) } };
      },
    });
    const volumeSeries = created.addSeries(HistogramSeries, {
      priceScaleId: '', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false,
    });
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } });
    chart.current = created;
    series.current = candleSeries;
    volume.current = volumeSeries;
    markerLayer.current = createSeriesMarkers(candleSeries, []);
    // Before the drawings, which hold the chart still while one is dragged
    const moving = freeMoves(created, candleSeries, host.current!, { isLog: () => now.current.isLog, isFull: () => now.current.isFull });
    moves.current = moving;
    const release = onReady?.(created, candleSeries);
    const newsMarks = new NewsMarks();
    candleSeries.attachPrimitive(newsMarks);
    newsLayer.current = newsMarks;
    const point = ({ point: at }: { point?: { x: number } }) => setPointed(at ? newsMarks.at(at.x) : null);
    created.subscribeCrosshairMove(param => {
      hover.current?.(typeof param.time === 'number' ? param.time : null);
      showValues(typeof param.time === 'number' && param.logical !== undefined ? param.logical : null);
      showCompared(param.logical ?? null);
      if (param.sourceEvent) tellLink(typeof param.time === 'number' ? param.time : null, param.point?.y);
      if (param.sourceEvent) point(param); // not when prices move under a pointer that rests, or after a finger lifts
    });
    created.subscribeClick(point);
    const stopPicking = listenForPick(created, host.current!, () => now.current.picking, i => endOf(now.current.candles, i, secondsRef.current, now.current.picking!.clock));
    created.timeScale().subscribeVisibleLogicalRangeChange(range => { if (range && range.from < OLDER_WITHIN) now.current.onNeedOlder?.(); });

    const tellLink = (time: number | null, y?: number) => link?.tell(showLinked, { time, price: y === undefined ? null : candleSeries.coordinateToPrice(y), pair });
    const showLinked = ({ time, price, pair: from }: LinkedPoint) => {
      const at = time === null ? -1 : lastUpTo(now.current.candles, time);
      if (at < 0) {
        created.clearCrosshairPosition();
        hover.current?.(null);
        showValues(null);
        showCompared(null);
        return;
      }
      const candle = now.current.candles[at];
      // A price of another market means nothing here
      created.setCrosshairPosition(from === pair && price !== null ? price : candle.close, candle.time as UTCTimestamp, candleSeries);
    };
    const unlink = link?.join(showLinked);
    // The chart reports the last move of the pointer a moment after it has left
    const onLeave = () => requestAnimationFrame(() => { if (!host.current?.matches(':hover')) tellLink(null); });
    host.current!.addEventListener('pointerleave', onLeave);

    // The trade levels are page elements, so they can be dragged. The chart has no event for every
    // change of its price scale, so their position is read on each frame.
    let nextFrame = 0;
    const placeLevels = () => {
      const paneHeight = created.panes()[0]?.getHeight() ?? 0;
      const axisWidth = candleSeries.priceScale().width();
      const at = moving.place();
      setPlace(old => samePlace(old, at));
      placeCompared();
      const cutAt = now.current.picking?.picker.at ?? null;
      placeCut(cut.current, created, cutAt === null ? null : placeOfMoment(now.current.candles, cutAt, secondsRef.current), axisWidth);
      if (countdown.current) {
        const element = countdown.current;
        const shown = candleSeries.lastValueData(true);
        const y = shown.noData === false ? candleSeries.priceToCoordinate(shown.price) : null;
        const isVisible = y !== null && y >= 0 && y <= paneHeight;
        element.style.visibility = isVisible ? 'visible' : 'hidden';
        if (isVisible && shown.noData === false) {
          const half = element.offsetHeight / 2; // the price above it is as high
          element.style.width = `${axisWidth}px`;
          // Above the price where there is no room below it
          element.style.transform = `translateY(${y + half * 3 > paneHeight ? y - half * 3 : y + half}px)`;
          element.style.backgroundColor = shown.color;
          element.style.color = isLightColor(shown.color) ? '#000000' : '#ffffff';
        }
      }
      if (paneLegends.current.size > 0) {
        let top = 0;
        created.panes().forEach((pane, i) => {
          const element = paneLegends.current.get(i);
          const transform = `translateY(${top}px)`;
          if (element && element.style.transform !== transform) element.style.transform = transform;
          top += pane.getHeight() + 1; // and the line between them
        });
      }
      levelsRef.current.forEach(({ name, price }) => {
        const element = lineElements.current.get(name);
        if (!element) return;
        const y = candleSeries.priceToCoordinate(price);
        const isVisible = y !== null && y >= 0 && y <= paneHeight;
        element.style.visibility = isVisible ? 'visible' : 'hidden';
        element.style.right = `${axisWidth}px`;
        if (isVisible) element.style.transform = `translateY(${y}px)`;
      });
      nextFrame = requestAnimationFrame(placeLevels);
    };
    nextFrame = requestAnimationFrame(placeLevels);

    return () => {
      cancelAnimationFrame(nextFrame);
      unlink?.();
      stopPicking();
      const span = moving.span();
      const { candles: own } = now.current;
      if (span) kept.current = { pair, seconds: secondsRef.current, first: own[0].time, newest: own[own.length - 1].time, span };
      release?.();
      moving.release();
      moves.current = null;
      renderers.current.forEach(({ renderer }) => renderer.clear()); // tables are laid out a frame later, when the chart is gone
      renderers.current.clear();
      drawn.current = { viewKey: '', candles: [] };
      created.remove();
      chart.current = null;
      comparison.current = null;
    };
  }, []);

  // Colours
  useLayoutEffect(() => {
    const crossLabel = isLight ? '#334155' : '#303847';
    const crossLine = { color: colors.crosshair, labelBackgroundColor: crossLabel, style: LINE_STYLES[look.crosshairLine] };
    chart.current!.applyOptions({
      layout: { textColor: colors.text, fontSize: look.textSize, panes: { separatorColor: colors.border, separatorHoverColor: `${colors.crosshair}40` } },
      grid: { vertLines: { color: colors.grid, visible: look.gridVertical }, horzLines: { color: colors.grid, visible: look.gridHorizontal } },
      crosshair: { vertLine: crossLine, horzLine: crossLine },
      rightPriceScale: { borderColor: colors.border, mode: look.isLog ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal },
      timeScale: { borderColor: colors.border },
    });
    const isHollow = look.type === 'hollow';
    series.current!.applyOptions({
      priceLineVisible: look.hasPriceLine,
      ...(kind === 'line' ? { color: colors.line, lineWidth: 2 } : {}),
      ...(kind === 'area' ? { lineColor: colors.line, lineWidth: 2, topColor: `${colors.line}55`, bottomColor: `${colors.line}05` } : {}),
      ...(kind === 'bars' ? { upColor: colors.up, downColor: colors.down, thinBars: false } : {}),
      ...(kind === 'candles' ? {
        upColor: isHollow ? 'transparent' : colors.up, downColor: colors.down,
        borderVisible: isHollow || look.hasBorders,
        borderUpColor: isHollow ? colors.up : colors.borderUp, borderDownColor: isHollow ? colors.down : colors.borderDown,
        wickVisible: look.hasWicks, wickUpColor: colors.wickUp, wickDownColor: colors.wickDown,
      } : {}),
    });
    volume.current!.applyOptions({ visible: look.hasVolume });
    drawn.current.candles = []; // volume bars carry their own colours, and another type draws other points
  }, [look, isLightApp, winColor, lossColor]);

  useLayoutEffect(() => {
    series.current!.applyOptions({ priceFormat: digitsOptions });
  }, [digits]);

  // Prices
  useLayoutEffect(() => {
    const asVolume = (c: Candle) => ({ time: c.time as UTCTimestamp, value: c.volume, color: `${c.close >= c.open ? colors.up : colors.down}40` });
    const before = drawn.current;
    const asSeries = isBars ? asPoint : asValue;
    const source = look.type === 'heikin' ? heikinAshi(candles) : candles;
    const newest = candles[candles.length - 1];
    const isPlayedOn = Boolean(replay) && before.viewKey === viewKey && before.candles.length > 0 && newest?.time > before.candles[before.candles.length - 1].time;
    const span = isPlayedOn ? moves.current?.span() : null;
    const isContinuation = before.viewKey === viewKey && before.candles.length > 0 && candles.length >= before.candles.length
      && candles.length - before.candles.length < 50 && candles[0].time === before.candles[0].time;
    if (isContinuation) {
      candles.slice(before.candles.length - 1).forEach((c, i) => {
        series.current!.update(asSeries(source[before.candles.length - 1 + i]));
        if (c.volume > 0) volume.current!.update(asVolume(c));
      });
    } else {
      series.current!.setData((source as Candle[]).map(asSeries as typeof asPoint));
      volume.current!.setData(candles.filter(c => c.volume > 0).map(asVolume)); // forex has no volume
      if (before.viewKey !== viewKey) {
        const isNarrow = host.current!.clientWidth < 640;
        const was = kept.current;
        const isEarlier = replay && was && was.pair === pair && was.seconds === seconds && was.first === candles[0].time && was.newest > newest.time;
        chart.current!.timeScale().setVisibleLogicalRange((isEarlier && spanBack(was.span, candles.length)) || { from: candles.length - (isNarrow ? 55 : 130), to: candles.length + (isNarrow ? 6 : 12) });
        series.current!.priceScale().applyOptions({ autoScale: true });
      }
    }
    // New candles in a replay appear where the user put the newest one
    if (isPlayedOn) moves.current?.follow(candles.length, newest.close, span, before.candles.length);
    drawn.current = { viewKey, candles };
  }, [viewKey, candles, look, isLightApp, winColor, lossColor]);

  // The other market. Its line only has points where this chart has candles, as others would push those apart.
  useEffect(() => {
    if (!compare) return;
    const line = chart.current!.addSeries(LineSeries, { color: COMPARE_COLOR, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    comparison.current = { line, closes: [], from: -1 };
    return () => {
      if (chart.current) chart.current.removeSeries(line);
      comparison.current = null;
    };
  }, [compare?.pair]);
  useEffect(() => {
    if (!comparison.current || !compare) return;
    comparison.current.closes = closesBeside(candles, compare.candles);
    comparison.current.from = -1;
    placeCompared();
  }, [compare?.pair, compare?.candles, candles]);

  /** Lets the line start at the price of the first candle in view, whenever that is another one. */
  const placeCompared = () => {
    const shown = comparison.current;
    const range = shown && chart.current?.timeScale().getVisibleLogicalRange();
    if (!shown || !range) return;
    const { candles: own } = now.current;
    if (shown.closes.length !== own.length) return; // the new candles are on their way
    let from = Math.max(0, Math.ceil(range.from));
    while (from < own.length && shown.closes[from] === null) from++;
    if (from === shown.from) return;
    shown.from = from;
    const factor = from < own.length ? own[from].close / shown.closes[from]! : 1;
    shown.line.setData(shown.closes.flatMap((close, i) => (close === null ? [] : { time: own[i].time as UTCTimestamp, value: close * factor })));
    showCompared(null);
  };

  /** Writes how far both markets moved since the left edge, up to a candle or the newest one. */
  const showCompared = (at: number | null) => {
    const shown = comparison.current;
    const element = frame.current?.querySelector('[data-compared]');
    if (!shown || !element) return;
    const { candles: own } = now.current;
    let i = Math.min(at ?? own.length - 1, own.length - 1);
    while (i > shown.from && typeof shown.closes[i] !== 'number') i--;
    const start = shown.closes[shown.from];
    const end = shown.closes[i];
    const [mine, other] = element.querySelectorAll('b');
    const isKnown = typeof start === 'number' && typeof end === 'number' && i >= shown.from;
    mine.textContent = isKnown ? asPercent(own[i].close / own[shown.from].close - 1) : '';
    other.textContent = isKnown ? asPercent(end / start - 1) : '';
  };

  // Playing starts from where the user put the chart, unless the newest price is out of view
  const isPlaying = Boolean(replay?.isPlaying);
  useEffect(() => {
    if (!isPlaying) return;
    const { candles: shown } = now.current;
    const { close } = shown[shown.length - 1];
    moves.current?.ready(shown.length, close);
    moves.current?.follow(shown.length, close);
  }, [isPlaying]);

  // Fits the price scale to the levels when a trade is started, but not while one is being dragged
  const levelNames = levels.map(l => l.name).join();
  useEffect(() => {
    const scale = series.current!.priceScale();
    if (scale.options().autoScale) scale.applyOptions({ autoScale: true });
  }, [levelNames]);

  // Trades
  useEffect(() => {
    markerLayer.current!.setMarkers(markers.map(({ time, direction, text, isExit }): SeriesMarker<UTCTimestamp> => {
      const isBelow = (direction === 'long') !== Boolean(isExit);
      return {
        time: time as UTCTimestamp, text,
        position: isBelow ? 'belowBar' : 'aboveBar',
        shape: isExit ? 'circle' : direction === 'long' ? 'arrowUp' : 'arrowDown',
        color: isExit ? (isLight ? '#475569' : '#bfc6d2') : direction === 'long' ? winColor : lossColor,
      };
    }).sort((a, b) => a.time - b.time));
  }, [markers, isLight, winColor, lossColor]);

  // News
  const firstTime = candles[0]?.time;
  const lastTime = candles[candles.length - 1]?.time;
  useEffect(() => {
    newsLayer.current!.set(placeNews(news, candles, seconds), isLight ? '#b45309' : '#fbbf24', colors.background);
    setPointed(null);
  }, [news, firstTime, lastTime, candles.length, seconds, isLight, colors.background]);

  // Which indicators have a drawing layer. Panes are numbered from the top, so all are laid out again.
  const isOverlay = (id: string) => {
    const recipe = findRecipe(id, recipes);
    return recipe ? drawsOnPrice(recipe) : findIndicator(id)?.overlay ?? true;
  };
  const layout = indicators.map(i => `${i.key}:${i.id}:${isOverlay(i.id)}`).join('|');
  useEffect(() => {
    const layers = renderers.current;
    layers.forEach(({ renderer }) => renderer.clear());
    layers.clear();
    let pane = 1;
    indicators.forEach(({ key, id }) => {
      if (!findIndicator(id) && !findRecipe(id, recipes)) return;
      const paneIndex = isOverlay(id) ? 0 : pane++;
      layers.set(key, { id, renderer: new IndicatorRenderer(chart.current!, { paneIndex: paneIndex || 1, mainSeries: series.current!, preserveEmptyPane: true }) });
    });
    return () => {
      // Panes left empty by a removed indicator
      if (!chart.current) return;
      layers.forEach(({ renderer }) => renderer.clear());
      layers.clear();
      for (let i = chart.current.panes().length - 1; i > 0; i--) chart.current.removePane(i);
    };
  }, [layout]);

  // Code of the user takes longer than a candle of a fast replay. Each waits for its last run, and then goes on with the newest candles.
  const coding = useRef(new Map<string, { isBehind: boolean }>());
  const [turn, setTurn] = useState(0);
  const shownNow = `${pair}|${seconds}`;
  const placeNow = useRef(shownNow);
  placeNow.current = shownNow;

  // Indicator values, from revealed candles only
  useEffect(() => {
    let isStale = false;
    const bars = candles.map(asBar);
    const context = {
      timeframe: chartTimeframe(seconds), timezone: 'Etc/UTC', session: '24x7', tickerid: pair, currency: pair.split('/')[1],
      mintick: 1 / 10 ** digits, symbolType: 'forex', lastBarConfirmed: !isLive,
      now: isLive ? Date.now() : (candles[candles.length - 1].time + seconds) * 1000,
      foregroundColor: isLight ? '#0f172a' : '#eceff3', backgroundColor: colors.background,
    };
    void Promise.all(indicators.map(async ({ key, id, inputs, plots }) => {
      const entry = findIndicator(id);
      const recipe = findRecipe(id, recipes);
      const layer = renderers.current.get(key);
      if ((!entry && !recipe) || !layer) return;
      try {
        if (recipe) {
          const isCoded = recipe.parts.some(p => p.code);
          const busy = isCoded ? coding.current.get(key) : undefined;
          if (busy) { busy.isBehind = true; return; }
          const own = { isBehind: false };
          if (isCoded) coding.current.set(key, own);
          const drawing = await calculateRecipe(recipe, candles, seconds, context, loadIndicator, drawnForRecipe(recipe, drawings, candles, seconds)).finally(() => {
            if (!isCoded) return;
            coding.current.delete(key);
            if (own.isBehind) setTurn(n => n + 1);
          });
          // A little behind is better than never there, as long as it is still the same chart with no fewer candles
          const isUsable = isCoded && placeNow.current === shownNow && renderers.current.get(key) === layer && now.current.candles[0]?.time === candles[0].time && now.current.candles.length >= candles.length;
          if (isStale && !isUsable) return;
          const isNewPane = !drawing.entry.overlay && layer.renderer.series().length === 0;
          layer.renderer.render(drawing.entry, drawing.result, bars, { reuseSeries: true, lastValueVisible: !drawing.entry.overlay, autoscale: false });
          if (isNewPane) sizePanes();
          onRecipeDrawn?.(drawing);
          showValues(null);
          onIndicatorFailed(key, false);
          return;
        }
        if (!entry) return;
        const loaded = await loadIndicator(id);
        if (isStale || !loaded) return;
        const values = { ...entry.defaultInputs, ...inputs };
        const isNewPane = !entry.overlay && layer.renderer.series().length === 0;
        layer.renderer.render(entry, withoutGaps(loaded.calculate(bars, values, context)), bars, {
          inputs: values, plots, reuseSeries: true, lastValueVisible: !entry.overlay, autoscale: false,
        });
        if (isNewPane) sizePanes();
        showValues(null);
        onIndicatorFailed(key, false);
      } catch (e) {
        if (isStale) return;
        console.error(`Could not draw ${id}`, e);
        layer.renderer.clear();
        onIndicatorFailed(key, true);
      }
    }));
    return () => { isStale = true; };
  }, [layout, indicators, recipes, drawings, candles, seconds, pair, digits, isLight, colors.background, onIndicatorFailed, onRecipeDrawn, turn]);

  /** Writes the values of the indicators beside their names: at a candle, or the newest ones. */
  const showValues = (at: number | null) => {
    if (!legendRef.current) return;
    frame.current?.querySelectorAll<HTMLElement>('[data-values]').forEach(element => {
      const layer = renderers.current.get(element.dataset.values!);
      const entry = layer && findIndicator(layer.id);
      const isInPrices = !layer || isOverlay(layer.id);
      const parts = (layer?.renderer.series() ?? []).slice(0, entry?.plotConfig.length ?? VALUES_SHOWN).flatMap(s => {
        const options = s.options() as { visible?: boolean; color?: string };
        if (options.visible === false) return [];
        const point = s.dataByIndex(at ?? now.current.candles.length - 1, at === null ? MismatchDirection.NearestLeft : undefined) as { value?: number; color?: string } | null;
        if (typeof point?.value !== 'number' || !Number.isFinite(point.value)) return [];
        const { value } = point;
        return [{ text: isInPrices ? value.toFixed(now.current.digits) : Math.abs(value) >= 100_000 ? formatVolume(value) : value.toFixed(Math.abs(value) < 0.1 && value !== 0 ? now.current.digits : 2), color: point.color ?? options.color ?? '' }];
      }).slice(0, VALUES_SHOWN);
      element.replaceChildren(...parts.map(({ text, color }) => {
        const part = document.createElement('span');
        part.textContent = text;
        part.style.color = color;
        return part;
      }));
    });
  };

  /** Prices keep most of the height, however many indicators sit below them. */
  const sizePanes = () => {
    const panes = chart.current?.panes() ?? [];
    panes[0]?.setStretchFactor(Math.max(3, panes.length * 1.3));
    panes.slice(1).forEach(pane => pane.setStretchFactor(1));
  };

  const drag = (name: LevelName) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const move = (event: PointerEvent) => {
      const top = host.current!.getBoundingClientRect().top;
      const price = series.current!.coordinateToPrice(event.clientY - top);
      if (price !== null) onMoveLevel(name, Number(Number(price).toFixed(digits)));
    };
    const stop = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', stop);
      handle.removeEventListener('pointercancel', stop);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
  };

  // Indicators with their own part of the chart are named there. Those that are hidden stay with the prices.
  const inPanes = legend ? indicators.filter(({ id }) => (findIndicator(id) || findRecipe(id, recipes)) && !isOverlay(id)) : [];

  return (
    <div
      ref={frame}
      className="replay-chart relative w-full h-full overflow-hidden"
      style={{ background: look.backgroundEnd ? `linear-gradient(${colors.background}, ${look.backgroundEnd})` : look.background || undefined }}
    >
      {look.hasWatermark && <div className="replay-watermark" style={{ color: colors.text }} aria-hidden="true">{pair}</div>}
      <div ref={host} className="absolute inset-0" />
      {picking && <div ref={cut} className="rewind-cut" style={{ '--behind': colors.background, visibility: 'hidden' } as React.CSSProperties} aria-hidden="true" />}
      {isLive && look.hasCountdown && <Countdown candle={candles[candles.length - 1]} seconds={seconds} fontSize={look.textSize} place={countdown} />}

      <div className="chart-legend" style={{ color: colors.text, right: place.axisWidth + 8, '--behind': colors.background } as React.CSSProperties}>
      <div className="replay-ohlc flex flex-wrap gap-x-3 text-[11px] tabular-nums">
        {look.hasPrices && <Prices candles={candles} digits={digits} up={colors.up} down={colors.down} listen={hover} />}
      </div>
        {compare && (
          <ul className="replay-active" aria-label="Compared with">
            <li data-compared title="Change since the left edge of the chart">
              <span className="is-compared">{pair} <b /></span>
              <span className="is-compared"><i style={{ background: COMPARE_COLOR }} />{compare.pair} <b style={{ color: COMPARE_COLOR }} /></span>
              <button type="button" onClick={compare.onRemove} aria-label={`Stop comparing with ${compare.pair}`} title={`Stop comparing with ${compare.pair}`}><X className="w-3.5 h-3.5" /></button>
            </li>
          </ul>
        )}
        {legend?.({ except: inPanes.map(i => i.key) })}
      </div>
      {legend && inPanes.map(({ key }, i) => (
        <div
          key={key} className="chart-legend is-pane" style={{ color: colors.text, right: place.axisWidth + 8, '--behind': colors.background } as React.CSSProperties}
          ref={element => { if (element) paneLegends.current.set(i + 1, element); else paneLegends.current.delete(i + 1); }}
        >
          {legend({ only: key })}
        </div>
      ))}
      {(legend || full) && <ChartControls moves={moves} place={place} full={full} />}

      {pointed && (
        <div role="status" className="news-tip">
          {pointed.events.map(e => (
            <span key={`${e.time}${e.currency}${e.title}`}>
              <b>{nameOf(e)}</b> {zonedText(e.time, look.timezone, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} {offsetText(look.timezone, e.time)}{e.isAbout && ', time not fixed'}
            </span>
          ))}
        </div>
      )}

      {levels.map(({ name, label, isDraggable, canRemove, price }) => (
        <div
          key={name}
          ref={element => { if (element) lineElements.current.set(name, element); else lineElements.current.delete(name); }}
          className={`replay-level replay-level-${name}`}
          onContextMenu={canRemove ? e => {
            e.preventDefault(); // a long press is the start of a drag, and fingers have the button beside it
            if ((e.nativeEvent as PointerEvent).pointerType !== 'touch') onRemoveLevel?.(name as LevelName);
          } : undefined}
        >
          <button
            type="button"
            tabIndex={isDraggable ? 0 : -1}
            aria-label={`${label}, ${price.toFixed(digits)}${isDraggable ? '. Drag, or use the up and down arrow keys, to move it' : ''}`}
            onPointerDown={isDraggable ? drag(name as LevelName) : undefined}
            onKeyDown={isDraggable ? e => {
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              const tick = (e.shiftKey ? 100 : 10) / 10 ** digits;
              onMoveLevel(name as LevelName, Number((price + (e.key === 'ArrowUp' ? tick : -tick)).toFixed(digits)));
            } : undefined}
            className={isDraggable ? 'is-draggable' : ''}
          >
            {label}
          </button>
          {canRemove && <button type="button" onClick={() => onRemoveLevel?.(name as LevelName)} aria-label={`Remove the ${name}`} title={`Remove the ${name}, or right-click it`} className="is-remove">×</button>}
        </div>
      ))}
    </div>
  );
};
