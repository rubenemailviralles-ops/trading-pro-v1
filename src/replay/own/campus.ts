import { AMBER, atr, BLUE, both, DOWN, ema, empty, fill, GREY, highest, int, level, line, linreg, lowest, make, minus, never, num, Own, Prices, rma, rsi, sma, stdev, TEAL, trueRange, UP, VIOLET, wayColors } from './kit';
import { breakStrokes, pair, structureOf } from './structure';

/** What students of trading communities such as The Real World use and share, written from the descriptions in public. */
const [UP_FILL, DOWN_FILL] = [`${UP}30`, `${DOWN}30`];
const order = (a: number[], b: number[]) => a.map((v, i) => (!Number.isFinite(v) || !Number.isFinite(b[i]) ? 0 : v >= b[i] ? 1 : -1));
const turnsTo = (way: number[], side: number) => way.map((w, i) => i > 0 && w === side && way[i - 1] === -side);
/** An average of longer candles. It changes once such a candle has closed. */
const slower = (p: Prices, length: number, times: number) => {
  const span = p.seconds * times;
  const closes: number[] = [];
  const at = Array<number>(p.n).fill(-1); // how many had closed
  for (let i = 0; i < p.n; i++) {
    const isLast = Math.floor((p.time[i] + p.seconds) / span) !== Math.floor(p.time[i] / span);
    if (i > 0 && !isLast && Math.floor(p.time[i] / span) !== Math.floor(p.time[i - 1] / span) && (p.time[i - 1] + p.seconds) % span !== 0) closes.push(p.close[i - 1]); // the market closed before the candle did
    if (isLast) closes.push(p.close[i]);
    at[i] = closes.length - 1;
  }
  const average = ema(closes, length);
  return at.map(k => average[k] ?? NaN);
};
/** Keeps the last way until the value is beyond the other line */
const held = (values: number[], up: number, down: number) => { let way = 0; return values.map(v => (way = v > up ? 1 : v < down ? -1 : way)); };

const supertrend = (p: Prices, length: number, size: number) => {
  const range = atr(p, length);
  let [way, top, bottom] = [0, NaN, NaN];
  return make(p.n, i => {
    if (!Number.isFinite(range[i])) return 0;
    const [high, low] = [p.hl2[i] + range[i] * size, p.hl2[i] - range[i] * size];
    const [topBefore, bottomBefore] = [top, bottom];
    top = !(p.close[i - 1] <= topBefore) ? high : Math.min(high, topBefore);
    bottom = !(p.close[i - 1] >= bottomBefore) ? low : Math.max(low, bottomBefore);
    way = way === 0 ? 1 : way > 0 ? (p.close[i] < bottom ? -1 : 1) : p.close[i] > top ? 1 : -1;
    return way;
  });
};
/** Each says 1 for up and -1 for down */
const VOTES: ((p: Prices) => number[])[] = [
  p => order(p.close, ema(p.close, 50)),
  p => order(ema(p.close, 12), ema(p.close, 21)),
  p => supertrend(p, 10, 3),
  p => order(rsi(p.close, 14), make(p.n, () => 50)),
  p => { const fast = minus(ema(p.close, 12), ema(p.close, 26)); return order(fast, ema(fast, 9)); },
  p => order(p.close, both(highest(p.high, 20), lowest(p.low, 20), (a, b) => (a + b) / 2)),
  p => order(p.close, p.close.map((_, i) => p.close[i - 20] ?? NaN)),
  p => {
    const moved = (isUp: boolean) => rma(make(p.n, i => { if (i === 0) return NaN; const [up, down] = [p.high[i] - p.high[i - 1], p.low[i - 1] - p.low[i]]; return isUp ? (up > down && up > 0 ? up : 0) : down > up && down > 0 ? down : 0; }), 14);
    return order(moved(true), moved(false));
  },
];

export const CAMPUS: Own[] = [
  {
    id: 'own-michael-bands', name: 'Michael’s bands on two timeframes', shortName: 'Michael’s EMA', category: 'Moving Averages', overlay: true, aliases: ['michael’s ema', 'michaels emas', 'prof michael', 'professor michael g', 'michael’s bands with signals', '12 21 ema'],
    description: 'The 12 and 21 EMA that The Real World students call Michael’s bands, the same bands of longer candles, and the 50, 100 and 200 EMA.',
    inputs: [int('fast', 'Fast EMA', 12), int('slow', 'Slow EMA', 21), int('times', 'Longer candles, times these', 4, 2, 200)],
    lines: [
      line('fast', 'Fast EMA', UP, { lineWidth: 1 }), line('slow', 'Slow EMA', UP, { lineWidth: 1 }), line('longFast', 'Fast EMA of longer candles', BLUE, { lineWidth: 1, style: 'steplinebr' }), line('longSlow', 'Slow EMA of longer candles', BLUE, { lineWidth: 1, style: 'steplinebr' }),
      line('ema50', 'EMA 50', BLUE, { lineWidth: 1, display: 'none' }), line('ema100', 'EMA 100', VIOLET, { lineWidth: 1, display: 'none' }), line('ema200', 'EMA 200', AMBER, { lineWidth: 1, display: 'none' }),
    ],
    fills: [fill('fast', 'slow', UP_FILL), fill('longFast', 'longSlow', `${BLUE}20`)], events: [...pair('signal', 'The bands turn green', 'The bands turn red', 'Bands'), ...pair('both', 'Both timeframes are green', 'Both timeframes are red')],
    work: (p, { fast, slow, times }) => {
      const lines = { fast: ema(p.close, fast), slow: ema(p.close, slow), longFast: slower(p, fast, times), longSlow: slower(p, slow, times), ema50: ema(p.close, 50), ema100: ema(p.close, 100), ema200: ema(p.close, 200) };
      const [way, long] = [order(lines.fast, lines.slow), order(lines.longFast, lines.longSlow)];
      const together = (side: number) => way.map((w, i) => i > 0 && w === side && long[i] === side && (way[i - 1] !== side || long[i - 1] !== side));
      return {
        lines, colors: { fast: wayColors(way), slow: wayColors(way), longFast: long.map(w => (w > 0 ? BLUE : AMBER)), longSlow: long.map(w => (w > 0 ? BLUE : AMBER)) },
        fills: { 'fast-slow': way.map(w => (w > 0 ? UP_FILL : w < 0 ? DOWN_FILL : 'transparent')), 'longFast-longSlow': long.map(w => (w > 0 ? `${BLUE}20` : w < 0 ? `${AMBER}20` : 'transparent')) },
        events: { 'signal-up': turnsTo(way, 1), 'signal-down': turnsTo(way, -1), 'both-up': together(1), 'both-down': together(-1) },
      };
    },
  },
  {
    id: 'own-structure-momentum', name: 'Structure breaks with momentum', shortName: 'MSB', category: 'Trend', overlay: true, aliases: ['market structure break', 'msb with momentum', 'momentum breakout', 'michael’s breakout strategy'],
    description: 'Marks only the breaks of structure that close strongly, with more volume than usual and the 12 and 21 EMA on their side.',
    inputs: [int('size', 'Candles on each side of a swing', 5, 1, 100), num('body', 'Body, times the average body', 1.2, 0, 20), num('volume', 'Volume, times the average', 1, 0, 20)],
    lines: [line('high', 'Swing high to break', DOWN, { style: 'steplinebr', lineWidth: 1, mirror: 'low' }), line('low', 'Swing low to break', UP, { style: 'steplinebr', lineWidth: 1, mirror: 'high' })], events: pair('signal', 'Breaks structure up with momentum', 'Breaks structure down with momentum', 'MSB'),
    work: (p, { size, body, volume }) => {
      const found = structureOf(p, size);
      const bodies = make(p.n, i => Math.abs(p.close[i] - p.open[i]));
      const [usual, traded, way] = [sma(bodies, 20), sma(p.volume, 20), order(ema(p.close, 12), ema(p.close, 21))];
      const isStrong = (i: number, side: number) => way[i] === side && bodies[i] > usual[i] * body && (traded[i] === 0 || p.volume[i] > traded[i] * volume) && (side > 0 ? p.close[i] >= p.high[i] - (p.high[i] - p.low[i]) * 0.35 : p.close[i] <= p.low[i] + (p.high[i] - p.low[i]) * 0.35);
      const of = (side: number, name: 'up' | 'down') => make(p.n, i => (found.events[`bos-${name}`][i] || found.events[`choch-${name}`][i]) && isStrong(i, side));
      const events = { 'signal-up': of(1, 'up'), 'signal-down': of(-1, 'down') };
      return { lines: { high: found.high, low: found.low }, events, strokes: breakStrokes(p, { ...found, breaks: found.breaks.filter(b => events[b.isUp ? 'signal-up' : 'signal-down'][b.to]) }) };
    },
  },
  {
    id: 'own-squeeze-levels', name: 'Squeeze in three strengths', shortName: 'Squeeze Pro', category: 'Momentum', overlay: false, aliases: ['squeeze pro', 'sqzpro', 'ttm squeeze pro'],
    description: 'Shows how tight a quiet spell is: loose, normal or tight. Students of the stocks campus share versions of it.',
    inputs: [int('length', 'Length', 20, 2)], lines: [line('momentum', 'Momentum', GREY, { style: 'columns' }), line('dots', 'Squeeze dots', GREY, { style: 'circles', lineWidth: 3 }), line('strength', 'Strength, 0 to 3', GREY, { display: 'none' })],
    events: [...pair('signal', 'Squeeze breaks up', 'Squeeze breaks down', 'Fires'), { id: 'tight', title: 'Squeeze gets tight' }],
    work: (p, { length }) => {
      const [dev, range, mean] = [stdev(p.close, length), sma(trueRange(p), length), sma(p.close, length)];
      const strength = make(p.n, i => (!Number.isFinite(dev[i]) ? NaN : [2, 1.5, 1].filter(k => dev[i] * 2 < range[i] * k).length));
      const [top, bottom] = [highest(p.high, length), lowest(p.low, length)];
      const momentum = linreg(p.close.map((c, i) => c - ((top[i] + bottom[i]) / 2 + mean[i]) / 2), length);
      const fires = (side: number) => strength.map((s, i) => s === 0 && strength[i - 1] > 0 && momentum[i] * side > 0);
      return {
        lines: { momentum, strength, dots: strength.map(s => (Number.isFinite(s) ? 0 : NaN)) },
        colors: { momentum: momentum.map((m, i) => (m > 0 ? (m >= momentum[i - 1] ? TEAL : '#0f766e') : m <= momentum[i - 1] ? DOWN : '#991b1b')), dots: strength.map(s => [UP, GREY, DOWN, AMBER][s]) },
        events: { 'signal-up': fires(1), 'signal-down': fires(-1), tight: strength.map((s, i) => s === 3 && strength[i - 1] < 3) },
      };
    },
  },
  {
    id: 'own-trend-probability', name: 'Trend probability', shortName: 'TPI', category: 'Oscillators', overlay: false, aliases: ['tpi', 'trend probability indicator', 'trend probability index', 'medium term tpi', 'long term tpi'],
    description: 'Eight trend indicators vote, and their average goes from -1 to 1. Real World investing students build theirs like this.',
    inputs: [int('smooth', 'Smoothing', 3, 1, 100), num('line', 'Turns beyond', 0.1, 0, 1, 0.05)], lines: [line('score', 'Score', GREY, { style: 'columns' })], levels: [level(0.5), { id: 'zero', price: 0, color: GREY }, level(-0.5)], events: pair('signal', 'The trend turns up', 'The trend turns down', 'TPI'),
    work: (p, { smooth, line: beyond }) => {
      const votes = VOTES.map(vote => vote(p));
      const score = sma(make(p.n, i => (i < 50 ? NaN : votes.reduce((sum, v) => sum + v[i], 0) / votes.length)), smooth);
      const way = held(score, beyond, -beyond);
      return { lines: { score }, colors: { score: wayColors(way) }, events: { 'signal-up': turnsTo(way, 1), 'signal-down': turnsTo(way, -1) } };
    },
  },
  {
    id: 'own-for-loop', name: 'For loop trend score', shortName: 'For loop', category: 'Oscillators', overlay: false, aliases: ['for loop', 'for loop indicator', 'rsi for loop', 'ema for loop'],
    description: 'Counts how many of the candles before had a lower average. Shared a lot among Real World investing students.',
    inputs: [int('length', 'Average', 10), int('candles', 'Candles to compare with', 45, 5, 300), num('over', 'Up above', 30, -100, 100, 1), num('under', 'Down below', -10, -100, 100, 1)], lines: [line('score', 'Score', GREY)], levels: [level(30), level(-10)], events: pair('signal', 'The score turns up', 'The score turns down', 'Loop'),
    work: (p, { length, candles, over, under }) => {
      const mean = ema(p.close, length);
      const score = make(p.n, i => {
        if (!Number.isFinite(mean[i - candles])) return NaN;
        let sum = 0;
        for (let k = 1; k <= candles; k++) sum += Math.sign(mean[i] - mean[i - k]);
        return (sum / candles) * 100;
      });
      const way = held(score, over, under);
      return { lines: { score }, colors: { score: wayColors(way) }, events: { 'signal-up': turnsTo(way, 1), 'signal-down': turnsTo(way, -1) } };
    },
  },
];
