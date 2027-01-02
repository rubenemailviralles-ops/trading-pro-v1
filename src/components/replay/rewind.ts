import type { IChartApi, MouseEventParams, Time } from 'lightweight-charts';
import { lastUpTo } from '../../replay/compare';
import { Candle } from '../../replay/engine';

/** The moment to go back to while the user looks for it. All charts show the same one. */
export interface Picker {
  /** Everything up to here stays. Null until the user has pointed at a candle. */
  at: number | null;
  put: (at: number | null) => void;
  join: (notify: () => void) => () => void;
}

export const createPicker = (): Picker => {
  const listeners = new Set<() => void>();
  const picker: Picker = {
    at: null,
    put: at => { if (at !== picker.at) { picker.at = at; listeners.forEach(notify => notify()); } },
    join: notify => { listeners.add(notify); return () => { listeners.delete(notify); }; },
  };
  return picker;
};

/** What a chart needs while the user picks a candle on it. */
export interface Picking { picker: Picker; onPick: (at: number) => void }

/** The end of the candle at this place, and no later than what has been played. */
export const endOf = (candles: Candle[], place: number, seconds: number, clock: number): number =>
  Math.min(candles[Math.max(0, Math.min(candles.length - 1, Math.round(place)))].time + seconds, clock);

/** The end of the candle before or after this moment. */
export const endBeside = (candles: Candle[], at: number, seconds: number, by: 1 | -1, clock: number): number => {
  const last = lastUpTo(candles, at - 1);
  // Halfway a candle, the one before it is the last whole one
  return endOf(candles, last + by, seconds, clock);
};

/** Where a moment is on a chart, counted in candles. A longer candle can be cut halfway. */
export const placeOfMoment = (candles: Candle[], at: number, seconds: number): number => {
  const last = lastUpTo(candles, at - 1);
  return last < 0 ? -0.5 : last - 0.5 + Math.min(1, (at - candles[last].time) / seconds);
};

/**
 * Lets the user point at a candle. A mouse picks it with a click. A finger covers what it taps, so a tap only moves the
 * line there and a button picks it. Dragging still moves the chart.
 */
export const listenForPick = (chart: IChartApi, host: HTMLElement, read: () => Picking | undefined, momentAt: (place: number) => number | null) => {
  let isTouch = false;
  const onDown = (e: PointerEvent) => { isTouch = e.pointerType === 'touch'; };
  const momentOf = ({ logical }: MouseEventParams<Time>) => (logical === undefined || logical === null ? null : momentAt(logical));
  const onMove = (param: MouseEventParams<Time>) => {
    const picking = param.sourceEvent && read();
    const at = picking ? momentOf(param) : null;
    if (picking && at !== null) picking.picker.put(at);
  };
  const onClick = (param: MouseEventParams<Time>) => {
    const picking = read();
    const at = picking ? momentOf(param) : null;
    if (!picking || at === null) return;
    picking.picker.put(at);
    if (!isTouch) picking.onPick(at);
  };
  host.addEventListener('pointerdown', onDown, true);
  chart.subscribeCrosshairMove(onMove);
  chart.subscribeClick(onClick);
  return () => host.removeEventListener('pointerdown', onDown, true);
};

/** Dims what comes after the moment. `place` is counted in candles on the chart. */
export const placeCut = (element: HTMLElement | null, chart: IChartApi, place: number | null, axisWidth: number) => {
  if (!element) return;
  const range = place === null ? null : chart.timeScale().getVisibleLogicalRange();
  element.style.visibility = range ? 'visible' : 'hidden';
  if (!range || place === null) return;
  // The library gives whole candles only, so a part of one is added here
  const whole = Math.floor(place);
  const [x, next] = [whole, whole + 1].map(i => chart.timeScale().logicalToCoordinate(i as never) ?? 0);
  element.style.left = `${Math.max(0, x + (next - x) * (place - whole))}px`;
  element.style.right = `${axisWidth}px`;
  element.style.bottom = `${chart.timeScale().height()}px`;
};
