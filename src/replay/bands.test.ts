// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readStrategy } from './describe';
import { findMarket } from './markets';
import { findSignals, Rule, rulesText } from './recipe';
import { cleanSetup, DEFAULT_SETUP, describedSetup, runStrategy, setupLines } from './strategy';
import type { Candle } from './engine';

const read = (text: string): string[] => {
  const { recipe, setup: said, skipped } = readStrategy(text, findMarket('btc'), 'Africa/Johannesburg');
  const { setup } = describedSetup(DEFAULT_SETUP, recipe.id, said);
  const { buy, sell } = recipe.signals;
  return [
    ...(buy.length > 0 ? [`Buy when ${rulesText(recipe, buy)}`] : []), ...(sell.length > 0 ? [`Sell when ${rulesText(recipe, sell)}`] : []), ...setupLines(setup, recipe),
    ...(said.marketId ? [findMarket(said.marketId).pair] : []), ...(said.timeframeId ? [`${said.timeframeId} candles`] : []),
    ...(skipped.length > 0 ? [`Not understood: ${skipped.join(' | ')}`] : []),
  ];
};

const SYSTEMS: [string, string[]][] = [
  ['when price crosses the micheals bands , if red wait for first candle to be red if bands are red , for short , and green for long , move stoploss to the candel that gives the same entry as system as take profit', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['when price crosses the micheals bands, if its red wait for the first red candle and go short, if its green wait for the first green candle and go long, and move my stoploss to each candle that gives another entry, that is my take profit', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['i use michaels bands. when price crosses them and they are red i wait for the first red candle and i short. when they are green i wait for the first green candle and i buy. my stop goes to the next candle that gives the same entry and thats how i take profit', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['mikes bands. price crosses, bands red, first red candle = short. bands green first green candle = long. sl to candle of next same entry', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['wen price cross micheal bands n bands r green wait 4 first green candel n buy, red sell. move sl to next candel dat gives same entry', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['michaels bands: red bands = short on first red candle after cross, green bands = long on first green candle after cross', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['short if bands are red and first candle after cross is red, long if bands are green and first candle after cross is green (michaels bands)', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['long: price crosses michaels bands, bands green, first green candle. short: price crosses michaels bands, bands red, first red candle. stop: candle that gave entry. tp: next opposite entry', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop beyond the candle that gave the signal',
    'Close on the opposite signal',
  ]],
  ['price crosses michaels bands then wait for the first candle to close red for short or green for long', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where the candle is red',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['if bands are green and price crosses them go long, if bands are red and price crosses them go short', [
    'Buy when price crosses above EMA 21, then on the first candle where price crosses above EMA 12 and EMA 12 is above EMA 21',
    'Sell when price crosses below EMA 21, then on the first candle where price crosses below EMA 12 and EMA 12 is below EMA 21',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['long when green, short when red, michaels bands', [
    'Buy when EMA 12 crosses above EMA 21',
    'Sell when EMA 12 crosses below EMA 21',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['when price crosses the michaels bands go long or short in the direction of the cross, use first candle same colour as bands', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['if michaels bands are green i go long on the first green candle and if they are red i go short on the first red candle', [
    'Buy when EMA 12 crosses above EMA 21, then on the first candle where the candle is green',
    'Sell when EMA 12 crosses below EMA 21, then on the first candle where the candle is red',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['bands are red, price crosses above michaels bands, then first red candle sell. bands are green, price crosses below michaels bands, first green candle buy', [
    'Buy when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['when michaels bands are red, wait for price to pull back to the bands, then sell the first red candle. when green, wait for a pull back to the bands and buy the first green candle. move my stop to each new entry', [
    'Buy when low is below EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when high is above EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['price crosses michaels bands and rsi is above 50, wait for first green candle, buy. opposite for sell. stop below signal candle. tp 3r', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where the candle is green and RSI 14 is above 50',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where the candle is red and RSI 14 is below 50',
    'Stop beyond the candle that gave the signal',
    'Target 3R',
  ]],
  ['when price close above michaels bands and bands green buy. when price close below and bands red sell. exit when bands change colour', [
    'Buy when price crosses above EMA 21, then on the first candle where price crosses above EMA 12 and EMA 12 is above EMA 21',
    'Sell when price crosses below EMA 21, then on the first candle where price crosses below EMA 12 and EMA 12 is below EMA 21',
    'Close buys when EMA 12 crosses below EMA 21',
    'Close sells when EMA 12 crosses above EMA 21',
    'Stop 2 average candles away',
  ]],
  ['when price close above michaels bands and bands green buy. when price close below and bands red sell. exit when price closes back through the bands', [
    'Buy when price crosses above EMA 21, then on the first candle where price crosses above EMA 12 and EMA 12 is above EMA 21',
    'Sell when price crosses below EMA 21, then on the first candle where price crosses below EMA 12 and EMA 12 is below EMA 21',
    'Close buys when price is below EMA 12 and price is below EMA 21',
    'Close sells when price is above EMA 12 and price is above EMA 21',
    'Stop 2 average candles away',
  ]],
  ["michael's bands scalping on 5m nasdaq, only new york session. bands red: sell first red candle after price crosses them. bands green: buy first green candle after price crosses them. stop = signal candle. move stop to each same signal. max 2 trades a day", [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12, then on the first candle where EMA 12 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12, then on the first candle where EMA 12 is below EMA 21 and the candle is red',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
    'Only New York hours, 08:00 to 17:00 New York time',
    'At most 2 trades a day',
    'QQQ',
    '5m candles',
  ]],
  ['ema cloud 9 and 21: when price crosses the cloud and cloud is green, buy first green candle. when cloud is red, sell first red candle', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 9, then on the first candle where EMA 9 is above EMA 21 and the candle is green',
    'Sell when price crosses below EMA 21 and price crosses below EMA 9, then on the first candle where EMA 9 is below EMA 21 and the candle is red',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['michaels bands 9 21. bands green, first green candle, buy. bands red, first red candle, sell', [
    'Buy when EMA 9 crosses above EMA 21, then on the first candle where the candle is green',
    'Sell when EMA 9 crosses below EMA 21, then on the first candle where the candle is red',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when price breaks above Michaels bands and the bands are green. Stop under the bands. Target 3R', [
    'Buy when price crosses above EMA 21, then on the first candle where price crosses above EMA 12 and EMA 12 is above EMA 21',
    'Stop on EMA 21',
    'Target 3R',
  ]],
  ['buy when price crosses above michaels bands. sell when price crosses below michaels bands. move stop loss to the candle of each new same signal', [
    'Buy when price crosses above EMA 21 and price crosses above EMA 12',
    'Sell when price crosses below EMA 21 and price crosses below EMA 12',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['enter when price crosses the bands. red bands short, green bands long', [
    'Buy when price crosses above EMA 21, then on the first candle where price crosses above EMA 12 and EMA 12 is above EMA 21',
    'Sell when price crosses below EMA 21, then on the first candle where price crosses below EMA 12 and EMA 12 is below EMA 21',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy when rsi crosses above 30, move my stop under the next candle that gives the same signal', [
    'Buy when RSI 14 crosses above 30',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['buy when price crosses above 50 ema. when the same signal comes again, move the stop loss below that candle', [
    'Buy when price crosses above EMA 50',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['buy bullish engulfing above the 50 ema. move my stoploss under every new bullish engulfing', [
    'Buy when Engulfing (bullish) appears and price is above EMA 50',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['buy when 9 ema crosses above 21 ema, sell when it crosses below. hold until the opposite signal', [
    'Buy when EMA 9 crosses above EMA 21',
    'Sell when EMA 9 crosses below EMA 21',
    'Stop 2 average candles away',
    'Close on the opposite signal',
  ]],
  ['buy when price closes above the 20 ema and the candle is green. stop at candle low. take profit at next opposite signal', [
    'Buy when price crosses above EMA 20 and price is above open',
    'Close buys when price crosses below EMA 20 and price is below open',
    'Stop beyond the candle that gave the signal',
  ]],
  ['buy when price crosses above the 20 ema. move stop loss to last candle low every candle', [
    'Buy when price crosses above EMA 20',
    'Stop 2 average candles away',
    'Stop follows the last candle',
  ]],
  ['buy when price crosses above 50 ema. stop under the last 3 candles', [
    'Buy when price crosses above EMA 50',
    'Stop beyond the low or high of the last 3 candles',
    'Target 2R',
  ]],
  ['buy when price crosses the 50 ema, wait for the first green candle', [
    'Buy when price crosses above EMA 50, then on the first candle where the candle is green',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy the first green candle after price touches the 50 ema', [
    'Buy when low is below EMA 50 and high is above EMA 50, then on the first candle where the candle is green',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['sell the first red candle after price crosses below the 200 sma, and buy the first green candle after it crosses above. trail my stop behind every new entry candle', [
    'Buy when price crosses above SMA 200, then on the first candle where the candle is green',
    'Sell when price crosses below SMA 200, then on the first candle where the candle is red',
    'Stop beyond the candle that gave the signal',
    'Stop moves beyond each new candle that gives the same signal',
  ]],
  ['buy when price crosses above 50 ema. take profit when I feel good about it', [
    'Buy when price crosses above EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
    'Not understood: i feel good about it',
  ]],
];

describe('systems with coloured bands, and stops that move to new signals', () => {
  it.each(SYSTEMS)('%s', (text, lines) => expect(read(text)).toEqual(lines));

  const filledIn = (text: string) => {
    const { recipe, setup: said, assumed } = readStrategy(text, findMarket('btc'), 'UTC');
    const built = describedSetup(DEFAULT_SETUP, recipe.id, said);
    return { ...built, assumed: [...assumed, ...built.assumed] };
  };
  it('says how it read the way out, and never that there was none when there was', () => {
    const { setup, assumed } = filledIn(SYSTEMS[0][0]);
    expect(setup).toMatchObject({ isStopToSignals: true, targetR: null, stopKind: 'swing', stopSize: 1, exitsOnOpposite: false });
    expect(assumed.join(' ')).toContain('each new candle that gives the same signal moves the stop');
    expect(assumed.join(' ')).not.toContain('2R');
    expect(filledIn('buy when price crosses above 50 ema. take profit when I feel good about it').assumed.join(' ')).toContain('I did not understand your way out');
    expect(filledIn('buy when price crosses above 50 ema').assumed.join(' ')).toContain('You gave no way out');
  });
  it('keeps one kind of moving stop', () => {
    expect(cleanSetup({ isStopToSignals: true, trailR: 2, trail: { kind: 'candles', size: 2 } })).toMatchObject({ isStopToSignals: true, trailR: null, trail: null });
    expect(cleanSetup({ trailR: 2 })).toMatchObject({ isStopToSignals: false, trailR: 2 });
  });
});

describe('rules that wait', () => {
  const dice = (seed: number) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

  it('give one signal for each time it happens, on the first candle that fits', () => {
    let count = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const roll = dice(seed * 7919);
      const walk = () => { let v = 10; return Array.from({ length: 150 }, () => Math.round((v += (roll() - 0.5) * 4))); };
      const values = { a: walk(), b: walk(), c: walk() };
      const rules: Rule[] = [{ left: 'a', test: 'crosses-above', right: 'b', waits: true }, { left: 'a', test: 'crosses-above', right: 'c', waits: true }, { left: 'a', test: 'below', right: 12 }];
      // The same by hand: each crossing is remembered until it is undone or used
      const expected: number[] = [];
      let [overB, overC] = [false, false];
      for (let i = 1; i < 150; i++) {
        const [a, b, c] = [values.a[i], values.b[i], values.c[i]];
        if (a <= b) overB = false; else if (values.a[i - 1] <= values.b[i - 1]) overB = true;
        if (a <= c) overC = false; else if (values.a[i - 1] <= values.c[i - 1]) overC = true;
        if (overB && overC && a < 12) { expected.push(i); overB = false; overC = false; }
      }
      expect(findSignals(rules, values, 150)).toEqual(expected);
      const early = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.slice(0, 90)]));
      expect(findSignals(rules, early, 90)).toEqual(expected.filter(i => i < 90));
      count += expected.length;
    }
    expect(count).toBeGreaterThan(100);
  });
});

describe('a stop that moves to each new signal', () => {
  const candle = (i: number, open: number, high: number, low: number, close: number): Candle => ({ time: i * 3600, open, high, low, close, volume: 1 });
  const candles = [candle(0, 100, 101, 99, 100), candle(1, 100, 103, 98, 102), candle(2, 102, 108, 101, 107), candle(3, 107, 112, 105, 111), candle(4, 111, 113, 104, 112), candle(5, 112, 114, 109, 110), candle(6, 110, 111, 100, 101)];
  const setup = { ...DEFAULT_SETUP, stopKind: 'swing' as const, stopSize: 1, targetR: null, isStopToSignals: true, exitsOnOpposite: false, costPct: 0 };
  const run = (buys: number[], sells: number[] = []) => runStrategy(setup, candles, { buys, sells }, 0, { seconds: 3600 }, 2).trades;

  it('goes to the low of the new candle, from the next one on', () => {
    const [trade] = run([1, 3]);
    expect(trade).toMatchObject({ reason: 'trail', position: { entry: 102, initialStop: 98 }, exit: { price: 105, time: candles[4].time + 3600 } });
    expect(trade.stops.map(s => s.price)).toEqual([98, 105]);
  });
  it('stays for a signal the other way, and never goes back', () => {
    expect(run([1, 2, 4], [5])[0].stops.map(s => s.price)).toEqual([98, 101, 104]);
    expect(run([1], [3, 4])[0].stops.map(s => s.price)).toEqual([98]);
  });
});
