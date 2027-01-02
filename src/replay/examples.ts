import { saveSetting } from '../storage';
import type { Trail } from '../types';
import { mirrorRule, PERCENTAGES } from './describe';
import { piecesOf } from './drawn';
import { averageRange, Candle, Direction, Exit, Position, rMultiple } from './engine';
import { ActiveIndicator, findIndicator, findRecipe } from './indicators';
import { findMarket } from './markets';
import {
  addExtras, addPart, calculateRecipe, findSignals, eventsOf, isPattern, keepRules, linesOf, needsRight, outputsOf, partEntry, Part, Recipe, Ref, refName, Rule, ruleText, setsOf, Side, tidy, truthOf,
} from './recipe';
import { isOpenAt, pipOf, StrategySetup } from './strategy';
import { TRAIL_SIZES, trailText } from './trails';

/** How many trades it takes before they are compared with the rules. */
export const EXAMPLES_NEEDED = 3;
/** Nobody clicks on the very candle, so a cross also counts on the two candles before the entry. */
const LATE = 2;

/** A trade that the user made on the replay chart to show how they trade. */
export interface Example {
  id: string;
  marketId: string;
  timeframeId: string;
  /** As it was in the end. `openedAt` is when the candle of the entry closed. */
  position: Position;
  exit: Exit;
  /** Where the user put the stop by hand, and the price at that moment */
  moves: { stop: number; price: number }[];
  /** What was on the chart at the entry */
  indicators: Pick<ActiveIndicator, 'id' | 'inputs'>[];
  /** Prices at which drawn lines stood at the entry */
  lines: number[];
}

export const EXAMPLES_SETTING = 'strategy_examples';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Saved examples can come from a backup made by another version of the app. */
export const readExamples = (): Example[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(EXAMPLES_SETTING) ?? '[]');
    return (Array.isArray(saved) ? saved as Partial<Example>[] : [])
      .filter(e => e && typeof e.id === 'string' && typeof e.marketId === 'string' && typeof e.timeframeId === 'string' && e.position && e.exit
        && [e.position.entry, e.position.initialStop, e.position.stop, e.position.openedAt, e.exit.price, e.exit.time].every(isNumber))
      .map(e => ({ ...e, moves: e.moves ?? [], lines: e.lines ?? [], indicators: (e.indicators ?? []).map(i => ({ id: i.id, inputs: i.inputs ?? {} })) }) as Example);
  } catch (e) {
    console.error('Could not read the example trades', e);
    return [];
  }
};
export const saveExamples = (examples: Example[]) => saveSetting(EXAMPLES_SETTING, JSON.stringify(examples));

/** The prices of drawn lines at a moment: flat ones, sloping ones that reach it, and the edges of boxes. */
export const linesAt = (drawings: { kind: string; points: { time: unknown; price: number }[] }[], time: number): number[] => drawings.flatMap(({ kind, points }) => {
  const [a, b] = points;
  if (!a) return [];
  if (kind.startsWith('horizontal') || kind === 'cross-line') return [a.price];
  if (!b) return [];
  if (kind === 'rectangle') return [a.price, b.price];
  if (!['trend-line', 'ray', 'info-line', 'extended-line', 'trend-angle'].includes(kind) || Number(a.time) === Number(b.time)) return [];
  const isAfter = time > Math.max(Number(a.time), Number(b.time));
  // A trend line that ended long ago says nothing about now, but one drawn up to a few candles back does
  if (isAfter && !/ray|extended/.test(kind) && time - Math.max(Number(a.time), Number(b.time)) > Math.abs(Number(b.time) - Number(a.time)) / 2) return [];
  return [a.price + ((b.price - a.price) * (time - Number(a.time))) / (Number(b.time) - Number(a.time))];
});

export interface RuleCheck { side: Side; rule: Rule; index: number; text: string; hits: number; of: number }
export interface Suggestion {
  /** The rule for each side that it would be added to */
  rules: Partial<Record<Side, Rule>>;
  text: string;
  /** The share of all candles on which it is true, which says how much it means that it was true each time */
  usual: number;
  /** An indicator on the chart that no rule uses yet */
  isUnused: boolean;
}
export interface SettingCheck { name: string; shown: string; written: string; isSame: boolean; change: Partial<StrategySetup> | null; note?: string }
export interface Comparison {
  /** The tested indicator with everything else that was on the chart, which the suggested rules refer to */
  recipe: Recipe;
  count: number;
  rules: RuleCheck[];
  /** How many of the trades the written rules would have opened too */
  taken: number;
  entries: Suggestion[];
  exits: Suggestion[];
  settings: SettingCheck[];
  notes: string[];
}

const settingsOf = (part: Pick<Part, 'indicator' | 'inputs'>) => JSON.stringify(Object.entries({ ...findIndicator(part.indicator)?.defaultInputs, ...part.inputs }).sort());
const isSamePart = (a: Part, b: Part) => a.indicator === b.indicator && a.timeframe === b.timeframe && Math.max(1, a.smooth) === Math.max(1, b.smooth) && a.isFitted === b.isFitted && settingsOf(a) === settingsOf(b);

const PATTERNS = [['engulfing-bullish', 'engulfing-bearish'], ['hammer', 'shooting-star']];

/** Puts what was on the chart beside what the rules already use. */
const joinCharts = (recipe: Recipe, examples: Example[], own: Recipe[]) => {
  let joined = recipe;
  const shown = new Set<string>();
  const unread = new Set<string>();
  const put = (part: Part) => {
    let known = joined.parts.find(p => isSamePart(p, part));
    if (!known) {
      const { key: _key, styles: _styles, ...rest } = part;
      joined = addPart(joined, part.indicator, rest);
      known = joined.parts[joined.parts.length - 1];
    }
    return known.key;
  };
  examples.forEach(e => e.indicators.forEach(({ id, inputs }) => {
    const made = findRecipe(id, own);
    if (made) made.parts.forEach(p => shown.add(put(p)));
    else if (outputsOf(id).length > 0) shown.add(put({ key: '', indicator: id, inputs, timeframe: 0, smooth: 0, isFitted: false, styles: {} }));
    else unread.add(findIndicator(id)?.name ?? 'An indicator that was deleted');
  }));
  PATTERNS.flat().filter(id => outputsOf(id).length > 0).forEach(indicator => put({ key: '', indicator, inputs: {}, timeframe: 0, smooth: 0, isFitted: false, styles: {} }));
  return { joined, shown, unread: [...unread] };
};

const mirrored = (recipe: Recipe, rule: Rule): Rule => mirrorRule(recipe, rule, (id, timeframe) => recipe.parts.find(p => p.indicator === id && p.timeframe === timeframe)?.key ?? 'none');

/** Everything that could be a reason to buy, from the indicators on the chart and from price itself. */
const ideasFor = (recipe: Recipe): Rule[] => {
  const ideas: Rule[] = [];
  const both = (left: Ref, right: Ref | number) => ideas.push(...(['above', 'below', 'crosses-above', 'crosses-below'] as const).map(test => ({ left, test, right })));
  const lines = recipe.parts.filter(p => !isPattern(p)).map(p => ({ part: p, isOnPrice: partEntry(p).overlay && !p.isFitted, refs: linesOf(p.indicator).map(o => `${p.key}:${o.id}`) }));
  lines.forEach(({ part, isOnPrice, refs }, i) => {
    refs.slice(0, 4).forEach(ref => { ideas.push({ left: ref, test: 'rising', right: 0 }, { left: ref, test: 'falling', right: 0 }); if (isOnPrice) both('close', ref); });
    if (isOnPrice) lines.slice(i + 1).filter(l => l.isOnPrice).forEach(other => both(refs[0], other.refs[0]));
    else {
      if (refs[1]) both(refs[0], refs[1]);
      if (part.isFitted || PERCENTAGES.test(part.indicator)) [30, 40, 50, 60, 70].forEach(level => both(refs[0], level));
      else if (part.indicator === 'williams-r') [-80, -50, -20].forEach(level => both(refs[0], level));
      else if (part.indicator === 'cci') [-100, 0, 100].forEach(level => both(refs[0], level));
      else if (part.indicator === 'adx') [20, 25].forEach(level => ideas.push({ left: refs[0], test: 'above', right: level }));
      else if (/macd|momentum|roc|ao|awesome/.test(part.indicator)) both(refs[0], 0);
    }
  });
  recipe.parts.forEach(p => eventsOf(p.indicator).forEach(o => ideas.push({ left: `${p.key}:${o.id}`, test: 'appears', right: 0 })));
  ['highest@1', 'highest@10', 'highest@20', 'highest@50', 'dayhigh'].forEach(right => ideas.push({ left: 'close', test: 'crosses-above', right }));
  ['lowest@10', 'lowest@20', 'lowest@50', 'daylow'].forEach(right => ideas.push({ left: 'low', test: 'below', right }));
  ideas.push({ left: 'volume', test: 'above', right: 'volavg@20' }, { left: 'gap-up', test: 'appears', right: 0 });
  return ideas;
};
const isEventRule = ({ test }: Rule) => test === 'appears' || test === 'crosses-above' || test === 'crosses-below';
/** What a rule is about, so that only one of "above 30", "above 40" and "crosses above 50" is suggested */
const aboutOf = ({ left, test, right }: Rule) => (test === 'rising' || test === 'falling' ? `${left} way` : [left, typeof right === 'number' ? 'level' : right.replace(/@.*/, '')].sort().join(' '));

const middle = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); return sorted.length === 0 ? 0 : (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2; };
const neat = (value: number) => (value >= 10 ? Math.round(value) : value >= 1 ? Math.round(value * 10) / 10 : Number(value.toPrecision(2)));
/** How far values lie apart, as a share of their size */
const spread = (values: number[]) => { const m = middle(values); return m === 0 ? Infinity : Math.max(...values.map(v => Math.abs(v - m))) / Math.abs(m); };
const outOf = (n: number, of: number) => `${n} of ${of}`;

interface Placed { example: Example; candles: Candle[]; values: Record<Ref, number[]>; at: number; out: number }

/**
 * Compares example trades with the written rules: which rules were true, what else was true each time, and whether the
 * stop, the target and the trailing were as written. Only looks at candles that had closed at the entry.
 */
export const compareExamples = async (
  examples: Example[], written: Recipe, setup: StrategySetup, own: Recipe[], pricesOf: (example: Example) => Promise<{ candles: Candle[]; seconds: number }>, load: Parameters<typeof calculateRecipe>[4], drawingsOf: (marketId: string) => unknown[] = () => [],
): Promise<Comparison> => {
  const { joined, shown, unread } = joinCharts(written, examples, own);
  const ideas = ideasFor(joined);
  const all = [...ideas, ...ideas.map(r => mirrored(joined, r))];
  const placed: Placed[] = [];
  const notes: string[] = [];
  for (const example of examples) {
    const { candles, seconds } = await pricesOf(example);
    const at = candles.findIndex(c => c.time + seconds === example.position.openedAt);
    if (at < 60) continue;
    const drawn = piecesOf(drawingsOf(example.marketId), candles, seconds, setup.isDrawnAlways);
    const { values } = await calculateRecipe(joined, candles, seconds, { timeframe: seconds >= 86400 ? '1D' : String(seconds / 60), timezone: 'Etc/UTC', session: '24x7', lastBarConfirmed: true }, load, drawn);
    addExtras(values, candles, [...all, ...written.signals.buy, ...written.signals.sell, ...setup.exits.buy, ...setup.exits.sell].flatMap(r => [r.left, r.right]), drawn);
    placed.push({ example, candles, values, at, out: Math.max(at, candles.filter(c => c.time + seconds <= example.exit.time).length - 1) });
  }
  if (placed.length < examples.length) notes.push(`${examples.length - placed.length} of your trades could not be looked up again, so ${examples.length - placed.length === 1 ? 'it is' : 'they are'} left out.`);
  const count = placed.length;
  const sideOf = (direction: Direction): Side => (direction === 'long' ? 'buy' : 'sell');
  const near = (truth: boolean[], at: number, rule: Rule) => { for (let i = at; i >= Math.max(0, at - (isEventRule(rule) ? LATE : 0)); i--) if (truth[i]) return true; return false; };

  // The written rules
  const rules = (['buy', 'sell'] as const).flatMap(side => {
    const ofSide = placed.filter(p => sideOf(p.example.position.direction) === side);
    return ofSide.length === 0 ? [] : written.signals[side].map((rule, index): RuleCheck => ({
      side, rule, index, text: ruleText(joined, rule), of: ofSide.length, hits: ofSide.filter(p => near(truthOf(rule, p.values, p.candles.length), p.at, rule)).length,
    }));
  });
  const taken = placed.filter(({ example, values, candles, at }) => {
    const side = sideOf(example.position.direction);
    if ((setup.side !== 'both' && setup.side !== side) || !isOpenAt(setup, example.position.openedAt)) return false;
    return findSignals(written.signals[side], values, candles.length).some(i => i <= at && i >= at - LATE);
  }).length;

  // What was true each time
  const usedBy = (list: Rule[]) => new Set(list.flatMap(r => [r.left, r.right]).filter((r): r is string => typeof r === 'string').map(r => r.split(':')[0]));
  const suggest = (trades: Placed[], isExit: boolean, known: Rule[], most: number): Suggestion[] => {
    if (trades.length < (isExit ? 2 : EXAMPLES_NEEDED)) return [];
    const used = usedBy(known);
    const about = new Set(known.flatMap(r => [aboutOf(r), aboutOf(mirrored(joined, r))]));
    const found = all.flatMap((idea): (Suggestion & { about: string; key: string })[] => {
      if (about.has(aboutOf(idea))) return [];
      let usual = 0;
      for (const { example, values, candles, at, out } of trades) {
        const isLong = example.position.direction === 'long';
        const rule = isLong ? idea : mirrored(joined, idea);
        const truth = truthOf(rule, values, candles.length);
        if (!near(truth, isExit ? out : at, rule)) return [];
        let seen = 0;
        for (let i = 50; i < candles.length; i++) if (near(truth, i, rule)) seen++;
        usual += seen / (candles.length - 50) / trades.length;
      }
      const isUnused = [idea.left, idea.right].some(r => typeof r === 'string' && shown.has(r.split(':')[0]) && !used.has(r.split(':')[0]));
      if (usual > (isUnused && !isExit ? 0.75 : 0.3)) return [];
      // An entry a candle or two after the cross only fits the rule when it may be that old
      const late = isEventRule(idea) && trades.some(({ example, values, candles, at, out }) => !truthOf(example.position.direction === 'long' ? idea : mirrored(joined, idea), values, candles.length)[isExit ? out : at]);
      const rule: Rule = late ? { ...idea, within: LATE } : idea;
      const sides = { buy: rule, sell: mirrored(joined, rule) };
      const wants = (side: Side) => trades.some(t => sideOf(t.example.position.direction) === side) || (!isExit && written.signals[side].length > 0);
      const first: Side = wants('buy') ? 'buy' : 'sell';
      return [{ rules: Object.fromEntries((['buy', 'sell'] as const).filter(wants).map(s => [s, sides[s]])), text: ruleText(joined, sides[first]), usual, isUnused, about: aboutOf(idea), key: JSON.stringify(rule) }];
    }).sort((a, b) => a.usual - b.usual);
    const kept: typeof found = [];
    found.forEach(s => { if (kept.length < most && !kept.some(k => k.about === s.about)) kept.push(s); });
    return kept.map(({ about: _about, key: _key, ...s }) => s);
  };
  const entries = suggest(placed, false, [...written.signals.buy, ...written.signals.sell], 5);
  const byHand = placed.filter(p => p.example.exit.reason === 'manual');
  const exits = suggest(byHand, true, [...setup.exits.buy, ...setup.exits.sell], 3);

  const settings = count === 0 ? [] : [stopCheck(placed, setup, joined, shown), ...exitChecks(placed, setup)];

  // Drawings, which a test cannot see
  const drawn = placed.filter(({ example, candles, at }) => { const reach = averageRange(candles.slice(0, at + 1)); return example.lines.some(l => Math.abs(l - example.position.entry) < reach || (l >= candles[at].low && l <= candles[at].high)); });
  if (drawn.length > 0) {
    const levels = [['highest@20', 'the highest high of the last 20 candles'], ['lowest@20', 'the lowest low of the last 20 candles'], ['dayhigh', 'yesterday’s high'], ['daylow', 'yesterday’s low']] as const;
    placed.forEach(p => addExtras(p.values, p.candles, levels.map(l => l[0])));
    const like = levels.find(([ref]) => drawn.every(({ example, values, candles, at }) => example.lines.some(l => Math.abs(l - values[ref][at]) < averageRange(candles.slice(0, at + 1)) * 0.75)));
    notes.push(`You entered near a line you drew in ${outOf(drawn.length, count)} trades. A rule can use those, such as “buy when price bounces from my drawings”${like ? `. They were also at about ${like[1]}` : ''}.`);
  }
  if (unread.length > 0) notes.push(`On your chart, but not usable in a rule: ${unread.join(', ')}.`);
  const away = placed.filter(p => !isOpenAt(setup, p.example.position.openedAt)).length;
  if (away > 0) notes.push(`${outOf(away, count)} trades were opened outside the days and hours you set.`);
  return { recipe: joined, count, rules, taken, entries, exits, settings, notes };
};

/** Finds the way of placing a stop that fits all trades best. */
const stopCheck = (placed: Placed[], setup: StrategySetup, recipe: Recipe, shown: Set<string>): SettingCheck => {
  const risks = placed.map(({ example: { marketId, position }, candles, at }) => {
    const distance = Math.abs(position.entry - position.initialStop);
    return { distance, range: averageRange(candles.slice(0, at + 1)), entry: position.entry, pip: pipOf(findMarket(marketId)) };
  });
  const text = (kind: StrategySetup['stopKind'], size: number, ref: Ref | null) => (kind === 'swing' ? (size === 1 ? 'Beyond the entry candle' : `Beyond the last ${size} candles`) : kind === 'line' ? `On ${ref ? refName(recipe, ref) : 'a line'}`
    : kind === 'percent' ? `${size}% away` : kind === 'pips' ? `${size} pips away` : `${size} average candles away`);
  const written = text(setup.stopKind, setup.stopSize, setup.stopRef);
  /** The furthest that a level was from the real stops, in average candles. A stop goes at or a little beyond its level. */
  const missOf = (level: (p: Placed) => number) => Math.max(...placed.map((p, i) => { const d = Math.abs(level(p) - p.example.position.initialStop) / risks[i].range; return Number.isFinite(d) ? d : Infinity; }));
  const isLong = (p: Placed) => p.example.position.direction === 'long';
  const levels = [
    ...[1, 2, 3, 5, 10, 20, 30, 50].map(size => ({ kind: 'swing' as const, size, ref: null, miss: missOf(p => { const recent = p.candles.slice(Math.max(0, p.at + 1 - size), p.at + 1); return isLong(p) ? Math.min(...recent.map(c => c.low)) : Math.max(...recent.map(c => c.high)); }) })),
    ...recipe.parts.filter(p => shown.has(p.key) && partEntry(p).overlay && !p.isFitted && !isPattern(p)).flatMap(p => linesOf(p.indicator).map(o => `${p.key}:${o.id}`))
      .map(ref => ({ kind: 'line' as const, size: setup.stopSize, ref, miss: missOf(p => p.values[ref]?.[p.at] ?? NaN) })),
  ];
  const level = levels.reduce((best, l) => (l.miss < best.miss - 0.02 ? l : best));
  const distances = ([['range', risks.map(r => r.distance / r.range)], ['percent', risks.map(r => (r.distance / r.entry) * 100)], ['pips', risks.map(r => r.distance / r.pip)]] as const)
    .map(([kind, sizes]) => ({ kind, size: neat(middle([...sizes])), apart: spread([...sizes]) })).reduce((best, d) => (d.apart < best.apart - 0.02 ? d : best));
  const same = (kind: StrategySetup['stopKind'], size: number, ref: Ref | null) => setup.stopKind === kind && (kind === 'line' ? setup.stopRef === ref : Math.abs(setup.stopSize - size) <= size * 0.2);
  const isLevel = level.miss < 0.5 && !(distances.apart < 0.1);
  const [kind, size, ref] = isLevel ? [level.kind, level.size, level.ref] : [distances.kind, distances.size, null];
  // What was written can fit as well as the best guess does
  const writtenFits = (setup.stopKind === 'swing' && levels.some(l => l.kind === 'swing' && l.size === setup.stopSize && l.miss < 0.5)) || (setup.stopKind === 'line' && levels.some(l => l.kind === 'line' && l.ref === setup.stopRef && l.miss < 0.5));
  const isSame = writtenFits || same(kind, size, ref);
  return {
    name: 'Stop loss', shown: isSame ? written : text(kind, size, ref), written, isSame, change: isSame ? null : { stopKind: kind, ...(kind === 'line' ? {} : { stopSize: size }), stopRef: ref },
    note: !isSame && !isLevel && distances.apart > 0.35 ? 'Your stops were quite different in size, so this is the middle.' : undefined,
  };
};

const wayName = (trail: Omit<Trail, 'seconds'>) => `S${trailText(trail).slice(1)}`;

/** Target, trailing and break even: what most of the trades did. */
const exitChecks = (placed: Placed[], setup: StrategySetup): SettingCheck[] => {
  const of = placed.length;
  const trades = placed.map(p => p.example);
  const riskOf = ({ entry, initialStop }: Position) => Math.abs(entry - initialStop) || 1;
  const targets = trades.filter(t => t.position.target !== null).map(t => rMultiple(t.position, t.position.target!));
  const hasTarget = targets.length * 2 > of;
  const target = neat(middle(targets));
  const isR = setup.targetKind === 'R';
  const targetText = (size: number | null, kind = 'R') => (size === null ? 'None' : `${size}${kind === 'percent' ? '%' : kind === 'pips' ? ' pips' : 'R'}`);
  const sameTarget = hasTarget ? setup.targetR !== null && isR && Math.abs(setup.targetR - target) <= target * 0.15 : setup.targetR === null;

  const isEven = ({ position }: Example, stop: number) => Math.abs(stop - position.entry) < riskOf(position) * 0.12;
  const trails: number[] = [];
  const evens: number[] = [];
  let movedByHand = 0;
  trades.forEach(t => {
    if (t.position.breakEvenR) evens.push(t.position.breakEvenR);
    if (t.position.trail) return;
    if (t.position.trailR !== null) { trails.push(t.position.trailR); return; }
    // Stops that were brought closer by hand. One move to the entry is a break even, more of them are a trailing stop.
    const closer = t.moves.filter(m => (m.stop - t.position.initialStop) * (t.position.direction === 'long' ? 1 : -1) > 0);
    const even = closer.find(m => isEven(t, m.stop));
    if (even) evens.push(Math.abs(rMultiple(t.position, even.price)));
    const others = closer.filter(m => m !== even && !isEven(t, m.stop));
    if (others.length > 0) { movedByHand++; trails.push(middle(others.map(m => Math.abs(m.price - m.stop) / riskOf(t.position)))); }
  });
  // The other kinds count as one when most trades used the same
  const ways = trades.flatMap(t => (t.position.trail ? [t.position.trail] : []));
  const way = ways.find(w => ways.filter(o => o.kind === w.kind).length * 2 > of);
  const alike = ways.filter(w => w.kind === way?.kind);
  const shownTrail = way ? { kind: way.kind, size: (n => (TRAIL_SIZES[way.kind].isWhole ? Math.round(n) : neat(n)))(middle(alike.map(w => w.size))) } : null;
  const isTrailing = trails.length * 2 > of;
  const trail = Math.max(0.05, neat(middle(trails)));
  const sameTrail = shownTrail ? setup.trail?.kind === shownTrail.kind && Math.abs(setup.trail.size - shownTrail.size) <= shownTrail.size * 0.2 : setup.trail || setup.isStopToSignals ? false : isTrailing ? setup.trailR !== null && Math.abs(setup.trailR - trail) <= trail * 0.2 : setup.trailR === null;
  const isEvening = evens.length * 2 > of;
  const even = Math.max(0.05, neat(middle(evens)));
  const sameEven = isEvening ? setup.breakEvenR !== null && Math.abs(setup.breakEvenR - even) <= even * 0.25 : setup.breakEvenR === null;
  const often = (n: number) => (n > 0 && n < of ? `In ${outOf(n, of)} trades.` : undefined);
  const byHand = trades.filter(t => t.exit.reason === 'manual').length;
  return [
    { name: 'Take profit', shown: hasTarget ? targetText(target) : 'None', written: targetText(setup.targetR, setup.targetKind), isSame: sameTarget, change: sameTarget ? null : hasTarget ? { targetR: target, targetKind: 'R' } : { targetR: null }, note: often(targets.length) },
    {
      name: 'Trailing stop', shown: shownTrail ? wayName(shownTrail) : isTrailing ? `${trail}R behind` : 'No', written: setup.isStopToSignals ? 'To each new signal' : setup.trail ? wayName(setup.trail) : setup.trailR === null ? 'No' : `${setup.trailR}R behind`, isSame: sameTrail,
      change: sameTrail ? null : shownTrail ? { trailR: null, trail: shownTrail, isStopToSignals: false } : { trailR: isTrailing ? trail : null, trail: null, isStopToSignals: false },
      note: movedByHand > 0 ? `You moved the stop by hand in ${outOf(movedByHand, of)} trades. The test moves it on every candle.` : often(shownTrail ? alike.length : trails.length),
    },
    ...(isEvening || setup.breakEvenR !== null ? [{ name: 'Break even', shown: isEvening ? `At ${even}R` : 'No', written: setup.breakEvenR === null ? 'No' : `At ${setup.breakEvenR}R`, isSame: sameEven, change: sameEven ? null : { breakEvenR: isEvening ? even : null }, note: often(evens.length) }] : []),
    ...(byHand > 0 ? [{
      name: 'Closed by hand', shown: `${outOf(byHand, of)} trades`, written: setup.exits.buy.length + setup.exits.sell.length + (setup.maxCandles ?? 0) > 0 || setup.exitsOnOpposite ? 'By a rule' : 'Never', isSame: false, change: null,
      note: 'A test needs a rule for that. Add one under Closing rules, or use a suggestion below.',
    }] : []),
  ];
};

/** Adds a suggested rule to every set of rules, as it held for every trade. */
const withRule = (rules: Rule[], added: Rule | undefined): Rule[] => (!added ? rules : rules.length === 0 ? [added] : setsOf(rules).flatMap(set => [...set, added]));

/** Keeps the parts that are used, and drops the others that only came along for the comparison. */
const lean = (joined: Recipe, written: Recipe, signals: Recipe['signals'], exits: Recipe['signals']): Recipe => {
  const used = new Set([...signals.buy, ...signals.sell, ...exits.buy, ...exits.sell].flatMap(r => [r.left, ...(needsRight(r.test) ? [r.right] : [])]).map(r => String(r).split(':')[0]));
  return tidy({ ...joined, signals, parts: joined.parts.filter(p => used.has(p.key) || written.parts.some(w => w.key === p.key)) });
};

/** The strategy with a suggestion taken over. `null` rules mean that only the settings change. */
export const applySuggestion = (comparison: Comparison, written: Recipe, exits: Recipe['signals'], { rules }: Suggestion, isExit: boolean) => {
  const add = (list: Recipe['signals']): Recipe['signals'] => ({ buy: withRule(list.buy, rules.buy), sell: withRule(list.sell, rules.sell) });
  // Any one of the closing rules closes a trade
  const addExit = (list: Rule[], added: Rule | undefined): Rule[] => (!added ? list : [...list, list.length > 0 ? { ...added, or: true } : added]);
  const next = isExit ? { signals: written.signals, exits: { buy: addExit(exits.buy, rules.buy), sell: addExit(exits.sell, rules.sell) } } : { signals: add(written.signals), exits };
  return { recipe: lean(comparison.recipe, written, next.signals, next.exits), exits: next.exits };
};

/** The strategy without a rule that the trades did not follow. */
export const withoutRule = (written: Recipe, { side, index }: RuleCheck): Recipe['signals'] => ({ ...written.signals, [side]: keepRules(written.signals[side], (_, i) => i !== index) });

/** Whether a line belongs to a stop that came with the comparison, so its indicator has to come along. */
export const withStopLine = (comparison: Comparison, written: Recipe, ref: Ref): Recipe => {
  const part = comparison.recipe.parts.find(p => ref.startsWith(`${p.key}:`));
  return !part || written.parts.some(p => p.key === part.key) ? written : { ...written, parts: [...written.parts, part] };
};
