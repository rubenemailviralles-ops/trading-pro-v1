import {
  AMBER, atr, BLUE, both, crossesDown, crossesUp, divergences, DOWN, ema, empty, GREY, highest, int, level, line, linreg, lowest, make, minus, never, num, Own, pick, PINK, Prices, rma, rsi, SIGNALS, sma, stdev, stoch, TEAL, trueRange, turns, UP, VIOLET, wayColors,
} from './kit';

const DIVERGENCE = [{ id: 'div-up', title: 'Bullish divergence', mark: 'Div' }, { id: 'div-down', title: 'Bearish divergence', mark: 'Div' }];
const and = (a: boolean[], test: (i: number) => boolean) => a.map((v, i) => v && test(i));

/** The two lines of the wave trend oscillator: how far price is from its average, in usual distances, smoothed twice */
const waves = (p: Prices, channel: number, average: number, signal: number) => {
  const mean = ema(p.hlc3, channel);
  const size = ema(p.hlc3.map((v, i) => Math.abs(v - mean[i])), channel);
  const wave = ema(p.hlc3.map((v, i) => (!Number.isFinite(size[i]) ? NaN : size[i] === 0 ? 0 : (v - mean[i]) / (0.015 * size[i]))), average);
  return [wave, sma(wave, signal)];
};
const obv = (p: Prices) => { let sum = 0; return make(p.n, i => (sum += i === 0 ? 0 : Math.sign(p.close[i] - p.close[i - 1]) * p.volume[i])); };
const mfi = (p: Prices, length: number) => {
  const flow = make(p.n, i => (i === 0 ? NaN : Math.sign(p.hlc3[i] - p.hlc3[i - 1]) * p.hlc3[i] * p.volume[i]));
  const [up, down] = [1, -1].map(way => sma(flow.map(f => (Number.isFinite(f) ? Math.max(0, f * way) : NaN)), length));
  return up.map((u, i) => (!Number.isFinite(u) ? NaN : u + down[i] === 0 ? 50 : (u / (u + down[i])) * 100));
};
const cci = (p: Prices, length: number) => {
  const mean = sma(p.hlc3, length);
  return make(p.n, i => {
    if (!Number.isFinite(mean[i])) return NaN;
    let off = 0;
    for (let k = i - length + 1; k <= i; k++) off += Math.abs(p.hlc3[k] - mean[i]);
    return off === 0 ? 0 : (p.hlc3[i] - mean[i]) / (0.015 * (off / length));
  });
};
/** RSI, MACD, stochastic, CCI, momentum, on balance volume and money flow */
const SCANNED: ((p: Prices) => number[])[] = [
  p => rsi(p.close, 14), p => minus(ema(p.close, 12), ema(p.close, 26)), p => sma(stoch(p.close, p.high, p.low, 14), 3), p => cci(p, 20),
  p => make(p.n, i => p.close[i] - p.close[i - 10]), obv, p => mfi(p, 14),
];

export const MOMENTUM: Own[] = [
  {
    id: 'own-squeeze', name: 'Squeeze momentum', shortName: 'Squeeze', category: 'Momentum', overlay: false, aliases: ['squeeze', 'ttm squeeze', 'squeeze momentum indicator'],
    description: 'Finds quiet spells in which a big move builds up, and which way it breaks. Made popular by John Carter.',
    inputs: [int('length', 'Length', 20, 2), num('bands', 'Bollinger size', 2), num('channel', 'Keltner size', 1.5)],
    lines: [line('momentum', 'Momentum', GREY, { style: 'columns' }), line('dots', 'Squeeze dots', GREY, { style: 'circles', lineWidth: 3 })],
    events: [{ id: 'signal-up', title: 'Squeeze breaks up', mark: 'Up' }, { id: 'signal-down', title: 'Squeeze breaks down', mark: 'Down' }, { id: 'starts', title: 'Squeeze starts' }],
    work: (p, { length, bands, channel }) => {
      const [dev, range, mean] = [stdev(p.close, length), sma(trueRange(p), length), sma(p.close, length)];
      const isTight = make(p.n, i => dev[i] * bands < range[i] * channel);
      const [top, bottom] = [highest(p.high, length), lowest(p.low, length)];
      const momentum = linreg(p.close.map((c, i) => c - ((top[i] + bottom[i]) / 2 + mean[i]) / 2), length);
      const out = isTight.map((t, i) => i > 0 && !t && isTight[i - 1]);
      return {
        lines: { momentum, dots: mean.map(m => (Number.isFinite(m) ? 0 : NaN)) },
        colors: { momentum: momentum.map((m, i) => (m > 0 ? (m >= momentum[i - 1] ? UP : '#15803d') : m <= momentum[i - 1] ? DOWN : '#991b1b')), dots: isTight.map(t => (t ? AMBER : GREY)) },
        events: { 'signal-up': and(out, i => momentum[i] > 0), 'signal-down': and(out, i => momentum[i] < 0), starts: isTight.map((t, i) => i > 0 && t && !isTight[i - 1]) },
      };
    },
  },
  {
    id: 'own-wave-trend', name: 'Wave trend', shortName: 'Wave trend', category: 'Oscillators', overlay: false, aliases: ['wavetrend', 'wavetrend oscillator', 'wave trend oscillator'],
    description: 'Two waves that show when a move is stretched. Signals when they cross far from the middle.',
    inputs: [int('channel', 'Channel length', 10), int('average', 'Average length', 21), int('signal', 'Signal length', 4), num('over', 'Overbought and oversold', 53, 0, 200, 1)],
    lines: [line('fast', 'Fast wave', UP), line('slow', 'Slow wave', DOWN, { lineWidth: 1 }), line('gap', 'Distance', BLUE, { style: 'area', lineWidth: 1 })], levels: [level(60), level(53), level(0), level(-53), level(-60)], events: SIGNALS,
    work: (p, { channel, average, signal, over }) => {
      const [fast, slow] = waves(p, channel, average, signal);
      return { lines: { fast, slow, gap: minus(fast, slow) }, events: { 'signal-up': and(crossesUp(fast, slow), i => slow[i] < -over), 'signal-down': and(crossesDown(fast, slow), i => slow[i] > over) } };
    },
  },
  {
    id: 'own-wave-suite', name: 'Wave, money flow and RSI suite', shortName: 'Wave suite', category: 'Oscillators', overlay: false, aliases: ['wave suite', 'vumanchu', 'vumanchu cipher b', 'cipher b', 'market cipher', 'market cipher b'],
    description: 'Waves, money flow, RSI and divergences in one pane, built from the public methods behind the well-known paid suites.',
    inputs: [int('channel', 'Wave channel', 9), int('average', 'Wave average', 12), int('signal', 'Wave signal', 3), num('over', 'Overbought and oversold', 53, 0, 200, 1), int('money', 'Money flow length', 60), int('rsi', 'RSI length', 14)],
    lines: [line('fast', 'Fast wave', '#93c5fd', { style: 'area', lineWidth: 1 }), line('slow', 'Slow wave', BLUE, { style: 'area', lineWidth: 1 }), line('money', 'Money flow', UP, { lineWidth: 2 }), line('rsi', 'RSI', VIOLET, { lineWidth: 1 })],
    levels: [level(60), level(53), level(0), level(-53), level(-60)],
    events: [{ id: 'signal-up', title: 'Green dot', mark: '●' }, { id: 'signal-down', title: 'Red dot', mark: '●' }, ...DIVERGENCE, { id: 'cross-up', title: 'Waves cross up' }, { id: 'cross-down', title: 'Waves cross down' }],
    work: (p, s) => {
      const [fast, slow] = waves(p, s.channel, s.average, s.signal);
      const money = sma(make(p.n, i => (p.high[i] === p.low[i] ? 0 : ((p.close[i] - p.open[i]) / (p.high[i] - p.low[i])) * 150)), s.money);
      const [up, down] = [crossesUp(fast, slow), crossesDown(fast, slow)];
      const found = divergences(p, slow);
      return {
        lines: { fast, slow, money, rsi: rsi(p.close, s.rsi) }, colors: { money: wayColors(money) },
        events: { 'signal-up': and(up, i => slow[i] <= -s.over), 'signal-down': and(down, i => slow[i] >= s.over), 'cross-up': up, 'cross-down': down, 'div-up': found.up, 'div-down': found.down },
      };
    },
  },
  {
    id: 'own-tdi', name: 'Traders dynamic index', shortName: 'TDI', category: 'Oscillators', overlay: false, aliases: ['tdi'],
    description: 'RSI with its own signal line, trend line and volatility bands, by Dean Malone. A forex forum classic.',
    inputs: [int('rsi', 'RSI length', 13), int('bands', 'Band length', 34), num('size', 'Band size', 1.6185), int('price', 'Price line', 2), int('signal', 'Signal line', 7)],
    lines: [line('price', 'Price line', UP), line('signal', 'Signal line', DOWN), line('base', 'Base line', AMBER), line('top', 'Upper band', BLUE, { lineWidth: 1, mirror: 'bottom' }), line('bottom', 'Lower band', BLUE, { lineWidth: 1, mirror: 'top' })],
    levels: [level(68), level(50), level(32)], events: SIGNALS,
    work: (p, s) => {
      const strength = rsi(p.close, s.rsi);
      const [base, room] = [sma(strength, s.bands), stdev(strength, s.bands).map(d => d * s.size)];
      const [price, signal] = [sma(strength, s.price), sma(strength, s.signal)];
      return {
        lines: { price, signal, base, top: both(base, room, (b, r) => b + r), bottom: minus(base, room) },
        events: { 'signal-up': and(crossesUp(price, signal), i => price[i] > base[i]), 'signal-down': and(crossesDown(price, signal), i => price[i] < base[i]) },
      };
    },
  },
  {
    id: 'own-qqe', name: 'QQE', shortName: 'QQE', category: 'Oscillators', overlay: false, aliases: ['quantitative qualitative estimation', 'qqe mod', 'qqe signals'],
    description: 'A smoothed RSI with a trailing line of its own. Crossings mark a change of momentum.',
    inputs: [int('length', 'RSI length', 14), int('smooth', 'Smoothing', 5), num('factor', 'Distance', 4.238, 0.1, 20)],
    lines: [line('rsi', 'Smoothed RSI', BLUE), line('trail', 'Trailing line', AMBER)], levels: [level(70), level(50), level(30)], events: SIGNALS,
    work: (p, { length, smooth, factor }) => {
      const strength = ema(rsi(p.close, length), smooth);
      const wild = length * 2 - 1;
      const room = ema(ema(strength.map((v, i) => Math.abs(v - strength[i - 1])), wild), wild).map(r => r * factor);
      const trail = empty(p.n);
      const way = Array<number>(p.n).fill(0);
      for (let i = 1; i < p.n; i++) {
        if (!Number.isFinite(room[i])) continue;
        const before = trail[i - 1];
        const isUp = !Number.isFinite(before) ? strength[i] >= 50 : way[i - 1] > 0 ? strength[i] >= before : strength[i] > before;
        const fresh = isUp ? strength[i] - room[i] : strength[i] + room[i];
        way[i] = isUp ? 1 : -1;
        trail[i] = way[i] !== way[i - 1] ? fresh : isUp ? Math.max(before, fresh) : Math.min(before, fresh);
      }
      return { lines: { rsi: strength, trail }, colors: { trail: wayColors(way) }, events: turns(way) };
    },
  },
  {
    id: 'own-fear-spikes', name: 'Williams VIX fix', shortName: 'VIX fix', category: 'Volatility', overlay: false, aliases: ['vix fix', 'cm williams vix fix'],
    description: 'Larry Williams’ fear gauge for any market. Spikes often come near a low.',
    inputs: [int('length', 'Length', 22), int('bands', 'Band length', 20), num('size', 'Band size', 2), int('back', 'Look back', 50), num('share', 'Share of the highest spike', 0.85, 0.1, 1, 0.05)],
    lines: [line('fear', 'Fear', GREY, { style: 'columns' }), line('limit', 'Spike level', AMBER, { lineWidth: 1 })],
    events: [{ id: 'signal-up', title: 'Fear spike ends', mark: 'Low?' }, { id: 'signal-down', title: 'Greed spike ends', mark: 'High?' }],
    work: (p, s) => {
      const gauge = (isFear: boolean) => {
        const edge = (isFear ? highest : lowest)(p.close, s.length);
        const value = make(p.n, i => (isFear ? (edge[i] - p.low[i]) / edge[i] : (p.high[i] - edge[i]) / edge[i]) * 100);
        const [mean, dev, top] = [sma(value, s.bands), stdev(value, s.bands), highest(value, s.back)];
        const limit = make(p.n, i => Math.min(mean[i] + dev[i] * s.size, top[i] * s.share));
        const isHigh = value.map((v, i) => v >= limit[i]);
        return { value, limit, isHigh, ends: isHigh.map((h, i) => i > 0 && !h && isHigh[i - 1]) };
      };
      const [fear, greed] = [gauge(true), gauge(false)];
      return { lines: { fear: fear.value, limit: fear.limit }, colors: { fear: fear.isHigh.map(h => (h ? UP : GREY)) }, events: { 'signal-up': fear.ends, 'signal-down': greed.ends } };
    },
  },
  {
    id: 'own-three-ten', name: '3/10 oscillator', shortName: '3/10', category: 'Momentum', overlay: false, aliases: ['3-10 oscillator', '3 10 oscillator', 'raschke oscillator', 'linda raschke oscillator'],
    description: 'Linda Raschke’s momentum tool: the 3 average less the 10, with a 16 average as the trend.',
    inputs: [int('fast', 'Fast', 3), int('slow', 'Slow', 10), int('signal', 'Signal', 16)],
    lines: [line('momentum', 'Momentum', BLUE), line('trend', 'Trend line', DOWN), line('bars', 'Columns', GREY, { style: 'columns' })], levels: [level(0)], events: SIGNALS,
    work: (p, { fast, slow, signal }) => {
      const momentum = minus(sma(p.close, fast), sma(p.close, slow));
      const trend = sma(momentum, signal);
      return { lines: { momentum, trend, bars: momentum }, colors: { bars: momentum.map(m => (m >= 0 ? `${UP}80` : `${DOWN}80`)) }, events: { 'signal-up': crossesUp(momentum, trend), 'signal-down': crossesDown(momentum, trend) } };
    },
  },
  {
    id: 'own-laguerre', name: 'Laguerre RSI', shortName: 'Laguerre', category: 'Oscillators', overlay: false, aliases: ['laguerre'],
    description: 'John Ehlers’ RSI that reacts fast and stays at its ends in a trend.',
    inputs: [num('gamma', 'Smoothness', 0.7, 0, 0.95, 0.05)], lines: [line('rsi', 'Laguerre RSI', VIOLET)], levels: [level(80), level(20)], events: SIGNALS,
    work: (p, { gamma: g }) => {
      let [a, b, c, d] = Array<number>(4).fill(p.close[0]);
      const out = make(p.n, i => {
        const [a0, b0, c0] = [a, b, c];
        a = (1 - g) * p.close[i] + g * a;
        b = -g * a + a0 + g * b;
        c = -g * b + b0 + g * c;
        d = -g * c + c0 + g * d;
        const moves = [a - b, b - c, c - d];
        const [up, down] = [1, -1].map(way => moves.reduce((sum, m) => sum + Math.max(0, m * way), 0));
        return i < 10 ? NaN : up + down === 0 ? 50 : (up / (up + down)) * 100;
      });
      return { lines: { rsi: out }, events: { 'signal-up': crossesUp(out, 20), 'signal-down': crossesDown(out, 80) } };
    },
  },
  {
    id: 'own-macd-v', name: 'MACD-V', shortName: 'MACD-V', category: 'Momentum', overlay: false, aliases: ['macd v', 'macdv', 'volatility normalised macd'],
    description: 'MACD measured in ATRs, by Alex Spiroglou, so the same levels work on every market.',
    inputs: [int('fast', 'Fast', 12), int('slow', 'Slow', 26), int('signal', 'Signal', 9)],
    lines: [line('macd', 'MACD-V', BLUE), line('signal', 'Signal', AMBER), line('histogram', 'Histogram', GREY, { style: 'columns' })], levels: [level(150), level(50), level(-50), level(-150)], events: SIGNALS,
    work: (p, { fast, slow, signal: length }) => {
      const range = atr(p, slow);
      const macd = minus(ema(p.close, fast), ema(p.close, slow)).map((m, i) => (range[i] === 0 ? 0 : (m / range[i]) * 100));
      const signal = ema(macd, length);
      const histogram = minus(macd, signal);
      return { lines: { macd, signal, histogram }, colors: { histogram: histogram.map(h => (h >= 0 ? `${UP}90` : `${DOWN}90`)) }, events: { 'signal-up': crossesUp(macd, signal), 'signal-down': crossesDown(macd, signal) } };
    },
  },
  {
    id: 'own-schaff', name: 'Schaff trend cycle', shortName: 'STC', category: 'Oscillators', overlay: false, aliases: ['schaff', 'stc', 'schaff cycle'],
    description: 'A faster MACD that moves between 0 and 100, by Doug Schaff.',
    inputs: [int('fast', 'Fast', 23), int('slow', 'Slow', 50), int('cycle', 'Cycle', 10), num('factor', 'Smoothing', 0.5, 0.05, 1, 0.05)],
    lines: [line('cycle', 'Cycle', PINK)], levels: [level(75), level(25)], events: SIGNALS,
    work: (p, { fast, slow, cycle: length, factor }) => {
      const round = (values: number[]) => {
        const [top, bottom] = [highest(values, length), lowest(values, length)];
        let [place, last] = [0, NaN];
        return values.map((v, i) => {
          if (!Number.isFinite(top[i])) return NaN;
          if (top[i] > bottom[i]) place = ((v - bottom[i]) / (top[i] - bottom[i])) * 100;
          return (last = Number.isFinite(last) ? last + factor * (place - last) : place);
        });
      };
      const cycle = round(round(minus(ema(p.close, fast), ema(p.close, slow))));
      return { lines: { cycle }, events: { 'signal-up': crossesUp(cycle, 25), 'signal-down': crossesDown(cycle, 75) } };
    },
  },
  {
    id: 'own-divergences', name: 'Divergence finder', shortName: 'Divergences', category: 'Oscillators', overlay: false, aliases: ['divergence indicator', 'divergence for many indicators', 'multi divergence'],
    description: 'Checks seven indicators at once for divergence and marks it when enough of them agree.',
    inputs: [int('least', 'How many must agree', 2, 1, 7), int('left', 'Candles before the turn', 5, 1, 50), int('right', 'Candles to confirm it', 3, 1, 50)],
    lines: [line('count', 'Indicators that agree', GREY, { style: 'columns' })], levels: [level(0)],
    events: [...DIVERGENCE, { id: 'hidden-up', title: 'Hidden bullish divergence' }, { id: 'hidden-down', title: 'Hidden bearish divergence' }],
    work: (p, { least, left, right }) => {
      const all = SCANNED.map(of => divergences(p, of(p), left, right));
      const count = (key: keyof (typeof all)[number]) => make(p.n, i => all.filter(d => d[key][i]).length);
      const [up, down, hiddenUp, hiddenDown] = [count('up'), count('down'), count('hiddenUp'), count('hiddenDown')];
      const enough = (n: number[]) => n.map(c => c >= least);
      const net = up.map((u, i) => (u >= down[i] ? u : -down[i]));
      return { lines: { count: net }, colors: { count: wayColors(net) }, events: { 'div-up': enough(up), 'div-down': enough(down), 'hidden-up': enough(hiddenUp), 'hidden-down': enough(hiddenDown) } };
    },
  },
  {
    id: 'own-nine-count', name: 'Nine and thirteen count', shortName: '9/13 count', category: 'Momentum', overlay: true, aliases: ['td sequential', 'td 9', 'demark 9', 'sequential count', 'magic nine'],
    description: 'Counts closes against the one four candles back, in the manner of Tom DeMark. Nine or thirteen warns of a turn.',
    inputs: [int('setup', 'First count', 9, 3, 30), int('countdown', 'Second count', 13, 3, 50)],
    lines: [line('resistance', 'Resistance of the count', DOWN, { style: 'steplinebr', lineWidth: 1, mirror: 'support' }), line('support', 'Support of the count', UP, { style: 'steplinebr', lineWidth: 1, mirror: 'resistance' })],
    events: [{ id: 'nine-up', title: 'Buy nine', mark: '9' }, { id: 'nine-down', title: 'Sell nine', mark: '9' }, { id: 'thirteen-up', title: 'Buy thirteen', mark: '13' }, { id: 'thirteen-down', title: 'Sell thirteen', mark: '13' }],
    work: (p, { setup, countdown }) => {
      const events = { 'nine-up': never(p.n), 'nine-down': never(p.n), 'thirteen-up': never(p.n), 'thirteen-down': never(p.n) };
      const [resistance, support] = [empty(p.n), empty(p.n)];
      let [fall, rise, buying, selling] = [0, 0, -1, -1];
      for (let i = 4; i < p.n; i++) {
        fall = p.close[i] < p.close[i - 4] ? fall + 1 : 0;
        rise = p.close[i] > p.close[i - 4] ? rise + 1 : 0;
        resistance[i] = resistance[i - 1];
        support[i] = support[i - 1];
        if (buying >= 0 && p.close[i] <= p.low[i - 2] && ++buying === countdown) { events['thirteen-up'][i] = true; buying = -1; }
        if (selling >= 0 && p.close[i] >= p.high[i - 2] && ++selling === countdown) { events['thirteen-down'][i] = true; selling = -1; }
        if (fall === setup) { events['nine-up'][i] = true; [buying, selling] = [0, -1]; resistance[i] = Math.max(...p.high.slice(i - setup + 1, i + 1)); }
        if (rise === setup) { events['nine-down'][i] = true; [selling, buying] = [0, -1]; support[i] = Math.min(...p.low.slice(i - setup + 1, i + 1)); }
      }
      return { lines: { resistance, support }, events };
    },
  },
  {
    id: 'own-kdj', name: 'KDJ', shortName: 'KDJ', category: 'Oscillators', overlay: false, aliases: ['kdj indicator'],
    description: 'A stochastic with a third, faster line. The usual choice on Asian trading platforms.',
    inputs: [int('length', 'Length', 9), int('k', 'K smoothing', 3), int('d', 'D smoothing', 3)], lines: [line('k', 'K', BLUE), line('d', 'D', AMBER), line('j', 'J', PINK, { lineWidth: 1 })], levels: [level(80), level(20)], events: SIGNALS,
    work: (p, s) => {
      const k = rma(stoch(p.close, p.high, p.low, s.length), s.k);
      const d = rma(k, s.d);
      return { lines: { k, d, j: both(k, d, (x, y) => 3 * x - 2 * y) }, events: { 'signal-up': and(crossesUp(k, d), i => d[i] < 30), 'signal-down': and(crossesDown(k, d), i => d[i] > 70) } };
    },
  },
  {
    id: 'own-z-score', name: 'Z-score', shortName: 'Z-score', category: 'Oscillators', overlay: false, aliases: ['z score', 'zscore'],
    description: 'How many standard deviations price is from its average. Beyond 2 is unusual.',
    inputs: [int('length', 'Length', 20, 2), num('limit', 'Unusual from', 2)], lines: [line('score', 'Z-score', TEAL)], levels: [level(2), level(0), level(-2)], events: SIGNALS,
    work: (p, { length, limit }) => {
      const [mean, dev] = [sma(p.close, length), stdev(p.close, length)];
      const score = make(p.n, i => (!Number.isFinite(dev[i]) ? NaN : dev[i] === 0 ? 0 : (p.close[i] - mean[i]) / dev[i]));
      return { lines: { score }, events: { 'signal-up': crossesUp(score, -limit), 'signal-down': crossesDown(score, limit) } };
    },
  },
  {
    id: 'own-efficiency', name: 'Efficiency ratio', shortName: 'Efficiency', category: 'Trend', overlay: false, aliases: ['kaufman efficiency ratio'],
    description: 'Perry Kaufman’s measure of how straight a move is. High is a clean trend, low is noise.',
    inputs: [int('length', 'Length', 10, 2)], lines: [line('ratio', 'Efficiency', TEAL)], levels: [level(60), level(30)],
    work: (p, { length }) => {
      const steps = sma(make(p.n, i => (i === 0 ? NaN : Math.abs(p.close[i] - p.close[i - 1]))), length);
      return { lines: { ratio: make(p.n, i => (!Number.isFinite(steps[i]) ? NaN : steps[i] === 0 ? 0 : (Math.abs(p.close[i] - p.close[i - length]) / (steps[i] * length)) * 100)) } };
    },
  },
  {
    id: 'own-adr-percent', name: 'Average range in percent', shortName: 'ADR %', category: 'Volatility', overlay: false, aliases: ['adr percent', 'adr%', 'average daily range percent'],
    description: 'How far price usually moves in one candle, in percent. Swing traders use it on daily charts to pick fast movers.',
    inputs: [int('length', 'Length', 20)], lines: [line('range', 'Average range', AMBER)],
    work: (p, { length }) => ({ lines: { range: sma(make(p.n, i => (p.high[i] / p.low[i] - 1) * 100), length) } }),
  },
  {
    id: 'own-momentum-score', name: 'Trend strength score', shortName: 'Trend score', category: 'Trend', overlay: false,
    description: 'Adds up ten common trend checks into one score from -100 to 100.',
    inputs: [pick('style', 'Style', ['Normal', 'Fast', 'Slow'])], lines: [line('score', 'Score', GREY, { style: 'columns' })], levels: [level(60), level(0), level(-60)], events: SIGNALS,
    work: (p, { style }) => {
      const scale = style === 'Fast' ? 0.5 : style === 'Slow' ? 2 : 1;
      const n = (length: number) => Math.max(2, Math.round(length * scale));
      const averages = [10, 20, 50, 100].map(length => ema(p.close, n(length)));
      const macd = minus(ema(p.close, n(12)), ema(p.close, n(26)));
      const [signal, strength, slope, money] = [ema(macd, n(9)), rsi(p.close, n(14)), linreg(p.close, n(50)), sma(stoch(p.close, p.high, p.low, n(50)), 3)];
      const score = make(p.n, i => {
        if (!Number.isFinite(averages[3][i]) || !Number.isFinite(money[i])) return NaN;
        const checks = [...averages.map(a => p.close[i] - a[i]), averages[0][i] - averages[1][i], averages[1][i] - averages[2][i], macd[i] - signal[i], strength[i] - 50, slope[i] - slope[i - 1], money[i] - 50];
        return (checks.reduce((sum, c) => sum + Math.sign(c), 0) / checks.length) * 100;
      });
      return { lines: { score }, colors: { score: score.map(s => (s >= 60 ? UP : s <= -60 ? DOWN : GREY)) }, events: { 'signal-up': crossesUp(score, 59), 'signal-down': crossesDown(score, -59) } };
    },
  },
];
