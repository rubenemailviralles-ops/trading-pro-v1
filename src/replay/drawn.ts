import type { Candle } from './engine';

/**
 * The user's own drawings as prices that a test can trade on: lines, levels, boxes and Fib levels. A rule names them by
 * what price does there and which kind it is about, such as "drawn-bounce-up.box".
 */
export type DrawnKind = 'line' | 'level' | 'box' | 'fib';

/** One line or zone of a drawing. Places are those of the candles. */
export interface Piece {
  id: string;
  kind: DrawnKind;
  /** The level of a Fib, such as 0.618 */
  ratio?: number;
  name: string;
  /** The first candle at whose close it is known */
  from: number;
  /** Where it starts, for showing it */
  start: number;
  low: (index: number) => number;
  high: (index: number) => number;
}

const DRAWN = /^drawn-(bounce-up|bounce-down|break-up|break-down|touch|over|under|stop|stopsell)\.(any|line|level|box|fib(?:0?\.\d+|1)?)$/;
export const isDrawn = (ref: string): boolean => DRAWN.test(ref);
/** Whether rules or a stop use the drawings at all */
export const usesDrawn = (refs: (string | number | null | undefined)[]): string[] => refs.filter((r): r is string => typeof r === 'string' && isDrawn(r));
export const DRAWN_ACTIONS = ['bounce-up', 'bounce-down', 'break-up', 'break-down', 'touch', 'over', 'under'];
const MIRROR: Record<string, string> = { 'bounce-up': 'bounce-down', 'bounce-down': 'bounce-up', 'break-up': 'break-down', 'break-down': 'break-up', over: 'under', under: 'over' };
export const mirrorDrawn = (ref: string): string => ref.replace(/^drawn-([\w-]+)/, (_, action) => `drawn-${MIRROR[action] ?? action}`);

const NOUNS: Record<string, string> = { any: 'one of your drawings', line: 'one of your trend lines', level: 'one of your levels', box: 'one of your boxes', fib: 'one of your Fib levels' };
export const drawnNoun = (ref: string): string => { const kind = ref.split(/\.(.*)/)[1]; return NOUNS[kind] ?? `your ${kind.replace('fib', 'Fib ')}`; };
export const drawnName = (ref: string): string => {
  const noun = drawnNoun(ref);
  switch (DRAWN.exec(ref)?.[1]) {
    case 'bounce-up': return `Price bounces up from ${noun}`;
    case 'bounce-down': return `Price turns down at ${noun}`;
    case 'break-up': return `Price breaks above ${noun}`;
    case 'break-down': return `Price breaks below ${noun}`;
    case 'touch': return `Price touches ${noun}`;
    case 'over': return `Price is above ${noun}`;
    case 'under': return `Price is below ${noun}`;
    default: return `the far side of ${noun}`;
  }
};

interface Saved { id?: string; kind?: string; hidden?: boolean; text?: string; points?: { time: number; price: number }[]; style?: { reverse?: boolean; levels?: { coeff: number; visible?: boolean }[] } }
const LINES: Record<string, string> = { 'trend-line': 'Trend line', ray: 'Ray', 'extended-line': 'Extended line', 'info-line': 'Line', 'trend-angle': 'Trend angle', arrow: 'Arrow', 'parallel-channel': 'Channel' };
const LEVELS: Record<string, string> = { 'horizontal-line': 'Level', 'horizontal-ray': 'Level', 'cross-line': 'Level' };
const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const USUAL_CANDLES = 14;

const isUsable = (d: Saved) => !d.hidden && Array.isArray(d.points) && d.points.length > 0 && d.points.every(p => Number.isFinite(Number(p?.time)) && Number.isFinite(p?.price));
const kindOf = (d: Saved): DrawnKind | null => (!isUsable(d) ? null : d.kind === 'rectangle' ? 'box' : d.kind === 'fib-retracement' ? 'fib' : d.kind! in LINES ? 'line' : d.kind! in LEVELS ? 'level' : null);
/** The kinds that a saved chart has something of */
export const drawnKinds = (drawings: unknown[]): DrawnKind[] => [...new Set((drawings as Saved[]).flatMap(d => kindOf(d) ?? []))];

/**
 * Turns drawings into prices. Each counts from the moment that it could have been drawn: a level from where it was put,
 * a box once price has been through it from top to bottom, and a line from the second time that price touched it, or from
 * its last point. With `isAlways` they count over the whole test, which lets it know levels before they had formed.
 */
export const piecesOf = (drawings: unknown[], candles: Candle[], seconds: number, isAlways = false): Piece[] => {
  if (candles.length < 2) return [];
  const last = candles.length - 1;
  /** Charts have no room for hours without candles, so lines are straight from candle to candle */
  const at = (time: number): number => {
    if (time < candles[0].time) return (time - candles[0].time) / seconds;
    if (time >= candles[last].time) return last + (time - candles[last].time) / seconds;
    let [low, high] = [0, last];
    while (low < high) { const middle = Math.ceil((low + high) / 2); if (candles[middle].time <= time) low = middle; else high = middle - 1; }
    return low + Math.min(0.999, (time - candles[low].time) / seconds);
  };
  const usual = (i: number) => {
    const from = Math.max(0, i - USUAL_CANDLES);
    let sum = 0;
    for (let k = from; k <= i; k++) sum += candles[k].high - candles[k].low;
    return sum / (i - from + 1);
  };
  const clamp = (i: number) => Math.max(0, Math.floor(i));

  return (drawings as Saved[]).flatMap((d, n): Piece[] => {
    const kind = kindOf(d);
    if (!kind) return [];
    const id = d.id ?? String(n);
    const points = d.points!.map(p => ({ index: at(Number(p.time)), price: p.price }));
    const own = d.text?.trim().split('\n')[0].slice(0, 24);
    const put = (piece: Omit<Piece, 'id' | 'kind'>): Piece => ({ id, kind, ...piece, from: isAlways ? 0 : piece.from });
    const [a, b] = points;

    if (kind === 'level') return [put({ name: own || LEVELS[d.kind!], from: clamp(a.index), start: clamp(a.index), low: () => a.price, high: () => a.price })];
    if (!b) return [];
    if (kind === 'box') {
      const [low, high] = [Math.min(a.price, b.price), Math.max(a.price, b.price)];
      const [left, right] = [clamp(Math.min(a.index, b.index)), clamp(Math.max(a.index, b.index))];
      const near = (high - low) * 0.15;
      let [lowest, highest] = [Infinity, -Infinity];
      let from = right;
      for (let i = left; i < right && i <= last; i++) {
        lowest = Math.min(lowest, candles[i].low);
        highest = Math.max(highest, candles[i].high);
        if (lowest <= low + near && highest >= high - near) { from = i; break; }
      }
      return [put({ name: own || 'Box', from, start: left, low: () => low, high: () => high })];
    }
    if (kind === 'fib') {
      const [zero, one] = d.style?.reverse ? [a.price, b.price] : [b.price, a.price];
      const ratios = d.style?.levels ? d.style.levels.filter(l => l.visible !== false && l.coeff >= 0 && l.coeff <= 1).map(l => l.coeff) : FIB_LEVELS;
      const from = clamp(Math.max(a.index, b.index));
      return ratios.map(ratio => { const price = zero + ratio * (one - zero); return put({ ratio, name: `Fib ${ratio}`, from, start: clamp(Math.min(a.index, b.index)), low: () => price, high: () => price }); });
    }
    if (a.index === b.index) return [];
    const slope = (b.price - a.price) / (b.index - a.index);
    const [first, final] = [clamp(Math.min(a.index, b.index)), clamp(Math.max(a.index, b.index))];
    const line = (shift: number): Piece => {
      const price = (i: number) => a.price + (i - a.index) * slope + shift;
      let from = final;
      let wasAway = false;
      for (let i = first + 1; i < final && i <= last; i++) {
        const size = usual(i);
        const isNear = candles[i].low <= price(i) + size * 0.15 && candles[i].high >= price(i) - size * 0.15;
        if (isNear && wasAway) { from = i; break; }
        if (Math.abs(candles[i].close - price(i)) > size) wasAway = true;
      }
      return put({ name: own || LINES[d.kind!], from, start: first, low: price, high: price });
    };
    const offset = d.kind === 'parallel-channel' && points[2] ? points[2].price - (a.price + (points[2].index - a.index) * slope) : 0;
    return offset === 0 ? [line(0)] : [line(0), line(offset)];
  });
};

const fits = (piece: Piece, kind: string) => kind === 'any' || piece.kind === kind || (piece.kind === 'fib' && kind.startsWith('fib') && Number(kind.slice(3)) === piece.ratio);

/** On which side of a piece price last closed, before each candle: 1 above, -1 below, 0 not known yet */
const sidesOf = (piece: Piece, candles: Candle[]): Int8Array => {
  const sides = new Int8Array(candles.length);
  let side = 0;
  for (let i = piece.from; i < candles.length; i++) {
    sides[i] = side;
    side = candles[i].close > piece.high(i) ? 1 : candles[i].close < piece.low(i) ? -1 : side;
  }
  return sides;
};
const sidesKnown = new WeakMap<Piece, { candles: Candle[]; sides: Int8Array }>();
const sidesFor = (piece: Piece, candles: Candle[]) => {
  const known = sidesKnown.get(piece);
  if (known?.candles === candles) return known.sides;
  const sides = sidesOf(piece, candles);
  sidesKnown.set(piece, { candles, sides });
  return sides;
};

/** Whether this happens at a piece on a candle. The piece was already known when the candle opened. */
const happens = (action: string, piece: Piece, candles: Candle[], i: number): boolean => {
  if (i <= piece.from) return false;
  const { low, high, close } = candles[i];
  const before = sidesFor(piece, candles)[i];
  const [bottom, top] = [piece.low(i), piece.high(i)];
  switch (action) {
    case 'break-up': return before === -1 && close > top;
    case 'break-down': return before === 1 && close < bottom;
    // It went to the line or into the box, and closed back on the side that it came from
    case 'bounce-up': return before === 1 && close > top && (low <= top || candles[i - 1].close <= piece.high(i - 1));
    case 'bounce-down': return before === -1 && close < bottom && (high >= bottom || candles[i - 1].close >= piece.low(i - 1));
    case 'touch': return low <= top && high >= bottom;
    default: return false;
  }
};

const partsOfRef = (ref: string) => { const [, action, kind] = DRAWN.exec(ref)!; return { action, kind }; };
const distance = (piece: Piece, i: number, price: number) => Math.max(0, piece.low(i) - price, price - piece.high(i));
/** The known piece that lies closest to price, on one side of it if that is asked for */
const nearest = (pieces: Piece[], i: number, price: number, side = 0): Piece | null => {
  let best: Piece | null = null;
  for (const piece of pieces) {
    if (i <= piece.from || (side > 0 && piece.low(i) >= price) || (side < 0 && piece.high(i) <= price)) continue;
    if (!best || distance(piece, i, price) < distance(best, i, price)) best = piece;
  }
  return best;
};

/** The drawings at which a rule came true on a candle. */
export const piecesAt = (ref: string, pieces: Piece[], candles: Candle[], i: number): Piece[] => {
  const { action, kind } = partsOfRef(ref);
  const own = pieces.filter(p => fits(p, kind));
  if (action !== 'over' && action !== 'under') return own.filter(p => happens(action, p, candles, i));
  const near = nearest(own, i, candles[i].close);
  return near && (action === 'over' ? candles[i].close > near.high(i) : candles[i].close < near.low(i)) ? [near] : [];
};

const ROOM = 0.25; // average candles between a drawing and the stop behind it

export const drawnValues = (ref: string, candles: Candle[], pieces: Piece[]): number[] => {
  const { action, kind } = partsOfRef(ref);
  if (action !== 'stop' && action !== 'stopsell') return candles.map((_, i) => (piecesAt(ref, pieces, candles, i).length > 0 ? 1 : 0));
  const own = pieces.filter(p => fits(p, kind));
  const side = action === 'stop' ? 1 : -1;
  let size = 0;
  return candles.map((c, i) => {
    size += (c.high - c.low - size) / Math.min(i + 1, USUAL_CANDLES);
    const piece = nearest(own, i, c.close, side);
    return !piece ? NaN : side > 0 ? piece.low(i) - size * ROOM : piece.high(i) + size * ROOM;
  });
};
/** The drawings that these rules can use */
export const piecesFor = (refs: string[], pieces: Piece[]): Piece[] => pieces.filter(p => refs.some(r => fits(p, partsOfRef(r).kind)));
