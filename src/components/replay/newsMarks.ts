import { IChartApi, IPrimitivePaneRenderer, ISeriesPrimitive, Logical, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { Candle } from '../../replay/engine';
import { nameOf } from '../../news/news';
import { NewsEvent } from '../../news/types';
import { tr } from '../../i18n';

/** The events that fall in one candle. */
export interface NewsMark {
  index: number;
  events: NewsEvent[];
}

const DAY = 86400;
const isShut = (moment: number) => {
  const date = new Date(moment * 1000);
  const day = date.getUTCDay();
  const hour = date.getUTCHours();
  return day === 6 || (day === 5 && hour >= 22) || (day === 0 && hour < 22);
};

/** Puts each event on its candle. Coming ones go right of the last candle, where theirs will appear. */
export const placeNews = (events: NewsEvent[], candles: Candle[], seconds: number): NewsMark[] => {
  if (candles.length === 0) return [];
  const last = candles.length - 1;
  // Markets that rest at weekends get no candles then
  const rests = !candles.some(c => new Date(c.time * 1000).getUTCDay() === 6) && candles[last].time - candles[0].time > 7 * DAY;
  const byIndex = new Map<number, NewsEvent[]>();
  events.forEach(event => {
    if (event.time < candles[0].time) return;
    let index: number;
    if (event.time >= candles[last].time) {
      index = last;
      for (let t = candles[last].time + seconds; t <= event.time; t += seconds) if (!rests || (seconds >= DAY ? ![0, 6].includes(new Date(t * 1000).getUTCDay()) : !isShut(t))) index++;
    } else {
      let low = 0;
      let high = last;
      while (low < high) { // the last candle that began by then
        const middle = Math.ceil((low + high) / 2);
        if (candles[middle].time <= event.time) low = middle; else high = middle - 1;
      }
      index = event.time < candles[low].time + seconds ? low : low + 1; // in a gap, the next candle shows the reaction
    }
    byIndex.set(index, [...(byIndex.get(index) ?? []), event]);
  });
  return [...byIndex].map(([index, list]) => ({ index, events: list })).sort((a, b) => a.index - b.index);
};

const PILL_HEIGHT = 18;
const REACH = 10; // how near a pointer has to be, in pixels

/** Upright lines with a label at the foot of the chart. They are part of the canvas, so pictures of the chart have them too. */
export class NewsMarks implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private update: (() => void) | null = null;
  private marks: NewsMark[] = [];
  private color = '';
  private background = '';

  attached({ chart, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart as unknown as IChartApi;
    this.update = requestUpdate;
  }

  detached() {
    this.chart = null;
    this.update = null;
  }

  set(marks: NewsMark[], color: string, background: string) {
    Object.assign(this, { marks, color, background });
    this.update?.();
  }

  xOf(mark: NewsMark): number | null {
    return this.chart?.timeScale().logicalToCoordinate(mark.index as Logical) ?? null;
  }

  /** The mark under a pointer. */
  at(x: number): NewsMark | null {
    let nearest: NewsMark | null = null;
    let distance = REACH;
    this.marks.forEach(mark => {
      const markX = this.xOf(mark);
      if (markX === null || Math.abs(markX - x) > distance) return;
      distance = Math.abs(markX - x);
      nearest = mark;
    });
    return nearest;
  }

  paneViews() {
    // The lines go behind the candles, the labels in front
    return [
      { zOrder: () => 'bottom' as const, renderer: () => this.lines },
      { zOrder: () => 'top' as const, renderer: () => this.labels },
    ];
  }

  private inView(width: number) {
    return this.marks.flatMap(mark => { const x = this.xOf(mark); return x === null || x < 0 || x > width ? [] : [{ x, events: mark.events }]; });
  }

  private lines: IPrimitivePaneRenderer = {
    draw: target => target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.save();
      context.strokeStyle = this.color;
      context.globalAlpha = 0.7;
      context.setLineDash([2, 3]);
      this.inView(mediaSize.width).forEach(({ x }) => {
        context.beginPath();
        context.moveTo(Math.round(x) + 0.5, 0);
        context.lineTo(Math.round(x) + 0.5, mediaSize.height);
        context.stroke();
      });
      context.restore();
    }),
  };

  private labels: IPrimitivePaneRenderer = {
    draw: target => target.useMediaCoordinateSpace(({ context, mediaSize: { width, height } }) => {
      const shown = this.inView(width);
      context.save();
      context.font = '600 10px "Inter Variable", ui-sans-serif, system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.strokeStyle = this.color;
      let takenTo = -Infinity;
      shown.forEach(({ x, events }, i) => {
        const more = events.length > 1 ? ` +${events.length - 1}` : '';
        const next = shown[i + 1]?.x ?? Infinity;
        // The full name where there is room, else only the currency, else just the line
        const label = [tr(nameOf(events[0])) + more, events[0].currency].map(text => {
          const half = context.measureText(text).width / 2 + 6;
          return { text, half, middle: Math.max(half + 2, Math.min(x, width - half - 2)) };
        }).find(({ half, middle }, j) => middle - half > takenTo + 2 && (j === 1 || middle + half < next - 20));
        if (!label) return;
        takenTo = label.middle + label.half;
        const top = height - PILL_HEIGHT - 4;
        context.fillStyle = this.background;
        context.beginPath();
        context.roundRect(label.middle - label.half, top, label.half * 2, PILL_HEIGHT, PILL_HEIGHT / 2);
        context.fill();
        context.stroke();
        context.fillStyle = this.color;
        context.fillText(label.text, label.middle, top + PILL_HEIGHT / 2 + 0.5);
      });
      context.restore();
    }),
  };
}
