import {
  ago, AMBER, atr, BLUE, both, crossesDown, crossesUp, DOWN, ema, empty, fill, GREY, highest, hma, int, line, lowest, make, minus, num, Own, pick, Prices, rsi, SIGNALS, smoother, sma, stdev, stoch, trueRange, turns, UP, VIOLET, wayColors, wma,
} from './kit';

const [UP_FILL, DOWN_FILL] = [`${UP}30`, `${DOWN}30`];
/** The way that two lines are in: up while the first is on top */
const order = (a: number[], b: number[]) => both(a, b, (x, y) => (Number.isFinite(x) && Number.isFinite(y) ? (x >= y ? 1 : -1) : 0));
const held = (way: number[]) => { let last = 0; return way.map(w => (last = w || last)); };
/** A stop that follows price at a distance and only moves the way of the trend */
const trailing = (p: Prices, distance: number[]): number[] => {
  const out = empty(p.n);
  for (let i = 1; i < p.n; i++) {
    if (!Number.isFinite(distance[i])) continue;
    const [now, was, before] = [p.close[i], p.close[i - 1], out[i - 1]];
    if (!Number.isFinite(before)) out[i] = now - distance[i];
    else if (now > before && was > before) out[i] = Math.max(before, now - distance[i]);
    else if (now < before && was < before) out[i] = Math.min(before, now + distance[i]);
    else out[i] = now > before ? now - distance[i] : now + distance[i];
  }
  return out;
};

const GUPPY_FAST = [3, 5, 8, 10, 12, 15];
const GUPPY_SLOW = [30, 35, 40, 45, 50, 60];

export const TREND: Own[] = [
  {
    id: 'own-atr-trail', name: 'ATR trail signals', shortName: 'ATR trail', category: 'Trend', overlay: true, aliases: ['ut bot', 'ut bot alerts', 'ut bot alert'],
    description: 'A trailing stop with a buy or sell each time price crosses it. The method behind UT Bot.',
    inputs: [num('distance', 'Distance in ATRs', 1, 0.1, 20), int('length', 'ATR length', 10)],
    lines: [line('trail', 'Trail', BLUE)], events: SIGNALS,
    work: (p, { distance, length }) => {
      const trail = trailing(p, atr(p, length).map(a => a * distance));
      return { lines: { trail }, colors: { trail: wayColors(order(p.close, trail)) }, events: { 'signal-up': crossesUp(p.close, trail), 'signal-down': crossesDown(p.close, trail) } };
    },
  },
  {
    id: 'own-ssl', name: 'SSL channel', shortName: 'SSL', category: 'Channels & Bands', overlay: true, aliases: ['ssl'],
    description: 'Averages of the highs and the lows that change places when the trend turns. A forex forum favourite.',
    inputs: [int('length', 'Length', 10)], lines: [line('up', 'SSL up', UP, { mirror: 'down' }), line('down', 'SSL down', DOWN, { mirror: 'up' })], events: SIGNALS, fills: [fill('up', 'down', UP_FILL)],
    work: (p, { length }) => {
      const [top, bottom] = [sma(p.high, length), sma(p.low, length)];
      const way = held(make(p.n, i => (p.close[i] > top[i] ? 1 : p.close[i] < bottom[i] ? -1 : 0)));
      return {
        lines: { up: way.map((w, i) => (w < 0 ? bottom[i] : top[i])), down: way.map((w, i) => (w < 0 ? top[i] : bottom[i])) }, events: turns(way),
        fills: { 'up-down': way.map(w => (w > 0 ? UP_FILL : w < 0 ? DOWN_FILL : 'transparent')) },
      };
    },
  },
  {
    id: 'own-hull-suite', name: 'Hull trend band', shortName: 'Hull band', category: 'Moving Averages', overlay: true, aliases: ['hull suite'],
    description: 'A fast, smooth average with its own shadow: green while it climbs and red while it falls.',
    inputs: [int('length', 'Length', 55, 4), pick('kind', 'Kind', ['Hull', 'Exponential Hull', 'Triple Hull'])],
    lines: [line('hull', 'Hull', BLUE), line('shadow', 'Shadow', GREY, { lineWidth: 1 })], events: SIGNALS, fills: [fill('hull', 'shadow', UP_FILL)],
    work: (p, { length, kind }) => {
      const half = Math.max(1, Math.floor(length / 2));
      const hull = kind === 'Exponential Hull' ? ema(minus(ema(p.close, half).map(v => v * 2), ema(p.close, length)), Math.max(1, Math.round(Math.sqrt(length))))
        : kind === 'Triple Hull' ? (() => { const n = half; const [a, b, c] = [Math.max(1, Math.round(n / 3)), Math.max(1, Math.round(n / 2)), n].map(l => wma(p.close, l)); return wma(a.map((v, i) => v * 3 - b[i] - c[i]), n); })()
          : hma(p.close, length);
      const shadow = ago(hull, 2);
      const way = order(hull, shadow);
      return { lines: { hull, shadow }, colors: { hull: wayColors(way), shadow: wayColors(way) }, events: turns(way), fills: { 'hull-shadow': way.map(w => (w > 0 ? UP_FILL : DOWN_FILL)) } };
    },
  },
  {
    id: 'own-range-filter', name: 'Range filter', shortName: 'Range filter', category: 'Trend', overlay: true,
    description: 'Ignores moves smaller than the usual range, so it stays flat in quiet markets.',
    inputs: [int('length', 'Length', 100), num('size', 'Range size', 3, 0.1, 20)],
    lines: [line('filter', 'Filter', BLUE), line('top', 'Upper', GREY, { lineWidth: 1, mirror: 'bottom' }), line('bottom', 'Lower', GREY, { lineWidth: 1, mirror: 'top' })], events: SIGNALS, fills: [fill('top', 'bottom', `${BLUE}14`)],
    work: (p, { length, size }) => {
      const range = ema(ema(make(p.n, i => (i === 0 ? NaN : Math.abs(p.close[i] - p.close[i - 1]))), length), length * 2 - 1).map(r => r * size);
      const filter = empty(p.n);
      const way = Array<number>(p.n).fill(0);
      for (let i = 1; i < p.n; i++) {
        if (!Number.isFinite(range[i])) continue;
        const before = Number.isFinite(filter[i - 1]) ? filter[i - 1] : p.close[i];
        filter[i] = p.close[i] > before ? Math.max(before, p.close[i] - range[i]) : Math.min(before, p.close[i] + range[i]);
        way[i] = filter[i] > before ? 1 : filter[i] < before ? -1 : way[i - 1];
      }
      return { lines: { filter, top: both(filter, range, (f, r) => f + r), bottom: minus(filter, range) }, colors: { filter: wayColors(way) }, events: turns(way) };
    },
  },
  {
    id: 'own-half-trend', name: 'Half trend', shortName: 'Half trend', category: 'Trend', overlay: true, aliases: ['halftrend'],
    description: 'A stepped trend line that only turns after price leaves the last highs or lows behind.',
    inputs: [int('amplitude', 'Amplitude', 2)], lines: [line('trend', 'Trend', BLUE)], events: SIGNALS,
    work: (p, { amplitude }) => {
      const [top, bottom] = [highest(p.high, amplitude), lowest(p.low, amplitude)];
      const [highs, lows] = [sma(p.high, amplitude), sma(p.low, amplitude)];
      const trend = empty(p.n);
      const way = Array<number>(p.n).fill(0);
      let [isUp, floor, roof] = [true, -Infinity, Infinity];
      for (let i = amplitude; i < p.n; i++) {
        const wasUp = isUp;
        if (isUp) {
          floor = Math.max(floor, bottom[i]);
          if (highs[i] < floor && p.close[i] < p.low[i - 1]) { isUp = false; roof = top[i]; }
        } else {
          roof = Math.min(roof, top[i]);
          if (lows[i] > roof && p.close[i] > p.high[i - 1]) { isUp = true; floor = bottom[i]; }
        }
        const before = trend[i - 1];
        trend[i] = isUp !== wasUp || !Number.isFinite(before) ? (Number.isFinite(before) ? before : isUp ? floor : roof) : isUp ? Math.max(before, floor) : Math.min(before, roof);
        way[i] = isUp ? 1 : -1;
      }
      return { lines: { trend }, colors: { trend: wayColors(way) }, events: turns(way) };
    },
  },
  {
    id: 'own-t3', name: 'Tillson T3', shortName: 'T3', category: 'Moving Averages', overlay: true, aliases: ['t3 moving average'],
    description: 'A very smooth moving average with little delay, by Tim Tillson.',
    inputs: [int('length', 'Length', 8), num('factor', 'Volume factor', 0.7, 0, 1, 0.05)], lines: [line('t3', 'T3', VIOLET)],
    work: (p, { length, factor: f }) => {
      const e = [p.close];
      for (let k = 0; k < 6; k++) e.push(ema(e[k], length));
      const [a, b, c, d] = [-(f ** 3), 3 * f * f + 3 * f ** 3, -6 * f * f - 3 * f - 3 * f ** 3, 1 + 3 * f + f ** 3 + 3 * f * f];
      const t3 = make(p.n, i => a * e[6][i] + b * e[5][i] + c * e[4][i] + d * e[3][i]);
      return { lines: { t3 }, colors: { t3: t3.map((v, i) => (v >= t3[i - 1] ? UP : DOWN)) } };
    },
  },
  {
    id: 'own-zero-lag', name: 'Zero lag trend', shortName: 'Zero lag', category: 'Trend', overlay: true, aliases: ['zlema', 'zero lag ema'],
    description: 'An EMA with its delay taken out, and a band that price has to close beyond to turn the trend.',
    inputs: [int('length', 'Length', 70, 2), num('size', 'Band size', 1.2, 0.1, 10)],
    lines: [line('basis', 'Basis', BLUE), line('top', 'Upper', GREY, { lineWidth: 1, mirror: 'bottom' }), line('bottom', 'Lower', GREY, { lineWidth: 1, mirror: 'top' })], events: SIGNALS,
    work: (p, { length, size }) => {
      const late = ago(p.close, Math.floor((length - 1) / 2));
      const basis = ema(p.close.map((c, i) => 2 * c - late[i]), length);
      const room = highest(atr(p, length), length * 3).map(a => a * size);
      const [top, bottom] = [both(basis, room, (b, r) => b + r), minus(basis, room)];
      const way = held(make(p.n, i => (p.close[i] > top[i] ? 1 : p.close[i] < bottom[i] ? -1 : 0)));
      return { lines: { basis, top, bottom }, colors: { basis: wayColors(way) }, events: turns(way) };
    },
  },
  {
    id: 'own-gaussian', name: 'Gaussian channel', shortName: 'Gaussian', category: 'Channels & Bands', overlay: true,
    description: 'A channel around a Gaussian filter, popular for riding long trends on daily charts.',
    inputs: [int('length', 'Length', 144, 5), int('poles', 'Poles', 4, 1, 9), num('size', 'Band size', 1.414, 0.1, 10)],
    lines: [line('middle', 'Middle', BLUE), line('top', 'Upper', GREY, { mirror: 'bottom', lineWidth: 1 }), line('bottom', 'Lower', GREY, { mirror: 'top', lineWidth: 1 })], events: SIGNALS, fills: [fill('top', 'bottom', `${BLUE}18`)],
    work: (p, { length, poles, size }) => {
      const beta = (1 - Math.cos((2 * Math.PI) / length)) / (2 ** (1 / poles) - 1);
      const share = -beta + Math.sqrt(beta * beta + 2 * beta);
      const filter = (values: number[]) => Array.from({ length: poles }).reduce<number[]>(v => { let last = v[0]; return v.map(x => (last += (x - last) * share)); }, values);
      const middle = filter(p.hlc3);
      const room = filter(trueRange(p)).map(r => r * size);
      const [top, bottom] = [both(middle, room, (m, r) => m + r), minus(middle, room)];
      const way = middle.map((m, i) => (i === 0 ? 0 : m >= middle[i - 1] ? 1 : -1));
      return { lines: { middle, top, bottom }, colors: { middle: wayColors(way) }, events: { 'signal-up': crossesUp(p.close, top), 'signal-down': crossesDown(p.close, bottom) } };
    },
  },
  {
    id: 'own-smooth-ha', name: 'Smoothed Heikin Ashi', shortName: 'Smooth HA', category: 'Trend', overlay: true, aliases: ['smoothed heiken ashi', 'heikin ashi smoothed'],
    description: 'Heikin Ashi worked out from averages, as a ribbon that changes colour with the trend.',
    inputs: [int('before', 'Length before', 10), int('after', 'Length after', 10)],
    lines: [line('close', 'Smoothed close', BLUE), line('open', 'Smoothed open', GREY)], events: SIGNALS, fills: [fill('close', 'open', UP_FILL)],
    work: (p, { before, after }) => {
      const [o, h, l, c] = [p.open, p.high, p.low, p.close].map(v => ema(v, before));
      const haClose = make(p.n, i => (o[i] + h[i] + l[i] + c[i]) / 4);
      const haOpen = empty(p.n);
      haClose.forEach((v, i) => { if (Number.isFinite(v)) haOpen[i] = Number.isFinite(haOpen[i - 1]) ? (haOpen[i - 1] + haClose[i - 1]) / 2 : (o[i] + c[i]) / 2; });
      const [close, open] = [ema(haClose, after), ema(haOpen, after)];
      const way = order(close, open);
      return { lines: { close, open }, colors: { close: wayColors(way), open: wayColors(way) }, events: turns(way), fills: { 'close-open': way.map(w => (w > 0 ? UP_FILL : DOWN_FILL)) } };
    },
  },
  {
    id: 'own-trend-template', name: 'Trend template', shortName: 'Trend template', category: 'Trend', overlay: false, aliases: ['minervini trend template', 'minervini'],
    description: 'Counts how many of Mark Minervini’s 7 price rules for a strong uptrend are met. Made for daily charts.',
    inputs: [int('fast', 'Short average', 50), int('middle', 'Middle average', 150), int('slow', 'Long average', 200), int('year', 'Candles in a year', 252), num('aboveLow', 'Above the year’s low, %', 30, 0, 500, 5), num('belowHigh', 'Within the year’s high, %', 25, 0, 100, 5)],
    lines: [line('score', 'Rules met', GREY, { style: 'columns' })], levels: [{ id: 'all', price: 7, color: UP, linestyle: 'dashed' }],
    events: [{ id: 'signal-up', title: 'All rules met', mark: 'Strong' }, { id: 'signal-down', title: 'Uptrend broken', mark: 'Broken' }],
    work: (p, { fast, middle, slow, year, aboveLow, belowHigh }) => {
      const [a, b, c] = [fast, middle, slow].map((n: number) => sma(p.close, n));
      const [low, high] = [lowest(p.low, year), highest(p.high, year)];
      const score = make(p.n, i => (!Number.isFinite(c[i - 21]) || !Number.isFinite(high[i]) ? NaN : [
        p.close[i] > b[i] && p.close[i] > c[i], b[i] > c[i], c[i] > c[i - 21], a[i] > b[i] && a[i] > c[i], p.close[i] > a[i],
        p.close[i] >= low[i] * (1 + aboveLow / 100), p.close[i] >= high[i] * (1 - belowHigh / 100),
      ].filter(Boolean).length));
      let isOn = false;
      const on = score.map(s => (isOn = s === 7 || (isOn && s > 3)));
      return { lines: { score }, colors: { score: score.map(s => (s === 7 ? UP : s > 3 ? AMBER : DOWN)) }, events: { 'signal-up': on.map((is, i) => is && !on[i - 1]), 'signal-down': on.map((is, i) => !is && Boolean(on[i - 1])) } };
    },
  },
  {
    id: 'own-guppy', name: 'Guppy multiple averages', shortName: 'GMMA', category: 'Moving Averages', overlay: true, aliases: ['guppy', 'gmma', 'guppy multiple moving average'],
    description: 'Six fast and six slow EMAs, by Daryl Guppy. Shows when short-term traders and investors agree.',
    inputs: [], events: [{ id: 'signal-up', title: 'Fast averages above all slow ones', mark: 'Buy' }, { id: 'signal-down', title: 'Fast averages below all slow ones', mark: 'Sell' }],
    lines: [...GUPPY_FAST.map(n => line(`fast${n}`, `Fast ${n}`, BLUE, { lineWidth: 1 })), ...GUPPY_SLOW.map(n => line(`slow${n}`, `Slow ${n}`, DOWN, { lineWidth: 1 }))],
    work: p => {
      const [fast, slow] = [GUPPY_FAST, GUPPY_SLOW].map(set => set.map(n => ema(p.close, n)));
      const way = held(make(p.n, i => {
        const [f, s] = [fast.map(v => v[i]), slow.map(v => v[i])];
        return !s.every(Number.isFinite) ? 0 : Math.min(...f) > Math.max(...s) ? 1 : Math.max(...f) < Math.min(...s) ? -1 : 0;
      }));
      return { lines: Object.fromEntries([...GUPPY_FAST.map((n, k) => [`fast${n}`, fast[k]]), ...GUPPY_SLOW.map((n, k) => [`slow${n}`, slow[k]])]), events: turns(way) };
    },
  },
  {
    id: 'own-ema-clouds', name: 'EMA clouds', shortName: 'EMA clouds', category: 'Moving Averages', overlay: true, aliases: ['ema cloud', 'ripster clouds', 'ripster ema clouds'],
    description: 'Three pairs of EMAs with colour between them. Day traders use 34 and 50 as the trend.',
    inputs: [int('a1', 'First cloud, fast', 8), int('a2', 'First cloud, slow', 9), int('b1', 'Second cloud, fast', 5), int('b2', 'Second cloud, slow', 12), int('c1', 'Trend cloud, fast', 34), int('c2', 'Trend cloud, slow', 50)],
    lines: [
      line('a1', 'First cloud, fast', TINT(0), { lineWidth: 1 }), line('a2', 'First cloud, slow', TINT(0), { lineWidth: 1 }), line('b1', 'Second cloud, fast', TINT(1), { lineWidth: 1 }), line('b2', 'Second cloud, slow', TINT(1), { lineWidth: 1 }),
      line('c1', 'Trend cloud, fast', TINT(2), { lineWidth: 1 }), line('c2', 'Trend cloud, slow', TINT(2), { lineWidth: 1 }),
    ],
    events: [{ id: 'signal-up', title: 'Trend cloud turns green', mark: 'Up' }, { id: 'signal-down', title: 'Trend cloud turns red', mark: 'Down' }], fills: [fill('a1', 'a2', UP_FILL), fill('b1', 'b2', UP_FILL), fill('c1', 'c2', UP_FILL)],
    work: (p, s) => {
      const lines = Object.fromEntries(['a1', 'a2', 'b1', 'b2', 'c1', 'c2'].map(id => [id, ema(p.hl2, s[id])]));
      return {
        lines, events: turns(order(lines.c1, lines.c2)),
        fills: Object.fromEntries(['a', 'b', 'c'].map(k => [`${k}1-${k}2`, order(lines[`${k}1`], lines[`${k}2`]).map(w => (w > 0 ? UP_FILL : w < 0 ? DOWN_FILL : 'transparent'))])),
      };
    },
  },
  {
    id: 'own-impulse', name: 'Impulse system', shortName: 'Impulse', category: 'Trend', overlay: false, aliases: ['elder impulse', 'elder impulse system'],
    description: 'Alexander Elder’s impulse system: green when trend and momentum both rise, red when both fall.',
    inputs: [int('length', 'EMA length', 13), int('fast', 'MACD fast', 12), int('slow', 'MACD slow', 26), int('signal', 'MACD signal', 9)],
    lines: [line('histogram', 'Momentum', GREY, { style: 'columns' })], levels: [{ id: 'zero', price: 0, color: GREY }],
    events: [{ id: 'signal-up', title: 'Turns green', mark: 'Green' }, { id: 'signal-down', title: 'Turns red', mark: 'Red' }],
    work: (p, { length, fast, slow, signal }) => {
      const average = ema(p.close, length);
      const macd = minus(ema(p.close, fast), ema(p.close, slow));
      const histogram = minus(macd, ema(macd, signal));
      const way = make(p.n, i => (average[i] > average[i - 1] && histogram[i] > histogram[i - 1] ? 1 : average[i] < average[i - 1] && histogram[i] < histogram[i - 1] ? -1 : 0));
      return { lines: { histogram }, colors: { histogram: way.map(w => (w > 0 ? UP : w < 0 ? DOWN : BLUE)) }, events: { 'signal-up': way.map((w, i) => w === 1 && way[i - 1] !== 1), 'signal-down': way.map((w, i) => w === -1 && way[i - 1] !== -1) } };
    },
  },
  {
    id: 'own-pi-cycle', name: 'Pi cycle top', shortName: 'Pi cycle', category: 'Moving Averages', overlay: true, aliases: ['pi cycle', 'pi cycle top indicator'],
    description: 'The 111-day average crossing twice the 350-day one, which came close to past Bitcoin tops. Daily charts only.',
    inputs: [int('fast', 'Fast length', 111), int('slow', 'Slow length', 350), num('times', 'Times the slow one', 2, 0.1, 10)],
    lines: [line('fast', 'Fast average', AMBER), line('slow', 'Slow average, doubled', VIOLET)], events: [{ id: 'top-down', title: 'Cycle top', mark: 'Top' }],
    work: (p, s) => {
      const [fast, slow] = [sma(p.close, s.fast), sma(p.close, s.slow).map(v => v * s.times)];
      return { lines: { fast, slow }, events: { 'top-down': crossesUp(fast, slow) } };
    },
  },
  {
    id: 'own-kernel', name: 'Kernel envelope', shortName: 'Kernel env', category: 'Channels & Bands', overlay: true, aliases: ['nadaraya watson', 'nadaraya-watson envelope', 'nadaraya watson envelope'],
    description: 'A Nadaraya-Watson envelope that never redraws itself. Marks price coming back inside.',
    inputs: [num('width', 'Smoothness', 8, 1, 50, 0.5), num('size', 'Band size', 3, 0.1, 20), int('length', 'Candles for the band', 200, 10, 500)],
    lines: [line('middle', 'Middle', BLUE), line('top', 'Upper', DOWN, { mirror: 'bottom' }), line('bottom', 'Lower', UP, { mirror: 'top' })], events: SIGNALS,
    work: (p, { width, size, length }) => {
      const weights = Array.from({ length: Math.ceil(width * 5) }, (_, k) => Math.exp(-(k * k) / (2 * width * width)));
      const middle = make(p.n, i => {
        if (i < weights.length) return NaN;
        let [sum, total] = [0, 0];
        weights.forEach((w, k) => { sum += p.close[i - k] * w; total += w; });
        return sum / total;
      });
      const room = sma(middle.map((m, i) => Math.abs(p.close[i] - m)), length).map(r => r * size);
      const [top, bottom] = [both(middle, room, (m, r) => m + r), minus(middle, room)];
      return { lines: { middle, top, bottom }, events: { 'signal-up': crossesUp(p.close, bottom), 'signal-down': crossesDown(p.close, top) } };
    },
  },
  {
    id: 'own-lorentzian', name: 'Lorentzian nearest neighbours', shortName: 'Lorentzian', category: 'Trend', overlay: true, aliases: ['lorentzian classification', 'lorentzian', 'machine learning', 'ai signals'],
    description: 'Looks up the moments in the past that were most like now, and goes with what the price did after them.',
    inputs: [int('count', 'Moments to go by', 8, 1, 50), int('back', 'Candles to look back', 2000, 100, 5000), num('width', 'Smoothness of the line', 8, 1, 50, 0.5)],
    lines: [line('kernel', 'Kernel line', BLUE), line('vote', 'Vote', VIOLET, { display: 'none' })], events: SIGNALS,
    work: (p, { count, back, width }) => {
      const AHEAD = 4;
      // Each on a scale of about 0 to 100, and sampled every few candles, as neighbours in time are nearly the same moment
      const features = [rsi(p.close, 14), rsi(p.close, 9), stoch(p.close, p.high, p.low, 20), both(both(ema(p.close, 10), ema(p.close, 21), (a, b) => a - b), atr(p, 14), (gap, size) => 50 + (size > 0 ? gap / size : 0) * 20), both(atr(p, 5), atr(p, 50), (a, b) => (b > 0 ? a / b : 1) * 50)].map(f => Float64Array.from(f));
      const first = Math.max(...features.map(f => f.findIndex(v => Number.isFinite(v))), 0);
      const isKnown = features.every(f => f.some(v => Number.isFinite(v)));
      const near = new Float64Array(count);
      const moves = new Int8Array(count);
      const vote = make(p.n, i => {
        if (!isKnown || i < first + AHEAD + count * AHEAD) return NaN;
        let found = 0;
        // Only moments whose outcome was known by now
        for (let j = Math.max(first, Math.ceil((i - back) / AHEAD) * AHEAD); j + AHEAD <= i; j += AHEAD) {
          let distance = 0;
          for (const f of features) distance += Math.log(1 + Math.abs(f[i] - f[j]));
          if (found === count && !(distance < near[count - 1])) continue;
          let at = found < count ? found++ : count - 1;
          for (; at > 0 && near[at - 1] > distance; at--) { near[at] = near[at - 1]; moves[at] = moves[at - 1]; }
          near[at] = distance;
          moves[at] = Math.sign(p.close[j + AHEAD] - p.close[j]);
        }
        let sum = 0;
        for (let k = 0; k < found; k++) sum += moves[k];
        return sum;
      });
      const weights = Array.from({ length: Math.ceil(width * 5) }, (_, k) => (1 + (k * k) / (16 * width * width)) ** -8);
      const total = weights.reduce((a, b) => a + b, 0);
      const kernel = make(p.n, i => (i < weights.length ? NaN : weights.reduce((sum, w, k) => sum + p.close[i - k] * w, 0) / total));
      const slope = kernel.map((k, i) => Math.sign(k - kernel[i - 1]) || 0);
      const way = held(vote.map((v, i) => (v > 0 && slope[i] > 0 ? 1 : v < 0 && slope[i] < 0 ? -1 : 0)));
      return { lines: { kernel, vote }, colors: { kernel: wayColors(slope) }, events: turns(way) };
    },
  },
  {
    id: 'own-mesa', name: 'MESA adaptive average', shortName: 'MAMA', category: 'Moving Averages', overlay: true, aliases: ['mesa', 'mama fama', 'mama'],
    description: 'John Ehlers’ average that speeds up and slows down with the market’s own cycle.',
    inputs: [num('fast', 'Fast limit', 0.5, 0.01, 1, 0.01), num('slow', 'Slow limit', 0.05, 0.01, 1, 0.01)],
    lines: [line('mama', 'MAMA', BLUE), line('fama', 'FAMA', AMBER)], events: SIGNALS, fills: [fill('mama', 'fama', UP_FILL)],
    work: (p, { fast, slow }) => {
      const zero = () => Array<number>(p.n).fill(0);
      const [smooth, detrended, i1, q1, i2, q2, re, im, period, phase] = Array.from({ length: 10 }, zero);
      const [mama, fama] = [empty(p.n), empty(p.n)];
      const at = (v: number[], i: number) => v[i] ?? 0;
      const quad = (v: number[], i: number) => 0.0962 * at(v, i) + 0.5769 * at(v, i - 2) - 0.5769 * at(v, i - 4) - 0.0962 * at(v, i - 6);
      let [m, f] = [p.hl2[0], p.hl2[0]];
      for (let i = 0; i < p.n; i++) {
        const src = (k: number) => p.hl2[Math.max(0, i - k)];
        const adjust = 0.075 * at(period, i - 1) + 0.54;
        smooth[i] = (4 * src(0) + 3 * src(1) + 2 * src(2) + src(3)) / 10;
        detrended[i] = quad(smooth, i) * adjust;
        q1[i] = quad(detrended, i) * adjust;
        i1[i] = at(detrended, i - 3);
        const [jI, jQ] = [quad(i1, i) * adjust, quad(q1, i) * adjust];
        i2[i] = 0.2 * (i1[i] - jQ) + 0.8 * at(i2, i - 1);
        q2[i] = 0.2 * (q1[i] + jI) + 0.8 * at(q2, i - 1);
        re[i] = 0.2 * (i2[i] * at(i2, i - 1) + q2[i] * at(q2, i - 1)) + 0.8 * at(re, i - 1);
        im[i] = 0.2 * (i2[i] * at(q2, i - 1) - q2[i] * at(i2, i - 1)) + 0.8 * at(im, i - 1);
        const before = at(period, i - 1);
        let cycle = im[i] !== 0 && re[i] !== 0 ? (2 * Math.PI) / Math.atan(im[i] / re[i]) : before;
        if (before > 0) cycle = Math.min(1.5 * before, Math.max(0.67 * before, cycle));
        period[i] = 0.2 * Math.min(50, Math.max(6, cycle)) + 0.8 * before;
        phase[i] = i1[i] !== 0 ? (Math.atan(q1[i] / i1[i]) * 180) / Math.PI : at(phase, i - 1);
        const share = Math.max(slow, fast / Math.max(1, at(phase, i - 1) - phase[i]));
        m += share * (src(0) - m);
        f += 0.5 * share * (m - f);
        if (i >= 32) { mama[i] = m; fama[i] = f; }
      }
      const way = order(mama, fama);
      return { lines: { mama, fama }, events: turns(way), fills: { 'mama-fama': way.map(w => (w > 0 ? UP_FILL : w < 0 ? DOWN_FILL : 'transparent')) } };
    },
  },
  {
    id: 'own-mean-channel', name: 'Mean reversion channel', shortName: 'Mean channel', category: 'Channels & Bands', overlay: true,
    description: 'Shows when price is stretched far from its average, where a move back is more likely.',
    inputs: [int('length', 'Length', 200, 5), num('inner', 'Inner band', 1, 0.1, 10), num('outer', 'Outer band', 2.415, 0.1, 20)],
    lines: [line('mean', 'Mean', BLUE), line('innerTop', 'Inner upper', GREY, { lineWidth: 1, mirror: 'innerBottom' }), line('innerBottom', 'Inner lower', GREY, { lineWidth: 1, mirror: 'innerTop' }), line('outerTop', 'Outer upper', DOWN, { mirror: 'outerBottom' }), line('outerBottom', 'Outer lower', UP, { mirror: 'outerTop' })],
    events: SIGNALS, fills: [fill('outerTop', 'innerTop', `${DOWN}14`), fill('innerBottom', 'outerBottom', `${UP}14`)],
    work: (p, { length, inner, outer }) => {
      const mean = smoother(p.hlc3, length).map((v, i) => (i < length / 2 ? NaN : v));
      const range = smoother(trueRange(p), length);
      const band = (by: number) => mean.map((m, i) => m + range[i] * Math.PI * by);
      const [outerTop, outerBottom] = [band(outer), band(-outer)];
      return { lines: { mean, innerTop: band(inner), innerBottom: band(-inner), outerTop, outerBottom }, events: { 'signal-up': crossesUp(p.close, outerBottom), 'signal-down': crossesDown(p.close, outerTop) } };
    },
  },
  {
    id: 'own-signal-targets', name: 'Trend signals with targets', shortName: 'Signals', category: 'Trend', overlay: true, aliases: ['buy and sell signals with targets'],
    description: 'Buy and sell signals with a stop and three targets drawn for each. What many paid signal tools show.',
    inputs: [num('sensitivity', 'Distance in ATRs', 3, 0.5, 20), int('length', 'ATR length', 10), int('trend', 'Only with the trend of this EMA (0 is off)', 0, 0), num('one', 'First target, in R', 1, 0.1, 50), num('two', 'Second target, in R', 2, 0.1, 50), num('three', 'Third target, in R', 3, 0.1, 50)],
    lines: [line('entry', 'Entry', GREY, { style: 'steplinebr', lineWidth: 1 }), line('stop', 'Stop', DOWN, { style: 'steplinebr' }), line('one', 'Target 1', UP, { style: 'steplinebr', lineWidth: 1 }), line('two', 'Target 2', UP, { style: 'steplinebr', lineWidth: 1 }), line('three', 'Target 3', UP, { style: 'steplinebr', lineWidth: 1 })],
    events: SIGNALS,
    work: (p, s) => {
      const range = atr(p, s.length).map(a => a * s.sensitivity);
      const filter = s.trend > 0 ? ema(p.close, s.trend) : null;
      const [top, bottom] = [empty(p.n), empty(p.n)];
      const way = Array<number>(p.n).fill(0);
      for (let i = 1; i < p.n; i++) {
        if (!Number.isFinite(range[i])) continue;
        const [high, low] = [p.hl2[i] + range[i], p.hl2[i] - range[i]];
        top[i] = high < top[i - 1] || !(p.close[i - 1] <= top[i - 1]) ? high : top[i - 1];
        bottom[i] = low > bottom[i - 1] || !(p.close[i - 1] >= bottom[i - 1]) ? low : bottom[i - 1];
        way[i] = way[i - 1] === -1 ? (p.close[i] > top[i] ? 1 : -1) : p.close[i] < bottom[i] ? -1 : 1;
      }
      const found = turns(way);
      if (filter) { found['signal-up'] = found['signal-up'].map((is, i) => is && p.close[i] > filter[i]); found['signal-down'] = found['signal-down'].map((is, i) => is && p.close[i] < filter[i]); }
      const lines: Record<string, number[]> = Object.fromEntries(['entry', 'stop', 'one', 'two', 'three'].map(id => [id, empty(p.n)]));
      let trade: Record<string, number> | null = null;
      for (let i = 0; i < p.n; i++) {
        if (found['signal-up'][i] || found['signal-down'][i]) {
          const [entry, stop] = [p.close[i], way[i] > 0 ? bottom[i] : top[i]];
          trade = { entry, stop, ...Object.fromEntries(['one', 'two', 'three'].map(id => [id, entry + (entry - stop) * s[id]])) };
          continue; // a gap in the lines, so that two trades are not joined
        }
        if (trade) Object.entries(trade).forEach(([id, price]) => { lines[id][i] = price; });
      }
      return { lines, events: found };
    },
  },
  {
    id: 'own-deviation-bands', name: 'Average with deviation bands', shortName: 'Dev bands', category: 'Channels & Bands', overlay: true,
    description: 'Any average with one, two and three deviations around it, to see how unusual a price is.',
    inputs: [int('length', 'Length', 50, 2), pick('kind', 'Average', ['EMA', 'SMA', 'WMA', 'Hull'])],
    lines: [line('middle', 'Middle', BLUE), ...[1, 2, 3].flatMap(k => [line(`top${k}`, `Upper ${k}`, [GREY, AMBER, DOWN][k - 1], { lineWidth: 1, mirror: `bottom${k}` }), line(`bottom${k}`, `Lower ${k}`, [GREY, AMBER, UP][k - 1], { lineWidth: 1, mirror: `top${k}` })])],
    work: (p, { length, kind }) => {
      const middle = (kind === 'SMA' ? sma : kind === 'WMA' ? wma : kind === 'Hull' ? hma : ema)(p.close, length);
      const size = stdev(p.close, length);
      return { lines: { middle, ...Object.fromEntries([1, 2, 3].flatMap(k => [[`top${k}`, both(middle, size, (m, d) => m + d * k)], [`bottom${k}`, both(middle, size, (m, d) => m - d * k)]])) } };
    },
  },
];

/** Three shades, so that the clouds can be told apart */
function TINT(k: number) { return [BLUE, VIOLET, AMBER][k]; }
