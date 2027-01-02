import type { BoxData } from 'oakscriptjs';
import {
  AMBER, atr, BLUE, bool, both, DOWN, ema, empty, fill, GREY, highest, int, level, line, lowest, make, num, Own, PINK, Prices, rma, sma, stdev, UP, VIOLET, wayColors, crossesUp, crossesDown, SIGNALS,
} from './kit';

const ROWS = 48;
interface Profile { poc: number; top: number; bottom: number; rows: number[]; low: number; step: number }
/** Spreads the volume of some candles over the prices that they went through. */
const profileOf = (p: Prices, from: number, to: number, share: number): Profile | null => {
  let [low, high] = [Infinity, -Infinity];
  for (let i = from; i <= to; i++) { low = Math.min(low, p.low[i]); high = Math.max(high, p.high[i]); }
  if (!(high > low)) return null;
  const step = (high - low) / ROWS;
  const rows = Array<number>(ROWS).fill(0);
  const rowOf = (price: number) => Math.min(ROWS - 1, Math.max(0, Math.floor((price - low) / step)));
  let hasVolume = false;
  for (let i = from; i <= to && !hasVolume; i++) hasVolume = p.volume[i] > 0;
  for (let i = from; i <= to; i++) {
    const [a, b] = [rowOf(p.low[i]), rowOf(p.high[i])];
    // Markets without volume count how often price was there
    const each = (hasVolume ? p.volume[i] : 1) / (b - a + 1);
    for (let r = a; r <= b; r++) rows[r] += each;
  }
  let peak = 0;
  rows.forEach((v, r) => { if (v > rows[peak]) peak = r; });
  const wanted = rows.reduce((a, b) => a + b, 0) * share;
  let [a, b, sum] = [peak, peak, rows[peak]];
  while (sum < wanted && (a > 0 || b < ROWS - 1)) {
    const [under, over] = [a > 0 ? rows[a - 1] : -1, b < ROWS - 1 ? rows[b + 1] : -1];
    if (over >= under) sum += rows[++b]; else sum += rows[--a];
  }
  return { poc: low + (peak + 0.5) * step, top: low + (b + 1) * step, bottom: low + a * step, rows, low, step };
};
const PROFILE_LINES = [line('poc', 'Point of control', AMBER, { style: 'steplinebr' }), line('top', 'Value area high', BLUE, { style: 'steplinebr', lineWidth: 1, mirror: 'bottom' }), line('bottom', 'Value area low', BLUE, { style: 'steplinebr', lineWidth: 1, mirror: 'top' })];

export const VOLUME: Own[] = [
  {
    id: 'own-volume-profile', name: 'Volume profile', shortName: 'Profile', category: 'Volume', overlay: true, aliases: ['vpvr', 'rolling volume profile'],
    description: 'Where the most was traded over the last candles: the point of control and the value area around it.',
    inputs: [int('length', 'Candles', 150, 10, 500), num('share', 'Value area, %', 70, 10, 99, 1), bool('bars', 'Show the profile', true)],
    lines: PROFILE_LINES,
    work: (p, { length, share, bars }) => {
      const [poc, top, bottom] = [empty(p.n), empty(p.n), empty(p.n)];
      let last: Profile | null = null;
      for (let i = length - 1; i < p.n; i++) {
        last = profileOf(p, i - length + 1, i, share / 100);
        if (last) { poc[i] = last.poc; top[i] = last.top; bottom[i] = last.bottom; }
      }
      const boxes: BoxData[] = [];
      if (bars && last) {
        const most = Math.max(...last.rows);
        const start = p.n - length;
        last.rows.forEach((volume, r) => {
          const middle = last!.low + (r + 0.5) * last!.step;
          const wide = Math.round((volume / most) * length * 0.35);
          if (wide < 1) return;
          const isInside = middle <= last!.top && middle >= last!.bottom;
          boxes.push({ time1: p.time[start], time2: p.time[start + wide], price1: middle + last!.step * 0.42, price2: middle - last!.step * 0.42, bgColor: isInside ? `${BLUE}55` : `${GREY}38`, borderWidth: 0, borderColor: 'transparent' });
        });
      }
      return { lines: { poc, top, bottom }, boxes };
    },
  },
  {
    id: 'own-day-profile', name: 'Yesterday’s volume profile', shortName: 'Day profile', category: 'Volume', overlay: true, aliases: ['previous day profile', 'previous day value area'],
    description: 'Yesterday’s point of control and value area, which day traders watch as levels for today.',
    inputs: [num('share', 'Value area, %', 70, 10, 99, 1)], lines: PROFILE_LINES,
    work: (p, { share }) => {
      const [poc, top, bottom] = [empty(p.n), empty(p.n), empty(p.n)];
      let start = -1; // of the day, once one has begun in sight
      let last: Profile | null = null;
      for (let i = 1; i < p.n; i++) {
        if (Math.floor(p.time[i] / 86400) !== Math.floor(p.time[i - 1] / 86400)) {
          if (start >= 0 || p.time[0] % 86400 === 0) last = profileOf(p, Math.max(0, start), i - 1, share / 100);
          start = i;
        }
        if (last) { poc[i] = last.poc; top[i] = last.top; bottom[i] = last.bottom; }
      }
      return { lines: { poc, top, bottom } };
    },
  },
  {
    id: 'own-swing-vwap', name: 'Anchored VWAP from highs and lows', shortName: 'Swing AVWAP', category: 'Volume', overlay: true, aliases: ['auto anchored vwap', 'swing vwap', 'anchored vwap indicator'],
    description: 'Volume weighted prices that start at the last big high and low by themselves, the way Brian Shannon uses them.',
    inputs: [int('length', 'Look back', 100, 5)], lines: [line('high', 'From the high', DOWN, { mirror: 'low' }), line('low', 'From the low', UP, { mirror: 'high' })],
    work: (p, { length }) => {
      const sums = [0];
      const volumes = [0];
      for (let i = 0; i < p.n; i++) { const volume = p.volume[i] || 1e-9; sums.push(sums[i] + p.hlc3[i] * volume); volumes.push(volumes[i] + volume); }
      const from = (values: number[], edge: number[]) => { let anchor = 0; return make(p.n, i => {
        if (!Number.isFinite(edge[i])) return NaN;
        if (values[i] === edge[i]) anchor = i;
        else if (anchor <= i - length || values[anchor] !== edge[i]) for (let k = i; k > i - length; k--) if (values[k] === edge[i]) { anchor = k; break; }
        return (sums[i + 1] - sums[anchor]) / (volumes[i + 1] - volumes[anchor]);
      }); };
      return { lines: { high: from(p.high, highest(p.high, length)), low: from(p.low, lowest(p.low, length)) } };
    },
  },
  {
    id: 'own-vfi', name: 'Volume flow indicator', shortName: 'VFI', category: 'Volume', overlay: false, aliases: ['vfi'],
    description: 'Markos Katsanos’ answer to on balance volume: above zero, buyers are in charge.',
    inputs: [int('length', 'Length', 130), num('cut', 'Smallest move that counts', 0.2, 0, 2, 0.05), num('most', 'Largest volume that counts', 2.5, 0.5, 20), int('signal', 'Signal', 5)],
    lines: [line('flow', 'Flow', UP), line('signal', 'Signal', AMBER, { lineWidth: 1 })], levels: [level(0)], events: SIGNALS,
    work: (p, { length, cut, most, signal }) => {
      const size = stdev(make(p.n, i => (i === 0 ? NaN : Math.log(p.hlc3[i] / p.hlc3[i - 1]))), 30);
      const usual = sma(p.volume, length);
      const counted = make(p.n, i => {
        if (!Number.isFinite(size[i]) || !Number.isFinite(usual[i - 1])) return NaN;
        const move = p.hlc3[i] - p.hlc3[i - 1];
        const limit = cut * size[i] * p.close[i];
        return (move > limit ? 1 : move < -limit ? -1 : 0) * Math.min(p.volume[i], usual[i - 1] * most);
      });
      const flow = ema(sma(counted, length).map((v, i) => (!Number.isFinite(v) ? NaN : usual[i - 1] === 0 ? 0 : (v * length) / usual[i - 1])), 3);
      return { lines: { flow, signal: ema(flow, signal) }, colors: { flow: wayColors(flow) }, events: { 'signal-up': crossesUp(flow, 0), 'signal-down': crossesDown(flow, 0) } };
    },
  },
  {
    id: 'own-weis', name: 'Weis wave volume', shortName: 'Weis wave', category: 'Volume', overlay: false, aliases: ['weis wave', 'wyckoff wave'],
    description: 'Adds up the volume of each swing, a Wyckoff idea by David Weis. Shows effort against result.',
    inputs: [num('size', 'Turn after this many ATRs', 1.5, 0.1, 20), int('length', 'ATR length', 14)],
    lines: [line('volume', 'Wave volume', GREY, { style: 'columns' })], events: [{ id: 'signal-up', title: 'Wave turns up' }, { id: 'signal-down', title: 'Wave turns down' }],
    work: (p, { size, length }) => {
      const range = atr(p, length);
      const way = Array<number>(p.n).fill(0);
      let [now, extreme, sum] = [0, p.close[0], 0];
      const volume = make(p.n, i => {
        const c = p.close[i];
        const turns = Number.isFinite(range[i]) && (now <= 0 ? c - extreme : extreme - c) > range[i] * size;
        if (turns) { now = now <= 0 ? 1 : -1; extreme = c; sum = 0; }
        extreme = now > 0 ? Math.max(extreme, c) : Math.min(extreme, c);
        sum += p.volume[i];
        way[i] = now;
        return now === 0 ? NaN : sum;
      });
      return { lines: { volume }, colors: { volume: wayColors(way) }, events: { 'signal-up': way.map((w, i) => i > 0 && w === 1 && way[i - 1] !== 1), 'signal-down': way.map((w, i) => i > 0 && w === -1 && way[i - 1] === 1) } };
    },
  },
  {
    id: 'own-climax', name: 'Climax volume candles', shortName: 'Climax candles', category: 'Volume', overlay: true, aliases: ['vector candles', 'pvsra', 'climax candles'],
    description: 'Colours the candles on which far more was traded than usual. Forex forums know it as PVSRA or vector candles.',
    inputs: [int('length', 'Candles to compare with', 10, 2), num('climax', 'Climax, times the usual', 2, 1, 20), num('rising', 'Above average, times the usual', 1.5, 1, 20)],
    lines: [], events: [{ id: 'signal-up', title: 'Bullish climax candle' }, { id: 'signal-down', title: 'Bearish climax candle' }],
    work: (p, { length, climax, rising }) => {
      const usual = sma(p.volume, length);
      const effort = make(p.n, i => p.volume[i] * (p.high[i] - p.low[i]));
      const most = highest(effort, length);
      const isUp = make(p.n, i => p.close[i] > p.open[i]);
      const isClimax = make(p.n, i => i > 0 && p.volume[i] > 0 && (p.volume[i] >= climax * usual[i - 1] || effort[i] >= most[i - 1]));
      return {
        events: { 'signal-up': isClimax.map((is, i) => is && isUp[i]), 'signal-down': isClimax.map((is, i) => is && p.close[i] < p.open[i]) },
        candleColors: isClimax.map((is, i) => (is ? (isUp[i] ? UP : PINK) : p.volume[i] >= rising * usual[i - 1] ? (isUp[i] ? BLUE : VIOLET) : undefined)),
      };
    },
  },
  {
    id: 'own-pocket-pivot', name: 'Pocket pivots', shortName: 'Pocket pivot', category: 'Volume', overlay: true, aliases: ['pocket pivot'],
    description: 'An up day with more volume than any down day of the last ten, by Gil Morales and Chris Kacher.',
    inputs: [int('length', 'Candles to compare with', 10), int('average', 'Only above this average (0 is off)', 50, 0)],
    lines: [], events: [{ id: 'signal-up', title: 'Pocket pivot', mark: 'PP' }, { id: 'signal-down', title: 'Heavy selling day', mark: 'Sell' }],
    work: (p, { length, average }) => {
      const mean = average > 0 ? sma(p.close, average) : null;
      const beats = (way: number) => make(p.n, i => {
        if (i <= length || (p.close[i] - p.close[i - 1]) * way <= 0 || (mean && !((p.close[i] - mean[i]) * way > 0))) return false;
        let most = 0;
        for (let k = i - length; k < i; k++) if ((p.close[k] - p.close[k - 1]) * way < 0) most = Math.max(most, p.volume[k]);
        return most > 0 && p.volume[i] > most;
      });
      return { events: { 'signal-up': beats(1), 'signal-down': beats(-1) } };
    },
  },
  {
    id: 'own-money-flow', name: 'Twiggs money flow', shortName: 'TMF', category: 'Volume', overlay: false, aliases: ['twiggs'],
    description: 'Colin Twiggs’ version of Chaikin money flow, which gaps do not upset.',
    inputs: [int('length', 'Length', 21)], lines: [line('flow', 'Money flow', UP)], levels: [level(0)], events: SIGNALS,
    work: (p, { length }) => {
      const spread = make(p.n, i => {
        if (i === 0) return NaN;
        const [top, bottom] = [Math.max(p.high[i], p.close[i - 1]), Math.min(p.low[i], p.close[i - 1])];
        return top === bottom ? 0 : ((2 * p.close[i] - top - bottom) / (top - bottom)) * p.volume[i];
      });
      const flow = both(rma(spread, length), rma(p.volume.map((v, i) => (i === 0 ? NaN : v)), length), (a, b) => (b === 0 ? 0 : a / b));
      return { lines: { flow }, colors: { flow: wayColors(flow) }, events: { 'signal-up': crossesUp(flow, 0), 'signal-down': crossesDown(flow, 0) } };
    },
  },
  {
    id: 'own-vwap-bands', name: 'VWAP of the last candles', shortName: 'Rolling VWAP', category: 'Volume', overlay: true, aliases: ['rolling vwap'],
    description: 'A volume weighted price over a moving window with two bands, so it never starts over at midnight.',
    inputs: [int('length', 'Candles', 100, 2), num('inner', 'Inner band', 1), num('outer', 'Outer band', 2)],
    lines: [line('vwap', 'VWAP', BLUE), ...(['inner', 'outer'] as const).flatMap(k => [line(`${k}Top`, `${k === 'inner' ? 'Inner' : 'Outer'} upper`, k === 'inner' ? GREY : DOWN, { lineWidth: 1, mirror: `${k}Bottom` }), line(`${k}Bottom`, `${k === 'inner' ? 'Inner' : 'Outer'} lower`, k === 'inner' ? GREY : UP, { lineWidth: 1, mirror: `${k}Top` })])],
    events: SIGNALS, fills: [fill('innerTop', 'innerBottom', `${BLUE}12`)],
    work: (p, { length, inner, outer }) => {
      const weight = p.volume.map(v => v || 1e-9);
      const total = sma(weight, length);
      const vwap = both(sma(p.hlc3.map((v, i) => v * weight[i]), length), total, (a, b) => a / b);
      const room = make(p.n, i => {
        if (!Number.isFinite(vwap[i])) return NaN;
        let sum = 0;
        for (let k = i - length + 1; k <= i; k++) sum += weight[k] * (p.hlc3[k] - vwap[i]) ** 2;
        return Math.sqrt(sum / (total[i] * length));
      });
      const band = (by: number) => both(vwap, room, (v, r) => v + r * by);
      const [outerTop, outerBottom] = [band(outer), band(-outer)];
      return { lines: { vwap, innerTop: band(inner), innerBottom: band(-inner), outerTop, outerBottom }, events: { 'signal-up': crossesUp(p.close, outerBottom), 'signal-down': crossesDown(p.close, outerTop) } };
    },
  },
];
