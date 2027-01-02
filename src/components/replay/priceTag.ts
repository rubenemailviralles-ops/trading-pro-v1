import type { IPrimitivePaneRenderer, ISeriesApi, ISeriesPrimitive, SeriesAttachedParameter, SeriesType, Time } from 'lightweight-charts';
import { isLightColor } from '../../replay/chartLook';

const FONT = '"Inter Variable", ui-sans-serif, system-ui, sans-serif';

/** Where the label goes: the price stays level with its line, and the time is below it, or above it where there is no room. */
export const placeTag = (y: number, height: number, fontSize: number, hasTime: boolean) => {
  const line = Math.round(fontSize * 17 / 12); // as high as the chart's own labels
  const priceTop = Math.round(y - line / 2);
  const isAbove = hasTime && priceTop + line * 2 > height;
  return { line, priceTop, timeTop: isAbove ? priceTop - line : priceTop + line, top: isAbove ? priceTop - line : priceTop, height: hasTime ? line * 2 : line };
};

/**
 * The last price on the price scale with the time left on the candle under it, in one label. The chart draws it
 * together with the candles, so it never trails behind the price.
 */
export class PriceTag implements ISeriesPrimitive<Time> {
  private series: ISeriesApi<SeriesType> | null = null;
  private update: (() => void) | null = null;
  private left: string | null = null;
  private fontSize = 11;
  private isOn = false;

  attached({ series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.series = series;
    this.update = requestUpdate;
  }

  detached() {
    this.series = null;
    this.update = null;
  }

  /** Takes the place of the chart's own price label while it is on. */
  show(isOn: boolean, fontSize: number) {
    this.isOn = isOn;
    this.fontSize = fontSize;
    this.series?.applyOptions({ lastValueVisible: !isOn });
    this.update?.();
  }

  setLeft(left: string | null) {
    if (left === this.left) return;
    this.left = left;
    this.update?.();
  }

  priceAxisPaneViews() {
    return [{ zOrder: () => 'normal' as const, renderer: () => this.label }]; // the price at the crosshair stays on top
  }

  private label: IPrimitivePaneRenderer = {
    draw: target => target.useMediaCoordinateSpace(({ context, mediaSize: { width, height } }) => {
      const last = this.isOn && this.series?.lastValueData(true);
      if (!last || last.noData !== false) return;
      const y = this.series!.priceToCoordinate(last.price);
      if (y === null || y < 0 || y > height) return;
      const { fontSize, left } = this;
      const tag = placeTag(y, height, fontSize, left !== null);
      const x = 6 + fontSize * 5 / 12; // where the other prices on the scale begin
      context.save();
      context.fillStyle = last.color;
      context.beginPath();
      context.roundRect(0, tag.top, width, tag.height, [0, 2, 2, 0]);
      context.fill();
      context.fillStyle = isLightColor(last.color) ? '#000000' : '#ffffff';
      context.textAlign = 'left';
      context.textBaseline = 'middle';
      context.font = `600 ${fontSize}px ${FONT}`;
      context.fillText(this.series!.priceFormatter().format(last.price), x, tag.priceTop + tag.line / 2 + 0.5);
      if (left !== null) {
        context.font = `${fontSize}px ${FONT}`;
        context.fillText(left, x, tag.timeTop + tag.line / 2 - 0.5);
      }
      context.restore();
    }),
  };
}
