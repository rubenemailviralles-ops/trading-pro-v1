import type { InputConfig, LineDrawingData } from 'oakscriptjs';
import type { IndicatorCategory } from 'lightweight-charts-indicators';
import {
  ago, AMBER, atr, BLUE, both, crossesDown, crossesUp, DOWN, ema, empty, fill, GREY, highest, int, level, line, linreg, lowest, make, minus, never, num, Own, pick, pivots, Prices, rma, rsi, Settings, sma, smoother, stdev, stoch, trueRange, turns, UP, VIOLET, wayColors, wma,
} from './kit';
import { pair } from './structure';

/** The well-known ones of the books on technical analysis, each after the formula that its author published */
type Values = number[];
interface Classic { id: string; name: string; shortName: string; description: string; category: IndicatorCategory; aliases?: string[]; inputs: InputConfig[] }
type Maker<T> = (p: Prices, settings: Settings) => T;
const LENGTH = (defval: number, min = 2) => int('length', 'Length', defval, min);

// --- The kinds ---------------------------------------------------------------

/** A line on the candles */
const average = (classic: Omit<Classic, 'category'>, work: Maker<Values>): Own => ({
  ...classic, category: 'Moving Averages', overlay: true, lines: [line('average', classic.shortName, BLUE)],
  events: [...pair('signal', 'Price closes above the line', 'Price closes below the line'), ...pair('turn', 'The line turns up', 'The line turns down')],
  work: (p, settings) => {
    const values = work(p, settings);
    let side = 0;
    const way = values.map((v, i) => (side = v > values[i - 1] ? 1 : v < values[i - 1] ? -1 : side));
    const { 'signal-up': up, 'signal-down': down } = turns(way);
    return { lines: { average: values }, events: { 'signal-up': crossesUp(p.close, values), 'signal-down': crossesDown(p.close, values), 'turn-up': up, 'turn-down': down } };
  },
});
/** Lines around the candles */
const bands = (classic: Omit<Classic, 'category'>, work: Maker<{ top: Values; bottom: Values; middle?: Values }>): Own => ({
  ...classic, category: 'Channels & Bands', overlay: true,
  lines: [line('top', 'Upper band', BLUE, { lineWidth: 1, mirror: 'bottom' }), line('middle', 'Middle', AMBER, { lineWidth: 1, linestyle: 'dotted' }), line('bottom', 'Lower band', BLUE, { lineWidth: 1, mirror: 'top' })], fills: [fill('top', 'bottom', `${BLUE}12`)],
  events: [...pair('signal', 'Price comes back above the lower band', 'Price comes back below the upper band'), ...pair('break', 'Price closes above the upper band', 'Price closes below the lower band')],
  work: (p, settings) => {
    const { top, bottom, middle = both(top, bottom, (a, b) => (a + b) / 2) } = work(p, settings);
    return {
      lines: { top, bottom, middle },
      events: {
        'signal-up': make(p.n, i => p.low[i] <= bottom[i] && p.close[i] > bottom[i] && p.close[i] > p.open[i]), 'signal-down': make(p.n, i => p.high[i] >= top[i] && p.close[i] < top[i] && p.close[i] < p.open[i]),
        'break-up': crossesUp(p.close, top), 'break-down': crossesDown(p.close, bottom),
      },
    };
  },
});
/** A line that goes around a level, zero for most. Some have a second line to cross. */
const swinging = (classic: Omit<Classic, 'category'> & { category?: IndicatorCategory }, work: Maker<Values | { value: Values; signal: Values }>, { middle = 0, hasSignal = false } = {}): Own => ({
  category: 'Momentum', ...classic, overlay: false, levels: [level(middle)],
  lines: [line('value', classic.shortName, BLUE), ...(hasSignal ? [line('signal', 'Signal line', AMBER, { lineWidth: 1 })] : [])],
  events: [...pair('signal', 'Crosses above the middle', 'Crosses below the middle'), ...(hasSignal ? pair('cross', 'Crosses above its signal line', 'Crosses below its signal line') : [])],
  work: (p, settings) => {
    const found = work(p, settings);
    const { value, signal } = Array.isArray(found) ? { value: found, signal: null } : found;
    return {
      lines: { value, ...(signal ? { signal } : {}) }, colors: { value: value.map(v => (v >= middle ? UP : DOWN)) },
      events: { 'signal-up': crossesUp(value, middle), 'signal-down': crossesDown(value, middle), ...(signal ? { 'cross-up': crossesUp(value, signal), 'cross-down': crossesDown(value, signal) } : {}) },
    };
  },
});
/** A line between two ends, of which the outer parts say that price went too far */
const ranging = (classic: Omit<Classic, 'category'> & { category?: IndicatorCategory }, [low, high]: [number, number], work: Maker<Values>): Own => ({
  category: 'Oscillators', ...classic, inputs: [...classic.inputs, num('high', 'Overbought above', high, -1000, 1000, 0.01), num('low', 'Oversold below', low, -1000, 1000, 0.01)], overlay: false,
  lines: [line('value', classic.shortName, VIOLET)], levels: [level(high, DOWN), level((high + low) / 2), level(low, UP)],
  events: [...pair('signal', 'Comes back from oversold', 'Comes back from overbought'), ...pair('middle', 'Crosses above the middle', 'Crosses below the middle')],
  work: (p, settings) => {
    const value = work(p, settings);
    const middle = (settings.high + settings.low) / 2;
    return { lines: { value }, events: { 'signal-up': crossesUp(value, settings.low), 'signal-down': crossesDown(value, settings.high), 'middle-up': crossesUp(value, middle), 'middle-down': crossesDown(value, middle) } };
  },
});
/** Says how much is going on and not which way, so that the way is that of price */
const gauge = (classic: Classic, work: Maker<Values>): Own => ({
  ...classic, overlay: false, lines: [line('value', classic.shortName, AMBER), line('usual', 'Its average', GREY, { lineWidth: 1 })], events: pair('signal', 'Rises above its average while price goes up', 'Rises above its average while price goes down'),
  work: (p, settings) => {
    const value = work(p, settings);
    const usual = sma(value, 20);
    const up = crossesUp(value, usual);
    return { lines: { value, usual }, events: { 'signal-up': up.map((is, i) => is && p.close[i] > p.close[i - 5]), 'signal-down': up.map((is, i) => is && p.close[i] < p.close[i - 5]) } };
  },
});

// --- Parts of the formulas ---------------------------------------------------

const share = (a: number, b: number, other = 0) => (b === 0 ? other : a / b);
const total = (values: Values, length: number) => sma(values, length).map(v => v * length);
/** What the best straight line through the last ones leaves */
const fitOf = (values: Values, length: number) => {
  const [end, mean] = [linreg(values, length), sma(values, length)];
  const slope = end.map((v, i) => (v - mean[i]) / ((length - 1) / 2));
  const spread = (length * (length * length - 1)) / 12;
  const wide = stdev(values, length).map(v => v * v * length);
  const explained = slope.map(s => s * s * spread);
  return { end, slope, fit: explained.map((v, i) => Math.min(1, share(v, wide[i]))), error: explained.map((v, i) => Math.sqrt(Math.max(0, wide[i] - v) / Math.max(1, length - 2))) };
};
const since = (values: Values, start = 0) => { let sum = start; return values.map(v => (sum += Number.isFinite(v) ? v : 0)); };
const moveOf = (values: Values, length = 1) => minus(values, ago(values, length));
/** Takes out what moves slower than `length` candles */
const highPass = (values: Values, length: number) => {
  const angle = (Math.SQRT1_2 * 2 * Math.PI) / length;
  const a = (Math.cos(angle) + Math.sin(angle) - 1) / Math.cos(angle);
  const out = values.map(() => 0);
  for (let i = 2; i < values.length; i++) out[i] = (1 - a / 2) ** 2 * (values[i] - 2 * values[i - 1] + values[i - 2]) + 2 * (1 - a) * out[i - 1] - (1 - a) ** 2 * out[i - 2];
  return out;
};
const clip = (values: Values, warm: number) => values.map((v, i) => (i < warm ? NaN : v));
const rainbowOf = (p: Prices) => { const all: Values[] = []; for (let k = 0; k < 10; k++) all.push(sma(all[k - 1] ?? p.close, 2)); return all; };
const swingIndex = (p: Prices) => {
  const range = atr(p, 14);
  return make(p.n, i => {
    if (i === 0 || !(range[i] > 0)) return NaN;
    const [h, l, c, o, c1, o1] = [p.high[i], p.low[i], p.close[i], p.open[i], p.close[i - 1], p.open[i - 1]];
    const [a, b, d, e] = [Math.abs(h - c1), Math.abs(l - c1), h - l, Math.abs(c1 - o1)];
    const r = a >= b && a >= d ? a - b / 2 + e / 4 : b >= a && b >= d ? b - a / 2 + e / 4 : d + e / 4;
    // Against the usual range, as most markets have no limit to a day's move any more
    return 50 * share(c - c1 + (c - o) / 2 + (c1 - o1) / 4, r) * (Math.max(a, b) / (range[i] * 3));
  });
};
const cyberOf = (p: Prices, length: number) => {
  const a = 2 / (length + 1);
  const smooth = make(p.n, i => (i < 3 ? p.hl2[i] : (p.hl2[i] + 2 * p.hl2[i - 1] + 2 * p.hl2[i - 2] + p.hl2[i - 3]) / 6));
  const out = Array<number>(p.n).fill(0);
  for (let i = 2; i < p.n; i++) out[i] = i < 7 ? (p.hl2[i] - 2 * p.hl2[i - 1] + p.hl2[i - 2]) / 4 : (1 - a / 2) ** 2 * (smooth[i] - 2 * smooth[i - 1] + smooth[i - 2]) + 2 * (1 - a) * out[i - 1] - (1 - a) ** 2 * out[i - 2];
  return clip(out, 20);
};

export const CLASSICS: Own[] = [
  // --- Averages
  average({ id: 'own-triangular', name: 'Triangular moving average', shortName: 'TRIMA', aliases: ['trima', 'tma', 'triangular average'], description: 'An average of an average, with the most weight on the middle of the period.', inputs: [LENGTH(20)] },
    (p, { length }) => sma(sma(p.close, Math.ceil(length / 2)), Math.floor(length / 2) + 1)),
  average({ id: 'own-vidya', name: 'Variable index dynamic average', shortName: 'VIDYA', aliases: ['vidya', 'variable moving average', 'chande vidya'], description: 'An EMA by Tushar Chande that speeds up with momentum and almost stops without it.', inputs: [LENGTH(14), int('momentum', 'Momentum length', 9, 2)] },
    (p, { length, momentum }) => {
      const moves = moveOf(p.close);
      const [up, down] = [total(moves.map(m => (Number.isFinite(m) ? Math.max(m, 0) : NaN)), momentum), total(moves.map(m => (Number.isFinite(m) ? Math.max(-m, 0) : NaN)), momentum)];
      let last = NaN;
      return make(p.n, i => { const speed = Math.abs(share(up[i] - down[i], up[i] + down[i])); return Number.isFinite(speed) ? (last = Number.isFinite(last) ? last + (p.close[i] - last) * speed * (2 / (length + 1)) : p.close[i]) : NaN; });
    }),
  average({ id: 'own-frama', name: 'Fractal adaptive moving average', shortName: 'FRAMA', aliases: ['frama'], description: 'An EMA by John Ehlers that is fast while price trends and slow while it goes back and forth.', inputs: [int('length', 'Length', 16, 4)] },
    (p, { length }) => {
      const half = Math.floor(length / 2);
      const [h, l] = [highest(p.high, half), lowest(p.low, half)];
      const [H, L] = [highest(p.high, half * 2), lowest(p.low, half * 2)];
      let last = NaN;
      return make(p.n, i => {
        const [near, far, all] = [(h[i] - l[i]) / half, (h[i - half] - l[i - half]) / half, (H[i] - L[i]) / (half * 2)];
        if (!Number.isFinite(near) || !Number.isFinite(far)) return NaN;
        const size = near > 0 && far > 0 && all > 0 ? (Math.log(near + far) - Math.log(all)) / Math.LN2 : 2;
        const a = Math.min(1, Math.max(0.01, Math.exp(-4.6 * (size - 1))));
        return (last = Number.isFinite(last) ? last + (p.close[i] - last) * a : p.close[i]);
      });
    }),
  average({ id: 'own-hamming', name: 'Hamming moving average', shortName: 'Hamming', aliases: ['hamming ma', 'moving average hamming'], description: 'An average with the weights of a Hamming window, which takes out the noise of single candles.', inputs: [LENGTH(20, 3)] },
    (p, { length }) => {
      const weights = make(length, k => 0.54 - 0.46 * Math.cos((2 * Math.PI * k) / (length - 1)));
      const all = weights.reduce((a, b) => a + b, 0);
      return make(p.n, i => { if (i < length - 1) return NaN; let sum = 0; for (let k = 0; k < length; k++) sum += p.close[i - k] * weights[k]; return sum / all; });
    }),
  average({ id: 'own-zlema', name: 'Zero lag exponential average', shortName: 'ZLEMA', aliases: ['zlema', 'zero lag ema', 'zero lag exponential moving average'], description: 'An EMA of price with its own delay added back.', inputs: [LENGTH(21)] },
    (p, { length }) => { const before = ago(p.close, Math.floor((length - 1) / 2)); return ema(both(p.close, before, (a, b) => 2 * a - b), length); }),
  average({ id: 'own-instant-trend', name: 'Ehlers instantaneous trendline', shortName: 'Instant trend', aliases: ['instantaneous trendline', 'ehlers instantaneous trend', 'itrend'], description: 'A line by John Ehlers that follows the trend with almost no delay.', inputs: [num('speed', 'Speed', 0.07, 0.01, 0.9, 0.01)] },
    (p, { speed: a }) => {
      const out = [...p.hl2];
      for (let i = 2; i < p.n; i++) out[i] = i < 7 ? (p.hl2[i] + 2 * p.hl2[i - 1] + p.hl2[i - 2]) / 4 : (a - (a * a) / 4) * p.hl2[i] + 0.5 * a * a * p.hl2[i - 1] - (a - 0.75 * a * a) * p.hl2[i - 2] + 2 * (1 - a) * out[i - 1] - (1 - a) ** 2 * out[i - 2];
      return clip(out, 20);
    }),
  average({ id: 'own-decycler', name: 'Ehlers decycler', shortName: 'Decycler', aliases: ['simple decycler', 'decycler'], description: 'Price without its short swings, by John Ehlers. What is left is the trend.', inputs: [LENGTH(125, 10)] },
    (p, { length }) => clip(minus(p.close, highPass(p.close, length)), 30)),
  average({ id: 'own-super-smoother', name: 'Ehlers super smoother', shortName: 'Super smoother', aliases: ['super smoother', 'supersmoother'], description: 'A line by John Ehlers that is smoother than an average with the same delay.', inputs: [LENGTH(20)] },
    (p, { length }) => clip(smoother(p.close, length), 2)),
  average({ id: 'own-typical-price', name: 'Typical, median and average price', shortName: 'Price of candle', aliases: ['typical price', 'median price', 'average price'], description: 'One price for each candle from its high, low, open and close, with an average of it.', inputs: [pick('kind', 'Price', ['Typical', 'Median', 'Average']), LENGTH(5, 1)] },
    (p, { kind, length }) => sma(kind === 'Median' ? p.hl2 : kind === 'Average' ? make(p.n, i => (p.open[i] + p.high[i] + p.low[i] + p.close[i]) / 4) : p.hlc3, length)),
  {
    id: 'own-gann-hilo', name: 'Gann HiLo activator', shortName: 'Gann HiLo', category: 'Trend', overlay: true, aliases: ['gann hilo', 'gann high low activator', 'hilo activator', 'gann hi-lo'],
    description: 'The average of the lows in an up trend and of the highs in a down trend, by Robert Krausz. It changes sides when price closes beyond.', inputs: [LENGTH(3)], lines: [line('trail', 'Trend line', UP)], events: pair('signal', 'The line turns green', 'The line turns red', 'HiLo'),
    work: (p, { length }) => {
      const [top, bottom] = [ago(sma(p.high, length), 1), ago(sma(p.low, length), 1)];
      let side = 0;
      const way = make(p.n, i => (side = p.close[i] > top[i] ? 1 : p.close[i] < bottom[i] ? -1 : side));
      return { lines: { trail: way.map((w, i) => (w > 0 ? bottom[i] : w < 0 ? top[i] : NaN)) }, colors: { trail: wayColors(way) }, events: turns(way) };
    },
  },
  {
    id: 'own-rainbow', name: 'Rainbow averages', shortName: 'Rainbow MA', category: 'Moving Averages', overlay: true, aliases: ['rainbow moving average', 'rainbow chart'],
    description: 'Ten averages, each of the one before, by Mel Widner. They spread out in a trend and come together in a range.', inputs: [],
    lines: ['#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#8b5cf6'].map((color, k) => line(`r${k + 1}`, `Average ${k + 1}`, color, { lineWidth: 1 })), events: pair('signal', 'The first average crosses above the last', 'The first average crosses below the last', 'Rainbow'),
    work: p => { const all = rainbowOf(p); return { lines: Object.fromEntries(all.map((v, k) => [`r${k + 1}`, v])), events: { 'signal-up': crossesUp(all[0], all[9]), 'signal-down': crossesDown(all[0], all[9]) } }; },
  },
  {
    id: 'own-ttm-trend', name: 'Trend candles', shortName: 'Trend candles', category: 'Trend', overlay: true, aliases: ['ttm trend', 'trend bars'],
    description: 'Colours each candle by whether it closes above or below the middle of the last ones, after TTM Trend by John Carter.', inputs: [int('length', 'Candles', 6, 2)], lines: [], events: pair('signal', 'Candles turn green', 'Candles turn red'),
    work: (p, { length }) => { const middle = ago(sma(p.hl2, length), 1); let side = 0; const way = make(p.n, i => (side = p.close[i] > middle[i] ? 1 : p.close[i] < middle[i] ? -1 : side)); return { candleColors: way.map(w => (w === 0 ? undefined : w > 0 ? UP : DOWN)), events: turns(way) }; },
  },

  // --- Bands
  bands({ id: 'own-starc', name: 'STARC bands', shortName: 'STARC', aliases: ['starc', 'stoller average range channel', 'starc channel'], description: 'A short average with bands of the average range around it, by Manning Stoller.', inputs: [int('length', 'Average length', 6), int('range', 'ATR length', 15), num('size', 'Distance, in ATRs', 2, 0.1, 20)] },
    (p, { length, range, size }) => { const [middle, wide] = [sma(p.close, length), atr(p, range)]; return { middle, top: both(middle, wide, (a, b) => a + b * size), bottom: both(middle, wide, (a, b) => a - b * size) }; }),
  bands({ id: 'own-error-bands', name: 'Standard error bands', shortName: 'Error bands', aliases: ['standard error', 'standard error band'], description: 'A straight line through the last candles with bands that are tight while price keeps to it, by Jon Andersen.', inputs: [LENGTH(21, 4), num('size', 'Errors', 2, 0.1, 20), int('smooth', 'Smoothing', 3, 1)] },
    (p, { length, size, smooth }) => { const { end, error } = fitOf(p.close, length); const at = (way: number) => sma(both(end, error, (a, b) => a + b * size * way), smooth); return { top: at(1), bottom: at(-1), middle: sma(end, smooth) }; }),
  bands({ id: 'own-price-channel', name: 'Price channel', shortName: 'Price channel', aliases: ['price channels', 'high low channel'], description: 'The highest and lowest price of the candles before this one. A close beyond it is a breakout.', inputs: [LENGTH(20, 1)] },
    (p, { length }) => ({ top: ago(highest(p.high, length), 1), bottom: ago(lowest(p.low, length), 1) })),
  bands({ id: 'own-average-channel', name: 'Moving average channel', shortName: 'MA channel', aliases: ['ma channel', 'moving average high low channel', 'average channel'], description: 'One average of the highs and one of the lows.', inputs: [LENGTH(20)] },
    (p, { length }) => ({ top: sma(p.high, length), bottom: sma(p.low, length) })),
  bands({ id: 'own-acceleration-bands', name: 'Acceleration bands', shortName: 'Acceleration', aliases: ['headley acceleration bands', 'price headley bands'], description: 'Bands that widen with the range of the candles, by Price Headley. Two closes outside them mark a strong move.', inputs: [LENGTH(20), num('size', 'Width', 2, 0.1, 20)] },
    (p, { length, size }) => { const wide = make(p.n, i => share(p.high[i] - p.low[i], p.high[i] + p.low[i]) * 2 * size); return { top: sma(make(p.n, i => p.high[i] * (1 + wide[i])), length), bottom: sma(make(p.n, i => p.low[i] * (1 - wide[i])), length), middle: sma(p.close, length) }; }),
  bands({ id: 'own-projection-bands', name: 'Projection bands', shortName: 'Projection bands', aliases: ['widner projection bands'], description: 'The last highs and lows moved along their own slope to today, by Mel Widner. Price never closes outside them.', inputs: [LENGTH(14, 3)] },
    (p, { length }) => {
      const along = (values: Values, isHigh: boolean) => { const { slope } = fitOf(values, length); return make(p.n, i => { if (!Number.isFinite(slope[i])) return NaN; let best = isHigh ? -Infinity : Infinity; for (let k = 0; k < length; k++) best = Math[isHigh ? 'max' : 'min'](best, values[i - k] + slope[i] * k); return best; }); };
      // Those of the candle before, so that price can leave them
      return { top: ago(along(p.high, true), 1), bottom: ago(along(p.low, false), 1) };
    }),
  bands({ id: 'own-chaos-bands', name: 'Fractal chaos bands', shortName: 'Chaos bands', aliases: ['fractal chaos', 'chaos bands', 'fractal bands'], description: 'Steps through the last fractal high and low of Bill Williams.', inputs: [int('size', 'Candles on each side', 2, 1, 100)] },
    (p, { size }) => { const steps = (values: Values, isHigh: boolean) => { let last = NaN; return pivots(values, size, size, isHigh).map((is, i) => (last = is ? values[i - size] : last)); }; return { top: steps(p.high, true), bottom: steps(p.low, false) }; }),
  bands({ id: 'own-year-range', name: '52 week high and low', shortName: '52 weeks', aliases: ['52 week high low', '52 week high', 'year high and low', 'yearly high low'], description: 'The highest and lowest price of the last 52 weeks, or of the candles there are.', inputs: [int('weeks', 'Weeks', 52, 1, 520)] },
    (p, { weeks }) => {
      const length = Math.max(2, Math.round((weeks * 7 * 86400) / p.seconds));
      const edge = (values: Values, isHigh: boolean) => {
        const queue: number[] = [];
        let head = 0;
        return values.map((v, i) => { while (queue.length > head && (isHigh ? values[queue[queue.length - 1]] <= v : values[queue[queue.length - 1]] >= v)) queue.pop(); queue.push(i); if (queue[head] <= i - length) head++; return values[queue[head]]; });
      };
      return { top: ago(edge(p.high, true), 1), bottom: ago(edge(p.low, false), 1) };
    }),

  // --- Around a middle
  swinging({ id: 'own-accelerator', name: 'Accelerator oscillator', shortName: 'AC', aliases: ['accelerator', 'acceleration deceleration', 'ac oscillator'], description: 'How fast the awesome oscillator changes, by Bill Williams. It turns before momentum does.', inputs: [] },
    p => { const ao = minus(sma(p.hl2, 5), sma(p.hl2, 34)); return minus(ao, sma(ao, 5)); }),
  swinging({ id: 'own-disparity', name: 'Disparity index', shortName: 'Disparity', aliases: ['disparity', 'bias indicator', 'distance from average', 'distance from ma'], description: 'How far price is from its average, in percent.', inputs: [LENGTH(14)] },
    (p, { length }) => both(p.close, ema(p.close, length), (a, b) => share(a - b, b) * 100)),
  swinging({ id: 'own-slope', name: 'Linear regression slope', shortName: 'Slope', aliases: ['regression slope', 'trend slope', 'lr slope'], description: 'How steep the best straight line through the last candles is, in percent for each candle.', inputs: [LENGTH(14, 3)] },
    (p, { length }) => both(fitOf(p.close, length).slope, p.close, (a, b) => share(a, b) * 100)),
  swinging({ id: 'own-pretty-good', name: 'Pretty good oscillator', shortName: 'PGO', aliases: ['pgo'], description: 'How many average ranges price is from its average, by Mark Johnson. Beyond 3 is a breakout.', inputs: [LENGTH(14)] },
    (p, { length }) => { const [mean, range] = [sma(p.close, length), ema(trueRange(p), length)]; return make(p.n, i => share(p.close[i] - mean[i], range[i])); }),
  swinging({ id: 'own-qstick', name: 'QStick', shortName: 'QStick', aliases: ['q stick'], description: 'The average of close minus open, by Tushar Chande. Above zero the buyers win most candles.', inputs: [LENGTH(8, 1)] },
    (p, { length }) => sma(minus(p.close, p.open), length)),
  swinging({ id: 'own-zero-lag-macd', name: 'Zero lag MACD', shortName: 'ZL MACD', aliases: ['macd zero lag', 'zero-lag macd'], description: 'MACD from averages without delay, so that it crosses sooner and more often.', inputs: [int('fast', 'Fast length', 12), int('slow', 'Slow length', 26), int('signal', 'Signal length', 9)] },
    (p, { fast, slow, signal }) => { const quick = (values: Values, n: number) => { const one = ema(values, n); return both(one, ema(one, n), (a, b) => 2 * a - b); }; const value = minus(quick(p.close, fast), quick(p.close, slow)); return { value, signal: quick(value, signal) }; }, { hasSignal: true }),
  swinging({ id: 'own-volume-macd', name: 'Volume weighted MACD', shortName: 'VW MACD', category: 'Volume', aliases: ['vwmacd', 'volume macd'], description: 'MACD with averages in which candles with more volume count for more, by Buff Dormeier.', inputs: [int('fast', 'Fast length', 12), int('slow', 'Slow length', 26), int('signal', 'Signal length', 9)] },
    (p, { fast, slow, signal }) => { const has = p.volume.some(v => v > 0); const mean = (n: number) => { const [a, b, plain] = [sma(make(p.n, i => p.close[i] * p.volume[i]), n), sma(p.volume, n), sma(p.close, n)]; return make(p.n, i => (has && b[i] > 0 ? a[i] / b[i] : plain[i])); }; const value = minus(mean(fast), mean(slow)); return { value, signal: ema(value, signal) }; }, { hasSignal: true }),
  swinging({ id: 'own-derivative', name: 'Derivative oscillator', shortName: 'Derivative', aliases: ['constance brown oscillator'], description: 'A smoothed RSI minus its own average, by Constance Brown.', inputs: [int('length', 'RSI length', 14), int('signal', 'Signal length', 9)] },
    (p, { length, signal }) => { const smooth = ema(ema(rsi(p.close, length), 5), 3); return minus(smooth, sma(smooth, signal)); }),
  swinging({ id: 'own-cyber-cycle', name: 'Ehlers cyber cycle', shortName: 'Cyber cycle', aliases: ['cyber cycle'], description: 'Only the swings of price, without its trend, by John Ehlers.', inputs: [int('length', 'Length', 27, 3)] },
    (p, { length }) => { const value = cyberOf(p, length); return { value, signal: ago(value, 1) }; }, { hasSignal: true }),
  swinging({ id: 'own-roofing', name: 'Ehlers roofing filter', shortName: 'Roofing filter', aliases: ['roofing filter'], description: 'Takes out the slow trend and the noise, by John Ehlers, so that the swings in between are left.', inputs: [int('slow', 'Longest swing', 48, 5), int('fast', 'Shortest swing', 10, 3)] },
    (p, { slow, fast }) => clip(smoother(highPass(p.close, slow), fast), 30)),
  swinging({ id: 'own-gravity', name: 'Centre of gravity', shortName: 'COG', aliases: ['center of gravity', 'centre of gravity oscillator', 'cog oscillator'], description: 'Where the weight of the last prices lies, by John Ehlers. It turns almost with price.', inputs: [LENGTH(10, 3)] },
    (p, { length }) => {
      const value = make(p.n, i => { if (i < length - 1) return NaN; let [a, b] = [0, 0]; for (let k = 0; k < length; k++) { a += (k + 1) * p.close[i - k]; b += p.close[i - k]; } return (length + 1) / 2 - share(a, b); });
      return { value, signal: sma(value, 3) };
    }, { hasSignal: true }),
  swinging({ id: 'own-rainbow-oscillator', name: 'Rainbow oscillator', shortName: 'Rainbow osc', aliases: ['widner rainbow oscillator'], description: 'How far price is from the ten rainbow averages, in percent of the last range.', inputs: [LENGTH(10)] },
    (p, { length }) => { const all = rainbowOf(p); const [top, bottom] = [highest(p.close, length), lowest(p.close, length)]; return make(p.n, i => share(p.close[i] - all.reduce((sum, v) => sum + v[i], 0) / 10, top[i] - bottom[i]) * 100); }),
  swinging({ id: 'own-swing-index', name: 'Swing index', shortName: 'Swing index', aliases: ['wilder swing index'], description: 'The strength of each candle against the one before, by Welles Wilder, smoothed a little.', inputs: [int('length', 'Smoothing', 3, 1)] },
    (p, { length }) => sma(swingIndex(p), length)),
  swinging({ id: 'own-accumulative-swing', name: 'Accumulative swing index', shortName: 'ASI', aliases: ['asi'], description: 'All swing indexes of Welles Wilder added up, which shows the real trend behind the candles.', inputs: [int('signal', 'Signal length', 20)] },
    (p, { signal }) => { const value = clip(since(swingIndex(p)), 14); return { value, signal: sma(value, signal) }; }, { hasSignal: true }),
  swinging({ id: 'own-intraday-intensity', name: 'Intraday intensity', shortName: 'Intensity', category: 'Volume', aliases: ['intraday intensity index', 'bostian intensity'], description: 'Whether candles with volume close near their high or their low, by David Bostian.', inputs: [LENGTH(21, 1)] },
    (p, { length }) => { const has = p.volume.some(v => v > 0); const weight = make(p.n, i => (has ? p.volume[i] : 1)); const [a, b] = [sma(make(p.n, i => share(2 * p.close[i] - p.high[i] - p.low[i], p.high[i] - p.low[i]) * weight[i]), length), sma(weight, length)]; return make(p.n, i => share(a[i], b[i]) * 100); }),
  swinging({ id: 'own-williams-ad', name: 'Williams accumulation', shortName: 'Williams AD', aliases: ['williams accumulation distribution', 'williams a/d', 'wad'], description: 'Adds up how far price closes from the true low on up days and the true high on down days, by Larry Williams. No volume.', inputs: [int('signal', 'Signal length', 20)] },
    (p, { signal }) => { const value = since(make(p.n, i => (i === 0 || p.close[i] === p.close[i - 1] ? 0 : p.close[i] > p.close[i - 1] ? p.close[i] - Math.min(p.low[i], p.close[i - 1]) : p.close[i] - Math.max(p.high[i], p.close[i - 1])))); return { value, signal: sma(value, signal) }; }, { hasSignal: true }),
  swinging({ id: 'own-trade-volume', name: 'Trade volume index', shortName: 'TVI', category: 'Volume', aliases: ['tvi'], description: 'Adds volume while price moves up and takes it off while price moves down. Small moves keep the last way.', inputs: [num('least', 'Smallest move, in ATRs', 0.2, 0, 10, 0.05), int('signal', 'Signal length', 20)] },
    (p, { least, signal }) => { const range = atr(p, 14); const has = p.volume.some(v => v > 0); let way = 0; const value = since(make(p.n, i => { const move = i === 0 ? 0 : p.close[i] - p.close[i - 1]; if (Math.abs(move) > range[i] * least) way = Math.sign(move); return way * (has ? p.volume[i] : 1); })); return { value, signal: sma(value, signal) }; }, { hasSignal: true }),
  swinging({ id: 'own-fractal-efficiency', name: 'Polarized fractal efficiency', shortName: 'PFE', aliases: ['pfe', 'fractal efficiency'], description: 'How straight price went, from -100 to 100, by Hans Hannula.', inputs: [LENGTH(10), int('smooth', 'Smoothing', 5, 1)] },
    (p, { length, smooth }) => {
      // Price in average ranges, so that it is the same on every market
      const range = atr(p, 14);
      const steps = make(p.n, i => (i === 0 ? NaN : Math.hypot(share(p.close[i] - p.close[i - 1], range[i]), 1)));
      const way = total(steps, length);
      return ema(make(p.n, i => { const move = share(p.close[i] - p.close[i - length], range[i]); return (100 * Math.sign(move) * Math.hypot(move, length)) / way[i]; }), smooth);
    }),
  {
    id: 'own-gator', name: 'Gator oscillator', shortName: 'Gator', category: 'Oscillators', overlay: false, aliases: ['gator'],
    description: 'How far apart the lines of the Williams alligator are. Two green bars say that it is eating, which is a trend.', inputs: [], levels: [level(0)], lines: [line('up', 'Jaw to teeth', UP, { style: 'histogram' }), line('down', 'Teeth to lips', UP, { style: 'histogram' })],
    events: pair('signal', 'Both sides grow while price goes up', 'Both sides grow while price goes down'),
    work: p => {
      const [jaw, teeth, lips] = [ago(rma(p.hl2, 13), 8), ago(rma(p.hl2, 8), 5), ago(rma(p.hl2, 5), 3)];
      const [up, down] = [both(jaw, teeth, (a, b) => Math.abs(a - b)), both(teeth, lips, (a, b) => -Math.abs(a - b))];
      const [upGrows, downGrows] = [up.map((v, i) => v > up[i - 1]), down.map((v, i) => v < down[i - 1])];
      const isEating = upGrows.map((is, i) => is && downGrows[i]);
      const first = (way: number) => isEating.map((is, i) => is && !isEating[i - 1] && (p.close[i] - lips[i]) * way > 0 && (lips[i] - jaw[i]) * way > 0);
      return { lines: { up, down }, colors: { up: upGrows.map(g => (g ? UP : DOWN)), down: downGrows.map(g => (g ? UP : DOWN)) }, events: { 'signal-up': first(1), 'signal-down': first(-1) } };
    },
  },
  {
    id: 'own-random-walk', name: 'Random walk index', shortName: 'RWI', category: 'Trend', overlay: false, aliases: ['rwi', 'random walk'],
    description: 'Whether price goes further than chance would take it, by Michael Poulos. Above 1 there is a trend that way.', inputs: [LENGTH(14, 3)], levels: [level(1)], lines: [line('up', 'Up trend', UP, { mirror: 'down' }), line('down', 'Down trend', DOWN, { mirror: 'up' })], events: pair('signal', 'The up trend gets stronger than the down trend', 'The down trend gets stronger than the up trend'),
    work: (p, { length }) => {
      const sums = since(trueRange(p));
      const most = (isUp: boolean) => make(p.n, i => { if (i < length) return NaN; let best = 0; for (let k = 2; k <= length; k++) { const range = (sums[i] - sums[i - k]) / k; best = Math.max(best, share(isUp ? p.high[i] - p.low[i - k] : p.high[i - k] - p.low[i], range * Math.sqrt(k))); } return best; });
      const [up, down] = [most(true), most(false)];
      return { lines: { up, down }, events: { 'signal-up': crossesUp(up, down), 'signal-down': crossesDown(up, down) } };
    },
  },

  // --- Between two ends
  ranging({ id: 'own-demarker', name: 'DeMarker', shortName: 'DeMarker', aliases: ['demarker indicator', 'dem'], description: 'Compares new highs with new lows, by Tom DeMark. It says when price went too far.', inputs: [LENGTH(14)] }, [0.3, 0.7],
    (p, { length }) => { const [up, down] = [sma(make(p.n, i => (i === 0 ? NaN : Math.max(0, p.high[i] - p.high[i - 1]))), length), sma(make(p.n, i => (i === 0 ? NaN : Math.max(0, p.low[i - 1] - p.low[i]))), length)]; return both(up, down, (a, b) => share(a, a + b, 0.5)); }),
  ranging({ id: 'own-intraday-momentum', name: 'Intraday momentum index', shortName: 'IMI', aliases: ['imi'], description: 'RSI from open to close instead of from close to close, by Tushar Chande.', inputs: [LENGTH(14)] }, [30, 70],
    (p, { length }) => { const body = minus(p.close, p.open); const [up, down] = [sma(body.map(b => Math.max(b, 0)), length), sma(body.map(b => Math.max(-b, 0)), length)]; return both(up, down, (a, b) => share(a, a + b, 0.5) * 100); }),
  ranging({ id: 'own-dynamic-momentum', name: 'Dynamic momentum index', shortName: 'DMOI', aliases: ['dynamic rsi', 'dynamic momentum'], description: 'An RSI that looks back less far while price is wild, by Tushar Chande and Stanley Kroll.', inputs: [LENGTH(14)] }, [30, 70],
    (p, { length }) => {
      const wide = stdev(p.close, 5);
      const usual = sma(wide, 10);
      const all = new Map<number, Values>();
      return make(p.n, i => { if (!Number.isFinite(usual[i])) return NaN; const n = Math.round(Math.min(30, Math.max(5, share(length * usual[i], wide[i], length)))); if (!all.has(n)) all.set(n, rsi(p.close, n)); return all.get(n)![i]; });
    }),
  ranging({ id: 'own-double-stochastic', name: 'Double smoothed stochastic', shortName: 'DSS', aliases: ['dss', 'dss bressert', 'bressert stochastic'], description: 'A stochastic of a stochastic, by Walter Bressert. It moves smoothly from one end to the other.', inputs: [LENGTH(13), int('smooth', 'Smoothing', 8)] }, [20, 80],
    (p, { length, smooth }) => { const one = ema(stoch(p.close, p.high, p.low, length), smooth); return ema(stoch(one, one, one, length), smooth); }),
  ranging({ id: 'own-psychological-line', name: 'Psychological line', shortName: 'PSY', aliases: ['psychological line indicator', 'majority rule', 'psy'], description: 'The percentage of the last candles that closed higher.', inputs: [LENGTH(12)] }, [25, 75],
    (p, { length }) => sma(make(p.n, i => (i === 0 ? NaN : p.close[i] > p.close[i - 1] ? 100 : 0)), length)),
  ranging({ id: 'own-trend-intensity', name: 'Trend intensity index', shortName: 'TII', category: 'Trend', aliases: ['tii', 'trend intensity'], description: 'How much of the last candles was above the average rather than below it, by M. H. Pee. Above 80 is a strong up trend.', inputs: [int('mean', 'Average length', 60), LENGTH(30)] }, [20, 80],
    (p, { mean, length }) => { const off = minus(p.close, sma(p.close, mean)); const [up, down] = [sma(off.map(v => (Number.isFinite(v) ? Math.max(v, 0) : NaN)), length), sma(off.map(v => (Number.isFinite(v) ? Math.max(-v, 0) : NaN)), length)]; return both(up, down, (a, b) => share(a, a + b, 0.5) * 100); }),
  ranging({ id: 'own-percent-rank', name: 'Percent rank', shortName: 'Percent rank', aliases: ['percentile rank', 'price percentile'], description: 'The percentage of the last candles that closed below this one.', inputs: [LENGTH(50)] }, [10, 90],
    (p, { length }) => make(p.n, i => { if (i < length) return NaN; let below = 0; for (let k = 1; k <= length; k++) if (p.close[i - k] < p.close[i]) below++; return (below / length) * 100; })),
  ranging({ id: 'own-volume-zone', name: 'Volume zone oscillator', shortName: 'VZO', category: 'Volume', aliases: ['vzo', 'volume zone'], description: 'The volume of up candles against all volume, by Walid Khalil.', inputs: [LENGTH(14)] }, [-40, 40],
    (p, { length }) => { const has = p.volume.some(v => v > 0); const volume = make(p.n, i => (has ? p.volume[i] : 1)); const [a, b] = [ema(make(p.n, i => (i === 0 ? NaN : Math.sign(p.close[i] - p.close[i - 1]) * volume[i])), length), ema(volume, length)]; return make(p.n, i => share(a[i], b[i]) * 100); }),
  ranging({ id: 'own-projection-oscillator', name: 'Projection oscillator', shortName: 'Projection osc', aliases: ['widner projection oscillator'], description: 'Where price is between the projection bands, by Mel Widner.', inputs: [LENGTH(14, 3), int('smooth', 'Smoothing', 3, 1)] }, [20, 80],
    (p, { length, smooth }) => {
      const [up, down] = [fitOf(p.high, length).slope, fitOf(p.low, length).slope];
      return ema(make(p.n, i => { if (!Number.isFinite(up[i])) return NaN; let [top, bottom] = [-Infinity, Infinity]; for (let k = 0; k < length; k++) { top = Math.max(top, p.high[i - k] + up[i] * k); bottom = Math.min(bottom, p.low[i - k] + down[i] * k); } return share(p.close[i] - bottom, top - bottom, 0.5) * 100; }), smooth);
    }),
  ranging({ id: 'own-relative-momentum', name: 'Relative momentum index', shortName: 'RMI', aliases: ['rmi'], description: 'RSI over several candles instead of one, by Roger Altman. It stays at an end for longer in a trend.', inputs: [LENGTH(14), int('momentum', 'Momentum length', 5, 1)] }, [30, 70],
    (p, { length, momentum }) => { const moves = moveOf(p.close, momentum); const [up, down] = [rma(moves.map(m => (Number.isFinite(m) ? Math.max(m, 0) : NaN)), length), rma(moves.map(m => (Number.isFinite(m) ? Math.max(-m, 0) : NaN)), length)]; return both(up, down, (a, b) => share(a, a + b, 0.5) * 100); }),
  ranging({ id: 'own-inertia', name: 'Inertia', shortName: 'Inertia', category: 'Trend', aliases: ['dorsey inertia', 'inertia indicator'], description: 'The relative volatility index, smoothed by a straight line, by Donald Dorsey. Above 50 the trend is up.', inputs: [int('length', 'Volatility length', 14), int('line', 'Line length', 20, 3)] }, [40, 60],
    (p, settings) => { const wide = stdev(p.close, 10); const side = (isUp: boolean) => rma(make(p.n, i => (!Number.isFinite(wide[i]) ? NaN : (isUp ? p.close[i] > p.close[i - 1] : p.close[i] < p.close[i - 1]) ? wide[i] : 0)), settings.length); return linreg(both(side(true), side(false), (a, b) => share(a, a + b, 0.5) * 100), settings.line); }),

  // --- How much is going on
  gauge({ id: 'own-chaikin-volatility', name: 'Chaikin volatility', shortName: 'Chaikin volatility', category: 'Volatility', aliases: ['chaikins volatility'], description: 'How fast the range of the candles grows or shrinks, by Marc Chaikin.', inputs: [LENGTH(10), int('change', 'Change over', 10, 1)] },
    (p, { length, change }) => { const range = ema(minus(p.high, p.low), length); return both(range, ago(range, change), (a, b) => share(a - b, b) * 100); }),
  gauge({ id: 'own-vertical-horizontal', name: 'Vertical horizontal filter', shortName: 'VHF', category: 'Trend', aliases: ['vhf'], description: 'Says whether price trends or goes sideways, by Adam White. High is a trend.', inputs: [LENGTH(28)] },
    (p, { length }) => { const [top, bottom, way] = [highest(p.close, length), lowest(p.close, length), total(moveOf(p.close).map(Math.abs), length)]; return make(p.n, i => share(top[i] - bottom[i], way[i])); }),
  gauge({ id: 'own-ravi', name: 'Range action verification index', shortName: 'RAVI', category: 'Trend', aliases: ['ravi'], description: 'How far a short and a long average are apart, by Tushar Chande. Below 3 percent there is no trend on daily candles.', inputs: [int('fast', 'Fast length', 7), int('slow', 'Slow length', 65)] },
    (p, { fast, slow }) => both(sma(p.close, fast), sma(p.close, slow), (a, b) => share(Math.abs(a - b), b) * 100)),
  gauge({ id: 'own-r-squared', name: 'R-squared', shortName: 'R²', category: 'Trend', aliases: ['r squared', 'trend quality'], description: 'How well a straight line fits the last candles, from 0 to 1. High is a clean trend.', inputs: [LENGTH(14, 3)] },
    (p, { length }) => fitOf(p.close, length).fit),
  gauge({ id: 'own-gopalakrishnan', name: 'Gopalakrishnan range index', shortName: 'GAPO', category: 'Volatility', aliases: ['gapo', 'gopalakrishnan'], description: 'The size of the range on a scale that wild markets do not break, by Jayanthi Gopalakrishnan.', inputs: [LENGTH(5)] },
    (p, { length }) => both(highest(p.high, length), lowest(p.low, length), (a, b) => (a > b ? Math.log(a - b) / Math.log(length) : 0))),
  gauge({ id: 'own-market-facilitation', name: 'Market facilitation index', shortName: 'BW MFI', category: 'Volume', aliases: ['bw mfi', 'market facilitation', 'bill williams mfi'], description: 'How far price moves for each unit of volume, by Bill Williams.', inputs: [int('smooth', 'Smoothing', 3, 1)] },
    (p, { smooth }) => sma(make(p.n, i => (p.volume[i] > 0 ? ((p.high[i] - p.low[i]) / p.volume[i]) * 1e6 : 0)), smooth)),
  gauge({ id: 'own-thermometer', name: 'Elder market thermometer', shortName: 'Thermometer', category: 'Volatility', aliases: ['elder thermometer', 'market thermometer'], description: 'How far each candle reaches outside the one before, by Alexander Elder. Hot markets are for taking profit.', inputs: [int('smooth', 'Smoothing', 3, 1)] },
    (p, { smooth }) => sma(make(p.n, i => (i === 0 ? NaN : Math.max(0, p.high[i] - p.high[i - 1], p.low[i - 1] - p.low[i]))), smooth)),
  gauge({ id: 'own-range-volatility', name: 'Volatility from open, high, low and close', shortName: 'OHLC volatility', category: 'Volatility', aliases: ['garman klass', 'volatility ohlc', 'ohlc volatility', 'parkinson volatility'], description: 'Volatility from the whole candle and not only its close, after Garman and Klass, in percent for each candle.', inputs: [LENGTH(20)] },
    (p, { length }) => sma(make(p.n, i => Math.max(0, 0.5 * Math.log(p.high[i] / p.low[i]) ** 2 - (2 * Math.LN2 - 1) * Math.log(p.close[i] / p.open[i]) ** 2)), length).map(v => Math.sqrt(Math.max(0, v)) * 100)),
  gauge({ id: 'own-normalized-range', name: 'Normalized average true range', shortName: 'NATR', category: 'Volatility', aliases: ['natr', 'normalized atr', 'atr percent', 'atrp'], description: 'The average true range in percent of price, so that markets can be compared.', inputs: [LENGTH(14)] },
    (p, { length }) => both(atr(p, length), p.close, (a, b) => share(a, b) * 100)),
  gauge({ id: 'own-volume-change', name: 'Volume rate of change', shortName: 'VROC', category: 'Volume', aliases: ['vroc', 'volume roc'], description: 'How much more or less is traded than some candles ago, in percent.', inputs: [LENGTH(14, 1)] },
    (p, { length }) => { const smooth = sma(p.volume, 3); return both(smooth, ago(smooth, length), (a, b) => share(a - b, b) * 100); }),
  {
    id: 'own-narrow-range', name: 'Narrowest candle breakout', shortName: 'NR7', category: 'Volatility', overlay: true, aliases: ['nr7', 'nr4', 'narrow range', 'narrow range 7', 'toby crabel'],
    description: 'The smallest candle of the last seven often comes before a large move, as Toby Crabel found. Marks the close outside it.', inputs: [int('length', 'Smallest of this many candles', 7, 2, 100), int('wait', 'Candles to wait for the break', 5, 1, 100)],
    lines: [line('top', 'High of the small candle', DOWN, { style: 'steplinebr', lineWidth: 1, mirror: 'bottom' }), line('bottom', 'Low of the small candle', UP, { style: 'steplinebr', lineWidth: 1, mirror: 'top' })], events: pair('signal', 'Price closes above the small candle', 'Price closes below the small candle', 'NR7'),
    work: (p, { length, wait }) => {
      const size = minus(p.high, p.low);
      const least = lowest(size, length);
      const lines = { top: empty(p.n), bottom: empty(p.n) };
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      let at = -1;
      for (let i = 0; i < p.n; i++) {
        if (at >= 0) {
          const way = p.close[i] > p.high[at] ? 1 : p.close[i] < p.low[at] ? -1 : 0;
          if (way !== 0) events[way > 0 ? 'signal-up' : 'signal-down'][i] = true;
          if (way !== 0 || i - at >= wait) at = -1;
        }
        if (size[i] === least[i]) at = i;
        if (at >= 0) [lines.top[i], lines.bottom[i]] = [p.high[at], p.low[at]];
      }
      return { lines, events };
    },
  },
  {
    id: 'own-impulse-moves', name: 'Impulse moves and pullbacks', shortName: 'Impulse', category: 'Trend', overlay: true, aliases: ['impulse moves', 'impulse pip', 'impulse pips', 'impulse indicator', 'impulse and correction', 'impulse pullback'],
    description: 'Finds fast, straight moves and writes their size in percent. The signal is the end of the pullback, back in the way of the move.',
    inputs: [int('length', 'Most candles in a move', 10, 2, 200), num('size', 'Smallest move, in ATRs', 3.5, 0.5, 50), num('least', 'Smallest pullback, as a part of the move', 0.25, 0, 0.9, 0.05), num('most', 'Deepest pullback, as a part of the move', 0.65, 0.1, 1, 0.05), int('wait', 'Candles to wait for the signal', 40, 2, 500)],
    lines: [line('stop', 'End of the pullback, for the stop', GREY, { style: 'steplinebr', lineWidth: 1 }), line('goal', 'End of the move, the first target', AMBER, { style: 'steplinebr', lineWidth: 1 })], events: [...pair('signal', 'The pullback of an up move ends', 'The pullback of a down move ends', 'Impulse'), ...pair('move', 'An up impulse is found', 'A down impulse is found')],
    work: (p, { length, size, least, most, wait }) => {
      const range = atr(p, 14);
      const fast = wma(p.close, 5);
      const lines = { stop: empty(p.n), goal: empty(p.n) };
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n), 'move-up': never(p.n), 'move-down': never(p.n) };
      const strokes: LineDrawingData[] = [];
      const boxes: NonNullable<ReturnType<Own['work']>['boxes']> = [];
      interface Move { way: number; from: number; to: number; start: number; end: number; back: number }
      let move: Move | null = null;
      // A next move starts after this one, so that none is counted twice
      let free = 0;
      const draw = (m: Move) => {
        free = m.to;
        const color = m.way > 0 ? UP : DOWN;
        strokes.push({ time1: p.time[m.from], price1: m.start, time2: p.time[m.to], price2: m.end, color, width: 2, style: 'solid' });
        boxes.push({ time1: p.time[m.from], time2: p.time[m.to], price1: Math.max(m.start, m.end), price2: Math.min(m.start, m.end), bgColor: `${color}12`, borderColor: `${color}00`, borderWidth: 0, text: `${m.way > 0 ? '+' : ''}${((m.end / m.start - 1) * 100).toFixed(2)}%`, textColor: color, textSize: 'small', textHAlign: 'left', textVAlign: m.way > 0 ? 'top' : 'bottom' });
      };
      for (let i = length; i < p.n; i++) {
        if (move) {
          const [near, back]: [number, number] = move.way > 0 ? [p.high[i], p.low[i]] : [p.low[i], p.high[i]];
          const whole = Math.abs(move.end - move.start);
          if ((near - move.end) * move.way > 0) [move.end, move.to, move.back] = [near, i, back];
          else move.back = move.way > 0 ? Math.min(move.back, back) : Math.max(move.back, back);
          const deep = Math.abs(move.end - move.back) / whole;
          if (deep > most || i - move.to > wait) { draw(move); move = null; }
          else if (deep >= least && i > move.to && (p.close[i] - fast[i]) * move.way > 0 && (p.close[i] - p.open[i]) * move.way > 0) {
            events[move.way > 0 ? 'signal-up' : 'signal-down'][i] = true;
            [lines.stop[i], lines.goal[i]] = [move.back, move.end];
            draw(move);
            move = null;
            continue;
          }
          if (move) { [lines.stop[i], lines.goal[i]] = [move.back, move.end]; continue; }
        }
        for (const way of [1, -1]) {
          const edge = way > 0 ? p.low : p.high;
          let from = i;
          for (let k = i - 1; k > i - length && k >= free; k--) if ((edge[k] - edge[from]) * way < 0) from = k;
          const end = way > 0 ? p.high[i] : p.low[i];
          const far = Math.abs(end - edge[from]);
          if (from === i || !(far >= range[i] * size) || (p.close[i] - edge[from]) * way < far * 0.7) continue;
          move = { way, from, to: i, start: edge[from], end, back: way > 0 ? p.low[i] : p.high[i] };
          events[way > 0 ? 'move-up' : 'move-down'][i] = true;
          break;
        }
      }
      if (move) draw(move);
      return { lines, events, strokes: strokes.slice(-30), boxes: boxes.slice(-30) };
    },
  },
];
