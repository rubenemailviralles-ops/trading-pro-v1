import type { BoxData, LineDrawingData } from 'oakscriptjs';
import {
  AMBER, atr, BLUE, both, DOWN, empty, fill, GREY, highest, int, line, lowest, make, never, num, Own, OwnEvent, pivots, Prices, UP, VIOLET, wayColors, Worked,
} from './kit';

const SHOWN = 12; // zones on the chart at once
export const pair = (id: string, up: string, down: string, mark?: string): OwnEvent[] => [{ id: `${id}-up`, title: up, mark }, { id: `${id}-down`, title: down, mark }];

interface Swing { at: number; price: number; isBroken: boolean }
/**
 * Breaks of structure: price closes beyond the last swing high or low. Against the trend it is a change of character.
 * A swing counts once `size` candles have closed after it.
 */
export const structureOf = (p: Prices, size: number) => {
  const [tops, bottoms] = [pivots(p.high, size, size, true), pivots(p.low, size, size, false)];
  const [high, low] = [empty(p.n), empty(p.n)];
  const way = Array<number>(p.n).fill(0);
  const events = { 'bos-up': never(p.n), 'bos-down': never(p.n), 'choch-up': never(p.n), 'choch-down': never(p.n) };
  const breaks: { from: number; to: number; price: number; isUp: boolean; isChange: boolean }[] = [];
  let [top, bottom]: (Swing | null)[] = [null, null];
  let trend = 0;
  for (let i = 0; i < p.n; i++) {
    if (tops[i]) top = { at: i - size, price: p.high[i - size], isBroken: false };
    if (bottoms[i]) bottom = { at: i - size, price: p.low[i - size], isBroken: false };
    ([[top, 1], [bottom, -1]] as const).forEach(([swing, side]) => {
      if (!swing || swing.isBroken || (p.close[i] - swing.price) * side <= 0) return;
      swing.isBroken = true;
      const isChange = trend === -side;
      events[`${isChange ? 'choch' : 'bos'}-${side > 0 ? 'up' : 'down'}`][i] = true;
      breaks.push({ from: swing.at, to: i, price: swing.price, isUp: side > 0, isChange });
      trend = side;
    });
    high[i] = top?.price ?? NaN;
    low[i] = bottom?.price ?? NaN;
    way[i] = trend;
  }
  return { high, low, way, events, breaks };
};
type Structure = ReturnType<typeof structureOf>;
export const breakStrokes = (p: Prices, { breaks }: Structure): LineDrawingData[] => breaks.slice(-40).map(b => ({
  time1: p.time[b.from], price1: b.price, time2: p.time[b.to], price2: b.price, color: b.isUp ? UP : DOWN, width: 1, style: b.isChange ? 'solid' : 'dashed',
}));

export interface Zone { from: number; low: number; high: number; isUp: boolean; isLeft: boolean; wasTouched: boolean; isFlipped?: boolean }
/**
 * Follows zones through the candles after them. Price comes back when it enters one that it had left, and a zone is over
 * once price closes through it.
 */
export const followZones = (p: Prices, found: (Omit<Zone, 'isLeft' | 'wasTouched'> | null)[][], onBroken?: (zone: Zone, i: number) => void, isOver: 'close' | 'fill' = 'close') => {
  const lines = { bullTop: empty(p.n), bullBottom: empty(p.n), bearTop: empty(p.n), bearBottom: empty(p.n) };
  const back = { up: never(p.n), down: never(p.n) };
  const broken = { up: never(p.n), down: never(p.n) };
  let live: Zone[] = [];
  for (let i = 0; i < p.n; i++) {
    live = live.filter(zone => {
      const [near, far] = zone.isUp ? [p.low[i] <= zone.high, (isOver === 'fill' ? p.low : p.close)[i] < zone.low] : [p.high[i] >= zone.low, (isOver === 'fill' ? p.high : p.close)[i] > zone.high];
      if (near && zone.isLeft && !zone.wasTouched) { zone.wasTouched = true; if (!far || isOver === 'fill') back[zone.isUp ? 'up' : 'down'][i] = true; }
      if (!near) zone.isLeft = true;
      if (!far) return true;
      if (zone.isUp ? p.close[i] < zone.low : p.close[i] > zone.high) { broken[zone.isUp ? 'down' : 'up'][i] = true; onBroken?.(zone, i); }
      return false;
    });
    found[i]?.forEach(zone => { if (zone) live.push({ ...zone, isLeft: false, wasTouched: false }); });
    if (live.length > 200) live = live.slice(-200);
    for (const zone of live) {
      // The last one on each side is the one that a trader looks at
      const side = zone.isUp ? 'bull' : 'bear';
      lines[`${side}Top`][i] = zone.high;
      lines[`${side}Bottom`][i] = zone.low;
    }
  }
  return { lines, back, broken, live };
};
export const zoneBoxes = (p: Prices, zones: Zone[], text: string, [up, down] = [UP, DOWN]): BoxData[] => zones.slice(-SHOWN).map(z => ({
  time1: p.time[z.from], time2: p.time[p.n - 1], price1: z.high, price2: z.low, bgColor: `${z.isUp ? up : down}26`, borderColor: `${z.isUp ? up : down}70`, borderWidth: 1, extend: 'right' as const,
  text, textColor: z.isUp ? up : down, textSize: 'small' as const, textHAlign: 'right' as const,
}));
export const ZONE_LINES = (name: string) => [
  line('bullTop', `Top of the bullish ${name}`, UP, { style: 'steplinebr', lineWidth: 1, mirror: 'bearBottom', display: 'none' }), line('bullBottom', `Bottom of the bullish ${name}`, UP, { style: 'steplinebr', lineWidth: 1, mirror: 'bearTop', display: 'none' }),
  line('bearTop', `Top of the bearish ${name}`, DOWN, { style: 'steplinebr', lineWidth: 1, mirror: 'bullBottom', display: 'none' }), line('bearBottom', `Bottom of the bearish ${name}`, DOWN, { style: 'steplinebr', lineWidth: 1, mirror: 'bullTop', display: 'none' }),
];

/** The last candle against the move, before the move that broke the structure */
export const blocksOf = (p: Prices, { breaks }: Structure) => {
  const found: Omit<Zone, 'isLeft' | 'wasTouched'>[][] = [];
  breaks.forEach(({ from, to, isUp }) => {
    let at = -1;
    for (let k = from; k < to; k++) {
      const isAgainst = isUp ? p.close[k] < p.open[k] : p.close[k] > p.open[k];
      if (isAgainst && (at < 0 || (isUp ? p.low[k] <= p.low[at] : p.high[k] >= p.high[at]))) at = k;
    }
    if (at >= 0) (found[to] ??= []).push({ from: at, low: p.low[at], high: p.high[at], isUp });
  });
  return found;
};
/** Three candles of which the outer two do not meet */
export const gapsOf = (p: Prices, size: number) => {
  const range = atr(p, 14);
  const found: Omit<Zone, 'isLeft' | 'wasTouched'>[][] = [];
  for (let i = 2; i < p.n; i++) {
    const least = size > 0 ? range[i] * size : 0;
    if (p.low[i] - p.high[i - 2] > least && p.close[i - 1] > p.high[i - 2]) found[i] = [{ from: i - 1, low: p.high[i - 2], high: p.low[i], isUp: true }];
    else if (p.low[i - 2] - p.high[i] > least && p.close[i - 1] < p.low[i - 2]) found[i] = [{ from: i - 1, low: p.high[i], high: p.low[i - 2], isUp: false }];
  }
  return found;
};
/** Price takes out a swing and closes back on the side that it came from */
export const sweepsOf = (p: Prices, size: number, equal: number) => {
  const range = atr(p, 14);
  const events = { 'sweep-up': never(p.n), 'sweep-down': never(p.n), 'equal-up': never(p.n), 'equal-down': never(p.n) };
  const [above, below] = [empty(p.n), empty(p.n)];
  const strokes: LineDrawingData[] = [];
  const side = (isHigh: boolean) => {
    const [edge, out, name] = isHigh ? [p.high, above, 'down'] as const : [p.low, below, 'up'] as const;
    const way = isHigh ? 1 : -1;
    let live: { at: number; price: number }[] = [];
    pivots(edge, size, size, isHigh).forEach((is, i) => {
      live = live.filter(level => {
        if ((edge[i] - level.price) * way <= 0) return true;
        if ((p.close[i] - level.price) * way < 0) {
          events[`sweep-${name}`][i] = true;
          strokes.push({ time1: p.time[level.at], price1: level.price, time2: p.time[i], price2: level.price, color: isHigh ? DOWN : UP, width: 1, style: 'dotted' });
        }
        return false;
      });
      if (is) {
        const price = edge[i - size];
        if (live.some(l => Math.abs(l.price - price) <= range[i] * equal)) events[`equal-${name}`][i] = true;
        live = [...live, { at: i - size, price }].slice(-50);
      }
      // The nearest that is still there
      if (live.length > 0) out[i] = isHigh ? Math.min(...live.map(l => l.price)) : Math.max(...live.map(l => l.price));
    });
  };
  side(true);
  side(false);
  return { events, lines: { above, below }, strokes: strokes.sort((a, b) => a.time2 - b.time2).slice(-30) };
};

const STRUCTURE_EVENTS = [...pair('bos', 'Break of structure up', 'Break of structure down', 'BOS'), ...pair('choch', 'Change of character up', 'Change of character down', 'CHoCH')];
const [OLDER, NEWER] = [GREY, VIOLET];

export const STRUCTURE: Own[] = [
  {
    id: 'own-structure', name: 'Market structure', shortName: 'Structure', category: 'Trend', overlay: true, aliases: ['bos choch', 'bos and choch', 'ict market structure', 'msb indicator', 'mss indicator'],
    description: 'Marks breaks of structure (BOS) and changes of character (CHoCH) at swing highs and lows.',
    inputs: [int('size', 'Candles on each side of a swing', 5, 1, 100)],
    lines: [line('high', 'Last swing high', DOWN, { style: 'steplinebr', lineWidth: 1, mirror: 'low', display: 'none' }), line('low', 'Last swing low', UP, { style: 'steplinebr', lineWidth: 1, mirror: 'high', display: 'none' })], events: STRUCTURE_EVENTS,
    work: (p, { size }) => { const found = structureOf(p, size); return { lines: { high: found.high, low: found.low }, events: found.events, strokes: breakStrokes(p, found) }; },
  },
  {
    id: 'own-order-blocks', name: 'Order blocks', shortName: 'Order blocks', category: 'Trend', overlay: true, aliases: ['order block indicator', 'ict order blocks'],
    description: 'The last candle against the move before price broke structure. Shown until price closes through it.',
    inputs: [int('size', 'Candles on each side of a swing', 5, 1, 100)], lines: ZONE_LINES('block'),
    events: [...pair('back', 'Price returns to a bullish order block', 'Price returns to a bearish order block', 'OB'), ...pair('broken', 'Price breaks a bearish order block', 'Price breaks a bullish order block')],
    work: (p, { size }) => {
      const { lines, back, broken, live } = followZones(p, blocksOf(p, structureOf(p, size)));
      return { lines, events: { 'back-up': back.up, 'back-down': back.down, 'broken-up': broken.up, 'broken-down': broken.down }, boxes: zoneBoxes(p, live, 'OB') };
    },
  },
  {
    id: 'own-gaps', name: 'Fair value gaps', shortName: 'FVG', category: 'Trend', overlay: true, aliases: ['fvg indicator', 'imbalance', 'ict fair value gap', 'ict fvg'],
    description: 'Gaps between three candles that price often comes back to, and broken gaps that work the other way (IFVG).',
    inputs: [num('size', 'Smallest size, in ATRs', 0.25, 0, 10, 0.05)], lines: ZONE_LINES('gap'),
    events: [...pair('back', 'Price returns to a bullish gap', 'Price returns to a bearish gap', 'FVG'), ...pair('flip', 'A bearish gap is broken', 'A bullish gap is broken'), ...pair('new', 'New bullish gap', 'New bearish gap')],
    work: (p, { size }) => {
      const gaps = gapsOf(p, size);
      const { lines, back, broken, live } = followZones(p, gaps);
      const fresh = (isUp: boolean) => make(p.n, i => Boolean(gaps[i]?.some(g => g.isUp === isUp)));
      return { lines, events: { 'back-up': back.up, 'back-down': back.down, 'flip-up': broken.up, 'flip-down': broken.down, 'new-up': fresh(true), 'new-down': fresh(false) }, boxes: zoneBoxes(p, live, 'FVG') };
    },
  },
  {
    id: 'own-liquidity', name: 'Liquidity sweeps', shortName: 'Liquidity', category: 'Trend', overlay: true, aliases: ['liquidity sweep indicator', 'liquidity grab', 'stop hunt', 'ict liquidity sweep', 'swing failure pattern', 'sfp indicator', 'equal highs and lows'],
    description: 'Marks where price takes the stops beyond a swing high or low and closes back. Also finds equal highs and lows.',
    inputs: [int('size', 'Candles on each side of a swing', 5, 1, 100), num('equal', 'Equal within this many ATRs', 0.1, 0, 2, 0.05)],
    lines: [line('above', 'Nearest untaken high', DOWN, { style: 'steplinebr', lineWidth: 1, linestyle: 'dotted', mirror: 'below' }), line('below', 'Nearest untaken low', UP, { style: 'steplinebr', lineWidth: 1, linestyle: 'dotted', mirror: 'above' })],
    events: [...pair('sweep', 'Lows are swept', 'Highs are swept', 'Sweep'), { id: 'equal-down', title: 'Equal highs', mark: 'EQH' }, { id: 'equal-up', title: 'Equal lows', mark: 'EQL' }],
    work: (p, { size, equal }) => sweepsOf(p, size, equal),
  },
  {
    id: 'own-discount', name: 'Premium and discount', shortName: 'Premium', category: 'Channels & Bands', overlay: true, aliases: ['premium discount', 'optimal trade entry indicator', 'ict optimal trade entry', 'ict ote', 'ict dealing range'],
    description: 'Splits the last range into an expensive and a cheap half, with the optimal trade entry (OTE) zone.',
    inputs: [int('length', 'Candles in the range', 50, 5)],
    lines: [line('high', 'Range high', DOWN, { lineWidth: 1, mirror: 'low' }), line('middle', 'Middle of the range', GREY, { lineWidth: 1 }), line('low', 'Range low', UP, { lineWidth: 1, mirror: 'high' }), line('ote62', 'OTE 62%', AMBER, { lineWidth: 1, style: 'steplinebr' }), line('ote79', 'OTE 79%', AMBER, { lineWidth: 1, style: 'steplinebr' })],
    fills: [fill('high', 'middle', `${DOWN}10`), fill('middle', 'low', `${UP}10`), fill('ote62', 'ote79', `${AMBER}28`)], events: pair('signal', 'Price enters the OTE zone for a buy', 'Price enters the OTE zone for a sell', 'OTE'),
    work: (p, { length }) => {
      const [high, low] = [highest(p.high, length), lowest(p.low, length)];
      const [ote62, ote79] = [empty(p.n), empty(p.n)];
      const way = Array<number>(p.n).fill(0);
      let [topAt, bottomAt] = [0, 0];
      const last = (values: number[], edge: number, i: number, before: number) => { if (values[i] === edge) return i; if (before > i - length && values[before] === edge) return before; for (let k = i; k > i - length; k--) if (values[k] === edge) return k; return i; };
      for (let i = length - 1; i < p.n; i++) {
        topAt = last(p.high, high[i], i, topAt);
        bottomAt = last(p.low, low[i], i, bottomAt);
        way[i] = topAt > bottomAt ? 1 : topAt < bottomAt ? -1 : 0;
        const size = high[i] - low[i];
        ote62[i] = way[i] > 0 ? high[i] - size * 0.62 : low[i] + size * 0.62;
        ote79[i] = way[i] > 0 ? high[i] - size * 0.79 : low[i] + size * 0.79;
      }
      const inside = (side: number) => make(p.n, i => way[i] === side && (side > 0 ? p.low[i] <= ote62[i] && p.close[i] >= ote79[i] : p.high[i] >= ote62[i] && p.close[i] <= ote79[i]));
      const enters = (is: boolean[]) => is.map((v, i) => i > 0 && v && !is[i - 1]);
      return { lines: { high, low, middle: both(high, low, (a, b) => (a + b) / 2), ote62, ote79 }, events: { 'signal-up': enters(inside(1)), 'signal-down': enters(inside(-1)) } };
    },
  },
  {
    id: 'own-trendlines', name: 'Automatic trendlines with breaks', shortName: 'Trendlines', category: 'Trend', overlay: true, aliases: ['trendlines with breaks', 'auto trendlines', 'trendline breakout indicator'],
    description: 'Draws falling and rising trendlines from the last swings and marks each break.',
    inputs: [int('size', 'Candles on each side of a swing', 14, 2, 200), num('slope', 'Steepness', 1, 0, 20)],
    lines: [line('top', 'Falling trendline', DOWN, { style: 'steplinebr', mirror: 'bottom' }), line('bottom', 'Rising trendline', UP, { style: 'steplinebr', mirror: 'top' })], events: pair('signal', 'Price breaks the falling trendline', 'Price breaks the rising trendline', 'Break'),
    work: (p, { size, slope }) => {
      const range = atr(p, size);
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      const side = (isHigh: boolean) => {
        const edge = isHigh ? p.high : p.low;
        const way = isHigh ? 1 : -1;
        const out = empty(p.n);
        let [price, step, isOpen] = [NaN, 0, false];
        pivots(edge, size, size, isHigh).forEach((is, i) => {
          price -= step * way;
          if (is && Number.isFinite(range[i])) { step = (range[i] / size) * slope; price = edge[i - size] - step * size * way; isOpen = true; }
          if (!isOpen) return;
          if (!is) out[i] = price; // a gap where a new line starts
          if ((p.close[i] - price) * way > 0) { events[isHigh ? 'signal-up' : 'signal-down'][i] = true; isOpen = false; }
        });
        return out;
      };
      return { lines: { top: side(true), bottom: side(false) }, events };
    },
  },
  {
    id: 'own-darvas', name: 'Darvas boxes', shortName: 'Darvas', category: 'Channels & Bands', overlay: true, aliases: ['darvas box', 'darvas'],
    description: 'Nicolas Darvas’ boxes: a high and a low that both held for three candles. Buy the break.',
    inputs: [int('hold', 'Candles that must hold', 3, 1, 50)], lines: [line('top', 'Box top', UP, { style: 'steplinebr', mirror: 'bottom' }), line('bottom', 'Box bottom', DOWN, { style: 'steplinebr', mirror: 'top' })], events: pair('signal', 'Price breaks out of the box', 'Price falls out of the box', 'Box'),
    work: (p, { hold }) => {
      const [top, bottom] = [empty(p.n), empty(p.n)];
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      let [high, low, highAt, lowAt, stage] = [p.high[0], Infinity, 0, 0, 0];
      for (let i = 1; i < p.n; i++) {
        if (stage === 2) {
          if (p.close[i] > high || p.close[i] < low) {
            events[p.close[i] > high ? 'signal-up' : 'signal-down'][i] = true;
            [high, highAt, stage] = [p.high[i], i, 0];
            continue;
          }
        } else if (p.high[i] > high) { [high, highAt, stage] = [p.high[i], i, 0]; } else if (stage === 0 && i - highAt >= hold) {
          stage = 1;
          low = Infinity;
          for (let k = highAt + 1; k <= i; k++) if (p.low[k] <= low) { low = p.low[k]; lowAt = k; }
        } else if (stage === 1 && p.low[i] < low) { low = p.low[i]; lowAt = i; }
        if (stage === 1 && i - lowAt >= hold) stage = 2;
        if (stage === 2) { top[i] = high; bottom[i] = low; }
      }
      return { lines: { top, bottom }, events };
    },
  },
  {
    id: 'own-false-break', name: 'False breakouts', shortName: 'False break', category: 'Trend', overlay: true, aliases: ['turtle soup', 'ict turtle soup', 'false breakout indicator', 'failed breakout'],
    description: 'A new low or high that fails at once. Linda Raschke and Larry Connors call it Turtle Soup.',
    inputs: [int('length', 'Look back', 20, 3), int('apart', 'Least candles since the old edge', 4)],
    lines: [line('high', 'Old high', DOWN, { lineWidth: 1, mirror: 'low' }), line('low', 'Old low', UP, { lineWidth: 1, mirror: 'high' })], events: pair('signal', 'False break of the lows', 'False break of the highs', 'Fail'),
    work: (p, { length, apart }) => {
      const before = (values: number[]) => values.map((_, i) => (i === 0 ? NaN : values[i - 1]));
      const [high, low] = [before(highest(p.high, length)), before(lowest(p.low, length))];
      const isOld = (values: number[], edge: number, i: number) => { for (let k = Math.max(0, i - apart + 1); k < i; k++) if (values[k] === edge) return false; return true; };
      return { lines: { high, low }, events: { 'signal-up': make(p.n, i => p.low[i] < low[i] && p.close[i] > low[i] && isOld(p.low, low[i], i)), 'signal-down': make(p.n, i => p.high[i] > high[i] && p.close[i] < high[i] && isOld(p.high, high[i], i)) } };
    },
  },
  {
    id: 'own-bar-types', name: 'Inside, outside and directional bars', shortName: '1-2-3 bars', category: 'Trend', overlay: true, aliases: ['the strat', 'strat candles', '123 bars'],
    description: 'Sorts candles into inside (1), one way (2) and outside (3), as Rob Smith does, and marks his reversals.',
    inputs: [], lines: [], events: [...pair('inside', 'Breaks up from an inside bar', 'Breaks down from an inside bar', '2-1-2'), ...pair('turn', 'One way bar turns up', 'One way bar turns down'), ...pair('outside', 'Bullish outside bar', 'Bearish outside bar', '3')],
    work: p => {
      const kind = make(p.n, i => {
        if (i === 0) return 0;
        const [isHigher, isLower] = [p.high[i] > p.high[i - 1], p.low[i] < p.low[i - 1]];
        return isHigher && isLower ? 3 : isHigher ? 2 : isLower ? -2 : 1;
      });
      const isGreen = make(p.n, i => p.close[i] > p.open[i]);
      return {
        events: {
          'inside-up': kind.map((k, i) => i > 1 && k === 2 && kind[i - 1] === 1 && isGreen[i]), 'inside-down': kind.map((k, i) => i > 1 && k === -2 && kind[i - 1] === 1 && !isGreen[i]),
          'turn-up': kind.map((k, i) => k === 2 && kind[i - 1] === -2 && isGreen[i]), 'turn-down': kind.map((k, i) => k === -2 && kind[i - 1] === 2 && !isGreen[i]),
          'outside-up': kind.map((k, i) => k === 3 && isGreen[i]), 'outside-down': kind.map((k, i) => k === 3 && !isGreen[i]),
        },
        candleColors: kind.map(k => (k === 1 ? AMBER : k === 3 ? VIOLET : undefined)),
      };
    },
  },
  {
    id: 'own-smart-money', name: 'Smart money concepts', shortName: 'SMC', category: 'Trend', overlay: true, aliases: ['smc', 'smc indicator', 'smart money'],
    description: 'Structure, order blocks, fair value gaps, sweeps and the middle of the range in one. What the paid SMC tools are built on.',
    inputs: [int('size', 'Candles on each side of a swing', 5, 1, 100), int('big', 'Same for the larger swings', 25, 2, 200), num('gap', 'Smallest gap, in ATRs', 0.5, 0, 10, 0.05)],
    lines: [
      line('high', 'Large swing high', DOWN, { style: 'steplinebr', lineWidth: 1, mirror: 'low' }), line('middle', 'Middle of the swing', GREY, { style: 'steplinebr', lineWidth: 1, linestyle: 'dotted' }), line('low', 'Large swing low', UP, { style: 'steplinebr', lineWidth: 1, mirror: 'high' }),
      line('trend', 'Trend of the structure', OLDER, { display: 'none' }),
    ],
    events: [...STRUCTURE_EVENTS, ...pair('block', 'Price returns to a bullish order block', 'Price returns to a bearish order block'), ...pair('gap', 'Price returns to a bullish gap', 'Price returns to a bearish gap'), ...pair('sweep', 'Lows are swept', 'Highs are swept')],
    work: (p, { size, big, gap }): Worked => {
      const [small, large] = [structureOf(p, size), structureOf(p, big)];
      const blocks = followZones(p, blocksOf(p, small));
      const gaps = followZones(p, gapsOf(p, gap));
      const sweeps = sweepsOf(p, size, 0);
      return {
        lines: { high: large.high, low: large.low, middle: both(large.high, large.low, (a, b) => (a + b) / 2), trend: small.way }, colors: { trend: wayColors(small.way) },
        events: { ...small.events, 'block-up': blocks.back.up, 'block-down': blocks.back.down, 'gap-up': gaps.back.up, 'gap-down': gaps.back.down, 'sweep-up': sweeps.events['sweep-up'], 'sweep-down': sweeps.events['sweep-down'] },
        boxes: [...zoneBoxes(p, blocks.live.slice(-6), 'OB'), ...zoneBoxes(p, gaps.live.slice(-6), 'FVG', [BLUE, NEWER])], strokes: breakStrokes(p, small),
      };
    },
  },
];
