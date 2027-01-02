import { readStrategy } from './describe';
import { findMarket } from './markets';
import { Recipe } from './recipe';
import { defaultCost, DEFAULT_SETUP, describedSetup, StrategySetup } from './strategy';

/** A system to try the tester with. Its result is never stored: picking it runs a real test on real prices. */
export interface Sample {
  id: string;
  name: string;
  text: string;
  marketId: string;
  timeframeId: string;
  days: number;
  /** How the test came out when it was chosen. Both winners also won with double the fees, and when the test ended up to a year earlier. */
  madeMoney: boolean;
}

export const SAMPLES_CHECKED = '1 January 2027';
export const SAMPLES: Sample[] = [
  {
    id: 'sample-trend', name: 'Trend follower', marketId: 'sol', timeframeId: '4h', days: 1825, madeMoney: true,
    text: 'Buy when the 20 EMA crosses above the 50 EMA. Sell when the 20 EMA crosses below the 50 EMA. Stop 3 average candles. Close on the opposite signal.',
  },
  {
    id: 'sample-breakout', name: 'Band breakout', marketId: 'btc', timeframeId: '4h', days: 1825, madeMoney: true,
    text: 'Buy when price closes above the upper Bollinger band. Close when price closes below the middle Bollinger band. Stop 3 average candles.',
  },
  {
    id: 'sample-scalper', name: 'Fast scalper', marketId: 'btc', timeframeId: '15m', days: 365, madeMoney: false,
    text: 'Buy when the 9 EMA crosses above the 21 EMA. Sell when the 9 EMA crosses below the 21 EMA. Stop 2 average candles, target 1:2.',
  },
];

const readings = new Map<string, ReturnType<typeof readStrategy>>();
const readingOf = (sample: Sample) => {
  let reading = readings.get(sample.id);
  if (!reading) readings.set(sample.id, reading = readStrategy(sample.text, findMarket(sample.marketId), 'UTC'));
  return reading;
};

/** The rules, read from the words just as the user's own are. */
export const sampleRecipe = (id: string): Recipe | undefined => {
  const sample = SAMPLES.find(s => s.id === id);
  return sample && { ...readingOf(sample).recipe, id, name: sample.name };
};

/** Everything a sample needs to be tested. Only the balance stays the user's own. */
export const sampleSetup = (sample: Sample, balance: number): StrategySetup => ({
  ...describedSetup(DEFAULT_SETUP, sample.id, readingOf(sample).setup).setup,
  marketId: sample.marketId, timeframeId: sample.timeframeId, days: sample.days, costPct: defaultCost(findMarket(sample.marketId)), balance,
});
