import type { AutoscaleInfo, IChartApi, IPrimitivePaneRenderer, ISeriesApi, ISeriesPrimitive, Logical, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { Frame, placeOn, startOf } from '../../replay/frames';
import { StrategyTrade } from '../../replay/strategy';
import { Mark, Story, Teller } from '../../replay/story';
import { tr } from '../../i18n';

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

/** The newest trade whose signal is there once this many candles are known. It can still have to open. */
export const newestTrade = (placed: PlacedTrade[], count: number): PlacedTrade | null => {
  const next = closedBy(placed, count);
  return placed[next] && placed[next].opened <= count ? placed[next] : placed[next - 1] ?? null;
};

/** `from` is the first candle on this chart. `count` is how many of the tested candles are known on it. */
interface View { from: number; count: number; up: string; down: string; text: string; background: string; chosen: PlacedTrade | null }

/**
 * Trades as coloured zones: what was risked, what was aimed for, where the stop went and how it ended, with what the
 * strategy saw before it opened them. Places are those of the tested candles, whatever size this chart shows.
 */
export class TradeZones implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<'Candlestick'> | null = null;
  private view: View = { from: 0, count: 0, up: '', down: '', text: '', background: '', chosen: null };

  constructor(private readonly placed: PlacedTrade[], private readonly frame: Frame, private readonly tell: Teller) {}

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

  /** The trade that is explained: the one picked, or else the newest whose signal is there */
  private told(): PlacedTrade | null {
    const { placed, view } = this;
    return view.chosen ?? newestTrade(placed, view.count);
  }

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
    const { chart, series, placed, view, frame } = this;
    if (!chart || !series) return [];
    const scale = chart.timeScale();
    const x = (index: number) => scale.logicalToCoordinate((placeOn(frame, index) - view.from) as Logical);
    const left = scale.coordinateToLogical(0) ?? 0;
    const right = scale.coordinateToLogical(width) ?? 0;
    const shown: { item: PlacedTrade; isOpen: boolean; x: (index: number) => number; y: (price: number) => number }[] = [];
    for (let i = closedBy(placed, startOf(frame, Math.max(0, Math.floor(left) + view.from))); i < placed.length; i++) {
      const item = placed[i];
      // The setup is there as soon as the signal candle has closed, one candle before the trade
      if (item.opened > view.count || placeOn(frame, item.opened) - view.from > right + 1) break;
      shown.push({ item, isOpen: item.closed >= view.count, x: index => x(index) ?? 0, y: price => series.priceToCoordinate(price) ?? 0 });
    }
    return shown;
  }

  private drawMarks(c: CanvasRenderingContext2D, marks: Mark[], isNow: boolean, width: number, x: (index: number) => number, y: (price: number) => number) {
    const { up, down, text, background } = this.view;
    const colors = { up, down, plain: '#3b82f6' };
    const strength = isNow ? 1 : 0.45;
    c.lineWidth = 1.25;
    marks.filter(mark => mark.seconds >= this.frame.seconds).forEach(mark => {
      if (mark.kind === 'dot') {
        c.globalAlpha = strength;
        c.strokeStyle = text;
        c.beginPath();
        c.arc(x(mark.at), y(mark.price), 5, 0, 7);
        c.stroke();
        return;
      }
      const half = Math.max(1.5, (x(mark.from + 1) - x(mark.from)) / 2);
      const [from, to] = [x(mark.from) - half, x(mark.to) + half];
      if (to < 0 || from > width) return;
      c.fillStyle = c.strokeStyle = colors[mark.tone];
      let top: number;
      if (mark.kind === 'box') {
        const [high, low] = [y(mark.high), y(mark.low)];
        c.globalAlpha = 0.1 * strength;
        c.fillRect(from, high, to - from, Math.max(1, low - high));
        c.globalAlpha = 0.75 * strength;
        c.strokeRect(from, high, to - from, Math.max(1, low - high));
        top = high;
      } else {
        c.globalAlpha = 0.9 * strength;
        c.setLineDash([5, 3]);
        c.beginPath();
        c.moveTo(from, y(mark.price));
        c.lineTo(to, y(mark.endPrice ?? mark.price));
        c.stroke();
        c.setLineDash([]);
        top = mark.tone === 'down' ? y(mark.price) + 18 : y(mark.price);
      }
      if (!isNow || !mark.label) return;
      c.globalAlpha = 1;
      c.font = '600 10.5px "Inter Variable", ui-sans-serif, system-ui, sans-serif';
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      const words = tr(mark.label);
      const wide = c.measureText(words).width;
      const at = Math.max(4, Math.min(width - wide - 84, from));
      c.globalAlpha = 0.85;
      c.fillStyle = background;
      c.fillRect(at - 2, top - 16, wide + 4, 14);
      c.globalAlpha = 1;
      c.fillStyle = colors[mark.tone];
      c.fillText(words, at, top - 9);
    });
    c.globalAlpha = 1;
  }

  /** A light bar behind the candle that gave the signal */
  private drawSignal(c: CanvasRenderingContext2D, { signal }: Story, isNow: boolean, height: number, x: (index: number) => number) {
    if (!isNow) return;
    const at = x(signal);
    const wide = Math.max(4, Math.abs(x(signal) - x(Math.max(0, signal - 1))));
    c.globalAlpha = 0.12;
    c.fillStyle = this.view.text;
    c.fillRect(at - wide / 2, 0, wide, height);
    c.globalAlpha = 0.9;
    c.font = '600 10.5px "Inter Variable", ui-sans-serif, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(tr('Signal'), at, height - 12);
    c.globalAlpha = 1;
  }

  private zones: IPrimitivePaneRenderer = {
    draw: target => target.useMediaCoordinateSpace(({ context: c, mediaSize }) => {
      const { up, down, count } = this.view;
      const now = this.told();
      c.save();
      const items = this.inView(mediaSize.width);
      items.forEach(({ item, isOpen, x, y }) => {
        const story = this.tell(item.trade, item.opened, item.closed);
        this.drawMarks(c, isOpen ? story.marks : [...story.marks, ...story.exitMarks], item === now, mediaSize.width, x, y);
        this.drawSignal(c, story, item === now, mediaSize.height, x);
      });
      items.filter(({ item }) => item.opened < count).forEach(({ item: { trade, opened, closed, stops }, isOpen, x, y }) => {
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
      const { up, down, background, count } = this.view;
      c.save();
      c.font = '600 10.5px "Inter Variable", ui-sans-serif, system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      let takenTo = -Infinity;
      this.inView(mediaSize.width).filter(({ item }) => item.opened < count).forEach(({ item: { trade, opened, closed }, isOpen, x, y }) => {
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
