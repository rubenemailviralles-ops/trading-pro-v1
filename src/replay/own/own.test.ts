// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { Candle } from '../engine';
import { findMarket, findTimeframe } from '../markets';
import { addPart, calculateRecipe, emptyRecipe, eventsOf, linesOf, mirrorRef, PART_INDICATORS, Recipe, rulesText, singleRecipe } from '../recipe';
import { DEFAULT_SETUP, runStrategy, signalsFor, suggestSignals } from '../strategy';
import { OPEN } from '../open';
import { OWN } from '.';

/** Prices that trend, turn, go quiet and jump, so that everything gets a reason to speak */
const pricesOf = (count: number, seconds: number, seed = 11): Candle[] => {
  let price = 100;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: count }, (_, i) => {
    const wild = 0.35 + Math.abs(Math.sin(i / 83)) * 1.4;
    const open = price * (random() > 0.985 ? 1 + (random() - 0.5) * 0.02 : 1);
    price = open * (1 + (random() - 0.5) * 0.012 * wild + Math.sin(i / 140) * 0.0022 + Math.sin(i / 17) * 0.0015);
    return {
      time: Date.UTC(2025, 0, 1) / 1000 + i * seconds, open, close: price, high: Math.max(open, price) * (1 + random() * 0.004 * wild), low: Math.min(open, price) * (1 - random() * 0.004 * wild),
      volume: Math.round(1000 * (0.4 + random()) * (random() > 0.95 ? 4 : 1)),
    };
  });
};
const hours = pricesOf(2400, 3600);
const days = pricesOf(900, 86_400, 3);
const quarters = pricesOf(1600, 900, 5);
const run = (recipe: Recipe, candles: Candle[], seconds: number) => calculateRecipe(recipe, candles, seconds, {
  timeframe: String(seconds / 60), timezone: 'Etc/UTC', session: '24x7', tickerid: 'BTC/USD', currency: 'USD', mintick: 0.01, symbolType: 'crypto', lastBarConfirmed: true, now: (candles[candles.length - 1].time + seconds) * 1000,
}, loadIndicator as never);

const EACH = [...OWN, ...OPEN];

describe('the app’s own indicators', () => {
  it('have names and ids of their own', () => {
    expect(new Set(PART_INDICATORS.map(i => i.id)).size).toBe(PART_INDICATORS.length);
    expect(new Set(PART_INDICATORS.map(i => i.name.toLowerCase())).size).toBe(PART_INDICATORS.length);
    OWN.forEach(own => {
      const ids = [...own.lines, ...(own.events ?? [])].map(o => o.id);
      expect(new Set(ids).size, own.id).toBe(ids.length);
      own.lines.forEach(l => { if (l.mirror) expect(own.lines.find(o => o.id === l.mirror)?.mirror, `${own.id} ${l.id}`).toBe(l.id); });
    });
  });

  it('have a value for each line and a time for each event', async () => {
    const silent: string[] = [];
    for (const { id } of EACH) {
      const recipe = addPart(emptyRecipe(id), id);
      const all = [(await run(recipe, hours, 3600)).values, (await run(recipe, quarters, 900)).values, (await run(recipe, days, 86_400)).values];
      linesOf(id).forEach(o => { if (!all.some(v => v[`p1:${o.id}`].some(Number.isFinite))) silent.push(`${id} ${o.id}`); });
      eventsOf(id).forEach(o => { if (!all.some(v => v[`p1:${o.id}`].includes(1))) silent.push(`${id} ${o.id}`); });
    }
    // Needs the fast average to get to twice the slow one
    expect(silent).toEqual(['own-pi-cycle top-down']);
  }, 60_000);

  it('never use a candle that is still to come', async () => {
    const changed: string[] = [];
    for (const { id } of EACH) {
      const recipe = addPart(emptyRecipe(id), id);
      for (const [candles, seconds] of [[hours, 3600], [quarters, 900]] as const) {
        const full = (await run(recipe, candles, seconds)).values;
        for (const count of [777, 1201, 1438]) {
          const early = (await run(recipe, candles.slice(0, count), seconds)).values;
          Object.keys(early).filter(ref => ref.startsWith('p1:')).forEach(ref => {
            const at = early[ref].findIndex((v, i) => Number.isFinite(v) !== Number.isFinite(full[ref][i]) || Math.abs(v - full[ref][i]) > 1e-9 * (Math.abs(v) + 1));
            if (at >= 0) changed.push(`${id} ${ref} at ${at} of ${count}`);
          });
        }
      }
    }
    expect(changed).toEqual([]);
  }, 120_000);

  it('does without volume, and with few candles', async () => {
    const quiet = hours.slice(0, 700).map(c => ({ ...c, volume: 0 }));
    const flat = hours.slice(0, 300).map(c => ({ ...c, open: 5, high: 5, low: 5, close: 5 }));
    for (const { id } of EACH) for (const candles of [quiet, flat, hours.slice(0, 1), hours.slice(0, 3)]) await run(addPart(emptyRecipe(id), id), candles, 3600);
  }, 60_000);
});

describe('automatic backtesting', () => {
  const market = findMarket('btc');
  const trade = async (recipe: Recipe) => {
    const setup = { ...DEFAULT_SETUP, recipeId: recipe.id };
    const ready = { ...recipe, signals: suggestSignals(recipe) };
    const signals = signalsFor(setup, hours, await run(ready, hours, 3600), [], ready);
    return { ready, result: runStrategy(setup, hours, signals, hours[300].time, findTimeframe('1h'), market.digits) };
  };

  it('trades every indicator in the list', async () => {
    const without: string[] = [];
    for (const { id } of PART_INDICATORS) {
      const { ready, result } = await trade(singleRecipe(`one-${id}`)!);
      expect(Number.isFinite(result.endBalance), id).toBe(true);
      expect(rulesText(ready, [...ready.signals.buy, ...ready.signals.sell]), id).not.toMatch(/undefined|Removed/);
      if (result.trades.length === 0) without.push(id);
    }
    // Patterns can be too rare for these prices, one needs a year of them, and the macros last 20 minutes
    expect(without.filter(id => id.startsWith('own-'))).toEqual(['own-ict-macros', 'own-pi-cycle']);
  }, 120_000);

  it('trades a signal at the open of the next candle, and mirrors it for sells', async () => {
    const { ready, result } = await trade(addPart(emptyRecipe('trail'), 'own-atr-trail'));
    expect(ready.signals.buy[0]).toEqual({ left: 'p1:signal-up', test: 'appears', right: 0 });
    expect(mirrorRef(ready, 'p1:signal-up')).toBe('p1:signal-down');
    const { buys, sells } = await run(ready, hours, 3600);
    result.trades.forEach(t => {
      const at = hours.findIndex(c => c.time === t.position.openedAt);
      expect((t.position.direction === 'long' ? buys : sells).includes(at - 1)).toBe(true);
      expect(t.position.entry).toBe(hours[at].open);
    });
  });

  it('only hears a signal of longer candles once they have closed', async () => {
    const { values } = await run(addPart(emptyRecipe('slow'), 'own-atr-trail', { timeframe: 14400 }), hours, 3600);
    const at = values['p1:signal-up'].flatMap((v, i) => (v === 1 ? [i] : []));
    expect(at.length).toBeGreaterThan(3);
    at.forEach(i => expect((hours[i].time + 3600) % 14400).toBe(0));
  });
});
