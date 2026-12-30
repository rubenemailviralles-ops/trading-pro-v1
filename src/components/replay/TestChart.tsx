import React, { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AreaSeries, BarSeries, CandlestickSeries, ColorType, createChartEx, CrosshairMode, HistogramSeries, IChartApi, ISeriesApi, LineSeries, LineStyle, PriceScaleMode, UTCTimestamp } from 'lightweight-charts';
import { IndicatorRenderer } from 'lightweight-charts-indicators/render';
import type { Bar, IndicatorResult } from 'oakscriptjs';
import { heikinAshi, resolveLook, useChartLook } from '../../replay/chartLook';
import { Candle } from '../../replay/engine';
import { drawsOnPrice, Recipe, RecipeDrawing } from '../../replay/recipe';
import { zonedFormats, zonedScale } from '../../replay/timezone';
import { FullScreen } from '../../hooks/useFullScreen';
import { ChartControls } from './ChartControls';
import { ChartMoves, freeMoves, samePlace, START_PLACE } from './chartMoves';
import { PlacedTrade, TradeZones } from './tradeZones';

const PLAYING_CANDLES = 420; // on the chart while it runs, whatever the speed, so that a fast run costs no more than a slow one
const STILL_CANDLES = 1500; // loaded around what is in view, and more as the user scrolls
const EDGE = 40; // candles from the end of those

export interface TestChartHandle {
  /** Shows the test up to this many candles. Standing still, there is more to scroll back through. */
  draw: (count: number, isPlaying: boolean) => void;
  /** Shows one trade, with nothing after the candles played so far. */
  focus: (trade: PlacedTrade, count: number) => void;
}

interface TestChartProps {
  candles: Candle[];
  drawing: RecipeDrawing;
  recipe: Recipe;
  placed: PlacedTrade[];
  digits: number;
  seconds: number;
  isLight: boolean;
  winColor: string;
  lossColor: string;
  full?: FullScreen;
  ref: React.Ref<TestChartHandle>;
}

/** The part of an indicator's result that belongs to these candles. All its values were worked out one per candle. */
const cut = (result: IndicatorResult, from: number, to: number): IndicatorResult => ({
  ...result, markers: [],
  plots: Object.fromEntries(Object.entries(result.plots).map(([id, values]) => [id, values.slice(from, to)])),
  fills: result.fills?.map(f => ({ ...f, colors: f.colors?.slice(from, to) })),
} as IndicatorResult);

/**
 * The chart on which a test is played. It is drawn directly instead of through React, and only ever holds a few hundred
 * candles, so each frame takes the same short time at any speed.
 */
export const TestChart: React.FC<TestChartProps> = ({ candles, drawing, recipe, placed, digits, seconds, isLight, winColor, lossColor, full, ref }) => {
  const look = useChartLook();
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<{ draw: (from: number, count: number, range?: { from: number; to: number }) => void; chart: IChartApi; zones: TradeZones } | null>(null);
  const moves = useRef<ChartMoves | null>(null);
  const [place, setPlace] = useState(START_PLACE);
  /** The candles played so far. When standing still, those on the chart can end before that. */
  const played = useRef({ count: 0, isPlaying: false });
  const isFull = useRef(false);
  isFull.current = Boolean(full?.isFull);
  const last = useRef<{ from: number; count: number; range?: { from: number; to: number } }>({ from: 0, count: 0 });
  const kind = look.type === 'line' || look.type === 'area' || look.type === 'bars' ? look.type : 'candles';

  const ready = useMemo(() => {
    const colors = resolveLook(look, { isLight, winColor, lossColor });
    const isBars = kind === 'candles' || kind === 'bars';
    return {
      colors,
      points: (look.type === 'heikin' ? heikinAshi(candles) : candles).map(c => (isBars
        ? { time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close } : { time: c.time as UTCTimestamp, value: c.close })),
      volumes: look.hasVolume && candles.some(c => c.volume > 0)
        ? candles.map(c => ({ time: c.time as UTCTimestamp, value: c.volume, color: `${c.close >= c.open ? colors.up : colors.down}40` })) : null,
      bars: candles.map((c): Bar => ({ ...c, time: c.time as Bar['time'] })),
    };
  }, [candles, look, kind, isLight, winColor, lossColor]);

  useLayoutEffect(() => {
    const { colors, points, volumes, bars } = ready;
    const isIntraday = () => seconds < 86400;
    const { timeFormatter, tickMarkFormatter } = zonedFormats(look.timezone, isIntraday);
    const chart = createChartEx(host.current!, zonedScale(look.timezone, isIntraday), {
      autoSize: true, localization: { timeFormatter },
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' }, textColor: colors.text, fontSize: look.textSize, attributionLogo: false,
        fontFamily: '"Inter Variable", ui-sans-serif, system-ui, sans-serif', panes: { separatorColor: colors.border, separatorHoverColor: `${colors.crosshair}40` },
      },
      grid: { vertLines: { color: colors.grid, visible: look.gridVertical }, horzLines: { color: colors.grid, visible: look.gridHorizontal } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: colors.border, mode: look.isLog ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal, minimumWidth: 72 },
      timeScale: { borderColor: colors.border, timeVisible: true, secondsVisible: false, minBarSpacing: 0.4, enableConflation: true, ...({ tickMarkFormatter } as object) },
      handleScroll: { vertTouchDrag: false },
    }) as IChartApi;
    const isHollow = look.type === 'hollow';
    const shared = { priceFormat: { type: 'price' as const, precision: digits, minMove: 1 / 10 ** digits }, priceLineStyle: LineStyle.Dotted, priceLineVisible: look.hasPriceLine };
    const series = (kind === 'line' ? chart.addSeries(LineSeries, { ...shared, color: colors.line, lineWidth: 2 })
      : kind === 'area' ? chart.addSeries(AreaSeries, { ...shared, lineColor: colors.line, lineWidth: 2, topColor: `${colors.line}55`, bottomColor: `${colors.line}05` })
        : kind === 'bars' ? chart.addSeries(BarSeries, { ...shared, upColor: colors.up, downColor: colors.down, thinBars: false })
          : chart.addSeries(CandlestickSeries, {
            ...shared, upColor: isHollow ? 'transparent' : colors.up, downColor: colors.down, borderVisible: isHollow || look.hasBorders,
            borderUpColor: isHollow ? colors.up : colors.borderUp, borderDownColor: isHollow ? colors.down : colors.borderDown, wickVisible: look.hasWicks, wickUpColor: colors.wickUp, wickDownColor: colors.wickDown,
          })) as ISeriesApi<any>;
    const volume = volumes && chart.addSeries(HistogramSeries, { priceScaleId: '', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    volume?.priceScale().applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } });
    const zones = new TradeZones(placed);
    zones.set({ up: colors.up, down: colors.down, text: colors.text, background: colors.background });
    series.attachPrimitive(zones);
    const hasPane = !drawsOnPrice(recipe);
    const indicator = drawing.entry.plotConfig.length > 0 ? new IndicatorRenderer(chart, { paneIndex: 1, mainSeries: series, preserveEmptyPane: true }) : null;
    let isSized = !hasPane;

    const draw = (from: number, count: number, range?: { from: number; to: number }) => {
      zones.set({ from, count });
      series.setData(points.slice(from, count));
      volume?.setData(volumes!.slice(from, count));
      indicator?.render(drawing.entry, cut(drawing.result, from, count), bars.slice(from, count), { reuseSeries: true, lastValueVisible: hasPane, autoscale: false });
      if (!isSized && chart.panes().length > 1) {
        isSized = true;
        chart.panes()[0].setStretchFactor(3);
        chart.panes()[1].setStretchFactor(1);
      }
      if (range) chart.timeScale().setVisibleLogicalRange({ from: range.from - from, to: range.to - from });
      last.current = { from, count, range };
    };
    live.current = { draw, chart, zones };

    const moving = freeMoves(chart, series, host.current!, { isLog: () => look.isLog, isFull: () => isFull.current });
    moves.current = {
      ...moving,
      toLatest: () => {
        const { count } = played.current;
        const visible = chart.timeScale().getVisibleLogicalRange();
        const width = visible ? visible.to - visible.from : 150;
        const room = Math.max(2, width * 0.1);
        moving.fitPrice();
        draw(Math.max(0, count - Math.ceil(width) - STILL_CANDLES), count, { from: count - width + room, to: count + room });
      },
    };
    // Standing still, the whole test can be scrolled through, a part at a time
    const more = () => {
      const { count, isPlaying } = played.current;
      const visible = chart.timeScale().getVisibleLogicalRange();
      if (isPlaying || !visible || last.current.count === 0) return;
      const { from, count: end } = last.current;
      const [left, right] = [from + visible.from, from + visible.to];
      if (!(left - EDGE < from && from > 0) && !(right + EDGE > end && end < count)) return;
      const until = Math.min(count, Math.max(1, Math.ceil(right) + STILL_CANDLES));
      draw(Math.max(0, Math.min(until - 1, Math.floor(left) - STILL_CANDLES)), until, { from: left, to: right });
    };
    let frame = 0;
    const watch = () => {
      more();
      const at = moving.place();
      setPlace(old => samePlace(old, at));
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    // Another look or theme redraws what was on screen
    if (last.current.count > 0) draw(last.current.from, last.current.count, last.current.range);
    return () => {
      const visible = chart.timeScale().getVisibleLogicalRange();
      if (visible && last.current.count > 0) last.current.range = { from: visible.from + last.current.from, to: visible.to + last.current.from };
      cancelAnimationFrame(frame);
      moving.release();
      moves.current = null;
      live.current = null;
      chart.remove();
    };
  }, [ready, drawing, recipe, placed, digits, seconds]);

  useImperativeHandle(ref, () => {
    const isNarrow = () => (host.current?.clientWidth ?? 0) < 640;
    return {
      draw: (count, isPlaying) => {
        if (!live.current) return;
        const { chart, draw, zones } = live.current;
        zones.set({ chosen: null });
        // Keeps the zoom that the user chose
        const visible = last.current.count > 0 ? chart.timeScale().getVisibleLogicalRange() : null;
        const width = visible ? Math.min(PLAYING_CANDLES, Math.max(20, visible.to - visible.from)) : isNarrow() ? 60 : 150;
        const room = Math.max(2, width * 0.1);
        // Pressing play fits the prices, and from then on a stretch by the user is kept
        if (isPlaying && !played.current.isPlaying) moves.current?.fitPrice();
        played.current = { count, isPlaying };
        draw(Math.max(0, count - (isPlaying ? PLAYING_CANDLES + 20 : STILL_CANDLES)), count, { from: count - width + room, to: count + room });
        if (isPlaying) moves.current?.follow(last.current.count - last.current.from, candles[count - 1].close);
      },
      focus: (item, count) => {
        if (!live.current) return;
        const width = Math.max(isNarrow() ? 50 : 110, (item.closed - item.opened) * 1.5);
        const to = item.closed + width * 0.25;
        const until = Math.min(count, Math.ceil(to) + 300);
        played.current = { count, isPlaying: false };
        moves.current?.fitPrice();
        live.current.zones.set({ chosen: item });
        live.current.draw(Math.max(0, item.opened - STILL_CANDLES), until, { from: to - width, to });
      },
    };
  }, [candles]);

  useEffect(() => { if (host.current) host.current.style.background = look.backgroundEnd ? `linear-gradient(${ready.colors.background}, ${look.backgroundEnd})` : look.background || ''; }, [look, ready]);

  return (
    <>
      <div ref={host} className="absolute inset-0" />
      <ChartControls moves={moves} place={place} full={full} />
    </>
  );
};
