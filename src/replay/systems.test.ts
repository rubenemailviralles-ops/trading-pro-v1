// @vitest-environment jsdom
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { isAdded } from './named';
import { describe, expect, it } from 'vitest';
import { readStrategy } from './describe';
import type { Candle } from './engine';
import { findMarket } from './markets';
import { calculateRecipe, outputsOf, PART_INDICATORS, rulesText } from './recipe';
import { DEFAULT_SETUP, describedSetup, runStrategy, setupLines, signalsFor } from './strategy';

/** What a system comes to, a line for each thing that it says */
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

/** Prices that wander and swing, the same on each run */
const madeUp = (count: number, seconds: number): Candle[] => {
  let seed = 11;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let price = 60_000;
  return Array.from({ length: count }, (_, i) => {
    const open = price;
    price = Math.max(1000, open * (1 + (random() - 0.5) * 0.012 + Math.sin(i / 23) * 0.0016 + Math.sin(i / 170) * 0.0008));
    return { time: 1_750_032_000 + i * seconds, open, close: price, high: Math.max(open, price) * (1 + random() * 0.003), low: Math.min(open, price) * (1 - random() * 0.003), volume: 50 + random() * 100, bought: 25 + 25 * (1 + Math.sin(i * 7.3)) };
  });
};

// The systems that books, teachers and forums describe most, in the words people use for them
const SYSTEMS: [string, string[]][] = [
  ['Buy when the 50 day moving average crosses above the 200 day moving average. Sell when it crosses back below.', [
    'Buy when SMA 50 crosses above SMA 200',
    'Sell when SMA 50 crosses below SMA 200',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
    '1d candles',
  ]],
  ['Buy when price is above the 200 SMA and the 2 period RSI drops below 5. Close the trade when price closes above the 5 SMA. For shorts, price is below the 200 SMA and RSI 2 goes above 95, and close when price closes below the 5 SMA.', [
    'Buy when price is above SMA 200 and RSI 2 crosses below 5',
    'Sell when price is below SMA 200 and RSI 2 crosses above 95',
    'Close buys when price crosses above SMA 5',
    'Close sells when price crosses below SMA 5',
    'Stop 2 average candles away',
  ]],
  ['Price must be above the 200 day moving average. Buy when price closes at a 7 day low. Sell to close when price closes at a 7 day high.', [
    'Buy when price is below the lowest price of the 6 candles before and price is above SMA 200',
    'Close buys when price is above the highest price of the 6 candles before',
    'Stop 2 average candles away',
    '1d candles',
  ]],
  ['Buy when price breaks the 20 day high. Exit when price breaks the 10 day low. Short when price breaks the 20 day low and exit when it breaks the 10 day high. Stop loss is 2 ATR. Risk 1%.', [
    'Buy when price crosses above highest high of the last 20 candles',
    'Sell when price crosses below lowest low of the last 20 candles',
    'Close buys when price crosses below lowest low of the last 10 candles',
    'Close sells when price crosses above highest high of the last 10 candles',
    'Stop 2 average candles away',
    '1d candles',
    'Risk 1%',
  ]],
  ['Buy when price closes below the lower Bollinger Band and then closes back inside. Take profit at the middle band. Stop below the swing low.', [
    'Buy when price crosses below BB 20, Lower in the last 10 candles and price crosses above BB 20, Lower',
    'Close buys when high is above BB 20, Basis',
    'Stop beyond the low or high of the last 10 candles',
  ]],
  ['Wait for the Bollinger Bands to squeeze inside the Keltner Channels. Buy when price breaks above the upper Bollinger Band. Sell when price breaks below the lower Bollinger Band. Stop at the middle band.', [
    'Buy when price crosses above BB 20, Upper and BB 20, Upper is below KC 20, Upper in the last 10 candles and BB 20, Lower is above KC 20, Lower in the last 10 candles',
    'Sell when price crosses below BB 20, Lower and BB 20, Lower is above KC 20, Lower in the last 10 candles and BB 20, Upper is below KC 20, Upper in the last 10 candles',
    'Stop on BB 20, Basis',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when Bollinger bandwidth is at its lowest in 120 candles and then price closes above the upper band. Target 2R.', [
    'Buy when BBW 20, Bollinger BandWidth is below the lowest BBW 20, Bollinger BandWidth of the 120 candles before and price crosses above BB 20, Upper',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['When price is above the 200 EMA and the MACD line crosses above the signal line below the zero line, buy. Stop below the recent swing low. Target 1.5 times the risk. Opposite for sells.', [
    'Buy when price is above EMA 200 and MACD 12 crosses above MACD 12, Signal line and MACD 12 is below 0',
    'Sell when price is below EMA 200 and MACD 12 crosses below MACD 12, Signal line and MACD 12 is above 0',
    'Stop beyond the low or high of the last 10 candles',
    'Target 1.5R',
  ]],
  ['Buy when the MACD histogram goes from negative to positive. Sell when it goes from positive to negative.', [
    'Buy when MACD 12, Histogram crosses above 0',
    'Sell when MACD 12, Histogram crosses below 0',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Use the 9, 21 and 55 EMA. Buy when the 9 is above the 21 and the 21 is above the 55 and price pulls back to the 21 EMA. Stop below the 55 EMA. Target 2R.', [
    'Buy when EMA 9 is above EMA 21 and EMA 21 is above EMA 55 and low is below EMA 21 and price is above EMA 21',
    'Stop on EMA 55',
    'Target 2R',
  ]],
  ['Buy when Supertrend turns green and price is above the 200 EMA. Sell when Supertrend turns red and price is below the 200 EMA. Stop at the Supertrend line. Take profit 2R.', [
    'Buy when price crosses above Supertrend 10 and price is above EMA 200',
    'Sell when price crosses below Supertrend 10 and price is below EMA 200',
    'Stop on Supertrend 10',
    'Target 2R',
  ]],
  ['Buy when price breaks above the cloud and the Tenkan is above the Kijun. Exit when price closes below the Kijun. Opposite for sells.', [
    'Buy when price is above Ichimoku 9, Leading Span A and price is above Ichimoku 9, Leading Span B and Ichimoku 9, Conversion Line is above Ichimoku 9, Base Line',
    'Sell when price is below Ichimoku 9, Leading Span A and price is below Ichimoku 9, Leading Span B and Ichimoku 9, Conversion Line is below Ichimoku 9, Base Line',
    'Close buys when price crosses below Ichimoku 9, Base Line',
    'Close sells when price crosses above Ichimoku 9, Base Line',
    'Stop 2 average candles away',
  ]],
  ['Buy when the SAR dots flip below price and ADX is above 25. Sell when the dots flip above price and ADX is above 25.', [
    'Buy when price crosses above SAR and ADX 14 is above 25',
    'Sell when price crosses below SAR and ADX 14 is above 25',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when +DI crosses above -DI with ADX over 20. Exit when -DI crosses above +DI.', [
    'Buy when DMI 14, +DI crosses above DMI 14, -DI and ADX 14 is above 20',
    'Close buys when DMI 14, -DI crosses above DMI 14, +DI',
    'Stop 2 average candles away',
  ]],
  ['Buy when price closes above the upper Keltner Channel and RSI is between 50 and 80. Sell when price closes below the lower Keltner Channel and RSI is between 20 and 50. Stop at the middle of the channel.', [
    'Buy when price crosses above KC 20, Upper and RSI 14 is above 50 and RSI 14 is below 80',
    'Sell when price crosses below KC 20, Lower and RSI 14 is above 20 and RSI 14 is below 50',
    'Stop on KC 20, Basis',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when RSI crosses back above 30 and price is below VWAP. Sell when RSI crosses back below 70 and price is above VWAP. Target is VWAP. Stop below the recent swing low. 5 minute chart.', [
    'Buy when RSI 14 crosses above 30 and price is below VWAP',
    'Sell when RSI 14 crosses below 70 and price is above VWAP',
    'Close buys when high is above VWAP',
    'Close sells when low is below VWAP',
    'Stop beyond the low or high of the last 10 candles',
    '5m candles',
  ]],
  ['On the 5 minute chart, if price is above VWAP wait for a pullback to VWAP, then buy when a green candle closes. Stop below the candle. Target 2R.', [
    'Buy when price is above VWAP in the last 10 candles and low is below VWAP in the last 10 candles and price is above open',
    'Stop beyond the candle that gave the signal',
    'Target 2R',
    '5m candles',
  ]],
  ['Use Heikin Ashi candles. Buy when the Heikin Ashi candle turns green and price is above the 50 EMA. Sell when the Heikin Ashi candle turns red and price is below the 50 EMA.', [
    'Buy when Heikin Ashi close crosses above Heikin Ashi open and price is above EMA 50',
    'Sell when Heikin Ashi close crosses below Heikin Ashi open and price is below EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when there are two green Heikin Ashi candles in a row with no lower wick. Close when a red Heikin Ashi candle appears.', [
    'Buy when 2 green Heikin Ashi candles in a row and green Heikin Ashi candle without a lower wick',
    'Close buys when 1 red Heikin Ashi candles in a row',
    'Stop 2 average candles away',
  ]],
  ['On the 5 minute chart of Nasdaq, mark the high and low of the first 15 minutes after the New York open. Buy when a candle closes above the high of the range. Sell when a candle closes below the low. Stop on the other side of the range. Target 2R. One trade per day.', [
    'Buy when price crosses above high of the 09:30 to 09:45 range (New York time)',
    'Sell when price crosses below low of the 09:30 to 09:45 range (New York time)',
    'Stop on Low of the 09:30 to 09:45 range (New York time) for buys and High of the 09:30 to 09:45 range (New York time) for sells',
    'Target 2R',
    'At most 1 trade a day',
    'QQQ',
    '5m candles',
  ]],
  ['30 minute opening range breakout on SPY. Buy if price breaks the opening range high, short if it breaks the opening range low. Stop at the opposite side of the opening range. Take profit 1:1.', [
    'Buy when price crosses above high of the 09:30 to 10:00 range (New York time)',
    'Sell when price crosses below low of the 09:30 to 10:00 range (New York time)',
    'Stop on Low of the 09:30 to 10:00 range (New York time) for buys and High of the 09:30 to 10:00 range (New York time) for sells',
    'Target 1R',
    'SPY',
    '5m candles',
  ]],
  ['Mark the high and low of the Asian session. Buy when price breaks above the Asian high during the London session. Sell when it breaks below the Asian low. Stop below the Asian low for buys and above the Asian high for sells. Target 2R. 15m EURUSD.', [
    'Buy when price crosses above high of the Asian session',
    'Sell when price crosses below low of the Asian session',
    'Stop on Low of the Asian session for buys and High of the Asian session for sells',
    'Target 2R',
    'Only London hours, 08:00 to 17:00 London time',
    'EUR/USD',
    '15m candles',
  ]],
  ['GBPUSD 15 minute. Wait for price to sweep the Asian session low in the London session and close back above it, then buy. If price sweeps the Asian session high and closes back below it, sell. Stop beyond the sweep. Target the other side of the Asian range.', [
    'Buy when low is below low of the Asian session and price is above low of the Asian session',
    'Sell when high is above high of the Asian session and price is below high of the Asian session',
    'Close buys when high is above high of the Asian session',
    'Close sells when low is below low of the Asian session',
    'Stop beyond the low or high of the last 10 candles',
    'Only London hours, 08:00 to 17:00 London time',
    'GBP/USD',
    '15m candles',
  ]],
  ['Draw a box around the range from 00:00 to 06:00 London time. Buy when price closes above the box. Sell when price closes below the box. Stop at the other side of the box. Target 1:1.', [
    'Buy when price crosses above high of the 00:00 to 06:00 range (London time)',
    'Sell when price crosses below low of the 00:00 to 06:00 range (London time)',
    'Stop on Low of the 00:00 to 06:00 range (London time) for buys and High of the 00:00 to 06:00 range (London time) for sells',
    'Target 1R',
    '15m candles',
  ]],
  ['Find a bullish order block. Wait for price to come back to the order block and buy. Stop below the order block. Target 3R. Do the opposite for bearish order blocks.', [
    'Buy when price comes back to a bullish order block',
    'Sell when price comes back to a bearish order block',
    'Stop on the far side of what gave the signal',
    'Target 3R',
  ]],
  ['On the 4h chart price is above the 50 EMA. On the 15 minute chart buy when price returns to a bullish order block and a bullish engulfing candle forms. Stop below the order block. Target 1:3.', [
    'Buy when price comes back to a bullish order block in the last 20 candles and Engulfing (bullish) appears and price is above 4h EMA 50',
    'Stop on the far side of it (price comes back to a bullish order block)',
    'Target 3R',
    '15m candles',
  ]],
  ['Buy when price retests a bullish breaker block. Stop under the breaker block. 2R target. Sell when price retests a bearish breaker block.', [
    'Buy when price comes back to a bullish breaker block',
    'Sell when price comes back to a bearish breaker block',
    'Stop on the far side of what gave the signal',
    'Target 2R',
  ]],
  ['Buy when price comes back to a demand zone. Sell when price comes back to a supply zone. Stop just outside the zone. Take profit 3R.', [
    'Buy when price comes back to a demand zone',
    'Sell when price comes back to a supply zone',
    'Stop on the far side of what gave the signal',
    'Target 3R',
  ]],
  ['Wait for a fair value gap and buy when price comes back into the gap. Stop below the gap. Target 2R. Opposite for sells.', [
    'Buy when price comes back into a bullish fair value gap',
    'Sell when price comes back into a bearish fair value gap',
    'Stop on the far side of what gave the signal',
    'Target 2R',
  ]],
  ['Between 10:00 and 11:00 New York time, wait for price to sweep a recent low, then a break of structure up, then buy when price comes back into the fair value gap. Stop below the swing low. Target 2R. Sells are the opposite. 1 minute chart.', [
    'Buy when low is below lowest low of the last 20 candles in the last 10 candles and price is above lowest low of the last 20 candles in the last 10 candles and price crosses above highest high of the last 20 candles in the last 10 candles and price comes back into a bullish fair value gap in the last 20 candles',
    'Sell when high is above highest high of the last 20 candles in the last 10 candles and price is below highest high of the last 20 candles in the last 10 candles and price crosses below lowest low of the last 20 candles in the last 10 candles and price comes back into a bearish fair value gap in the last 20 candles',
    'Stop beyond the low or high of the last 10 candles',
    'Target 2R',
    'Only 10:00 to 11:00 New York time',
    '1m candles',
  ]],
  ['In an uptrend wait for price to pull back to the optimal trade entry between the 62% and 79% Fibonacci levels, then buy. Stop below the swing low. Target the swing high.', [
    'Buy when price is above EMA 200 and price pulls back to the Fib 0.618 to 0.786 zone',
    'Close buys when high is above the target of “price pulls back to the Fib 0.618 to 0.786 zone”',
    'Stop on the far side of it (price pulls back to the Fib 0.618 to 0.786 zone)',
  ]],
  ['Draw a Fibonacci from the swing low to the swing high. Buy when price pulls back to the 61.8% level and bounces. Stop below the swing low. Target the last high.', [
    'Buy when price pulls back to the Fib 0.618 level',
    'Close buys when high is above the target of “price pulls back to the Fib 0.618 level”',
    'Stop on the far side of it (price pulls back to the Fib 0.618 level)',
  ]],
  ['Buy when price retraces to the 0.5 Fibonacci level and the stochastic crosses above 20. Sell when price retraces to the 0.5 Fibonacci level and the stochastic crosses below 80. 2R target.', [
    'Buy when price pulls back to the Fib 0.5 level in the last 20 candles and Stoch 14, %K crosses above 20',
    'Sell when price pulls back up to the Fib 0.5 level in the last 20 candles and Stoch 14, %K crosses below 80',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy at the golden pocket when a hammer forms and RSI is under 50. Stop below the swing low. Target 1:2.', [
    'Buy when price pulls back to the Fib 0.618 to 0.65 zone in the last 20 candles and Hammer (bullish) appears and RSI 14 is below 50',
    'Stop on the far side of it (price pulls back to the Fib 0.618 to 0.65 zone)',
    'Target 2R',
  ]],
  ['Draw a trendline over the falling highs. Buy when price breaks above the trendline. Draw a trendline under the rising lows and sell when price breaks below it. Stop at the last swing. Target 2R.', [
    'Buy when price breaks above a falling trendline',
    'Sell when price breaks below a rising trendline',
    'Stop beyond the low or high of the last 10 candles',
    'Target 2R',
  ]],
  ['Draw a trendline under the higher lows. Buy on the third touch of the trendline when a bullish candle closes. Stop below the trendline. Target 2R.', [
    'Buy when price bounces up from a rising trendline and price is above open',
    'Stop on the far side of it (price bounces up from a rising trendline)',
    'Target 2R',
  ]],
  ['Buy when price breaks above resistance, comes back to retest it and holds. Stop below the level. Target 2R. Opposite for sells.', [
    'Buy when price breaks above and comes back to highest high of the last 20 candles',
    'Sell when price breaks below and comes back to lowest low of the last 20 candles',
    'Stop on the far side of what gave the signal',
    'Target 2R',
  ]],
  ['Buy when price breaks the previous day high and then retests it. Stop loss below the retest candle. Target 2R. 15 min chart.', [
    'Buy when price breaks above and comes back to yesterday’s high',
    'Stop beyond the candle that gave the signal',
    'Target 2R',
    '15m candles',
  ]],
  ['Mark support and resistance. Buy when price bounces off support with a bullish engulfing or a hammer. Sell when price rejects resistance with a bearish engulfing or a shooting star. Stop beyond the candle. Target the other level.', [
    'Buy when low is below lowest low of the last 20 candles and price is above lowest low of the last 20 candles and Engulfing (bullish) appears, or Hammer (bullish) appears',
    'Sell when high is above highest high of the last 20 candles and price is below highest high of the last 20 candles and Engulfing (bearish) appears, or Shooting star (bearish) appears',
    'Close buys when high is above highest high of the last 20 candles',
    'Close sells when low is below lowest low of the last 20 candles',
    'Stop beyond the candle that gave the signal',
  ]],
  ['Buy when there is bullish RSI divergence. Sell when there is bearish RSI divergence. Stop beyond the swing. Target 2R.', [
    'Buy when bullish divergence with RSI 14',
    'Sell when bearish divergence with RSI 14',
    'Stop beyond the low or high of the last 10 candles',
    'Target 2R',
  ]],
  ['Buy when price makes a lower low but the MACD makes a higher low. Sell when price makes a higher high but the MACD makes a lower high. Target 1:2.', [
    'Buy when bullish divergence with MACD 12',
    'Sell when bearish divergence with MACD 12',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['In an uptrend buy on hidden bullish divergence on the RSI. In a downtrend sell on hidden bearish divergence.', [
    'Buy when price is above EMA 200 and hidden bullish divergence with RSI 14',
    'Sell when price is below EMA 200 and hidden bearish divergence with RSI 14',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when price breaks the neckline of a double bottom. Sell when price breaks the neckline of a double top. Stop below the bottoms. Target is the height of the pattern.', [
    'Buy when price breaks the neckline of a double bottom',
    'Sell when price breaks the neckline of a double top',
    'Close buys when high is above the target of “price breaks the neckline of a double bottom”',
    'Close sells when low is below the target of “price breaks the neckline of a double top”',
    'Stop on the far side of what gave the signal',
  ]],
  ['Sell when a head and shoulders breaks its neckline. Buy when an inverse head and shoulders breaks its neckline. Stop beyond the right shoulder. Target the height of the head.', [
    'Buy when price breaks the neckline of an inverse head and shoulders',
    'Sell when price breaks the neckline of a head and shoulders',
    'Close buys when high is above the target of “price breaks the neckline of an inverse head and shoulders”',
    'Close sells when low is below the target of “price breaks the neckline of a head and shoulders”',
    'Stop on the far side of what gave the signal',
  ]],
  ['Buy the breakout of a bull flag. Stop below the flag. Target the length of the pole. Sell the breakdown of a bear flag.', [
    'Buy when price breaks up out of a bull flag',
    'Sell when price breaks down out of a bear flag',
    'Close buys when high is above the target of “price breaks up out of a bull flag”',
    'Close sells when low is below the target of “price breaks down out of a bear flag”',
    'Stop on the far side of what gave the signal',
  ]],
  ['Buy when price breaks out of an ascending triangle. Sell when price breaks down from a descending triangle. Stop on the other side. Target 2R.', [
    'Buy when price breaks up out of an ascending triangle',
    'Sell when price breaks down out of a descending triangle',
    'Stop on the far side of what gave the signal',
    'Target 2R',
  ]],
  ['Buy when a falling wedge breaks up. Sell when a rising wedge breaks down. Target 2R.', [
    'Buy when price breaks up out of a falling wedge',
    'Sell when price breaks down out of a rising wedge',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when price breaks out of a cup and handle with high volume. Stop below the handle. Target 2R.', [
    'Buy when price breaks out of a cup and handle and volume is above average volume of 20 candles',
    'Stop on the far side of it (price breaks out of a cup and handle)',
    'Target 2R',
  ]],
  ['Buy when a bullish Gartley completes. Sell when a bearish Gartley completes. Stop beyond point X. Target 2R.', [
    'Buy when bullish Gartley pattern completes',
    'Sell when bearish Gartley pattern completes',
    'Stop on the far side of what gave the signal',
    'Target 2R',
  ]],
  ['Wait for an inside bar. Buy when price breaks the high of the mother bar. Sell when price breaks the low of the mother bar. Stop at the other side of the mother bar. Target 2R. Daily chart.', [
    'Buy when price crosses above high of the mother bar',
    'Sell when price crosses below low of the mother bar',
    'Stop on Low of the mother bar for buys and High of the mother bar for sells',
    'Target 2R',
    '1d candles',
  ]],
  ['Find the NR7 day, the narrowest range of the last 7 days. Buy when price breaks above its high. Sell when price breaks below its low.', [
    'Buy when price crosses above high of the narrowest candle of 7',
    'Sell when price crosses below low of the narrowest candle of 7',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when a bullish pin bar forms at support in an uptrend. Stop below the pin bar. Target 2R. Opposite for sells.', [
    'Buy when bullish pin bar and low is below lowest low of the last 20 candles and price is above EMA 200',
    'Sell when bearish pin bar and high is above highest high of the last 20 candles and price is below EMA 200',
    'Stop on the far side of what gave the signal',
    'Target 2R',
  ]],
  ['Buy after three red candles in a row and price is above the 200 EMA. Close on the first green candle. Stop 3%.', [
    'Buy when 3 red candles in a row and price is above EMA 200',
    'Close buys when price is above open',
    'Stop 3% away',
  ]],
  ['Buy when three white soldiers appear. Sell when three black crows appear. Stop 2 ATR.', [
    'Buy when Three white soldiers',
    'Sell when Three black crows',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when price drops 5% in 24 hours. Take profit 3%. Stop loss 5%. Bitcoin 1h.', [
    'Buy when price change over 24 hours, in %, is below -5',
    'Stop 5% away',
    'Target 3% away',
    'BTC/USD',
    '1h candles',
  ]],
  ['Buy when price is up more than 10% in the last 20 days. Close when price is down over the last 20 days.', [
    'Buy when price change over 20 days, in %, is above 10',
    'Close buys when price change over 20 days, in %, is below 0',
    'Stop 2 average candles away',
  ]],
  ['Buy at 9:30 New York time if price is above the 20 EMA. Close after 12 candles. 5m chart.', [
    'Buy when it is 09:30 New York time and price is above EMA 20',
    'Stop 2 average candles away',
    'Close after 12 candles',
    '5m candles',
  ]],
  ['Buy when price is 2 ATR below the 20 EMA. Sell when price is 2 ATR above the 20 EMA. Exit at the 20 EMA. Stop 2 ATR.', [
    'Buy when price is below 2 average candles below EMA 20',
    'Sell when price is above 2 average candles above EMA 20',
    'Close buys when high is above EMA 20',
    'Close sells when low is below EMA 20',
    'Stop 2 average candles away',
  ]],
  ['On the weekly chart the MACD histogram is rising. On the daily chart buy when the stochastic goes below 30 and then crosses back above 30. Stop below the swing low.', [
    'Buy when Stoch 14, %K crosses below 30 in the last 10 candles and Stoch 14, %K crosses above 30 and 1W MACD 12, Histogram is rising',
    'Stop beyond the low or high of the last 10 candles',
    'Target 2R',
    '1d candles',
  ]],
  ['Weekly CCI is above 100. Buy when the daily CCI drops below -100 and then crosses back above -100.', [
    'Buy when CCI 20 crosses below -100 in the last 10 candles and CCI 20 crosses above -100 and 1W CCI 20 is above 100',
    'Stop 2 average candles away',
    'Target 2R',
    '1d candles',
  ]],
  ['ADX is below 20. Buy when the 14 stochastic goes above 80 and volume is above average. Exit when the stochastic goes below 80.', [
    'Buy when Stoch 14, %K crosses above 80 and volume is above average volume of 20 candles and ADX 14 is below 20',
    'Close buys when Stoch 14, %K crosses below 80',
    'Stop 2 average candles away',
  ]],
  ['Buy when %B is above 0.8 and MFI is above 80. Sell when %B is below 0.2 and MFI is below 20.', [
    'Buy when BB %b 20 is above 0.8 and MFI 14 is above 80',
    'Sell when BB %b 20 is below 0.2 and MFI 14 is below 20',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when the 20 SMA is above the 150 SMA, the stochastic dips below 20, and the MACD histogram then turns positive.', [
    'Buy when SMA 20 is above SMA 150 and Stoch 14, %K crosses below 20 in the last 10 candles and MACD 12, Histogram crosses above 0',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when the lips are above the teeth and the teeth are above the jaw and price closes above the lips. Close when price closes below the teeth. Sell is the opposite.', [
    'Buy when Alligator 13, Lips is above Alligator 13, Teeth and Alligator 13, Teeth is above Alligator 13, Jaw and price crosses above Alligator 13, Lips',
    'Sell when Alligator 13, Lips is below Alligator 13, Teeth and Alligator 13, Teeth is below Alligator 13, Jaw and price crosses below Alligator 13, Lips',
    'Close buys when price crosses below Alligator 13, Teeth',
    'Close sells when price crosses above Alligator 13, Teeth',
    'Stop 2 average candles away',
  ]],
  ['Buy when the 20 EMA crosses above the 50 EMA. Trail the stop with the chandelier exit.', [
    'Buy when EMA 20 crosses above EMA 50',
    'Close buys when price crosses below Chandelier 22, Long exit',
    'Stop 2 average candles away',
  ]],
  ['Buy when price breaks above the upper 20 Donchian. Exit at the middle line.', [
    'Buy when price crosses above the DC 20, Upper one candle earlier',
    'Close buys when low is below DC 20, Basis',
    'Stop 2 average candles away',
  ]],
  ['Buy when price bounces off S1. Sell when price rejects R1. Target the pivot point. 15m.', [
    'Buy when low is below daily pivot S1 and price is above daily pivot S1',
    'Sell when high is above daily pivot R1 and price is below daily pivot R1',
    'Close buys when high is above daily pivot point',
    'Close sells when low is below daily pivot point',
    'Stop 2 average candles away',
    '15m candles',
  ]],
  ["Buy when price sweeps last week's low and closes back above it. Sell when price sweeps last week's high and closes back below. Target 3R. 1h.", [
    'Buy when low is below last week’s low and price is above last week’s low',
    'Sell when high is above last week’s high and price is below last week’s high',
    'Stop 2 average candles away',
    'Target 3R',
    '1h candles',
  ]],
  ['Buy when the 9 EMA crosses above the 21 EMA. Stop below the swing low. Take half off at 1R and move the stop to break even. Let the rest run to 3R.', [
    'Buy when EMA 9 crosses above EMA 21',
    'Stop beyond the low or high of the last 10 candles',
    'Target 3R',
    'Close 50% of the trade at 1R',
    'Stop to break even after the first part',
  ]],
  ['On the daily chart the last candle is green. On the 1h chart buy when price closes above the 20 EMA.', [
    'Buy when price crosses above EMA 20 and 1D close is above 1D open',
    'Stop 2 average candles away',
    'Target 2R',
    '1h candles',
  ]],
  ['When price makes higher highs and higher lows, buy when price pulls back to the 20 EMA. When price makes lower highs and lower lows, sell when price pulls back to the 20 EMA. Target 2R.', [
    'Buy when price makes higher highs and higher lows and low is below EMA 20 and price is above EMA 20',
    'Sell when price makes lower highs and lower lows and high is above EMA 20 and price is below EMA 20',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when a bullish engulfing candle forms at the 50 EMA with volume at least 1.5 times the average. Stop below the candle. TP 2R.', [
    'Buy when Engulfing (bullish) appears and low is below EMA 50 and high is above EMA 50 and volume is above 1.5 times average volume of 20 candles',
    'Stop beyond the candle that gave the signal',
    'Target 2R',
  ]],
  ['Buy when Aroon up crosses above Aroon down. Sell when Aroon down crosses above Aroon up.', [
    'Buy when Aroon 14, Aroon Up crosses above Aroon 14, Aroon Down',
    'Sell when Aroon 14, Aroon Down crosses above Aroon 14, Aroon Up',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when VI+ crosses above VI-. Sell when VI- crosses above VI+.', [
    'Buy when VI 14, VI + crosses above VI 14, VI -',
    'Sell when VI 14, VI - crosses above VI 14, VI +',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when RSI crosses above its moving average and RSI is under 50. Sell when RSI crosses below its moving average and RSI is over 50.', [
    'Buy when RSI 14 crosses above RSI 14, RSI-based MA and RSI 14 is below 50',
    'Sell when RSI 14 crosses below RSI 14, RSI-based MA and RSI 14 is above 50',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when Williams %R goes below -80 and then crosses back above -80. Sell when it goes above -20 and crosses back below -20.', [
    'Buy when Williams %R 14 crosses below -80 in the last 10 candles and Williams %R 14 crosses above -80',
    'Sell when Williams %R 14 crosses above -20 in the last 10 candles and Williams %R 14 crosses below -20',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when OBV makes a new 20 candle high and price is above the 50 SMA. Close when price closes below the 50 SMA.', [
    'Buy when OBV is above the highest OBV of the 20 candles before and price is above SMA 50',
    'Close buys when price crosses below SMA 50',
    'Stop 2 average candles away',
  ]],
  ['1 minute chart. Buy when the 5, 8 and 13 EMA are stacked bullish and price closes above the 5. Exit when price closes below the 13 EMA. Short the opposite.', [
    'Buy when EMA 5 is above EMA 8 and EMA 8 is above EMA 13 and price crosses above EMA 5',
    'Sell when EMA 5 is below EMA 8 and EMA 8 is below EMA 13 and price crosses below EMA 5',
    'Close buys when price crosses below EMA 13',
    'Close sells when price crosses above EMA 13',
    'Stop 2 average candles away',
    '1m candles',
  ]],
  ['Smart money: mark the previous day high and low. Price takes out the previous day low, then there is a market structure shift up, then I buy at the order block. Stop below the order block. Target previous day high.', [
    'Buy when low is below yesterday’s low in the last 10 candles and price is above yesterday’s low in the last 10 candles and price crosses above highest high of the last 20 candles in the last 10 candles and price comes back to a bullish order block in the last 20 candles',
    'Close buys when high is above yesterday’s high',
    'Stop on the far side of it (price comes back to a bullish order block)',
  ]],
  ['Buy when price dips below the range low and closes back inside the range with high volume. Stop below the low of that candle. Target the range high.', [
    'Buy when low is below lowest low of the last 20 candles and price is above lowest low of the last 20 candles and volume is above average volume of 20 candles',
    'Close buys when high is above highest high of the last 20 candles',
    'Stop beyond the candle that gave the signal',
  ]],
  ['Buy when price gaps up more than 1% at the open and the first candle is green. Stop below the first candle. Target 2R.', [
    'Buy when Opening gap, in %, is above 1 and price is above open',
    'Stop beyond the candle that gave the signal',
    'Target 2R',
  ]],
  ['Buy when price closes above the 20 day high. Hold for 5 days.', [
    'Buy when price crosses above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Close after 5 candles',
    '1d candles',
  ]],
  ['Buy when the 55 Hull moving average turns up. Sell when it turns down.', [
    'Buy when HMA 55 is rising',
    'Sell when HMA 55 is falling',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when the 9 TEMA crosses above the 21 TEMA with a volume spike. Stop 1 ATR, target 2 ATR.', [
    'Buy when TEMA 9 crosses above TEMA 21 and volume is above average volume of 20 candles',
    'Stop 1 average candle away',
    'Target 2R',
  ]],
  ['I buy when the candle close above the high of yesterday. stop under the low of today. target 2 times risk', [
    'Buy when price crosses above yesterday’s high',
    'Stop on Today’s low so far',
    'Target 2R',
  ]],
  ['buy if price touch the lower bolinger band and rsi is below 30, sell if price touch upper band and rsi above 70, close at middle band', [
    'Buy when low is below BB 20, Lower and RSI 14 is below 30',
    'Sell when high is above BB 20, Upper and RSI 14 is above 70',
    'Close buys when high is above BB 20, Basis',
    'Close sells when low is below BB 20, Basis',
    'Stop 2 average candles away',
  ]],
  ['Wait for london open. Price makes new high of asian range then comes back inside, then sell. stop above the high. tp at the asian low', [
    'Sell when high is above high of the Asian session and price is below high of the Asian session',
    'Close sells when low is below low of the Asian session',
    'Stop beyond the candle that gave the signal',
    'Only London hours, 08:00 to 17:00 London time',
    '15m candles',
  ]],
  ['when price breaks out of the first 15 min candle buy, stop loss below the candle, target double', [
    'Buy when price crosses above high of the 00:00 to 00:15 range (UTC)',
    'Stop on Low of the 00:00 to 00:15 range (UTC)',
    'Target 2R',
    '5m candles',
  ]],
  ['Use 20 and 50 ema. Only buy when 20 is over 50. Buy when price touches the 20 and closes green. stop under 50 ema, take profit 1:2', [
    'Buy when low is below EMA 20 and high is above EMA 20 and price is above open and EMA 20 is above EMA 50',
    'Stop on EMA 50',
    'Target 2R',
  ]],
  ['buy when 3 red candles in a row then a green candle. stop low of the last 5 candles. target 1.5R', [
    'Buy when 3 red candles in a row in the last 2 candles and price is above open',
    'Stop beyond the low or high of the last 5 candles',
    'Target 1.5R',
  ]],
  ['buy on friday never, buy when rsi 14 cross 50 up and sell when rsi cross 50 down', [
    'Buy when RSI 14 crosses above 50',
    'Sell when RSI 14 crosses below 50',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
    'Not on Friday',
  ]],
  ['buy when price is above vwap and macd turns green. sell when price is under vwap and macd turns red', [
    'Buy when price is above VWAP and MACD 12 crosses above MACD 12, Signal line',
    'Sell when price is below VWAP and MACD 12 crosses below MACD 12, Signal line',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Draw a fib from swing low to swing high, buy at 0.618, stop below the 0.786, target the high', [
    'Buy when price pulls back to the Fib 0.618 level',
    'Close buys when high is above the target of “price pulls back to the Fib 0.618 level”',
    'Stop on The Fib 0.786 level',
  ]],
  ['buy at 50% fib retracement when stochastic is oversold', [
    'Buy when price pulls back to the Fib 0.5 level and Stoch 14, %K is below 20',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['price breaks a falling trend line with high volume then I buy, stop below the last low, target 3R', [
    'Buy when price breaks above a falling trendline and volume is above average volume of 20 candles',
    'Stop beyond the low or high of the last 10 candles',
    'Target 3R',
  ]],
  ['buy when price bounces from the trendline and rsi is above 40', [
    'Buy when price bounces up from a rising trendline and RSI 14 is above 40',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['short when price fails to break resistance twice (double top) and breaks the neckline', [
    'Sell when price breaks the neckline of a double top in the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy a bullish flag breakout, target the pole', [
    'Buy when price breaks up out of a bull flag',
    'Close buys when high is above the target of “price breaks up out of a bull flag”',
    'Stop 2 average candles away',
  ]],
  ['Sell when rising wedge breaks down and rsi has bearish divergence', [
    'Sell when price breaks down out of a rising wedge in the last 20 candles and bearish divergence with RSI 14',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price enters demand zone on 1h and there is a bullish engulfing on 5m', [
    'Buy when price comes back to a demand zone on the 1h in the last 240 candles and Engulfing (bullish) appears',
    'Stop 2 average candles away',
    'Target 2R',
    '5m candles',
  ]],
  ['Price taps into 4h order block, then on the 15m there is a break of structure up, buy. stop below the order block. tp 3R', [
    'Buy when price comes back to a bullish order block on the 4h in the last 320 candles and price crosses above highest high of the last 20 candles',
    'Stop on the far side of it (price comes back to a bullish order block)',
    'Target 3R',
    '15m candles',
  ]],
  ['Buy when price fills the bullish fvg and rsi under 50', [
    'Buy when price comes back into a bullish fair value gap and RSI 14 is below 50',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Sell when bearish fvg gets filled, stop above the gap, 1:3', [
    'Buy when bearish fair value gap appears',
    'Sell when bullish fair value gap appears',
    'Stop on the far side of what gave the signal',
    'Target 3R',
  ]],
  ['Mark yesterday high and low. If price goes above yesterday high and closes back below, sell. target yesterday low', [
    'Sell when price crosses above yesterday’s high in the last 10 candles and price crosses below yesterday’s high',
    'Close sells when low is below yesterday’s low',
    'Stop 2 average candles away',
  ]],
  ['buy when 9 ema crosses 21 ema up and adx more than 25, exit when they cross back', [
    'Buy when EMA 9 crosses above EMA 21 and ADX 14 is above 25',
    'Close buys when EMA 9 crosses below EMA 21',
    'Stop 2 average candles away',
  ]],
  ['Buy when the macd histogram gets bigger for 3 candles in a row', [
    'Buy when MACD 12, Histogram is above the MACD 12, Histogram one candle earlier and the MACD 12, Histogram one candle earlier is above the MACD 12, Histogram 2 candles earlier and the MACD 12, Histogram 2 candles earlier is above the MACD 12, Histogram 3 candles earlier',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when the candle is bigger than 2 times the average candle and green', [
    'Buy when size of the candle is above 2 times the average of size of the candle over 20 candles and price is above open',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when volume is 3 times the average and the candle is green and price above 50 sma', [
    'Buy when volume is above 3 times average volume of 20 candles and price is above open and price is above SMA 50',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price closes above the kijun and the tenkan is above kijun and price is above the cloud. stop below kijun', [
    'Buy when price crosses above Ichimoku 9, Base Line and Ichimoku 9, Conversion Line is above Ichimoku 9, Base Line and price is above Ichimoku 9, Leading Span A and price is above Ichimoku 9, Leading Span B',
    'Stop on Ichimoku 9, Base Line',
    'Target 2R',
  ]],
  ['buy when supertrend 10 3 flips to buy and close when it flips to sell', [
    'Buy when price crosses above Supertrend 10',
    'Close buys when price crosses below Supertrend 10',
    'Stop 2 average candles away',
  ]],
  ['buy when psar is below price and price crosses 50 ema, trail the stop with psar', [
    'Buy when SAR is below price and price crosses above EMA 50',
    'Close buys when price crosses below SAR',
    'Stop 2 average candles away',
  ]],
  ['buy when stoch k crosses d below 20, sell when k crosses d above 80', [
    'Buy when Stoch 14, %K crosses above Stoch 14, %D and Stoch 14, %K is below 20',
    'Sell when Stoch 14, %K crosses below Stoch 14, %D and Stoch 14, %K is above 80',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy when cci crosses -100 up. sell when cci crosses 100 down', [
    'Buy when CCI 20 crosses above -100',
    'Sell when CCI 20 crosses below 100',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy when williams r is under -80 and price is above the 200 ma', [
    'Buy when Williams %R 14 is below -80 and price is above SMA 200',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when money flow index is less than 20', [
    'Buy when MFI 14 is below 20',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when atr is rising and price breaks the 20 candle high', [
    'Buy when ATR 14 is rising and price crosses above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price is 3% below the 50 sma and take profit when it is back at the 50 sma', [
    'Buy when price is below 3% below SMA 50',
    'Close buys when high is above SMA 50',
    'Stop 2 average candles away',
  ]],
  ['buy when price falls 10% from the high, sell when it is up 20% from the low', [
    'Buy when distance from the highest high of 50 candles, in %, is below -10',
    'Sell when distance from the lowest low of 50 candles, in %, is above 20',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['dca: buy every monday', [
    'Buy when it is 00:00 UTC',
    'Stop 2 average candles away',
    'Target 2R',
    'Not on Sunday, Tuesday, Wednesday, Thursday, Friday, Saturday',
  ]],
  ['buy at 8 am london time and close at 4 pm', [
    'Buy when it is 08:00 London time',
    'Close buys when it is 16:00 London time',
    'Stop 2 average candles away',
  ]],
  ['buy at the close of the day if the day is red, sell at the open the next day', [
    'Buy when it is 00:00 UTC and price is below today’s open',
    'Close buys when it is 00:00 UTC',
    'Stop 2 average candles away',
  ]],
  ['buy the inside bar breakout on the daily, stop on the other side', [
    'Buy when price crosses above high of the mother bar',
    'Stop on Low of the mother bar',
    'Target 2R',
    '1d candles',
  ]],
  ['buy when morning star forms near support, sell when evening star forms near resistance', [
    'Buy when Morning star and low is below lowest low of the last 20 candles',
    'Sell when Evening star and high is above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy when a doji appears after a downtrend', [
    'Buy when Doji (neutral) appears and price is below EMA 200',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when a hammer appears at the lower bollinger band', [
    'Buy when Hammer (bullish) appears and low is below BB 20, Lower',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy above round number', [
    'Buy when price closes above a round number',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when the last 2 candles are green and the one before was red', [
    'Buy when 2 green candles in a row and the close 2 candles earlier is below the open 2 candles earlier',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price makes a higher low', [
    'Buy when price makes a higher low',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price makes a lower low and then a higher high', [
    'Buy when price makes a lower low in the last 10 candles and price makes a higher high',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price consolidates for 10 candles then breaks out', [
    'Buy when range of the 10 candles before, in average candles, is below 3 in the last 10 candles and price crosses above highest high of the last 10 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when keltner channel upper is broken, trail stop 2 atr', [
    'Buy when price crosses above KC 20, Upper',
    'Stop 2 average candles away',
    'Stop trails 1R behind',
  ]],
  ['enter long when close crosses over the upper donchian 20, exit when close crosses under the lower donchian 10', [
    'Buy when price crosses above the DC 20, Upper one candle earlier',
    'Close buys when price crosses below the DC 10, Lower one candle earlier',
    'Stop 2 average candles away',
  ]],
  ['buy when the 50 sma is rising and price pulls back to it and a bullish candle closes', [
    'Buy when SMA 50 is rising and low is below SMA 50 and price is above SMA 50 and price is above open',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['if 1h trend is up (price above 50 ema) and 5m rsi goes under 30, buy. stop 1%, target 2%', [
    'Buy when price is above 1h EMA 50 and RSI 14 crosses below 30',
    'Stop 1% away',
    'Target 2% away',
    '5m candles',
  ]],
  ['buy when weekly rsi is under 30', [
    'Buy when 1W RSI 14 is below 30',
    'Stop 2 average candles away',
    'Target 2R',
    '1d candles',
  ]],
  ['when price is above the daily open and breaks the high of the last hour, buy', [
    'Buy when price is above today’s open and price crosses above 1h previous candle’s high',
    'Stop 2 average candles away',
    'Target 2R',
    '5m candles',
  ]],
  ['buy if the previous candle closed above its high', [
    'Buy when price is above previous candle’s high in the last 2 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when current close is higher than the previous close 3 times in a row', [
    'Buy when 3 higher closes in a row',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ["buy when price closes above the previous candle's high and rsi is above 50, stop below the previous candle's low", [
    'Buy when price crosses above previous candle’s high and RSI 14 is above 50',
    'Stop beyond the low or high of the last 2 candles',
    'Target 2R',
  ]],
  ['sell when price breaks the head and shoulders neckline, target same as the head height', [
    'Sell when price breaks the neckline of a head and shoulders',
    'Close sells when low is below the target of “price breaks the neckline of a head and shoulders”',
    'Stop 2 average candles away',
  ]],
  ['buy on a retest of the broken resistance, stop under it, target 1:2', [
    'Buy when price breaks above and comes back to highest high of the last 20 candles',
    'Stop on the far side of it (price breaks above and comes back to highest high of the last 20 candles)',
    'Target 2R',
  ]],
  ["buy when price breaks yesterday's high, stop at yesterday's low, close at the end of the day", [
    'Buy when price crosses above yesterday’s high',
    'Close buys when it is 00:00 UTC',
    'Stop on Yesterday’s low',
  ]],
  ['buy when the fast ema 12 crosses the slow ema 26, stop 50 pips, target 100 pips on eurusd', [
    'Buy when EMA 12 crosses above EMA 26',
    'Stop 50 pips away',
    'Target 100 pips away',
    'EUR/USD',
  ]],
  ['Buy when rsi makes a higher low and price makes a lower low', [
    'Buy when bullish divergence with RSI 14',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when elliott wave 3 starts', [
    'Buy when Elliott wave 3 up begins',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price crosses above the vah of the volume profile', [
    'Buy when price crosses above Value area high of the day before',
    'Stop 2 average candles away',
    'Target 2R',
    '15m candles',
  ]],
  ['buy 1 when down 5% double the size, martingale', [
    'Buy when price change over 24 hours, in %, is below -5',
    'Stop 2 average candles away',
    'Target 2R',
    'Double the risk after each loss, until a win',
  ]],
  ['Buy when Heikin Ashi candles turn from red to green. Close when they turn red', [
    'Buy when Heikin Ashi close crosses above Heikin Ashi open',
    'Close buys when Heikin Ashi close crosses below Heikin Ashi open',
    'Stop 2 average candles away',
  ]],
  ['buy when the heikin ashi candle is green and has no lower wick, above 200 ema', [
    'Buy when 1 green Heikin Ashi candles in a row and green Heikin Ashi candle without a lower wick and price is above EMA 200',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price closes outside the lower bollinger band and the next candle is green', [
    'Buy when price crosses below BB 20, Lower in the last 2 candles and price is above open',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when stoch rsi k crosses above d under 20 and price above 200 ema, stop below swing low, tp 1.5', [
    'Buy when Stoch RSI 3, K crosses above Stoch RSI 3, D and Stoch RSI 3, K is below 20 and price is above EMA 200',
    'Stop beyond the low or high of the last 10 candles',
    'Target 1.5R',
  ]],
  ['buy when awesome oscillator crosses above zero', [
    'Buy when AO crosses above 0',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when ao goes from red to green', [
    'Buy when AO is rising',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when trix crosses zero up', [
    'Buy when TRIX 18 crosses above 0',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when chaikin money flow is above 0 and price is above vwap', [
    'Buy when CMF 20 is above 0 and price is above VWAP',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price is above ema 200 on the daily and hma 55 on 1h turns green', [
    'Buy when price is above 1D EMA 200 and HMA 55 is rising',
    'Stop 2 average candles away',
    'Target 2R',
    '1h candles',
  ]],
  ['buy when linear regression channel lower is touched', [
    'Buy when low is below Lower line of the regression channel of 100 candles and high is above Lower line of the regression channel of 100 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when the choppiness index is under 38 and price breaks the 20 day high', [
    'Buy when CHOP 14 is below 38 and price crosses above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
    '1d candles',
  ]],
  ['sell when price hits a supply zone with a shooting star. stop over the zone. target the next demand zone', [
    'Sell when price comes back to a supply zone in the last 20 candles and Shooting star (bearish) appears',
    'Close sells when low is below lowest low of the last 20 candles',
    'Stop on the far side of it (price comes back to a demand zone)',
  ]],
  ['buy when price breaks the symmetrical triangle up; target triangle height; stop under the triangle', [
    'Buy when price breaks up out of a symmetrical triangle',
    'Close buys when high is above the target of “price breaks up out of a symmetrical triangle”',
    'Stop on the far side of it (price breaks up out of a symmetrical triangle)',
  ]],
  ['Buy the w pattern', [
    'Buy when price breaks the neckline of a double bottom',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when a bullish bat pattern is done, stop under x, target 1R', [
    'Buy when bullish Bat pattern completes',
    'Stop on the far side of it (bullish Bat pattern completes)',
    'Target 1R',
  ]],
  ['take a long when the 5 minute opens above the 30 min opening range. stop middle of the range. target the range size', [
    'Buy when price is above high of the 00:00 to 00:30 range (UTC)',
    'Close buys when high is above one range above the 00:00 to 00:30 range (UTC)',
    'Stop on Middle of the 00:00 to 00:30 range (UTC)',
    '5m candles',
  ]],
  ['Buy when price closes above the New York session high', [
    'Buy when price crosses above high of the New York session',
    'Stop 2 average candles away',
    'Target 2R',
    '15m candles',
  ]],
  ['My strategy is simple. I use the 200 ema for trend. If price is above it I only buy. I wait for price to come back to the 50 ema and then I want to see a bullish engulfing candle. My stop loss goes under the engulfing candle and my target is 2 times my risk.', [
    'Buy when price is above EMA 200 and low is below EMA 50 and high is above EMA 50 and Engulfing (bullish) appears',
    'Stop beyond the candle that gave the signal',
    'Target 2R',
  ]],
  ['London breakout strategy. Take the high and low from 3am to 8am London time. At 8am put buy stop above the high and sell stop below the low. Stop loss at the other side. Take profit same size as the range.', [
    'Buy when price crosses above high of the 03:00 to 08:00 range (London time)',
    'Sell when price crosses below low of the 03:00 to 08:00 range (London time)',
    'Close buys when high is above one range above the 03:00 to 08:00 range (London time)',
    'Close sells when low is below one range below the 03:00 to 08:00 range (London time)',
    'Stop on Low of the 03:00 to 08:00 range (London time) for buys and High of the 03:00 to 08:00 range (London time) for sells',
    '15m candles',
  ]],
  ['ICT silver bullet: at 10am to 11am new york look for liquidity sweep then FVG, enter on fvg, stop above/below the swing, target 2r', [
    'Buy when low is below lowest low of the last 20 candles in the last 10 candles and price is above lowest low of the last 20 candles in the last 10 candles and bullish fair value gap appears',
    'Sell when high is above highest high of the last 20 candles in the last 10 candles and price is below highest high of the last 20 candles in the last 10 candles and bearish fair value gap appears',
    'Stop beyond the low or high of the last 10 candles',
    'Target 2R',
    'Only 10:00 to 11:00 New York time',
  ]],
  ['Supply and demand on gold 15 min. Buy from demand zone when rsi is oversold, sell from supply zone when rsi is overbought. sl outside the zone. tp 1:3', [
    'Buy when price comes back to a demand zone in the last 20 candles and RSI 14 is below 30',
    'Sell when price comes back to a supply zone in the last 20 candles and RSI 14 is above 70',
    'Stop on the far side of what gave the signal',
    'Target 3R',
    'XAU/USD',
    '15m candles',
  ]],
  ['Larry Williams: buy when williams %r 14 under -80 for oversold and above 200 sma, sell when over -20', [
    'Buy when Williams %R 14 is below -80 and price is above SMA 200',
    'Sell when Williams %R 14 is above -20',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['5 8 13 ema strategy: buy when 5 crosses above 8 and both are above 13. sell when 5 crosses below 8 and both below 13', [
    'Buy when EMA 5 crosses above EMA 8 and EMA 5 is above EMA 13 and EMA 8 is above EMA 13',
    'Sell when EMA 5 crosses below EMA 8 and EMA 5 is below EMA 13 and EMA 8 is below EMA 13',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy when the 10 ema crosses the 30 ema from below and volume higher than normal. sell when it crosses from above', [
    'Buy when EMA 10 crosses above EMA 30 and volume is above average volume of 20 candles',
    'Sell when EMA 10 crosses below EMA 30',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['When the bands are tight and price breaks the upper band, go long. Exit when price touches the middle band.', [
    'Buy when BB 20, Upper is below KC 20, Upper in the last 10 candles and BB 20, Lower is above KC 20, Lower in the last 10 candles and price crosses above BB 20, Upper',
    'Close buys when low is below BB 20, Basis',
    'Stop 2 average candles away',
  ]],
  ['Trade the trend: 4h ema 50 above ema 200, then on 15m wait for rsi to go under 40 and come back above 40, buy. SL 1.5 ATR TP 3 ATR', [
    'Buy when 4h EMA 50 is above 4h EMA 200 and RSI 14 crosses below 40 in the last 10 candles and RSI 14 crosses above 40',
    'Stop 1.5 average candles away',
    'Target 2R',
    '15m candles',
  ]],
  ['Buy if price is above the 20 day moving average and stochastic is below 20 and turning up', [
    'Buy when price is above SMA 20 and Stoch 14, %K is below 20 and Stoch 14, %K is rising',
    'Stop 2 average candles away',
    'Target 2R',
    '1d candles',
  ]],
  ['Gold: buy at support and sell at resistance with rsi confirmation (under 35 for buys, over 65 for sells)', [
    'Buy when low is below lowest low of the last 20 candles and RSI 14 is below 35',
    'Sell when high is above highest high of the last 20 candles and RSI 14 is above 65',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
    'XAU/USD',
  ]],
  ['Buy the dip: when price is down 3% in 1 day and above the 200 day sma. take profit 4% stop 3%', [
    'Buy when price change over 24 hours, in %, is below -3 and price is above SMA 200',
    'Stop 3% away',
    'Target 4% away',
    '1d candles',
  ]],
  ["Fade the gap: when price gaps down more than 1%, buy, close the trade at yesterday's close", [
    'Buy when Opening gap, in %, is below -1',
    'Close buys when high is above 1D close',
    'Stop 2 average candles away',
  ]],
  ['If price makes a new 50 day high, buy. Exit at a 20 day low. ', [
    'Buy when price crosses above highest high of the last 50 candles',
    'Close buys when price crosses below lowest low of the last 20 candles',
    'Stop 2 average candles away',
    '1d candles',
  ]],
  ['Nasdaq 5 min. trade only 9:30 to 11:00 new york time. buy when price breaks high of first 5 minute candle. stop is low of that candle. target 2r', [
    'Buy when price crosses above high of the 09:30 to 09:35 range (New York time)',
    'Stop on Low of the 09:30 to 09:35 range (New York time)',
    'Target 2R',
    'Only 09:30 to 11:00 New York time',
    'QQQ',
    '5m candles',
  ]],
  ['3 ducks trading system: price above 60 sma on 4h, 1h and 5m, buy when price breaks 5m last high', [
    'Buy when price is above 4h SMA 60 and price is above 1h SMA 60 and price is above SMA 60 and price crosses above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
    '5m candles',
  ]],
  ['CCI: buy when cci goes above 100, close when it drops below 100', [
    'Buy when CCI 20 crosses above 100',
    'Close buys when CCI 20 crosses below 100',
    'Stop 2 average candles away',
  ]],
  ['Triple supertrend: supertrend 10 1, supertrend 11 2 and supertrend 12 3. buy when all are green and price above 200 ema. sell when all are red and below 200 ema', [
    'Buy when price is above Supertrend 10 and price is above Supertrend 11 and price is above Supertrend 12 and price is above EMA 200',
    'Sell when price is below Supertrend 10 and price is below Supertrend 11 and price is below Supertrend 12 and price is below EMA 200',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy when price closes above the ichimoku cloud and the chikou span is above price', [
    'Buy when price is above Ichimoku 9, Leading Span A and price is above Ichimoku 9, Leading Span B and price is above the close 26 candles earlier',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['ema 21 bounce: in uptrend when candle touches 21 ema and closes above it buy. stop 10 pips under the ema. tp 20 pips on gbpusd', [
    'Buy when low is below EMA 21 and price is above EMA 21 and price is above EMA 200 and high is above EMA 21',
    'Stop on 0.001 below EMA 21',
    'Target 20 pips away',
    'GBP/USD',
  ]],
  ['Camarilla pivots: buy at s3 sell at r3', [
    'Buy when low is below Camarilla S3',
    'Sell when high is above Camarilla R3',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Buy at the 61.8 fib, stop under the 78.6, target the 1.618 extension', [
    'Buy when price pulls back to the Fib 0.618 level',
    'Close buys when high is above the Fib 1.618 extension',
    'Stop on The Fib 0.786 level',
  ]],
  ['order block + fvg: buy when price returns to the order block that has a fair value gap. stop below. rr 1:4', [
    'Buy when price comes back to a bullish order block in the last 20 candles and bullish fair value gap appears',
    'Stop beyond the low or high of the last 10 candles',
    'Target 4R',
  ]],
  ['Buy when rsi 2 is under 10 and price is above 200 sma. Exit when rsi 2 goes over 70', [
    'Buy when RSI 2 is below 10 and price is above SMA 200',
    'Close buys when RSI 2 crosses above 70',
    'Stop 2 average candles away',
  ]],
  ['When the macd line crosses over signal and the histogram is green, buy. when macd crosses under and histogram red, sell. tp 2% sl 1%', [
    'Buy when MACD 12 crosses above MACD 12, Signal line and MACD 12, Histogram is above 0',
    'Sell when MACD 12 crosses below MACD 12, Signal line and MACD 12, Histogram is below 0',
    'Stop 1% away',
    'Target 2% away',
  ]],
  ["Buy at the 200 ema when there's a pin bar. stop below the wick. target previous high", [
    'Buy when low is below EMA 200 and high is above EMA 200 and bullish pin bar',
    'Close buys when high is above highest high of the last 20 candles',
    'Stop beyond the candle that gave the signal',
  ]],
  ['Short when price is rejected at the 50 ema in a downtrend', [
    'Sell when high is above EMA 50 and price is below EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Breakout of 1 hour range: price stays in a range for 20 candles then a strong candle closes outside. enter in the direction of the breakout. stop in the middle of the range', [
    'Buy when range of the 20 candles before, in average candles, is below 4 in the last 10 candles and price crosses above highest high of the last 20 candles',
    'Sell when range of the 20 candles before, in average candles, is below 4 in the last 10 candles and price crosses below lowest low of the last 20 candles',
    'Stop on Middle of the last 20 candles',
    'Target 2R',
    'Close on the opposite signal',
    '1h candles',
  ]],
  ['Buy when price crosses vwap and volume spikes. stop 0.5%, take profit 1%. only between 9:30am and 12pm new york', [
    'Buy when price crosses above VWAP and volume is above average volume of 20 candles',
    'Stop 0.5% away',
    'Target 1% away',
    'Only 09:30 to 12:00 New York time',
  ]],
  ['mean reversion: when price is 2 standard deviations below the 20 sma buy, exit at the sma', [
    'Buy when price is below BB 20, Lower',
    'Close buys when high is above BB 20, Basis',
    'Stop 2 average candles away',
  ]],
  ['ADX above 25 and plus di above minus di buy; adx above 25 and minus di above plus di sell', [
    'Buy when ADX 14 is above 25 and DMI 14, +DI is above DMI 14, -DI',
    'Sell when ADX 14 is above 25 and DMI 14, -DI is above DMI 14, +DI',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['If the last candle is a doji and next candle breaks its high, buy', [
    'Buy when Doji (neutral) appears in the last 2 candles and price crosses above previous candle’s high',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['ema 9 and vwap: long when price is over both, short when price is under both', [
    'Buy when price is above EMA 9 and price is above VWAP',
    'Sell when price is below EMA 9 and price is below VWAP',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['Engulfing at the trend line in direction of trend', [
    'Buy when Engulfing (bullish) appears and price bounces up from a rising trendline in the last 20 candles',
    'Sell when Engulfing (bearish) appears and price turns down at a falling trendline in the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['On the daily find a bullish order block. On 1h wait for a change of character in the block. Then enter. SL below the block TP 1:5', [
    'Buy when price comes back to a bullish order block on the 1D in the last 400 candles and price crosses above highest high of the last 20 candles in the last 20 candles',
    'Stop on the far side of it (price comes back to a bullish order block)',
    'Target 5R',
    '1h candles',
  ]],
  ['Only trade tuesday to thursday, buy when 20 ema crosses 50 ema, max 1 trade per day', [
    'Buy when EMA 20 crosses above EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
    'Not on Sunday, Monday, Friday, Saturday',
    'At most 1 trade a day',
  ]],
  ['buy when price crosses above 20 ema, take half at 1r, other half at 3r, move stop to entry after first target', [
    'Buy when price crosses above EMA 20',
    'Stop 2 average candles away',
    'Close 50% of the trade at 1R',
    'Close another 50% of the trade at 3R',
    'Stop to break even after the first part',
  ]],
  ['take 30% off at 1r and 30% at 2r, rest trail with 20 ema. buy on 20/50 ema cross', [
    'Buy when EMA 20 crosses above EMA 50',
    'Close buys when price crosses below EMA 20',
    'Stop 2 average candles away',
    'Close 30% of the trade at 1R',
    'Close another 30% of the trade at 2R',
  ]],
  ['buy when price is within 1% of the 200 ema', [
    'Buy when price is above 1% below EMA 200 and price is below 1% above EMA 200',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when distance between 20 ema and 50 ema is growing', [
    'Buy when the distance between EMA 20 and EMA 50 is rising',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price is near the lower bollinger band', [
    'Buy when low is below BB 20, Lower',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['rsi above 50 and macd above 0 and price above ema 50: buy. rsi below 50, macd below 0, price below ema50: sell', [
    'Buy when RSI 14 is above 50 and MACD 12 is above 0 and price is above EMA 50',
    'Sell when RSI 14 is below 50 and MACD 12 is below 0 and price is below EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy every time the price goes up 1%', [
    'Buy when price change over 24 hours, in %, is above 1',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['when rsi hits 70 sell, when it hits 30 buy', [
    'Buy when RSI 14 crosses below 30',
    'Sell when RSI 14 crosses above 70',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy low sell high', [
    'Stop 2 average candles away',
    'Target 2R',
    'Not understood: high',
  ]],
  ['buy when price breaks the channel', [
    'Buy when price crosses above the DC 20, Upper one candle earlier',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when price hits the bottom of the range and sell at the top of the range', [
    'Buy when low is below lowest low of the last 20 candles',
    'Sell when high is above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy when price breaks above the high of the last 3 candles, stop below the low of the last 3 candles, tp 1.5r', [
    'Buy when price crosses above highest high of the last 3 candles',
    'Stop beyond the low or high of the last 3 candles',
    'Target 1.5R',
  ]],
  ['Buy when price breaks above the 4 hour high', [
    'Buy when price crosses above 4h previous candle’s high',
    'Stop 2 average candles away',
    'Target 2R',
    '15m candles',
  ]],
  ['buy when Bollinger bands expand after a squeeze and candle closes above', [
    'Buy when BBW 20, Bollinger BandWidth is rising and BB 20, Upper is below KC 20, Upper in the last 10 candles and BB 20, Lower is above KC 20, Lower in the last 10 candles',
    'Stop 2 average candles away',
    'Target 2R',
    'Not understood: candle crosses above',
  ]],
  ['enter when 3 of the last candles are green and macd is green', [
    'Buy when MACD 12 is above MACD 12, Signal line',
    'Sell when MACD 12 is below MACD 12, Signal line',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy when the kdj crosses up', [
    'Buy when Stoch 14, %K crosses above Stoch 14, %D',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when rsi goes below 30 on the 5m while rsi is above 50 on the 1h', [
    'Buy when RSI 14 crosses below 30 and 1h RSI 14 is above 50',
    'Stop 2 average candles away',
    'Target 2R',
    '5m candles',
  ]],
  ['short if price is overextended 3 atr above the 21 ema', [
    'Sell when price is above 3 average candles above EMA 21',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ["buy when a red candle is followed by a green candle that closes above the red candle's high", [
    'Buy when the close one candle earlier is below the open one candle earlier and price is above open and price crosses above previous candle’s high',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when candle has long lower wick at support', [
    'Buy when Long lower shadow (bullish) appears and low is below lowest low of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Wait for two touches of support then buy on the third touch', [
    'Buy when low is below lowest low of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
    'Not understood: the third touch',
  ]],
  ['buy when price closes above the weekly open, stop below the monday low', [
    'Buy when price crosses above this week’s open',
    'Stop on Monday’s low',
    'Target 2R',
    '15m candles',
  ]],
  ['sell when price takes out the london high in the new york session and closes back inside', [
    'Sell when high is above high of the London session and price is below high of the London session',
    'Stop 2 average candles away',
    'Target 2R',
    'Only New York hours, 08:00 to 17:00 New York time',
    '15m candles',
  ]],
  ['buy when ema 50 is flat and price crosses above it', [
    'Buy when the move of EMA 50 over 10 candles, in average candles, is below 0.5 and price crosses above EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy on a moving average crossover, sell on the opposite', [
    'Buy when SMA 9 crosses above SMA 21',
    'Sell when SMA 9 crosses below SMA 21',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
  ]],
  ['buy when price is above the cloud and the cloud is green', [
    'Buy when price is above Ichimoku 9, Leading Span A and price is above Ichimoku 9, Leading Span B and Ichimoku 9, Leading Span A is above Ichimoku 9, Leading Span B',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['sell when the kumo turns red and price is below the kijun', [
    'Sell when Ichimoku 9, Leading Span A crosses below Ichimoku 9, Leading Span B and price is below Ichimoku 9, Base Line',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy at a bullish ema crossover when rsi is above 50, stop under the last low', [
    'Buy when EMA 9 crosses above EMA 21 and RSI 14 is above 50',
    'Stop beyond the low or high of the last 10 candles',
    'Target 2R',
  ]],
  ['buy when a three white soldiers pattern forms above the 200 ema', [
    'Buy when Three white soldiers and price is above EMA 200',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['buy when the rb ghost pivots is rising', [
    'Buy when RB Ghost pivots is rising',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when price crosses above the 50 ema. Close a third at 1R, a third at 2R and the rest at 4R. Move the stop to break even after TP1', [
    'Buy when price crosses above EMA 50',
    'Stop 2 average candles away',
    'Target 4R',
    'Close 33.3% of the trade at 1R',
    'Close another 33.3% of the trade at 2R',
    'Stop to break even after the first part',
  ]],
  ['Buy when price bounces off a round number, stop below it, target 2R', [
    'Buy when price bounces up from a round number',
    'Stop on the far side of it (price bounces up from a round number)',
    'Target 2R',
  ]],
  ['Buy when price breaks above a round number in an uptrend, take profit at the next round number', [
    'Buy when price closes above a round number and price is above EMA 200',
    'Close buys when high is above the round number above price',
    'Stop 2 average candles away',
  ]],
  ['Buy BTC when price bounces off a multiple of 1000 and rsi is below 40', [
    'Buy when price bounces up from a round number (every 1000) and RSI 14 is below 40',
    'Stop 2 average candles away',
    'Target 2R',
    'BTC/USD',
  ]],
  ['Short EURUSD when price rejects the 00 level, stop 20 pips, target 40 pips', [
    'Sell when price turns down at a round number (every 0.01)',
    'Stop 20 pips away',
    'Target 40 pips away',
    'EUR/USD',
  ]],
  ['Buy a pin bar at a psychological level above the 200 ema', [
    'Buy when bullish pin bar and price is at a round number and price is above EMA 200',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Sell the break of a whole number in a downtrend, close 50% at 1R and the rest at 3R', [
    'Sell when price closes below a round number and price is below EMA 200',
    'Stop 2 average candles away',
    'Target 3R',
    'Close 50% of the trade at 1R',
  ]],
  ['Buy when delta turns positive above the 50 ema', [
    'Buy when Delta (bought less sold) crosses above 0 and price is above EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when there is strong buying volume and price breaks the 20 candle high', [
    'Buy when Delta (bought less sold) is above 2 times the average of the size of the delta over 20 candles and price crosses above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy on a bullish CVD divergence at support', [
    'Buy when bullish divergence with Cumulative delta in the last 20 candles and low is below lowest low of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when more is bought than sold for 3 candles and price is above vwap', [
    'Buy when Delta (bought less sold) is above 0 and the Delta (bought less sold) one candle earlier is above 0 and the Delta (bought less sold) 2 candles earlier is above 0 and price is above VWAP',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ["Buy when buyers absorb the selling at the previous day's low", [
    'Buy when buyers absorb the selling and low is below yesterday’s low',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy an engulfing candle confirmed by order flow', [
    'Buy when Engulfing (bullish) appears and more is bought than sold',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when CVD is rising and price is above the 50 ema', [
    'Buy when Cumulative delta is rising and price is above EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when 60% of the volume is buying and price is at support', [
    'Buy when Share of the volume that was bought, in %, is above 60 and low is below lowest low of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Sell when there is a big negative delta spike at resistance', [
    'Sell when Delta (bought less sold) is below minus 2 times the average of the size of the delta over 20 candles and high is above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when price bounces off the POC, target the value area high, stop below the value area low', [
    'Buy when low is below Point of control of the day before and price is above Point of control of the day before',
    'Close buys when high is above Value area high of the day before',
    'Stop on Value area low of the day before',
    '15m candles',
  ]],
  ['Buy when price closes back inside the value area from below, target the poc', [
    'Buy when price crosses above Value area low of the day before and price is below Value area high of the day before',
    'Close buys when high is above Point of control of the day before',
    'Stop 2 average candles away',
    '15m candles',
  ]],
  ['Buy at the POC of the last 50 candles in an uptrend', [
    'Buy when low is below Point of control of the last 50 candles and high is above Point of control of the last 50 candles and price is above EMA 200',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when price is above the value area high and retests it', [
    'Buy when price breaks above and comes back to Value area high of the day before',
    'Stop 2 average candles away',
    'Target 2R',
    '15m candles',
  ]],
  ['Buy wave 3 of an Elliott wave, stop below wave 2', [
    'Buy when Elliott wave 3 up begins',
    'Stop on the far side of it (elliott wave 3 up begins)',
    'Target 2R',
  ]],
  ['Trade the Elliott wave. Risk 1%', [
    'Buy when Elliott wave 3 up begins',
    'Sell when Elliott wave 3 down begins',
    'Stop 2 average candles away',
    'Target 2R',
    'Close on the opposite signal',
    'Risk 1%',
  ]],
  ['Buy when the wave 4 correction ends, target 1.5R', [
    'Buy when Elliott wave 5 up begins',
    'Stop 2 average candles away',
    'Target 1.5R',
  ]],
  ['Sell when five waves are complete, stop above the high', [
    'Sell when five Elliott waves up are complete',
    'Stop beyond the low or high of the last 10 candles',
    'Target 2R',
  ]],
  ['Buy after an ABC correction in an uptrend', [
    'Buy when ABC correction down is complete and price is above EMA 200',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Sell wave 5 exhaustion with rsi divergence', [
    'Sell when Elliott wave 5 down begins in the last 20 candles and bearish divergence with RSI 14',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when rsi is below 30 and the 50 ema is flat', [
    'Buy when RSI 14 is below 30 and the move of EMA 50 over 10 candles, in average candles, is below 0.5',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when the 200 ema is not flat and price crosses above the 20 ema', [
    'Buy when the move of EMA 200 over 10 candles, in average candles, is above 0.5 and price crosses above EMA 20',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when the 20 ema is above the 50 ema and the distance between them is growing', [
    'Buy when EMA 20 is above EMA 50 and the distance between EMA 20 and EMA 50 is rising',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when the 9 ema and 21 ema are moving apart and price is above both', [
    'Buy when the distance between EMA 9 and EMA 21 is rising and price is above EMA 21 and price is above EMA 9',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when the bollinger bands are expanding and price closes above the upper band', [
    'Buy when BBW 20, Bollinger BandWidth is rising and price crosses above BB 20, Upper',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy on the third touch of a rising trendline, stop below it', [
    'Buy when price bounces up from a rising trendline',
    'Stop on the far side of it (price bounces up from a rising trendline)',
    'Target 2R',
  ]],
  ['Buy when price breaks the channel, trail with atr', [
    'Buy when price crosses above the DC 20, Upper one candle earlier',
    'Stop 2 average candles away',
    'Stop trails by 3 average ranges',
  ]],
  ["Buy when price breaks above Monday's high, stop at Monday's low", [
    'Buy when price crosses above Monday’s high',
    'Stop on Monday’s low',
    'Target 2R',
    '15m candles',
  ]],
  ['Buy when price touches the lower line of the regression channel, target the middle line of the regression channel', [
    'Buy when low is below Lower line of the regression channel of 100 candles and high is above Lower line of the regression channel of 100 candles',
    'Close buys when high is above middle line of the regression channel of 100 candles',
    'Stop 2 average candles away',
  ]],
  ['Buy when 3 of the last 5 candles are green and price is above the 20 ema', [
    'Buy when Number of green candles in the last 5 is above 2 and price is above EMA 20',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy when price stays above the 50 ema for 5 candles and rsi is above 50', [
    'Buy when price is above EMA 50 and the close one candle earlier is above the EMA 50 one candle earlier and the close 2 candles earlier is above the EMA 50 2 candles earlier and the close 3 candles earlier is above the EMA 50 3 candles earlier and the close 4 candles earlier is above the EMA 50 4 candles earlier and RSI 14 is above 50',
    'Stop 2 average candles away',
    'Target 2R',
  ]],
  ['Buy the break of the high, stop below', [
    'Buy when price crosses above highest high of the last 20 candles',
    'Stop beyond the low or high of the last 10 candles',
    'Target 2R',
  ]],
  ['Sell when rsi crosses below 70. TP1 1R, TP2 2R, TP3 3R', [
    'Sell when RSI 14 crosses below 70',
    'Stop 2 average candles away',
    'Target 3R',
    'Close 33.3% of the trade at 1R',
    'Close another 33.3% of the trade at 2R',
  ]],
  ['Buy when macd crosses up. Scale out in quarters at 1R, 2R, 3R and 4R', [
    'Buy when MACD 12 crosses above MACD 12, Signal line',
    'Stop 2 average candles away',
    'Target 4R',
    'Close 25% of the trade at 1R',
    'Close another 25% of the trade at 2R',
    'Close another 25% of the trade at 3R',
  ]],
  ['Buy when price crosses above the 20 ema. Take 25% at 1R, 25% at the upper bollinger band and trail the rest with the 20 ema', [
    'Buy when price crosses above EMA 20',
    'Close buys when price crosses below EMA 20',
    'Stop 2 average candles away',
    'Close 25% of the trade at 1R',
    'Close another 25% of the trade at BB 20, Upper',
  ]],
  ['Buy when price closes above the 50 ema. Take 50% at 30 pips, 50% at 60 pips', [
    'Buy when price crosses above EMA 50',
    'Stop 2 average candles away',
    'Close 50% of the trade 30 pips away',
    'Close another 50% of the trade 60 pips away',
  ]],
  ['Buy when the 9 ema crosses above the 21 ema. Double the lot after each loss, at most 3 times', [
    'Buy when EMA 9 crosses above EMA 21',
    'Stop 2 average candles away',
    'Target 2R',
    'Double the risk after each loss, at most 3 times, until a win',
  ]],
  ['Buy when rsi crosses above 30. Martingale', [
    'Buy when RSI 14 crosses above 30',
    'Stop 2 average candles away',
    'Target 2R',
    'Double the risk after each loss, until a win',
  ]],
  ['Sell when price crosses below the 50 ema. Halve the risk after 3 losses in a row', [
    'Sell when price crosses below EMA 50',
    'Stop 2 average candles away',
    'Target 2R',
    'Halve the risk after every 3 losses in a row, until a win',
  ]],
  ['Buy when price breaks the 20 candle high. Risk 1% more after every win, maximum 3 times', [
    'Buy when price crosses above highest high of the last 20 candles',
    'Stop 2 average candles away',
    'Target 2R',
    'Risk 1% more after each win, at most 3 times, until a loss',
  ]],
  ['Buy when rsi is below 30. Risk $100 on every trade', [
    'Buy when RSI 14 is below 30',
    'Stop 2 average candles away',
    'Target 2R',
    'The same $100 at risk each time',
  ]],
  ['Buy when rsi is below 30 and add to the trade every time it drops another 1%', [
    'Buy when RSI 14 is below 30',
    'Stop 2 average candles away',
    'Target 2R',
    'Not testable: adding to a trade that is already open',
  ]],
  ['Buy on order book imbalance above vwap', [
    'Stop 2 average candles away',
    'Target 2R',
    'Not understood: VWAP (I found no rule for it)',
    'Not testable: the order book and footprints',
  ]],
];

describe('well-known systems in plain English', () => {
  it.each(SYSTEMS)('%s', (text, expected) => { expect(read(text)).toEqual(expected); });

  it('trades each of them, and knows nothing of later candles', async () => {
    const candles = madeUp(1600, 3600);
    const cut = 1337;
    for (const [text] of SYSTEMS) {
      const { recipe, setup: said } = readStrategy(text, findMarket('btc'), 'UTC');
      if (recipe.signals.buy.length + recipe.signals.sell.length === 0) continue;
      const setup = { ...describedSetup(DEFAULT_SETUP, recipe.id, said).setup, marketId: 'btc', timeframeId: '1h' };
      const run = async (shown: Candle[]) => {
        const drawing = await calculateRecipe(recipe, shown, 3600, { timeframe: '60', timezone: 'Etc/UTC' }, loadIndicator as never);
        const signals = signalsFor(setup, shown, drawing, [], recipe);
        return { signals, trades: runStrategy(setup, shown, signals, shown[300].time, { seconds: 3600 }, 2).trades };
      };
      const [all, early] = [await run(candles), await run(candles.slice(0, cut))];
      for (const side of ['buys', 'sells', 'closeBuys', 'closeSells'] as const) expect(all.signals[side].filter(i => i < cut), text).toEqual(early.signals[side]);
      const closed = early.trades.filter(t => t.reason !== 'end');
      expect(all.trades.slice(0, closed.length).map(t => [t.position.openedAt, t.exit, t.r]), text).toEqual(closed.map(t => [t.position.openedAt, t.exit, t.r]));
    }
  }, 60_000);
});

describe('the signals of indicators', () => {
  const rules = (text: string) => { const { recipe, skipped } = readStrategy(text, findMarket('btc'), 'UTC'); return [...(['buy', 'sell'] as const).map(side => rulesText(recipe, recipe.signals[side])), ...skipped.map(s => `? ${s}`)]; };
  it.each([
    ['buy when wavetrend gives a buy signal, sell when wavetrend gives a sell signal', ['Wave trend 10: buy signal', 'Wave trend 10: sell signal']],
    ['Buy when UT bot turns green and price is above the 200 ema. Opposite for sells', ['ATR trail 10: buy signal and price is above EMA 200', 'ATR trail 10: sell signal and price is below EMA 200']],
    ['buy on a green arrow from the half trend', ['Half trend 2: buy signal', '']],
    ['buy when the order blocks indicator gives a signal', ['Order blocks 5: price returns to a bullish order block', '']],
    ['buy when alphatrend fires a buy signal on the 4h', ['AlphaTrend 14: buy signal', '']],
    ['buy when squeeze momentum turns up, stop 2%', ['Squeeze 20: squeeze breaks up', '']],
    ['buy when qqe crosses above 50', ['QQE 14, Smoothed RSI crosses above 50', '']],
    ['buy when the 1h hull suite is rising', ['Hull band 55, Hull is rising', '']],
  ])('%s', (text, expected) => expect(rules(text)).toEqual(expected));
});

describe('indicators by their names', () => {
  // Said as words, these two are a cross of two averages and a divergence, which are worked out without them
  const standard = PART_INDICATORS.filter(e => e.group !== 'candlestick' && !/^(?:ma-cross|rsi-divergence-indicator)$/.test(e.id));

  it('knows each of them', () => {
    const missed = standard.filter(({ id, name }) => !readStrategy(`buy when the ${name} ${isAdded(PART_INDICATORS.find(e => e.id === id)!) && !/indicator$|oscillator$/i.test(name) ? 'indicator ' : ''}is rising`, findMarket('btc'), 'UTC').recipe.parts.some(p => p.indicator === id)).map(e => e.name);
    expect(missed).toEqual([]);
  });

  it('has values for each of them', async () => {
    const candles = madeUp(900, 3600);
    for (const { id, name } of standard) {
      const { recipe } = readStrategy(`buy when the ${name} ${isAdded(PART_INDICATORS.find(e => e.id === id)!) && !/indicator$|oscillator$/i.test(name) ? 'indicator ' : ''}is rising`, findMarket('btc'), 'UTC');
      const part = recipe.parts.find(p => p.indicator === id);
      // Averages of 20 weeks, which are more than these candles
      if (!part || id === 'bull-market-support-band') continue;
      const { values } = await calculateRecipe(recipe, candles, 3600, { timeframe: '60', timezone: 'Etc/UTC' }, loadIndicator as never);
      expect(outputsOf(id).some(o => values[`${part.key}:${o.id}`].some(Number.isFinite)), name).toBe(true);
    }
  }, 30_000);
});

describe('The ICT, liquidity and Real World indicators by their names', () => {
  const sides = (text: string) => { const { recipe, skipped } = readStrategy(text, findMarket('btc'), 'UTC'); return [...(['buy', 'sell'] as const).map(side => rulesText(recipe, recipe.signals[side])), ...skipped]; };
  it.each([
    ['Buy when liquidity channels gives a buy signal, sell when it gives a sell signal', ['Liquidity channels 10: sell-side liquidity is taken and price closes back', 'Liquidity channels 10: buy-side liquidity is taken and price closes back']],
    ['Buy when the ICT indicator gives a buy signal. Sell when it gives a sell signal', ['ICT 5: market structure shifts up', 'ICT 5: market structure shifts down']],
    ['Buy when the chart patterns indicator gives a buy signal, sell when it gives a sell signal', ['Chart patterns 5: price breaks out of a pattern upwards', 'Chart patterns 5: price breaks out of a pattern downwards']],
    ['Buy when Waddah Attar gives a buy signal', ['Explosion 20: an up move beyond the explosion line and the dead zone', '']],
    ['Buy on unicorn model buy signal', ['Unicorn 3: price returns to a bullish unicorn', '']],
    ['When Michael’s bands turn green buy, when they turn red sell', ['EMA 12 crosses above EMA 21', 'EMA 12 crosses below EMA 21']],
    ['Buy when WaveTrend gives a buy signal, sell when it gives a sell signal', ['Wave trend 10: buy signal', 'Wave trend 10: sell signal']],
  ])('%s', (text, expected) => expect(sides(text)).toEqual(expected));
});

describe('The classic indicators by their names', () => {
  it.each([
    ['Buy when the demarker gives a buy signal', 'own-demarker'],
    ['Buy when price closes above the vidya', 'own-vidya'],
    ['Buy when the impulse pip indicator gives a buy signal', 'own-impulse-moves'],
    ['Buy when the accelerator oscillator crosses above 0', 'own-accelerator'],
    ['Buy when the knoxville divergence gives a buy signal', 'own-knoxville'],
    ['Buy when price closes above the upper STARC band', 'own-starc'],
    ['Buy when the disparity index is above 2', 'own-disparity'],
    ['Buy when the NR7 gives a buy signal', 'own-narrow-range'],
    ['Buy when the natr is above 1 and the vhf is rising', 'own-normalized-range', 'own-vertical-horizontal'],
  ])('reads "%s"', (text, ...ids) => {
    const { recipe, skipped } = readStrategy(text, findMarket('btc'), 'UTC');
    expect(skipped).toEqual([]);
    expect(recipe.parts.map(p => p.indicator)).toEqual(expect.arrayContaining(ids));
  });
  it('leaves everyday words alone', () => {
    for (const text of ['Buy when the slope of the 50 ema is rising', 'Buy after an impulse move when rsi crosses above 50', 'Buy when the average price of 20 candles is rising'])
      expect(readStrategy(text, findMarket('btc'), 'UTC').recipe.parts.filter(p => /^own-(slope|impulse|typical)/.test(p.indicator))).toEqual([]);
  });
});
