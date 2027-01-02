import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IChartApi, ISeriesApi, LineStyle } from 'lightweight-charts';
import { type Drawing, DrawingManager } from 'lightweight-charts-drawing';
import { resolveLook, useChartLook } from '../../replay/chartLook';
import { Candle } from '../../replay/engine';
import { readIndicators, readRecipes, shownIndicators } from '../../replay/indicators';
import { openedAt } from '../../replay/live';
import { Market, Timeframe } from '../../replay/markets';
import { loadBefore, loadLatest } from '../../replay/prices';
import { openChart, type Place, readCharts } from '../../replay/savedCharts';
import { offsetText, zonedText, zoneOf } from '../../replay/timezone';
import { positionOf, tradeOf } from '../../replay/useDrawings'; // also sets how drawings look by default
import { SnapshotKind, snapshotMarket, snapshotTimeframe } from '../../snapshots';
import { LiveTrade } from '../../types';
import { SnapshotJob } from '../../useSnapshots';
import { signedR } from '../shell/Today';
import { ChartMarker, Level, ReplayChart } from './ReplayChart';
import { tr } from '../../i18n';

const WIDTH = 960;
const HEADER = 36;
const HEIGHT = 540;
const QUALITY = 0.72;
const MIN_CANDLES = 20;
const VISIBLE = 70;
const MAX_VISIBLE = 320;
const MIN_BOX = 9; // candles that a closed trade is wide at least
const OPEN_BOX = 22; // candles that the drawing of a new trade reaches ahead
const DRAW_LIMIT_MS = 8000; // a picture without a slow indicator is better than none
const FONT = '"Inter Variable", ui-sans-serif, system-ui, sans-serif';

const NO_OP = () => {};

/** The candles as they were at a moment, with enough before it for the indicators. */
const loadCandles = async (market: Market, timeframe: Timeframe, at: number): Promise<Candle[]> => {
  const start = Math.floor(at / timeframe.seconds) * timeframe.seconds;
  const isNear = Date.now() / 1000 - at < timeframe.seconds * 700;
  const candles = isNear ? await loadLatest(market, timeframe) : await loadBefore(market, timeframe, start + timeframe.seconds);
  return candles.filter(c => c.time <= start);
};

/** Trades are logged to the minute, so the end of that minute is what counts. */
const endOfMinute = (at: number) => Math.floor(at / 60) * 60 + 59;

interface SnapshotCameraProps {
  job: SnapshotJob;
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onDone: (job: SnapshotJob, image: string | null) => void;
}

/** Draws the chart of a trade out of sight, the way the live chart shows it, and takes one picture of it. */
export const SnapshotCamera: React.FC<SnapshotCameraProps> = ({ job, onDone, ...app }) => {
  const [candles, setCandles] = useState<Candle[] | null>(null);
  const [market] = useState(() => snapshotMarket(job.trade.pair, job.trade.chart?.marketId));
  const [timeframe] = useState(snapshotTimeframe);
  const isDone = useRef(false);
  const finish = useCallback((image: string | null) => {
    if (isDone.current) return;
    isDone.current = true;
    onDone(job, image);
  }, [job, onDone]);

  useEffect(() => {
    let isStale = false;
    if (!market) return finish(null);
    loadCandles(market, timeframe, endOfMinute(job.at)).then(
      loaded => { if (!isStale) { if (loaded.length < MIN_CANDLES) finish(null); else setCandles(loaded); } },
      e => { if (!isStale) { console.error('Could not load prices for a chart picture', e); finish(null); } },
    );
    return () => { isStale = true; };
  }, [market, timeframe, job, finish]);

  if (!market || !candles) return null;
  return <Studio trade={job.trade} kind={job.kind} at={job.at} market={market} timeframe={timeframe} candles={candles} onPicture={finish} {...app} />;
};

/** Takes a picture of a finished practice trade from the candles that the replay had on screen. */
export const ReplayCamera: React.FC<Omit<StudioProps, 'kind' | 'place'>> = props => {
  const [first] = useState(props); // the replay goes on meanwhile
  return <Studio {...first} kind="close" place="replay" />;
};

interface StudioProps extends Omit<SnapshotCameraProps, 'job' | 'onDone'> {
  trade: LiveTrade;
  kind: SnapshotKind;
  at: number;
  market: Market;
  timeframe: Timeframe;
  candles: Candle[];
  /** In a replay, trades happen as a candle of this many seconds ends */
  step?: number;
  place?: Place;
  /** Whose indicators are in the picture */
  indicatorsSetting?: string;
  onPicture: (image: string | null) => void;
}

const Studio: React.FC<StudioProps> = ({ trade, kind, at, market, timeframe, candles, step = 0, place = 'live' as Place, indicatorsSetting, onPicture, isLight, winColor, lossColor }) => {
  const look = useChartLook();
  const [recipes] = useState(readRecipes);
  const [indicators] = useState(() => shownIndicators(readIndicators(recipes, indicatorsSetting)));
  const colors = resolveLook(look, { isLight, winColor, lossColor });
  const chart = useRef<IChartApi | null>(null);
  const waiting = useRef(new Set(indicators.map(i => i.key)));
  const isClose = kind === 'close';
  const candleOf = (moment: number) => Math.floor((moment - step) / timeframe.seconds) * timeframe.seconds;
  const stop = isClose ? trade.chart?.stop ?? trade.stopLoss : trade.stopLoss;
  const entryAt = Math.max(candleOf(openedAt(trade)), candles[0].time);

  // The trade itself, drawn as the long or short position that the trader knows from the chart
  const [box] = useState(() => positionOf(
    { direction: trade.direction, entry: trade.entryPrice, stop: trade.stopLoss, target: trade.takeProfit }, entryAt,
    isClose ? Math.max(candleOf(at), entryAt + MIN_BOX * timeframe.seconds) : entryAt + OPEN_BOX * timeframe.seconds,
    { win: winColor, loss: lossColor },
  ));
  const hasBox = box !== null;
  const lines = [
    { title: 'Entry', price: trade.entryPrice, color: colors.text, isLine: !hasBox },
    // A stop that was moved is no longer the edge of the drawing
    { title: 'Stop', price: stop, color: lossColor, isLine: !hasBox || stop !== trade.stopLoss },
    { title: 'Target', price: trade.takeProfit, color: winColor, isLine: !hasBox },
    { title: 'Exit', price: isClose ? trade.exitPrice : undefined, color: colors.crosshair, isLine: true },
  ].filter((line): line is { title: string; price: number; color: string; isLine: boolean } => Boolean(line.price));
  // Only keeps these prices in view. The lines themselves are drawn on the chart, as page elements are not in the picture
  const levels = useMemo((): Level[] => [...lines, { title: 'firstStop', price: trade.stopLoss ?? trade.entryPrice }].map(({ title, price }) => ({ name: title as Level['name'], price, label: '', isDraggable: false })), [trade]);
  const markers = useMemo((): ChartMarker[] => {
    const opened = candleOf(openedAt(trade));
    return [
      ...(opened >= candles[0].time ? [{ time: opened, direction: trade.direction, text: '' }] : []),
      ...(isClose ? [{ time: candleOf(at), direction: trade.direction, text: '', isExit: true }] : []),
    ];
  }, [trade, candles]);

  const take = useCallback(() => {
    if (!chart.current) return onPicture(null);
    try {
      onPicture(develop(chart.current.takeScreenshot(true)));
    } catch (e) {
      console.error('Could not take a chart picture', e);
      onPicture(null);
    }
  }, []);

  /** Puts the chart on its background, below a line that says which trade it is. */
  const develop = (shot: HTMLCanvasElement): string => {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext('2d')!;
    const fill = context.createLinearGradient(0, 0, 0, HEIGHT);
    fill.addColorStop(0, colors.background);
    fill.addColorStop(1, look.backgroundEnd || colors.background);
    context.fillStyle = fill;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.imageSmoothingQuality = 'high';
    context.drawImage(shot, 0, HEADER, WIDTH, HEIGHT - HEADER);

    const price = (value: number) => Number(value.toFixed(market.digits)).toString();
    const r = isClose && trade.rMultiple !== undefined ? `, ${signedR(trade.rMultiple)}` : '';
    const action = isClose ? `Closed${trade.exitPrice ? ` at ${price(trade.exitPrice)}` : ''}${r}` : `${trade.direction === 'long' ? 'Bought' : 'Sold'} at ${price(trade.entryPrice)}`;
    context.fillStyle = colors.text;
    context.textBaseline = 'middle';
    context.font = `600 15px ${FONT}`;
    context.fillText(`${trade.pair}  ${timeframe.label}  ${tr(action)}`, 12, HEADER / 2);
    context.font = `13px ${FONT}`;
    context.textAlign = 'right';
    const when = zonedText(at, look.timezone, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    context.fillText(`${when} ${offsetText(look.timezone, at)}`, WIDTH - 12, HEADER / 2);

    const webp = canvas.toDataURL('image/webp', QUALITY);
    // Safari cannot write WebP and would give back a PNG of many times the size
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', QUALITY);
  };

  const attach = useCallback((created: IChartApi, series: ISeriesApi<any>) => {
    chart.current = created;
    lines.forEach(({ title, price, color, isLine }) => series.createPriceLine({ title: tr(title), price, color, lineWidth: 1, lineStyle: title === 'Entry' ? LineStyle.Solid : LineStyle.Dashed, lineVisible: isLine, axisLabelVisible: true }));
    const isIntraday = timeframe.seconds < 86400;
    const managerOf = (bars: Candle[]) => new DrawingManager(created, series, {
      bars: () => bars as any,
      timeInfo: () => ({ timeZone: isIntraday ? zoneOf(look.timezone) : 'UTC', intraday: isIntraday }),
      clampToPane: true,
    });
    // From the prices, the drawing works out by itself how the trade went, which can differ from what really happened.
    // So it gets candles without prices. The line to the exit tells the real result. Named prices are on the axis already.
    const tradeLayer = managerOf(candles.map(c => ({ ...c, open: NaN, high: NaN, low: NaN, close: NaN })));
    tradeLayer.axisViews = () => ({ price: [], time: [] });
    if (box) tradeLayer.importJSON(JSON.stringify([box]));
    if (isClose && trade.exitPrice && candleOf(at) > entryAt) {
      tradeLayer.add({
        id: 'result', kind: 'trend-line', points: [{ time: entryAt, price: trade.entryPrice }, { time: candleOf(at), price: trade.exitPrice }],
        style: { color: colors.text, lineWidth: 2, lineStyle: 'dashed' },
      } as unknown as Drawing);
    }
    const drawings = managerOf(candles);
    // The trader may have drawn this very trade already
    const isThisTrade = (d: Drawing) => { const drawn = tradeOf(d); return drawn?.direction === trade.direction && Math.abs(drawn.entry - trade.entryPrice) < 2 / 10 ** market.digits; };
    const own = ((openChart(readCharts(), place, market.id)?.drawings ?? []) as Drawing[]).filter(d => !box || !isThisTrade(d));
    drawings.importJSON(JSON.stringify(own));
    return () => {
      drawings.destroy();
      tradeLayer.destroy();
      chart.current = null;
    };
  }, []);

  // Runs after the chart has its candles, as effects of children go first
  useEffect(() => {
    const fromEntry = candles.length - candles.findIndex(c => c.time >= candleOf(openedAt(trade))) + 15;
    const count = isClose && fromEntry > VISIBLE && fromEntry <= MAX_VISIBLE ? fromEntry : VISIBLE;
    chart.current?.timeScale().setVisibleLogicalRange({ from: candles.length - count, to: candles.length + (isClose ? Math.max(14, Math.round(count / 10)) : OPEN_BOX + 3) });
    const limit = setTimeout(take, DRAW_LIMIT_MS);
    if (waiting.current.size === 0) requestAnimationFrame(() => requestAnimationFrame(take));
    return () => clearTimeout(limit);
  }, []);

  const [drawn] = useState(() => openChart(readCharts(), place, market.id)?.drawings);
  const onIndicatorDrawn = useCallback((key: string) => {
    waiting.current.delete(key);
    if (waiting.current.size === 0) requestAnimationFrame(() => requestAnimationFrame(take));
  }, []);

  return (
    <div aria-hidden="true" inert className="fixed top-0 pointer-events-none" style={{ left: -WIDTH * 2, width: WIDTH, height: HEIGHT - HEADER }}>
      <ReplayChart
        viewKey="snapshot" candles={candles} digits={market.digits} seconds={timeframe.seconds} pair={market.pair} levels={levels} markers={markers}
        indicators={indicators} recipes={recipes} drawings={drawn} isLight={isLight} winColor={winColor} lossColor={lossColor}
        onReady={attach} onMoveLevel={NO_OP} onIndicatorFailed={onIndicatorDrawn}
      />
    </div>
  );
};
