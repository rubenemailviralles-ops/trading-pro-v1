import { describe, expect, it } from 'vitest';
import { StrategyTrade } from '../../replay/strategy';
import { speedAt, speedText, stepOf } from './SpeedSlider';
import { closedBy, indexAt, placeTrades } from './tradeZones';

const candles = Array.from({ length: 50 }, (_, i) => ({ time: i * 60 }));
const trade = (opened: number, exit: number, reason: StrategyTrade['reason']) => ({ position: { openedAt: opened * 60 }, exit: { time: exit * 60 }, reason, stops: [{ time: opened * 60, price: 1 }] }) as unknown as StrategyTrade;

describe('the speed bar', () => {
  it('goes from very slow to very fast and back to the same place', () => {
    expect([speedAt(0, 0.5, 50_000), speedAt(100, 0.5, 50_000)]).toEqual([0.5, 50_000]);
    for (let step = 0; step <= 100; step++) expect(Math.abs(stepOf(speedAt(step, 0.5, 50_000), 0.5, 50_000) - step)).toBeLessThanOrEqual(1);
    for (let step = 0; step <= 100; step++) expect(speedAt(step, 0.5, 100)).toBeGreaterThanOrEqual(step === 0 ? 0 : speedAt(step - 1, 0.5, 100));
  });
  it('says how fast that is', () => {
    expect([0.5, 1, 5000].map(speedText)).toEqual(['1 candle every 2 seconds', '1 candle a second', '5,000 candles a second']);
  });
});

describe('trades on the played chart', () => {
  it('records a trade only once the candle that closed it has been played', () => {
    // A target is hit during candle 10 and counts from its end. A rule closes at the start of candle 20.
    const placed = placeTrades([trade(5, 11, 'target'), trade(15, 20, 'rule')], candles, 60);
    expect(placed.map(p => [p.opened, p.closed])).toEqual([[5, 10], [15, 20]]);
    expect([10, 11, 20, 21].map(count => closedBy(placed, count))).toEqual([0, 1, 1, 2]);
  });
  it('finds the candle of a moment', () => {
    expect([0, 59, 60, 1e9].map(t => indexAt(candles, t))).toEqual([0, 0, 1, 49]);
  });
});
