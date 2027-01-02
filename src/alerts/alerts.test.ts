// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Drawing } from 'lightweight-charts-drawing';
import { type Candle, type Exit, groupCandles, type Position } from '../replay/engine';
import { findTimeframe, type Market, type Timeframe } from '../replay/markets';
import { advance } from '../replay/live';
import { stopSteps } from '../replay/trails';
import { PriceError } from '../replay/prices';
import { emptyRecipe, type Recipe } from '../replay/recipe';
import { brokenReason, type Hit, neededSince, type PriceAlert, type ProgressMap } from './alerts';
import { createChecker, isForexClosed, isFundClosed } from './checker';
import { tracksOf } from './lines';
import type { TradeProgressMap, Urgent, WatchedTrade } from './trades';

const T0 = Date.parse('2026-12-28T12:00:00Z') / 1000; // a Monday
const candle = (time: number, close: number, change: Partial<Candle> = {}): Candle => ({ time, open: close, high: close, low: close, close, volume: 1, ...change });
const drawing = (kind: string, points: [number, number][], style = {}) =>
  ({ id: 'd', kind, points: points.map(([time, price]) => ({ time, price })), style: { color: '#fff', width: 1, ...style } }) as unknown as Drawing;
const flat = { candles: [], seconds: 3600, isLog: false };
const at = (d: Drawing, time: number, scale: Partial<typeof flat> = {}) => tracksOf(d, { ...flat, ...scale }).map(t => t.priceAt(time));

describe('where a drawn line is', () => {
  it('follows a trend line past its end, but not before its start', () => {
    const line = drawing('trend-line', [[T0, 100], [T0 + 7200, 120]]);
    expect(at(line, T0 + 3600)).toEqual([110]);
    expect(at(line, T0 + 4 * 3600)).toEqual([140]);
    expect(at(line, T0 - 3600)).toEqual([null]);
    expect(at(drawing('extended-line', [[T0, 100], [T0 + 7200, 120]]), T0 - 3600)).toEqual([90]);
  });

  it('stands still while a market is closed, as on the chart', () => {
    const candles = [T0, T0 + 3600, T0 + 50 * 3600, T0 + 51 * 3600].map(time => candle(time, 1));
    const line = drawing('trend-line', [[T0, 100], [T0 + 3600, 110]]);
    expect(at(line, T0 + 51 * 3600, { candles: candles as never[] })).toEqual([130]);
    expect(at(line, T0 + 53 * 3600, { candles: candles as never[] })).toEqual([150]);
  });

  it('is straight on a logarithmic chart when that is how it was seen', () => {
    expect(at(drawing('trend-line', [[T0, 100], [T0 + 7200, 400]]), T0 + 3600, { isLog: true })[0]).toBeCloseTo(200, 8);
  });

  it('knows the levels of channels, fibs, boxes and drawn trades', () => {
    const levels = [0, 0.5, 1].map(coeff => ({ coeff, visible: coeff !== 0.5 }));
    expect(at(drawing('parallel-channel', [[T0, 100], [T0 + 3600, 110], [T0, 130]], { levels }), T0 + 3600)).toEqual([110, 140]);
    expect(at(drawing('fib-retracement', [[T0, 100], [T0 + 3600, 200]], { levels }), T0)).toEqual([200, 100]);
    expect(at(drawing('trend-based-fib-extension', [[T0, 100], [T0, 150], [T0, 120]], { levels }), T0)).toEqual([120, 170]);
    expect(at(drawing('rectangle', [[T0, 100], [T0, 150]]), T0)).toEqual([150, 100]);
    expect(at(drawing('short-position', [[T0, 100]], { stopLevel: 5, profitLevel: 20 }), T0)).toEqual([100, 105, 80]);
  });
});

/** A market whose one minute prices the test decides. */
const setup = (alert: Partial<PriceAlert>, line: Drawing | undefined, first: Candle[], signals: number[] = []) => {
  const world = {
    now: T0 + 30, candles: first, line, error: null as PriceError | null, loads: 0, hits: [] as (Hit & { count: number })[],
    alerts: [{ id: 'a', marketId: 'btc', timeframeId: '1h', armedAt: (T0 + 30) * 1000, isOn: true, kind: 'line', chartId: 'c', drawingId: 'd', ...alert } as PriceAlert],
    progress: {} as ProgressMap, signals, since: undefined as number | undefined,
    trades: [] as WatchedTrade[], tradeProgress: {} as TradeProgressMap, urgent: null as Urgent | null, exits: [] as Exit[],
  };
  const checker = createChecker({
    now: () => world.now,
    load: async (_market: Market, _timeframe: Timeframe, since?: number) => {
      world.loads++;
      if (world.error) throw world.error;
      return since === undefined ? world.candles.slice(-1000) : world.candles.filter(c => c.time >= since).slice(0, 1000);
    },
    readAlerts: () => world.alerts, readProgress: () => world.progress, saveProgress: p => { world.progress = p; },
    drawingOf: () => world.line, recipeOf: () => ({ id: 'r' }) as Recipe, isBroken: a => a.kind === 'line' && !world.line, isLog: () => false, neededSince: () => world.since,
    signalsOf: async (_recipe, candles) => ({ buy: candles.flatMap((c, i) => (world.signals.includes(c.time) ? [i] : [])), sell: [] }),
    onHit: (_alert, hit, count) => world.hits.push({ ...hit, count }),
    readTrades: () => world.trades, readTradeProgress: () => world.tradeProgress, saveTradeProgress: p => { world.tradeProgress = p; },
    readUrgent: () => world.urgent, onExit: (_trade, _position, exit) => world.exits.push(exit),
  });
  return { world, check: checker.check };
};

describe('line alerts', () => {
  const level = drawing('horizontal-line', [[T0, 105]]);

  it('goes off once when a wick touches the line between two checks', async () => {
    const { world, check } = setup({ price: 100 }, level, [candle(T0, 100)]);
    expect(await check()).toEqual({ watching: 1, problem: null });
    world.now += 100;
    world.candles = [candle(T0, 100), candle(T0 + 60, 101, { high: 105 }), candle(T0 + 120, 99)];
    expect((await check()).watching).toBe(0);
    expect(world.hits).toEqual([{ time: T0 + 60, price: 105, what: '', count: 1 }]);
    world.now += 60;
    await check();
    expect(world.hits).toHaveLength(1);
  });

  it('ignores what happened earlier in the minute in which it was made', async () => {
    const { world, check } = setup({ price: 100 }, level, [candle(T0, 101, { high: 110, low: 90 })]);
    await check();
    world.now += 10;
    await check();
    expect(world.hits).toEqual([]);
    world.candles = [candle(T0, 104, { high: 111, low: 90 })];
    await check();
    expect(world.hits).toHaveLength(1);
  });

  it('starts from the newest price when the price was not known', async () => {
    const { world, check } = setup({}, level, [candle(T0, 110, { low: 90 })]);
    await check();
    world.now += 60;
    world.candles = [...world.candles, candle(T0 + 60, 104)];
    await check();
    expect(world.hits.map(h => h.time)).toEqual([T0 + 60]);
  });

  it('finds a touch from long ago after days without a connection', async () => {
    const { world, check } = setup({ price: 100 }, level, [candle(T0, 100)]);
    await check();
    world.error = new PriceError('No connection');
    world.now += 60;
    expect((await check()).problem).toBe('No connection');
    world.error = null;
    world.candles = Array.from({ length: 4000 }, (_, i) => candle(T0 + i * 60, 100, i === 2500 ? { high: 106 } : {}));
    world.now = T0 + 4000 * 60;
    expect((await check()).problem).toBe(null);
    expect(world.hits.map(h => h.time)).toEqual([T0 + 2500 * 60]);
  });

  it('follows the line when it is moved, and waits again when switched back on', async () => {
    const { world, check } = setup({ price: 100 }, level, [candle(T0, 100)]);
    await check();
    world.line = drawing('horizontal-line', [[T0, 120]]);
    world.now += 60;
    world.candles = [...world.candles, candle(T0 + 60, 110)];
    await check();
    expect(world.hits).toEqual([]);
    world.now += 60;
    world.candles = [...world.candles, candle(T0 + 120, 121)];
    await check();
    expect(world.hits).toHaveLength(1);
    world.alerts = [{ ...world.alerts[0], armedAt: world.now * 1000, price: 121 } as PriceAlert];
    await check();
    expect(world.hits).toHaveLength(1);
    world.now += 60;
    world.candles = [...world.candles, candle(T0 + 180, 119)];
    await check();
    expect(world.hits).toHaveLength(2);
  });

  it('does nothing for a line that was deleted or an alert that is off', async () => {
    const { world, check } = setup({ price: 100 }, undefined, [candle(T0, 100)]);
    expect((await check()).watching).toBe(0);
    world.line = level;
    world.alerts = [{ ...world.alerts[0], isOn: false }];
    expect((await check()).watching).toBe(0);
    expect(world.loads).toBe(0);
  });

  it('keeps forex inside the free plan and rests at the weekend', async () => {
    const { world, check } = setup({ price: 100, marketId: 'eurusd' }, level, [candle(T0, 100)]);
    for (; world.now < T0 + 86400; world.now += 10) {
      const minute = Math.floor(world.now / 60) * 60;
      if (world.candles[world.candles.length - 1].time < minute) world.candles = [...world.candles, candle(minute, 100)];
      await check();
    }
    expect(world.loads).toBeGreaterThan(200);
    expect(world.loads).toBeLessThanOrEqual(480);
    expect(isForexClosed(Date.parse('2027-01-02T12:00:00Z') / 1000)).toBe(true);
    expect(isForexClosed(Date.parse('2027-01-03T23:00:00Z') / 1000)).toBe(false);
  });

  it('asks for the prices of US funds only around their trading hours', async () => {
    const closed = (time: string) => isFundClosed(Date.parse(time) / 1000);
    expect(['2026-12-28T13:29:00Z', '2026-12-29T01:00:00Z', '2027-01-02T01:00:00Z', '2027-01-02T15:00:00Z', '2027-01-04T00:30:00Z'].map(closed)).toEqual([true, true, true, true, true]);
    expect(['2026-12-28T13:30:00Z', '2026-12-28T20:59:00Z', '2026-12-29T00:59:00Z', '2027-01-02T00:30:00Z'].map(closed)).toEqual([false, false, false, false]);

    const { world, check } = setup({ price: 20, marketId: 'slv' }, drawing('horizontal-line', [[T0, 21]]), [candle(T0, 20)]);
    await check();
    expect(world.loads).toBe(0);
    world.now = T0 + 3 * 3600;
    world.candles = [...world.candles, candle(T0 + 3 * 3600 - 60, 22)];
    await check();
    expect(world.hits).toHaveLength(1);
  });
});

describe('signal alerts', () => {
  const hour = findTimeframe('1h').seconds;
  const history = Array.from({ length: 5 }, (_, i) => candle(T0 + (i - 4) * hour, 100 + i));

  it('comes when the candle has closed, each time, and never for old signals', async () => {
    const { world, check } = setup({ kind: 'signal', recipeId: 'r', side: 'both' }, undefined, history, [T0 - hour, T0, T0 + 2 * hour]);
    await check();
    expect(world.hits).toEqual([]);
    world.now = T0 + hour + 5;
    world.candles = [...history, candle(T0 + hour, 110)];
    expect((await check()).watching).toBe(1);
    expect(world.hits).toEqual([{ time: T0 + hour, price: 104, what: 'buy', count: 1 }]);
    world.now = T0 + 3 * hour + 5;
    world.candles = [...world.candles, candle(T0 + 2 * hour, 111), candle(T0 + 3 * hour, 112)];
    await check();
    await check();
    expect(world.hits).toHaveLength(2);
  });

  it('tells of the newest one after a time without checks', async () => {
    const { world, check } = setup({ kind: 'signal', recipeId: 'r', side: 'buy' }, undefined, history, [T0 + hour, T0 + 3 * hour]);
    await check();
    world.now = T0 + 5 * hour;
    world.candles = [...history, ...[1, 2, 3, 4, 5].map(i => candle(T0 + i * hour, 100))];
    await check();
    expect(world.hits).toEqual([{ time: T0 + 4 * hour, price: 100, what: 'buy', count: 2 }]);
  });
});

describe('signals from drawings', () => {
  it('needs the drawings of the live chart, and says so when they are gone', () => {
    const recipe = { ...emptyRecipe('Fork'), id: 'fork', signals: { buy: [{ left: 'drawn-bounce-up.fork', test: 'appears', right: 0 }], sell: [{ left: 'drawn-break-down.any', test: 'appears', right: 0 }] } };
    const chart = (id: string, drawings: unknown[]) => ({ id, name: id, marketId: 'btc', drawings, updatedAt: id === 'old' ? 1 : 2 });
    const level = { id: 'l', kind: 'horizontal-line', points: [{ time: T0, price: 100 }] };
    const fork = { id: 'f', kind: 'pitchfork', points: [T0 - 7200, T0 - 3600, T0].map(time => ({ time, price: 100 })) };
    const alert = (side: 'buy' | 'sell' | 'both') => ({ id: 'a', kind: 'signal', marketId: 'btc', timeframeId: '1h', recipeId: 'fork', side, armedAt: 0, isOn: true }) as PriceAlert;
    localStorage.setItem('replay_own_indicators', JSON.stringify([recipe]));
    localStorage.setItem('saved_charts', JSON.stringify({ charts: [chart('old', [fork]), chart('new', [level])], open: { 'live:btc': 'old' } }));
    expect(brokenReason(alert('buy'))).toBeNull();
    expect(neededSince(recipe as Recipe, 'btc')).toBe(T0 - 7200);
    localStorage.setItem('saved_charts', JSON.stringify({ charts: [chart('new', [level])], open: {} }));
    expect(brokenReason(alert('buy'))).toBe('It needs one of your pitchforks on BTC/USD');
    expect(brokenReason(alert('both'))).toBeNull();
    localStorage.clear();
    expect(brokenReason(alert('sell'))).toBe('The indicator was deleted');
  });

  it('reads prices back to the first drawing, once', async () => {
    const hour = 3600;
    const long = Array.from({ length: 2500 }, (_, i) => candle(T0 + (i - 2499) * hour, 100));
    const { world, check } = setup({ kind: 'signal', recipeId: 'r', side: 'buy' }, undefined, long, [T0]);
    world.since = long[400].time;
    await check();
    expect(world.loads).toBe(3);
    world.now = T0 + hour + 5;
    world.candles = [...long, candle(T0 + hour, 100)];
    await check();
    expect(world.loads).toBe(4);
    expect(world.hits).toHaveLength(1);
  });
});

describe('open trades', () => {
  const open = (change: Partial<Position> = {}, trade: Partial<WatchedTrade> = {}): WatchedTrade => {
    const position: Position = { direction: 'long', entry: 100, stop: 90, initialStop: 90, target: 120, trailR: null, openedAt: T0, ...change };
    return { id: 't', key: JSON.stringify([position, trade.since]), marketId: 'btc', position, since: T0 + 30, isTyped: false, ...trade };
  };
  const start = (trade: WatchedTrade, first: Candle[]) => {
    const made = setup({ isOn: false }, undefined, first);
    made.world.trades = [trade];
    return made;
  };

  it('closes once at the target, and not at a price from before the trade began', async () => {
    const { world, check } = start(open(), [candle(T0, 100, { high: 130, low: 80 })]);
    expect(await check()).toEqual({ watching: 1, problem: null });
    world.now += 100;
    world.candles = [...world.candles, candle(T0 + 60, 110), candle(T0 + 120, 118, { high: 121 })];
    expect((await check()).watching).toBe(0);
    world.now += 60;
    await check();
    expect(world.exits).toEqual([{ time: T0 + 120, price: 120, reason: 'target' }]);
  });

  it('counts the stop when one minute reaches both levels, and fills at the open after a gap', async () => {
    const both = start(open(), [candle(T0, 100)]);
    both.world.candles = [candle(T0, 100), candle(T0 + 60, 100, { high: 125, low: 85 })];
    both.world.now += 60;
    await both.check();
    expect(both.world.exits).toMatchObject([{ price: 90, reason: 'stop' }]);
    const gap = start(open(), [candle(T0, 100), candle(T0 + 60, 84)]);
    gap.world.now += 60;
    await gap.check();
    expect(gap.world.exits).toMatchObject([{ price: 84, reason: 'stop' }]);
  });

  it('trails the stop between checks', async () => {
    const { world, check } = start(open({ target: null, trailR: 1 }), [candle(T0, 100)]);
    await check();
    world.now += 60;
    world.candles = [...world.candles, candle(T0 + 60, 114, { high: 115 })];
    await check();
    expect(world.tradeProgress.t.position.stop).toBe(105);
    world.now += 60;
    world.candles = [...world.candles, candle(T0 + 120, 106, { low: 104 })];
    await check();
    expect(world.exits).toMatchObject([{ price: 105, reason: 'stop' }]);
  });

  it('finds what happened days ago by longer candles first, without reading every minute', async () => {
    const { world } = start(open({}, { since: T0 - 6 * 86400 }), []);
    const from = T0 - 6 * 86400;
    const touched = from + 3 * 86400 + 420;
    const minute = Array.from({ length: 6 * 1440 }, (_, i) => candle(from + i * 60, 100, from + i * 60 === touched ? { low: 89 } : {}));
    let loads = 0;
    const checker = createChecker({
      now: () => T0, load: async (_market, timeframe, since = 0) => {
        loads++;
        return groupCandles(minute, timeframe.seconds).filter(c => c.time >= since).slice(0, 1000);
      },
      readAlerts: () => [], readProgress: () => ({}), saveProgress: () => {}, drawingOf: () => undefined, recipeOf: () => undefined, isBroken: () => false, isLog: () => false, neededSince: () => undefined,
      signalsOf: async () => ({ buy: [], sell: [] }), onHit: () => {},
      readTrades: () => world.trades, readTradeProgress: () => world.tradeProgress, saveTradeProgress: p => { world.tradeProgress = p; }, readUrgent: () => null,
      onExit: (_trade, _position, exit) => world.exits.push(exit),
    });
    await checker.check();
    expect(world.exits).toEqual([{ time: touched, price: 90, reason: 'stop' }]);
    expect(loads).toBeLessThan(8);
  });

  it('moves stops that follow candles as those close, however often it looks', async () => {
    const from = T0 - 20 * 86400;
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const [kind, size, seconds] of [['candles', 2, 900], ['swing', 2, 900], ['average', 20, 3600], ['atr', 3, 3600], ['candles', 3, 300]] as const) {
      for (const days of [0.5, 3.5]) {
        let price = 100;
        const length = 20 * 1440 + days * 1440;
        const minutes = Array.from({ length }, (_, i) => {
          const opened = price;
          price += (random() - 0.495) * 0.12;
          return { time: from + i * 60, open: opened, close: price, high: Math.max(opened, price) + random() * 0.03, low: Math.min(opened, price) - random() * 0.03, volume: 1 };
        });
        const since = T0 + 30;
        const entry = minutes[20 * 1440].close;
        const trade = open({ target: null, entry, stop: entry - 3, initialStop: entry - 3, openedAt: T0, trail: { kind, size, seconds } }, { since });
        const steps = stopSteps(trade.position, groupCandles(minutes, seconds), 2);
        const exact = advance(trade.position, minutes.filter(c => c.time > T0), 2, steps);
        const run = async (every: number) => {
          const { world } = start(trade, []);
          const checker = createChecker({
            now: () => world.now,
            load: async (_market, timeframe, after = world.now - 1000 * timeframe.seconds) => {
              const first = Math.max(0, Math.floor((Math.floor(after / timeframe.seconds) * timeframe.seconds - from) / 60));
              const count = Math.floor((world.now - from) / 60) + 1;
              return groupCandles(minutes.slice(first, Math.min(count, first + 1000 * timeframe.seconds / 60)), timeframe.seconds).filter(c => c.time >= after);
            },
            readAlerts: () => [], readProgress: () => ({}), saveProgress: () => {}, drawingOf: () => undefined, recipeOf: () => undefined, isBroken: () => false, isLog: () => false, neededSince: () => undefined,
            signalsOf: async () => ({ buy: [], sell: [] }), onHit: () => {},
            readTrades: () => world.trades, readTradeProgress: () => world.tradeProgress, saveTradeProgress: p => { world.tradeProgress = p; }, readUrgent: () => null,
            onExit: (_trade, _position, exit) => world.exits.push(exit),
          });
          const end = from + length * 60 + 120;
          for (world.now = T0 + 60; world.now < end + every; world.now += every) await checker.check();
          return { exit: world.exits[0] ?? null, stop: world.tradeProgress.t.position.stop };
        };
        const wanted = { exit: exact.hit && { ...exact.hit, time: expect.any(Number) }, stop: exact.position.stop };
        expect(await run(7 * 60 + 1)).toEqual(wanted);
        expect(await run(4 * 86400)).toEqual(wanted); // the app was closed all that time
      }
    }
  });

  it('leaves a typed trade alone when its prices are from another market', async () => {
    const { world, check } = start(open({}, { isTyped: true, since: T0 }), [candle(T0, 170)]);
    await check();
    await check();
    expect(world.exits).toEqual([]);
    expect((await check()).watching).toBe(0);
  });

  it('looks at once when the chart asks, also on a market with few requests', async () => {
    const { world, check } = start(open({}, { marketId: 'gbpusd' }), [candle(T0, 100)]);
    await check();
    world.now += 20;
    world.candles = [candle(T0, 100, { low: 89 })];
    await check();
    expect(world.exits).toEqual([]);
    world.urgent = { marketId: 'gbpusd', at: world.now };
    await check();
    expect(world.exits).toMatchObject([{ price: 90 }]);
  });

  it('starts anew after the trader moved a level during a check', async () => {
    const { world, check } = start(open(), [candle(T0, 100), candle(T0 + 60, 85)]);
    world.now += 60;
    const running = check();
    world.trades = [open({ stop: 80 })];
    await running;
    expect(world.exits).toEqual([]);
  });
});
