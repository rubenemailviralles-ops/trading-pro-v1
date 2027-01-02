// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { averageRange, Candle } from './engine';
import { applySuggestion, compareExamples, Example, linesAt, readExamples, saveExamples, withoutRule } from './examples';
import { addPart, calculateRecipe, emptyRecipe, Recipe, ruleText } from './recipe';
import { DEFAULT_SETUP, StrategySetup } from './strategy';

const HOUR = 3600;
/** A market that wanders the same way each time */
const candles: Candle[] = (() => {
  let [seed, price] = [7, 1000];
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 900 }, (_, i) => {
    const open = price;
    price += (random() - 0.5) * 12 + Math.sin(i / 25) * 1.5;
    return { time: i * HOUR, open, high: Math.max(open, price) + random() * 4, low: Math.min(open, price) - random() * 4, close: price, volume: 100 };
  });
})();
const pricesOf = async () => ({ candles, seconds: HOUR });
const ema = (recipe: Recipe, length: number) => addPart(recipe, 'ema', { inputs: { length } });
const crossing: Recipe = { ...ema(ema(emptyRecipe('Cross'), 9), 21), signals: { buy: [{ left: 'p1:plot0', test: 'crosses-above', right: 'p2:plot0' }], sell: [{ left: 'p1:plot0', test: 'crosses-below', right: 'p2:plot0' }] } };
const setup = (change: Partial<StrategySetup> = {}): StrategySetup => ({ ...DEFAULT_SETUP, stopKind: 'swing', stopSize: 10, targetR: 2, trailR: null, ...change });
const signals = async () => calculateRecipe(crossing, candles, HOUR, {}, loadIndicator);

/** A buy at the close of a candle, with the stop under the last 10 candles and a target of twice the risk */
const buy = (at: number, change: Partial<Example['position']> = {}, more: Partial<Example> = {}): Example => {
  const entry = candles[at].close;
  const stop = Math.min(...candles.slice(at - 9, at + 1).map(c => c.low)) - 0.2;
  return {
    id: `e${at}`, marketId: 'btc', timeframeId: '1h', exit: { price: entry + 2 * (entry - stop), time: candles[at + 12].time, reason: 'target' }, moves: [], indicators: [{ id: 'ema', inputs: { length: 9 } }, { id: 'ema', inputs: { length: 21 } }], lines: [],
    position: { direction: 'long', entry, stop, initialStop: stop, target: entry + 2 * (entry - stop), trailR: null, openedAt: candles[at].time + HOUR, ...change }, ...more,
  };
};
const compare = (examples: Example[], recipe = crossing, change?: Partial<StrategySetup>) => compareExamples(examples, recipe, setup(change), [], pricesOf, loadIndicator);
const some = async (count = 3) => (await signals()).buys.filter(i => i > 80 && i < 850).slice(0, count);

describe('comparing example trades with the rules', () => {
  it('finds nothing to change when the trades follow the rules', async () => {
    const found = await compare((await some()).map(i => buy(i)));
    expect(found).toMatchObject({ count: 3, taken: 3, rules: [{ side: 'buy', hits: 3, of: 3 }], notes: [] });
    expect(found.settings.map(s => [s.name, s.isSame])).toEqual([['Stop loss', true], ['Take profit', true], ['Trailing stop', true]]);
  });

  it('forgives an entry a candle or two late, but not more', async () => {
    const at = await some();
    expect((await compare(at.map(i => buy(i + 2)))).taken).toBe(3);
    expect((await compare(at.map(i => buy(i + 3)))).taken).toBe(0);
  });

  it('shows which written rule the trades did not follow, and takes it out', async () => {
    const strict: Recipe = { ...crossing, signals: { ...crossing.signals, buy: [...crossing.signals.buy, { left: 'close', test: 'above', right: 5000 }] } };
    const found = await compare((await some()).map(i => buy(i)), strict);
    expect(found.taken).toBe(0);
    expect(found.rules.map(r => r.hits)).toEqual([3, 0]);
    expect(withoutRule(strict, found.rules[1])).toEqual(crossing.signals);
  });

  it('suggests the rule behind the trades from the indicators on the chart, and adds it for both sides', async () => {
    const written: Recipe = { ...ema(emptyRecipe('Trend'), 50), signals: { buy: [{ left: 'p1:plot0', test: 'rising', right: 0 }], sell: [{ left: 'p1:plot0', test: 'falling', right: 0 }] } };
    const at = await some(5);
    const found = await compare(at.map(i => buy(i)), written);
    const cross = found.entries.find(s => s.text === 'EMA 9 crosses above EMA 21')!;
    expect(cross).toMatchObject({ isUnused: true });
    expect(cross.usual).toBeLessThan(0.2);
    const { recipe } = applySuggestion(found, written, { buy: [], sell: [] }, cross, false);
    expect(recipe.signals.buy.map(r => ruleText(recipe, r))).toEqual(['EMA 50 is rising', 'EMA 9 crosses above EMA 21']);
    expect(recipe.signals.sell.map(r => ruleText(recipe, r))).toEqual(['EMA 50 is falling', 'EMA 9 crosses below EMA 21']);
    expect(recipe.parts.map(p => p.inputs.length)).toEqual([50, 9, 21]); // nothing that only came along to compare
    // The lines it was found with are the same ones when it is tested
    expect((await compare(at.map(i => buy(i)), recipe)).rules.find(r => r.text.includes('crosses'))).toMatchObject({ hits: 5, of: 5 });
  });

  it('suggests nothing that was missing in one of the trades', async () => {
    const at = (await some(3)).map(i => buy(i));
    const other = (await signals()).sells.find(i => i > 300)!;
    expect((await compare([...at, buy(other)], ema(emptyRecipe('x'), 50))).entries.some(s => s.text.startsWith('EMA 9 crosses'))).toBe(false);
  });

  it('reads the way of placing stops, the target and a trailing stop', async () => {
    const at = await some();
    const pct = at.map(i => { const { entry } = buy(i).position; return buy(i, { initialStop: entry * 0.98, stop: entry * 0.98, target: null, trailR: 1.5 }); });
    const found = await compare(pct);
    expect(found.settings).toMatchObject([
      { name: 'Stop loss', isSame: false, change: { stopKind: 'percent', stopSize: 2 } }, { name: 'Take profit', shown: 'None', change: { targetR: null } }, { name: 'Trailing stop', shown: '1.5R behind', change: { trailR: 1.5 } },
    ]);
  });

  it('sees a stop that is moved by hand: once to the entry, or along with the price', async () => {
    const at = await some();
    const even = at.map(i => { const e = buy(i); const risk = e.position.entry - e.position.initialStop; return { ...e, moves: [{ stop: e.position.entry, price: e.position.entry + risk }] }; });
    expect((await compare(even)).settings.find(s => s.name === 'Break even')).toMatchObject({ change: { breakEvenR: 1 } });
    const trailing = at.map(i => { const e = buy(i); const risk = e.position.entry - e.position.initialStop; return { ...e, moves: [1, 2, 3].map(n => ({ stop: e.position.entry + risk * (n - 0.5), price: e.position.entry + risk * n })) }; });
    const found = await compare(trailing);
    expect(found.settings.find(s => s.name === 'Trailing stop')).toMatchObject({ change: { trailR: 0.5 } });
    expect(found.settings.some(s => s.name === 'Break even')).toBe(false);
  });

  it('reads a stop that followed the candles, and a break even', async () => {
    const at = [300, 420, 510, 640];
    const found = await compare(at.map(i => buy(i, { trail: { kind: 'swing', size: 2, seconds: 3600 }, breakEvenR: 1 })));
    expect(found.settings.find(s => s.name === 'Trailing stop')).toMatchObject({ shown: 'Stop follows the swings', change: { trailR: null, trail: { kind: 'swing', size: 2 } } });
    expect(found.settings.find(s => s.name === 'Break even')).toMatchObject({ change: { breakEvenR: 1 } });
  });

  it('does not take a stop that was moved away for a trailing stop', async () => {
    const wider = (await some()).map(i => { const e = buy(i); return { ...e, moves: [{ stop: e.position.initialStop - 5, price: e.position.entry - 3 }] }; });
    expect((await compare(wider)).settings.find(s => s.name === 'Trailing stop')).toMatchObject({ isSame: true });
  });

  it('compares sells with the mirrored rules', async () => {
    const at = (await signals()).sells.filter(i => i > 80 && i < 850).slice(0, 3);
    const sells = at.map(i => { const e = buy(i); const { entry } = e.position; const stop = Math.max(...candles.slice(i - 9, i + 1).map(c => c.high)); return { ...e, position: { ...e.position, direction: 'short' as const, stop, initialStop: stop, target: entry - 2 * (stop - entry) } }; });
    const found = await compare(sells);
    expect(found).toMatchObject({ taken: 3, rules: [{ side: 'sell', hits: 3 }] });
    expect(found.settings.map(s => s.isSame)).toEqual([true, true, true]);
  });

  it('says that drawn lines cannot be tested, and what can', async () => {
    const at = await some();
    const { notes } = await compare(at.map(i => buy(i, {}, { lines: [candles[i].close + averageRange(candles.slice(0, i)) * 0.2] })));
    expect(notes[0]).toMatch(/^You entered near a line you drew in 3 of 3 trades/);
  });

  it('leaves out a trade whose prices are gone', async () => {
    const at = await some(3);
    const found = await compare([...at.map(i => buy(i)), buy(100, { openedAt: 123 }, { id: 'gone' })]);
    expect(found).toMatchObject({ count: 3 });
    expect(found.notes[0]).toMatch(/1 of your trades/);
  });
});

describe('the drawn lines', () => {
  const point = (time: number, price: number) => ({ time, price });
  it('gives their prices at a moment', () => {
    expect(linesAt([{ kind: 'horizontal-line', points: [point(5, 100)] }, { kind: 'trend-line', points: [point(0, 100), point(10, 110)] }, { kind: 'rectangle', points: [point(0, 90), point(9, 95)] }, { kind: 'text', points: [point(1, 7), point(2, 9)] }], 12)).toEqual([100, 112, 90, 95]);
    expect(linesAt([{ kind: 'trend-line', points: [point(0, 100), point(10, 110)] }], 40)).toEqual([]);
    expect(linesAt([{ kind: 'ray', points: [point(0, 100), point(10, 110)] }], 40)).toEqual([140]);
  });
});

describe('saved examples', () => {
  beforeEach(() => localStorage.clear());
  it('come back as they were, and broken ones are left out', () => {
    saveExamples([buy(100)]);
    expect(readExamples()).toEqual([buy(100)]);
    localStorage.setItem('strategy_examples', JSON.stringify([null, { id: 'x' }, buy(200)]));
    expect(readExamples()).toEqual([buy(200)]);
    localStorage.setItem('strategy_examples', '{oops');
    expect(readExamples()).toEqual([]);
  });
});
