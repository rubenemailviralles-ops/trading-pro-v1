import { isInputActive } from './indicators';
import { piecesOf } from './drawn';
import type { Candle } from './engine';
import type { Market, Timeframe } from './markets';
import { calculateRecipe, isHiddenInput, isPattern, needsRight, partEntry, partName, Recipe, Rule, ruleText } from './recipe';
import { TRAIL_SIZES } from './trails';
import { codePartOf } from '../code/recipeOf';
import { fitSetup, runStrategy, signalsFor, StrategyResult, StrategySetup } from './strategy';

/**
 * Finds the settings that would have done best, and then checks them on prices that the search never saw. Many settings
 * are tried, so some do well by luck alone. Only the last part of the period can tell luck from a real improvement.
 */

/** The share of the period that the search may look at. The rest stays unseen until one winner is picked. */
export const SEARCH_SHARE = 0.7;
/** More settings at once give more ways to be lucky, and take much longer */
export const MOST_KNOBS = 3;
/** Settings with fewer trades than this say too little to win */
export const FEWEST_TRADES = 20;
const FEWEST_UNSEEN = 10;
/** A strategy without any edge gets this far above zero about 1 time in 6 */
const SURE_ENOUGH = 1;

export interface Strategy { recipe: Recipe; setup: StrategySetup }

/** One setting that can be varied. */
export interface Knob {
  id: string;
  name: string;
  /** How a value reads, such as "2R" */
  text: (value: number) => string;
  own: number;
  /** What to try, smallest first, the user's own included */
  values: number[];
  apply: (strategy: Strategy, value: number) => Strategy;
}

const around = (own: number, factors: number[], { isWhole = false, min = 0.01, max = Infinity } = {}): number[] => {
  const round = (n: number) => (isWhole ? Math.round(n) : Number(n.toPrecision(3)));
  const made = factors.map(f => (f === 1 ? own : round(own * f))).filter(n => n === own || (n >= min && n <= max));
  return [...new Set(made)].sort((a, b) => a - b);
};
const WIDE = [0.5, 0.75, 1, 1.25, 1.5, 2];
const LENGTHS = [0.5, 0.75, 1, 1.5, 2];
const LEVELS = [0.8, 0.9, 1, 1.1, 1.2];
const plain = (value: number) => String(value);

/** "Highest high of the last 20 candles" and the like, in rules, exits and the stop */
const SPANS = /\b((?:highest|lowest)\w*|mid|width)@(\d+)(?![\d~])/g;
const SIDES = ['buy', 'sell'] as const;
const mapRules = (signals: Recipe['signals'], change: (rule: Rule) => Rule): Recipe['signals'] => ({ buy: signals.buy.map(change), sell: signals.sell.map(change) });
const allRules = ({ recipe, setup }: Strategy): Rule[] => [recipe.signals, setup.exits].flatMap(s => [...s.buy, ...s.sell]);

/** How the level of a sell rule goes with that of a buy rule on the same line: 30 and 70, -100 and 100, or 50 and 50 */
const mirrorOf = (buy: number, sell: number): ((value: number) => number) | null => (buy === sell ? v => v : buy + sell === 100 ? v => 100 - v : buy + sell === 0 ? v => -v : null);

/** Everything in a strategy that has a number worth varying. */
export const knobsOf = (strategy: Strategy): Knob[] => {
  const { recipe, setup } = strategy;
  const knobs: Knob[] = [];

  recipe.parts.filter(p => !isPattern(p)).forEach(part => {
    const entry = partEntry(part);
    const inputs = { ...entry.defaultInputs, ...part.inputs };
    const shown = entry.inputConfig.filter(i => (i.type === 'int' || i.type === 'float') && !i.options && !isHiddenInput(i.id) && i.display !== 'none' && isInputActive(i, inputs));
    shown.forEach(input => {
      const own = Number(inputs[input.id]);
      const isWhole = input.type === 'int';
      if (!(own > (isWhole ? 1 : 0))) return;
      knobs.push({
        id: `${part.key}:${input.id}`, name: `${partName(part)}${shown.length > 1 ? `, ${(input.title || input.id).toLowerCase()}` : ' length'}`, text: plain, own,
        values: around(own, LENGTHS, { isWhole, min: Math.max(input.min ?? 0.01, isWhole ? 2 : 0.01), max: input.max }),
        apply: (s, value) => ({ ...s, recipe: { ...s.recipe, parts: s.recipe.parts.map(p => (p.key === part.key ? { ...p, inputs: { ...p.inputs, [input.id]: value } } : p)) } }),
      });
    });
  });

  // Code that makes its own trades has its own stops and rules, so only its inputs change anything
  if (setup.isOwnTrades && codePartOf(recipe)) return knobs.filter(k => k.values.length > 1);

  const refs = [...allRules(strategy).flatMap(r => [r.left, String(r.right)]), setup.stopRef ?? ''].join(' ');
  new Set([...refs.matchAll(SPANS)].map(m => Number(m[2])).filter(n => n > 1)).forEach(own => {
    knobs.push({
      id: `span@${own}`, name: `High and low of the last ${own} candles`, text: n => `${n} candles`, own, values: around(own, LENGTHS, { isWhole: true, min: 2 }),
      apply: (s, value) => {
        const swap = (ref: string) => ref.replace(SPANS, (all, kind, n) => (Number(n) === own ? `${kind}@${value}` : all));
        const change = (r: Rule): Rule => ({ ...r, left: swap(r.left), right: typeof r.right === 'string' ? swap(r.right) : r.right });
        return { recipe: { ...s.recipe, signals: mapRules(s.recipe.signals, change) }, setup: { ...s.setup, exits: mapRules(s.setup.exits, change), stopRef: s.setup.stopRef && swap(s.setup.stopRef) } };
      },
    });
  });

  // Levels, such as RSI under 30. The other side's moves along when it mirrors this one.
  const isLevel = (r: Rule): r is Rule & { right: number } => needsRight(r.test) && typeof r.right === 'number' && r.right !== 0;
  const taken = new Set<Rule>();
  SIDES.forEach((side, s) => recipe.signals[side].forEach((rule, i) => {
    if (!isLevel(rule) || taken.has(rule)) return;
    const own = rule.right;
    const twin = s === 0 ? recipe.signals.sell.findIndex(r => r.left === rule.left && isLevel(r) && !taken.has(r) && mirrorOf(own, r.right) !== null) : -1;
    const other = recipe.signals.sell[twin];
    const mirror = other && isLevel(other) ? mirrorOf(own, other.right) : null;
    if (mirror) taken.add(other);
    const text = ruleText(recipe, rule);
    knobs.push({
      id: `level:${side}:${i}`, name: `Level of “${text}”`, text: n => (mirror && mirror(n) !== n ? `${n} and ${mirror(n)}` : plain(n)), own,
      values: around(own, LEVELS, { isWhole: Number.isInteger(own) && Math.abs(own) >= 5, min: -Infinity }),
      apply: (st, value) => {
        const signals = { buy: [...st.recipe.signals.buy], sell: [...st.recipe.signals.sell] };
        signals[side][i] = { ...signals[side][i], right: value };
        if (mirror) signals.sell[twin] = { ...signals.sell[twin], right: mirror(value) };
        return { ...st, recipe: { ...st.recipe, signals } };
      },
    });
  }));

  if (setup.stopKind !== 'line') {
    const unit = { percent: '%', pips: ' pips', range: '×', swing: ' candles back' }[setup.stopKind];
    const isWhole = setup.stopKind === 'swing';
    knobs.push({ id: 'stop', name: setup.stopKind === 'range' ? 'Stop loss, in average candles' : 'Stop loss', text: n => `${n}${unit}`, own: setup.stopSize, values: around(setup.stopSize, WIDE, { isWhole, min: isWhole ? 1 : 0.05 }), apply: (s, stopSize) => ({ ...s, setup: { ...s.setup, stopSize } }) });
  }
  if (setup.targetR !== null) {
    const unit = { R: 'R', percent: '%', pips: ' pips' }[setup.targetKind];
    knobs.push({ id: 'target', name: 'Take profit', text: n => `${n}${unit}`, own: setup.targetR, values: around(setup.targetR, WIDE, { min: 0.05 }), apply: (s, targetR) => ({ ...s, setup: { ...s.setup, targetR } }) });
  }
  if (setup.trailR !== null) {
    knobs.push({ id: 'trail', name: 'Trailing stop', text: n => `${n}R`, own: setup.trailR, values: around(setup.trailR, WIDE, { min: 0.05 }), apply: (s, trailR) => ({ ...s, setup: { ...s.setup, trailR } }) });
  }
  if (setup.trail) {
    const { kind, size } = setup.trail;
    const unit = { percent: '%', steps: 'R', atr: ' average ranges', candles: ' candles', swing: ' candles on each side', average: ' EMA' }[kind];
    knobs.push({ id: 'trail', name: 'Moving stop', text: n => `${n}${unit}`, own: size, values: around(size, WIDE, TRAIL_SIZES[kind]), apply: (s, value) => ({ ...s, setup: { ...s.setup, trail: { kind, size: value } } }) });
  }
  return knobs.filter(k => k.values.length > 1);
};

/** What to vary unless the user picks: the indicator's first number, the stop and the target. */
export const usualKnobs = (knobs: Knob[]): string[] => {
  const exits = knobs.filter(k => k.id === 'stop' || k.id === 'target');
  return [...knobs.filter(k => !exits.includes(k)).slice(0, MOST_KNOBS - exits.length), ...exits].map(k => k.id);
};

/** Whether a fast line stays faster than its slow one. The other way round, the rules would mean the opposite. */
export const keepsOrder = (before: Recipe, after: Recipe): boolean => {
  const numbers = (recipe: Recipe) => recipe.parts.flatMap(part => Object.entries({ ...partEntry(part).defaultInputs, ...part.inputs })
    .filter((e): e is [string, number] => typeof e[1] === 'number')
    .map(([id, value]) => ({ group: /fast|slow|short|long/i.test(id) ? part.key : `${part.indicator}:${id}:${part.timeframe}`, value })));
  const [a, b] = [numbers(before), numbers(after)];
  return a.every((x, i) => a.every((y, j) => x.group !== y.group || !(x.value < y.value) || b[i].value < b[j].value));
};

export interface Score { trades: number; totalR: number; averageR: number; winRate: number; drawdownPct: number; sure: number }
export interface Found {
  /** Each setting that was varied, with its own and its best value */
  changes: { knob: Knob; value: number }[];
  best: Strategy;
  /** How the user's settings and the best ones did on the prices that were searched */
  searched: { own: Score; best: Score };
  /** And on those that were not. Null when nothing was worth checking, so that they stay unseen. */
  unseen: { own: Score; best: Score } | null;
  tried: number;
  /** How many of the tried settings made money, and how many had enough trades to count */
  profitable: number;
  counted: number;
  /** Each value of each setting, with the average result of all settings that had it */
  values: { knob: Knob; rows: { value: number; averageR: number | null }[] }[];
  from: number;
  split: number;
  to: number;
}

/** How sure it is that a result is above zero: the average against how much trades differ, counting more trades for more. */
export const sureness = (rs: number[]): number => {
  if (rs.length < 2) return 0;
  const mean = rs.reduce((sum, r) => sum + r, 0) / rs.length;
  const spread = Math.sqrt(rs.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (rs.length - 1));
  // Results that are all the same would divide by zero
  return (mean / Math.max(spread, 0.1)) * Math.sqrt(rs.length);
};
const scoreOf = ({ trades, averageR, winRate, drawdownPct }: StrategyResult): Score => ({ trades: trades.length, averageR, totalR: averageR * trades.length, winRate, drawdownPct, sure: sureness(trades.map(t => t.r)) });

export interface Prices { candles: Candle[]; market: Market; timeframe: Timeframe; from: number; to: number; drawings?: unknown[] }
type Load = Parameters<typeof calculateRecipe>[4];

/** What indicators can ask about the chart that they are on. */
export const indicatorContext = (market: Market, timeframe: Timeframe, candles: Candle[]): Record<string, unknown> => ({
  timeframe: timeframe.seconds >= 86400 ? '1D' : String(timeframe.seconds / 60), timezone: 'Etc/UTC', session: '24x7', tickerid: market.pair, currency: market.pair.split('/')[1] ?? 'USD',
  mintick: 1 / 10 ** market.digits, symbolType: 'forex', lastBarConfirmed: true, now: (candles[candles.length - 1].time + timeframe.seconds) * 1000, foregroundColor: '#eceff3', backgroundColor: '#0b0d12',
});

/** Tests strategies on the same candles, and works the indicators out once for all that share them. */
const tester = ({ market, timeframe, drawings }: Prices, candles: Candle[], from: number, load: Load) => {
  let last: { key: string; drawing: Awaited<ReturnType<typeof calculateRecipe>> } | null = null;
  const context = indicatorContext(market, timeframe, candles);
  return async ({ recipe, setup }: Strategy): Promise<StrategyResult> => {
    const drawn = drawings ? piecesOf(drawings, candles, timeframe.seconds, setup.isDrawnAlways) : [];
    const key = JSON.stringify(recipe);
    if (last?.key !== key) last = { key, drawing: await calculateRecipe(recipe, candles, timeframe.seconds, context, load, drawn) };
    const fitted = fitSetup(setup, recipe);
    const coded = setup.isOwnTrades && codePartOf(recipe);
    if (coded) {
      const [{ runPart }, { resultOfTrades }] = await Promise.all([import('../code/calculate'), import('../code/trades')]);
      return resultOfTrades(setup, candles, (await runPart(coded.code, coded.inputs, candles, timeframe.seconds, context)).trades, from, timeframe.seconds);
    }
    return runStrategy(fitted, candles, signalsFor(fitted, candles, last.drawing, drawn, recipe), from, timeframe, market.digits);
  };
};

/** Every combination of values, with the place of each value in its list. */
const combinations = (knobs: Knob[]): number[][] => knobs.reduce<number[][]>((made, knob) => made.flatMap(c => knob.values.map((_, i) => [...c, i])), [[]]);
const pause = () => new Promise(resolve => { setTimeout(resolve); });

/**
 * Tries every combination on the first part of the period. The winner is the one that does best together with the
 * settings right next to it, because a good result between bad ones is mostly luck. Only that one, and the user's own
 * for comparison, are then traded on the rest.
 */
export const findBest = async (own: Strategy, knobs: Knob[], prices: Prices, load: Load, onProgress: (share: number) => void = () => {}, signal?: AbortSignal): Promise<Found> => {
  const { candles, from, to } = prices;
  const split = from + (to - from) * SEARCH_SHARE;
  // Cut off, so that not even an indicator can look past the split
  const test = tester(prices, candles.filter(c => c.time + prices.timeframe.seconds <= split), from, load);

  // Settings that share their indicators go together
  const order = knobs.map((_, i) => i).sort((a, b) => Number(['stop', 'target', 'trail'].includes(knobs[a].id)) - Number(['stop', 'target', 'trail'].includes(knobs[b].id)));
  const places = combinations(order.map(i => knobs[i])).map(c => knobs.map((_, i) => c[order.indexOf(i)]));
  const build = (place: number[]) => place.reduce((s, v, i) => knobs[i].apply(s, knobs[i].values[v]), own);
  const tries = places.map(place => ({ place, strategy: build(place) })).filter(t => keepsOrder(own.recipe, t.strategy.recipe));

  const results = new Map<string, { place: number[]; strategy: Strategy; score: Score }>();
  let since = performance.now();
  for (let i = 0; i < tries.length; i++) {
    const { place, strategy } = tries[i];
    results.set(place.join(), { place, strategy, score: scoreOf(await test(strategy)) });
    if (performance.now() - since > 40) {
      onProgress((i + 1) / tries.length);
      await pause();
      signal?.throwIfAborted();
      since = performance.now();
    }
  }

  const isCounted = (key: string) => (results.get(key)?.score.trades ?? 0) >= FEWEST_TRADES;
  const withNeighbours = (place: number[]): number => {
    const near = place.flatMap((v, i) => [v - 1, v + 1].filter(n => n >= 0 && n < knobs[i].values.length).map(n => place.map((p, j) => (j === i ? n : p)).join()));
    const sures = [place.join(), ...near].filter(key => results.has(key)).map(key => (isCounted(key) ? results.get(key)!.score.sure : 0));
    return sures.reduce((sum, n) => sum + n, 0) / sures.length;
  };
  const counted = [...results.values()].filter(r => isCounted(r.place.join()));
  const ownPlace = knobs.map(k => k.values.indexOf(k.own));
  const ownTry = results.get(ownPlace.join())!;
  let best = ownTry;
  let most = isCounted(ownPlace.join()) ? withNeighbours(ownPlace) : -Infinity;
  counted.forEach(r => { const sure = withNeighbours(r.place); if (sure > most && r.score.totalR > ownTry.score.totalR) { best = r; most = sure; } });

  const isWorthChecking = best !== ownTry && best.score.totalR > 0;
  let unseen: Found['unseen'] = null;
  if (isWorthChecking) {
    const check = tester(prices, candles, split, load);
    unseen = { own: scoreOf(await check(own)), best: scoreOf(await check(best.strategy)) };
  }
  return {
    changes: knobs.map((knob, i) => ({ knob, value: knob.values[best.place[i]] })), best: best.strategy, searched: { own: ownTry.score, best: best.score }, unseen,
    tried: results.size, counted: counted.length, profitable: counted.filter(r => r.score.totalR > 0).length,
    values: knobs.map((knob, i) => ({
      knob, rows: knob.values.map((value, v) => {
        const having = counted.filter(r => r.place[i] === v);
        return { value, averageR: having.length === 0 ? null : having.reduce((sum, r) => sum + r.score.averageR, 0) / having.length };
      }),
    })),
    from, split, to,
  };
};

export interface FoundVerdict { tone: 'good' | 'mixed' | 'bad'; title: string; text: string; isAdvised: boolean }

/** What came of the search, in words. Only settings that also did better on the unseen prices are recommended. */
export const judgeFound = ({ unseen, searched, counted, tried }: Found): FoundVerdict => {
  if (counted === 0) return { tone: 'mixed', title: 'Too few trades to compare', text: `None of the ${tried} settings made ${FEWEST_TRADES} trades in the searched part. Test a longer period or shorter candles.`, isAdvised: false };
  if (!unseen) {
    return searched.best.totalR > 0
      ? { tone: 'good', title: 'Your own settings are already the best', text: `I tried ${tried} settings, and no others did better once the settings next to them count too.`, isAdvised: false }
      : { tone: 'bad', title: 'No settings made money', text: `I tried ${tried} settings, and the best of them still lost. Other numbers won’t fix this strategy, so change its rules.`, isAdvised: false };
  }
  const { own, best } = unseen;
  if (best.trades < FEWEST_UNSEEN) return { tone: 'mixed', title: 'Better, but not checked', text: `They made only ${best.trades} ${best.trades === 1 ? 'trade' : 'trades'} on the unseen prices, which is too few to tell. Test a longer period.`, isAdvised: false };
  if (best.totalR <= 0) return { tone: 'bad', title: 'That was luck', text: 'The best settings made money on the prices I searched and lost on the ones I kept apart. Don’t trade them.', isAdvised: false };
  if (best.totalR <= own.totalR) return { tone: 'mixed', title: 'Keep your own settings', text: 'The best settings made money on the unseen prices too, but your own did at least as well there.', isAdvised: false };
  if (best.sure < SURE_ENOUGH) {
    return { tone: 'mixed', title: 'Better, but it could be luck', text: `They beat your own settings on the unseen prices, but +${best.totalR.toFixed(1)}R over ${best.trades} trades is too little to rely on.`, isAdvised: false };
  }
  return {
    tone: best.trades < 30 ? 'mixed' : 'good', title: best.trades < 30 ? 'Better so far, on few trades' : 'They held up', isAdvised: true,
    text: `They also beat your own settings on prices that the search never saw, over ${best.trades} trades. Practise them on demo before you risk money.`,
  };
};
