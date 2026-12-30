import type { AutoscaleInfo, IChartApi, IPrimitivePaneRenderer, ISeriesApi, ISeriesPrimitive, Logical, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { StrategyTrade } from '../../replay/strategy';

/** A tested trade with its place among the candles. */
export interface PlacedTrade {
  trade: StrategyTrade;
  opened: number;
  closed: number;
  stops: { at: number; price: number }[];
}

/** The candle that a moment falls in, or the last one before it. */
export const indexAt = (candles: { time: number }[], time: number): number => {
  let [low, high] = [0, candles.length - 1];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (candles[middle].time <= time) low = middle; else high = middle - 1;
  }
  return low;
};

export const placeTrades = (trades: StrategyTrade[], candles: { time: number }[], seconds: number): PlacedTrade[] => trades.map(trade => {
  const { position, exit, reason } = trade;
  const isAtOpen = reason === 'signal' || reason === 'rule' || reason === 'time';
  return {
    trade, opened: indexAt(candles, position.openedAt),
    // Levels are hit during a candle, and count from its end. An opposite signal closes at a candle's start.
    closed: indexAt(candles, isAtOpen ? exit.time : exit.time - seconds),
    stops: trade.stops.map(s => ({ at: indexAt(candles, s.time), price: s.price })),
  };
});

/** How many of the trades have closed once this many candles are known. */
export const closedBy = (placed: PlacedTrade[], count: number): number => {
  let [low, high] = [0, placed.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (placed[middle].closed < count) low = middle + 1; else high = middle;
  }
  return low;
};

interface View { from: number; count: number; up: string; down: string; text: string; background: string; chosen: PlacedTrade | null }

/** Trades as coloured zones: what was risked, what was aimed for, where the stop went and how it ended. */
export class TradeZones implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<'Candlestick'> | null = null;
  private view: View = { from: 0, count: 0, up: '', down: '', text: '', background: '', chosen: null };

  constructor(private readonly placed: PlacedTrade[]) {}

  attached({ chart, series }: SeriesAttachedParameter<Time>) {
    this.chart = chart as unknown as IChartApi;
    this.series = series as unknown as ISeriesApi<'Candlestick'>;
  }

  detached() {
    this.chart = null;
    this.series = null;
  }

  /** Which candles are on the chart: the first of them and how many have been played. Drawn with the next change of the candles. */
  set(view: Partial<View>) { Object.assign(this.view, view); }

  /** Keeps the levels of the trade that matters now in view. */
  autoscaleInfo(): AutoscaleInfo | null {
    const { placed, view } = this;
    const last = placed[closedBy(placed, view.count)];
    const shown = view.chosen ?? (last && last.opened < view.count ? last : null);
    if (!shown) return null;
    const { entry, initialStop, target } = shown.trade.position;
    const risk = Math.abs(entry - initialStop);
    // A far target must not squash the candles
    const prices = [entry, initialStop, ...(target !== null && Math.abs(target - entry) <= risk * 6 ? [target] : [])];
    return { priceRange: { minValue: Math.min(...prices), maxValue: Math.max(...prices) } };
  }

  paneViews() {
    return [
      { zOrder: () => 'bottom' as const, renderer: () => this.zones },
      { zOrder: () => 'top' as const, renderer: () => this.results },
    ];
  }

  private inView(width: number) {
    const { chart, series, placed, view } = this;
    if (!chart || !series) return [];
    const scale = chart.timeScale();
    const x = (index: number) => scale.logicalToCoordinate((index - view.from) as Logical);
    const left = scale.coordinateToLogical(0) ?? 0;
    const right = scale.coordinateToLogical(width) ?? 0;
    const shown: { item: PlacedTrade; isOpen: boolean; x: (index: number) => number; y: (price: number) => number }[] = [];
    for (let i = closedBy(placed, Math.floor(left) + view.from); i < placed.length; i++) {
      const item = placed[i];
      if (item.opened >= view.count || item.opened - view.from > right) break;
      shown.push({ item, isOpen: item.closed >= view.count, x: index => x(index) ?? 0, y: price => series.priceToCoordinate(price) ?? 0 });
    }
    return shown;
  }

  private zones: IPrimitivePaneRenderer = {
    draw: target => target.useMediaCoordinateSpace(({ context: c, mediaSize }) => {
      const { up, down, count } = this.view;
      c.save();
      this.inView(mediaSize.width).forEach(({ item: { trade, opened, closed, stops }, isOpen, x, y }) => {
        const { entry, initialStop, target } = trade.position;
        const end = isOpen ? count - 1 : closed;
        const [from, to] = [x(opened), Math.max(x(end), x(opened) + 2)];
        const goal = target ?? (trade.r > 0 && !isOpen ? trade.exit.price : null);
        c.globalAlpha = 0.16;
        c.fillStyle = down;
        c.fillRect(from, Math.min(y(entry), y(initialStop)), to - from, Math.abs(y(entry) - y(initialStop)));
        if (goal !== null) {
          c.fillStyle = up;
          c.fillRect(from, Math.min(y(entry), y(goal)), to - from, Math.abs(y(entry) - y(goal)));
        }
        // Where the stop was, step by step
        c.globalAlpha = 0.9;
        c.strokeStyle = down;
        c.lineWidth = 1.25;
        c.beginPath();
        stops.forEach((s, i) => {
          if (s.at > end) return;
          if (i === 0) c.moveTo(from, y(s.price)); else c.lineTo(x(s.at), y(s.price));
          c.lineTo(x(Math.min(end, stops[i + 1]?.at ?? end)), y(s.price));
        });
        c.stroke();
        c.strokeStyle = this.view.text;
        c.globalAlpha = 0.6;
        c.setLineDash([3, 3]);
        c.beginPath();
        c.moveTo(from, y(entry));
        c.lineTo(to, y(entry));
        c.stroke();
        c.setLineDash([]);
      });
      c.restore();
    }),
  };

  private results: IPrimitivePaneRenderer = {
    draw: target => target.useMediaCoordinateSpace(({ context: c, mediaSize }) => {
      const { up, down, background } = this.view;
      c.save();
      c.font = '600 10.5px "Inter Variable", ui-sans-serif, system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      let takenTo = -Infinity;
      this.inView(mediaSize.width).forEach(({ item: { trade, opened, closed }, isOpen, x, y }) => {
        const isLong = trade.position.direction === 'long';
        const [atX, atY] = [x(opened), y(trade.position.entry)];
        c.fillStyle = isLong ? up : down;
        c.beginPath();
        c.moveTo(atX - 2, atY);
        c.lineTo(atX - 10, atY - 5);
        c.lineTo(atX - 10, atY + 5);
        c.fill();
        if (isOpen) return;
        const [endX, endY] = [x(closed), y(trade.exit.price)];
        c.fillStyle = trade.r > 0 ? up : down;
        c.beginPath();
        c.arc(endX, endY, 3.5, 0, 7);
        c.fill();
        const label = `${trade.r > 0 ? '+' : ''}${trade.r.toFixed(1)}R`;
        const half = c.measureText(label).width / 2 + 6;
        if (endX - half < takenTo) return; // no room for it beside the one before
        takenTo = endX + half + 2;
        const top = Math.max(4, Math.min(mediaSize.height - 22, (trade.exit.price > trade.position.entry ? endY - 26 : endY + 8)));
        c.fillStyle = background;
        c.beginPath();
        c.roundRect(endX - half, top, half * 2, 18, 9);
        c.fill();
        c.strokeStyle = c.fillStyle = trade.r > 0 ? up : down;
        c.stroke();
        c.fillText(label, endX, top + 9.5);
      });
      c.restore();
    }),
  };
}
