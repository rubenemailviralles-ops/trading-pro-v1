import { saveSetting } from '../storage';
import type { BacktestTrade, Trail } from '../types';
import { clockIn } from './clock';
import { dealAt, isDrawn, Piece, usesDrawn } from './drawn';
import { averageRange, Candle, checkExit, Direction, Exit, ExitReason, followPrice, Position, raiseStop, rMultiple, toBacktestTrade } from './engine';
import { innerOf, isFound, needsCandles, needsFlow, needsSeconds } from './found';
import { findMarket, findTimeframe, fitTimeframe, Market, Timeframe, TIMEFRAMES } from './markets';
import { isTrail, movesOnClose, stopFollower, TRAIL_SIZES, trailLine, trailText } from './trails';
import { mirrorRef, refName, rulesText, addExtras, findSignals, isExtra, isOnPrice, needsRight, refsOf, setsOf, eventsOf, isPattern, linesOf, partEntry, Recipe, Ref, Rule, Side, sizeOfExtra, TEMPLATES, tidy } from './recipe';

/** Everything that decides how a test turns out, apart from the prices. */
export interface StrategySetup {
  recipeId: string;
  /** The rules to trade, or null for the indicator's own */
  signals: Recipe['signals'] | null;
  marketId: string;
  timeframeId: string;
  days: number;
  side: Side | 'both';
  /** Rules that close a trade: "buy" closes buys and "sell" closes sells */
  exits: Recipe['signals'];
  /**
   * How far the stop is from the entry: a number of average candles, a percentage of the price or pips. Or where it
   * is: beyond the lows or highs of the last candles, or on a line of the indicator.
   */
  stopKind: 'range' | 'percent' | 'pips' | 'swing' | 'line';
  stopSize: number;
  stopRef: Ref | null;
  /** The saved chart whose drawings the rules use, or null for the one that is open */
  chartId: string | null;
  /** Drawings count over the whole test, instead of from when they could have been drawn */
  isDrawnAlways: boolean;
  /** The size of the take profit, in the unit that goes with it */
  targetR: number | null;
  targetKind: 'R' | 'percent' | 'pips';
  trailR: number | null;
  /** The other ways in which the stop can follow the price, on the candles of the test. Never together with `trailR`. */
  trail: Omit<Trail, 'seconds'> | null;
  /** While a trade is open, the stop goes past each new candle that gives the same signal again. Never together with the other two. */
  isStopToSignals: boolean;
  /** Parts of the trade that are closed on the way, each at its own distance from the entry */
  parts: Part[];
  /** Moves the stop to the entry once the first part is closed */
  isEvenAfterPart: boolean;
  /** The profit, in R, at which the stop moves to the entry */
  breakEvenR: number | null;
  /** Only opens trades at these times */
  hours: TradingHours | null;
  /** Days on which no trades are opened. Sunday is 0. */
  daysOff: number[];
  maxPerDay: number | null;
  /** Closes a trade that has been open for this many candles */
  maxCandles: number | null;
  exitsOnOpposite: boolean;
  /** Takes the trades that the user's code makes itself, with its own exits, instead of the stop and target above */
  isOwnTrades?: boolean;
  /** Fees, spread and slippage, as a percentage of the position, paid on the way in and again on the way out */
  costPct: number;
  riskPct: number;
  /** Risks that share of the starting balance each time, instead of what the balance has become */
  isRiskFixed: boolean;
  sizing: Sizing | null;
  balance: number;
}

/** What a description says. It can name an amount of money at risk, which the balance turns into a percentage. */
export type Said = Partial<StrategySetup> & { riskMoney?: number; isRiskTo?: boolean; /** The text names a way out that could not be read */ isExitMissed?: boolean };

/** Closes `pct` of the trade this far from the entry, or where price reaches a line */
export type Part = { pct: number; kind: StrategySetup['targetKind']; size: number } | { pct: number; kind: 'line'; ref: Ref };

/** Changes the risk of the next trade after losses or wins in a row, and goes back to the usual risk when the row ends. */
export interface Sizing {
  after: 'loss' | 'win';
  /** How many in a row make one step */
  count: number;
  /** Each step multiplies the risk by this, or adds this many percent of the balance to it */
  kind: 'times' | 'add';
  by: number;
  /** The most steps. The size stays there until the row ends. */
  steps: number | null;
}
/** Taking off a percentage never goes to nothing, as no trade would then come to end the row */
const LEAST_RISK = 0.1;
/** The risk of a trade after so many losses or wins in a row, as a multiple of the usual risk */
export const stepOf = (sizing: Sizing, row: number, riskPct: number): number => {
  const steps = Math.min(Math.floor(row / sizing.count), sizing.steps ?? Infinity);
  return sizing.kind === 'times' ? sizing.by ** steps : Math.max(LEAST_RISK, 1 + (sizing.by * steps) / riskPct);
};

export interface TradingHours { from: number; to: number; zone: string; name: string }

/** The main hours of each session, in minutes of its own clock, so summer time is right. */
export const SESSIONS: TradingHours[] = [
  { name: 'Asia', from: 540, to: 1080, zone: 'Asia/Tokyo' },
  { name: 'London', from: 480, to: 1020, zone: 'Europe/London' },
  { name: 'New York', from: 480, to: 1020, zone: 'America/New_York' },
];

export const isOpenAt = ({ hours, daysOff }: Pick<StrategySetup, 'hours' | 'daysOff'>, seconds: number): boolean => {
  if (!hours && daysOff.length === 0) return true;
  const { day, minute } = clockIn(hours?.zone ?? 'UTC', seconds);
  if (daysOff.includes(day)) return false;
  return !hours || (hours.from <= hours.to ? minute >= hours.from && minute < hours.to : minute >= hours.from || minute < hours.to);
};

/** What traders call a pip. Markets that have none count whole points. */
export const pipOf = (market: Market): number => {
  if (market.category === 'forex') return /JPY/.test(market.pair) ? 0.01 : 0.0001;
  return market.id === 'gold' ? 0.1 : 1;
};

export interface StrategyTrade {
  position: Position; // its stop is where the stop was in the end
  exit: Exit;
  /** Why it closed. The rest of the reasons come from the chart levels. */
  reason: ExitReason | 'trail' | 'even' | 'signal' | 'rule' | 'time' | 'end';
  /** The parts of it that were closed before the rest */
  parts?: { time: number; price: number; r: number; share: number }[];
  /** What it risked, as a percentage of the balance at that moment */
  riskPct: number;
  /** The result after costs, and the part of it that went to costs */
  r: number;
  costR: number;
  money: number;
  /** The balance after this trade */
  balance: number;
  /** Where the stop was, from each moment on */
  stops: { time: number; price: number }[];
  /** What of it was drawn by the user, instead of worked out from the setup */
  asDrawn?: { stop: boolean; target: boolean };
  /** The level that the target was put on when the trade opened */
  goal?: Ref;
  /** A trade that the user's code made, and whether its stop and target come from there */
  asCoded?: { stop: boolean; target: boolean };
}

export interface HalfResult { trades: number; winRate: number; totalR: number }

export interface StrategyResult {
  trades: StrategyTrade[];
  from: number;
  to: number;
  endBalance: number;
  returnPct: number;
  winRate: number;
  averageR: number;
  /** Null without losing trades, as there is nothing to divide by */
  profitFactor: number | null;
  /** The biggest fall from a high, counting what open trades were down at their worst */
  drawdownPct: number;
  losingStreak: number;
  costs: number;
  /** The biggest position, as a multiple of the account */
  maxLeverage: number;
  /** What the market itself did in this time */
  holdPct: number;
  halves: [HalfResult, HalfResult];
}

/** Crypto exchanges charge about 0.1% each way. For the others it is mostly the spread. */
export const defaultCost = (market: Market): number => (market.id === 'gold' ? 0.02 : market.source === 'twelvedata' || market.id === 'eurusdt' ? 0.01 : 0.1);

export const DEFAULT_SETUP: StrategySetup = {
  recipeId: TEMPLATES[0].recipe.id, signals: null, marketId: 'btc', timeframeId: '1h', days: 365, side: 'both', exits: { buy: [], sell: [] }, stopKind: 'range', stopSize: 2, stopRef: null, chartId: null, isDrawnAlways: false,
  targetR: 2, targetKind: 'R', trailR: null, trail: null, isStopToSignals: false, parts: [], isEvenAfterPart: false, breakEvenR: null, hours: null, daysOff: [], maxPerDay: null, maxCandles: null, exitsOnOpposite: true, costPct: 0.1, riskPct: 1, isRiskFixed: false, sizing: null, balance: 10_000,
};

export const PERIODS = [
  // For candles of seconds
  { days: 1 / 24, label: '1 hour' }, { days: 1 / 4, label: '6 hours' }, { days: 1 / 2, label: '12 hours' }, { days: 1, label: '1 day' }, { days: 3, label: '3 days' },
  { days: 7, label: '1 week' },
  { days: 30, label: '1 month' }, { days: 90, label: '3 months' }, { days: 180, label: '6 months' },
  { days: 365, label: '1 year' }, { days: 730, label: '2 years' }, { days: 1825, label: '5 years' },
];

/** Enough candles to say something, and few enough to load in seconds. The free Twelve Data plan allows 8 requests a minute. */
const isRightSize = (days: number, market: Market, timeframe: Timeframe): boolean => {
  const count = (days * 86400) / timeframe.seconds;
  return count >= 85 && (days >= 7 || timeframe.seconds < 60) && count <= (market.source === 'binance' ? 60_000 : 27_000);
};

/** The periods to choose from. One is enough to cover all prices of a market that is new. */
export const periodsFor = (market: Market, timeframe: Timeframe, now = Date.now()): typeof PERIODS => {
  const history = (now - Date.parse(market.since)) / 86_400_000;
  const sized = PERIODS.filter(p => isRightSize(p.days, market, timeframe));
  return sized.filter((_, i) => i === 0 || sized[i - 1].days < history);
};

export const nearestPeriod = (days: number, market: Market, timeframe: Timeframe): number => {
  const offered = periodsFor(market, timeframe).map(p => p.days);
  return offered.reduce((best, d) => (Math.abs(d - days) < Math.abs(best - days) ? d : best), offered[0]);
};

/** Candles needed before the test starts, so that slow averages have settled by then. */
export const warmUpCandles = (recipe: Recipe, market: Market, timeframe: Timeframe, { exits, stopRef, parts }: Pick<StrategySetup, 'exits' | 'stopRef' | 'parts'> = DEFAULT_SETUP): number => {
  const needs = recipe.parts.map(part => {
    const lengths = partEntry(part).inputConfig.filter(i => i.type === 'int').map(i => Number(part.inputs[i.id] ?? i.defval)).filter(n => n > 0 && n <= 1000);
    const candles = Math.max(50, ...lengths) * 3 + part.smooth + (part.isFitted ? 100 : 0);
    const inCode = [...(part.code?.text ?? '').matchAll(/\b\d{2,3}\b/g)].map(m => Number(m[0])).filter(n => n <= 400);
    return Math.max(candles, ...inCode.map(n => n * 3)) * Math.max(1, part.timeframe / timeframe.seconds);
  });
  // Highs, gaps and moves on longer candles
  const refs = [...[recipe.signals, exits].flatMap(s => [...s.buy, ...s.sell]).flatMap(r => [r.left, String(r.right)]), stopRef ?? '', ...parts.map(p => (p.kind === 'line' ? p.ref : ''))];
  const own = refs.map(ref => (sizeOfExtra(ref) / timeframe.seconds) * (isFound(ref) ? needsCandles(ref) : Number(/@(\d+)/.exec(ref)?.[1] ?? 20) + 2));
  const long = refs.map(ref => needsSeconds(ref) / timeframe.seconds);
  return Math.min(Math.ceil(Math.max(300, ...needs, ...own, ...long)), market.source === 'binance' ? 20_000 : 6_000);
};

/** Rules for an indicator that has none: trade its colour change, or price crossing its line. */
export const suggestSignals = (recipe: Recipe): Recipe['signals'] => {
  const crossing = (left: Rule['left'], up: Rule['right'], down: Rule['right'] = up): Recipe['signals'] => ({
    buy: [{ left, test: 'crosses-above', right: up }], sell: [{ left, test: 'crosses-below', right: down }],
  });
  const ribbon = recipe.bands.find(b => b.up !== b.down);
  if (ribbon) return crossing(ribbon.left, ribbon.right);
  // An indicator that gives signals itself is traded on those
  const signalled = recipe.parts.find(p => partEntry(p).group !== 'candlestick' && eventsOf(p.indicator).some(o => !p.code || /-(?:up|down)$/.test(o.id)));
  if (signalled) {
    const events = eventsOf(signalled.indicator);
    const first = (isSell: boolean): Rule[] => events.filter(o => /-down$/.test(o.id) === isSell).slice(0, 1).map(o => ({ left: `${signalled.key}:${o.id}`, test: 'appears', right: 0 }));
    return { buy: first(false), sell: first(true) };
  }
  const patterns = recipe.parts.filter(isPattern);
  if (patterns.length > 0) {
    const appears = (isBearish: boolean): Rule[] => patterns.filter(p => /bearish/.test(p.indicator) === isBearish).slice(0, 1).map(p => ({ left: `${p.key}:pattern`, test: 'appears', right: 0 }));
    return { buy: appears(false), sell: appears(true) };
  }
  const part = recipe.parts[0];
  if (!part) return { buy: [], sell: [] };
  const ref = (id: string) => `${part.key}:${id}`;
  if (part.indicator === 'rsi') return crossing(ref('plot0'), 30, 70);
  if (part.indicator === 'macd') return crossing(ref('plot1'), ref('plot2'));
  const lines = recipe.parts.map(p => `${p.key}:${linesOf(p.indicator)[0].id}`);
  const onPrice = lines.filter(line => isOnPrice(recipe, line));
  if (onPrice.length > 1) return crossing(onPrice[0], onPrice[1]);
  if (onPrice.length === 1) return crossing('close', onPrice[0]);
  return { buy: [{ left: lines[0], test: 'rising', right: 0 }], sell: [{ left: lines[0], test: 'falling', right: 0 }] };
};

const hasRules = ({ buy, sell }: Recipe['signals']) => buy.length + sell.length > 0;

/** The indicator with the rules that the test trades. */
export const withSignals = (recipe: Recipe, signals: Recipe['signals'] | null): Recipe => {
  const own = tidy({ ...recipe, signals: signals ?? recipe.signals });
  return signals !== null || hasRules(own.signals) ? own : { ...own, signals: suggestSignals(own) };
};

/** The setup's own refs, without those to lines that the indicator no longer has. */
export const fitSetup = (setup: StrategySetup, recipe: Recipe): StrategySetup => {
  const known = new Set(refsOf(recipe));
  const isThere = (ref: Ref): boolean => known.has(ref) || (isExtra(ref) && (innerOf(ref) === null || isThere(innerOf(ref)!)));
  const isGone = setup.stopRef !== null && !isThere(setup.stopRef);
  return {
    ...setup, parts: setup.parts.filter(p => p.kind !== 'line' || isThere(p.ref)), exits: tidy({ ...recipe, signals: setup.exits }).signals,
    ...(isGone || (setup.stopKind === 'line' && !setup.stopRef) ? { stopKind: 'range' as const, stopSize: 2, stopRef: null } : {}),
  };
};

/** What the strategy takes from the user's drawings, in its rules and its stop. */
export const drawnIn = (setup: StrategySetup, recipe: Recipe): string[] =>
  usesDrawn([...[recipe.signals, setup.exits].flatMap(s => [...s.buy, ...s.sell]).map(r => r.left), setup.stopKind === 'line' ? setup.stopRef : null]);

/** Whether any rule, stop or part counts what was bought and what was sold, which not every market tells */
export const usesFlow = (setup: StrategySetup, recipe: Recipe): boolean =>
  [...[recipe.signals, setup.exits].flatMap(s => [...s.buy, ...s.sell]).flatMap(r => [r.left, String(r.right)]), setup.stopRef ?? '', ...setup.parts.map(p => (p.kind === 'line' ? p.ref : ''))].some(needsFlow);

export interface StrategySignals {
  buys: number[];
  sells: number[];
  /** Where the exit rules close buys and sells */
  closeBuys?: number[];
  closeSells?: number[];
  /** The line that the stop is on, for each candle */
  stopLine?: number[];
  /** The same for sells, when that is another one */
  stopLineSell?: number[];
  /** The lines that parts are closed on, for buys and for sells, in the order of the parts */
  partLines?: { long?: number[]; short?: number[] }[];
  /** Trades that were drawn with their own stop and target, by the candle of their signal */
  deals?: Map<number, { stop?: number; target: number; goal?: Ref }>;
}

const NO_RULES: Recipe['signals'] = { buy: [], sell: [] };

/**
 * The setup for a strategy that was described in words. What the words leave out goes back to what is usual, so that
 * nothing from an earlier strategy stays behind unseen. The market, the money and the period do stay.
 */
export const describedSetup = (before: StrategySetup, recipeId: string, { riskMoney, isExitMissed, ...said }: Said): { setup: StrategySetup; assumed: string[] } => {
  const { side, stopKind, stopSize, stopRef, targetR, targetKind, trailR, trail, isStopToSignals, parts, isEvenAfterPart, breakEvenR, hours, daysOff, maxPerDay, maxCandles, sizing, isRiskFixed } = DEFAULT_SETUP;
  const exits = said.exits ?? NO_RULES;
  const hasExit = exits.buy.length + exits.sell.length > 0;
  // Parts can be all of the trade, or go further than the usual target
  const isAllParts = (said.parts ?? []).reduce((sum, p) => sum + p.pct, 0) > 99;
  const furthest = Math.max(0, ...(said.parts ?? []).map(p => (p.kind === 'R' ? p.size : 0)));
  const last = furthest >= 2 ? furthest * 2 : targetR!;
  const closes = hasExit || isAllParts || Boolean(said.trailR || said.trail || said.isStopToSignals || said.exitsOnOpposite || said.maxCandles);
  const assumed: string[] = [];
  if (!said.stopKind) assumed.push('You gave no stop loss, so I used one of 2 average candles.');
  if (said.targetR === undefined && !closes) assumed.push(furthest > 0 ? `You gave no way out for the rest of the trade, so I used a target of ${last}R.` : isExitMissed ? 'I did not understand your way out, so I used a target of 2R for now. Say it in other words, or set it yourself below.' : 'You gave no way out, so I used a target of 2R, twice what is risked.');
  const isComplete = hasExit || isAllParts || said.targetR !== undefined || said.trailR !== undefined || Boolean(said.trail || said.isStopToSignals);
  return {
    setup: {
      ...before, side, stopKind, stopSize, stopRef, targetR: closes ? null : last, targetKind, trailR, trail, isStopToSignals, parts, isEvenAfterPart, breakEvenR, hours, daysOff, maxPerDay, maxCandles, sizing, isRiskFixed, exits,
      exitsOnOpposite: !isComplete, ...said, recipeId, signals: null,
      ...(riskMoney ? { riskPct: Math.min(100, Number(((riskMoney / (said.balance ?? before.balance)) * 100).toFixed(4))) } : {}),
    },
    assumed,
  };
};

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const clockText = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
export const hoursText = ({ from, to, zone, name }: TradingHours) => `${name ? `${name} hours, ` : ''}${clockText(from)} to ${clockText(to)} ${zone === 'UTC' ? 'UTC' : `${zone.split('/').pop()!.replace(/_/g, ' ')} time`}`;

/** The line that a stop is on. Sells have theirs on the line that mirrors it. */
const stopName = (recipe: Recipe, ref: Ref, side: StrategySetup['side']): string => {
  const own = (r: Ref) => refName(recipe, r);
  const { buy, sell } = recipe.signals;
  const other = mirrorRef(recipe, ref);
  const isBoth = side === 'both' && buy.length > 0 && sell.length > 0;
  return !isBoth || other === ref || isDrawn(ref) ? own(ref) : /^stop-of/.test(ref) ? 'the far side of what gave the signal' : `${own(ref)} for buys and ${own(other)} for sells`;
};

export const sizingText = ({ after, count, kind, by, steps }: Sizing): string => {
  const change = kind === 'add' ? `Risk ${Math.abs(by)}% ${by > 0 ? 'more' : 'less'}` : by === 2 ? 'Double the risk' : by === 0.5 ? 'Halve the risk' : `Risk ${by} times as much`;
  const end = after === 'loss' ? 'a win' : 'a loss';
  return `${change} after ${count === 1 ? `each ${after}` : `every ${count} ${after === 'loss' ? 'losses' : 'wins'} in a row`}${steps === null ? '' : `, at most ${steps} ${steps === 1 ? 'time' : 'times'}`}, until ${end}${kind === 'add' && by < 0 ? ', and never less than a tenth of the usual risk' : ''}`;
};

/** How trades are closed and when they are allowed, a sentence each. */
export const setupLines = (setup: StrategySetup, recipe: Recipe): string[] => {
  const { stopKind, stopSize, stopRef, targetR, targetKind, trailR, trail, parts, isEvenAfterPart, breakEvenR, hours, daysOff, maxPerDay, maxCandles, exits, side } = setup;
  if (setup.isOwnTrades) return ['Trades, stops and targets are those of the code', ...(side === 'both' ? [] : [`Only ${side === 'buy' ? 'buys' : 'sells'}`])];
  const size = (n: number, kind: string) => `${n}${kind === 'percent' ? '%' : kind === 'pips' ? (n === 1 ? ' pip' : ' pips') : ` average ${n === 1 ? 'candle' : 'candles'}`}`;
  const stop = stopKind === 'swing' ? `beyond the ${stopSize === 1 ? 'candle that gave the signal' : `low or high of the last ${stopSize} candles`}` : stopKind === 'line' && stopRef ? `on ${stopName(recipe, stopRef, side)}` : `${size(stopSize, stopKind)} away`;
  return [
    ...(['buy', 'sell'] as const).filter(s => exits[s].length > 0 && recipe.signals[s].length > 0 && side !== (s === 'buy' ? 'sell' : 'buy')).map(s => `Close ${s === 'buy' ? 'buys' : 'sells'} when ${rulesText(recipe, exits[s])}`),
    `Stop ${stop}`,
    ...(targetR === null ? [] : [targetKind === 'R' ? `Target ${targetR}R` : `Target ${size(targetR, targetKind)} away`]),
    ...parts.map((p, i) => `Close ${i > 0 ? 'another ' : ''}${Number(p.pct.toFixed(1))}% of the trade ${p.kind === 'line' ? `at ${stopName(recipe, p.ref, side)}` : p.kind === 'R' ? `at ${p.size}R` : `${size(p.size, p.kind)} away`}`),
    ...(isEvenAfterPart && parts.length > 0 ? ['Stop to break even after the first part'] : []),
    ...(breakEvenR === null ? [] : [`Stop to break even at ${breakEvenR}R`]),
    ...(trailR === null ? [] : [`Stop trails ${trailR}R behind`]),
    ...(setup.isStopToSignals ? ['Stop moves beyond each new candle that gives the same signal'] : []),
    ...(trail ? [`S${trailText(trail).slice(1)}`] : []),
    ...(setup.exitsOnOpposite && side === 'both' && recipe.signals.buy.length > 0 && recipe.signals.sell.length > 0 ? ['Close on the opposite signal'] : []),
    ...(maxCandles === null ? [] : [`Close after ${maxCandles} ${maxCandles === 1 ? 'candle' : 'candles'}`]),
    ...(hours ? [`Only ${hoursText(hours)}`] : []),
    ...(daysOff.length === 0 ? [] : [`Not on ${daysOff.map(d => DAY_NAMES[d]).join(', ')}`]),
    ...(maxPerDay === null ? [] : [`At most ${maxPerDay} ${maxPerDay === 1 ? 'trade' : 'trades'} a day`]),
    ...(setup.sizing ? [sizingText(setup.sizing)] : []),
    ...(setup.isRiskFixed ? [`The same $${Number(((setup.balance * setup.riskPct) / 100).toFixed(2)).toLocaleString('en-US')} at risk each time`] : []),
  ];
};

/** A target that is a level of the moment of the entry, such as the last high. It stays where it was while the trade is open. */
const isGoal = (set: Rule[], isBuy: boolean): boolean => set.length === 1 && typeof set[0].right === 'string' && set[0].left === (isBuy ? 'high' : 'low') && set[0].test === (isBuy ? 'above' : 'below')
  && /^(?:goal-of|swing(?:high|low)@|highest@|lowest@|round-|poc|vah|val|pivot-|cam-|span-|mother-|narrow-|(?:day|week|month|today|\w+day)(?:high|low)$)/.test(set[0].right);

/** Everything that the test needs to know from the indicator's values. */
export const signalsFor = (setup: StrategySetup, candles: Candle[], { buys, sells, values }: { buys: number[]; sells: number[]; values: Record<Ref, number[]> }, drawn: Piece[] = [], recipe?: Recipe): StrategySignals => {
  const rules = recipe?.signals;
  const { exits, stopRef } = setup;
  const sellRef = !stopRef ? null : isDrawn(stopRef) ? stopRef.replace('drawn-stop.', 'drawn-stopsell.') : recipe && mirrorRef(recipe, stopRef) !== stopRef ? mirrorRef(recipe, stopRef) : null;
  const sellPart = (ref: Ref) => (recipe ? mirrorRef(recipe, ref) : ref);
  const partRefs = setup.parts.map(p => (p.kind === 'line' ? p.ref : null));
  addExtras(values, candles, [stopRef, sellRef, ...partRefs.flatMap(ref => (ref ? [ref, sellPart(ref)] : [])), ...[...exits.buy, ...exits.sell].flatMap(r => [r.left, needsRight(r.test) ? r.right : null])], drawn);
  const deals: StrategySignals['deals'] = new Map();
  if (rules && drawn.some(p => p.deal)) {
    ([['buy', buys], ['sell', sells]] as const).forEach(([side, found]) => found.forEach(i => {
      const deal = dealAt(rules[side].map(r => r.left), drawn, candles, i, side === 'buy');
      if (deal) deals.set(i, deal);
    }));
  }
  const closing = (side: 'buy' | 'sell') => {
    const sets = setsOf(exits[side]);
    const goal = sets.find(set => isGoal(set, side === 'buy'))?.[0].right;
    if (typeof goal !== 'string' || setup.targetR !== null) return findSignals(exits[side], values, candles.length);
    (side === 'buy' ? buys : sells).forEach(i => { if (!deals.has(i)) deals.set(i, { target: values[goal]?.[i] ?? NaN, goal }); });
    return [...new Set(sets.filter(set => set[0].right !== goal || !isGoal(set, side === 'buy')).flatMap(set => findSignals(set, values, candles.length)))].sort((a, b) => a - b);
  };
  return {
    partLines: partRefs.map(ref => (ref ? { long: values[ref], short: values[sellPart(ref)] } : {})),
    deals, buys, sells, closeBuys: closing('buy'), closeSells: closing('sell'), stopLine: stopRef ? values[stopRef] : undefined, stopLineSell: sellRef ? values[sellRef] : undefined,
  };
};

const half = (trades: StrategyTrade[]): HalfResult => ({
  trades: trades.length, winRate: trades.length === 0 ? 0 : (trades.filter(t => t.r > 0).length / trades.length) * 100, totalR: trades.reduce((sum, t) => sum + t.r, 0),
});

/** What each trade may lose, which can change after losses or wins in a row. */
export const sizesOf = ({ sizing, isRiskFixed, riskPct, balance: start }: Pick<StrategySetup, 'sizing' | 'isRiskFixed' | 'riskPct' | 'balance'>) => {
  let row = { loss: 0, win: 0, from: start }; // trades in a row that ended the same way, and the balance before them
  return {
    /** After a loss, a risk that is multiplied grows from the balance that the row of losses began with. */
    next: (balance: number): number => {
      const isGrowing = sizing?.after === 'loss' && sizing.kind === 'times' && sizing.by > 1 && row.loss > 0;
      const usual = (isRiskFixed ? start : isGrowing ? row.from : balance) * (riskPct / 100);
      return Math.min(balance, usual * (sizing ? stepOf(sizing, row[sizing.after], riskPct) : 1));
    },
    /** `balance` is what there was before the trade */
    ended: (r: number, balance: number) => {
      const from = r <= 0 && row.loss === 0 ? balance : row.from;
      row = r > 0 ? { from, loss: 0, win: row.win + 1 } : { from, loss: row.loss + 1, win: 0 };
    },
  };
};

/**
 * Trades the signals over past candles. A signal is only known once its candle has closed, so the trade opens at the
 * next candle's opening price. One trade is open at a time.
 */
export const runStrategy = (
  setup: StrategySetup, candles: Candle[], signals: StrategySignals, from: number, { seconds }: Pick<Timeframe, 'seconds'>, digits: number,
): StrategyResult => {
  const buys = new Set(signals.buys);
  const sells = new Set(signals.sells);
  const closes = { long: new Set(signals.closeBuys), short: new Set(signals.closeSells) };
  const pip = pipOf(findMarket(setup.marketId));
  const first = Math.max(1, candles.findIndex(c => c.time >= from));
  const trades: StrategyTrade[] = [];
  const cost = setup.costPct / 100;
  let balance = setup.balance;
  let peak = balance;
  let drawdown = 0;
  let maxLeverage = 0;
  let position: Position | null = null;
  let stops: StrategyTrade['stops'] = [];
  let asDrawn: StrategyTrade['asDrawn'];
  let goal: Ref | undefined;
  let parts: NonNullable<StrategyTrade['parts']> = []; // what was closed of the open trade
  const closed = new Set<Part>();
  const sizes = sizesOf(setup);
  let atRisk = 0; // money, of the open trade
  let riskedPct = 0;
  let openedOn = 0; // the candle of the open trade
  const trail = setup.trail && { ...setup.trail, seconds };
  const trailedOn = movesOnClose(trail) ? trailLine(trail, candles) : [];
  let follow: ReturnType<typeof stopFollower> | null = null; // where the stop of the open trade goes as candles close
  let today = { day: -1, trades: 0 };

  /** The result at a price, with the costs of getting in and out taken off */
  const resultAt = (open: Position, price: number) => {
    const rest = 1 - parts.reduce((sum, p) => sum + p.share, 0);
    const out = parts.reduce((sum, p) => sum + p.share * p.price, rest * price);
    const costR = (cost * (open.entry + out)) / Math.abs(open.entry - open.initialStop);
    return { r: parts.reduce((sum, p) => sum + p.share * p.r, rest * rMultiple(open, price)) - costR, costR };
  };
  const moneyFor = (r: number) => Math.max(-balance, atRisk * r);
  const measure = (value: number) => { drawdown = Math.max(drawdown, peak > 0 ? (peak - value) / peak : 0); };
  const close = (open: Position, exit: Exit, reason: StrategyTrade['reason']) => {
    const { r, costR } = resultAt(open, exit.price);
    const money = moneyFor(r);
    // A trade that came back to its entry neither ends a row nor adds to it, unless a part of it made money
    if (reason !== 'even' || parts.length > 0) sizes.ended(r, balance);
    balance += money;
    measure(balance);
    peak = Math.max(peak, balance);
    trades.push({ position: open, exit, reason, r, costR, money, balance, stops, asDrawn, ...(goal ? { goal } : {}), ...(parts.length > 0 ? { parts } : {}), riskPct: riskedPct });
    position = null;
    parts = [];
    closed.clear();
  };

  /** From the entry to the stop, known when the candle opens. Not above zero when price is already past the stop. */
  const distanceTo = (entry: number, side: number, i: number): number => {
    switch (setup.stopKind) {
      case 'percent': return entry * (setup.stopSize / 100);
      case 'pips': return setup.stopSize * pip;
      case 'range': return averageRange(candles.slice(Math.max(0, i - 14), i)) * setup.stopSize;
      case 'line': {
        const own = side * (entry - (((side < 0 && signals.stopLineSell) || signals.stopLine)?.[i - 1] ?? NaN));
        // Someone who only sells can name the line above price itself
        return own > 0 || side > 0 ? own : side * (entry - (signals.stopLine?.[i - 1] ?? NaN));
      }
      case 'swing': {
        const recent = candles.slice(Math.max(0, i - Math.round(setup.stopSize)), i);
        return side * (entry - (side > 0 ? Math.min(...recent.map(c => c.low)) : Math.max(...recent.map(c => c.high))));
      }
    }
  };
  const targetDistance = (entry: number, risk: number, size: number, kind = setup.targetKind) => (kind === 'percent' ? entry * (size / 100) : kind === 'pips' ? size * pip : risk * size);

  for (let i = first; i > 0 && i < candles.length && balance > 0; i++) {
    const candle = candles[i];
    // What the candle that just closed said, traded at this one's opening price. Both at once say nothing.
    const isBuy = buys.has(i - 1);
    const signal: Direction | null = isBuy === sells.has(i - 1) ? null : isBuy ? 'long' : 'short';
    if (position && signal && signal !== (position as Position).direction && setup.exitsOnOpposite) {
      close(position, { price: candle.open, time: candle.time, reason: 'manual' }, 'signal');
    }
    if (position && closes[(position as Position).direction].has(i - 1)) close(position, { price: candle.open, time: candle.time, reason: 'manual' }, 'rule');
    if (position && setup.maxCandles !== null && i - openedOn >= setup.maxCandles) close(position, { price: candle.open, time: candle.time, reason: 'manual' }, 'time');
    // A day starts at midnight where the trading hours are, so that the usual sessions are not cut in two
    const day = setup.hours ? Math.floor((candle.time - clockIn(setup.hours.zone, candle.time).minute * 60) / 3600) : Math.floor(candle.time / 86400);
    if (day !== today.day) today = { day, trades: 0 };
    const isAllowed = signal !== null && (setup.maxPerDay === null || today.trades < setup.maxPerDay) && isOpenAt(setup, candle.time);
    if (!position && signal && isAllowed && balance > 0 && (setup.side === 'both' || (setup.side === 'buy') === (signal === 'long'))) {
      const entry = candle.open;
      const side = signal === 'long' ? 1 : -1;
      const deal = signals.deals?.get(i - 1);
      const distance = deal?.stop === undefined ? distanceTo(entry, side, i) : side * (entry - deal.stop);
      const stop = entry - side * distance;
      // A drawn trade is missed when price opens past its target
      const risk = sizes.next(balance);
      if (distance > 0 && stop > 0 && risk > 0 && (!deal || side * (deal.target - entry) > 0)) {
        position = {
          direction: signal, entry, stop, initialStop: stop, target: deal ? deal.target : setup.targetR === null ? null : entry + side * targetDistance(entry, distance, setup.targetR), trailR: setup.trailR, ...(trail ? { trail } : {}), openedAt: candle.time,
        };
        follow = movesOnClose(trail) ? stopFollower(position, trail, candles, trailedOn, digits) : null;
        openedOn = i;
        asDrawn = deal && !deal.goal ? { stop: deal.stop !== undefined, target: true } : undefined;
        goal = deal?.goal;
        stops = [{ time: candle.time, price: stop }];
        today.trades++;
        atRisk = risk;
        riskedPct = (risk / balance) * 100;
        maxLeverage = Math.max(maxLeverage, ((risk / balance) * entry) / distance);
      }
    }
    if (!position) continue;
    const open: Position = position;
    const exit = checkExit(open, candle, seconds);
    const isUp = open.direction === 'long';
    // A candle that hits the stop as well counts as having hit that first
    if (exit?.reason !== 'stop' && closed.size < setup.parts.length) {
      const side = isUp ? 1 : -1;
      const best = isUp ? candle.high : candle.low;
      const risk = Math.abs(open.entry - open.initialStop);
      const ahead = setup.parts.filter(p => !closed.has(p)).map(part => ({
        part, wanted: part.kind === 'line' ? signals.partLines?.[setup.parts.indexOf(part)]?.[open.direction]?.[i - 1] ?? NaN : open.entry + side * targetDistance(open.entry, risk, part.size, part.kind),
      })).filter(p => side * (p.wanted - open.entry) > 0 && side * (best - p.wanted) >= 0 && (!exit || side * (exit.price - p.wanted) > 0)).sort((x, y) => side * (x.wanted - y.wanted));
      ahead.forEach(({ part, wanted }) => {
        // Like the target, it fills at the opening price when the candle opens past it
        const price = openedOn < i && side * (candle.open - wanted) > 0 ? candle.open : wanted;
        const left = 1 - parts.reduce((sum, p) => sum + p.share, 0);
        if (left > 0.001) parts = [...parts, { time: candle.time + seconds, price, r: rMultiple(open, price), share: Math.min(left, part.pct / 100) }];
        closed.add(part);
      });
      const last = parts[parts.length - 1];
      if (last && parts.reduce((sum, p) => sum + p.share, 0) > 0.999) {
        // Nothing is left: the last part is the end of the trade
        parts = parts.slice(0, -1);
        close(open, { price: last.price, time: last.time, reason: 'target' }, 'target');
        continue;
      }
    }
    if (exit) { close(open, exit, exit.reason === 'stop' && open.stop !== open.initialStop ? (exit.price === open.entry ? 'even' : open.stop === open.entry ? 'stop' : 'trail') : exit.reason); continue; }
    measure(balance + moneyFor(resultAt(open, open.direction === 'long' ? candle.low : candle.high).r));
    position = followPrice(open, candle, digits);
    const followed = follow?.(i) ?? null;
    if (followed !== null) position = raiseStop(position, followed);
    const isLong = open.direction === 'long';
    if (setup.isStopToSignals && buys.has(i) !== sells.has(i) && buys.has(i) === isLong) {
      const edge = isLong ? candle.low : candle.high;
      if (edge > 0 && edge !== candle.close) position = raiseStop(position, edge);
    }
    if (((setup.isEvenAfterPart && parts.length > 0) || (setup.breakEvenR !== null && rMultiple(open, isLong ? candle.high : candle.low) >= setup.breakEvenR)) && (isLong ? position.stop < open.entry : position.stop > open.entry)) {
      position = { ...position, stop: open.entry };
    }
    if (position.stop !== open.stop) stops.push({ time: candle.time + seconds, price: position.stop });
  }

  const last = candles[candles.length - 1];
  if (position) close(position, { price: last.close, time: last.time + seconds, reason: 'manual' }, 'end');
  return summarise({ trades, balance, drawdown, maxLeverage }, setup, candles, first, seconds);
};

/** The figures of a test that has been traded. */
export const summarise = (
  { trades, balance, drawdown, maxLeverage }: { trades: StrategyTrade[]; balance: number; drawdown: number; maxLeverage: number }, setup: StrategySetup, candles: Candle[], first: number, seconds: number,
): StrategyResult => {
  const last = candles[candles.length - 1];
  const start = candles[Math.min(first, candles.length - 1)];
  const to = last.time + seconds;
  const middle = (start.time + to) / 2;
  const wins = trades.filter(t => t.r > 0);
  const lost = trades.filter(t => t.r <= 0).reduce((sum, t) => sum - t.money, 0);
  let streak = 0;
  const losingStreak = trades.reduce((worst, t) => { streak = t.r > 0 ? 0 : streak + 1; return Math.max(worst, streak); }, 0);
  return {
    trades, from: start.time, to, endBalance: balance, returnPct: (balance / setup.balance - 1) * 100,
    winRate: half(trades).winRate, averageR: trades.length === 0 ? 0 : half(trades).totalR / trades.length,
    profitFactor: lost === 0 ? null : wins.reduce((sum, t) => sum + t.money, 0) / lost,
    drawdownPct: drawdown * 100, losingStreak, maxLeverage,
    costs: trades.reduce((sum, t) => sum + (t.r === 0 ? 0 : (t.money / t.r) * t.costR), 0),
    holdPct: (last.close / start.open - 1) * 100,
    halves: [half(trades.filter(t => t.position.openedAt < middle)), half(trades.filter(t => t.position.openedAt >= middle))],
  };
};

export interface Verdict { tone: 'good' | 'mixed' | 'bad'; title: string; text: string }

/** What the figures say, in words. Few trades or an uneven result count against it, as those are often luck. */
export const judge = ({ trades, returnPct, halves, drawdownPct }: StrategyResult): Verdict => {
  const count = `${trades.length} ${trades.length === 1 ? 'trade' : 'trades'}`;
  if (returnPct <= 0) {
    return trades.reduce((sum, t) => sum + t.r + t.costR, 0) > 0
      ? { tone: 'bad', title: 'Fees ate the profit', text: 'The trades were slightly ahead before fees and spread, and lost money after them. Fewer trades or longer candles make fees matter less.' }
      : { tone: 'bad', title: 'It lost money', text: `These rules lost over ${count}. Change one thing at a time and test again.` };
  }
  if (trades.length < 30) return { tone: 'mixed', title: 'Profitable, but too few trades', text: `${count} can be luck. Test a longer period or shorter candles until you have at least 30, and better 100.` };
  if (halves.some(h => h.totalR <= 0)) {
    return { tone: 'mixed', title: 'Profitable, but not steady', text: `It only made money in the ${halves[0].totalR > 0 ? 'first' : 'second'} half of this period. It may have suited one kind of market.` };
  }
  if (drawdownPct > 30) return { tone: 'mixed', title: 'Profitable, but a rough ride', text: `The account was down ${drawdownPct.toFixed(0)}% from its high at one point. A smaller risk per trade makes that easier to sit through.` };
  return { tone: 'good', title: 'Promising', text: 'It made money in both halves of the period, after fees. Try it on another market before you trust it, then practise it live with small risk.' };
};

const REASONS: Record<StrategyTrade['reason'], string> = {
  stop: 'Stop', trail: 'Trailing stop', target: 'Target', manual: 'Closed', even: 'Break even', rule: 'Exit rule', time: 'Time limit', signal: 'Opposite signal', end: 'Still open at the end',
};
export const reasonText = (trade: StrategyTrade) => REASONS[trade.reason];

/** The test as rows for a trading system's log, with results after costs. */
export const toBacktests = (trades: StrategyTrade[], market: Market, timeframe: Timeframe): BacktestTrade[] => trades.map((trade, i) => {
  const r = Number(trade.r.toFixed(2));
  return {
    ...toBacktestTrade(trade.position, trade.exit, market.pair, timeframe.label, market.digits),
    id: `strategy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}-${i}`, tradeNumber: i + 1,
    rMultiple: r, outcome: r > 0 ? 'win' : r < 0 ? 'loss' : 'breakeven',
    notes: `Strategy test, ${timeframe.label} chart. ${reasonText(trade)}. Result after fees.`, tags: ['Strategy test'],
    needsNote: undefined, // nobody has anything to add to hundreds of tested trades
  };
});

// --- Saved tests -------------------------------------------------------------

export interface KeptTest {
  id: string;
  name: string;
  setup: StrategySetup;
  from: number;
  to: number;
  trades: number;
  returnPct: number;
  winRate: number;
  drawdownPct: number;
}

export const STRATEGY_SETTING = 'strategy_tests';

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const rulesIn = (saved: Partial<Recipe['signals']> | null | undefined) => (saved && Array.isArray(saved.buy) && Array.isArray(saved.sell) ? { buy: saved.buy.filter(Boolean), sell: saved.sell.filter(Boolean) } : null);
const orNull = (value: unknown) => (isNumber(value) && value > 0 ? value : null);
const cleanHours = (hours: Partial<TradingHours> | null | undefined): TradingHours | null => {
  if (!hours || !isNumber(hours.from) || !isNumber(hours.to) || typeof hours.zone !== 'string') return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: hours.zone });
  } catch {
    return null;
  }
  return { from: hours.from, to: hours.to, zone: hours.zone, name: typeof hours.name === 'string' ? hours.name : '' };
};
const positive = (value: unknown, or: number, max = Infinity) => (isNumber(value) && value > 0 ? Math.min(value, max) : or);

export const MOST_PARTS = 6;
const cleanParts = (saved: Partial<StrategySetup> & { partR?: unknown; partPct?: unknown }): Part[] => {
  // Until there could be several, one part was kept as two numbers
  if (!Array.isArray(saved.parts)) return isNumber(saved.partR) && saved.partR > 0 ? [{ size: saved.partR, kind: 'R', pct: positive(saved.partPct, 50, 99) }] : [];
  return saved.parts.flatMap((p: { pct?: unknown; kind?: unknown; size?: unknown; ref?: unknown } | null): Part[] => {
    if (!p || !isNumber(p.pct) || p.pct <= 0) return [];
    const pct = Math.min(p.pct, 100);
    if (p.kind === 'line') return typeof p.ref === 'string' ? [{ pct, kind: 'line', ref: p.ref }] : [];
    return isNumber(p.size) && p.size > 0 ? [{ pct, kind: p.kind === 'percent' || p.kind === 'pips' ? p.kind : 'R', size: p.size }] : [];
  }).slice(0, MOST_PARTS);
};
const cleanSizing = (s: Partial<Sizing> | null | undefined): Sizing | null => (!s || !isNumber(s.by) || (s.kind !== 'add' && s.by <= 0) ? null : {
  after: s.after === 'win' ? 'win' : 'loss', count: Math.round(positive(s.count, 1, 100)) || 1, kind: s.kind === 'add' ? 'add' : 'times', by: Math.min(s.by, 100), steps: isNumber(s.steps) && s.steps >= 1 ? Math.round(s.steps) : null,
});
const cleanTrail = ({ trail, trailR, isStopToSignals }: Partial<StrategySetup>): Pick<StrategySetup, 'trail' | 'trailR' | 'isStopToSignals'> => {
  if (isStopToSignals === true) return { trail: null, trailR: null, isStopToSignals };
  if (!trail || !isTrail({ ...trail, seconds: 0 })) return { trail: null, trailR: orNull(trailR), isStopToSignals: false };
  const { min, max, isWhole } = TRAIL_SIZES[trail.kind];
  const size = Math.min(max, Math.max(min, trail.size));
  return { trail: { kind: trail.kind, size: isWhole ? Math.round(size) : size }, trailR: null, isStopToSignals: false };
};

/** Saved setups can come from a backup made by another version of the app. */
export const cleanSetup = (saved: Partial<StrategySetup> | null | undefined): StrategySetup => {
  const s = saved ?? {};
  const market = findMarket(s.marketId ?? DEFAULT_SETUP.marketId);
  const timeframe = fitTimeframe(market, TIMEFRAMES.find(t => t.id === s.timeframeId) ?? findTimeframe(DEFAULT_SETUP.timeframeId));
  return {
    recipeId: typeof s.recipeId === 'string' ? s.recipeId : DEFAULT_SETUP.recipeId, signals: rulesIn(s.signals), marketId: market.id, timeframeId: timeframe.id,
    days: nearestPeriod(positive(s.days, DEFAULT_SETUP.days), market, timeframe),
    side: s.side === 'buy' || s.side === 'sell' ? s.side : 'both',
    exits: rulesIn(s.exits) ?? DEFAULT_SETUP.exits,
    stopKind: s.stopKind && ['range', 'percent', 'pips', 'swing', 'line'].includes(s.stopKind) ? s.stopKind : 'range', stopSize: positive(s.stopSize, DEFAULT_SETUP.stopSize, 100_000),
    stopRef: typeof s.stopRef === 'string' ? s.stopRef : null, chartId: typeof s.chartId === 'string' ? s.chartId : null, isDrawnAlways: s.isDrawnAlways === true,
    targetKind: s.targetKind === 'percent' || s.targetKind === 'pips' ? s.targetKind : 'R', parts: cleanParts(s), isEvenAfterPart: s.isEvenAfterPart === true, breakEvenR: orNull(s.breakEvenR), maxPerDay: orNull(s.maxPerDay), maxCandles: orNull(s.maxCandles),
    hours: cleanHours(s.hours), daysOff: Array.isArray(s.daysOff) ? s.daysOff.filter(d => isNumber(d) && d >= 0 && d < 7) : [],
    targetR: s.targetR === undefined ? DEFAULT_SETUP.targetR : isNumber(s.targetR) && s.targetR > 0 ? s.targetR : null,
    ...cleanTrail(s),
    exitsOnOpposite: s.exitsOnOpposite !== false, ...(s.isOwnTrades ? { isOwnTrades: true } : {}),
    costPct: isNumber(s.costPct) && s.costPct >= 0 ? Math.min(s.costPct, 5) : defaultCost(market),
    riskPct: positive(s.riskPct, DEFAULT_SETUP.riskPct, 100), isRiskFixed: s.isRiskFixed === true, sizing: cleanSizing(s.sizing), balance: positive(s.balance, DEFAULT_SETUP.balance),
  };
};

export const readStrategies = (): { setup: StrategySetup; kept: KeptTest[] } => {
  try {
    const saved = JSON.parse(localStorage.getItem(STRATEGY_SETTING) ?? '{}') ?? {};
    const kept = (Array.isArray(saved.kept) ? saved.kept : [])
      .filter((k: Partial<KeptTest> | null) => k && typeof k.id === 'string' && typeof k.name === 'string' && [k.from, k.to, k.trades, k.returnPct, k.winRate, k.drawdownPct].every(isNumber))
      .map((k: KeptTest) => ({ ...k, setup: cleanSetup(k.setup) }));
    return { setup: cleanSetup(saved.setup ?? { balance: Number(localStorage.getItem('account_balance')) }), kept };
  } catch (e) {
    console.error('Could not read the strategy tests', e);
    return { setup: DEFAULT_SETUP, kept: [] };
  }
};

export const saveStrategies = (setup: StrategySetup, kept: KeptTest[]) => saveSetting(STRATEGY_SETTING, JSON.stringify({ setup, kept }));
