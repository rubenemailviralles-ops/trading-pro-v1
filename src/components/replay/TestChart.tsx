import React, { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AreaSeries, BarSeries, CandlestickSeries, ColorType, createChartEx, CrosshairMode, HistogramSeries, IChartApi, ISeriesApi, LineSeries, LineStyle, PriceScaleMode, UTCTimestamp } from 'lightweight-charts';
import { IndicatorRenderer } from 'lightweight-charts-indicators/render';
import type { Bar, IndicatorResult } from 'oakscriptjs';
import { DrawingManager } from 'lightweight-charts-drawing';
import { formingHeikin, heikinAshi, resolveLook, useChartLook } from '../../replay/chartLook';
import { Candle } from '../../replay/engine';
import { countOn, formingAt, Frame, isWhole, placeOn, startOf } from '../../replay/frames';
import { Teller } from '../../replay/story';
import { drawsOnPrice, Recipe, RecipeDrawing } from '../../replay/recipe';
import { zonedFormats, zonedScale, zoneOf } from '../../replay/timezone';
import { FullScreen } from '../../hooks/useFullScreen';
import { ChartControls } from './ChartControls';
import { ChartMoves, freeMoves, roomAfter, samePlace, spanAt, spanBack, START_PLACE } from './chartMoves';
import { endOf, listenForPick, placeCut, placeOfMoment, Picking } from './rewind';
import { PlacedTrade, TradeZones } from './tradeZones';

const PLAYING_CANDLES = 420; // on the chart while it runs, whatever the speed, so that a fast run costs no more than a slow one
const STILL_CANDLES = 1500; // loaded around what is in view, and more as the user scrolls
const EDGE = 40; // candles from the end of those

/** One of the user's drawings, and the moment from which it is shown */
export interface Sketch { drawing: unknown; from: number }

export interface TestChartHandle {
  /** Shows the test up to this many candles. Standing still, there is more to scroll back through. */
  draw: (count: number, isPlaying: boolean) => void;
  /** Shows one trade, with nothing after the candles played so far. */
  focus: (trade: PlacedTrade, count: number) => void;
}

interface TestChartProps {
  /** The candles that are tested */
  base: Candle[];
  baseSeconds: number;
  /** Those of the size that this chart shows */
  frame: Frame;
  /** What is drawn with them, with one value for each of those */
  drawing: RecipeDrawing;
  recipe: Recipe;
  placed: PlacedTrade[];
  tell: Teller;
  /** The user's own drawings, as they were saved */
  sketches: Sketch[] | null;
  digits: number;
  isLight: boolean;
  winColor: string;
  lossColor: string;
  full?: FullScreen;
  /** While the user picks the candle to go back to */
  picking?: Picking;
  ref: React.Ref<TestChartHandle>;
}

/** The part of an indicator's result that belongs to these candles. All its values were worked out one per candle. */
const cutResult = (result: IndicatorResult, from: number, to: number): IndicatorResult => ({
  ...result, markers: [], labels: undefined, lines: undefined, boxes: undefined, linefills: undefined, polylines: undefined, plotCandles: undefined, bgColors: undefined, barColors: undefined,
  plots: Object.fromEntries(Object.entries(result.plots).map(([id, values]) => [id, values.slice(from, to)])),
  fills: result.fills?.map(f => ({ ...f, colors: f.colors?.slice(from, to) })),
} as IndicatorResult);

/** When price reached the last point of a drawing. */
export const drawnAt = (drawing: unknown): number => {
  const times = ((drawing as { points?: { time: number }[] }).points ?? []).map(p => Number(p.time)).filter(Number.isFinite);
  return times.length === 0 ? 0 : Math.max(...times);
};

/**
 * The chart on which a test is played. It is drawn directly instead of through React, and only ever holds a few hundred
 * candles, so each frame takes the same short time at any speed.
 */
export const TestChart: React.FC<TestChartProps> = ({ base, baseSeconds, frame: size, drawing, recipe, placed, tell, sketches, digits, isLight, winColor, lossColor, full, picking, ref }) => {
  const { candles, seconds } = size;
  const look = useChartLook();
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<{ draw: (from: number, count: number, range?: { from: number; to: number }) => void; chart: IChartApi; zones: TradeZones } | null>(null);
  const moves = useRef<ChartMoves | null>(null);
  const [place, setPlace] = useState(START_PLACE);
  /** The candles played so far. When standing still, those on the chart can end before that. */
  const played = useRef({ count: 0, isPlaying: false });
  const pickingNow = useRef(picking);
  pickingNow.current = picking;
  const cut = useRef<HTMLDivElement>(null);
  const isFull = useRef(false);
  isFull.current = Boolean(full?.isFull);
  const last = useRef<{ from: number; count: number; range?: { from: number; to: number } }>({ from: 0, count: 0 });
  const kind = look.type === 'line' || look.type === 'area' || look.type === 'bars' ? look.type : 'candles';

  const ready = useMemo(() => {
    const colors = resolveLook(look, { isLight, winColor, lossColor });
    const isBars = kind === 'candles' || kind === 'bars';
    const heikin = look.type === 'heikin' ? heikinAshi(candles) : null;
    const point = (c: Candle) => (isBars
      ? { time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close } : { time: c.time as UTCTimestamp, value: c.close });
    return {
      colors,
      point,
      heikin,
      points: (heikin ?? candles).map(point),
      volumes: look.hasVolume && candles.some(c => c.volume > 0)
        ? candles.map(c => ({ time: c.time as UTCTimestamp, value: c.volume, color: `${c.close >= c.open ? colors.up : colors.down}40` })) : null,
      bars: candles.map((c): Bar => ({ ...c, time: c.time as Bar['time'] })),
    };
  }, [candles, look, kind, isLight, winColor, lossColor]);

  useLayoutEffect(() => {
    const { colors, points, volumes, bars, point, heikin } = ready;
    const isIntraday = () => seconds < 86400;
    const { timeFormatter, tickMarkFormatter } = zonedFormats(look.timezone, isIntraday, false, size.seconds < 60);
    const chart = createChartEx(host.current!, zonedScale(look.timezone, isIntraday), {
      autoSize: true, localization: { timeFormatter },
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' }, textColor: colors.text, fontSize: look.textSize, attributionLogo: false,
        fontFamily: '"Inter Variable", ui-sans-serif, system-ui, sans-serif', panes: { separatorColor: colors.border, separatorHoverColor: `${colors.crosshair}40` },
      },
      grid: { vertLines: { color: colors.grid, visible: look.gridVertical }, horzLines: { color: colors.grid, visible: look.gridHorizontal } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: colors.border, mode: look.isLog ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal, minimumWidth: 72 },
      timeScale: { borderColor: colors.border, timeVisible: true, secondsVisible: size.seconds < 60, minBarSpacing: 0.4, enableConflation: true, ...({ tickMarkFormatter } as object) },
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
    const zones = new TradeZones(placed, size, tell);
    zones.set({ up: colors.up, down: colors.down, text: colors.text, background: colors.background });
    series.attachPrimitive(zones);
    const hasPane = !drawsOnPrice(recipe);
    const indicator = drawing.entry.plotConfig.length > 0 ? new IndicatorRenderer(chart, { paneIndex: 1, mainSeries: series, preserveEmptyPane: true }) : null;
    let isSized = !hasPane;

    // The user's own drawings, each from the moment that price reached where it was drawn
    const pen = sketches && sketches.length > 0 ? new DrawingManager(chart, series, {
      interactive: false, keyboard: false, bars: () => bars.slice(last.current.from, last.current.count) as never,
      timeInfo: () => ({ timeZone: isIntraday() ? zoneOf(look.timezone) : 'UTC', intraday: isIntraday() }),
    }) : null;
    let sketched = -1;
    const sketch = (until: number) => {
      if (!pen) return;
      const known = sketches!.filter(s => s.from <= until).map(s => s.drawing);
      if (known.length === sketched) return;
      sketched = known.length;
      pen.importJSON(JSON.stringify(known));
    };

    let shown = { from: -1, count: -1 };
    let settling = 0; // frames until the chart has moved to where it was sent, and tells so

    /** From and count are candles of this chart. The newest one shows no more than what has been played of it. */
    const draw = (from: number, count: number, range?: { from: number; to: number }) => {
      const isNewest = count >= countOn(size, played.current.count);
      const known = isNewest ? played.current.count : startOf(size, count);
      const isForming = isNewest && !isWhole(size, base, baseSeconds, known);
      zones.set({ from, count: known });
      last.current = { from, count, range };
      const forming = isForming ? formingAt(size, base, known) : null;
      const newest = forming ? point(heikin ? formingHeikin(heikin[count - 2], forming) : forming) : points[count - 1];
      const volumeNow = volumes && (forming ? { ...volumes[count - 1], value: forming.volume, color: `${forming.close >= forming.open ? colors.up : colors.down}40` } : volumes[count - 1]);
      // While a longer candle forms, only that candle changes
      const isSame = shown.from === from && shown.count === count && forming !== null;
      if (isSame) {
        series.update(newest);
        if (volumeNow) volume?.update(volumeNow);
      } else {
        series.setData([...points.slice(from, count - 1), newest]);
        volume?.setData([...volumes!.slice(from, count - 1), volumeNow!]);
        // A line on longer candles has no value until the candle closes
        const closed = forming ? count - 1 : count;
        indicator?.render(drawing.entry, cutResult(drawing.result, from, closed), bars.slice(from, closed), { reuseSeries: true, lastValueVisible: hasPane, autoscale: false });
      }
      shown = { from, count };
      if (!isSized && chart.panes().length > 1) {
        isSized = true;
        chart.panes()[0].setStretchFactor(3);
        chart.panes()[1].setStretchFactor(1);
      }
      if (range) {
        chart.timeScale().setVisibleLogicalRange({ from: range.from - from, to: range.to - from });
        settling = 2;
      }
      sketch(base[known - 1]?.time + baseSeconds);
    };
    live.current = { draw, chart, zones };

    const moving = freeMoves(chart, series, host.current!, { isLog: () => look.isLog, isFull: () => isFull.current });
    moves.current = {
      ...moving,
      toLatest: () => {
        const count = countOn(size, played.current.count);
        const visible = chart.timeScale().getVisibleLogicalRange();
        const width = visible ? visible.to - visible.from : 150;
        const room = Math.max(2, width * 0.1);
        moving.fitPrice();
        draw(Math.max(0, count - Math.ceil(width) - STILL_CANDLES), count, { from: count - width + room, to: count + room });
      },
    };
    // Standing still, the whole test can be scrolled through, a part at a time
    const more = () => {
      const { isPlaying } = played.current;
      const count = countOn(size, played.current.count);
      const visible = chart.timeScale().getVisibleLogicalRange();
      if (isPlaying || !visible || last.current.count === 0) return;
      const { from, count: end } = last.current;
      const [left, right] = [from + visible.from, from + visible.to];
      if (!(left - EDGE < from && from > 0) && !(right + EDGE > end && end < count)) return;
      const until = Math.min(count, Math.max(1, Math.ceil(right) + STILL_CANDLES));
      draw(Math.max(0, Math.min(until - 1, Math.floor(left) - STILL_CANDLES)), until, { from: left, to: right });
    };
    const clock = () => (played.current.count > 0 ? base[played.current.count - 1].time + baseSeconds : 0);
    const stopPicking = listenForPick(chart, host.current!, () => pickingNow.current, i => endOf(candles, last.current.from + i, seconds, clock()));
    let frame = 0;
    const watch = () => {
      if (settling > 0) settling--; else more();
      const at = moving.place();
      const cutAt = pickingNow.current?.picker.at ?? null;
      placeCut(cut.current, chart, cutAt === null ? null : placeOfMoment(candles, cutAt, seconds) - last.current.from, at.axisWidth);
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
      stopPicking();
      moving.release();
      pen?.destroy();
      moves.current = null;
      live.current = null;
      chart.remove();
    };
  }, [ready, drawing, recipe, placed, tell, sketches, size, base, baseSeconds, digits]);

  useImperativeHandle(ref, () => {
    const isNarrow = () => (host.current?.clientWidth ?? 0) < 640;
    return {
      draw: (known, isPlaying) => {
        if (!live.current) return;
        const count = countOn(size, known);
        const { chart, draw, zones } = live.current;
        zones.set({ chosen: null });
        // Keeps the zoom that the user chose, and the newest candle where the user put it
        const visible = last.current.count > 0 ? chart.timeScale().getVisibleLogicalRange() : null;
        const width = visible ? Math.min(PLAYING_CANDLES, Math.max(20, visible.to - visible.from)) : isNarrow() ? 60 : 150;
        const before = visible && { from: visible.from + last.current.from, to: visible.to + last.current.from };
        const countBefore = countOn(size, played.current.count);
        const { close } = base[known - 1];
        if (isPlaying && !played.current.isPlaying) {
          if (before && roomAfter(before, countBefore) === null) moves.current?.fitPrice();
          else moves.current?.ready(last.current.count - last.current.from, close);
        }
        const back = before && known < played.current.count ? spanBack(before, count) : null;
        played.current = { count: known, isPlaying };
        draw(Math.max(0, count - (isPlaying ? PLAYING_CANDLES + 20 : STILL_CANDLES)), count, back ?? spanAt(before, countBefore, count, width));
        if (isPlaying) moves.current?.follow(last.current.count - last.current.from, close);
      },
      focus: (item, known) => {
        if (!live.current) return;
        const [count, opened, closed] = [countOn(size, known), placeOn(size, item.opened), placeOn(size, item.closed)];
        const width = Math.max(isNarrow() ? 50 : 110, (closed - opened) * 1.8);
        // With what led to it on the left
        const to = closed + width * 0.15;
        const until = Math.min(count, Math.ceil(to) + 300);
        played.current = { count: known, isPlaying: false };
        moves.current?.fitPrice();
        live.current.zones.set({ chosen: item });
        live.current.draw(Math.max(0, opened - STILL_CANDLES), until, { from: to - width, to });
      },
    };
  }, [size, base]);

  useEffect(() => { if (host.current) host.current.style.background = look.backgroundEnd ? `linear-gradient(${ready.colors.background}, ${look.backgroundEnd})` : look.background || ''; }, [look, ready]);

  return (
    <>
      <div ref={host} className="absolute inset-0" />
      {picking && <div ref={cut} className="rewind-cut" style={{ '--behind': ready.colors.background, visibility: 'hidden' } as React.CSSProperties} aria-hidden="true" />}
      <ChartControls moves={moves} place={place} full={full} />
    </>
  );
};
