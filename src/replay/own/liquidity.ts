import type { BoxData, LineDrawingData } from 'oakscriptjs';
import { AMBER, atr, both, DOWN, empty, fill, highest, int, line, lowest, make, never, num, Own, pivots, sma, trueRange, UP } from './kit';
import { pair } from './structure';

/** Where the stops and the orders of others are likely to wait: beyond highs and lows that everyone sees */
const STEP = { style: 'steplinebr', lineWidth: 1 } as const;
const SIDES = [line('above', 'Nearest buy-side liquidity', DOWN, { ...STEP, mirror: 'below' }), line('below', 'Nearest sell-side liquidity', UP, { ...STEP, mirror: 'above' })];
const nearest = (live: { price: number }[], isHigh: boolean) => (live.length === 0 ? NaN : isHigh ? Math.min(...live.map(l => l.price)) : Math.max(...live.map(l => l.price)));

export const LIQUIDITY: Own[] = [
  {
    id: 'own-liquidity-channels', name: 'Liquidity channels', shortName: 'Liquidity channels', category: 'Channels & Bands', overlay: true, aliases: ['liquidity channel', 'liquidity levels', 'buyside sellside liquidity', 'bsl ssl', 'ict liquidity channels'],
    description: 'A line from each high and low that price has not taken yet, with a channel that widens as more stops gather there.',
    inputs: [int('size', 'Candles on each side of a swing', 10, 1, 200), num('wide', 'How fast a channel widens', 1, 0, 20), int('oldest', 'Drop levels after this many candles', 500, 10, 5000)],
    lines: SIDES, events: [...pair('signal', 'Sell-side liquidity is taken and price closes back', 'Buy-side liquidity is taken and price closes back', 'Liquidity'), ...pair('break', 'Price closes above buy-side liquidity', 'Price closes below sell-side liquidity')],
    work: (p, { size, wide, oldest }) => {
      const lines = { above: empty(p.n), below: empty(p.n) };
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n), 'break-up': never(p.n), 'break-down': never(p.n) };
      const range = atr(p, 14);
      const strokes: LineDrawingData[] = [];
      ([true, false] as const).forEach(isHigh => {
        const edge = isHigh ? p.high : p.low;
        const way = isHigh ? 1 : -1;
        const color = isHigh ? DOWN : UP;
        let live: { at: number; price: number; step: number }[] = [];
        const draw = (l: (typeof live)[number], to: number, isTaken: boolean) => {
          const end = { time1: p.time[l.at], price1: l.price, time2: p.time[to], width: 1 };
          strokes.push({ ...end, price2: l.price, color, style: isTaken ? 'dotted' : 'solid' });
          if (!isTaken && wide > 0) strokes.push({ ...end, price2: l.price + l.step * (to - l.at) * way, color: `${color}80`, style: 'dashed' });
        };
        pivots(edge, size, size, isHigh).forEach((is, i) => {
          let [isBack, isBroken] = [false, false];
          live = live.filter(l => {
            if (i - l.at > oldest) return false;
            if ((edge[i] - l.price) * way <= 0) return true;
            if ((p.close[i] - l.price) * way > 0) isBroken = true; else isBack = true;
            draw(l, i, true);
            return false;
          });
          if (isBroken) events[isHigh ? 'break-up' : 'break-down'][i] = true;
          else if (isBack) events[isHigh ? 'signal-down' : 'signal-up'][i] = true;
          if (is) live = [...live, { at: i - size, price: edge[i - size], step: (range[i] / 100) * wide }].slice(-60);
          lines[isHigh ? 'above' : 'below'][i] = nearest(live, isHigh);
        });
        strokes.splice(0, Math.max(0, strokes.length - 40));
        live.slice(-8).forEach(l => draw(l, p.n - 1, false));
      });
      return { lines, events, strokes };
    },
  },
  {
    id: 'own-liquidity-clusters', name: 'Liquidity clusters channel', shortName: 'Clusters', category: 'Channels & Bands', overlay: true, aliases: ['rolling liquidity clusters channel', 'rolling liquidity channel', 'liquidity clusters'],
    description: 'A channel through the prices that wicks reached but no candle closed beyond, where orders wait.',
    inputs: [int('length', 'Candles', 50, 5, 500)], lines: [line('high', 'Upper cluster', DOWN, { mirror: 'low' }), line('middle', 'Middle', AMBER, { lineWidth: 1, linestyle: 'dotted' }), line('low', 'Lower cluster', UP, { mirror: 'high' })],
    fills: [fill('high', 'middle', `${DOWN}10`), fill('middle', 'low', `${UP}10`)], events: [...pair('signal', 'Turns up at the lower cluster', 'Turns down at the upper cluster', 'Turn'), ...pair('break', 'Closes above the channel', 'Closes below the channel')],
    work: (p, { length }) => {
      const [top, bottom] = [highest(both(p.open, p.close, Math.max), length), lowest(both(p.open, p.close, Math.min), length)];
      const [high, low] = [empty(p.n), empty(p.n)];
      for (let i = length - 1; i < p.n; i++) {
        let [up, down] = [Infinity, -Infinity];
        for (let k = i - length + 1; k <= i; k++) { if (p.high[k] > top[i] && p.high[k] < up) up = p.high[k]; if (p.low[k] < bottom[i] && p.low[k] > down) down = p.low[k]; }
        high[i] = Number.isFinite(up) ? up : top[i];
        low[i] = Number.isFinite(down) ? down : bottom[i];
      }
      // Against the channel as it was when the candle opened
      const at = (test: (i: number, high: number, low: number) => boolean) => make(p.n, i => i > 0 && test(i, high[i - 1], low[i - 1]));
      return {
        lines: { high, low, middle: both(high, low, (a, b) => (a + b) / 2) },
        events: {
          'signal-up': at((i, _, l) => p.low[i] <= l && p.close[i] > l), 'signal-down': at((i, h) => p.high[i] >= h && p.close[i] < h),
          'break-up': at((i, h) => p.close[i] > h && p.close[i - 1] <= h), 'break-down': at((i, _, l) => p.close[i] < l && p.close[i - 1] >= l),
        },
      };
    },
  },
  {
    id: 'own-trend-channels', name: 'Trend channels with liquidity breaks', shortName: 'Trend channels', category: 'Channels & Bands', overlay: true, aliases: ['trend channels', 'automatic trend channels', 'auto trend channel', 'auto channels'],
    description: 'Draws falling channels from lower highs and rising ones from higher lows, and marks the break with its volume.',
    inputs: [int('size', 'Candles on each side of a swing', 8, 2, 200), num('volume', 'Volume of a strong break, times the average', 1.2, 0, 20)],
    lines: [line('fallTop', 'Top of the falling channel', DOWN, { style: 'steplinebr', mirror: 'riseBottom' }), line('fallBottom', 'Bottom of the falling channel', DOWN, { ...STEP, mirror: 'riseTop' }), line('riseTop', 'Top of the rising channel', UP, { ...STEP, mirror: 'fallBottom' }), line('riseBottom', 'Bottom of the rising channel', UP, { style: 'steplinebr', mirror: 'fallTop' })],
    events: [...pair('signal', 'Breaks out of the falling channel', 'Breaks out of the rising channel', 'Break'), ...pair('strong', 'Breaks the falling channel on high volume', 'Breaks the rising channel on high volume')],
    work: (p, { size, volume }) => {
      const lines = { fallTop: empty(p.n), fallBottom: empty(p.n), riseTop: empty(p.n), riseBottom: empty(p.n) };
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n), 'strong-up': never(p.n), 'strong-down': never(p.n) };
      const usual = sma(p.volume, 20);
      ([true, false] as const).forEach(isFall => {
        const [edge, other, way] = isFall ? [p.high, p.low, 1] : [p.low, p.high, -1];
        const [outer, inner] = isFall ? [lines.fallTop, lines.fallBottom] : [lines.riseBottom, lines.riseTop];
        let before = -1;
        let channel: { at: number; price: number; slope: number; width: number } | null = null;
        pivots(edge, size, size, isFall).forEach((is, i) => {
          if (channel) {
            const price = channel.price + channel.slope * (i - channel.at);
            [outer[i], inner[i]] = [price, price - channel.width * way];
            if ((p.close[i] - price) * way > 0) {
              events[isFall ? 'signal-up' : 'signal-down'][i] = true;
              if (p.volume[i] > usual[i] * volume) events[isFall ? 'strong-up' : 'strong-down'][i] = true;
              channel = null;
            } else if ((p.close[i] - inner[i]) * way < 0) channel = null;
          }
          if (!is) return;
          const at = i - size;
          if (before >= 0 && (edge[before] - edge[at]) * way > 0) {
            const slope = (edge[at] - edge[before]) / (at - before);
            let [width, isHeld] = [0, true];
            for (let k = before; k <= i; k++) { const price = edge[at] + slope * (k - at); width = Math.max(width, (price - other[k]) * way); if (k > at && (p.close[k] - price) * way > 0) isHeld = false; }
            if (isHeld) { channel = { at, price: edge[at], slope, width }; [outer[i], inner[i]] = [NaN, NaN]; }
          }
          before = at;
        });
      });
      return { lines, events };
    },
  },
  {
    id: 'own-liquidity-pools', name: 'Buy-side and sell-side liquidity pools', shortName: 'Liquidity pools', category: 'Trend', overlay: true, aliases: ['liquidity pools', 'liquidity pool', 'buyside and sellside liquidity', 'liquidity zones', 'ict buyside sellside liquidity'],
    description: 'Places where several highs or lows are almost equal, so that many stops wait behind them. Marks when they are raided.',
    inputs: [int('size', 'Candles on each side of a swing', 4, 1, 100), int('least', 'Highs or lows in a pool', 2, 2, 10), num('equal', 'Equal within this many ATRs', 0.4, 0, 5, 0.05)],
    lines: [line('above', 'Nearest pool above', DOWN, { ...STEP, mirror: 'below' }), line('below', 'Nearest pool below', UP, { ...STEP, mirror: 'above' })], events: [...pair('signal', 'A pool below is raided and price closes back', 'A pool above is raided and price closes back', 'Raid'), ...pair('break', 'Price closes above a pool', 'Price closes below a pool')],
    work: (p, { size, least, equal }) => {
      const lines = { above: empty(p.n), below: empty(p.n) };
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n), 'break-up': never(p.n), 'break-down': never(p.n) };
      const range = atr(p, 14);
      const boxes: BoxData[] = [];
      ([true, false] as const).forEach(isHigh => {
        const edge = isHigh ? p.high : p.low;
        const way = isHigh ? 1 : -1;
        const color = isHigh ? DOWN : UP;
        let swings: { at: number; price: number }[] = [];
        let pools: { at: number; price: number; near: number }[] = [];
        pivots(edge, size, size, isHigh).forEach((is, i) => {
          swings = swings.filter(s => (edge[i] - s.price) * way <= 0);
          pools = pools.filter(pool => {
            if ((edge[i] - pool.price) * way <= 0) return true;
            events[(p.close[i] - pool.price) * way > 0 ? (isHigh ? 'break-up' : 'break-down') : isHigh ? 'signal-down' : 'signal-up'][i] = true;
            return false;
          });
          if (is) {
            const price = edge[i - size];
            // An earlier wick through it has taken the stops already
            const same = swings.filter(s => Math.abs(s.price - price) <= range[i] * equal);
            swings = [...swings, { at: i - size, price }].slice(-100);
            if (same.length + 1 >= least) {
              const all = [...same.map(s => s.price), price];
              const pool = { at: same[0].at, price: isHigh ? Math.max(...all) : Math.min(...all), near: isHigh ? Math.min(...all) : Math.max(...all) };
              pools = [...pools.filter(o => o.at !== pool.at && o.price !== pool.price), pool].slice(-30);
            }
          }
          lines[isHigh ? 'above' : 'below'][i] = nearest(pools, isHigh);
        });
        pools.slice(-6).forEach(pool => boxes.push({ time1: p.time[pool.at], time2: p.time[p.n - 1], price1: Math.max(pool.price, pool.near), price2: Math.min(pool.price, pool.near), bgColor: `${color}30`, borderColor: color, borderWidth: 1, extend: 'right', text: isHigh ? 'Buy-side' : 'Sell-side', textColor: color, textSize: 'small', textHAlign: 'right' }));
      });
      return { lines, events, boxes };
    },
  },
  {
    id: 'own-liquidation-levels', name: 'Estimated liquidation levels', shortName: 'Liquidations', category: 'Trend', overlay: true, aliases: ['liquidation levels', 'liquidation heatmap', 'liquidity heatmap', 'liquidation map', 'leverage liquidation levels'],
    description: 'Guesses where trades with 25, 50 and 100 times leverage would be closed by force, from candles with high volume.',
    inputs: [num('volume', 'Volume of a candle that counts, times the average', 1.5, 0, 20), int('oldest', 'Drop levels after this many candles', 300, 10, 5000)],
    lines: [line('above', 'Nearest liquidations of shorts', DOWN, { ...STEP, mirror: 'below' }), line('below', 'Nearest liquidations of longs', UP, { ...STEP, mirror: 'above' })], events: pair('signal', 'Longs are liquidated and price closes back', 'Shorts are liquidated and price closes back', 'Liquidated'),
    work: (p, { volume, oldest }) => {
      const lines = { above: empty(p.n), below: empty(p.n) };
      const events = { 'signal-up': never(p.n), 'signal-down': never(p.n) };
      // Some markets have no volume, where the size of the candle has to tell
      const size = p.volume.some(v => v > 0) ? p.volume : trueRange(p);
      const usual = sma(size, 20);
      const strokes: LineDrawingData[] = [];
      ([1, -1] as const).forEach(way => {
        const edge = way > 0 ? p.high : p.low;
        let live: { at: number; price: number; share: number }[] = [];
        for (let i = 0; i < p.n; i++) {
          live = live.filter(l => {
            if (i - l.at > oldest) return false;
            if ((edge[i] - l.price) * way < 0) return true;
            if ((p.close[i] - l.price) * way < 0) events[way > 0 ? 'signal-down' : 'signal-up'][i] = true;
            return false;
          });
          if (size[i] > usual[i] * volume) [25, 50, 100].forEach(share => live.push({ at: i, price: p.close[i] * (1 + way / share), share }));
          lines[way > 0 ? 'above' : 'below'][i] = nearest(live, way > 0);
        }
        live.slice(-24).forEach(l => strokes.push({ time1: p.time[l.at], price1: l.price, time2: p.time[p.n - 1], price2: l.price, color: `${way > 0 ? DOWN : UP}${l.share === 100 ? '50' : l.share === 50 ? '80' : 'b0'}`, width: l.share === 25 ? 2 : 1, style: 'solid' }));
      });
      return { lines, events, strokes };
    },
  },
];
