import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AreaSeries, AutoscaleInfo, BarSeries, CandlestickSeries, ColorType, createChartEx, DeepPartial, TimeScaleOptions, createSeriesMarkers, CrosshairMode, HistogramSeries, IChartApi, ISeriesApi,
  ISeriesMarkersPluginApi, LineSeries, LineStyle, PriceScaleMode, SeriesMarker, UTCTimestamp,
} from 'lightweight-charts';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { IndicatorRenderer } from 'lightweight-charts-indicators/render';
import type { Bar } from 'oakscriptjs';
import { Candle, Direction } from '../../replay/engine';
import { ChartType, heikinAshi, LineLook, resolveLook, useChartLook } from '../../replay/chartLook';
import { offsetText, zonedFormats, zonedScale, zonedText } from '../../replay/timezone';
import { ActiveIndicator, findIndicator, findRecipe } from '../../replay/indicators';
import { NewsEvent } from '../../news/types';
import { nameOf } from '../../news/news';
import { calculateRecipe, drawsOnPrice, Recipe, RecipeDrawing } from '../../replay/recipe';
import { NewsMark, NewsMarks, placeNews } from './newsMarks';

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
}

const NO_NEWS: NewsEvent[] = [];
const asBar = (c: Candle): Bar => ({ ...c, time: c.time as Bar['time'] });
const asPoint = (c: Candle) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close });
const asValue = (c: Candle) => ({ time: c.time as UTCTimestamp, value: c.close });
/** The chart is made for one kind of series, so another kind needs a new chart */
const seriesKind = (type: ChartType) => (type === 'line' || type === 'area' || type === 'bars' ? type : 'candles');
const SERIES = { candles: CandlestickSeries, bars: BarSeries, line: LineSeries, area: AreaSeries };
const LINE_STYLES: Record<LineLook, LineStyle> = { dashed: LineStyle.Dashed, dotted: LineStyle.Dotted, solid: LineStyle.Solid };

/** Time left until the forming candle closes. */
const Countdown: React.FC<{ until: number }> = ({ until }) => {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = Math.floor(until - now);
  if (left < 0) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(left / 3600);
  return <span>Closes in {hours > 0 && `${hours}:`}{hours > 0 ? pad(Math.floor(left / 60) % 60) : Math.floor(left / 60)}:{pad(left % 60)}</span>;
};
const formatVolume = (v: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
const chartTimeframe = (seconds: number) => (seconds >= 86400 ? '1D' : String(seconds / 60));

export const ReplayChart: React.FC<ReplayChartProps> = props => {
  const { type, timezone } = useChartLook();
  // Other candles get a new chart too: indicators follow a moment later, and until then their old times would push the candles aside
  return <ChartOfKind key={`${seriesKind(type)}-${timezone}-${props.viewKey}`} {...props} />;
};

const ChartOfKind: React.FC<ReplayChartProps> = ({
  viewKey, candles, digits, seconds, pair, levels, markers, indicators, recipes, isLight: isLightApp, winColor, lossColor, onMoveLevel, onRemoveLevel, onIndicatorFailed, onRecipeDrawn, onReady, news = NO_NEWS, isLive = false,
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
  const [hovered, setHovered] = useState<number | null>(null);
  const newsLayer = useRef<NewsMarks | null>(null);
  const [pointed, setPointed] = useState<NewsMark | null>(null);

  const digitsOptions = { type: 'price' as const, precision: digits, minMove: 1 / 10 ** digits };

  // The chart itself
  useLayoutEffect(() => {
    const isIntraday = () => secondsRef.current < 86400;
    const { timeFormatter, tickMarkFormatter } = zonedFormats(look.timezone, isIntraday);
    // The type of createChartEx leaves out the formatter, which the time scale does use
    const timeScale: DeepPartial<TimeScaleOptions> = { tickMarkFormatter, timeVisible: true, secondsVisible: false, rightOffset: 12, barSpacing: 9, minBarSpacing: 1.5 };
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
      // Lets a finger scroll the page past the chart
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
    const release = onReady?.(created, candleSeries);
    const newsMarks = new NewsMarks();
    candleSeries.attachPrimitive(newsMarks);
    newsLayer.current = newsMarks;
    const point = ({ point: at }: { point?: { x: number } }) => setPointed(at ? newsMarks.at(at.x) : null);
    created.subscribeCrosshairMove(param => {
      setHovered(typeof param.time === 'number' ? param.time : null);
      if (param.sourceEvent) point(param); // not when prices move under a pointer that rests, or after a finger lifts
    });
    created.subscribeClick(point);

    // The trade levels are page elements, so they can be dragged. The chart has no event for every
    // change of its price scale, so their position is read on each frame.
    let frame = 0;
    const placeLevels = () => {
      const paneHeight = created.panes()[0]?.getHeight() ?? 0;
      const axisWidth = candleSeries.priceScale().width();
      levelsRef.current.forEach(({ name, price }) => {
        const element = lineElements.current.get(name);
        if (!element) return;
        const y = candleSeries.priceToCoordinate(price);
        const isVisible = y !== null && y >= 0 && y <= paneHeight;
        element.style.visibility = isVisible ? 'visible' : 'hidden';
        element.style.right = `${axisWidth}px`;
        if (isVisible) element.style.transform = `translateY(${y}px)`;
      });
      frame = requestAnimationFrame(placeLevels);
    };
    frame = requestAnimationFrame(placeLevels);

    return () => {
      cancelAnimationFrame(frame);
      release?.();
      renderers.current.clear();
      drawn.current = { viewKey: '', candles: [] };
      created.remove();
      chart.current = null;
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
    const points = (look.type === 'heikin' ? heikinAshi(candles) : candles).map(isBars ? asPoint : asValue);
    const isContinuation = before.viewKey === viewKey && before.candles.length > 0 && candles.length >= before.candles.length
      && candles.length - before.candles.length < 50 && candles[0].time === before.candles[0].time;
    if (isContinuation) {
      candles.slice(before.candles.length - 1).forEach((c, i) => {
        series.current!.update(points[before.candles.length - 1 + i]);
        if (c.volume > 0) volume.current!.update(asVolume(c));
      });
    } else {
      series.current!.setData(points);
      volume.current!.setData(candles.filter(c => c.volume > 0).map(asVolume)); // forex has no volume
      if (before.viewKey !== viewKey) {
        const isNarrow = host.current!.clientWidth < 640;
        chart.current!.timeScale().setVisibleLogicalRange({ from: candles.length - (isNarrow ? 55 : 130), to: candles.length + (isNarrow ? 6 : 12) });
        series.current!.priceScale().applyOptions({ autoScale: true });
      }
    }
    drawn.current = { viewKey, candles };
  }, [viewKey, candles, look, isLightApp, winColor, lossColor]);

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
          const drawing = await calculateRecipe(recipe, candles, seconds, context, loadIndicator);
          if (isStale) return;
          const isNewPane = !drawing.entry.overlay && layer.renderer.series().length === 0;
          layer.renderer.render(drawing.entry, drawing.result, bars, { reuseSeries: true, lastValueVisible: !drawing.entry.overlay, autoscale: false });
          if (isNewPane) sizePanes();
          onRecipeDrawn?.(drawing);
          onIndicatorFailed(key, false);
          return;
        }
        if (!entry) return;
        const loaded = await loadIndicator(id);
        if (isStale || !loaded) return;
        const values = { ...entry.defaultInputs, ...inputs };
        const isNewPane = !entry.overlay && layer.renderer.series().length === 0;
        layer.renderer.render(entry, loaded.calculate(bars, values, context), bars, {
          inputs: values, plots, reuseSeries: true, lastValueVisible: !entry.overlay, autoscale: false,
        });
        if (isNewPane) sizePanes();
        onIndicatorFailed(key, false);
      } catch (e) {
        if (isStale) return;
        console.error(`Could not draw ${id}`, e);
        layer.renderer.clear();
        onIndicatorFailed(key, true);
      }
    }));
    return () => { isStale = true; };
  }, [layout, indicators, recipes, candles, seconds, pair, digits, isLight, colors.background, onIndicatorFailed, onRecipeDrawn]);

  /** Prices keep most of the height, however many indicators sit below them. */
  const sizePanes = () => {
    const panes = chart.current?.panes() ?? [];
    panes[0]?.setStretchFactor(Math.max(3, panes.length * 1.3));
    panes.slice(1).forEach(pane => pane.setStretchFactor(1));
  };

  const drag = (name: LevelName) => (e: React.PointerEvent<HTMLElement>) => {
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

  const shown = (hovered !== null && candles.find(c => c.time === hovered)) || candles[candles.length - 1];
  const change = ((shown.close - shown.open) / shown.open) * 100;
  const tone = change >= 0 ? colors.up : colors.down;

  return (
    <div
      className="replay-chart relative w-full h-full overflow-hidden"
      style={{ background: look.backgroundEnd ? `linear-gradient(${colors.background}, ${look.backgroundEnd})` : look.background || undefined }}
    >
      {look.hasWatermark && <div className="replay-watermark" style={{ color: colors.text }} aria-hidden="true">{pair}</div>}
      <div ref={host} className="absolute inset-0" />

      <div className="replay-ohlc pointer-events-none absolute top-2 left-3 right-20 z-10 flex flex-wrap gap-x-3 text-[11px] tabular-nums" style={{ color: colors.text }}>
        {look.hasPrices && <>
          {([['O', shown.open], ['H', shown.high], ['L', shown.low], ['C', shown.close]] as const).map(([name, price]) => (
            <span key={name}>{name} <span style={{ color: tone }}>{price.toFixed(digits)}</span></span>
          ))}
          <span className="hidden sm:inline" style={{ color: tone }}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span>
          {shown.volume > 0 && <span className="hidden sm:inline">Vol {formatVolume(shown.volume)}</span>}
        </>}
        {isLive && look.hasCountdown && <Countdown until={candles[candles.length - 1].time + seconds} />}
      </div>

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
          {canRemove && <button type="button" onClick={() => onRemoveLevel?.(name as LevelName)} aria-label={`Remove the ${name}`} title={`Remove the ${name}`} className="is-remove">×</button>}
        </div>
      ))}
    </div>
  );
};
