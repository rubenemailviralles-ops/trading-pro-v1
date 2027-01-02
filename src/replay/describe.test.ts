// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readStrategy } from './describe';
import { findMarket } from './markets';
import { rulesText } from './recipe';
import { correct, distance } from './spelling';
import { DEFAULT_SETUP, describedSetup, setupLines } from './strategy';

/** What a description comes to, a line for each thing that it says */
const read = (text: string): string[] => {
  const { recipe, setup: said, skipped, untestable } = readStrategy(text, findMarket('btc'), 'Africa/Johannesburg');
  const { setup } = describedSetup(DEFAULT_SETUP, recipe.id, said);
  const { buy, sell } = recipe.signals;
  return [
    ...(buy.length > 0 ? [`Buy when ${rulesText(recipe, buy)}`] : []), ...(sell.length > 0 ? [`Sell when ${rulesText(recipe, sell)}`] : []), ...setupLines(setup, recipe),
    ...(said.marketId ? [findMarket(said.marketId).pair] : []), ...(said.timeframeId ? [`${said.timeframeId} candles`] : []), ...(said.riskPct ? [`Risk ${said.riskPct}%`] : []),
    ...(skipped.length > 0 ? [`Not understood: ${skipped.join(' | ')}`] : []), ...(untestable.length > 0 ? [`Not testable: ${untestable.join(' | ')}`] : []),
  ];
};

// Written the way people write: in a hurry, in one breath, as a list or with spelling mistakes
const DESCRIPTIONS: [string, string[]][] = [
  ['buy when rsi crosses above 30. stop 2 atr, trailing stop 1%', ['Buy when RSI 14 crosses above 30', 'Stop 2 average candles away', 'Stop trails by 1%']],
  ['buy when rsi crosses above 30. trail stop 3 atr, stop loss 2%', ['Buy when RSI 14 crosses above 30', 'Stop 2% away', 'Stop trails by 3 average ranges']],
  ['buy when rsi crosses above 30. stop 1 atr and trail my stop behind swing lows', ['Buy when RSI 14 crosses above 30', 'Stop 1 average candle away', 'Stop follows the swings']],
  ['buy when rsi crosses above 30. stop 1%, trail stop below the low of the last 3 candles', ['Buy when RSI 14 crosses above 30', 'Stop 1% away', 'Stop follows the last 3 candles']],
  ['buy when the 9 ema crosses above the 21 ema, sell when it crosses below. stop loss 2 atr, take profit 1:2', [
    'Buy when EMA 9 crosses above EMA 21',
    'Sell when EMA 9 crosses below EMA 21',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['by when rsi is bellow 30 and prise is abuv the 200 ema. sell wen rsi is abov 70 and price is under the 200 ema. stop los 1.5% take proffit 3%', [
    'Buy when RSI 14 is below 30 and price is above EMA 200',
    'Sell when RSI 14 is above 70 and price is below EMA 200',
    'Stop 1.5% away',
    'Target 3% away',
  ]],
  ['I trade gold on the 15 min chart during london session. I wait for price to brake the previous day high then I buy. For sells the opposite. My stop goes below the last swing low and I target 1:3. I risk 1% per trade and move to breakeven at 1R. Max 2 trades a day.', [
    'Buy when price crosses above yesterday’s high',
    'Sell when price crosses below yesterday’s low',
    'Stop beyond the low or high of the last 10 candles',
    'Target 3R',
    'Stop to break even at 1R',
    'Only London hours, 08:00 to 17:00 London time',
    'At most 2 trades a day',
    'XAU/USD',
    '15m candles',
    'Risk 1%',
  ]],
  ['My system: trend is up when 50 ema is above 200 ema. Wait for a pullback to the 50 ema, then buy when a bullish engulfing candle forms. SL below the candle low, TP 2R. Vice versa for sells.', [
    'Buy when low is below EMA 50 in the last 10 candles and price is above EMA 50 in the last 10 candles and Engulfing (bullish) appears and EMA 50 is above EMA 200',
    'Sell when high is above EMA 50 in the last 10 candles and price is below EMA 50 in the last 10 candles and Engulfing (bearish) appears and EMA 50 is below EMA 200',
    'Stop beyond the candle that gave the signal',
    'Target 2R',
  ]],
  ["Buy setup:\n- price above 200 EMA\n- RSI crosses above 50\n- MACD crosses above signal line\nSell setup:\n- price below 200 EMA\n- RSI crosses below 50\n- MACD crosses below signal line\nStop loss: 1.5 ATR\nTake profit: 3 ATR", [
    'Buy when price is above EMA 200 and RSI 14 crosses above 50 and MACD 12 crosses above MACD 12, Signal line',
    'Sell when price is below EMA 200 and RSI 14 crosses below 50 and MACD 12 crosses below MACD 12, Signal line',
    'Stop 1.5 average candles away',
    'Target 2R',
  ]],
  ['only long. entry when stochastic oversold and crosses up. exit when rsi overbought or price closes below 20 sma. stop 50 pips', [
    'Buy when Stoch 14, %K is below 20 and Stoch 14, %K crosses above Stoch 14, %D',
    'Close buys when RSI 14 is above 70, or price crosses below SMA 20',
    'Stop 50 pips away',
  ]],
  ['On H4 look for the trend with the 200 ema. On M15 enter long when price touches the 20 ema and closes green. stop 30 pips, target 60 pips', [
    'Buy when low is below EMA 20 and high is above EMA 20 and price is above open and price is above 4h EMA 200',
    'Stop 30 pips away',
    'Target 60 pips away',
    '15m candles',
  ]],
  ['Buy when price touches the lower bollinger band and rsi below 30. close the trade when price hits the middle band. sell when price touches upper band and rsi above 70, exit at middle band', [
    'Buy when low is below BB 20, Lower and RSI 14 is below 30',
    'Sell when high is above BB 20, Upper and RSI 14 is above 70',
    'Close buys when high is above BB 20, Basis',
    'Close sells when low is below BB 20, Basis',
    'Stop 2 average candles away',
  ]],
  ['i use smart money concepts. i wait for liquidity sweep then bos and i enter on the fvg. sl below the sweep low tp 1:3. only trade new york session. no trading on fridays', [
    'Buy when low is below lowest low of the last 20 candles in the last 10 candles and price is above lowest low of the last 20 candles in the last 10 candles and price crosses above highest high of the last 20 candles in the last 10 candles and bullish fair value gap appears',
    'Sell when high is above highest high of the last 20 candles in the last 10 candles and price is below highest high of the last 20 candles in the last 10 candles and price crosses below lowest low of the last 20 candles in the last 10 candles and bearish fair value gap appears',
    'Stop beyond the low or high of the last 10 candles',
    'Target 3R',
    'Only New York hours, 08:00 to 17:00 New York time',
    'Not on Friday',
  ]],
  ['buy when 9ema>21ema>50ema and adx>25 with high volume. trailing stop 1R. exit on opposite signal', [
    'Buy when EMA 9 is above EMA 21 and EMA 21 is above EMA 50 and ADX 14 is above 25 and volume is above average volume of 20 candles',
    'Close buys when EMA 9 is below EMA 21 and EMA 21 is below EMA 50 and ADX 14 is above 25 and volume is above average volume of 20 candles',
    'Stop 2 average candles away',
    'Stop trails 1R behind',
  ]],
  ['Buy at order block with divergence on rsi, rsi under 40', [
    'Buy when price comes back to a bullish order block in the last 20 candles and bullish divergence with RSI 14 and RSI 14 is below 40',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['when the macd histogram turns green and price is above the cloud buy. when the macd histogram turns red and price is below the cloud sell. use bitcoin 4h for the last 2 years', [
    'Buy when MACD 12, Histogram crosses above 0 and price is above Ichimoku 9, Leading Span A and price is above Ichimoku 9, Leading Span B',
    'Sell when MACD 12, Histogram crosses below 0 and price is below Ichimoku 9, Leading Span A and price is below Ichimoku 9, Leading Span B',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
    'BTC/USD',
    '4h candles',
  ]],
  ["long: ema 10 cross over ema 30 or rsi crosses above 30. short: ema 10 cross under ema 30. don't buy when rsi is above 70. close after 20 candles", [
    'Buy when EMA 10 crosses above EMA 30 and RSI 14 is below 70, or RSI 14 crosses above 30 and RSI 14 is below 70',
    'Sell when EMA 10 crosses below EMA 30',
    'Stop 2 average candles away',
    'Close on the opposite signal',
    'Close after 20 candles',
  ]],
  ['Buy when price breaks above the high of the last 20 candles. exit when price breaks below the low of the last 10 candles. stop loss 2 x atr. start with $5000 and risk 2%', [
    'Buy when price crosses above highest high of the last 20 candles',
    'Close buys when price crosses below lowest low of the last 10 candles',
    'Stop 2 average candles away',
    'Risk 2%',
  ]],
  ['supertrend buy when it turns green sell when it turns red take half off at 1R trail the rest with 20 ema', [
    'Buy when price crosses above Supertrend 10',
    'Sell when price crosses below Supertrend 10',
    'Close buys when price crosses below EMA 20',
    'Close sells when price crosses above EMA 20',
    'Stop 2 average candles away',
    'Close 50% of the trade at 1R',
  ]],
  ['if the candle closes above resistance with strong volume i go long, if the candle closes below support i go short, sl 20 pips, rr 1:2, eurusd 5m, from 9am to 5pm', [
    'Buy when price crosses above highest high of the last 20 candles and volume is above average volume of 20 candles',
    'Sell when price crosses below lowest low of the last 20 candles',
    'Stop 20 pips away',
    'Target 2R',
    'Only 09:00 to 17:00 Johannesburg time',
    'EUR/USD',
    '5m candles',
  ]],
  ['buy on hammer or bullish engulfing at support while rsi between 30 and 50; stop below signal candle; target 2.5r', [
    'Buy when Hammer (bullish) appears and low is below lowest low of the last 20 candles and RSI 14 is above 30 and RSI 14 is below 50, or Engulfing (bullish) appears and low is below lowest low of the last 20 candles and RSI 14 is above 30 and RSI 14 is below 50',
    'Stop beyond the candle that gave the signal',
    'Target 2.5R',
  ]],
  ['I buy when the rssi drops undr thirty and i sel when it gose over seventy', [
    'Buy when RSI 14 crosses below 30',
    'Sell when RSI 14 crosses above 70',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['go long when price bounces off the 50 ema and the 50 ema is rising, short when price rejects the 50 ema and it is falling', [
    'Buy when low is below EMA 50 and price is above EMA 50 and EMA 50 is rising',
    'Sell when high is above EMA 50 and price is below EMA 50 and EMA 50 is falling',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Strategy for nasdaq: buy when golden cross happens. close when death cross.', [
    'Buy when SMA 50 crosses above SMA 200',
    'Close buys when SMA 50 crosses below SMA 200',
    'Stop 2 average candles away',
    'QQQ',
  ]],
  ['Entry rules: 1. Price must be above the 200 EMA on the 4 hour chart. 2. On the 15 minute chart wait for RSI to go below 40. 3. Enter a buy when RSI crosses back above 40. Exit rules: close the trade when RSI reaches 70 or when price closes under the 50 EMA. Risk management: risk 0.5% of my account per trade, stop loss 1%, take profit 2%.', [
    'Buy when RSI 14 crosses above 40 and price is above 4h EMA 200 and RSI 14 crosses below 40 in the last 10 candles',
    'Close buys when RSI 14 crosses above 70, or price crosses below EMA 50',
    'Stop 1% away',
    'Target 2% away',
    '15m candles',
    'Risk 0.5%',
  ]],
  ['so basically i look at the 1 hour chart and if the 20 ema is above the 50 ema its a uptrend and i only look for buys. then i go to 5 min and wait for the price to come back to the 20 ema and when a green candle closes i buy. my stoploss is 10 pips and take profit is 20 pips', [
    'Buy when low is below EMA 20 and high is above EMA 20 and price is above open and 1h EMA 20 is above 1h EMA 50',
    'Stop 10 pips away',
    'Target 20 pips away',
    '5m candles',
  ]],
  ['Uptrend when price above 200 sma, downtrend when price below 200 sma. Buy when rsi crosses above 30. Sell when rsi crosses below 70.', [
    'Buy when RSI 14 crosses above 30 and price is above SMA 200',
    'Sell when RSI 14 crosses below 70 and price is below SMA 200',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy the breakout of the asian session high', [
    'Buy when price crosses above high of the Asian session',
    'Stop 2 average candles away',
    'Target 2R',
    '15m candles',
  ]],
  ['scalping strategy 1m, ema 9 & ema 21 & vwap. Long if price > vwap and ema 9 crosses above ema 21. Short if price < vwap and ema 9 crosses below ema 21. SL 0.3% TP 0.6%', [
    'Buy when price is above VWAP and EMA 9 crosses above EMA 21',
    'Sell when price is below VWAP and EMA 9 crosses below EMA 21',
    'Stop 0.3% away',
    'Target 0.6% away',
    '1m candles',
  ]],
  ['We enter buys when CCI crosses above -100 and we exit when CCI crosses below 100', [
    'Buy when CCI 20 crosses above -100',
    'Close buys when CCI 20 crosses below 100',
    'Stop 2 average candles away',
  ]],
  ['Donchian breakout: buy when price breaks the upper donchian 20, sell when price breaks the lower donchian 20, trailing stop of 2 atr', [
    'Buy when price crosses above the DC 20, Upper one candle earlier',
    'Sell when price crosses below the DC 20, Lower one candle earlier',
    'Stop 2 average candles away',
    'Stop trails 1R behind',
  ]],
  ['i want to buy when there is 3 green candles in a row and sell when 3 red candles in a row', [
    'Buy when 3 green candles in a row',
    'Sell when 3 red candles in a row',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['bollinger bands 20 and rsi 14. if price closes below the lower band and rsi is less than 30 buy. if price closes above the upper band and rsi is greater than 70 sell. target is the middle band. stop loss 1 atr', [
    'Buy when price crosses below BB 20, Lower and RSI 14 is below 30',
    'Sell when price crosses above BB 20, Upper and RSI 14 is above 70',
    'Close buys when high is above BB 20, Basis',
    'Close sells when low is below BB 20, Basis',
    'Stop 1 average candle away',
  ]],
  ['buy when the macd line crosses the signal line below zero and price is above ema200. stop at swing low. target twice the risk', [
    'Buy when MACD 12 crosses above MACD 12, Signal line and MACD 12 is below 0 and price is above EMA 200',
    'Stop beyond the low or high of the last 10 candles',
    'Target 2R',
  ]],
  ['no trades on weekends. trade only between 14:00 and 18:00 london time. buy when parabolic sar flips bullish, sell when it flips bearish', [
    'Buy when price crosses above SAR',
    'Sell when price crosses below SAR',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
    'Only 14:00 to 18:00 London time',
    'Not on Sunday, Saturday',
  ]],
  ['Enter long when the price crosses over the 20 day high, exit after 10 days', [
    'Buy when price crosses above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Close after 10 candles',
    '1d candles',
  ]],
  ['Buy when rsi divergance and price at suport. Sell when price at resistence', [
    'Buy when bullish divergence with RSI 14 in the last 20 candles and low is below lowest low of the last 20 candles',
    'Sell when high is above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['if rsi is under 30 buy if rsi is over 70 sell', [
    'Buy when RSI 14 is below 30',
    'Sell when RSI 14 is above 70',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy wen ema 9 croses abov ema 21 nd rsi is abov 50 , sel wen ema 9 croses belo ema 21 nd rsi is belo 50 , stp los 2 atr , tak profit 3R , risk 1 persent', [
    'Buy when EMA 9 crosses above EMA 21 and RSI 14 is above 50',
    'Sell when EMA 9 crosses below EMA 21 and RSI 14 is below 50',
    'Stop 2 average candles away',
    'Target 3R',
    'Risk 1%',
  ]],
  ['Long entry: 8 EMA > 21 EMA, price pulls back to 21 EMA, bullish pin bar. Short entry: 8 EMA < 21 EMA, price pulls back to 21 EMA, bearish pin bar. Stop under pin bar. Target 2x risk.', [
    'Buy when EMA 8 is above EMA 21 and low is below EMA 21 and price is above EMA 21 and bullish pin bar',
    'Sell when EMA 8 is below EMA 21 and high is above EMA 21 and price is below EMA 21 and bearish pin bar',
    'Stop on the far side of what gave the signal',
    'Target 2R',
  ]],
  ['buy when volume is higher than average and the candle closes above the previous candle high', [
    'Buy when volume is above average volume of 20 candles and price crosses above previous candle’s high',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['open a buy order when adx is above 25 and +di crosses above -di. open a sell order when adx above 25 and -di crosses above +di', [
    'Buy when ADX 14 is above 25 and DMI 14, +DI crosses above DMI 14, -DI',
    'Sell when ADX 14 is above 25 and DMI 14, -DI crosses above DMI 14, +DI',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['price above kumo and tenkan crosses above kijun then buy, reverse for sells', [
    'Buy when price is above Ichimoku 9, Leading Span A and price is above Ichimoku 9, Leading Span B and Ichimoku 9, Conversion Line crosses above Ichimoku 9, Base Line',
    'Sell when price is below Ichimoku 9, Leading Span A and price is below Ichimoku 9, Leading Span B and Ichimoku 9, Conversion Line crosses below Ichimoku 9, Base Line',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when price drops 5%', [
    'Buy when price change over 24 hours, in %, is below -5',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when stoch rsi k crosses above d under 20 and sell when k crosses below d above 80', [
    'Buy when Stoch RSI 3, K crosses above Stoch RSI 3, D and Stoch RSI 3, K is below 20',
    'Sell when Stoch RSI 3, K crosses below Stoch RSI 3, D and Stoch RSI 3, K is above 80',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['My strategy is called the london breakout. I mark the previous day high and low. When price sweeps the previous day low and closes back above it I go long. When price sweeps the previous day high and closes back below it I go short. Stop loss goes above/below the wick. Take profit 1:2. I only trade gold, 15m.', [
    'Buy when low is below yesterday’s low and price is above yesterday’s low',
    'Sell when high is above yesterday’s high and price is below yesterday’s high',
    'Stop beyond the candle that gave the signal',
    'Target 2R',
    'XAU/USD',
    '15m candles',
  ]],
  ['I use 3 EMAs: 9, 21 and 200. When all are stacked bullish I wait for a pull back to the 21 and enter at the close of a bullish candle. TP is 1.5R', [
    'Buy when EMA 9 is above EMA 21 and EMA 21 is above EMA 200 and low is below EMA 21 and price is above EMA 21 and price is above open',
    'Sell when EMA 9 is below EMA 21 and EMA 21 is below EMA 200 and high is above EMA 21 and price is below EMA 21 and price is below open',
    'Stop 2 average candles away',
    'Target 1.5R',
  ]],
  ['first i check the daily trend using 200 ema, if price is above i only buy and if price is below i only sell. on 1h i wait for rsi to be oversold for buys and overbought for sells. sl 1 atr tp 2 atr', [
    'Buy when RSI 14 is below 30 and price is above 1D EMA 200',
    'Sell when RSI 14 is above 70 and price is below 1D EMA 200',
    'Stop 1 average candle away',
    'Target 2R',
    '1h candles',
  ]],
  ['Buy when RSI < 30 AND price < lower BB. Sell when RSI > 70 AND price > upper BB. SL: 2%. TP: 4%.', [
    'Buy when RSI 14 is below 30 and price is below BB 20, Lower',
    'Sell when RSI 14 is above 70 and price is above BB 20, Upper',
    'Stop 2% away',
    'Target 4% away',
  ]],
  ['I am a trend trader. I buy when 20ema cross 50ema to the upside and sell when 20ema cross 50ema to the downside', [
    'Buy when EMA 20 crosses above EMA 50',
    'Sell when EMA 20 crosses below EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['enter when macd crosses up and rsi over 50, exit when macd crosses down', [
    'Buy when MACD 12 crosses above MACD 12, Signal line and RSI 14 is above 50',
    'Sell when MACD 12 crosses below MACD 12, Signal line and RSI 14 is below 50',
    'Close buys when MACD 12 crosses below MACD 12, Signal line',
    'Close sells when MACD 12 crosses above MACD 12, Signal line',
    'Stop 2 average candles away',
  ]],
  ['rsi 14 cross 30 upwards then buy, rsi 14 cross 70 downwards then sell, stop 1%, target 2%', [
    'Buy when RSI 14 crosses above 30',
    'Sell when RSI 14 crosses below 70',
    'Stop 1% away',
    'Target 2% away',
  ]],
  ['I dont trade when adx is below 20. I buy when ema 8 crosses ema 21 up. I sell when ema 8 crosses ema 21 down.', [
    'Buy when EMA 8 crosses above EMA 21 and ADX 14 is above 20',
    'Sell when EMA 8 crosses below EMA 21 and ADX 14 is above 20',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['wait for a candle to close above the 50 ma, buy on the next candle, put stop loss below the low of that candle, target 3 times the stop', [
    'Buy when price crosses above SMA 50',
    'Stop beyond the candle that gave the signal',
    'Target 3R',
  ]],
  ['Mean reversion on EURUSD 1h. Go long when price is 2 atr below the 20 ema. Exit at the 20 ema.', [
    'Buy when price is below 2 average candles below EMA 20',
    'Close buys when high is above EMA 20',
    'Stop 2 average candles away',
    'EUR/USD',
    '1h candles',
  ]],
  ['buy btc when fast ema (12) crosses slow ema (26) from below, sell when it crosses from above', [
    'Buy when EMA 12 crosses above EMA 26',
    'Sell when EMA 12 crosses below EMA 26',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
    'BTC/USD',
  ]],
  ["BUY SIGNAL: Supertrend (10,3) bullish + EMA 50 above EMA 200 + RSI between 50 and 70\nSELL SIGNAL: Supertrend (10,3) bearish + EMA 50 below EMA 200 + RSI between 30 and 50\nSL = 1.5 x ATR(14)\nTP = 3 x ATR(14)", [
    'Buy when price is above Supertrend 10 and EMA 50 is above EMA 200 and RSI 14 is above 50 and RSI 14 is below 70',
    'Sell when price is below Supertrend 10 and EMA 50 is below EMA 200 and RSI 14 is above 30 and RSI 14 is below 50',
    'Stop 1.5 average candles away',
    'Target 2R',
  ]],
  ['Buying: the price must be over the moving average 50 and the moving average 50 must be over the moving average 200, then I wait until the stochastic goes under 20 and crosses back up. Selling is the other way around.', [
    'Buy when price is above SMA 50 and SMA 50 is above SMA 200 and Stoch 14, %K crosses below 20 in the last 10 candles and Stoch 14, %K crosses above Stoch 14, %D',
    'Sell when price is below SMA 50 and SMA 50 is below SMA 200 and Stoch 14, %K crosses above 80 in the last 10 candles and Stoch 14, %K crosses below Stoch 14, %D',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['if price makes higher highs and higher lows and touches the 50 ema, buy with 1% risk, sl 1.5 atr below entry, tp 3r', [
    'Buy when price makes higher highs and higher lows and low is below EMA 50 and high is above EMA 50',
    'Stop 1.5 average candles away',
    'Target 3R',
    'Risk 1%',
  ]],
  ['I buy at the open of the new york session if yesterday was bullish', [
    'Buy when it is 09:30 New York time and 1D close is above 1D open',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['hello can you test my stratergy please, i by when the moving avrage 10 goes ovar the moving avrage 30 and i cell when it goes undar. my stop lose is 1 percent and my take profet is 3 percent', [
    'Buy when SMA 10 crosses above SMA 30',
    'Sell when SMA 10 crosses below SMA 30',
    'Stop 1% away',
    'Target 3% away',
  ]],
  ['Entry - when price closes above bollinger upper band with volume 2x average. Exit - when price closes below the 20 sma. No shorts.', [
    'Buy when price crosses above BB 20, Upper and volume is above 2 times average volume of 20 candles',
    'Close buys when price crosses below SMA 20',
    'Stop 2 average candles away',
  ]],
  ['long when price > ema 200 and stoch < 20, close long when stoch > 80; short when price < ema 200 and stoch > 80, close short when stoch < 20', [
    'Buy when price is above EMA 200 and Stoch 14, %K is below 20',
    'Sell when price is below EMA 200 and Stoch 14, %K is above 80',
    'Close buys when Stoch 14, %K is above 80',
    'Close sells when Stoch 14, %K is below 20',
    'Stop 2 average candles away',
  ]],
  ['morning star at the lower bollinger band = buy, evening star at the upper bollinger band = sell', [
    'Buy when Morning star and low is below BB 20, Lower',
    'Sell when Evening star and high is above BB 20, Upper',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Take long trades when ema 5 > ema 13 and price pulls back into the zone between them. trailing stop below the 13 ema', [
    'Buy when EMA 5 is above EMA 13',
    'Close buys when price crosses below EMA 13',
    'Stop 2 average candles away',
    'Not understood: price pulls back into the zone between them',
  ]],
  ['sell when rsi above 80. stop loss 1%. take profit at rsi 50', [
    'Sell when RSI 14 is above 80',
    'Close sells when RSI 14 crosses below 50',
    'Stop 1% away',
  ]],
  ['Trade the 5m chart. If the MACD is positive and the price is above the 200 MA then go long. If the MACD is negative and the price is under the 200 MA then go short. Exit when the MACD crosses zero.', [
    'Buy when MACD 12 is above 0 and price is above SMA 200',
    'Sell when MACD 12 is below 0 and price is below SMA 200',
    'Close buys when MACD 12 crosses below 0',
    'Close sells when MACD 12 crosses above 0',
    'Stop 2 average candles away',
    '5m candles',
  ]],
  ['price touches the 50 ema, buy', [
    'Buy when low is below EMA 50 and high is above EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['okay so my system is simple. i use the 15 minute chart on gold. i draw nothing just the 50 ema and rsi. if price is above the 50 ema and the rsi dips under 40 and then comes back over 40 i take a buy. if price is below the 50 ema and rsi goes over 60 then back under 60 i take a sell. my stop is always 30 pips and i aim for 60 pips. i only take 3 trades per day max', [
    'Buy when price is above EMA 50 and RSI 14 crosses below 40 in the last 10 candles and RSI 14 crosses above 40',
    'Sell when price is below EMA 50 and RSI 14 crosses above 60 in the last 10 candles and RSI 14 crosses below 60',
    'Stop 30 pips away',
    'Target 60 pips away',
    'At most 3 trades a day',
    'XAU/USD',
    '15m candles',
  ]],
  ['trend follwing: buy if 4h ema50 above ema200 and 1h macd bulish crossover', [
    'Buy when 4h EMA 50 is above 4h EMA 200 and MACD 12 crosses above MACD 12, Signal line',
    'Stop 2 average candles away',
    'Target 2R',
    '1h candles',
  ]],
  ["Enter Long: Close > SMA(20) and Close > SMA(50) and RSI(14) > 55\nExit Long: Close < SMA(20)\nStop: 3%", [
    'Buy when price is above SMA 20 and price is above SMA 50 and RSI 14 is above 55',
    'Close buys when price is below SMA 20',
    'Stop 3% away',
  ]],
  ['when the candel closes outside the uper bolinger band i sell and when it closes outside the lower bolinger band i buy, tp at midle band, sl 1%', [
    'Buy when price crosses below BB 20, Lower',
    'Sell when price crosses above BB 20, Upper',
    'Close buys when high is above BB 20, Basis',
    'Close sells when low is below BB 20, Basis',
    'Stop 1% away',
  ]],
  ['Buy if the price breaks the previous candle high and the previous candle was a hammer', [
    'Buy when price crosses above previous candle’s high and Hammer (bullish) appears in the last 2 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['I trade nas100 on 5min new york open. i wait for a liquidity grab of previous day low then market structure shift to the upside, entry on fair value gap, sl under the swing low, tp previous day high', [
    'Buy when low is below yesterday’s low in the last 10 candles and price is above yesterday’s low in the last 10 candles and price crosses above highest high of the last 20 candles in the last 10 candles and bullish fair value gap appears',
    'Sell when high is above yesterday’s high in the last 10 candles and price is below yesterday’s high in the last 10 candles and price crosses below lowest low of the last 20 candles in the last 10 candles and bearish fair value gap appears',
    'Close buys when high is above yesterday’s high',
    'Close sells when low is below yesterday’s low',
    'Stop beyond the low or high of the last 10 candles',
    'Only New York hours, 08:00 to 17:00 New York time',
    'QQQ',
    '5m candles',
  ]],
  ['take a long when the 5 ema crosses the 13 ema and both are above the 50 ema. close if they cross back', [
    'Buy when EMA 5 crosses above EMA 13 and EMA 5 is above EMA 50 and EMA 13 is above EMA 50',
    'Close buys when EMA 5 crosses below EMA 13',
    'Stop 2 average candles away',
  ]],
  ['buy when rsi crosses 50 from below, sell when rsi crosses 50 from above, stop loss 50 points, take profit 100 points, usdjpy h1', [
    'Buy when RSI 14 crosses above 50',
    'Sell when RSI 14 crosses below 50',
    'Stop 50 pips away',
    'Target 100 pips away',
    'USD/JPY',
    '1h candles',
  ]],
  ['if macd is above signal and above 0 buy, if macd is below signal and below 0 sell', [
    'Buy when MACD 12 is above MACD 12, Signal line and MACD 12 is above 0',
    'Sell when MACD 12 is below MACD 12, Signal line and MACD 12 is below 0',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['ema 20 rising, price closes above it, volume above average: long. ema 20 falling, price closes below it, volume above average: short. sl atr 2 tp rr 2', [
    'Buy when EMA 20 is rising and price crosses above EMA 20 and volume is above average volume of 20 candles',
    'Sell when EMA 20 is falling and price crosses below EMA 20 and volume is above average volume of 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when the 3 moving averages (10, 20, 50) are aligned bullish and price touches the 20', [
    'Buy when SMA 10 is above SMA 20 and SMA 20 is above SMA 50 and low is below SMA 20 and high is above SMA 20',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Sell when a shooting star forms at the previous day high. Stop above the shooting star. TP 2R.', [
    'Sell when Shooting star (bearish) appears and high is above yesterday’s high',
    'Stop beyond the candle that gave the signal',
    'Target 2R',
  ]],
  ['i buy wen da price is ova the 200 mooving averge an rsi is oversole. i get out wen rsi is overbort', [
    'Buy when price is above SMA 200 and RSI 14 is below 30',
    'Close buys when RSI 14 is above 70',
    'Stop 2 average candles away',
  ]],
  ['risk 1% sl 20pips tp 40pips buy ema9 cross up ema20 sell ema9 cross down ema20 london and new york sessions', [
    'Buy when EMA 9 crosses above EMA 20',
    'Sell when EMA 9 crosses below EMA 20',
    'Stop 20 pips away',
    'Target 40 pips away',
    'Only London and New York hours, 08:00 to 22:00 London time',
    'Risk 1%',
  ]],
  ['the strategy: 1) price above vwap 2) 9 ema above 20 ema 3) pullback to 9 ema 4) green candle closes = buy. opposite for sell', [
    'Buy when price is above VWAP and EMA 9 is above EMA 20 and low is below EMA 9 and price is above EMA 9 and price is above open',
    'Sell when price is below VWAP and EMA 9 is below EMA 20 and high is above EMA 9 and price is below EMA 9 and price is below open',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when price is near the 200 EMA and stochastic is below 20', [
    'Buy when low is below EMA 200 and high is above EMA 200 and Stoch 14, %K is below 20',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['only buy when the daily candle is bullish and on 1h the price crosses above the 20 sma', [
    'Buy when 1D close is above 1D open and price crosses above SMA 20',
    'Stop 2 average candles away',
    'Target 2R',
    '1h candles',
  ]],
  ['Never sell. Buy when RSI(2) < 10 and price > 200 SMA. Sell to close when RSI(2) > 90.', [
    'Buy when RSI 2 is below 10 and price is above SMA 200',
    'Close buys when RSI 2 is above 90',
    'Stop 2 average candles away',
  ]],
  ['Buy when williams alligator lips cross above the teeth, sell when lips cross below teeth', [
    'Buy when Alligator 13, Lips crosses above Alligator 13, Teeth',
    'Sell when Alligator 13, Lips crosses below Alligator 13, Teeth',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['I close half at 1:1 and move SL to breakeven, rest runs to 1:3. entry is when price breaks and closes above the 20 ema with a bullish engulfing', [
    'Buy when price crosses above EMA 20 and Engulfing (bullish) appears',
    'Sell when price crosses below EMA 20 and Engulfing (bearish) appears',
    'Stop 2 average candles away',
    'Target 3R',
    'Close 50% of the trade at 1R',
    'Stop to break even after the first part',
  ]],
  ['If the market is bullish (above 200ema) look for longs at the 50ema. If the market is bearish (below 200ema) look for shorts at the 50ema', [
    'Buy when price is above EMA 200 and low is below EMA 50 and high is above EMA 50',
    'Sell when price is below EMA 200 and low is below EMA 50 and high is above EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
];

describe('reading a strategy', () => {
  it.each(DESCRIPTIONS)('%s', (text, expected) => expect(read(text)).toEqual(expected));

  it('says what it filled in and which spelling it corrected', () => {
    const { fixes, assumed } = readStrategy('buy wen price is in an uptrend and the rsi is oversould', findMarket('btc'), 'UTC');
    expect(fixes).toEqual([{ from: 'wen', to: 'when' }, { from: 'oversould', to: 'oversold' }]);
    expect(assumed).toEqual(['I read the trend as price being above or below EMA 200.']);
  });

  it('trades nothing rather than guess', () => {
    for (const text of ['', '...', 'I trade with my heart', 'buy when the moon is happy', 'stop loss', 'buy sell buy sell']) {
      expect(readStrategy(text, findMarket('btc'), 'UTC').recipe.signals).toEqual({ buy: [], sell: [] });
    }
  });
});

describe('spelling', () => {
  const fix = (text: string) => correct(text, ['macd', 'ema', 'rsi', 'supertrend', 'nasdaq']).text;

  it('counts the slips between two words', () => {
    expect([distance('abvoe', 'above'), distance('croses', 'crosses'), distance('rsi', 'rsi')]).toEqual([1, 1, 0]);
    expect(distance('buy', 'resistance')).toBeGreaterThan(3);
  });

  it.each([
    ['bolinger band', 'bollinger band'], ['stocastic', 'stochastic'], ['resistence', 'resistance'], ['engulfng candel', 'engulfing candle'], ['suportrend', 'supertrend'], ['brakeout', 'breakout'],
    ['tp and sl', 'take profit and stop loss'], ['rssi', 'rsi'],
  ])('reads %s as %s', (from, to) => expect(fix(from)).toBe(to));

  it('leaves ordinary words alone', () => {
    const text = 'i wait until the market is quiet and then i look at the chart before i place my trade';
    expect(correct(text, []).text).toBe(text);
    expect(correct(text, []).fixes).toEqual([]);
  });
});
