import type { BoxData, LineDrawingData } from 'oakscriptjs';
import {
  AMBER, atr, BLUE, both, crossesDown, crossesUp, DOWN, ema, empty, fill, GREY, highest, int, level, line, lowest, make, minus, never, num, Own, pivots, Prices, rma, sma, stdev, TEAL, trueRange, turns, UP, VIOLET, wayColors,
} from './kit';
import { followZones, pair, Zone, zoneBoxes, ZONE_LINES } from './structure';

/** What the trading communities on YouTube, Instagram and Discord teach most, written from how they describe it in public. */
type Found = Omit<Zone, 'isLeft' | 'wasTouched'>;
const STEP = { style: 'steplinebr', lineWidth: 1 } as const;
/** Some markets have no volume, where the size of the candle has to tell */
const effortOf = (p: Prices) => (p.volume.some(v => v > 0) ? p.volume : trueRange(p));
const zoned = (p: Prices, found: Found[][], text: string, isOver: 'close' | 'fill' = 'close') => {
  const { lines, back, broken, live } = followZones(p, found, undefined, isOver);
  return { lines, boxes: zoneBoxes(p, live, text), back, broken };
};

const MOST_BASE = 6; // candles
/** Where price rested before it left with one large candle */
const basesOf = (p: Prices, size: number) => {
  const range = atr(p, 14);
  const found: Found[][] = [];
  for (let i = 1; i < p.n; i++) {
    const usual = range[i - 1];
    const body = p.close[i] - p.open[i];
    if (!(Math.abs(body) >= usual * size) || Math.abs(body) < (p.high[i] - p.low[i]) * 0.6) continue;
    let from = i;
    while (from > 0 && i - from < MOST_BASE && Math.abs(p.close[from - 1] - p.open[from - 1]) <= usual * 0.5 && p.high[from - 1] - p.low[from - 1] <= usual * 1.3) from--;
    if (from === i) continue;
    const [high, low] = [Math.max(...p.high.slice(from, i)), Math.min(...p.low.slice(from, i))];
    if (body > 0 ? p.close[i] > high : p.close[i] < low) found[i] = [{ from, low, high, isUp: body > 0 }];
  }
  return found;
};

interface Turn { at: number; price: number; isHigh: boolean }
interface Shape { name: string; kind: 'turn' | 'range'; way: number; points: Turn[]; top: [Turn, Turn] | null; bottom: [Turn, Turn] | null; since: number }
const along = ([a, b]: [Turn, Turn], at: number) => a.price + ((b.price - a.price) / (b.at - a.at)) * (at - a.at);
/** The shape that the last turning points make, if any */
const shapeOf = (all: Turn[], range: number, equal: number): Omit<Shape, 'since'> | null => {
  const isNear = (a: number, b: number) => Math.abs(a - b) <= range * equal;
  if (all.length >= 5) {
    const [left, in1, head, in2, right] = all.slice(-5);
    const way = head.isHigh ? -1 : 1; // the way out
    if ((left.price - head.price) * way > range && (right.price - head.price) * way > range && isNear(left.price, right.price) && isNear(in1.price, in2.price)) {
      return { name: way < 0 ? 'Head and shoulders' : 'Inverse head and shoulders', kind: 'turn', way, points: [left, in1, head, in2, right], top: way > 0 ? [in1, in2] : null, bottom: way < 0 ? [in1, in2] : null };
    }
  }
  if (all.length >= 4) {
    const last = all.slice(-4);
    const [highs, lows] = [last.filter(t => t.isHigh), last.filter(t => !t.isHigh)] as [Turn, Turn][];
    const [top, bottom] = [highs, lows];
    const [from, to] = [last[0].at, last[3].at];
    const [wide, now] = [along(top, from) - along(bottom, from), along(top, to) - along(bottom, to)];
    const [rise, lift] = [top[1].price - top[0].price, bottom[1].price - bottom[0].price];
    const isFlat = (move: number) => Math.abs(move) <= range * equal;
    const shape = (name: string, way = 0) => ({ name, kind: 'range' as const, way, points: last, top, bottom });
    if (now > 0 && wide > range && now < wide * 0.75) {
      if (rise > 0 && lift > 0 && !isFlat(rise)) return shape('Rising wedge');
      if (rise < 0 && lift < 0 && !isFlat(lift)) return shape('Falling wedge');
      return shape(isFlat(rise) ? 'Ascending triangle' : isFlat(lift) ? 'Descending triangle' : 'Triangle');
    }
    if (now > range && isFlat(now - wide)) {
      const before = all[all.length - 5];
      const pole = before ? last[0].price - before.price : 0;
      // A flag leans against the run before it
      if (Math.abs(pole) > wide * 2 && rise * pole < 0 && lift * pole < 0) return shape(pole > 0 ? 'Bull flag' : 'Bear flag');
      if (isFlat(rise) && isFlat(lift)) return shape('Rectangle');
    }
  }
  if (all.length >= 3) {
    const [one, middle, two] = all.slice(-3);
    if (isNear(one.price, two.price) && Math.abs(middle.price - one.price) > range * 2) {
      const way = one.isHigh ? -1 : 1;
      const neck: [Turn, Turn] = [middle, { ...middle, at: two.at }];
      return { name: way < 0 ? 'Double top' : 'Double bottom', kind: 'turn', way, points: [one, middle, two], top: way > 0 ? neck : null, bottom: way < 0 ? neck : null };
    }
  }
  return null;
};

/** How many times the candles of the chart fit in a longer one, by the clock */
const longer = (p: Prices, times: number) => {
  const span = p.seconds * times;
  return make(p.n, i => Math.floor(p.time[i] / span));
};

const roundStep = (price: number, share: number) => {
  const about = Math.abs(price) * (share / 100);
  if (!(about > 0)) return NaN;
  const ten = 10 ** Math.floor(Math.log10(about));
  return ([1, 2.5, 5, 10].reduce((a, b) => (Math.abs(b - about / ten) < Math.abs(a - about / ten) ? b : a))) * ten;
};

export const COMMUNITY: Own[] = [
  {
    id: 'own-supply-demand', name: 'Supply and demand zones', shortName: 'Supply and demand', category: 'Trend', overlay: true, aliases: ['supply demand', 'supply and demand', 'supply zones', 'demand zones', 'supply and demand indicator', 'drop base rally', 'rally base drop'],
    description: 'Boxes where price rested before it left with a large candle. Marks the first time that price comes back.',
    inputs: [num('size', 'Smallest candle that leaves, in ATRs', 1.2, 0.1, 10)], lines: ZONE_LINES('zone'),
    events: [...pair('signal', 'Price returns to a demand zone', 'Price returns to a supply zone', 'Zone'), ...pair('break', 'Price breaks a supply zone', 'Price breaks a demand zone')],
    work: (p, { size }) => {
      const { lines, boxes, back, broken } = zoned(p, basesOf(p, size), 'Zone');
      return { lines, boxes: boxes.map(b => ({ ...b, text: b.textColor === UP ? 'Demand' : 'Supply' })), events: { 'signal-up': back.up, 'signal-down': back.down, 'break-up': broken.up, 'break-down': broken.down } };
    },
  },
  {
    id: 'own-chart-patterns', name: 'Chart patterns', shortName: 'Chart patterns', category: 'Trend', overlay: true,
    aliases: ['chart pattern', 'automatic chart patterns', 'auto chart patterns', 'chart pattern recognition', 'head and shoulders', 'inverse head and shoulders', 'triangles', 'wedges', 'rising wedge', 'falling wedge', 'bull flag', 'bear flag', 'flags', 'ascending triangle', 'descending triangle', 'rectangles'],
    description: 'Finds head and shoulders, double tops and bottoms, triangles, wedges, flags and rectangles, and marks when price breaks out.',
    inputs: [int('size', 'Candles on each side of a turn', 5, 1, 100), num('equal', 'Equal within this many ATRs', 0.8, 0, 10), int('wait', 'Candles to wait for the break', 40, 1, 500)],
    lines: [line('top', 'Top of the pattern', DOWN, { ...STEP, mirror: 'bottom' }), line('bottom', 'Bottom of the pattern', UP, { ...STEP, mirror: 'top' })],
    events: [...pair('signal', 'Price breaks out of a pattern upwards', 'Price breaks out of a pattern downwards', 'Pattern'), ...pair('turn', 'Breaks an inverse head and shoulders or double bottom', 'Breaks a head and shoulders or double top'), ...pair('range', 'Breaks a triangle, wedge, flag or rectangle upwards', 'Breaks a triangle, wedge, flag or rectangle downwards')],
    work: (p, { size, equal, wait }) => {
      const lines = { top: empty(p.n), bottom: empty(p.n) };
      const events = Object.fromEntries(['signal', 'turn', 'range'].flatMap(id => [[`${id}-up`, never(p.n)], [`${id}-down`, never(p.n)]])) as Record<string, boolean[]>;
      const range = atr(p, 14);
      const [tops, bottoms] = [pivots(p.high, size, size, true), pivots(p.low, size, size, false)];
      let all: Turn[] = [];
      let shape: Shape | null = null;
      const done: { shape: Shape; to: number; way: number }[] = [];
      for (let i = 0; i < p.n; i++) {
        if (shape) {
          const [top, bottom] = [shape.top ? along(shape.top, i) : NaN, shape.bottom ? along(shape.bottom, i) : NaN];
          const way = p.close[i] > top ? 1 : p.close[i] < bottom ? -1 : 0;
          const head = shape.points[shape.kind === 'turn' ? shape.points.length - 1 : 0];
          if (way !== 0) {
            [`signal`, shape.kind].forEach(id => { events[`${id}-${way > 0 ? 'up' : 'down'}`][i] = true; });
            done.push({ shape, to: i, way });
            shape = null;
          } else if (i - shape.since > wait || top <= bottom || (shape.kind === 'turn' && (p.close[i] - head.price) * shape.way < 0)) shape = null;
          else [lines.top[i], lines.bottom[i]] = [top, bottom];
        }
        let isNew = false;
        ([[tops, true], [bottoms, false]] as const).forEach(([turnsAt, isHigh]) => {
          if (!turnsAt[i]) return;
          const turn = { at: i - size, price: (isHigh ? p.high : p.low)[i - size], isHigh };
          const last = all[all.length - 1];
          if (last?.isHigh === isHigh) { if ((turn.price - last.price) * (isHigh ? 1 : -1) <= 0) return; all = all.slice(0, -1); }
          all = [...all, turn].slice(-6);
          isNew = true;
        });
        if (!isNew || !Number.isFinite(range[i])) continue;
        const found = shapeOf(all, range[i], equal);
        // Only one that price is still inside of
        if (found && !(found.top && p.close[i] > along(found.top, i)) && !(found.bottom && p.close[i] < along(found.bottom, i))) { shape = { ...found, since: i }; [lines.top[i], lines.bottom[i]] = [NaN, NaN]; }
      }
      const strokes: LineDrawingData[] = [];
      const boxes: BoxData[] = [];
      const shown = [...done.slice(-8), ...(shape ? [{ shape, to: p.n - 1, way: 0 }] : [])];
      shown.forEach(({ shape: s, to, way }) => {
        const color = way > 0 ? UP : way < 0 ? DOWN : AMBER;
        const stroke = (a: { at: number; price: number }, b: { at: number; price: number }, style: 'solid' | 'dashed') => strokes.push({ time1: p.time[a.at], price1: a.price, time2: p.time[b.at], price2: b.price, color, width: style === 'solid' ? 2 : 1, style });
        if (s.kind === 'turn') s.points.slice(1).forEach((point, k) => stroke(s.points[k], point, 'solid'));
        [s.top, s.bottom].forEach(edge => { if (edge) stroke(edge[0], { at: to, price: along(edge, to) }, s.kind === 'turn' ? 'dashed' : 'solid'); });
        const [high, low] = [Math.max(...s.points.map(t => t.price)), Math.min(...s.points.map(t => t.price))];
        boxes.push({ time1: p.time[s.points[0].at], time2: p.time[to], price1: high, price2: low, bgColor: `${color}0d`, borderColor: `${color}00`, borderWidth: 0, text: s.name, textColor: color, textSize: 'small', textHAlign: 'left', textVAlign: 'top' });
      });
      return { lines, events, strokes, boxes };
    },
  },
  {
    id: 'own-five-ema', name: '5 EMA alert candle', shortName: '5 EMA', category: 'Trend', overlay: true, aliases: ['5 ema strategy', '5 ema indicator', 'power of stocks', 'power of stocks 5 ema', 'subasish pani', 'alert candle'],
    description: 'A candle that closes without touching the 5 EMA is the alert candle. The signal is the break of its other side, back to the average.',
    inputs: [int('length', 'EMA length', 5, 2, 200)],
    lines: [line('ema', 'EMA', BLUE, { lineWidth: 1 }), line('buy', 'Buy above, the high of the alert candle', UP, { ...STEP, mirror: 'sell' }), line('sell', 'Sell below, the low of the alert candle', DOWN, { ...STEP, mirror: 'buy' }), line('buyStop', 'Low of the alert candle, for the stop', GREY, { ...STEP, mirror: 'sellStop' }), line('sellStop', 'High of the alert candle, for the stop', GREY, { ...STEP, mirror: 'buyStop' })],
    events: pair('signal', 'Price breaks above the alert candle', 'Price breaks below the alert candle', '5 EMA'),
    work: (p, { length }) => {
      const average = ema(p.close, length);
      const lines = { ema: average, buy: empty(p.n), sell: empty(p.n), buyStop: empty(p.n), sellStop: empty(p.n) };
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      let [below, above]: (number | null)[] = [null, null];
      for (let i = length; i < p.n; i++) {
        if (above !== null && p.low[i] < p.low[above]) { events['signal-down'][i] = true; [lines.sell[i], lines.sellStop[i]] = [p.low[above], p.high[above]]; above = null; }
        else if (p.low[i] > average[i]) above = i;
        if (below !== null && p.high[i] > p.high[below]) { events['signal-up'][i] = true; [lines.buy[i], lines.buyStop[i]] = [p.high[below], p.low[below]]; below = null; }
        else if (p.high[i] < average[i]) below = i;
        if (above !== null) [lines.sell[i], lines.sellStop[i]] = [p.low[above], p.high[above]];
        if (below !== null) [lines.buy[i], lines.buyStop[i]] = [p.high[below], p.low[below]];
      }
      return { lines, events };
    },
  },
  {
    id: 'own-volume-boxes', name: 'High volume boxes', shortName: 'Volume boxes', category: 'Volume', overlay: true, aliases: ['high volume box', 'volume boxes', 'volume support and resistance', 'support and resistance high volume boxes', 'volumetric support and resistance'],
    description: 'Support and resistance from turns where far more was traded than usual, with the break and the first return.',
    inputs: [int('size', 'Candles on each side of a turn', 10, 1, 200), num('volume', 'Volume around the turn, times the average', 1.1, 0, 20), num('tall', 'Height of a box, in ATRs', 0.6, 0.05, 10, 0.05)], lines: ZONE_LINES('box'),
    events: [...pair('signal', 'Price returns to support with high volume', 'Price returns to resistance with high volume', 'Box'), ...pair('break', 'Price breaks resistance with high volume', 'Price breaks support with high volume')],
    work: (p, { size, volume, tall }) => {
      const effort = effortOf(p);
      const [near, usual, range] = [sma(effort, 3), sma(effort, 50), atr(p, 14)];
      const found: Found[][] = [];
      ([true, false] as const).forEach(isHigh => pivots(isHigh ? p.high : p.low, size, size, isHigh).forEach((is, i) => {
        const at = i - size;
        if (!is || !(near[at + 1] >= usual[i] * volume)) return;
        const price = (isHigh ? p.high : p.low)[at];
        (found[i] ??= []).push({ from: at, high: isHigh ? price : price + range[i] * tall, low: isHigh ? price - range[i] * tall : price, isUp: !isHigh });
      }));
      const { lines, boxes, back, broken } = zoned(p, found, 'High volume');
      return { lines, boxes, events: { 'signal-up': back.up, 'signal-down': back.down, 'break-up': broken.up, 'break-down': broken.down } };
    },
  },
  {
    id: 'own-breakout-channels', name: 'Quiet range breakouts', shortName: 'Range breakouts', category: 'Channels & Bands', overlay: true, aliases: ['smart money breakout channels', 'breakout channels', 'breakout boxes', 'accumulation box', 'consolidation breakout', 'magic breakout indicator', 'breakout indicator'],
    description: 'Draws a box once price has gone quiet, where large traders may be filling their orders, and marks the close outside it.',
    inputs: [int('length', 'Candles to compare the quiet with', 60, 10, 500), int('box', 'Candles in the box', 14, 3, 200)],
    lines: [line('top', 'Top of the box', DOWN, { ...STEP, mirror: 'bottom' }), line('bottom', 'Bottom of the box', UP, { ...STEP, mirror: 'top' })], events: pair('signal', 'Price closes above the box', 'Price closes below the box', 'Breakout'),
    work: (p, { length, box }) => {
      const spread = stdev(p.close, box);
      const [least, top, bottom] = [lowest(spread, length), highest(p.high, box), lowest(p.low, box)];
      const lines = { top: empty(p.n), bottom: empty(p.n) };
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      const boxes: BoxData[] = [];
      let live: { from: number; top: number; bottom: number } | null = null;
      const draw = (b: NonNullable<typeof live>, to: number, color: string) => boxes.push({ time1: p.time[b.from], time2: p.time[to], price1: b.top, price2: b.bottom, bgColor: `${color}1f`, borderColor: color, borderWidth: 1 });
      for (let i = 1; i < p.n; i++) {
        if (live) {
          const way = p.close[i] > live.top ? 1 : p.close[i] < live.bottom ? -1 : 0;
          if (way === 0) [lines.top[i], lines.bottom[i]] = [live.top, live.bottom];
          else { events[way > 0 ? 'signal-up' : 'signal-down'][i] = true; draw(live, i, way > 0 ? UP : DOWN); live = null; }
        } else if (spread[i - 1] === least[i - 1] && spread[i] > spread[i - 1]) { live = { from: i - box + 1, top: top[i], bottom: bottom[i] }; [lines.top[i], lines.bottom[i]] = [top[i], bottom[i]]; }
      }
      boxes.splice(0, Math.max(0, boxes.length - 20));
      if (live) draw(live, p.n - 1, VIOLET);
      return { lines, events, boxes };
    },
  },
  {
    id: 'own-market-maker', name: 'Market maker averages', shortName: 'Market maker', category: 'Moving Averages', overlay: true, aliases: ['traders reality', 'traders reality main', 'market makers method', 'market maker method', 'mmm indicator', '5 13 50 200 800 ema'],
    description: 'The 5, 13, 50, 200 and 800 EMA with a cloud around the 50, as followers of the market makers method have on their charts.',
    inputs: [num('cloud', 'Width of the cloud, in deviations', 0.25, 0, 10, 0.05)],
    lines: [line('e5', 'EMA 5', AMBER, { lineWidth: 1 }), line('e13', 'EMA 13', TEAL, { lineWidth: 1 }), line('e50', 'EMA 50', BLUE), line('e200', 'EMA 200', GREY), line('e800', 'EMA 800', VIOLET), line('top', 'Top of the cloud', BLUE, { lineWidth: 1, mirror: 'bottom', display: 'none' }), line('bottom', 'Bottom of the cloud', BLUE, { lineWidth: 1, mirror: 'top', display: 'none' })],
    fills: [fill('top', 'bottom', `${BLUE}26`)], events: [...pair('signal', 'EMA 13 crosses above EMA 50', 'EMA 13 crosses below EMA 50', '13/50'), ...pair('order', 'EMA 5, 13, 50 and 200 line up for up', 'EMA 5, 13, 50 and 200 line up for down'), ...pair('cloud', 'Price closes above the cloud', 'Price closes below the cloud')],
    work: (p, { cloud }) => {
      const [e5, e13, e50, e200, e800] = [5, 13, 50, 200, 800].map(n => ema(p.close, n));
      const wide = stdev(p.close, 100).map(v => v * cloud);
      const [top, bottom] = [both(e50, wide, (a, b) => a + b), minus(e50, wide)];
      const way = make(p.n, i => (e5[i] > e13[i] && e13[i] > e50[i] && e50[i] > e200[i] ? 1 : e5[i] < e13[i] && e13[i] < e50[i] && e50[i] < e200[i] ? -1 : 0));
      return {
        lines: { e5, e13, e50, e200, e800, top, bottom },
        events: { 'signal-up': crossesUp(e13, e50), 'signal-down': crossesDown(e13, e50), 'order-up': way.map((w, i) => w === 1 && way[i - 1] !== 1), 'order-down': way.map((w, i) => w === -1 && way[i - 1] !== -1), 'cloud-up': crossesUp(p.close, top), 'cloud-down': crossesDown(p.close, bottom) },
      };
    },
  },
  {
    id: 'own-vector-zones', name: 'Vector candle zones', shortName: 'Vector zones', category: 'Volume', overlay: true, aliases: ['vector candle zone', 'vector zones', 'unrecovered vector candles', 'pvsra zones', 'vector candle indicator'],
    description: 'Keeps a box on each climax candle until price has come back through all of it, as traders expect it to be recovered.',
    inputs: [int('length', 'Candles to compare with', 10, 2), num('climax', 'Climax, times the usual', 2, 1, 20)], lines: ZONE_LINES('zone'), events: pair('signal', 'Price returns to a bullish vector candle', 'Price returns to a bearish vector candle', 'Vector'),
    work: (p, { length, climax }) => {
      const effort = effortOf(p);
      const spread = make(p.n, i => effort[i] * (p.high[i] - p.low[i]));
      const [usual, most] = [sma(effort, length), highest(spread, length)];
      const found: Found[][] = [];
      for (let i = 1; i < p.n; i++) {
        const isClimax = effort[i] > 0 && (effort[i] >= usual[i - 1] * climax || spread[i] >= most[i - 1]);
        if (isClimax && p.close[i] !== p.open[i]) found[i] = [{ from: i, low: Math.min(p.open[i], p.close[i]), high: Math.max(p.open[i], p.close[i]), isUp: p.close[i] > p.open[i] }];
      }
      const { lines, boxes, back } = zoned(p, found, 'Vector', 'fill');
      return { lines, boxes, events: { 'signal-up': back.up, 'signal-down': back.down } };
    },
  },
  {
    id: 'own-round-numbers', name: 'Round number levels', shortName: 'Round numbers', category: 'Trend', overlay: true, aliases: ['round numbers', 'psychological levels', 'psych levels', 'psychological level', 'quarter points', 'whole numbers'],
    description: 'Prices such as 1.1000 and 50,000, where many people place their orders. The distance follows the price.',
    inputs: [num('share', 'Distance, in percent of the price', 1, 0.01, 50, 0.05)],
    lines: [line('above', 'Round number above', DOWN, { ...STEP, mirror: 'below' }), line('below', 'Round number below', UP, { ...STEP, mirror: 'above' })], events: [...pair('signal', 'Turns up at a round number', 'Turns down at a round number', 'Round'), ...pair('break', 'Closes above a round number', 'Closes below a round number')],
    work: (p, { share }) => {
      const step = p.close.map(price => roundStep(price, share));
      // What is left of a division can be a hair off
      const below = make(p.n, i => Number((Math.floor(p.close[i] / step[i] + 1e-9) * step[i]).toPrecision(12)));
      const above = make(p.n, i => Number((below[i] + step[i]).toPrecision(12)));
      const at = (test: (i: number, high: number, low: number) => boolean) => make(p.n, i => i > 0 && test(i, above[i - 1], below[i - 1]));
      return {
        lines: { above, below },
        events: {
          'signal-up': at((i, _, low) => p.low[i] <= low && p.close[i] > low && p.close[i] > p.open[i]), 'signal-down': at((i, high) => p.high[i] >= high && p.close[i] < high && p.close[i] < p.open[i]),
          'break-up': at((i, high) => p.close[i] > high), 'break-down': at((i, _, low) => p.close[i] < low),
        },
      };
    },
  },
  {
    id: 'own-explosion', name: 'Explosion and dead zone', shortName: 'Explosion', category: 'Momentum', overlay: false, aliases: ['waddah attar explosion', 'waddah attar', 'wae', 'waddah'],
    description: 'How fast MACD grows against the width of the Bollinger Bands. Below the dead zone a move is too weak to trust. Known as Waddah Attar Explosion.',
    inputs: [num('speed', 'Sensitivity', 150, 1, 1000, 1), int('fast', 'Fast EMA', 20), int('slow', 'Slow EMA', 40), int('length', 'Band length', 20, 2), num('wide', 'Band deviations', 2, 0.1, 10), num('dead', 'Dead zone, in ATRs', 3.7, 0, 50)],
    lines: [line('push', 'Strength of the move', UP, { style: 'columns' }), line('explosion', 'Explosion line', AMBER), line('deadZone', 'Dead zone', GREY, { lineWidth: 1, linestyle: 'dashed' })], events: pair('signal', 'An up move beyond the explosion line and the dead zone', 'A down move beyond the explosion line and the dead zone', 'Explosion'),
    work: (p, { speed, fast, slow, length, wide, dead }) => {
      const macd = minus(ema(p.close, fast), ema(p.close, slow));
      const push = make(p.n, i => (i > 0 ? (macd[i] - macd[i - 1]) * speed : NaN));
      const explosion = stdev(p.close, length).map(v => v * wide * 2);
      const deadZone = atr(p, 100).map(v => v * dead);
      const is = (way: number) => make(p.n, i => i > 0 && push[i] * way > explosion[i] && push[i] * way > deadZone[i] && explosion[i] > deadZone[i] && explosion[i] > explosion[i - 1]);
      const first = (on: boolean[]) => on.map((v, i) => v && !on[i - 1]);
      return { lines: { push: push.map(Math.abs), explosion, deadZone }, colors: { push: push.map((v, i) => (Math.abs(v) >= Math.abs(push[i - 1]) ? (v > 0 ? UP : DOWN) : v > 0 ? `${UP}80` : `${DOWN}80`)) }, events: { 'signal-up': first(is(1)), 'signal-down': first(is(-1)) } };
    },
  },
  {
    id: 'own-impulse-macd', name: 'Impulse MACD', shortName: 'Impulse MACD', category: 'Momentum', overlay: false, aliases: ['macd alternative', 'impulse macd lazybear', 'better macd'],
    description: 'A MACD that stays at zero while price is inside its usual range, so that it gives fewer false signals in a sideways market.',
    inputs: [int('length', 'Average length', 34, 2), int('signal', 'Signal length', 9, 1)], levels: [level(0)],
    lines: [line('impulse', 'Impulse', UP, { style: 'histogram' }), line('signal', 'Signal line', AMBER, { lineWidth: 1 })], events: [...pair('signal', 'Impulse crosses above its signal line', 'Impulse crosses below its signal line'), ...pair('start', 'An up impulse begins', 'A down impulse begins', 'Impulse')],
    work: (p, { length, signal }) => {
      const [top, bottom] = [rma(p.high, length), rma(p.low, length)];
      const one = ema(p.hlc3, length);
      const middle = both(one, ema(one, length), (a, b) => a + (a - b));
      const impulse = make(p.n, i => (!Number.isFinite(middle[i]) || !Number.isFinite(top[i]) ? NaN : middle[i] > top[i] ? middle[i] - top[i] : middle[i] < bottom[i] ? middle[i] - bottom[i] : 0));
      const slow = sma(impulse, signal);
      return { lines: { impulse, signal: slow }, colors: { impulse: wayColors(impulse) }, events: { 'signal-up': crossesUp(impulse, slow), 'signal-down': crossesDown(impulse, slow), 'start-up': crossesUp(impulse, 0), 'start-down': crossesDown(impulse, 0) } };
    },
  },
  {
    id: 'own-climax-test', name: 'Climaxes and their tests', shortName: 'Climax test', category: 'Volume', overlay: true, aliases: ['climactic action', 'selling climax', 'buying climax', 'volume spread analysis', 'vsa', 'vsa indicator', 'no supply', 'no demand', 'secondary test'],
    description: 'A rush of volume at a new low or high, and the later return to it on less volume, as in volume spread analysis (VSA).',
    inputs: [num('volume', 'Volume of a climax, times the average', 2, 1, 20), num('tall', 'Height of a climax, in ATRs', 1.3, 0, 20), int('length', 'New high or low of this many candles', 20, 2, 500), num('less', 'Volume of a test, as a part of the climax', 0.6, 0.05, 1, 0.05), int('wait', 'Candles to wait for a test', 50, 1, 500)],
    lines: [line('high', 'High of the buying climax', DOWN, { ...STEP, mirror: 'low' }), line('low', 'Low of the selling climax', UP, { ...STEP, mirror: 'high' })], events: [...pair('signal', 'A selling climax passes its test', 'A buying climax passes its test', 'Test'), ...pair('climax', 'Selling climax', 'Buying climax', 'Climax')],
    work: (p, { volume, tall, length, less, wait }) => {
      const effort = effortOf(p);
      const [usual, range, top, bottom] = [sma(effort, 20), atr(p, 14), highest(p.high, length), lowest(p.low, length)];
      const lines = { high: empty(p.n), low: empty(p.n) };
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n), 'climax-up': never(p.n), 'climax-down': never(p.n) };
      ([1, -1] as const).forEach(way => {
        const [edge, out, name] = way > 0 ? [p.low, lines.low, 'up'] as const : [p.high, lines.high, 'down'] as const;
        const end = way > 0 ? bottom : top;
        let live: number | null = null;
        for (let i = 1; i < p.n; i++) {
          if (live !== null) {
            const [isBroken, isNear] = [(p.close[i] - edge[live]) * way < 0, (edge[i] - edge[live]) * way <= range[i]];
            if (isBroken || i - live > wait) live = null;
            else if (i - live > 2 && isNear && effort[i] <= effort[live] * less && (p.close[i] - p.open[i]) * way > 0) { events[`signal-${name}`][i] = true; out[i] = edge[live]; live = null; }
          }
          if (effort[i] >= usual[i - 1] * volume && p.high[i] - p.low[i] >= range[i - 1] * tall && edge[i] === end[i] && (p.close[i] - edge[i]) * way >= (p.high[i] - p.low[i]) * 0.1) { live = i; events[`climax-${name}`][i] = true; }
          if (live !== null) out[i] = edge[live];
        }
      });
      return { lines, events };
    },
  },
  {
    id: 'own-fractal-model', name: 'Fractal model', shortName: 'Fractal model', category: 'Trend', overlay: true, aliases: ['ttrades fractal model', 'ttrades', 'candle 2 closure', 'c2 closure', 'fractal model indicator', 'higher timeframe sweep'],
    description: 'A longer candle takes the low of the one before and closes back. The signal is the close above the last run of down candles on your chart. Taught by TTrades.',
    inputs: [int('times', 'Longer candles, times these', 16, 2, 2000)],
    lines: [line('stop', 'End of the sweep, for the stop', GREY, STEP), line('goal', 'Other side of the longer candle, the target', AMBER, STEP)], events: [...pair('signal', 'Delivery changes to up after a swept low', 'Delivery changes to down after a swept high', 'Fractal'), ...pair('closure', 'A longer candle closes back above a swept low', 'A longer candle closes back below a swept high')],
    work: (p, { times }) => {
      const key = longer(p, times);
      const lines = { stop: empty(p.n), goal: empty(p.n) };
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n), 'closure-up': never(p.n), 'closure-down': never(p.n) };
      const boxes: BoxData[] = [];
      type Long = { from: number; to: number; high: number; low: number; highAt: number; lowAt: number };
      let [before, now]: (Long | null)[] = [null, null];
      let setup: { way: number; level: number; stop: number; goal: number; until: number } | null = null;
      let held: { stop: number; goal: number; way: number } | null = null;
      for (let i = 0; i < p.n; i++) {
        if (i > 0 && key[i] !== key[i - 1] && now) {
          // The longer candle before this one has closed
          const close = p.close[now.to];
          if (before) {
            const [tookLow, tookHigh] = [now.low < before.low, now.high > before.high];
            const isInside = close > before.low && close < before.high;
            if (isInside && tookLow !== tookHigh) {
              const way = tookLow ? 1 : -1;
              const at = way > 0 ? now.lowAt : now.highAt;
              // The open of the run of candles that took price there
              let from = at;
              while (from > 0 && at - from < 50 && (p.close[from - 1] - p.open[from - 1]) * way < 0) from--;
              setup = { way, level: p.open[from], stop: way > 0 ? now.low : now.high, goal: way > 0 ? before.high : before.low, until: key[i] };
              events[way > 0 ? 'closure-up' : 'closure-down'][i] = true;
              boxes.push({ time1: p.time[now.from], time2: p.time[now.to], price1: now.high, price2: now.low, bgColor: `${way > 0 ? UP : DOWN}14`, borderColor: `${way > 0 ? UP : DOWN}60`, borderWidth: 1, text: 'C2', textColor: way > 0 ? UP : DOWN, textSize: 'small' });
            }
          }
          [before, now] = [now, null];
        }
        if (!now) now = { from: i, to: i, high: p.high[i], low: p.low[i], highAt: i, lowAt: i };
        else { now.to = i; if (p.high[i] > now.high) { now.high = p.high[i]; now.highAt = i; } if (p.low[i] < now.low) { now.low = p.low[i]; now.lowAt = i; } }
        if (held && ((held.stop - p.close[i]) * held.way > 0 || (held.way > 0 ? p.high[i] >= held.goal : p.low[i] <= held.goal))) held = null;
        if (setup) {
          if (key[i] > setup.until || (p.close[i] - setup.stop) * setup.way < 0) setup = null;
          else if ((p.close[i] - setup.level) * setup.way > 0) { events[setup.way > 0 ? 'signal-up' : 'signal-down'][i] = true; held = setup; setup = null; }
        }
        const shown = held ?? setup;
        if (shown) [lines.stop[i], lines.goal[i]] = [shown.stop, shown.goal];
      }
      return { lines, events, boxes: boxes.slice(-10) };
    },
  },
  {
    id: 'own-trend-magic', name: 'Trend magic', shortName: 'Trend magic', category: 'Trend', overlay: true, aliases: ['trendmagic', 'trend magic indicator', 'cci trend magic'],
    description: 'A line that follows price at a distance of the ATR and only moves the way that CCI says.',
    inputs: [int('length', 'CCI length', 20, 2), int('range', 'ATR length', 5, 1), num('size', 'Distance, in ATRs', 1, 0.1, 20)], lines: [line('trail', 'Trend line', BLUE)], events: pair('signal', 'The line turns blue', 'The line turns red', 'Magic'),
    work: (p, { length, range, size }) => {
      const [mean, wide] = [sma(p.hlc3, length), sma(trueRange(p), range)];
      const trail = empty(p.n);
      const way = Array<number>(p.n).fill(0);
      for (let i = 0; i < p.n; i++) {
        if (!Number.isFinite(mean[i]) || !Number.isFinite(wide[i])) continue;
        // CCI is above 0 when price is above its average
        way[i] = p.hlc3[i] >= mean[i] ? 1 : -1;
        const next = way[i] > 0 ? p.low[i] - wide[i] * size : p.high[i] + wide[i] * size;
        trail[i] = !Number.isFinite(trail[i - 1]) ? next : way[i] > 0 ? Math.max(next, trail[i - 1]) : Math.min(next, trail[i - 1]);
      }
      return { lines: { trail }, colors: { trail: way.map(w => (w > 0 ? BLUE : DOWN)) }, events: turns(way) };
    },
  },
  {
    id: 'own-coral', name: 'Coral trend', shortName: 'Coral', category: 'Trend', overlay: true, aliases: ['coral trend indicator', 'coral indicator', 'thv coral'],
    description: 'A very smooth average that turns green or red with the trend, used as a filter for other signals.',
    inputs: [int('length', 'Length', 21, 2), num('bend', 'Smoothness', 0.4, 0, 1, 0.05)], lines: [line('coral', 'Coral', UP, { lineWidth: 3 })], events: pair('signal', 'The line turns green', 'The line turns red', 'Coral'),
    work: (p, { length, bend }) => {
      // Six averages on top of each other, put together so that they lag less
      const share = 2 / ((length - 1) / 2 + 2);
      const last = Array<number>(6).fill(NaN);
      const [a, b, c, d] = [-(bend ** 3), 3 * (bend ** 2 + bend ** 3), -3 * (2 * bend ** 2 + bend + bend ** 3), 3 * bend + 1 + bend ** 3 + 3 * bend ** 2];
      const coral = p.close.map((price, i) => {
        let value = price;
        for (let k = 0; k < 6; k++) { last[k] = i === 0 ? price : share * value + (1 - share) * last[k]; value = last[k]; }
        return i < length ? NaN : a * last[5] + b * last[4] + c * last[3] + d * last[2];
      });
      let side = 0;
      const way = coral.map((v, i) => (side = v > coral[i - 1] ? 1 : v < coral[i - 1] ? -1 : side));
      return { lines: { coral }, colors: { coral: wayColors(way) }, events: turns(way) };
    },
  },
];
