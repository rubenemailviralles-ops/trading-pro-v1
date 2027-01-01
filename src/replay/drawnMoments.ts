import type { Candle } from './engine';
import type { DrawnKind, Saved } from './drawn';
import type { Spot } from './drawnShapes';

/** The drawings that are about a moment, a trade, a curve or volume, as prices and moments that a test can trade on. */

/** Something that a drawing says on one candle */
export interface DrawnEvent {
  at: number;
  isUp: boolean;
  /** Price turns there, or breaks out, or both */
  isTurn: boolean;
  isBreak: boolean;
  /** What happened, as a sentence. Left out when the rule says it well enough. */
  said?: string;
}
/** A trade that the user drew with its own stop and target */
export interface Deal { stop?: number; target: number }

export type Moment =
  /** A line that has its own price at each candle */
  | { is: 'path'; name: string; price: (i: number) => number; from: number; start: number; until?: number }
  /** Only counts on the candles on which it says something. Its range is that of the candle it is about. */
  | { is: 'events'; name: string; low: (i: number) => number; high: (i: number) => number; startAt: (i: number) => number; from: number; until?: number; events: DrawnEvent[]; touches: (i: number) => boolean; deal?: Deal };

const NOTES: Record<string, string> = {
  text: 'Text', note: 'Note', 'price-note': 'Price note', pin: 'Pin', callout: 'Callout', comment: 'Comment', 'price-label': 'Price label', signpost: 'Signpost', 'flag-mark': 'Flag', 'font-icon': 'Icon',
  'arrow-marker': 'Arrow marker', 'arrow-mark-up': 'Up arrow', 'arrow-mark-down': 'Down arrow',
};
const TIMES: Record<string, string> = { 'vertical-line': 'Vertical line', 'date-range': 'Date range', 'fib-time-zone': 'Fib time zone', 'trend-based-fib-time': 'Fib time', 'cyclic-lines': 'Cyclic line', 'time-cycles': 'Time cycle' };
const PROFILES: Record<string, string> = { 'fixed-range-volume-profile': 'Volume profile', 'anchored-volume-profile': 'Volume profile' };
const TRADES: Record<string, string> = { 'long-position': 'Long position', 'short-position': 'Short position', 'position-forecast': 'Forecast', 'bar-pattern': 'Bar pattern', 'ghost-feed': 'Ghost feed' };
const CURVES: Record<string, string> = { 'fib-circles': 'Fib circle', 'fib-spiral': 'Fib spiral', 'fib-speed-resistance-arcs': 'Fib arc', 'fib-speed-resistance-fan': 'Fib fan', 'fib-wedge': 'Fib wedge' };
const WAVES: Record<string, string> = { 'sine-line': 'Sine line' };
const KINDS: [Record<string, string>, DrawnKind][] = [[NOTES, 'note'], [TIMES, 'time'], [PROFILES, 'profile'], [TRADES, 'trade'], [CURVES, 'fib'], [WAVES, 'line']];
const ONE_POINT = /^(text|note|pin|comment|price-label|signpost|flag-mark|font-icon|arrow-mark-up|arrow-mark-down|vertical-line|anchored-volume-profile|price-note|callout)$/;

export const momentKind = (d: Saved): DrawnKind | null => {
  const { kind, style, anchored } = d;
  if (anchored || d.points!.length < (kind === 'trend-based-fib-time' || kind === 'fib-wedge' ? 3 : ONE_POINT.test(kind!) ? 1 : 2)) return null; // one that is fixed to the screen has no place in prices
  if ((kind === 'long-position' || kind === 'short-position') && !(style?.stopLevel! > 0 && style?.profitLevel! > 0)) return null;
  return KINDS.find(([names]) => kind! in names)?.[1] ?? null;
};

const TIME_WITHIN = 20; // candles after a time line in which price has to show a way
const BEFORE = 14;
const UP_WORDS = /\b(buy|long|bull(?:ish)?|up)\b|[⬆📈🐂🚀]/iu;
const DOWN_WORDS = /\b(sell|short|bear(?:ish)?|down)\b|[⬇📉🐻]/iu;

/** What a note tells to do, if it says so in words, with an arrow or with an icon. */
const sideOfNote = (d: Saved, points: Spot[]): boolean | null => {
  if (d.kind === 'arrow-mark-up') return true;
  if (d.kind === 'arrow-mark-down') return false;
  if (d.kind === 'arrow-marker') return points[1].price === points[0].price ? null : points[1].price > points[0].price;
  const said = `${d.text ?? ''} ${d.glyph ?? ''}`;
  return UP_WORDS.test(said) === DOWN_WORDS.test(said) ? null : UP_WORDS.test(said);
};

/** How much price one candle of width stands for. Round shapes need it, as they are round on screen and not in prices. */
export const pricePerCandle = (candles: Candle[], index: number): number => {
  const end = Math.min(candles.length, Math.max(1, Math.floor(index) + 1));
  const seen = candles.slice(Math.max(0, end - 100), end);
  return (Math.max(...seen.map(k => k.high)) - Math.min(...seen.map(k => k.low))) / Math.max(20, seen.length / 2);
};

/** A curve as lines that each have one price per candle, from a candle on. */
const branches = (name: string, curve: Spot[], from: number, last: number): Moment[] => {
  const runs: Spot[][] = [];
  let way = 0;
  curve.forEach((spot, i) => {
    const next = i === 0 ? 0 : Math.sign(spot.index - curve[i - 1].index);
    if (i === 0 || (next !== 0 && way !== 0 && next !== way)) runs.push(i === 0 ? [spot] : [curve[i - 1], spot]);
    else runs[runs.length - 1].push(spot);
    if (next !== 0) way = next;
  });
  return runs.flatMap((run): Moment[] => {
    const spots = run[0].index <= run[run.length - 1].index ? run : [...run].reverse();
    const [left, right] = [spots[0].index, spots[spots.length - 1].index];
    if (right <= from + 1 || left > last || right - left < 1) return [];
    const price = (i: number): number => {
      if (i < left || i > right) return NaN;
      let [low, high] = [0, spots.length - 1];
      while (high - low > 1) { const middle = (low + high) >> 1; if (spots[middle].index <= i) low = middle; else high = middle; }
      const [a, b] = [spots[low], spots[high]];
      return b.index === a.index ? a.price : a.price + ((b.price - a.price) * (i - a.index)) / (b.index - a.index);
    };
    return [{ is: 'path', name, price, from: Math.max(from, left), start: left, until: Math.floor(right) }];
  });
};

const ROWS = 24;
/** The price with the most volume, and the edges of the area with 70% of it, as known at each candle since the first. */
const profileOf = (candles: Candle[], first: number, last: number, share: number, rows: number) => {
  const out = { most: [] as number[], top: [] as number[], bottom: [] as number[] };
  const hasVolume = candles.slice(first, first + 20).some(k => k.volume > 0);
  const before = candles.slice(Math.max(0, first - BEFORE), first + 1);
  let size = Math.max(before.reduce((x, k) => x + k.high - k.low, 0) / before.length / 4, candles[first].close * 1e-6);
  let bins = new Map<number, number>();
  let [low, high] = [Infinity, -Infinity];
  for (let i = first; i <= last; i++) {
    const k = candles[i];
    const [a, b] = [Math.floor(k.low / size), Math.floor(k.high / size)];
    const part = (hasVolume ? k.volume : 1) / (b - a + 1);
    for (let n = a; n <= b; n++) bins.set(n, (bins.get(n) ?? 0) + part);
    [low, high] = [Math.min(low, k.low), Math.max(high, k.high)];
    if (bins.size > 600) { // wider steps once price has gone far
      const wider = new Map<number, number>();
      bins.forEach((v, n) => wider.set(Math.floor(n / 2), (wider.get(Math.floor(n / 2)) ?? 0) + v));
      [bins, size] = [wider, size * 2];
    }
    const step = Math.max((high - low) / rows, 1e-12);
    const totals = new Array<number>(rows).fill(0);
    let sum = 0;
    bins.forEach((v, n) => { totals[Math.min(rows - 1, Math.max(0, Math.floor(((n + 0.5) * size - low) / step)))] += v; sum += v; });
    let most = 0;
    totals.forEach((v, n) => { if (v > totals[most]) most = n; });
    let [from, to, held] = [most, most, totals[most]];
    while (from > 0 || to < rows - 1) {
      const [above, below] = [to < rows - 1 ? totals[to + 1] : -1, from > 0 ? totals[from - 1] : -1];
      if (held + Math.max(above, below) > sum * share) break;
      if (above >= below) to++; else from--;
      held += Math.max(above, below);
    }
    out.most[i] = low + (most + 0.5) * step;
    out.top[i] = low + (to + 1) * step;
    out.bottom[i] = low + from * step;
  }
  return out;
};

export const momentsOf = (d: Saved, points: Spot[], candles: Candle[]): Moment[] => {
  const kind = d.kind!;
  const [a, b, c] = points;
  const last = candles.length - 1;
  const places = points.map(p => p.index);
  const [oldest, newest] = [Math.min(...places), Math.max(...places)];
  const levels = (usual: number[], own = d.style?.levels) => (own ? own.filter(l => l.visible !== false).map(l => l.coeff) : usual);
  const path = (name: string, price: (i: number) => number, from: number, start = from): Moment => ({ is: 'path', name, price, from, start });
  const ray = (name: string, from: Spot, to: Spot): Moment[] => {
    if (to.index <= from.index) return [];
    const slope = (to.price - from.price) / (to.index - from.index);
    return [path(name, i => from.price + (i - from.index) * slope, newest, from.index)];
  };
  /** Says one thing, on one candle */
  const single = (name: string, at: number, event: Omit<DrawnEvent, 'at'>, start = at, deal?: Deal): Moment[] => (at < 0 || at > last ? [] : [{
    is: 'events', name, low: () => candles[at].low, high: () => candles[at].high, startAt: () => start, from: at - 1, until: at, events: [{ at, ...event }], touches: i => i === at, deal,
  }]);

  if (kind in NOTES) {
    const text = d.text?.trim().split('\n')[0].slice(0, 24);
    const name = text || (kind === 'font-icon' && d.glyph && !d.glyph.startsWith('<') ? d.glyph : NOTES[kind]);
    const called = text ? `“${text}”` : name === NOTES[kind] ? name.toLowerCase() : name;
    const isUp = sideOfNote(d, points);
    const spot = kind === 'arrow-marker' ? b : a;
    if (isUp === null) return [path(name, () => spot.price, spot.index)];
    return single(name, Math.floor(spot.index), { isUp, isTurn: true, isBreak: true, said: `Your ${called} says ${isUp ? 'buy' : 'sell'}` });
  }

  if (kind in TIMES) {
    const name = TIMES[kind];
    const unit = kind === 'time-cycles' ? Math.abs(b.index - a.index) : b ? b.index - a.index : 0;
    const begin = kind === 'time-cycles' ? oldest : a.index;
    const repeated = () => (unit >= 1 ? Array.from({ length: Math.max(0, Math.floor((last - begin) / unit) + 1) }, (_, n) => begin + n * unit) : []);
    const all = kind === 'vertical-line' ? [a.index] : kind === 'date-range' ? [a.index, b.index]
      : kind === 'fib-time-zone' ? levels([0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89]).map(l => a.index + unit * l)
        : kind === 'trend-based-fib-time' ? levels([0, 0.382, 0.618, 1, 1.382, 1.618, 2, 2.382, 2.618, 3]).map(l => c.index + unit * l) : repeated();
    // The ones that the drawing was made from were known only afterwards
    const isPlain = kind === 'vertical-line' || kind === 'date-range';
    const times = [...new Set(all.map(Math.round))].filter(i => i >= 0 && i <= last && (isPlain || i > newest)).sort((x, y) => x - y);
    if (times.length === 0) return [];
    const lineAt = new Int32Array(candles.length).fill(-1);
    times.forEach((time, n) => lineAt.fill(time, time, Math.min(last + 1, times[n + 1] ?? last + 1)));
    /** The first close beyond the candle at the line. Price turns when it was going the other way before. */
    const events = times.flatMap((time, n): DrawnEvent[] => {
      const { high, low } = candles[time];
      for (let i = time + 1; i <= Math.min(last, time + TIME_WITHIN, (times[n + 1] ?? Infinity) - 1); i++) {
        const isUp = candles[i].close > high;
        if (!isUp && candles[i].close >= low) continue;
        const was = candles[time].close - candles[Math.max(0, time - BEFORE)].close;
        const isTurn = isUp ? was < 0 : was > 0;
        return [{ at: i, isUp, isTurn, isBreak: true, said: `Price ${isTurn ? 'turns' : 'breaks out'} ${isUp ? 'up' : 'down'} after your ${name.replace(/^(?!Fib)./, w => w.toLowerCase())}` }];
      }
      return [];
    });
    return [{ is: 'events', name, low: i => candles[lineAt[i]]?.low ?? NaN, high: i => candles[lineAt[i]]?.high ?? NaN, startAt: i => lineAt[i], from: times[0] - 1, events, touches: i => lineAt[i] === i }];
  }

  if (kind in PROFILES) {
    const { extendRight = false, vaVolume = 70, rows = ROWS, rowsLayout = 'rows' } = d.style?.vp ?? {};
    const first = Math.ceil(oldest);
    const isOpen = kind === 'anchored-volume-profile' || extendRight;
    const end = isOpen ? last : Math.min(last, Math.floor(newest));
    if (first < 0 || first > end) return []; // needs every candle since its start
    const found = profileOf(candles, first, end, vaVolume / 100, rowsLayout === 'rows' ? Math.min(200, Math.max(2, Math.round(rows))) : ROWS);
    return ([['most', 'Point of control'], ['top', 'Value area high'], ['bottom', 'Value area low']] as const)
      .map(([part, name]) => path(name, isOpen ? i => found[part][i] ?? NaN : () => found[part][end], isOpen ? first : newest, first));
  }

  if (kind in TRADES) {
    const name = TRADES[kind];
    const own = name.toLowerCase();
    if (kind === 'long-position' || kind === 'short-position') {
      const isUp = kind === 'long-position';
      const side = isUp ? 1 : -1;
      const deal = { stop: a.price - side * d.style!.stopLevel!, target: a.price + side * d.style!.profitLevel! };
      const edge = newest > a.index ? Math.min(last, Math.floor(newest)) : last;
      // The trade starts when price comes to its entry, within the time that it was drawn for
      for (let i = Math.max(0, Math.floor(a.index)); i <= edge; i++) {
        if (candles[i].low <= a.price && candles[i].high >= a.price) return single(name, i, { isUp, isTurn: true, isBreak: true, said: `Price reaches the entry of your ${own}` }, Math.max(0, Math.floor(a.index)), deal);
      }
      return [];
    }
    const [start, goal] = a.index <= points[points.length - 1].index ? [a, points[points.length - 1]] : [points[points.length - 1], a];
    const bars = kind === 'bar-pattern' ? d.pattern?.bars : undefined; // copied candles, moved to where they were put
    const shift = bars && d.pattern ? a.price - d.pattern.base : 0;
    const [from, to] = bars && bars.length > 1 ? [bars[0][0] + shift, bars[bars.length - 1][3] + shift] : [start.price, goal.price];
    if (from === to) return [];
    return single(name, Math.floor(start.index), { isUp: to > from, isTurn: true, isBreak: true, said: `Your ${own} starts, and it points ${to > from ? 'up' : 'down'}` }, Math.floor(start.index), { target: to });
  }

  if (kind in WAVES) {
    const span = Math.abs(b.index - a.index);
    return span < 1 ? [] : [path(WAVES[kind], i => a.price + ((b.price - a.price) * (1 - Math.cos(((i - a.index) * Math.PI) / span))) / 2, newest, oldest)];
  }

  const name = CURVES[kind];
  const scale = pricePerCandle(candles, newest);
  if (!(scale > 0) || (a.index === b.index && a.price === b.price)) return [];
  if (kind === 'fib-speed-resistance-fan') {
    const usual = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
    const [base, other] = d.style?.reverse ? [a, b] : [b, a];
    return [
      ...levels(usual).flatMap(l => ray(name, a, { index: b.index, price: base.price + l * (other.price - base.price) })),
      ...levels(usual, d.style?.vLevels ?? d.style?.levels).filter(l => l !== 0).flatMap(l => ray(name, a, { index: base.index + l * (other.index - base.index), price: b.price })),
    ];
  }
  const usual = [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236, 4.618];
  /** Part of a circle that may be wider than it is high */
  const arc = (center: Spot, wide: number, tall: number, begin: number, sweep: number): Moment[] =>
    branches(name, Array.from({ length: 97 }, (_, n) => { const angle = begin + (sweep * n) / 96; return { index: center.index + wide * Math.cos(angle), price: center.price + tall * Math.sin(angle) }; }), newest, last);
  /** As seen on screen, in candles */
  const seen = (p: Spot) => ({ x: p.index - a.index, y: (p.price - a.price) / scale });
  const edge = seen(b);
  const length = Math.hypot(edge.x, edge.y);
  const turn = Math.atan2(edge.y, edge.x);
  if (kind === 'fib-circles') {
    const isOld = d.fmt !== 2;
    const center = isOld ? a : { index: (a.index + b.index) / 2, price: (a.price + b.price) / 2 };
    const [wide, tall] = isOld ? [length, length * scale] : [Math.abs(b.index - a.index) / 2, Math.abs(b.price - a.price) / 2];
    return levels(usual).flatMap(l => arc(center, wide * l, tall * l, 0, 2 * Math.PI));
  }
  if (kind === 'fib-speed-resistance-arcs') {
    const way = b.price <= a.price ? -1 : 1;
    return levels(usual).flatMap(l => arc(a, length * l, length * l * scale, 0, d.style?.fullCircles ? 2 * Math.PI : way * Math.PI));
  }
  if (kind === 'fib-wedge') {
    const second = seen(c);
    const sweep = Math.atan2(Math.sin(Math.atan2(second.y, second.x) - turn), Math.cos(Math.atan2(second.y, second.x) - turn));
    return [...ray(name, a, b), ...ray(name, a, c), ...levels([0.236, 0.382, 0.5, 0.618, 0.786, 1]).flatMap(l => arc(a, length * l, length * l * scale, turn, sweep))];
  }
  // The spiral grows by one Fibonacci number with each quarter turn, and comes through its second point after one turn
  const radii = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89];
  const way = d.style?.counterclockwise ? 1 : -1;
  const spiral = Array.from({ length: 50 * (radii.length - 1) + 1 }, (_, n) => {
    const quarter = Math.floor(n / 50);
    const radius = (radii[quarter] + ((radii[quarter + 1] ?? radii[quarter]) - radii[quarter]) * (n / 50 - quarter) ** 1.15) * (length / 5);
    const angle = turn + (way * n * Math.PI) / 100;
    return { index: a.index + Math.cos(angle) * radius, price: a.price + Math.sin(angle) * radius * scale };
  });
  return [...ray(name, a, b), ...branches(name, spiral, newest, last)];
};
