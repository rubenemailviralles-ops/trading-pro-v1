import type { IChartApi, ISeriesApi } from 'lightweight-charts';

const FREE_AFTER = 14; // px up or down before a drag also moves the price, so that a level drag keeps the automatic fit
const LONG_PRESS_MS = 230; // the library shows the crosshair after a press of 240 ms, and drags then move that instead
const USUAL_ROOM = 0.1; // share of the width kept free after the newest candle

export interface PriceRange { from: number; to: number }

/** The same range, moved or stretched. On a logarithmic scale equal distances on screen are equal ratios. */
export const changeRange = ({ from, to }: PriceRange, isLog: boolean, change: { shift?: number; stretch?: number }): PriceRange => {
  const canLog = isLog && from > 0 && to > 0;
  const [low, high] = canLog ? [Math.log(from), Math.log(to)] : [from, to];
  const size = high - low;
  const middle = (low + high) / 2 + size * (change.shift ?? 0);
  const half = (size * (change.stretch ?? 1)) / 2;
  return canLog ? { from: Math.exp(middle - half), to: Math.exp(middle + half) } : { from: middle - half, to: middle + half };
};

/** The candles in view, counted from the first one on the chart. */
export interface Span { from: number; to: number }

/** The room that the user left after the newest of these candles, or null while that candle is out of view. */
export const roomAfter = ({ from, to }: Span, count: number): number | null => {
  const room = to - count;
  return room >= -0.5 && room <= to - from - 1 ? room : null;
};
/** As wide as asked, with the newest candle as far across the screen as the user put it. */
export const spanAt = (before: Span | null, countBefore: number, count: number, width: number): Span => {
  const own = before && roomAfter(before, countBefore);
  const to = count + (before && own !== null ? own * (width / (before.to - before.from)) : Math.max(2, width * USUAL_ROOM));
  return { from: to - width, to };
};

/** After going back to an earlier candle: that one stays where it was, but leaves at least half the screen for what led to it. */
export const spanBack = (before: Span, count: number): Span | null => {
  const room = roomAfter(before, count);
  const width = before.to - before.from;
  const to = count + Math.min(room ?? 0, width / 2);
  return room === null ? null : { from: to - width, to };
};

/** Where the chart stands, for its buttons. */
export interface ChartPlace {
  isAuto: boolean; // the price scale fits itself to the candles
  isAtLatest: boolean;
  axisWidth: number;
  pricesHeight: number; // without the indicators below them
}

export const START_PLACE: ChartPlace = { isAuto: true, isAtLatest: true, axisWidth: 60, pricesHeight: 0 };
/** The old one if nothing changed, so that React has nothing to draw. */
export const samePlace = (old: ChartPlace, next: ChartPlace) => ((Object.keys(next) as (keyof ChartPlace)[]).every(k => old[k] === next[k]) ? old : next);

export interface ChartMoves {
  /** Scrolls to the newest candle and fits the price scale to it. */
  toLatest: () => void;
  /** The candles in view now. */
  span: () => Span | null;
  /** Before playing: a chart on which the newest price is out of view goes back to fitting the prices. */
  ready: (count: number, price: number) => void;
  /**
   * Keeps the newest candle where the user put it, given what was in view before it came and how many candles there
   * were. Brings it back if it was out of view, and the price to the middle if it left.
   */
  follow: (count: number, price: number, before?: Span | null, countBefore?: number) => void;
  fitPrice: () => void;
  /** Above 1 shows more candles, below 1 fewer. */
  zoom: (by: number) => void;
  place: () => ChartPlace;
  release: () => void;
}

/**
 * Moving around a chart in every direction. The library only moves the price once its scale is off automatic, and on a
 * touch screen leaves every drag up or down to the page.
 */
export const freeMoves = (chart: IChartApi, series: ISeriesApi<any>, host: HTMLElement, { isLog, isFull }: { isLog: () => boolean; isFull: () => boolean }): ChartMoves => {
  const scale = () => series.priceScale();
  const time = chart.timeScale();
  /** False while a drawing holds the chart still. */
  const dragging = () => { const { handleScroll } = chart.options(); return typeof handleScroll === 'object' && handleScroll.pressedMouseMove && handleScroll; };
  const paneHeight = () => chart.panes()[0]?.getHeight() ?? 0;
  const change = (by: { shift?: number; stretch?: number }, from = scale().getVisibleRange()) => {
    if (from) scale().setVisibleRange(changeRange(from, isLog(), by));
  };
  const inside = (e: MouseEvent) => {
    const box = host.getBoundingClientRect();
    const y = e.clientY - box.top;
    return { isOnAxis: e.clientX - box.left > box.width - scale().width(), isInPrices: y >= 0 && y < paneHeight() };
  };

  const pointers = new Set<number>();
  let drag: { id: number; x: number; y: number; at: number; range: PriceRange | null } | null = null;
  let isCrosshairHeld = false; // after a long press, until the next tap

  const onDown = (e: PointerEvent) => {
    pointers.add(e.pointerId);
    const { isOnAxis, isInPrices } = inside(e);
    const now = dragging();
    if (e.pointerType === 'touch' && now) {
      const vertTouchDrag = isFull() || isOnAxis || !scale().options().autoScale;
      if (now.vertTouchDrag !== vertTouchDrag) chart.applyOptions({ handleScroll: { vertTouchDrag } });
    }
    drag = pointers.size === 1 && e.button === 0 && !isOnAxis && isInPrices && scale().options().autoScale
      ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), range: null } : null;
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    // A drawing that is being placed or moved holds the chart still
    if (!dragging() || isCrosshairHeld) { drag = null; return; }
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    if (e.pointerType === 'touch' && Math.hypot(dx, dy) > 5 && drag.at > 0) {
      if (performance.now() - drag.at > LONG_PRESS_MS) { isCrosshairHeld = true; drag = null; return; }
      drag.at = 0;
    }
    if (!drag.range) {
      if (Math.abs(dy) < FREE_AFTER) return;
      drag.range = scale().getVisibleRange();
      drag.y = e.clientY;
      return;
    }
    change({ shift: (e.clientY - drag.y) / Math.max(1, paneHeight()) }, drag.range);
  };
  const onEnd = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (drag?.id !== e.pointerId) return;
    if (e.type === 'pointerup' && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) isCrosshairHeld = e.pointerType === 'touch' && drag.at > 0 && performance.now() - drag.at > LONG_PRESS_MS;
    drag = null;
  };
  /** The wheel over the prices stretches them, as elsewhere it does with the time. */
  const onWheel = (e: WheelEvent) => {
    const { isOnAxis, isInPrices } = inside(e);
    if (!isOnAxis || !isInPrices || e.deltaY === 0) return;
    e.preventDefault();
    e.stopPropagation();
    change({ stretch: Math.exp(Math.max(-0.3, Math.min(0.3, e.deltaY / 600))) });
  };
  host.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onEnd, true);
  window.addEventListener('pointercancel', onEnd, true);
  host.addEventListener('wheel', onWheel, { capture: true, passive: false });

  const span = (): Span | null => time.getVisibleLogicalRange();
  /** An automatic scale always shows it. */
  const isPriceInView = (price: number) => {
    if (scale().options().autoScale) return true;
    const y = series.priceToCoordinate(price);
    return y !== null && y >= paneHeight() * 0.05 && y <= paneHeight() * 0.95;
  };
  const fitPrice = () => scale().applyOptions({ autoScale: true });
  return {
    fitPrice,
    toLatest: () => { fitPrice(); time.scrollToRealTime(); },
    span,
    ready: (count, price) => {
      const now = span();
      if (!now || roomAfter(now, count) === null || !isPriceInView(price)) fitPrice();
    },
    follow: (count, price, before = span(), countBefore = count) => {
      const now = span();
      if (now) {
        const next = spanAt(before, countBefore, count, now.to - now.from);
        if (Math.abs(next.to - now.to) > 0.01) time.setVisibleLogicalRange(next);
      }
      if (isPriceInView(price)) return;
      const y = series.priceToCoordinate(price);
      const height = paneHeight();
      if (y !== null && height > 0) change({ shift: (height / 2 - y) / height });
    },
    zoom: by => {
      const range = time.getVisibleLogicalRange();
      if (!range) return;
      // The newest candle stays where it is while it is in view, else the middle does
      const gap = -time.scrollPosition();
      const anchor = gap <= 0 ? range.to + gap : (range.from + range.to) / 2;
      time.setVisibleLogicalRange({ from: anchor - (anchor - range.from) * by, to: anchor + (range.to - anchor) * by });
    },
    place: () => ({ isAuto: scale().options().autoScale, isAtLatest: time.scrollPosition() > -1, axisWidth: scale().width(), pricesHeight: paneHeight() }),
    release: () => {
      host.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onEnd, true);
      window.removeEventListener('pointercancel', onEnd, true);
      host.removeEventListener('wheel', onWheel, true);
    },
  };
};
