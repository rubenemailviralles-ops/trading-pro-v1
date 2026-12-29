import type { Drawing, DrawingKind } from 'lightweight-charts-drawing';
import type { Candle } from '../replay/engine';

/** Where a drawn line is at each candle, so that an alert sees the same line as the chart shows. */
export interface Track {
  name: string;
  /** Its price at a moment, in UTC seconds. Null before the drawing starts. */
  priceAt: (time: number) => number | null;
}

const SLOPED: DrawingKind[] = ['trend-line', 'ray', 'extended-line', 'info-line', 'trend-angle', 'parallel-channel'];
const LEVEL: DrawingKind[] = ['horizontal-line', 'horizontal-ray', 'cross-line', 'rectangle', 'fib-retracement', 'trend-based-fib-extension', 'long-position', 'short-position'];

export const canAlert = (kind: DrawingKind) => SLOPED.includes(kind) || LEVEL.includes(kind);
/** Sloped lines are drawn from candle to candle, so where they are can depend on hours without prices. */
export const isSloped = (kind: DrawingKind) => SLOPED.includes(kind);

/**
 * The place of a moment on the time axis, counted in candles. A chart leaves out hours without prices, such as weekends,
 * so a sloped line does not move during them.
 */
const placeOf = (candles: Candle[], seconds: number) => (time: number): number => {
  const last = candles.length - 1;
  if (last < 0) return Math.floor(time / seconds);
  if (time >= candles[last].time) return last + Math.floor((time - candles[last].time) / seconds);
  if (time < candles[0].time) return (time - candles[0].time) / seconds;
  let [low, high] = [0, last];
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (candles[middle].time <= time) low = middle;
    else high = middle - 1;
  }
  return low;
};

interface Scale {
  /** The candles of the chart that the line was drawn on. Without them, every hour is taken to have prices. */
  candles: Candle[];
  seconds: number;
  /** On a logarithmic chart, a straight line is not straight in prices */
  isLog: boolean;
}

/** The lines of a drawing that price can touch. Lines go on past their right end, until price gets there. */
export const tracksOf = (d: Drawing, { candles, seconds, isLog }: Scale): Track[] => {
  const points = d.points.map(p => ({ time: Number(p.time), price: p.price }));
  const [a, b, c] = points;
  if (!a) return [];
  const level = (name: string, price: number): Track => ({ name, priceAt: () => price });
  const { style } = d;

  switch (d.kind) {
    case 'horizontal-line':
    case 'horizontal-ray':
    case 'cross-line':
      return [level('', a.price)];
    case 'rectangle':
      return b ? [level('top', Math.max(a.price, b.price)), level('bottom', Math.min(a.price, b.price))] : [];
    case 'long-position':
    case 'short-position': {
      const side = d.kind === 'long-position' ? 1 : -1;
      return [
        level('entry', a.price),
        ...(style.stopLevel ? [level('stop', a.price - side * style.stopLevel)] : []),
        ...(style.profitLevel ? [level('take profit', a.price + side * style.profitLevel)] : []),
      ];
    }
    case 'fib-retracement':
    case 'trend-based-fib-extension': {
      const isExtension = d.kind === 'trend-based-fib-extension';
      if (!b || (isExtension && !c)) return [];
      const inLogs = Boolean(style.fibLevelsBasedOnLogScale) && isLog && points.every(p => p.price > 0);
      const [to, from] = inLogs ? [Math.log, Math.exp] : [(n: number) => n, (n: number) => n];
      const [first, second] = style.reverse ? [b, a] : [a, b];
      // A retracement counts back from its second point, an extension on from its third
      const start = to(isExtension ? c.price : second.price);
      const move = isExtension ? to(second.price) - to(first.price) : to(first.price) - to(second.price);
      return (style.levels ?? []).filter(l => l.visible).map(l => level(`${l.coeff} level`, from(start + move * l.coeff)));
    }
    case 'trend-line':
    case 'ray':
    case 'extended-line':
    case 'info-line':
    case 'trend-angle':
    case 'parallel-channel': {
      if (!b) return [];
      const inLogs = isLog && points.every(p => p.price > 0);
      const [to, from] = inLogs ? [Math.log, Math.exp] : [(n: number) => n, (n: number) => n];
      const place = placeOf(candles, seconds);
      const [xa, xb] = [place(a.time), place(b.time)];
      if (xa === xb) return []; // straight up
      const slope = (to(b.price) - to(a.price)) / (xb - xa);
      const lineAt = (x: number) => to(a.price) + slope * (x - xa);
      const goesLeft = style.extendLeft ?? d.kind === 'extended-line';
      const start = Math.min(a.time, b.time);
      const sloped = (name: string, shift: number): Track => ({
        name, priceAt: time => (time < start && !goesLeft ? null : from(lineAt(place(time)) + shift)),
      });
      if (d.kind !== 'parallel-channel') return [sloped('', 0)];
      if (!c) return [];
      const width = to(c.price) - lineAt(place(c.time));
      const shown = style.levels?.filter(l => l.visible).map(l => l.coeff) ?? [0, 1];
      const names: Record<number, string> = { 0: 'first line', 0.5: 'middle', 1: 'second line' };
      return shown.map(coeff => sloped(names[coeff] ?? `${coeff} line`, width * coeff));
    }
    default:
      return [];
  }
};

export interface Touch { time: number; price: number; name: string }

/** The first touch of any of the lines, going through prices in order. `before` is the last price seen before them. */
export const firstTouch = (tracks: Track[], prices: Candle[], before: number): Touch | null => {
  let previous = before;
  for (const candle of prices) {
    // The price can also jump over a line between two candles
    const [low, high] = [Math.min(candle.low, previous), Math.max(candle.high, previous)];
    const touched = tracks.flatMap(({ name, priceAt }) => {
      const price = priceAt(candle.time);
      return price !== null && price >= low && price <= high ? [{ time: candle.time, price, name }] : [];
    });
    if (touched.length > 0) return touched.reduce((a, b) => (Math.abs(b.price - previous) < Math.abs(a.price - previous) ? b : a));
    previous = candle.close;
  }
  return null;
};
