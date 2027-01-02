// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { describeToRecipe } from './describe';
import { Candle } from './engine';
import {
  addMix, addPart, calculateRecipe, cleanRecipes, drawsOnPrice, emptyRecipe, findSignals, MICHAELS_BANDS, outputsOf, PART_INDICATORS, Recipe, refsOf, removePiece, ruleText, TEMPLATES,
} from './recipe';

const candles = ((): Candle[] => {
  let price = 100;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 420 }, (_, i) => {
    const open = price;
    price *= 1 + (random() - 0.5) * 0.02 + Math.sin(i / 25) * 0.002;
    return { time: 1_700_000_000 - (1_700_000_000 % 86400) + i * 3600, open, close: price, high: Math.max(open, price) * (1 + random() * 0.004), low: Math.min(open, price) * (1 - random() * 0.004), volume: 1000 + random() * 500 };
  });
})();
const run = (recipe: Recipe, shown = candles) => calculateRecipe(recipe, shown, 3600, {
  timeframe: '60', timezone: 'Etc/UTC', session: '24x7', tickerid: 'BTC/USD', currency: 'USD', mintick: 0.01, symbolType: 'crypto', lastBarConfirmed: true,
  now: (shown[shown.length - 1].time + 3600) * 1000, foregroundColor: '#fff', backgroundColor: '#000',
}, loadIndicator as never);

const ema = (length: number) => {
  let last = NaN;
  return candles.map((c, i) => {
    if (i < length - 1) return NaN;
    last = i === length - 1 ? candles.slice(0, length).reduce((s, x) => s + x.close, 0) / length : last + (c.close - last) * (2 / (length + 1));
    return last;
  });
};

describe('Michael’s bands', () => {
  it('are the 12 and 21 EMA, green while the 12 is on top', async () => {
    const { values, result, entry } = await run(MICHAELS_BANDS.recipe);
    const [fast, slow] = [ema(12), ema(21)];
    expect(entry.overlay).toBe(true);
    [30, 100, 250, 419].forEach(i => {
      expect(values['p1:plot0'][i]).toBeCloseTo(fast[i], 6);
      expect(values['p2:plot0'][i]).toBeCloseTo(slow[i], 6);
      expect(result.fills![0].colors![i]).toBe(fast[i] >= slow[i] ? '#22c55e40' : '#ef444440');
    });
  });
});

describe('own indicators', () => {
  it('never change once a candle has closed', async () => {
    const recipes = [
      ...PART_INDICATORS.map(i => addPart(emptyRecipe(i.id), i.id)),
      ...TEMPLATES.map(t => t.recipe),
      addPart(emptyRecipe('longer'), 'ema', { inputs: { length: 5 }, timeframe: 14400 }),
      addPart(emptyRecipe('longer pattern'), 'engulfing-bullish', { timeframe: 14400 }),
      addPart(emptyRecipe('fitted'), 'macd', { isFitted: true, smooth: 3 }),
    ];
    const changed: string[] = [];
    for (const recipe of recipes) {
      const full = await run(recipe);
      for (const n of [301, 335]) {
        const early = await run(recipe, candles.slice(0, n));
        for (const ref of refsOf(recipe)) {
          for (let i = 120; i < n; i++) {
            const [a, b] = [early.values[ref][i], full.values[ref][i]];
            if (Number.isFinite(a) !== Number.isFinite(b) || Math.abs(a - b) > 1e-6 * (Math.abs(b) + 1)) { changed.push(`${recipe.name} ${ref} at ${i}`); break; }
          }
        }
        if (early.buys.join() !== full.buys.filter(i => i < n).join()) changed.push(`${recipe.name} signals`);
      }
    }
    expect(changed).toEqual([]);
  }, 60_000);

  it('use only longer candles that have closed', async () => {
    const recipe = addPart(emptyRecipe(), 'sma', { inputs: { len: 1 }, timeframe: 14400 });
    const { values } = await run(recipe);
    const line = values[`p1:${outputsOf('sma')[0].id}`];
    expect(line[2]).toBeNaN();
    [3, 4, 5, 6].forEach(i => expect(line[i]).toBeCloseTo(candles[3].close, 8));
    expect(line[7]).toBeCloseTo(candles[7].close, 8);
  });

  it('work out lines from two others', async () => {
    let recipe = addPart(addPart(emptyRecipe(), 'ema', { inputs: { length: 12 } }), 'ema', { inputs: { length: 21 } });
    recipe = addMix(recipe, 'p1:plot0', 'p2:plot0');
    expect(drawsOnPrice(recipe)).toBe(true);
    recipe.mixes[0].kind = 'difference';
    expect(drawsOnPrice(recipe)).toBe(false);
    const { values } = await run(recipe);
    expect(values['p3:mix'][200]).toBeCloseTo(values['p1:plot0'][200] - values['p2:plot0'][200], 10);
    expect(removePiece(recipe, 'p1')).toMatchObject({ parts: [{ key: 'p2' }], mixes: [] });
  });

  it('signal once when all rules come true', () => {
    const values = { a: [1, 1, 3, 3, 1, 3], b: [2, 2, 2, 2, 2, 2] };
    expect(findSignals([{ left: 'a', test: 'above', right: 'b' }], values, 6)).toEqual([2, 5]);
    expect(findSignals([{ left: 'a', test: 'crosses-below', right: 2 }], values, 6)).toEqual([4]);
    expect(findSignals([], values, 6)).toEqual([]);
  });

  it('survive a backup, without the pieces that make no sense', () => {
    const saved = JSON.parse(JSON.stringify(TEMPLATES.map(t => t.recipe)));
    expect(cleanRecipes(saved)).toEqual(TEMPLATES.map(t => t.recipe));
    expect(cleanRecipes([{ id: 'x', name: 'x', parts: [{ key: 'p1', indicator: 'gone' }], bands: [{ left: 'p1:plot0', right: 'close' }] }, null, 5])[0]).toMatchObject({ parts: [], bands: [] });
    expect(cleanRecipes('nonsense')).toEqual([]);
    const good = TEMPLATES[0].recipe;
    expect(cleanRecipes([{ ...good, id: 'bad', bands: [{ left: 'p1:plot0' }] }, good]).at(-1)).toEqual(good);
  });
});

describe('describing an indicator in words', () => {
  const read = (text: string) => {
    const { recipe, skipped } = describeToRecipe(text);
    return {
      parts: recipe.parts.map(p => [p.indicator, ...Object.values(p.inputs), ...(p.timeframe ? [`${p.timeframe / 3600}h`] : [])].join(' ')),
      bands: recipe.bands.length, buy: recipe.signals.buy.map(r => ruleText(recipe, r)), sell: recipe.signals.sell.map(r => ruleText(recipe, r)), skipped,
    };
  };

  it.each([
    ['12 and 21 EMA bands', { parts: ['ema 12', 'ema 21'], bands: 1, skipped: [] }],
    ['Michaels bands', { parts: ['ema 12', 'ema 21'], bands: 1, skipped: [] }],
    ['ema 8, 13 and 21 ribbon in blue and orange', { parts: ['ema 8', 'ema 13', 'ema 21'], bands: 2, skipped: [] }],
    ['4h 12/21 ema band and the daily 200 ema', { parts: ['ema 12 4h', 'ema 21 4h', 'ema 200 24h'], bands: 1, skipped: [] }],
    ['50 EMA and 200 EMA cloud', { parts: ['ema 50', 'ema 200'], bands: 1, skipped: [] }],
    ['12 and 21 EMA band, buy when RSI crosses above 30 and sell when RSI crosses below 70', {
      parts: ['ema 12', 'ema 21', 'rsi'], bands: 1, buy: ['RSI 14 crosses above 30'], sell: ['RSI 14 crosses below 70'], skipped: [],
    }],
    ['Buy when price is above the 200 EMA and RSI is oversold. Sell on the opposite', {
      parts: ['ema 200', 'rsi'], buy: ['Price is above EMA 200', 'RSI 14 is below 30'], sell: ['Price is below EMA 200', 'RSI 14 is above 70'], skipped: [],
    }],
    ['buy and sell when the 9 ema crosses the 21 ema', { parts: ['ema 9', 'ema 21'], buy: ['EMA 9 crosses above EMA 21'], sell: ['EMA 9 crosses below EMA 21'], skipped: [] }],
    ['bollinger bands, buy when price crosses above the lower band, sell when price crosses below the upper band', {
      parts: ['bb'], buy: ['Price crosses above BB 20, Lower'], sell: ['Price crosses below BB 20, Upper'], skipped: [],
    }],
    ['buy when macd crosses above its signal line', { parts: ['macd'], buy: ['MACD 12 crosses above MACD 12, Signal line'], skipped: [] }],
    ['buy on a bullish engulfing', { parts: ['engulfing-bullish'], buy: ['Engulfing (bullish) appears'], skipped: [] }],
    ['rsi with fibonacci', { parts: ['rsi'], skipped: ['Fibonacci levels'] }],
    ['buy when the moon is happy', { parts: [], buy: [], skipped: ['the moon is happy'] }],
  ])('%s', (text, expected) => expect(read(text)).toMatchObject(expected));
});
