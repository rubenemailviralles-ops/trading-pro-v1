import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { codePartOf } from './code/recipeOf';
import { readStrategy } from './replay/describe';
import { type Piece, piecesOf } from './replay/drawn';
import type { Candle } from './replay/engine';
import { RECIPES_SETTING } from './replay/indicators';
import { findMarket, findTimeframe, knownMarkets, type Market, type Timeframe, TIMEFRAMES } from './replay/markets';
import { loadRange } from './replay/prices';
import { calculateRecipe, cleanRecipes, type Recipe, type Ref, rulesText, singleRecipe, TEMPLATES } from './replay/recipe';
import { sampleRecipe, SAMPLES } from './replay/samples';
import { drawnChart, readCharts } from './replay/savedCharts';
import {
  cleanSetup, DEFAULT_SETUP, defaultCost, describedSetup, drawnIn, fitSetup, readStrategies, runStrategy, signalsFor, type StrategyResult, type StrategySetup, type StrategySignals, warmUpCandles, withSignals,
} from './replay/strategy';
import { indicatorContext } from './replay/tune';
import type { SystemPlan, TradingSystem } from './types';

/**
 * The rules of a trading system in a form that the app can check on a chart. A system that was saved from the strategy
 * test carries them. For older ones they are found again, and for the others they are read from the user's own words.
 */
export interface FoundPlan extends SystemPlan {
  /** tested: the very rules of a strategy test. words: read from what the user wrote, so they may not be all of it. */
  source: 'tested' | 'words';
  /** What was written but could not be read as a rule */
  leftOut: string[];
}

const readRecipes = (): Recipe[] => {
  try {
    return cleanRecipes(JSON.parse(localStorage.getItem(RECIPES_SETTING) ?? '[]'));
  } catch {
    return [];
  }
};
const findRecipe = (id: string) => readRecipes().find(r => r.id === id) ?? sampleRecipe(id) ?? TEMPLATES.find(t => t.recipe.id === id)?.recipe ?? singleRecipe(id);
/** An indicator whose rules are, word for word, the ones that the test wrote into the system */
const findWritten = (name: string, text: string) => [...readRecipes(), ...SAMPLES.map(s => sampleRecipe(s.id)!), ...TEMPLATES.map(t => t.recipe)].find(r =>
  name.startsWith(`${r.name} (`) && hasRules(r) && (['buy', 'sell'] as const).every(s => r.signals[s].length === 0 || text.includes(` when ${rulesText(r, r.signals[s])}.`)));
const hasRules = ({ signals: { buy, sell } }: Recipe) => buy.length + sell.length > 0;
const cleanPlan = (saved: SystemPlan | undefined): SystemPlan | null => {
  const [recipe] = saved ? cleanRecipes([saved.recipe]) : [];
  return recipe && hasRules(recipe) ? { recipe, setup: cleanSetup(saved!.setup) } : null;
};

/** The snapshot to save with a system: the rules as they were traded, whatever happens to the indicator later. */
export const makePlan = (recipe: Recipe, setup: StrategySetup): SystemPlan =>
  structuredClone({ recipe: withSignals(recipe, setup.signals), setup: { ...setup, recipeId: recipe.id, signals: null } });

/** Systems that were saved before they carried their rules are named after the test: "Name (BTC/USD 4h)". */
const fromKeptTest = ({ name }: TradingSystem): SystemPlan | null => {
  const { kept } = readStrategies();
  const test = kept.find(k => name === `${k.name} (${findMarket(k.setup.marketId).pair} ${findTimeframe(k.setup.timeframeId).label})`);
  const recipe = test && findRecipe(test.setup.recipeId);
  const plan = recipe && makePlan(recipe, test.setup);
  return plan && hasRules(plan.recipe) ? plan : null;
};

const pairKey = (pair: string | undefined) => (pair ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** The market that a trade's pair stands for, however it is written. */
export const marketOfPair = (pair: string | undefined): Market | undefined => {
  const key = pairKey(pair);
  return key ? knownMarkets().find(m => pairKey(m.pair) === key) ?? knownMarkets().find(m => pairKey(m.symbol) === key) : undefined;
};

const fromWords = (system: TradingSystem): FoundPlan | null => {
  const own = / \((\S+) (\w+)\)$/.exec(system.name); // a name that the strategy test gave
  const market = marketOfPair(own?.[1]) ?? system.backtests?.map(t => marketOfPair(t.pair)).find(Boolean) ?? findMarket(DEFAULT_SETUP.marketId);
  const written = own ? findWritten(system.name, system.description) : undefined;
  // The test writes distances as "2 average candles away"
  const text = [own ? system.description.replace(/ away\b/g, '') : system.description, ...(system.rules ?? [])].filter(Boolean).join('\n');
  if (!text.trim()) return null;
  const { recipe: read, setup: said, skipped, untestable } = readStrategy(text, market, Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const recipe = written ?? read;
  if (!hasRules(recipe)) return null;
  const { setup } = describedSetup({ ...DEFAULT_SETUP, marketId: market.id, costPct: defaultCost(market) }, recipe.id, said);
  const timeframe = own && TIMEFRAMES.find(t => t.label === own[2]);
  return { recipe, setup: cleanSetup(timeframe ? { ...setup, timeframeId: timeframe.id } : setup), source: 'words', leftOut: written ? [] : [...untestable, ...skipped] };
};

const found = new WeakMap<TradingSystem, FoundPlan | null>();
/** What the app can check of a system, or null when it has no rules that it can read. */
export const planOf = (system: TradingSystem): FoundPlan | null => {
  let plan = found.get(system);
  if (plan === undefined) {
    const tested = cleanPlan(system.plan) ?? fromKeptTest(system);
    found.set(system, plan = tested ? { ...tested, source: 'tested', leftOut: [] } : fromWords(system));
  }
  return plan;
};

/** The setup with the fees of another market, unless the user chose them. */
export const setupOn = ({ setup }: SystemPlan, market: Market): StrategySetup =>
  (market.id === setup.marketId ? setup : { ...setup, marketId: market.id, costPct: setup.costPct === defaultCost(findMarket(setup.marketId)) ? defaultCost(market) : setup.costPct });

/** How many seconds of prices the rules need before the first moment that they are checked on */
export const planWarmUp = (plan: SystemPlan, market: Market, timeframe: Timeframe): number => warmUpCandles(plan.recipe, market, timeframe, fitSetup(plan.setup, plan.recipe)) * timeframe.seconds;

/** Finished candles from `from` on, with enough before it for slow averages to settle. Markets that close need to go back further. */
export const loadPlanCandles = async (plan: SystemPlan, market: Market, timeframe: Timeframe, from: number, to = Infinity): Promise<Candle[]> => {
  const candles = await loadRange(market, timeframe, Math.floor(from - planWarmUp(plan, market, timeframe) * (market.source === 'binance' ? 1 : 1.6)));
  return to === Infinity ? candles : candles.filter(c => c.time + timeframe.seconds <= to);
};

export interface PlanSignals {
  /** The candles on which the rules became true, and the lines for stops and exits. The trade opens on the next candle. */
  signals: StrategySignals;
  /** What each rule compares, one value a candle, for truthOf */
  values: Record<Ref, number[]>;
  recipe: Recipe;
  setup: StrategySetup;
  drawn: Piece[];
}

/** Works out the system's rules on finished candles. */
export const planSignals = async (plan: SystemPlan, market: Market, timeframe: Timeframe, candles: Candle[]): Promise<PlanSignals> => {
  const { recipe } = plan;
  const setup = fitSetup({ ...setupOn(plan, market), timeframeId: timeframe.id }, recipe);
  const chart = drawnIn(setup, recipe).length > 0 ? drawnChart(readCharts(), market.id, setup.chartId) : null;
  const drawn = chart ? piecesOf(chart.drawings, candles, timeframe.seconds, setup.isDrawnAlways) : [];
  const calculated = await calculateRecipe(recipe, candles, timeframe.seconds, indicatorContext(market, timeframe, candles), loadIndicator, drawn);
  return { signals: signalsFor(setup, candles, calculated, drawn, recipe), values: calculated.values, recipe, setup, drawn };
};

/** The trades that the system would have made from a moment on, with the same rules, exits and fees as in the strategy test. */
export const planTrades = async (plan: SystemPlan, market: Market, timeframe: Timeframe, candles: Candle[], from: number): Promise<StrategyResult> => {
  const code = plan.setup.isOwnTrades ? codePartOf(plan.recipe) : undefined;
  if (code) {
    const [{ runPart }, { resultOfTrades }] = await Promise.all([import('./code/calculate'), import('./code/trades')]);
    const made = await runPart(code.code, code.inputs, candles, timeframe.seconds, indicatorContext(market, timeframe, candles));
    return resultOfTrades({ ...setupOn(plan, market), timeframeId: timeframe.id }, candles, made.trades, from, timeframe.seconds);
  }
  const { setup, signals } = await planSignals(plan, market, timeframe, candles);
  return runStrategy(setup, candles, signals, from, timeframe, market.digits);
};
