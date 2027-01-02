// Well-known indicators that traders published under a licence that lets others use them.
// The calculations are in lightweight-charts-indicators. Here stands which of them the app
// offers, in plain words, who made them, and which of their signals can be tested.
// No imports: the build reads this file as well.

export const LICENCES = {
  MPL: { name: 'Mozilla Public License 2.0', link: 'https://mozilla.org/MPL/2.0/' },
  BY: { name: 'Creative Commons Attribution 4.0', link: 'https://creativecommons.org/licenses/by/4.0/' },
  MIT: { name: 'MIT licence', link: 'https://opensource.org/license/mit' },
} as const;
export const SOURCE_LINK = 'https://github.com/deepentropy/lightweight-charts-indicators/blob/main/src/community/';

/** Happens on a candle: when one of these alerts of the script goes off, or it draws this shape */
export interface OpenEvent { id: string; title: string; alerts?: string[]; shape?: string }
export interface OpenIndicator {
  id: string;
  name: string;
  shortName: string;
  category: 'Moving Averages' | 'Momentum' | 'Volatility' | 'Volume' | 'Trend' | 'Oscillators' | 'Channels & Bands';
  description: string;
  author: string;
  /** What its author calls it */
  title: string;
  licence: keyof typeof LICENCES;
  aliases?: string[];
  /** The lines that have a value, by what they are called in the app */
  lines?: Record<string, string>;
  events?: OpenEvent[];
  /** Settings that are always like this. They would let it see later candles, or change what it said before. */
  fixed?: Record<string, unknown>;
}

const pair = (up: string, down: string, upTitle = 'Buy signal', downTitle = 'Sell signal', name = 'signal'): OpenEvent[] => [
  { id: `${name}-up`, title: upTitle, alerts: [up] }, { id: `${name}-down`, title: downTitle, alerts: [down] },
];
const shapes = (up: string, down: string): OpenEvent[] => [
  { id: 'signal-up', title: 'Buy signal', shape: up }, { id: 'signal-down', title: 'Sell signal', shape: down },
];
const numbered = (from: number, names: string[]) => Object.fromEntries(names.map((name, i) => [`plot${from + i}`, name]));

export const OPEN: OpenIndicator[] = [
  // Trend
  {
    id: 'alpha-trend', name: 'AlphaTrend', shortName: 'AlphaTrend', category: 'Trend', author: 'KivancOzbilgic', title: 'AlphaTrend', licence: 'MPL',
    description: 'A trend line that stays flat while the market goes sideways, and turns when money flow agrees.',
    lines: { plot0: 'AlphaTrend', plot1: 'AlphaTrend two candles ago' }, events: pair('alert2', 'alert3'),
  },
  {
    id: 'optimized-trend-tracker', name: 'Optimized trend tracker', shortName: 'OTT', category: 'Trend', author: 'KivancOzbilgic', title: 'Optimized Trend Tracker', licence: 'MPL', aliases: ['ott'],
    description: 'A moving average with a trailing line a small percentage away. Their crossing is the signal.',
    lines: { plot0: 'Support line', plot1: 'OTT' }, events: pair('alert4', 'alert5'),
  },
  {
    id: 'profit-maximizer', name: 'Profit maximizer', shortName: 'PMax', category: 'Trend', author: 'KivancOzbilgic', title: 'Profit Maximizer PMax', licence: 'MPL', aliases: ['pmax'],
    description: 'A Supertrend worked out on a moving average instead of on the price, for fewer false turns.',
    lines: { plot1: 'Moving average', plot0: 'PMax' }, events: pair('alert1', 'alert2'),
  },
  {
    id: 'twin-range-filter-visualized', name: 'Twin range filter', shortName: 'Twin range', category: 'Trend', author: 'KivancOzbilgic and colinmck', title: 'Twin Range Filter', licence: 'MPL',
    description: 'Ignores moves smaller than a fast and a slow average range together.',
    lines: { plot0: 'Filter' }, events: pair('alert0', 'alert1'),
  },
  {
    id: 'pivot-point-supertrend', name: 'Pivot point Supertrend', shortName: 'PP Supertrend', category: 'Trend', author: 'LonesomeTheBlue', title: 'Pivot Point SuperTrend', licence: 'MPL',
    description: 'A Supertrend built around the recent highs and lows, which keeps you in a trend longer.',
    lines: { plot0: 'Supertrend' }, events: pair('alert0', 'alert1'),
  },
  {
    id: 'ml-adaptive-supertrend', name: 'Adaptive Supertrend', shortName: 'Adaptive ST', category: 'Trend', author: 'AlgoAlpha', title: 'Machine Learning Adaptive SuperTrend', licence: 'MPL', aliases: ['machine learning supertrend', 'ai supertrend'],
    description: 'A Supertrend that first sorts the market into calm, normal or wild, and keeps a distance to match.',
    lines: { plot0: 'Line in an uptrend', plot1: 'Line in a downtrend' }, events: pair('alert0', 'alert1', 'Turns up', 'Turns down', 'turn'),
  },
  {
    id: 'machine-learning-knn-trend-predictor', name: 'Nearest neighbours trend', shortName: 'kNN trend', category: 'Trend', author: 'tkarolak', title: 'Machine Learning: kNN Trend Predictor', licence: 'MPL', aliases: ['knn', 'k-nearest neighbors'],
    description: 'An average of the past prices that were most like the price now.',
    lines: { plot0: 'kNN line' }, events: pair('alert0', 'alert1'), fixed: { ADJ: true },
  },
  {
    id: 'cdc-actionzone-v3-2020', name: 'Action zone', shortName: 'Action zone', category: 'Trend', author: 'piriya33', title: 'CDC ActionZone V3 2020', licence: 'MPL', aliases: ['cdc action zone', 'cdc actionzone'],
    description: 'Colours candles by where the price is against a 12 and 26 average. Green is buy, red is sell.',
    lines: { plot0: 'Fast average', plot1: 'Slow average' }, events: pair('alert0', 'alert1'),
  },
  {
    id: 'swingarm-atr-trend-indicator', name: 'SwingArm trail', shortName: 'SwingArm', category: 'Trend', author: 'vsnfnd and Duyck', title: 'SwingArm ATR Trend Indicator (Blackflag FTS)', licence: 'MPL', aliases: ['blackflag', 'blackflag fts'],
    description: 'A trailing stop with Fibonacci levels for getting in on a pullback.',
    lines: { plot0: 'Trailing stop', plot1: 'Furthest price', plot2: '61.8% pullback', plot3: '78.6% pullback', plot4: '88.6% pullback' },
    events: [{ id: 'pullback-up', title: 'Pullback to buy', shape: 'triangleUp' }, { id: 'pullback-down', title: 'Pullback to sell', shape: 'triangleDown' }],
  },
  {
    id: 'trader-xo', name: 'Macro trend scanner', shortName: 'Macro trend', category: 'Trend', author: 'btc_charlie', title: '[@btc_charlie] Trader XO Macro Trend Scanner', licence: 'MPL', aliases: ['trader xo'],
    description: 'The 12 and 25 average crossing, a simple way to stay on the right side of a large trend.',
    lines: { fastEMAPlot: 'Fast average', slowEMAPlot: 'Slow average' }, events: pair('alert0', 'alert1', 'Turns up', 'Turns down', 'turn'),
  },
  {
    id: 'trend-targets', name: 'Trend signals with three targets', shortName: 'Trend targets', category: 'Trend', author: 'AlgoAlpha', title: 'Trend Targets', licence: 'MPL', aliases: ['trend targets'],
    description: 'A smoothed Supertrend that draws an entry, a stop and three targets when the trend turns.',
    lines: { plot0: 'Trend line' },
    events: [...pair('alert0', 'alert1', 'Turns up', 'Turns down', 'turn'), { id: 'bounce-up', title: 'Bounces up off the line', alerts: ['alert3'], shape: 'circle:belowBar' }, { id: 'bounce-down', title: 'Bounces down off the line', alerts: ['alert2'], shape: 'circle:aboveBar' }],
  },
  {
    id: 'hema-trend-levels', name: 'HEMA trend levels', shortName: 'HEMA', category: 'Trend', author: 'AlgoAlpha', title: 'HEMA Trend Levels', licence: 'MPL',
    description: 'Two quick averages that mark a level at each crossing, and every time the price tests it again.',
    lines: { plot0: 'Fast line', plot1: 'Slow line' },
    events: [...pair('alert0', 'alert1', 'Turns up', 'Turns down', 'turn'), ...pair('alert2', 'alert3', 'Tests a level from above', 'Tests a level from below', 'test')],
  },
  {
    id: 'fibonacci-trend', name: 'Fibonacci trend', shortName: 'Fib trend', category: 'Trend', author: 'ChartPrime', title: 'Fibonacci Trend', licence: 'MPL',
    description: 'A trend line that draws the Fibonacci levels of the newest move by itself.',
    lines: { plot0: 'Trend line' },
  },
  {
    id: 'accurate-swing-trading', name: 'Swing trading stop', shortName: 'Swing stop', category: 'Trend', author: 'the TradingView community', title: 'Accurate Swing Trading System', licence: 'MPL',
    description: 'Follows the last three highs and lows, and signals when the price closes beyond them.',
    lines: { plot0: 'Trailing line' }, events: pair('alert0', 'alert1'),
  },
  {
    id: 'ichimoku-score-indicator', name: 'Ichimoku score', shortName: 'Ichimoku score', category: 'Trend', author: 'tanayroy', title: 'Ichimoku Score', licence: 'MPL',
    description: 'Adds all the signals of an Ichimoku cloud up to one number, from -100 to 100.',
    lines: { plot5: 'Score' },
  },
  // Support, resistance and patterns
  {
    id: 'support-resistance-channels', name: 'Support and resistance zones', shortName: 'S/R zones', category: 'Trend', author: 'LonesomeTheBlue', title: 'Support Resistance Channels', licence: 'MPL', aliases: ['support and resistance', 'automatic support resistance'],
    description: 'Finds the price zones that turned the market most often, and draws them for you.',
    events: [{ id: 'break-up', title: 'Breaks a resistance zone', alerts: ['alert0'] }, { id: 'break-down', title: 'Breaks a support zone', alerts: ['alert1'] }],
  },
  {
    id: 'support-resistance-with-breaks-and-retests', name: 'Breaks and retests', shortName: 'Break and retest', category: 'Trend', author: 'HoanGhetti', title: 'Breaks and Retests', licence: 'MPL', aliases: ['break and retest', 'retest'],
    description: 'Draws support and resistance, and marks when a level breaks and when the price comes back to it.',
    events: [
      { id: 'break-up', title: 'Breaks resistance', alerts: ['alert3'] }, { id: 'break-down', title: 'Breaks support', alerts: ['alert2'] },
      { id: 'retest-up', title: 'Retests broken resistance', alerts: ['alert6'] }, { id: 'retest-down', title: 'Retests broken support', alerts: ['alert4'] },
    ],
  },
  {
    id: 'retest-support-resistance-signals', name: 'Level retest finder', shortName: 'Retests', category: 'Trend', author: 'ChartPrime', title: 'Support/Resistance Re-test Finder', licence: 'MPL',
    description: 'Waits for the price to come back to a level, and shows which way it leaves.',
    events: [
      { id: 'test-up', title: 'Tests support', alerts: ['alert0'] }, { id: 'test-down', title: 'Tests resistance', alerts: ['alert1'] },
      { id: 'leave-up', title: 'Leaves the level upward', alerts: ['alert7'] }, { id: 'leave-down', title: 'Leaves the level downward', alerts: ['alert6'] },
    ],
  },
  {
    id: 'trendline-breakouts-with-targets', name: 'Trendline breakouts with targets', shortName: 'Trendline targets', category: 'Trend', author: 'ChartPrime', title: 'Trendline Breakouts With Targets', licence: 'MPL',
    description: 'Draws trendlines by itself, and a target and stop when the price breaks one.', events: shapes('labelUp', 'labelDown'),
  },
  {
    id: 'double-top-bottom-ultimate', name: 'Double tops and bottoms', shortName: 'Double top', category: 'Trend', author: 'Trendoscope', title: 'Double Top/Bottom - Ultimate', licence: 'MPL', aliases: ['double top', 'double bottom'],
    description: 'Finds two highs or two lows at about the same price, and marks when the pattern is confirmed.',
    events: [
      { id: 'found-up', title: 'Finds a double bottom', alerts: ['alert0'] }, { id: 'found-down', title: 'Finds a double top', alerts: ['alert3'] },
      { id: 'confirmed-up', title: 'Double bottom confirmed', alerts: ['alert1'] }, { id: 'confirmed-down', title: 'Double top confirmed', alerts: ['alert4'] },
    ],
  },
  {
    id: 'multi-zigzag-harmonic-patterns', name: 'Harmonic patterns finder', shortName: 'Harmonics', category: 'Trend', author: 'Trendoscope', title: 'Multi ZigZag Harmonic Patterns', licence: 'MPL', aliases: ['harmonic patterns', 'gartley', 'butterfly', 'crab', 'shark', 'cypher', 'three drives'],
    description: 'Finds Gartley, bat, butterfly, crab, shark, cypher, three drives and more by itself.',
    events: [{ id: 'found', title: 'Finds a harmonic pattern', alerts: ['alert0'] }],
  },
  {
    id: 'elliot-wave-impulse', name: 'Elliott impulse finder', shortName: 'Elliott', category: 'Trend', author: 'Trendoscope', title: 'Elliot Wave - Impulse', licence: 'MPL', aliases: ['elliott wave'],
    description: 'Looks for the five waves of an Elliott impulse, and draws an entry, a stop and targets.',
    events: [{ id: 'found', title: 'Finds an impulse', alerts: ['alert0'] }],
  },
  // Averages
  {
    id: 'bull-market-support-band', name: 'Bull market support band', shortName: 'Support band', category: 'Moving Averages', author: 'zkdev', title: 'Bull Market Support Band (20w SMA, 21w EMA)', licence: 'MPL', aliases: ['bmsb'],
    description: 'The 20 and 21 week averages. Bitcoin tends to stay above them in a bull market.',
    lines: { plot0: '20 week average', plot1: '21 week average' },
  },
  {
    id: 'madrid-ma-ribbon', name: 'Madrid ribbon', shortName: 'Madrid', category: 'Moving Averages', author: 'Madrid', title: 'Madrid Moving Average Ribbon', licence: 'MPL',
    description: 'Eighteen averages from 5 to 90 candles. All green is a strong uptrend, all red a strong downtrend.',
    lines: numbered(0, Array.from({ length: 18 }, (_, i) => `Average of ${5 * (i + 1)}`)),
  },
  {
    id: 'redk-magic-ribbon', name: 'Magic ribbon', shortName: 'Magic ribbon', category: 'Moving Averages', author: 'RedKTrader', title: 'RedK Magic Ribbon', licence: 'MPL', aliases: ['redk'],
    description: 'Two smooth averages that agree before they change colour.',
    lines: { plot0: 'Fast line', plot1: 'Slow line' }, events: [...pair('alert0', 'alert1', 'Fast line turns up', 'Fast line turns down', 'fast'), ...pair('alert2', 'alert3', 'Slow line turns up', 'Slow line turns down', 'slow')],
  },
  {
    id: 'jurik-moving-average', name: 'Jurik-style average', shortName: 'JMA', category: 'Moving Averages', author: 'everget', title: 'Jurik Moving Average', licence: 'MIT', aliases: ['jma', 'jurik'],
    description: 'A very smooth average with little delay. A public stand-in for the paid original.',
    lines: { plot0: 'JMA' }, events: pair('alert0', 'alert1', 'Turns up', 'Turns down', 'turn'),
  },
  {
    id: 'zlsma', name: 'Zero lag least squares average', shortName: 'ZLSMA', category: 'Moving Averages', author: 'veryfid', title: 'ZLSMA - Zero Lag LSMA', licence: 'MPL', aliases: ['zlsma'],
    description: 'A least squares average with its delay taken out. Often used with a Chandelier exit.', lines: { plot0: 'ZLSMA' },
  },
  {
    id: 'kalman-vwap-filter', name: 'Kalman VWAP', shortName: 'Kalman', category: 'Moving Averages', author: 'BackQuant', title: 'Kalman VWAP Filter', licence: 'MPL', aliases: ['kalman filter'],
    description: 'A volume weighted price cleaned with a Kalman filter, as used to follow noisy signals.',
    lines: { plot0: 'Kalman line' }, events: pair('alert0', 'alert1', 'Turns up', 'Turns down', 'turn'),
  },
  // Bands
  {
    id: 'ott-bands', name: 'Optimized trend tracker bands', shortName: 'OTT bands', category: 'Channels & Bands', author: 'KivancOzbilgic', title: 'Optimized Trend Tracker Bands', licence: 'MPL',
    description: 'The optimized trend tracker with bands for where a move is stretched.',
    lines: { ottMain: 'OTT', ottUpper: 'Upper band', ottUpperHalf: 'Upper half band', ottLower: 'Lower band', ottLowerHalf: 'Lower half band' },
  },
  {
    id: 'rmi-trend-sniper', name: 'RMI trend sniper', shortName: 'RMI sniper', category: 'Channels & Bands', author: 'TZack88', title: 'RMI Trend Sniper', licence: 'MPL',
    description: 'A coloured range that appears while momentum and money flow agree on a direction.',
    lines: { plot4: 'Top of the range', plot5: 'Bottom of the range' }, events: pair('alert0', 'alert1'),
  },
  // Momentum
  {
    id: 'otto', name: 'Trend tracker oscillator', shortName: 'OTTO', category: 'Oscillators', author: 'KivancOzbilgic', title: 'Optimized Trend Tracker Oscillator OTTO', licence: 'MPL', aliases: ['otto'],
    description: 'The optimized trend tracker on a fast average, for quicker signals.', lines: { hott: 'HOTT', lott: 'LOTT' }, events: pair('alert0', 'alert1'),
  },
  {
    id: 'stochastic-ott', name: 'Stochastic trend tracker', shortName: 'SOTT', category: 'Oscillators', author: 'KivancOzbilgic', title: 'Stochastic Optimized Trend Tracker', licence: 'MPL', aliases: ['sott'],
    description: 'A slow stochastic with its own trailing line.', lines: { plot0: 'Stochastic', plot1: 'OTT' }, events: pair('alert1', 'alert2'),
  },
  {
    id: 'pmax-on-rsi-with-tillson-t3', name: 'Profit maximizer on RSI', shortName: 'PMax RSI', category: 'Oscillators', author: 'KivancOzbilgic', title: 'PMax on Rsi w T3', licence: 'MPL',
    description: 'A trailing line around a smoothed RSI.', lines: { plot0: 'RSI', plot1: 'T3', plot2: 'PMax' }, events: pair('alert1', 'alert2'),
  },
  {
    id: 'forecast-oscillator', name: 'Forecast oscillator', shortName: 'FOSC', category: 'Oscillators', author: 'KivancOzbilgic', title: 'Forecast Oscillator', licence: 'MPL', aliases: ['tushar chande'],
    description: 'How far the price is from where a straight line through the last candles said it would be.', lines: { plot0: 'Forecast oscillator' },
  },
  {
    id: 'macd-reloaded', name: 'MACD with eleven averages', shortName: 'MACD+', category: 'Momentum', author: 'KivancOzbilgic', title: 'MACD ReLoaded', licence: 'MPL', aliases: ['macd reloaded'],
    description: 'A MACD that works with any of eleven kinds of average.', lines: { macd: 'MACD', trigger: 'Signal line', histogram: 'Histogram' },
  },
  {
    id: 'rsi-tops-bottoms', name: 'RSI tops and bottoms', shortName: 'RSI tops', category: 'Momentum', author: 'LonesomeTheBlue', title: 'RSI Tops and Bottoms', licence: 'MPL',
    description: 'Marks when RSI fails to confirm a new high or low outside its bands.',
    lines: { rsi: 'RSI' }, events: pair('alert0', 'alert1', 'Divergence at a low', 'Divergence at a high', 'divergence'),
  },
  {
    id: 'rsi-trendlines-with-breakouts', name: 'RSI trendlines', shortName: 'RSI lines', category: 'Momentum', author: 'HoanGhetti', title: 'RSI Trendlines with Breakouts', licence: 'MPL',
    description: 'Draws trendlines on RSI, and marks when it breaks one, often before the price does.',
    lines: { plot0: 'RSI' }, events: pair('alert3', 'alert1', 'Breaks a falling line', 'Breaks a rising line', 'break'),
  },
  {
    id: 'ml-rsi', name: 'Learning RSI', shortName: 'Learning RSI', category: 'Momentum', author: 'BullVision', title: 'Machine Learning RSI', licence: 'MPL', aliases: ['machine learning rsi', 'ai rsi'],
    description: 'An RSI that works out its own overbought and oversold levels from the last moves.', lines: { plot0: 'RSI', plot1: 'Overbought level', plot2: 'Oversold level' },
  },
  {
    id: 'rsi-cyclic-smoothed-v2', name: 'Cyclic smoothed RSI', shortName: 'cRSI', category: 'Momentum', author: 'Lars von Thienen (WhenToTrade)', title: 'RSI cyclic smoothed', licence: 'BY', aliases: ['crsi'],
    description: 'An RSI tuned to the market’s rhythm, with bands that move along.', lines: { plot2: 'Cyclic RSI', plot1: 'Upper band', plot0: 'Lower band' },
  },
  {
    id: 'reflex-trendflex', name: 'Reflex and Trendflex', shortName: 'Reflex', category: 'Oscillators', author: 'e2e4, after John Ehlers', title: 'Reflex & Trendflex', licence: 'MPL', aliases: ['ehlers', 'trendflex'],
    description: 'Two of John Ehlers’ oscillators with almost no delay: one for turns, one for trends.',
    lines: { plot0: 'Reflex', plot1: 'Trendflex' }, events: pair('alert2', 'alert3', 'Reflex crosses above zero', 'Reflex crosses below zero', 'reflex'),
  },
  {
    id: 'voss-predictive-filter', name: 'Voss predictive filter', shortName: 'Voss', category: 'Oscillators', author: 'e2e4, after John Ehlers', title: 'Voss Predictive Filter', licence: 'MPL', aliases: ['ehlers'],
    description: 'Looks for the rhythm of the market and tries to turn a little before the price.',
    lines: { plot0: 'Voss', plot1: 'Filter' }, events: pair('alert2', 'alert3', 'Crosses above zero', 'Crosses below zero', 'zero'),
  },
  {
    id: 'ehlers-reverse-ema', name: 'Ehlers reverse EMA', shortName: 'Reverse EMA', category: 'Oscillators', author: 'AlgoCollective, after John Ehlers', title: 'Ehlers Reverse EMA', licence: 'MPL', aliases: ['ehlers'],
    description: 'An average run forward and back again, which leaves only the swings.', lines: { plot0: 'Reverse EMA', plot1: 'Average' },
  },
  {
    id: 'trend-trigger-factor', name: 'Trend trigger factor', shortName: 'TTF', category: 'Oscillators', author: 'LazyBear, after M.H. Pee', title: 'Trend Trigger Factor', licence: 'MIT', aliases: ['ttf'],
    description: 'Compares buying and selling power. Above 100 is an uptrend, below -100 a downtrend.', lines: { plot0: 'TTF' },
  },
  {
    id: 'stochastic-heat-map', name: 'Stochastic heat map', shortName: 'Heat map', category: 'Momentum', author: 'Violent', title: 'Stochastic Heat Map', licence: 'MPL',
    description: '28 stochastics in one, from fast to slow.', lines: { fast: 'Fast', slow: 'Slow' },
  },
  {
    id: 'ichimoku-oscillator', name: 'Ichimoku oscillator', shortName: 'Ichimoku osc', category: 'Momentum', author: 'the TradingView community', title: 'Ichimoku Oscillator', licence: 'MPL',
    description: 'An Ichimoku cloud as one line around zero.', lines: { plot3: 'Oscillator', plot4: 'Average' }, events: shapes('triangleUp', 'triangleDown'),
  },
  // Volume
  {
    id: 'redk-everex', name: 'Effort against result', shortName: 'EVEREX', category: 'Volume', author: 'RedKTrader', title: 'RedK Effort Versus Results Explorer', licence: 'MPL', aliases: ['everex', 'redk'],
    description: 'Compares how much volume went in with how far the price went, as Wyckoff taught.',
    lines: { plot5: 'Flow', plot4: 'Signal line' }, events: pair('alert0', 'alert1', 'Flow crosses above zero', 'Flow crosses below zero', 'zero'),
  },
  {
    id: 'redk-tpx', name: 'Trader pressure index', shortName: 'TPX', category: 'Momentum', author: 'RedKTrader', title: 'RedK Trader Pressure Index', licence: 'MPL', aliases: ['tpx', 'redk'],
    description: 'Whether buyers or sellers push the highs and lows, and how hard.',
    lines: { plot0: 'Buying pressure', plot1: 'Selling pressure', plot2: 'Net pressure' },
  },
  {
    id: 'redk-vol-weighted-rsi', name: 'Volume weighted RSI', shortName: 'Volume RSI', category: 'Momentum', author: 'RedKTrader', title: 'RedK Vol_Weighted RSI', licence: 'MPL', aliases: ['redk'],
    description: 'An RSI in which candles with more volume count for more.', lines: { plot1: 'RSI', plot2: 'Smooth RSI' },
  },
  {
    id: 'volume-positive-negative', name: 'Volume positive negative', shortName: 'VPN', category: 'Volume', author: 'LevelUpTools, after Markos Katsanos', title: 'Volume Positive Negative (VPN)', licence: 'MPL', aliases: ['vpn', 'katsanos'],
    description: 'Finds breakouts with real volume behind them. Above 10 is a buy in the original article.', lines: { plot1: 'VPN', plot2: 'Average' },
  },
  {
    id: 'volume-linreg-trend', name: 'Volume backed trend', shortName: 'Volume trend', category: 'Volume', author: 'LonesomeTheBlue', title: 'Volume-Supported Linear Regression Trend', licence: 'MPL',
    description: 'The slope of price and of volume together, short and long term.', lines: { plot0: 'Short term', plot1: 'Long term' },
  },
  {
    id: 'wyckoff-effort-vs-result', name: 'Wyckoff absorption', shortName: 'Wyckoff', category: 'Volume', author: 'TradeTechanalysis', title: 'Wyckoff Effort vs. Result', licence: 'MPL', aliases: ['wyckoff'],
    description: 'Marks candles with a lot of volume and little progress, where large traders may be at work.', lines: { plot0: 'Accumulation level', plot1: 'Distribution level' },
  },
  {
    id: 'banker-fund-flow', name: 'Large money flow', shortName: 'Banker flow', category: 'Oscillators', author: 'blackcat1402', title: 'L3 Banker Fund Flow Trend Oscillator', licence: 'MPL', aliases: ['banker fund flow', 'blackcat'],
    description: 'Popular in Asia. Guesses from the price alone when large money comes in and goes out.', events: [{ id: 'entry-up', title: 'Large money comes in', alerts: ['alert0'] }],
  },
];
