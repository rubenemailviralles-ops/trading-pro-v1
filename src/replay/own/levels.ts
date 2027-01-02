import type { BoxData } from 'oakscriptjs';
import { clockIn } from '../clock';
import { AMBER, BLUE, DOWN, empty, fill, GREY, int, line, make, never, Own, pick, Prices, TEAL, UP, VIOLET, num } from './kit';

export const NEW_YORK = 'America/New_York';
/** The sessions that day traders wait for, in minutes of New York time */
const ZONES = [
  { id: 'asia', name: 'Asia', from: 1200, to: 1440, color: VIOLET }, { id: 'london', name: 'London', from: 120, to: 300, color: BLUE },
  { id: 'morning', name: 'NY AM', from: 510, to: 660, color: AMBER }, { id: 'afternoon', name: 'NY PM', from: 810, to: 960, color: TEAL },
];
const OPENS: Record<string, [zone: string, minute: number]> = {
  'New York stocks, 09:30': [NEW_YORK, 570], 'New York, 08:00': [NEW_YORK, 480], 'London, 08:00': ['Europe/London', 480], 'Tokyo, 09:00': ['Asia/Tokyo', 540], 'Midnight UTC': ['UTC', 0],
};

export interface Span { from: number; to: number; high: number; low: number }
/** The high and low between two times of each day. A candle belongs to it when any of it falls inside. */
export const spansOf = (p: Prices, zone: string, from: number, to: number) => {
  const all: Span[] = [];
  const now: (Span | null)[] = []; // the one that is going on
  const done: (Span | null)[] = []; // the last that has ended
  let [open, last]: (Span | null)[] = [null, null];
  if (p.seconds >= 14400) return { all, now: make(p.n, () => null), done: make(p.n, () => null) };
  for (let i = 0; i < p.n; i++) {
    const { minute } = clockIn(zone, p.time[i]);
    const isIn = minute + p.seconds / 60 > from && minute < to;
    const isNew = isIn && (i === 0 || p.time[i] - p.time[i - 1] > (1440 - (to - from)) * 30 || !open);
    if (open && (!isIn || isNew)) { last = open; open = null; }
    if (isNew) { open = { from: i, to: i, high: -Infinity, low: Infinity }; all.push(open); }
    if (open) { open.to = i; open.high = Math.max(open.high, p.high[i]); open.low = Math.min(open.low, p.low[i]); }
    // Prices that start halfway through a session do not know all of it
    now.push(open && open.from > 0 ? open : null);
    done.push(last && last.from > 0 ? last : null);
  }
  return { all, now, done };
};

/** Highs, lows and opens of the days, weeks or months before. The first one in sight may be cut off, so it is left out. */
export const periodsOf = (p: Prices, keyOf: (seconds: number) => number) => {
  const lines = { high: empty(p.n), low: empty(p.n), open: empty(p.n), close: empty(p.n) };
  let [isWhole, high, low, open] = [false, NaN, NaN, NaN];
  let before = { high: NaN, low: NaN, close: NaN };
  for (let i = 0; i < p.n; i++) {
    if (i > 0 && keyOf(p.time[i]) !== keyOf(p.time[i - 1])) {
      if (isWhole) before = { high, low, close: p.close[i - 1] };
      [isWhole, high, low, open] = [true, -Infinity, Infinity, p.open[i]];
    }
    high = Math.max(high, p.high[i]);
    low = Math.min(low, p.low[i]);
    lines.high[i] = before.high;
    lines.low[i] = before.low;
    lines.close[i] = before.close;
    lines.open[i] = open;
  }
  return lines;
};
export const dayOf = (seconds: number) => Math.floor(seconds / 86400);
export const weekOf = (seconds: number) => Math.floor((dayOf(seconds) + 3) / 7); // from Monday on
export const monthOf = (seconds: number) => { const date = new Date(seconds * 1000); return date.getUTCFullYear() * 12 + date.getUTCMonth(); };

export const LEVELS: Own[] = [
  {
    id: 'own-killzones', name: 'Kill zones', shortName: 'Kill zones', category: 'Trend', overlay: true, aliases: ['killzones', 'ict killzones', 'ict kill zones', 'session sweep'],
    description: 'Boxes for the Asia, London and New York sessions, their highs and lows, and a mark when one is swept.',
    inputs: [pick('show', 'Boxes', ['All', 'None'])],
    lines: ZONES.slice(0, 3).flatMap(z => [line(`${z.id}High`, `${z.name} high`, z.color, { style: 'steplinebr', lineWidth: 1, mirror: `${z.id}Low` }), line(`${z.id}Low`, `${z.name} low`, z.color, { style: 'steplinebr', lineWidth: 1, mirror: `${z.id}High` })]),
    events: [{ id: 'signal-up', title: 'A session low is swept', mark: 'Sweep' }, { id: 'signal-down', title: 'A session high is swept', mark: 'Sweep' }],
    work: (p, { show }) => {
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      const lines: Record<string, number[]> = {};
      const boxes: BoxData[] = [];
      ZONES.forEach(({ id, name, from, to, color }) => {
        const { all, done } = spansOf(p, NEW_YORK, from, to);
        if (show === 'All') all.slice(-6).forEach(s => boxes.push({ time1: p.time[s.from], time2: p.time[s.to], price1: s.high, price2: s.low, bgColor: `${color}1c`, borderColor: `${color}60`, borderWidth: 1, text: name, textColor: color, textSize: 'small', textVAlign: 'top' }));
        if (id === 'afternoon') return;
        lines[`${id}High`] = done.map(s => s?.high ?? NaN);
        lines[`${id}Low`] = done.map(s => s?.low ?? NaN);
        // Each side counts once
        let [session, isHighLeft, isLowLeft]: [Span | null, boolean, boolean] = [null, false, false];
        done.forEach((s, i) => {
          if (!s) return;
          if (s !== session) [session, isHighLeft, isLowLeft] = [s, true, true];
          if (isHighLeft && p.high[i] > s.high) { isHighLeft = false; if (p.close[i] < s.high) events['signal-down'][i] = true; }
          if (isLowLeft && p.low[i] < s.low) { isLowLeft = false; if (p.close[i] > s.low) events['signal-up'][i] = true; }
        });
      });
      return { lines, events, boxes };
    },
  },
  {
    id: 'own-previous-levels', name: 'Previous day, week and month', shortName: 'Previous levels', category: 'Trend', overlay: true, aliases: ['previous day high low', 'ict previous day levels', 'daily levels', 'pdh pdl', 'pdh', 'pdl', 'daily weekly monthly levels'],
    description: 'Highs and lows of yesterday, last week and last month, and the opens of today and this week.',
    inputs: [],
    lines: [
      line('dayHigh', 'Yesterday’s high line', BLUE, { style: 'steplinebr', mirror: 'dayLow' }), line('dayLow', 'Yesterday’s low line', BLUE, { style: 'steplinebr', mirror: 'dayHigh' }), line('weekHigh', 'Last week’s high line', AMBER, { style: 'steplinebr', mirror: 'weekLow' }), line('weekLow', 'Last week’s low line', AMBER, { style: 'steplinebr', mirror: 'weekHigh' }),
      line('monthHigh', 'Last month’s high line', VIOLET, { style: 'steplinebr', mirror: 'monthLow' }), line('monthLow', 'Last month’s low line', VIOLET, { style: 'steplinebr', mirror: 'monthHigh' }), line('dayOpen', 'Today’s open line', GREY, { style: 'steplinebr', lineWidth: 1 }), line('weekOpen', 'This week’s open line', TEAL, { style: 'steplinebr', lineWidth: 1 }),
    ],
    work: p => {
      const [day, week, month] = [dayOf, weekOf, monthOf].map(key => periodsOf(p, key));
      return { lines: { dayHigh: day.high, dayLow: day.low, dayOpen: day.open, weekHigh: week.high, weekLow: week.low, weekOpen: week.open, monthHigh: month.high, monthLow: month.low } };
    },
  },
  {
    id: 'own-opening-range', name: 'Opening range breakout', shortName: 'ORB', category: 'Channels & Bands', overlay: true, aliases: ['orb', 'opening range', 'initial balance'],
    description: 'The high and low of the first minutes of a session, with targets. Marks the first close beyond them.',
    inputs: [pick('opens', 'Session', Object.keys(OPENS)), int('minutes', 'Minutes', 30, 1, 600), num('target', 'Target, times the range', 1, 0.1, 20)],
    lines: [line('high', 'Range high', UP, { style: 'steplinebr', mirror: 'low' }), line('low', 'Range low', DOWN, { style: 'steplinebr', mirror: 'high' }), line('middle', 'Middle', GREY, { style: 'steplinebr', lineWidth: 1 }), line('above', 'Target above', BLUE, { style: 'steplinebr', lineWidth: 1, mirror: 'below' }), line('below', 'Target below', BLUE, { style: 'steplinebr', lineWidth: 1, mirror: 'above' })],
    fills: [fill('high', 'low', `${BLUE}12`)], events: [{ id: 'signal-up', title: 'Breaks above the range', mark: 'ORB' }, { id: 'signal-down', title: 'Breaks below the range', mark: 'ORB' }],
    work: (p, { opens, minutes, target }) => {
      const [zone, from] = OPENS[opens] ?? Object.values(OPENS)[0];
      const { now, done } = spansOf(p, zone, from, from + minutes);
      const range = done.map((s, i) => (now[i] ? null : s));
      const line = (of: (s: Span) => number) => range.map(s => (s ? of(s) : NaN));
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      let broken: Span | null = null;
      range.forEach((s, i) => {
        if (!s || s === broken || (p.close[i] <= s.high && p.close[i] >= s.low)) return;
        broken = s;
        events[p.close[i] > s.high ? 'signal-up' : 'signal-down'][i] = true;
      });
      return { lines: { high: line(s => s.high), low: line(s => s.low), middle: line(s => (s.high + s.low) / 2), above: line(s => s.high + (s.high - s.low) * target), below: line(s => s.low - (s.high - s.low) * target) }, events };
    },
  },
  {
    id: 'own-central-pivot', name: 'Central pivot range', shortName: 'CPR', category: 'Channels & Bands', overlay: true, aliases: ['cpr'],
    description: 'Three pivot levels from yesterday’s prices with support and resistance. A narrow range often means a trending day.',
    inputs: [pick('period', 'Worked out from', ['Day', 'Week', 'Month'])],
    lines: [line('pivot', 'Pivot', AMBER, { style: 'steplinebr' }), line('top', 'Top of the range', BLUE, { style: 'steplinebr', mirror: 'bottom' }), line('bottom', 'Bottom of the range', BLUE, { style: 'steplinebr', mirror: 'top' }), ...[1, 2].flatMap(k => [line(`r${k}`, `Resistance ${k}`, DOWN, { style: 'steplinebr', lineWidth: 1, mirror: `s${k}` }), line(`s${k}`, `Support ${k}`, UP, { style: 'steplinebr', lineWidth: 1, mirror: `r${k}` })])],
    fills: [fill('top', 'bottom', `${BLUE}20`)],
    work: (p, { period }) => {
      const { high, low, close } = periodsOf(p, period === 'Month' ? monthOf : period === 'Week' ? weekOf : dayOf);
      const pivot = make(p.n, i => (high[i] + low[i] + close[i]) / 3);
      const middle = make(p.n, i => (high[i] + low[i]) / 2);
      return {
        lines: {
          pivot, top: pivot.map((v, i) => Math.max(middle[i], 2 * v - middle[i])), bottom: pivot.map((v, i) => Math.min(middle[i], 2 * v - middle[i])),
          r1: pivot.map((v, i) => 2 * v - low[i]), s1: pivot.map((v, i) => 2 * v - high[i]), r2: pivot.map((v, i) => v + high[i] - low[i]), s2: pivot.map((v, i) => v - high[i] + low[i]),
        },
      };
    },
  },
];
