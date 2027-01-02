import type { BoxData, LineDrawingData } from 'oakscriptjs';
import { clockIn } from '../clock';
import { AMBER, atr, BLUE, both, DOWN, empty, fill, GREY, int, line, make, never, num, Own, pick, Prices, sma, TEAL, UP, VIOLET } from './kit';
import { NEW_YORK, Span, spansOf } from './levels';
import { blocksOf, breakStrokes, followZones, gapsOf, pair, structureOf, sweepsOf, Zone, zoneBoxes, ZONE_LINES } from './structure';

/**
 * What Michael Huddleston, the Inner Circle Trader, teaches, written from how he and his students describe it in public.
 * All times are those of New York.
 */
type Found = Omit<Zone, 'isLeft' | 'wasTouched'>;
const STEP = { style: 'steplinebr', lineWidth: 1 } as const;
const edges = (high: string, low: string, highTitle: string, lowTitle: string, color = '') => [line(high, highTitle, color || DOWN, { ...STEP, mirror: low }), line(low, lowTitle, color || UP, { ...STEP, mirror: high })];
const quiet = (p: Prices, ids: string[]) => Object.fromEntries(ids.map(id => [id, empty(p.n)])) as Record<string, number[]>;

/** The trading day of each candle, which starts at 18:00, and the minute since then. Weeks start on Sunday evening. */
const daysOf = (p: Prices) => {
  const [day, since] = [Array<number>(p.n), Array<number>(p.n)];
  for (let i = 0; i < p.n; i++) {
    const { minute } = clockIn(NEW_YORK, p.time[i]);
    day[i] = Math.floor((p.time[i] - minute * 60) / 86400) + (minute >= 1080 ? 1 : 0);
    since[i] = (minute + 360) % 1440;
  }
  return { day, since };
};
/** 0 is Monday */
const weekday = (day: number) => (day + 3) % 7;
const isIntraday = (p: Prices) => p.seconds < 14400;

/** Follows zones that only work the other way once price has closed through them */
const flipped = (p: Prices, found: Found[][]) => {
  const out: Found[][] = [];
  followZones(p, found, (zone, i) => { (out[i] ??= []).push({ from: zone.from, low: zone.low, high: zone.high, isUp: !zone.isUp }); });
  return out;
};
const zoned = (p: Prices, found: Found[][], text: string) => {
  const { lines, back, broken, live } = followZones(p, found);
  return { lines, back, broken, boxes: zoneBoxes(p, live, text), live };
};
const shared = (a: Found, b: Found): [number, number] => [Math.max(a.low, b.low), Math.min(a.high, b.high)];

/** A level that a close beyond the other side of `range` ends, and a wick through that closes back marks once */
const sweeps = (p: Prices, high: number[], low: number[]) => {
  const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
  let [top, bottom, isTopLeft, isBottomLeft] = [NaN, NaN, false, false];
  for (let i = 0; i < p.n; i++) {
    if (high[i] !== top) { top = high[i]; isTopLeft = true; }
    if (low[i] !== bottom) { bottom = low[i]; isBottomLeft = true; }
    if (isTopLeft && p.high[i] > top) { isTopLeft = false; events['signal-down'][i] = p.close[i] < top; }
    if (isBottomLeft && p.low[i] < bottom) { isBottomLeft = false; events['signal-up'][i] = p.close[i] > bottom; }
  }
  return events;
};

/** Large candles with small wicks */
const displacedOf = (p: Prices, size: number) => {
  const body = make(p.n, i => Math.abs(p.close[i] - p.open[i]));
  const usual = sma(body, 20);
  return make(p.n, i => (i > 0 && body[i] > usual[i - 1] * size && body[i] >= (p.high[i] - p.low[i]) * 0.6 ? Math.sign(p.close[i] - p.open[i]) : 0));
};

/** What price did while the market was closed: from the last price before 17:00 to the first after 18:00 */
const openingGaps = (p: Prices) => {
  const { day, since } = daysOf(p);
  const lines = quiet(p, ['weekTop', 'weekMiddle', 'weekBottom', 'dayTop', 'dayMiddle', 'dayBottom']);
  const boxes: BoxData[] = [];
  const starts: number[] = [];
  let [dayClose, weekClose]: number[] = [NaN, NaN];
  let [dayGap, weekGap]: ([number, number] | null)[] = [null, null];
  for (let i = 0; i < p.n; i++) {
    if (i > 0 && day[i] !== day[i - 1]) {
      const open = p.open[i];
      if (Number.isFinite(dayClose)) dayGap = [Math.min(dayClose, open), Math.max(dayClose, open)];
      if (Math.floor((day[i] + 3) / 7) !== Math.floor((day[i - 1] + 3) / 7) && Number.isFinite(weekClose)) { weekGap = [Math.min(weekClose, open), Math.max(weekClose, open)]; starts.push(i); boxes.push({ time1: p.time[i], time2: p.time[i], price1: weekGap[1], price2: weekGap[0], bgColor: `${AMBER}26`, borderColor: `${AMBER}70`, borderWidth: 1, text: 'NWOG', textColor: AMBER, textSize: 'small', textHAlign: 'right' }); }
    }
    // The hour that futures rest is not part of either side
    if (since[i] < 1380 || p.seconds >= 14400) { dayClose = p.close[i]; if (weekday(day[i]) < 5) weekClose = p.close[i]; }
    ([['week', weekGap], ['day', dayGap]] as const).forEach(([id, gap]) => { if (gap) [lines[`${id}Bottom`][i], lines[`${id}Middle`][i], lines[`${id}Top`][i]] = [gap[0], (gap[0] + gap[1]) / 2, gap[1]]; });
  }
  boxes.forEach((box, k) => { box.time2 = p.time[(starts[k + 1] ?? p.n) - 1]; });
  return { lines, boxes: boxes.slice(-5) };
};

/** The first price at or after some minutes of the day */
const opensOf = (p: Prices, minutes: number[]) => {
  const { day, since } = daysOf(p);
  const out = minutes.map(() => empty(p.n));
  if (!isIntraday(p)) return { day, since, opens: out };
  minutes.forEach((minute, k) => {
    const from = (minute + 360) % 1440;
    let [price, known] = [NaN, -1];
    for (let i = 1; i < p.n; i++) {
      if (day[i] !== day[i - 1]) price = NaN;
      if (known !== day[i] && since[i] >= from && (since[i - 1] < from || day[i - 1] !== day[i])) { price = p.open[i]; known = day[i]; }
      out[k][i] = price;
    }
  });
  return { day, since, opens: out };
};

const WINDOWS = [{ name: 'London', from: 180, to: 240 }, { name: 'NY AM', from: 600, to: 660 }, { name: 'NY PM', from: 840, to: 900 }];
const MACROS = [[153, 180], [243, 270], [530, 550], [590, 610], [650, 670], [710, 730], [790, 820], [915, 945]];
const RANGES: Record<string, [number, number]> = { 'Asian range, 20:00 to 00:00': [1200, 1440], 'Central bank dealers range, 14:00 to 20:00': [840, 1200], 'London, 02:00 to 05:00': [120, 300], 'New York morning, 08:30 to 11:00': [510, 660] };

export const ICT: Own[] = [
  {
    id: 'own-ict-concepts', name: 'ICT concepts', shortName: 'ICT', category: 'Trend', overlay: true, aliases: ['ict indicator', 'ict all in one', 'inner circle trader', 'inner circle trader concepts', 'ict toolkit'],
    description: 'Structure shifts, order blocks, breakers, fair value gaps, liquidity, the week’s opening gap and the midnight open in one.',
    inputs: [int('size', 'Candles on each side of a swing', 5, 1, 100), num('gap', 'Smallest gap, in ATRs', 0.5, 0, 10, 0.05)],
    lines: [...edges('above', 'below', 'Buy-side liquidity', 'Sell-side liquidity'), line('midnight', 'Midnight open', BLUE, { ...STEP, linestyle: 'dotted' }), line('weekTop', 'Top of the week’s opening gap', AMBER, { ...STEP, mirror: 'weekBottom' }), line('weekBottom', 'Bottom of the week’s opening gap', AMBER, { ...STEP, mirror: 'weekTop' })],
    events: [
      ...pair('mss', 'Market structure shifts up', 'Market structure shifts down', 'MSS'), ...pair('sweep', 'Sell-side liquidity is swept', 'Buy-side liquidity is swept', 'Sweep'), ...pair('block', 'Price returns to a bullish order block', 'Price returns to a bearish order block'),
      ...pair('breaker', 'Price returns to a bullish breaker', 'Price returns to a bearish breaker'), ...pair('gap', 'Price returns to a bullish gap', 'Price returns to a bearish gap'),
    ],
    work: (p, { size, gap }) => {
      const structure = structureOf(p, size);
      const found = blocksOf(p, structure);
      const [blocks, breakers, gaps] = [zoned(p, found, 'OB'), zoned(p, flipped(p, found), 'Breaker'), zoned(p, gapsOf(p, gap), 'FVG')];
      const taken = sweepsOf(p, size, 0);
      const { lines } = openingGaps(p);
      return {
        lines: { above: taken.lines.above, below: taken.lines.below, midnight: opensOf(p, [0]).opens[0], weekTop: lines.weekTop, weekBottom: lines.weekBottom },
        events: {
          'mss-up': structure.events['choch-up'], 'mss-down': structure.events['choch-down'], 'sweep-up': taken.events['sweep-up'], 'sweep-down': taken.events['sweep-down'],
          'block-up': blocks.back.up, 'block-down': blocks.back.down, 'breaker-up': breakers.back.up, 'breaker-down': breakers.back.down, 'gap-up': gaps.back.up, 'gap-down': gaps.back.down,
        },
        boxes: [...blocks.boxes.slice(-4), ...zoneBoxes(p, breakers.live.slice(-3), 'Breaker', [TEAL, VIOLET]), ...zoneBoxes(p, gaps.live.slice(-5), 'FVG', [BLUE, VIOLET])], strokes: breakStrokes(p, structure),
      };
    },
  },
  {
    id: 'own-ict-silver-bullet', name: 'ICT silver bullet', shortName: 'Silver bullet', category: 'Trend', overlay: true, aliases: ['silver bullet', 'silver bullet strategy'],
    description: 'The first fair value gap from 03:00 to 04:00, 10:00 to 11:00 or 14:00 to 15:00 in New York, and the return to it.',
    inputs: [num('size', 'Smallest gap, in ATRs', 0.1, 0, 10, 0.05), int('wait', 'Minutes to wait after the window', 60, 0, 300)], lines: ZONE_LINES('silver bullet gap'), events: pair('signal', 'Price returns to a bullish silver bullet gap', 'Price returns to a bearish silver bullet gap', 'SB'),
    work: (p, { size, wait }) => {
      const gaps = gapsOf(p, size);
      const lines = quiet(p, ['bullTop', 'bullBottom', 'bearTop', 'bearBottom']);
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      const boxes: BoxData[] = [];
      if (!isIntraday(p)) return { lines, events };
      WINDOWS.forEach(({ name, from, to }) => {
        let [gap, until, used]: [Found | null, number, number] = [null, 0, -Infinity];
        for (let i = 2; i < p.n; i++) {
          const { minute } = clockIn(NEW_YORK, p.time[i]);
          if (gap && p.time[i] >= until) gap = null;
          if (gap) {
            const isOver = gap.isUp ? p.close[i] < gap.low : p.close[i] > gap.high;
            if (!isOver && (gap.isUp ? p.low[i] <= gap.high : p.high[i] >= gap.low)) { events[gap.isUp ? 'signal-up' : 'signal-down'][i] = true; gap = null; } else if (isOver) gap = null;
          } else if (minute + p.seconds / 60 > from && minute < to && p.time[i] - used > 7200 && gaps[i]?.length) {
            [gap] = gaps[i];
            used = p.time[i];
            until = p.time[i] + (to - minute + wait) * 60;
            boxes.push({ time1: p.time[gap.from], time2: until, price1: gap.high, price2: gap.low, bgColor: `${gap.isUp ? UP : DOWN}30`, borderColor: gap.isUp ? UP : DOWN, borderWidth: 1, text: name, textColor: GREY, textSize: 'small' });
          }
          if (gap) { lines[gap.isUp ? 'bullTop' : 'bearTop'][i] = gap.high; lines[gap.isUp ? 'bullBottom' : 'bearBottom'][i] = gap.low; }
        }
      });
      return { lines, events, boxes: boxes.sort((a, b) => a.time1 - b.time1).slice(-12) };
    },
  },
  {
    id: 'own-ict-2022', name: 'ICT 2022 model', shortName: 'ICT 2022', category: 'Trend', overlay: true, aliases: ['ict model', 'ict 2022 mentorship model', 'sweep mss fvg', 'ict entry model'],
    description: 'Liquidity is swept, structure shifts the other way and leaves a fair value gap. The entry is the return to that gap.',
    inputs: [int('size', 'Candles on each side of a swept swing', 5, 1, 100), int('shift', 'Same for the swing that breaks', 2, 1, 50), int('within', 'Candles from the sweep to the shift', 20, 2, 200), int('wait', 'Candles to wait for the return', 20, 1, 200)],
    lines: [line('stop', 'End of the sweep, for the stop', GREY, { ...STEP, display: 'none' }), ...ZONE_LINES('entry gap')], events: [...pair('signal', 'Price returns to the gap after a swept low', 'Price returns to the gap after a swept high', 'Entry'), ...pair('shift', 'Shift up after a sweep', 'Shift down after a sweep', 'MSS')],
    work: (p, { size, shift, within, wait }) => {
      const taken = sweepsOf(p, size, 0).events;
      const { events: breaks } = structureOf(p, shift);
      const gaps = gapsOf(p, 0);
      const lines = quiet(p, ['stop', 'bullTop', 'bullBottom', 'bearTop', 'bearBottom']);
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n), 'shift-up': never(p.n), 'shift-down': never(p.n) };
      const boxes: BoxData[] = [];
      ([['up', p.low, 1], ['down', p.high, -1]] as const).forEach(([way, edge, side]) => {
        let [sweptAt, extreme, gap, until]: [number, number, Found | null, number] = [-1, NaN, null, 0];
        for (let i = 2; i < p.n; i++) {
          if (gap) {
            const isOver = (p.close[i] - extreme) * side < 0 || i > until;
            if (!isOver && (side > 0 ? p.low[i] <= gap.high : p.high[i] >= gap.low)) { events[`signal-${way}`][i] = true; lines.stop[i] = extreme; gap = null; } else if (isOver) gap = null;
          }
          if (taken[`sweep-${way}`][i]) { sweptAt = i; extreme = edge[i]; }
          if (sweptAt < 0) continue;
          if ((edge[i] - extreme) * side < 0) extreme = edge[i];
          if (i - sweptAt > within) { sweptAt = -1; continue; }
          if (i > sweptAt && (breaks[`bos-${way}`][i] || breaks[`choch-${way}`][i])) {
            for (let k = i; k > sweptAt && !gap; k--) gap = gaps[k]?.find(g => g.isUp === side > 0) ?? null;
            if (!gap) continue;
            events[`shift-${way}`][i] = true;
            [until, sweptAt] = [i + wait, -1];
            boxes.push({ time1: p.time[gap.from], time2: p.time[i] + wait * p.seconds, price1: gap.high, price2: gap.low, bgColor: `${side > 0 ? UP : DOWN}30`, borderColor: side > 0 ? UP : DOWN, borderWidth: 1, text: 'FVG', textColor: GREY, textSize: 'small' });
          }
          if (gap) lines.stop[i] = extreme;
        }
      });
      // Where the entry is, while it is waited for
      const entry = boxes.sort((a, b) => a.time1 - b.time1);
      ([['up', 'bull'], ['down', 'bear']] as const).forEach(([way, name]) => {
        let gap: BoxData | undefined;
        const color = way === 'up' ? UP : DOWN;
        const own = entry.filter(b => b.borderColor === color);
        let next = 0;
        for (let i = 0; i < p.n; i++) {
          if (events[`shift-${way}`][i]) gap = own[next++];
          if (gap && p.time[i] > Number(gap.time2)) gap = undefined;
          if (gap) { lines[`${name}Top`][i] = gap.price1; lines[`${name}Bottom`][i] = gap.price2; }
          if (events[`signal-${way}`][i]) gap = undefined;
        }
      });
      return { lines, events, boxes: entry.slice(-10) };
    },
  },
  {
    id: 'own-ict-cisd', name: 'ICT change in state of delivery', shortName: 'CISD', category: 'Trend', overlay: true, aliases: ['cisd', 'ict cisd', 'change in state of delivery', 'change in the state of delivery'],
    description: 'Price closes back through the open of the run of candles that took it to a new high or low.',
    inputs: [int('length', 'The run must reach the edge of this many candles', 10, 2, 200)], lines: [line('above', 'Open to close above', UP, { ...STEP, mirror: 'below' }), line('below', 'Open to close below', DOWN, { ...STEP, mirror: 'above' })], events: pair('signal', 'Delivery changes to up', 'Delivery changes to down', 'CISD'),
    work: (p, { length }) => {
      const lines = quiet(p, ['above', 'below']);
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      const strokes: LineDrawingData[] = [];
      ([['above', 'signal-up', 1, p.low, UP], ['below', 'signal-down', -1, p.high, DOWN]] as const).forEach(([id, event, side, edge, color]) => {
        let [run, ready]: ({ at: number; price: number } | null)[] = [null, null];
        for (let i = 0; i < p.n; i++) {
          const move = (p.close[i] - p.open[i]) * side;
          if (ready && move > 0 && (p.close[i] - ready.price) * side > 0) {
            events[event][i] = true;
            strokes.push({ time1: p.time[ready.at], price1: ready.price, time2: p.time[i], price2: ready.price, color, width: 1, style: 'solid' });
            ready = null;
          }
          if (move < 0) {
            run ??= { at: i, price: p.open[i] };
            let isEdge = i >= length;
            for (let k = Math.max(0, i - length); isEdge && k < i; k++) isEdge = (edge[k] - edge[i]) * side >= 0;
            if (isEdge) ready = run;
          } else if (move > 0) run = null;
          if (ready) lines[id][i] = ready.price;
        }
      });
      return { lines, events, strokes: strokes.sort((a, b) => a.time2 - b.time2).slice(-30) };
    },
  },
  {
    id: 'own-ict-breaker', name: 'ICT breaker blocks', shortName: 'Breakers', category: 'Trend', overlay: true, aliases: ['breaker block indicator', 'breaker blocks', 'ict breaker', 'breaker block'],
    description: 'Order blocks that price closed through. They then work the other way: broken resistance as support.',
    inputs: [int('size', 'Candles on each side of a swing', 5, 1, 100)], lines: ZONE_LINES('breaker'), events: [...pair('signal', 'Price returns to a bullish breaker', 'Price returns to a bearish breaker', 'Breaker'), ...pair('broken', 'Price breaks a bearish breaker', 'Price breaks a bullish breaker')],
    work: (p, { size }) => { const { lines, back, broken, boxes } = zoned(p, flipped(p, blocksOf(p, structureOf(p, size))), 'Breaker'); return { lines, boxes, events: { 'signal-up': back.up, 'signal-down': back.down, 'broken-up': broken.up, 'broken-down': broken.down } }; },
  },
  {
    id: 'own-ict-inversion', name: 'ICT inversion fair value gaps', shortName: 'IFVG', category: 'Trend', overlay: true, aliases: ['ifvg', 'inversion fvg', 'inverse fair value gap', 'inversion fair value gaps', 'inverse fvg'],
    description: 'Fair value gaps that price closed through. They then hold price on the other side.',
    inputs: [num('size', 'Smallest size, in ATRs', 0.25, 0, 10, 0.05)], lines: ZONE_LINES('inversion gap'), events: [...pair('signal', 'Price returns to a bullish inversion gap', 'Price returns to a bearish inversion gap', 'IFVG'), ...pair('flip', 'A bearish gap inverts', 'A bullish gap inverts')],
    work: (p, { size }) => {
      const gaps = flipped(p, gapsOf(p, size));
      const { lines, back, boxes } = zoned(p, gaps, 'IFVG');
      return { lines, boxes, events: { 'signal-up': back.up, 'signal-down': back.down, 'flip-up': make(p.n, i => Boolean(gaps[i]?.some(g => g.isUp))), 'flip-down': make(p.n, i => Boolean(gaps[i]?.some(g => !g.isUp))) } };
    },
  },
  {
    id: 'own-ict-bpr', name: 'ICT balanced price range', shortName: 'BPR', category: 'Trend', overlay: true, aliases: ['bpr', 'balanced price range', 'balanced price ranges'],
    description: 'Where a bullish and a bearish fair value gap overlap. Price often turns there, the way of the newer gap.',
    inputs: [num('size', 'Smallest gap, in ATRs', 0, 0, 10, 0.05), int('apart', 'Candles between the gaps, at most', 30, 1, 300)], lines: ZONE_LINES('balanced range'), events: [...pair('signal', 'Price returns to a bullish balanced range', 'Price returns to a bearish balanced range', 'BPR'), ...pair('new', 'New bullish balanced range', 'New bearish balanced range')],
    work: (p, { size, apart }) => {
      const gaps = gapsOf(p, size);
      const found: Found[][] = [];
      let recent: (Found & { at: number })[] = [];
      for (let i = 0; i < p.n; i++) {
        recent = recent.filter(g => i - g.at <= apart);
        gaps[i]?.forEach(gap => {
          const other = [...recent].reverse().find(g => { const [low, high] = shared(g, gap); return g.isUp !== gap.isUp && high > low; });
          if (other) { const [low, high] = shared(other, gap); found[i] = [{ from: other.from, low, high, isUp: gap.isUp }]; }
          recent.push({ ...gap, at: i });
        });
      }
      const { lines, back, boxes } = zoned(p, found, 'BPR');
      return { lines, boxes, events: { 'signal-up': back.up, 'signal-down': back.down, 'new-up': make(p.n, i => Boolean(found[i]?.[0].isUp)), 'new-down': make(p.n, i => Boolean(found[i] && !found[i][0].isUp)) } };
    },
  },
  {
    id: 'own-ict-unicorn', name: 'ICT unicorn', shortName: 'Unicorn', category: 'Trend', overlay: true, aliases: ['ict unicorn model', 'unicorn model', 'unicorn setup'],
    description: 'A breaker block and a fair value gap in the same place, for an entry with two reasons.',
    inputs: [int('size', 'Candles on each side of a swing', 3, 1, 100), int('apart', 'Candles between the two, at most', 10, 1, 100)], lines: ZONE_LINES('unicorn'), events: pair('signal', 'Price returns to a bullish unicorn', 'Price returns to a bearish unicorn', 'Unicorn'),
    work: (p, { size, apart }) => {
      const [breakers, gaps] = [flipped(p, blocksOf(p, structureOf(p, size))), gapsOf(p, 0)];
      const found: Found[][] = [];
      const match = (a: Found, b: Found, i: number) => { const [low, high] = shared(a, b); if (a.isUp === b.isUp && high > low) found[i] = [{ from: Math.min(a.from, b.from), low, high, isUp: a.isUp }]; };
      for (let i = 0; i < p.n; i++) {
        for (let k = Math.max(0, i - apart); k <= i; k++) {
          breakers[k]?.forEach(breaker => gaps[i]?.forEach(gap => match(breaker, gap, i)));
          if (k < i) breakers[i]?.forEach(breaker => gaps[k]?.forEach(gap => match(breaker, gap, i)));
        }
      }
      const { lines, back, boxes } = zoned(p, found, 'Unicorn');
      return { lines, boxes, events: { 'signal-up': back.up, 'signal-down': back.down } };
    },
  },
  {
    id: 'own-ict-displacement', name: 'ICT displacement', shortName: 'Displacement', category: 'Trend', overlay: true, aliases: ['displacement', 'displacement candles', 'displacement indicator'],
    description: 'Colours candles with a large body and small wicks, which show that large traders push price.',
    inputs: [num('size', 'Body, times the average body', 2, 0.5, 20), pick('gap', 'Only with a fair value gap', ['Yes', 'No'])], lines: [], events: pair('signal', 'Displacement up', 'Displacement down', 'Push'),
    work: (p, { size, gap }) => {
      const way = displacedOf(p, size);
      const gaps = gapsOf(p, 0);
      // The gap is there once the next candle has closed
      const fires = (side: number) => make(p.n, i => (gap === 'No' ? way[i] === side : i > 0 && way[i - 1] === side && Boolean(gaps[i]?.some(g => g.isUp === side > 0))));
      return { events: { 'signal-up': fires(1), 'signal-down': fires(-1) }, candleColors: way.map(w => (w > 0 ? TEAL : w < 0 ? VIOLET : undefined)) };
    },
  },
  {
    id: 'own-ict-volume-imbalance', name: 'ICT volume imbalance', shortName: 'Volume imbalance', category: 'Trend', overlay: true, aliases: ['volume imbalance', 'volume imbalances'],
    description: 'Space between the bodies of two candles whose wicks still meet. Price often comes back to it.',
    inputs: [num('size', 'Smallest size, in ATRs', 0.05, 0, 10, 0.05)], lines: ZONE_LINES('imbalance'), events: pair('signal', 'Price returns to a bullish imbalance', 'Price returns to a bearish imbalance', 'VI'),
    work: (p, { size }) => {
      const range = atr(p, 14);
      const found: Found[][] = [];
      for (let i = 1; i < p.n; i++) {
        const [low, high, lowBefore, highBefore] = [Math.min(p.open[i], p.close[i]), Math.max(p.open[i], p.close[i]), Math.min(p.open[i - 1], p.close[i - 1]), Math.max(p.open[i - 1], p.close[i - 1])];
        if (low - highBefore > range[i] * size && p.low[i] <= p.high[i - 1]) found[i] = [{ from: i - 1, low: highBefore, high: low, isUp: true }];
        else if (lowBefore - high > range[i] * size && p.high[i] >= p.low[i - 1]) found[i] = [{ from: i - 1, low: high, high: lowBefore, isUp: false }];
      }
      const { lines, back, boxes } = zoned(p, found, 'VI');
      return { lines, boxes, events: { 'signal-up': back.up, 'signal-down': back.down } };
    },
  },
  {
    id: 'own-ict-opening-gaps', name: 'ICT opening gaps', shortName: 'NWOG', category: 'Trend', overlay: true, aliases: ['nwog', 'ndog', 'new week opening gap', 'new day opening gap', 'ict nwog', 'opening gaps'],
    description: 'The new week and new day opening gaps, from the last price before 17:00 to the first after 18:00 in New York.',
    inputs: [], lines: [line('weekTop', 'Top of the week’s gap', AMBER, { ...STEP, mirror: 'weekBottom' }), line('weekMiddle', 'Middle of the week’s gap', AMBER, { ...STEP, linestyle: 'dotted' }), line('weekBottom', 'Bottom of the week’s gap', AMBER, { ...STEP, mirror: 'weekTop' }), line('dayTop', 'Top of the day’s gap', BLUE, { ...STEP, mirror: 'dayBottom' }), line('dayMiddle', 'Middle of the day’s gap', BLUE, { ...STEP, linestyle: 'dotted' }), line('dayBottom', 'Bottom of the day’s gap', BLUE, { ...STEP, mirror: 'dayTop' })],
    events: [...pair('signal', 'Price holds above the week’s gap', 'Price holds below the week’s gap', 'NWOG'), ...pair('day', 'Price holds above the day’s gap', 'Price holds below the day’s gap')],
    work: p => {
      const { lines, boxes } = openingGaps(p);
      const holds = (id: string, side: number) => make(p.n, i => {
        const [near, far] = side > 0 ? [lines[`${id}Top`][i], lines[`${id}Bottom`][i]] : [lines[`${id}Bottom`][i], lines[`${id}Top`][i]];
        return i > 0 && near !== far && (p.close[i - 1] - near) * side > 0 && ((side > 0 ? p.low[i] : p.high[i]) - near) * side <= 0 && (p.close[i] - near) * side > 0;
      });
      return { lines, boxes, events: { 'signal-up': holds('week', 1), 'signal-down': holds('week', -1), 'day-up': holds('day', 1), 'day-down': holds('day', -1) } };
    },
  },
  {
    id: 'own-ict-judas', name: 'ICT Judas swing and opens', shortName: 'Judas swing', category: 'Trend', overlay: true, aliases: ['judas swing', 'ict judas swing', 'ict midnight open', 'midnight open', 'new york midnight open', 'true day open'],
    description: 'The midnight, 08:30 and 09:30 opens, and the false move through the midnight open that turns back.',
    inputs: [num('size', 'How far the false move goes, in ATRs', 1, 0, 20), int('until', 'It must turn before this hour', 12, 1, 17)],
    lines: [line('midnight', 'Midnight open', BLUE, { ...STEP, lineWidth: 2 }), line('news', '08:30 open', AMBER, STEP), line('bell', '09:30 open', VIOLET, STEP)], events: pair('signal', 'False move down turns back up', 'False move up turns back down', 'Judas'),
    work: (p, { size, until }) => {
      const { day, since, opens: [midnight, news, bell] } = opensOf(p, [0, 510, 570]);
      const range = atr(p, 14);
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      let [went, isDone] = [0, false];
      for (let i = 1; i < p.n; i++) {
        if (day[i] !== day[i - 1]) [went, isDone] = [0, false];
        if (!Number.isFinite(midnight[i]) || isDone || since[i] >= until * 60 + 360) continue;
        if (went > 0 && p.close[i] < midnight[i]) { events['signal-down'][i] = isDone = true; continue; }
        if (went < 0 && p.close[i] > midnight[i]) { events['signal-up'][i] = isDone = true; continue; }
        if (went === 0) went = p.high[i] > midnight[i] + range[i] * size ? 1 : p.low[i] < midnight[i] - range[i] * size ? -1 : 0;
      }
      return { lines: { midnight, news, bell }, events };
    },
  },
  {
    id: 'own-ict-macros', name: 'ICT macros', shortName: 'Macros', category: 'Trend', overlay: true, aliases: ['ict macro', 'ict macro times', 'algorithmic macros', 'macro tracker'],
    description: 'The short spells of the day in which price often runs for liquidity, such as 09:50 to 10:10. For candles up to 15 minutes.',
    inputs: [pick('show', 'Boxes', ['Yes', 'No'])], lines: edges('high', 'low', 'Macro high', 'Macro low', TEAL), events: [...pair('signal', 'Closes above the last macro', 'Closes below the last macro', 'Macro')],
    work: (p, { show }) => {
      const lines = quiet(p, ['high', 'low']);
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      const boxes: BoxData[] = [];
      if (p.seconds > 900) return { lines, events };
      const latest: (Span | null)[] = Array<Span | null>(p.n).fill(null);
      MACROS.forEach(([from, to]) => {
        const { all, now, done } = spansOf(p, NEW_YORK, from, to);
        if (show === 'Yes') all.slice(-4).forEach(s => boxes.push({ time1: p.time[s.from], time2: p.time[s.to], price1: s.high, price2: s.low, bgColor: `${TEAL}20`, borderColor: `${TEAL}70`, borderWidth: 1, text: 'Macro', textColor: TEAL, textSize: 'small', textVAlign: 'top' }));
        done.forEach((s, i) => { if (s && !now[i] && (!latest[i] || s.to > latest[i]!.to)) latest[i] = s; });
      });
      let broken: Span | null = null;
      latest.forEach((s, i) => {
        if (!s) return;
        [lines.high[i], lines.low[i]] = [s.high, s.low];
        if (s === broken || (p.close[i] <= s.high && p.close[i] >= s.low)) return;
        broken = s;
        events[p.close[i] > s.high ? 'signal-up' : 'signal-down'][i] = true;
      });
      return { lines, events, boxes };
    },
  },
  {
    id: 'own-ict-power-of-three', name: 'ICT power of three', shortName: 'PO3', category: 'Trend', overlay: true, aliases: ['po3', 'power of 3', 'ict power of 3', 'amd', 'accumulation manipulation distribution', 'ict amd'],
    description: 'Accumulation in Asia, a false break of that range by 10:00, and then the real move the other way.',
    inputs: [num('target', 'Target, times the range', 1, 0.1, 20)], lines: [...edges('high', 'low', 'Accumulation high', 'Accumulation low', VIOLET), line('stop', 'End of the manipulation, for the stop', GREY, { ...STEP, linestyle: 'dotted' }), line('goal', 'Distribution target', AMBER, { ...STEP, linestyle: 'dotted' })],
    events: pair('signal', 'Distribution up begins', 'Distribution down begins', 'AMD'),
    work: (p, { target }) => {
      const { all, now, done } = spansOf(p, NEW_YORK, 1200, 1440);
      const { day, since } = daysOf(p);
      const lines = quiet(p, ['high', 'low', 'stop', 'goal']);
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      let [range, went, extreme, goal, isDone]: [Span | null, number, number, number, boolean] = [null, 0, NaN, NaN, false];
      for (let i = 1; i < p.n; i++) {
        const s = now[i] ? null : done[i];
        if (day[i] !== day[i - 1] || s !== range) [range, went, extreme, goal, isDone] = [s, 0, NaN, NaN, false];
        if (!s || day[i] !== day[s.from]) continue;
        [lines.high[i], lines.low[i]] = [s.high, s.low];
        if (!isDone && since[i] < 960) {
          if (went === 0) went = p.high[i] > s.high ? 1 : p.low[i] < s.low ? -1 : 0;
          if (went !== 0) extreme = went > 0 ? Math.max(p.high[i], Number.isFinite(extreme) ? extreme : -Infinity) : Math.min(p.low[i], Number.isFinite(extreme) ? extreme : Infinity);
          if (went !== 0 && (went > 0 ? p.close[i] < s.high : p.close[i] > s.low)) {
            events[went > 0 ? 'signal-down' : 'signal-up'][i] = isDone = true;
            goal = went > 0 ? s.low - (s.high - s.low) * target : s.high + (s.high - s.low) * target;
          }
        }
        [lines.stop[i], lines.goal[i]] = [extreme, goal];
      }
      return { lines, events, boxes: all.slice(-6).map(s => ({ time1: p.time[s.from], time2: p.time[s.to], price1: s.high, price2: s.low, bgColor: `${VIOLET}1c`, borderColor: `${VIOLET}60`, borderWidth: 1, text: 'Accumulation', textColor: VIOLET, textSize: 'small', textVAlign: 'top' })) };
    },
  },
  {
    id: 'own-ict-projections', name: 'ICT range projections', shortName: 'Projections', category: 'Channels & Bands', overlay: true, aliases: ['cbdr', 'central bank dealers range', 'asian range', 'standard deviation projections', 'ict standard deviations', 'asian range projections'],
    description: 'The Asian or dealers range and its multiples above and below, where the day’s high or low often forms.',
    inputs: [pick('range', 'Range', Object.keys(RANGES))],
    lines: [...edges('high', 'low', 'Top of the range', 'Bottom of the range', BLUE), ...[1, 2, 3, 4].flatMap(k => [line(`up${k}`, `${k} above`, GREY, { ...STEP, linestyle: 'dotted', mirror: `down${k}` }), line(`down${k}`, `${k} below`, GREY, { ...STEP, linestyle: 'dotted', mirror: `up${k}` })])],
    fills: [fill('high', 'low', `${BLUE}12`)], events: pair('signal', 'Turns back up from 2 below', 'Turns back down from 2 above', '2 SD'),
    work: (p, { range }) => {
      const [from, to] = RANGES[range] ?? Object.values(RANGES)[0];
      const { now, done } = spansOf(p, NEW_YORK, from, to);
      const of = (price: (s: Span) => number) => done.map((s, i) => (s && !now[i] ? price(s) : NaN));
      const lines: Record<string, number[]> = { high: of(s => s.high), low: of(s => s.low) };
      [1, 2, 3, 4].forEach(k => { lines[`up${k}`] = of(s => s.high + (s.high - s.low) * k); lines[`down${k}`] = of(s => s.low - (s.high - s.low) * k); });
      return { lines, events: sweeps(p, lines.up2, lines.down2) };
    },
  },
  {
    id: 'own-ict-ipda', name: 'ICT IPDA ranges', shortName: 'IPDA', category: 'Channels & Bands', overlay: true, aliases: ['ipda', 'ipda data ranges', 'ipda lookback', '20 40 60 day range', 'interbank price delivery algorithm'],
    description: 'Highs and lows of the last 20, 40 and 60 trading days, which are the liquidity of the larger move.',
    inputs: [], lines: [...[[20, BLUE], [40, AMBER], [60, VIOLET]].flatMap(([k, color]) => edges(`high${k}`, `low${k}`, `High of ${k} days`, `Low of ${k} days`, String(color))), line('middle', 'Middle of 20 days', GREY, { ...STEP, linestyle: 'dotted' })],
    events: pair('signal', 'The 20 day low is swept', 'The 20 day high is swept', 'IPDA'),
    work: p => {
      const { day } = daysOf(p);
      const lines = quiet(p, [20, 40, 60].flatMap(k => [`high${k}`, `low${k}`]));
      const days: { high: number; low: number }[] = [];
      let [high, low, isWhole] = [-Infinity, Infinity, false];
      let now: [string, number][] = [];
      for (let i = 0; i < p.n; i++) {
        if (i > 0 && day[i] !== day[i - 1]) {
          if (isWhole) days.push({ high, low });
          [high, low, isWhole] = [-Infinity, Infinity, true];
          now = [20, 40, 60].filter(k => days.length >= k).flatMap((k): [string, number][] => { const last = days.slice(-k); return [[`high${k}`, Math.max(...last.map(d => d.high))], [`low${k}`, Math.min(...last.map(d => d.low))]]; });
        }
        high = Math.max(high, p.high[i]);
        low = Math.min(low, p.low[i]);
        now.forEach(([id, price]) => { lines[id][i] = price; });
      }
      return { lines: { ...lines, middle: both(lines.high20, lines.low20, (a, b) => (a + b) / 2) }, events: sweeps(p, lines.high20, lines.low20) };
    },
  },
  {
    id: 'own-ict-quarters', name: 'ICT quarterly theory', shortName: 'Quarters', category: 'Trend', overlay: true, aliases: ['quarterly theory', 'true open', 'quarterly cycles', 'ict quarters'],
    description: 'Splits the day into four quarters, with the true opens of the day and the week, and marks when a quarter’s edge is swept.',
    inputs: [pick('length', 'Quarters of', ['The day, 6 hours', 'A session, 90 minutes'])], lines: [...edges('high', 'low', 'High of the quarter before', 'Low of the quarter before'), line('dayOpen', 'True open of the day', BLUE, STEP), line('weekOpen', 'True open of the week', AMBER, STEP)],
    events: pair('signal', 'The low of the quarter before is swept', 'The high of the quarter before is swept', 'Sweep'),
    work: (p, { length }) => {
      const lines = quiet(p, ['high', 'low', 'dayOpen', 'weekOpen']);
      if (!isIntraday(p)) return { lines, events: { 'signal-up': never(p.n), 'signal-down': never(p.n) } };
      const { day, since, opens: [midnight] } = opensOf(p, [0]);
      const size = String(length).startsWith('A session') ? 90 : 360;
      const quarter = make(p.n, i => day[i] * 100 + Math.floor(since[i] / size));
      let [high, low, isWhole, week] = [-Infinity, Infinity, false, NaN];
      let before = [NaN, NaN];
      for (let i = 0; i < p.n; i++) {
        if (i > 0 && quarter[i] !== quarter[i - 1]) { if (isWhole) before = [high, low]; [high, low, isWhole] = [-Infinity, Infinity, true]; }
        // The second quarter of the week starts on Monday evening
        if (i > 0 && day[i] !== day[i - 1]) { if (weekday(day[i]) === 1) week = p.open[i]; else if (weekday(day[i]) === 0) week = NaN; }
        high = Math.max(high, p.high[i]);
        low = Math.min(low, p.low[i]);
        [lines.high[i], lines.low[i], lines.weekOpen[i]] = [before[0], before[1], week];
      }
      return { lines: { ...lines, dayOpen: midnight }, events: sweeps(p, lines.high, lines.low) };
    },
  },
  {
    id: 'own-ict-daily-bias', name: 'ICT daily bias', shortName: 'Daily bias', category: 'Trend', overlay: true, aliases: ['daily bias', 'daily bias indicator', 'ict bias'],
    description: 'Which way today is likely to go, from whether yesterday closed beyond the day before or only took its high or low.',
    inputs: [], lines: [...edges('high', 'low', 'Yesterday’s high to draw to', 'Yesterday’s low to draw to'), line('bias', 'Bias, 1 up and -1 down', GREY, { display: 'none' })], events: pair('signal', 'The bias turns up', 'The bias turns down', 'Bias'),
    work: p => {
      const { day } = daysOf(p);
      const lines = quiet(p, ['high', 'low', 'bias']);
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      let [now, last]: ({ high: number; low: number; close: number } | null)[] = [null, null];
      let way = 0;
      for (let i = 0; i < p.n; i++) {
        if (i > 0 && day[i] !== day[i - 1]) {
          if (now && last) {
            const [tookHigh, tookLow] = [now.high > last.high, now.low < last.low];
            const next = now.close > last.high ? 1 : now.close < last.low ? -1 : tookHigh && !tookLow ? -1 : tookLow && !tookHigh ? 1 : way;
            if (next !== way) events[next > 0 ? 'signal-up' : 'signal-down'][i] = true;
            way = next;
          }
          // The first day in sight may be cut off
          if (now) last = now;
          now = { high: -Infinity, low: Infinity, close: NaN };
        }
        if (now) { now.high = Math.max(now.high, p.high[i]); now.low = Math.min(now.low, p.low[i]); now.close = p.close[i]; }
        if (last) [lines.high[i], lines.low[i], lines.bias[i]] = [last.high, last.low, way];
      }
      return { lines, events, candleColors: lines.bias.map((b, i) => (b > 0 ? UP : b < 0 ? DOWN : undefined) && (p.close[i] >= p.open[i] ? UP : DOWN)) };
    },
  },
  {
    id: 'own-ict-candle-range', name: 'ICT candle range theory', shortName: 'CRT', category: 'Trend', overlay: true, aliases: ['crt', 'candle range theory'],
    description: 'A candle takes the high or low of a large candle and closes back inside. The target is the other side.',
    inputs: [num('size', 'Size of the first candle, in ATRs', 1, 0, 10)], lines: [line('goal', 'Other side of the range, the target', AMBER, STEP), line('stop', 'End of the sweep, for the stop', GREY, STEP)], events: pair('signal', 'The low is taken and price closes back inside', 'The high is taken and price closes back inside', 'CRT'),
    work: (p, { size }) => {
      const range = atr(p, 14);
      const lines = quiet(p, ['goal', 'stop']);
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      let [goal, stop] = [NaN, NaN];
      for (let i = 1; i < p.n; i++) {
        const [high, low] = [p.high[i - 1], p.low[i - 1]];
        // Gone once price has been to one of them
        if (Number.isFinite(goal) && ((p.high[i] - goal) * (p.low[i] - goal) <= 0 || (p.high[i] - stop) * (p.low[i] - stop) <= 0)) [goal, stop] = [NaN, NaN];
        if (high - low >= range[i - 1] * size && p.close[i] < high && p.close[i] > low) {
          const [tookHigh, tookLow] = [p.high[i] > high, p.low[i] < low];
          if (tookLow && !tookHigh) { events['signal-up'][i] = true; [goal, stop] = [high, p.low[i]]; }
          if (tookHigh && !tookLow) { events['signal-down'][i] = true; [goal, stop] = [low, p.high[i]]; }
        }
        [lines.goal[i], lines.stop[i]] = [goal, stop];
      }
      return { lines, events };
    },
  },
];
