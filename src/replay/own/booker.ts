import { AMBER, both, crossesDown, crossesUp, DOWN, ema, empty, GREY, highest, int, level, line, lowest, make, minus, never, num, Own, pick, Prices, rma, rsi, sma, stoch, trueRange, UP, VIOLET, BLUE } from './kit';
import { periodsOf, dayOf, monthOf, weekOf } from './levels';
import { pair } from './structure';

/** What TradingView has built in and the app did not: the methods that Rob Booker teaches, the performance and the power law */
const STEP = { style: 'steplinebr', lineWidth: 1 } as const;

/** How strong the trend is, whichever way it goes */
const strengthOf = (p: Prices, length: number) => {
  const range = rma(trueRange(p), length);
  const moved = (isUp: boolean) => rma(make(p.n, i => {
    if (i === 0) return NaN;
    const [up, down] = [p.high[i] - p.high[i - 1], p.low[i - 1] - p.low[i]];
    return isUp ? (up > down && up > 0 ? up : 0) : down > up && down > 0 ? down : 0;
  }), length).map((v, i) => (range[i] > 0 ? (v / range[i]) * 100 : v * 0));
  return rma(both(moved(true), moved(false), (up, down) => (up + down > 0 ? (Math.abs(up - down) / (up + down)) * 100 : (up + down) * 0)), length);
};

/** The middle of each period, and those that price never came to while it lasted. They stay until it does. */
const pivotsOf = (p: Prices, keyOf: (seconds: number) => number) => {
  const { high, low, close } = periodsOf(p, keyOf);
  const pivot = make(p.n, i => (high[i] + low[i] + close[i]) / 3);
  const lines = { pivot, above: empty(p.n), below: empty(p.n) };
  const events = { 'signal-up': never(p.n), 'signal-down': never(p.n), 'missed-up': never(p.n), 'missed-down': never(p.n) };
  let missed: number[] = [];
  let isTouched = true;
  for (let i = 1; i < p.n; i++) {
    const isNew = keyOf(p.time[i]) !== keyOf(p.time[i - 1]);
    if (isNew) { if (!isTouched && Number.isFinite(pivot[i - 1])) missed = [...missed, pivot[i - 1]].slice(-50); isTouched = false; }
    if (p.low[i] <= pivot[i] && p.high[i] >= pivot[i]) isTouched = true;
    missed = missed.filter(price => {
      // A gap over it counts as well
      const [from, to] = [Math.min(p.low[i], p.close[i - 1]), Math.max(p.high[i], p.close[i - 1])];
      if (price < from || price > to) return true;
      events[price <= p.close[i - 1] ? 'missed-up' : 'missed-down'][i] = true;
      return false;
    });
    lines.above[i] = Math.min(...missed.filter(price => price > p.close[i]), Infinity);
    lines.below[i] = Math.max(...missed.filter(price => price <= p.close[i]), -Infinity);
    if (!Number.isFinite(lines.above[i])) lines.above[i] = NaN;
    if (!Number.isFinite(lines.below[i])) lines.below[i] = NaN;
    if (!isNew) { events['signal-up'][i] = p.close[i] > pivot[i] && p.close[i - 1] <= pivot[i]; events['signal-down'][i] = p.close[i] < pivot[i] && p.close[i - 1] >= pivot[i]; }
  }
  return { lines, events };
};
const PIVOT_LINES = [line('pivot', 'Pivot', AMBER, { style: 'steplinebr' }), line('above', 'Nearest missed pivot above', DOWN, { ...STEP, mirror: 'below' }), line('below', 'Nearest missed pivot below', UP, { ...STEP, mirror: 'above' })];
const PIVOT_EVENTS = [...pair('signal', 'Price closes above the pivot', 'Price closes below the pivot'), ...pair('missed', 'Price falls to a missed pivot', 'Price rises to a missed pivot', 'Missed')];

const DAY = 86400;
const GENESIS = Date.UTC(2009, 0, 3) / 1000;
const [SIZE, POWER] = [1.0117e-17, 5.82];

export const BOOKER: Own[] = [
  {
    id: 'own-knoxville', name: 'Knoxville divergence', shortName: 'Knoxville', category: 'Momentum', overlay: true, aliases: ['rob booker knoxville divergence', 'knoxville', 'kd divergence', 'rob booker'],
    description: 'Price makes a new low while momentum does not, and RSI was oversold on the way. Taught by Rob Booker. The other way around for highs.',
    inputs: [int('bars', 'Candles to look back', 50, 5, 500), int('momentum', 'Momentum length', 20, 1), int('length', 'RSI length', 21, 2), num('low', 'Oversold below', 30, 1, 50, 1), num('high', 'Overbought above', 70, 50, 99, 1)],
    lines: [], events: pair('signal', 'Bullish Knoxville divergence', 'Bearish Knoxville divergence', 'Knoxville'),
    work: (p, { bars, momentum, length, low, high }) => {
      const push = make(p.n, i => p.close[i] - (p.close[i - momentum] ?? NaN));
      const strength = rsi(p.close, length);
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      const strokes: NonNullable<ReturnType<Own['work']>['strokes']> = [];
      ([1, -1] as const).forEach(way => {
        const edge = way > 0 ? p.low : p.high;
        let last = -Infinity;
        for (let i = momentum + 5; i < p.n; i++) {
          // One for each move
          if (i - last < 5) continue;
          let at = -1;
          let isStretched = false;
          for (let k = i - 1; k >= Math.max(momentum, i - bars); k--) {
            if ((edge[k] - edge[i]) * way <= 0) break; // not the end of the move any more
            if (way > 0 ? strength[k] < low : strength[k] > high) isStretched = true;
            if (i - k >= 4 && (push[i] - push[k]) * way > 0 && push[k] * way < 0 && (edge[k - 1] - edge[k]) * way >= 0 && (edge[k + 1] - edge[k]) * way >= 0) { at = k; if (isStretched) break; }
          }
          if (at < 0 || !isStretched) continue;
          last = i;
          events[way > 0 ? 'signal-up' : 'signal-down'][i] = true;
          strokes.push({ time1: p.time[at], price1: edge[at], time2: p.time[i], price2: edge[i], color: way > 0 ? UP : DOWN, width: 2, style: 'solid' });
        }
      });
      return { events, strokes: strokes.slice(-40) };
    },
  },
  {
    id: 'own-adx-breakout', name: 'ADX range breakout', shortName: 'ADX breakout', category: 'Channels & Bands', overlay: true, aliases: ['rob booker adx breakout', 'adx breakout', 'adx box'],
    description: 'The break of a box of the last candles, only while ADX says that there is no trend yet. Taught by Rob Booker.',
    inputs: [int('box', 'Candles in the box', 20, 2), int('length', 'ADX length', 14, 2), num('most', 'ADX must be below', 18, 1, 100, 1)],
    lines: [line('top', 'Top of the box', DOWN, { ...STEP, mirror: 'bottom' }), line('bottom', 'Bottom of the box', UP, { ...STEP, mirror: 'top' })], events: pair('signal', 'Price closes above the box while ADX is low', 'Price closes below the box while ADX is low', 'ADX'),
    work: (p, { box, length, most }) => {
      const strength = strengthOf(p, length);
      const [high, low] = [highest(p.high, box), lowest(p.low, box)];
      const [top, bottom] = [make(p.n, i => high[i - 1] ?? NaN), make(p.n, i => low[i - 1] ?? NaN)];
      const isQuiet = make(p.n, i => strength[i - 1] < most);
      return {
        lines: { top: top.map((v, i) => (isQuiet[i] ? v : NaN)), bottom: bottom.map((v, i) => (isQuiet[i] ? v : NaN)) },
        events: { 'signal-up': make(p.n, i => isQuiet[i] && p.close[i] > top[i]), 'signal-down': make(p.n, i => isQuiet[i] && p.close[i] < bottom[i]) },
      };
    },
  },
  {
    id: 'own-booker-reversal', name: 'MACD and stochastic reversal', shortName: 'Reversal tabs', category: 'Momentum', overlay: true, aliases: ['rob booker reversal', 'rob booker reversal tabs', 'reversal tabs'],
    description: 'MACD crosses zero while the stochastic is still at the other end, which marks an early turn. Taught by Rob Booker.',
    inputs: [int('fast', 'Fast length', 12), int('slow', 'Slow length', 26), int('length', 'Stochastic length', 70), int('smooth', 'Smoothing', 10), num('high', 'Overbought above', 70, 50, 99, 1), num('low', 'Oversold below', 30, 1, 50, 1)],
    lines: [], events: pair('signal', 'MACD crosses above zero while oversold', 'MACD crosses below zero while overbought', 'Reversal'),
    work: (p, { fast, slow, length, smooth, high, low }) => {
      const macd = minus(ema(p.close, fast), ema(p.close, slow));
      const place = sma(stoch(p.close, p.high, p.low, length), smooth);
      return { events: { 'signal-up': crossesUp(macd, 0).map((is, i) => is && place[i] < low), 'signal-down': crossesDown(macd, 0).map((is, i) => is && place[i] > high) } };
    },
  },
  {
    id: 'own-missed-pivots', name: 'Missed pivot points', shortName: 'Missed pivots', category: 'Trend', overlay: true, aliases: ['rob booker missed pivot points', 'missed pivots', 'untouched pivots'],
    description: 'The pivot of each day, week or month, and those that price never came to. Rob Booker uses them as targets.',
    inputs: [pick('period', 'Period', ['Day', 'Week', 'Month'])], lines: PIVOT_LINES, events: PIVOT_EVENTS,
    work: (p, { period }) => pivotsOf(p, period === 'Month' ? monthOf : period === 'Week' || p.seconds >= DAY ? weekOf : dayOf),
  },
  {
    id: 'own-intraday-pivots', name: 'Intraday pivot points', shortName: 'Intraday pivots', category: 'Trend', overlay: true, aliases: ['rob booker intraday pivot points', 'intraday pivots', '4 hour pivots'],
    description: 'The pivot of every 1, 4 or 8 hours, and those that price never came to. For candles that are shorter than that.',
    inputs: [pick('hours', 'Hours', ['1', '4', '8'], '4')], lines: PIVOT_LINES, events: PIVOT_EVENTS,
    work: (p, { hours }) => (p.seconds >= Number(hours) * 3600 ? { lines: {} } : pivotsOf(p, seconds => Math.floor(seconds / (Number(hours) * 3600)))),
  },
  {
    id: 'own-performance', name: 'Performance', shortName: 'Performance', category: 'Momentum', overlay: false, aliases: ['performance indicator', 'percent change over time', 'price performance'],
    description: 'How much price has gone up or down over a day, a week, a month, three months and a year, in percent.',
    inputs: [], levels: [level(0)], lines: [line('day', 'Day', GREY, { lineWidth: 1 }), line('week', 'Week', BLUE), line('month', 'Month', AMBER), line('quarter', '3 months', VIOLET), line('year', 'Year', UP)],
    events: [...pair('signal', 'Performance over a week turns positive', 'Performance over a week turns negative'), ...pair('month', 'Performance over a month turns positive', 'Performance over a month turns negative')],
    work: p => {
      const since = (days: number) => {
        let k = -1;
        return make(p.n, i => {
          while (k + 1 < i && p.time[k + 1] <= p.time[i] - days * DAY) k++;
          return k < 0 ? NaN : (p.close[i] / p.close[k] - 1) * 100;
        });
      };
      const lines = { day: since(1), week: since(7), month: since(30), quarter: since(91), year: since(365) };
      return { lines, events: { 'signal-up': crossesUp(lines.week, 0), 'signal-down': crossesDown(lines.week, 0), 'month-up': crossesUp(lines.month, 0), 'month-down': crossesDown(lines.month, 0) } };
    },
  },
  {
    id: 'own-power-law', name: 'Power law model', shortName: 'Power law', category: 'Trend', overlay: true, aliases: ['bitcoin power law', 'power-law model', 'power law corridor', 'btc power law'],
    description: 'The price that Bitcoin would have if it grew with a fixed power of its age. On other markets it is fitted to the candles so far. A model, not a promise.',
    inputs: [pick('source', 'Numbers', ['Automatic', 'Published for Bitcoin', 'Fitted to the candles']), num('low', 'Lower line, as a part of the model', 0.42, 0.01, 1, 0.01)],
    lines: [line('model', 'Model', AMBER), line('top', 'Upper line', DOWN, { lineWidth: 1, mirror: 'bottom' }), line('bottom', 'Lower line', UP, { lineWidth: 1, mirror: 'top' })], events: [...pair('signal', 'Price comes back above the lower line', 'Price comes back below the upper line', 'Power law'), ...pair('model', 'Price closes above the model', 'Price closes below the model')],
    work: (p, { source, low }) => {
      const age = p.time.map(t => (t > GENESIS + DAY ? (t - GENESIS) / DAY : NaN));
      const published = age.map(days => SIZE * days ** POWER);
      const isBitcoin = source === 'Automatic' ? Math.abs(Math.log(p.close[0] / published[0])) < Math.log(8) : source !== 'Fitted to the candles';
      const lines = { model: empty(p.n), top: empty(p.n), bottom: empty(p.n) };
      if (isBitcoin) for (let i = 0; i < p.n; i++) [lines.model[i], lines.top[i], lines.bottom[i]] = [published[i], published[i] / low, published[i] * low];
      else {
        // The straight line that fits the logarithms best, with each candle added once it is there
        let [count, x, y, xx, xy, yy] = [0, 0, 0, 0, 0, 0];
        const start = Math.log(age[0]);
        for (let i = 0; i < p.n; i++) {
          const [a, b] = [Math.log(age[i]) - start, Math.log(p.close[i])];
          if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
          [count, x, y, xx, xy, yy] = [count + 1, x + a, y + b, xx + a * a, xy + a * b, yy + b * b];
          const spread = xx - (x * x) / count;
          if (count < 100 || spread <= 0) continue;
          const slope = (xy - (x * y) / count) / spread;
          const off = Math.sqrt(Math.max(0, yy - (y * y) / count - slope * slope * spread) / count) * 2;
          const middle = (y - slope * x) / count + slope * a;
          [lines.model[i], lines.top[i], lines.bottom[i]] = [Math.exp(middle), Math.exp(middle + off), Math.exp(middle - off)];
        }
      }
      return { lines, events: { 'signal-up': crossesUp(p.close, lines.bottom), 'signal-down': crossesDown(p.close, lines.top), 'model-up': crossesUp(p.close, lines.model), 'model-down': crossesDown(p.close, lines.model) } };
    },
  },
];
