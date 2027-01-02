import type { Bar, IndicatorResult, PlotConfig } from 'oakscriptjs';
import type { RenderableIndicator } from 'lightweight-charts-indicators/render';
import { drawnName, drawnValues, isDrawn, mirrorDrawn, Piece, piecesOf, usesDrawn } from './drawn';
import { Candle, groupCandles } from './engine';
import { foundName, foundValues, impulseFrom, innerOf, isFound, isFoundPrice, isHappening, isLasting, mirrorFound } from './found';
import { INDICATORS, IndicatorEntry } from './catalogue';
import { sizeLabel } from './markets';
import type { OpenEvent } from './open';
import { cleanCode, codeEntry, codeId, isCodeId, PartCode } from '../code/part';
import type { CodeLook } from '../code/calculate';

export { impulseFrom };

/**
 * An indicator the user made: existing indicators as parts, lines worked out from two others, colour between
 * lines, and rules for buy and sell signals. A value is named by its ref: "close" for the price, or "partKey:plotId".
 */
export type Ref = string;

export interface Part {
  key: string;
  indicator: string;
  inputs: Record<string, unknown>;
  /** Seconds of the candles it is worked out on. 0 is the chart's own timeframe. */
  timeframe: number;
  /** Averages the lines over this many candles. 0 or 1 is off. */
  smooth: number;
  /** Stretches the lines to run from 0 to 100, so that different indicators can share a scale */
  isFitted: boolean;
  styles: Record<string, { color?: string; isHidden?: boolean }>;
  /** Code that the user wrote or pasted, which is this part instead of an indicator of the list */
  code?: PartCode;
}

export type MixKind = 'average' | 'difference' | 'ratio' | 'highest' | 'lowest';
export interface Mix { key: string; left: Ref; right: Ref; kind: MixKind; color: string; isHidden?: boolean }
export interface Band { left: Ref; right: Ref; up: string; down: string }
export type Test = 'crosses-above' | 'crosses-below' | 'above' | 'below' | 'rising' | 'falling' | 'appears';
export interface Rule {
  left: Ref;
  test: Test;
  right: Ref | number;
  /** Starts another set of rules: a signal needs all rules of one set, whichever comes true first */
  or?: boolean;
  /** Also counts when it was true on one of this many candles before */
  within?: number;
  /** Stays true from when it happened until price crosses back or the rules have given a signal: "wait for the first green candle" */
  waits?: boolean;
}
export type Side = 'buy' | 'sell';

export interface Recipe {
  id: string;
  name: string;
  parts: Part[];
  mixes: Mix[];
  bands: Band[];
  signals: Record<Side, Rule[]>;
}

export const UP = '#22c55e';
export const DOWN = '#ef4444';
export const LINE_COLORS = ['#3b82f6', '#f59e0b', '#a855f7', '#14b8a6', '#ec4899', '#84cc16', '#f97316', '#06b6d4'];
export const PRICES: Record<string, string> = { close: 'Price', open: 'Open', high: 'High', low: 'Low', volume: 'Volume' };
export const MIXES: Record<MixKind, string> = { average: 'Average of', difference: 'Difference between', ratio: 'Ratio of', highest: 'Higher of', lowest: 'Lower of' };
export const TESTS: Record<Exclude<Test, 'appears'>, string> = {
  'crosses-above': 'crosses above', 'crosses-below': 'crosses below', above: 'is above', below: 'is below', rising: 'is rising', falling: 'is falling',
};
export const needsRight = (test: Test) => test !== 'rising' && test !== 'falling' && test !== 'appears';

/** Lines that use later candles, are off by default, or belong to a calendar rather than to each candle. */
const UNUSABLE = [
  'ichimoku:plot2', 'rsi-divergence-indicator:plot1', 'rsi-divergence-indicator:plot2', 'rsi-divergence-indicator:plot3', 'rsi-divergence-indicator:plot4',
  'sma:plot1', 'sma:plot2', 'sma:plot3', 'ema:plot1', 'ema:plot2', 'ema:plot3', 'cci:plot2', 'cci:plot3', 'obv:plot1', 'obv:plot2', 'obv:plot3',
  'rsi:plot2', 'rsi:plot3', 'rsi:plot4', 'rsi:plot5', 'rci:plot2', 'rci:plot3', 'rvol:plot2', 'rvol:plot3', 'ma-cross:plot2',
  'seasonality:plot0', 'seasonality:plot1', 'seasonality:plot2', 'seasonality:plot3', 'visible-average-price:plot0',
];
/** Moving an indicator sideways would let it see later candles. */
export const isHiddenInput = (id: string) => /offset/i.test(id);

export interface Output {
  id: string;
  title: string;
  color: string;
  style?: PlotConfig['style'];
  /** Happens on a candle, such as a signal, instead of having a value on each */
  isEvent?: boolean;
  /** Not drawn unless asked to */
  isHidden?: boolean;
  mirror?: string;
}

const listOutputs = (entry: IndicatorEntry): Output[] => {
  if (entry.id === 'all-patterns') return [];
  if (entry.group === 'candlestick') return [{ id: 'pattern', title: entry.name, color: UP, isEvent: true }];
  // Drawn as two lines that take turns
  if (entry.id === 'supertrend') return [{ id: 'line', title: 'Supertrend', color: LINE_COLORS[0] }];
  if (entry.events || entry.lines || entry.group === 'custom') {
    const shown = entry.lines ? entry.lines.map(id => entry.plotConfig.find(p => p.id === id)!) : entry.plotConfig;
    return [
      ...shown.map((p): Output => ({ id: p.id, title: p.title, color: p.color, style: p.style, isHidden: p.display === 'none', mirror: (p as { mirror?: string }).mirror })),
      ...(entry.events ?? []).map(({ id, title }): Output => {
        const other = /-up$/.test(id) ? id.replace(/up$/, 'down') : id.replace(/down$/, 'up');
        return { id, title, color: /-down$/.test(id) ? DOWN : UP, isEvent: true, mirror: other !== id && entry.events!.some(e => e.id === other) ? other : undefined };
      }),
    ];
  }
  return entry.plotConfig
    .filter(p => p.title && p.display !== 'none' && p.color !== 'transparent' && typeof p.visible !== 'string' && !UNUSABLE.includes(`${entry.id}:${p.id}`))
    .map(p => ({ id: p.id, title: p.title, color: p.color, style: p.style }));
};

const outputsById = new Map(INDICATORS.map(i => [i.id, listOutputs(i)]));
const entries = new Map(INDICATORS.map(i => [i.id, i]));
export const outputsOf = (indicator: string): Output[] => outputsById.get(indicator) ?? [];
/** Makes code known as an indicator, under the id that is returned. The same code always has the same one. */
export const registerCode = (code: PartCode): string => {
  const id = codeId(code);
  if (!entries.has(id)) { const entry = codeEntry(code); entries.set(id, entry); outputsById.set(id, listOutputs(entry)); }
  return id;
};
/** Those with a value on each candle */
export const linesOf = (indicator: string): Output[] => outputsOf(indicator).filter(o => !o.isEvent);
export const eventsOf = (indicator: string): Output[] => outputsOf(indicator).filter(o => o.isEvent);
/** The indicators that can be used as a part. */
export const PART_INDICATORS = INDICATORS.filter(i => outputsOf(i.id).length > 0);
export const partEntry = (part: Part) => entries.get(part.indicator)!;
/** Whether a line of a part is left out of the drawing */
export const isHiddenLine = (part: Part, output: Output): boolean => part.styles[output.id]?.isHidden ?? output.isHidden ?? false;
/** Only says when something happens, and has no line to draw */
export const isPattern = (part: Part) => linesOf(part.indicator).length === 0;

const freeKey = (recipe: Pick<Recipe, 'parts' | 'mixes'>) => {
  const used = new Set([...recipe.parts, ...recipe.mixes].map(p => p.key));
  let n = 1;
  while (used.has(`p${n}`)) n++;
  return `p${n}`;
};

export const emptyRecipe = (name = ''): Recipe => ({
  id: `my-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, name, parts: [], mixes: [], bands: [], signals: { buy: [], sell: [] },
});

/** Adds an indicator as a part. Channels also get their light fill. */
export const addPart = (recipe: Recipe, indicator: string, change: Partial<Part> = {}): Recipe => {
  const outputs = outputsOf(indicator);
  if (outputs.length === 0) return recipe;
  const key = freeKey(recipe);
  const isMovingAverage = !change.code && linesOf(indicator).length === 1 && outputs.length === 1 && entries.get(indicator)!.overlay;
  const styles = isMovingAverage ? { [outputs[0].id]: { color: LINE_COLORS[recipe.parts.length % LINE_COLORS.length] } } : {};
  const part: Part = { key, indicator, inputs: {}, timeframe: 0, smooth: 0, isFitted: false, styles, ...change };
  const upper = outputs.find(o => o.title === 'Upper');
  const lower = outputs.find(o => o.title === 'Lower');
  const fill = upper && lower && !entries.get(indicator)!.events ? [{ left: `${key}:${upper.id}`, right: `${key}:${lower.id}`, up: LINE_COLORS[0], down: LINE_COLORS[0] }] : [];
  return { ...recipe, parts: [...recipe.parts, part], bands: [...recipe.bands, ...fill] };
};

export const addMix = (recipe: Recipe, left: Ref, right: Ref): Recipe => ({
  ...recipe, mixes: [...recipe.mixes, { key: freeKey(recipe), left, right, kind: 'average', color: LINE_COLORS[(recipe.parts.length + recipe.mixes.length) % LINE_COLORS.length] }],
});

/** Every value the recipe can refer to: prices, the lines of its parts, and its mixes. */
export const refsOf = (recipe: Recipe): Ref[] => [
  ...Object.keys(PRICES),
  ...recipe.parts.flatMap(p => outputsOf(p.indicator).map(o => `${p.key}:${o.id}`)),
  ...recipe.mixes.map(m => `${m.key}:mix`),
];

/** Takes rules out without joining the set that they start to the set before it. */
export const keepRules = (rules: Rule[], isKept: (rule: Rule, index: number) => boolean): Rule[] => {
  let startsSet = false;
  const kept: Rule[] = [];
  rules.forEach((rule, i) => {
    if (rule.or) startsSet = true;
    if (!isKept(rule, i)) return;
    const { or, ...rest } = rule;
    kept.push(startsSet && kept.length > 0 ? { ...rest, or: true } : or ? rest : rule);
    startsSet = false;
  });
  return kept;
};

/** The rules as sets, of which one is enough. */
export const setsOf = (rules: Rule[]): Rule[][] => rules.reduce<Rule[][]>((sets, rule) => {
  if (rule.or || sets.length === 0) sets.push([rule]);
  else sets[sets.length - 1].push(rule);
  return sets;
}, []);

/** Drops whatever refers to something that is gone. */
export const tidy = (recipe: Recipe): Recipe => {
  const parts = recipe.parts.filter(p => outputsOf(p.indicator).length > 0);
  let mixes = recipe.mixes;
  for (;;) {
    const known = new Set(refsOf({ ...recipe, parts, mixes }));
    const kept = mixes.filter((m, i) => [m.left, m.right].every(r => known.has(r) && !mixes.slice(i).some(later => r === `${later.key}:mix`)));
    if (kept.length === mixes.length) break;
    mixes = kept;
  }
  const known = new Set(refsOf({ ...recipe, parts, mixes }));
  const isKnown = (r: Ref | number): boolean => typeof r === 'number' || known.has(r) || (isExtra(r) && (innerOf(r) === null || isKnown(innerOf(r)!)));
  const keep = (rules: Rule[]) => keepRules(rules, r => isKnown(r.left) && (!needsRight(r.test) || isKnown(r.right)));
  return {
    ...recipe, parts, mixes,
    bands: recipe.bands.filter(b => isKnown(b.left) && isKnown(b.right)),
    signals: { buy: keep(recipe.signals.buy), sell: keep(recipe.signals.sell) },
  };
};

export const removePiece = (recipe: Recipe, key: string): Recipe =>
  tidy({ ...recipe, parts: recipe.parts.filter(p => p.key !== key), mixes: recipe.mixes.filter(m => m.key !== key) });

/**
 * Values worked out from the candles alone, which rules can use without adding an indicator. A number after @ is a count of candles, and one after ~ the
 * seconds of longer candles that they are worked out on. */
const EXTRA = /^(?:(highest|lowest|volavg)@([1-9]\d{0,2})|(dayhigh|daylow|gap-up|gap-down|impulse-up|impulse-down|(?:open|high|low|close)(?=~)))(?:~(\d+))?$/;
export const sizeOfExtra = (ref: Ref): number => Number(/~(\d+)$/.exec(ref)?.[1] ?? 0);
export const isExtra = (ref: Ref): boolean => EXTRA.test(ref) || isDrawn(ref) || isFound(ref);
export const isEvent = (ref: Ref): boolean => /^(gap|impulse|drawn)-/.test(ref) || isHappening(ref);
export const EXTRAS: Ref[] = ['highest@1', 'lowest@1', 'highest@20', 'lowest@20', 'dayhigh', 'daylow', 'volavg@20', 'gap-up', 'gap-down', 'impulse-up', 'impulse-down'];

const extraName = (ref: Ref, nameOf: (ref: Ref) => string): string => {
  if (isDrawn(ref)) return drawnName(ref);
  const size = sizeOfExtra(ref);
  const isOwnSize = size > 0 && (innerOf(ref) === null || isHappening(ref)) && !/^(?:stop|goal)-of/.test(ref);
  if (isOwnSize) {
    const own = ref.replace(/~\d+$/, '');
    const name = own === 'close' ? 'Close' : own in PRICES ? PRICES[own] : extraName(own, nameOf);
    return isHappening(own) ? `${name} on the ${sizeLabel(size) ?? ''}`.trim() : `${sizeLabel(size) ?? ''} ${name.replace(/^./, c => c.toLowerCase())}`.trim();
  }
  if (isFound(ref)) return foundName(ref, nameOf);
  const [, kind, count] = EXTRA.exec(ref)!;
  if (kind === 'volavg') return `Average volume of ${count} candles`;
  if (kind) return count === '1' ? `Previous candle’s ${kind === 'highest' ? 'high' : 'low'}` : `${kind === 'highest' ? 'Highest high' : 'Lowest low'} of the last ${count} candles`;
  return { dayhigh: 'Yesterday’s high', daylow: 'Yesterday’s low', 'gap-up': 'Bullish fair value gap', 'gap-down': 'Bearish fair value gap', 'impulse-up': 'Bullish impulse move', 'impulse-down': 'Bearish impulse move' }[ref]!;
};

/** `inner` gives the values of a ref that this one is worked out from, on the same candles. */
const extraValues = (ref: Ref, candles: Candle[], inner: (ref: Ref) => number[]): number[] => {
  const size = sizeOfExtra(ref);
  if (ref in PRICES) return candles.map(c => c[ref as 'open' | 'high' | 'low' | 'close' | 'volume']);
  if (size) {
    const own = ref.replace(/~\d+$/, '');
    const seconds = candles.slice(1, 60).reduce((least, c, i) => Math.min(least, c.time - candles[i].time), Number(size));
    const longer = groupCandles(candles, Number(size));
    const closed = lastClosed(candles, seconds, longer, Number(size));
    const onLonger = (about: Ref): number[] => {
      if (isExtra(about) || about in PRICES) return extraValues(about, longer, onLonger);
      // A line of an indicator is known on each candle. What a longer one had is what was known when it closed.
      const known = inner(about);
      const line = Array<number>(longer.length).fill(NaN);
      closed.forEach((j, i) => { if (j >= 0 && (i === 0 || closed[i - 1] !== j)) line[j] = known[i]; });
      return line;
    };
    const values = extraValues(own, longer, onLonger);
    return closed.map((j, i) => (j < 0 ? NaN : isEvent(own) && !isLasting(own) && i > 0 && j === closed[i - 1] ? 0 : values[j]));
  }
  if (isFound(ref)) return foundValues(ref, candles, inner);
  const [, kind, digits] = EXTRA.exec(ref)!;
  const count = Number(digits);
  if (kind === 'volavg') return average(candles.map(c => c.volume), count);
  // The candle itself is left out, or price could never close beyond them
  if (kind) {
    return candles.map((_, i) => {
      if (i < count) return NaN;
      let edge = kind === 'highest' ? -Infinity : Infinity;
      for (let k = i - count; k < i; k++) edge = kind === 'highest' ? Math.max(edge, candles[k].high) : Math.min(edge, candles[k].low);
      return edge;
    });
  }
  if (ref === 'gap-up') return candles.map((c, i) => (i > 1 && c.low > candles[i - 2].high ? 1 : 0));
  if (ref === 'gap-down') return candles.map((c, i) => (i > 1 && c.high < candles[i - 2].low ? 1 : 0));
  if (ref === 'impulse-up' || ref === 'impulse-down') return candles.map((_, i) => (impulseFrom(candles, i, ref === 'impulse-up') === null ? 0 : 1));
  // The days of the market's clock, in UTC. A new day only knows the one before it.
  // When prices start in the middle of a day, that day says nothing.
  let day = -1;
  let [now, before] = [NaN, NaN];
  let isWhole = candles.length > 0 && candles[0].time % 86400 === 0;
  return candles.map(c => {
    const own = Math.floor(c.time / 86400);
    if (own !== day) { before = isWhole ? now : NaN; isWhole ||= day >= 0; day = own; now = NaN; }
    now = Number.isNaN(now) ? (ref === 'dayhigh' ? c.high : c.low) : ref === 'dayhigh' ? Math.max(now, c.high) : Math.min(now, c.low);
    return before;
  });
};

/** Works out the values that these rules need and that no indicator gives. Rules on drawings need those too. */
export const addExtras = (values: Record<Ref, number[]>, candles: Candle[], refs: (Ref | number | null | undefined)[], drawn: Piece[] = []) => {
  const valueOf = (ref: Ref): number[] => {
    if (!values[ref]) values[ref] = isDrawn(ref) ? drawnValues(ref, candles, drawn) : isExtra(ref) || ref in PRICES ? extraValues(ref, candles, valueOf) : candles.map(() => NaN);
    return values[ref];
  };
  refs.forEach(ref => { if (typeof ref === 'string' && isExtra(ref)) valueOf(ref); });
};

const MIRRORED: Record<Ref, Ref> = { high: 'low', low: 'high', dayhigh: 'daylow', daylow: 'dayhigh', 'gap-up': 'gap-down', 'gap-down': 'gap-up', 'impulse-up': 'impulse-down', 'impulse-down': 'impulse-up' };
const MIRRORED_LINES: Record<string, RegExp> = { Upper: /^lower$/i, Lower: /^upper$/i, 'Upper Band': /^lower band$/i, 'Lower Band': /^upper band$/i, '+DI': /^-DI$/, '-DI': /^\+DI$/, 'Long exit': /^short exit$/i, 'Short exit': /^long exit$/i, 'Stop Long': /^stop short$/i, 'Stop Short': /^stop long$/i, 'Aroon Up': /^aroon down$/i, 'Aroon Down': /^aroon up$/i, 'VI +': /^vi -$/i, 'VI -': /^vi \+$/i, 'Up Volume': /^down volume$/i, 'Down Volume': /^up volume$/i };

const splitRef = (ref: Ref) => ref.split(':') as [string, string | undefined];
export const partOf = (recipe: Recipe, ref: Ref) => recipe.parts.find(p => p.key === splitRef(ref)[0]);

/** Something that happens, rather than a value: a pattern, a signal of an indicator or a shape in the candles */
export const isSignal = (recipe: Recipe, ref: Ref): boolean => {
  if (isExtra(ref) || ref in PRICES) return isEvent(ref);
  const part = partOf(recipe, ref);
  return Boolean(part && eventsOf(part.indicator).some(o => o.id === splitRef(ref)[1]));
};

export const isOnPrice = (recipe: Recipe, ref: Ref): boolean => {
  const inner = innerOf(ref);
  if (inner !== null && !isFoundPrice(ref)) return isOnPrice(recipe, inner);
  if (ref in PRICES || isExtra(ref)) return ref !== 'volume' && !ref.startsWith('volavg') && (!isFound(ref) || isFoundPrice(ref));
  const part = partOf(recipe, ref);
  if (part?.code) return !part.isFitted && Boolean(part.code.lines.find(l => l.id === splitRef(ref)[1])?.onPrice);
  if (part) return partEntry(part).overlay && !part.isFitted;
  const mix = recipe.mixes.find(m => m.key === splitRef(ref)[0]);
  return Boolean(mix) && mix!.kind !== 'difference' && mix!.kind !== 'ratio' && isOnPrice(recipe, mix!.left) && isOnPrice(recipe, mix!.right);
};

/** The line or price that is to a sell what this one is to a buy */
export const mirrorRef = (recipe: Recipe, ref: Ref): Ref => {
  if (isDrawn(ref)) return mirrorDrawn(ref);
  if (isFound(ref)) return mirrorFound(ref, inner => mirrorRef(recipe, inner));
  const [own, size] = ref.split('~');
  if (MIRRORED[own]) return MIRRORED[own] + (size ? `~${size}` : '');
  if (/^(highest|lowest)@/.test(ref)) return ref.replace(/highest|lowest/, m => (m === 'highest' ? 'lowest' : 'highest'));
  const outputs = outputsOf(recipe.parts.find(p => ref.startsWith(`${p.key}:`))?.indicator ?? '');
  const line = outputs.find(o => ref.endsWith(`:${o.id}`));
  if (line?.mirror) return ref.replace(/:.*/, `:${line.mirror}`);
  const facing = line && MIRRORED_LINES[line.title] && outputs.find(o => MIRRORED_LINES[line.title].test(o.title));
  return facing ? ref.replace(/:.*/, `:${facing.id}`) : ref;
};

export const partName = (part: Part): string => {
  const entry = partEntry(part);
  if (entry.group === 'candlestick') return entry.name;
  if (part.code) return [sizeLabel(part.timeframe), entry.name].filter(Boolean).join(' ');
  const number = entry.inputConfig.find(i => i.type === 'int' && !isHiddenInput(i.id) && i.display !== 'none');
  const timeframe = sizeLabel(part.timeframe);
  return [timeframe, entry.shortName, number && String(part.inputs[number.id] ?? number.defval)].filter(Boolean).join(' ');
};

/** Names what happens itself, so "appears" would be one word too many */
const isSaying = (part: Part, output: Output) => Boolean(output.isEvent) && partEntry(part).group !== 'candlestick';
export const isSayingRef = (recipe: Recipe, ref: Ref): boolean => {
  const part = partOf(recipe, ref);
  const output = part && outputsOf(part.indicator).find(o => o.id === splitRef(ref)[1]);
  return Boolean(part && output && isSaying(part, output));
};

export const refName = (recipe: Recipe, ref: Ref): string => {
  if (ref in PRICES) return PRICES[ref];
  if (isExtra(ref)) return extraName(ref, inner => refName(recipe, inner));
  const part = partOf(recipe, ref);
  if (part) {
    const outputs = outputsOf(part.indicator);
    const output = outputs.find(o => o.id === splitRef(ref)[1]);
    if (output && isSaying(part, output)) return `${partName(part)}: ${/^[A-Z][a-z ]/.test(output.title) ? output.title[0].toLowerCase() + output.title.slice(1) : output.title}`;
    return outputs.length > 1 && output && output.title !== partEntry(part).shortName ? `${partName(part)}, ${output.title}` : partName(part);
  }
  const mix = recipe.mixes.find(m => m.key === splitRef(ref)[0]);
  return mix ? `${MIXES[mix.kind].toLowerCase()} ${refName(recipe, mix.left)} and ${refName(recipe, mix.right)}`.replace(/^./, c => c.toUpperCase()) : 'Removed line';
};

export const ruleText = (recipe: Recipe, { left, test, right, within, waits }: Rule): string => {
  const recently = waits ? ', then waits for the rest' : within ? ` in the last ${within} candles` : '';
  if (test === 'appears') return `${refName(recipe, left)}${isDrawn(left) || isHappening(left) || isSayingRef(recipe, left) ? '' : ' appears'}${recently}`;
  const start = `${refName(recipe, left)} ${TESTS[test]}`;
  return (needsRight(test) ? `${start} ${typeof right === 'number' ? right : refName(recipe, right)}` : start) + recently;
};

/** Names of prices and highs need no capital in the middle of a sentence. */
export const midSentence = (text: string): string => text.replace(/\b(Price|Open|High|Low|Volume|Highest high|Lowest low|Previous candle|Yesterday|Average volume|Bullish|Bearish|Last week|Last month|Today|This week|Daily pivot|Green|Red|Narrowest|Inside|Outside|Hidden|It is|More is|Five|Buyers|Sellers|The|Size|Middle|One range|Range of|Distance|Opening gap)(?=’| |$)/g, word => word.toLowerCase());

/** All rules of a side as one sentence. Names of prices and highs need no capital in the middle of it. */
export const rulesText = (recipe: Recipe, rules: Rule[]): string => setsOf(rules).map(set => {
  const text = (some: Rule[]) => some.map(r => midSentence(ruleText(recipe, { ...r, waits: undefined }))).join(' and ');
  const [before, rest] = [set.filter(r => r.waits), set.filter(r => !r.waits)];
  return before.length === 0 || rest.length === 0 ? text(set) : `${text(before)}, then on the first candle where ${text(rest).replace(/\bprice is above open\b/, 'the candle is green').replace(/\bprice is below open\b/, 'the candle is red')}`;
}).join(', or ');

/** How the lines are drawn, apart from their values. The two sides of a two-colour band take its colours. */
const isRibbon = (band: Band) => band.up !== band.down;

type Load = (id: string) => Promise<{ calculate: (bars: Bar[], inputs?: any, context?: any) => IndicatorResult } | null | undefined>;

export interface RecipeDrawing {
  entry: RenderableIndicator;
  result: IndicatorResult;
  values: Record<Ref, number[]>;
  buys: number[];
  sells: number[];
}

const average = (values: number[], length: number) => values.map((_, i) => {
  const window = values.slice(Math.max(0, i - length + 1), i + 1);
  return window.length === length && window.every(Number.isFinite) ? window.reduce((a, b) => a + b, 0) / length : NaN;
});

/** Where each value sits between the lowest and highest of the last 100. Only looks back, so old values never change. */
const fit = (lines: number[][]): number[][] => lines.map(values => values.map((value, i) => {
  if (!Number.isFinite(value)) return NaN;
  const recent = lines.flatMap(line => line.slice(Math.max(0, i - 99), i + 1)).filter(Number.isFinite);
  const low = Math.min(...recent);
  const high = Math.max(...recent);
  return high === low ? 50 : ((value - low) / (high - low)) * 100;
}));

/** For each chart candle, the last longer candle that had already closed by the end of it. */
const lastClosed = (candles: Candle[], seconds: number, longer: Candle[], timeframe: number) => {
  let j = -1;
  return candles.map(c => {
    while (j + 1 < longer.length && longer[j + 1].time + timeframe <= c.time + seconds) j++;
    return j;
  });
};

/** Longer candles keep one value over many chart candles. They rise or fall against the value before that one. */
const heldBefore = (line: number[]): number[] => {
  let before = NaN;
  return line.map((v, i) => {
    if (i > 0 && v !== line[i - 1]) before = line[i - 1];
    return before;
  });
};
const beforeRef = (ref: Ref) => `before|${ref}`;

const testRule = ({ test, right }: Rule, left: number[], other: number[], i: number, held?: number[]): boolean => {
  if (test === 'appears') return left[i] === 1;
  const [a, b, pa, pb] = [left[i], other[i], left[i - 1], other[i - 1]];
  if (!Number.isFinite(a) || (needsRight(test) && (right === undefined || !Number.isFinite(b)))) return false;
  switch (test) {
    case 'above': return a > b;
    case 'below': return a < b;
    case 'crosses-above': return a > b && pa <= pb;
    case 'crosses-below': return a < b && pa >= pb;
    case 'rising': return a > (held ? held[i] : pa);
    case 'falling': return a < (held ? held[i] : pa);
  }
};

/** The candles on which every rule of a set becomes true. It fires once, not on each candle while the rules stay true. */
export const findSignals = (rules: Rule[], values: Record<Ref, number[]>, count: number): number[] => {
  const sets = setsOf(rules).map(set => findSet(set, values, count));
  return sets.length < 2 ? sets[0] ?? [] : [...new Set(sets.flat())].sort((a, b) => a - b);
};

/** On which candles a rule is true, whether or not it was already */
export const truthOf = (rule: Rule, values: Record<Ref, number[]>, count: number): boolean[] => {
  const left = values[rule.left] ?? [];
  const right = typeof rule.right === 'number' ? Array<number>(count).fill(rule.right) : values[rule.right] ?? [];
  const held = rule.test !== 'rising' && rule.test !== 'falling' ? undefined : values[beforeRef(rule.left)] ?? (sizeOfExtra(rule.left) ? heldBefore(left) : undefined);
  return Array.from({ length: count }, (_, i) => {
    for (let back = 0; back <= Math.min(rule.within ?? 0, i); back++) if (testRule(rule, left, right, i - back, held)) return true;
    return false;
  });
};

/**
 * For a rule that waits: the candle on which it last happened, for each candle, or -1 when there is none or price has
 * crossed back. Those of its set that are no crossing, such as the low below a line and the high above it, happen together.
 */
export const waitingSince = (rule: Rule, set: Rule[], values: Record<Ref, number[]>, count: number): number[] => {
  const together = (/^crosses/.test(rule.test) ? [rule] : set.filter(r => r.waits && !/^crosses/.test(r.test))).map(r => truthOf({ ...r, within: 0 }, values, count));
  const happened = Array.from({ length: count }, (_, i) => together.every(t => t[i]));
  const holds = /^crosses/.test(rule.test) ? truthOf({ ...rule, within: 0, test: rule.test === 'crosses-above' ? 'above' : 'below' }, values, count) : null;
  let since = -1;
  return happened.map((is, i) => {
    if (is) since = i;
    else if (holds && !holds[i]) since = -1;
    return since;
  });
};

const findSet = (rules: Rule[], values: Record<Ref, number[]>, count: number): number[] => {
  if (rules.some(r => r.waits)) {
    const waits = rules.filter(r => r.waits).map(rule => waitingSince(rule, rules, values, count));
    const others = rules.filter(r => !r.waits).map(rule => truthOf(rule, values, count));
    const signals: number[] = [];
    let used = 0; // what happened up to here has had its signal
    for (let i = 1; i < count; i++) {
      if (waits.every(since => since[i] > used) && others.every(t => t[i])) { signals.push(i); used = i; }
    }
    return signals;
  }
  const truths = rules.map(rule => truthOf(rule, values, count));
  const found: number[] = [];
  let was = true; // rules already true on the first candle are not a new signal
  for (let i = 0; i < count; i++) {
    const is = truths.every(t => t[i]);
    if (is && !was) found.push(i);
    was = is;
  }
  return found;
};

/** Works out all lines, colours and signals from the candles given, and nothing after them. */
/** What the signals of an indicator use of the drawings on its chart */
export const drawnRefs = (recipe: Recipe): string[] => usesDrawn([...recipe.signals.buy, ...recipe.signals.sell].flatMap(r => [r.left, r.right]));
export const drawnForRecipe = (recipe: Recipe, drawings: unknown[], candles: Candle[], seconds: number): Piece[] => (drawnRefs(recipe).length > 0 ? piecesOf(drawings, candles, seconds) : []);

/** When an indicator of the library said so, by its alerts and by the shapes it draws, such as "circle:aboveBar" */
const eventTimes = (event: OpenEvent, result?: IndicatorResult): Set<number> => {
  const [shape, position] = event.shape?.split(':') ?? [];
  const alerts = (result as { alerts?: { id: string; times: number[] }[] } | undefined)?.alerts ?? [];
  return new Set([
    ...alerts.filter(a => event.alerts?.includes(a.id)).flatMap(a => a.times.map(Number)),
    ...(result?.markers ?? []).filter(m => m.shape === shape && (!position || m.position === position)).map(m => Number(m.time)),
  ]);
};

export const calculateRecipe = async (recipe: Recipe, candles: Candle[], seconds: number, context: Record<string, unknown>, load: Load, drawn: Piece[] = []): Promise<RecipeDrawing> => {
  const values: Record<Ref, number[]> = {
    close: candles.map(c => c.close), open: candles.map(c => c.open), high: candles.map(c => c.high), low: candles.map(c => c.low), volume: candles.map(c => c.volume),
  };

  const looks: CodeLook[] = [];
  const ofCode = recipe.parts.some(p => p.code) ? await import('../code/calculate') : null;
  await Promise.all(recipe.parts.map(async part => {
    const entry = partEntry(part);
    const loaded = part.code ? null : await load(part.indicator);
    if (!loaded && !part.code) throw new Error(`${entry.name} could not be loaded.`);
    const isLonger = part.timeframe > seconds;
    const longer = isLonger ? groupCandles(candles, part.timeframe) : candles;
    const minutes = isLonger ? part.timeframe / 60 : null;
    const made = part.code && longer.length > 1 ? await ofCode!.runPart(part.code, part.inputs, longer, Math.max(seconds, part.timeframe), context) : null;
    if (made && !isLonger && part.smooth <= 1 && !part.isFitted) looks.push({ key: part.key, code: part.code!, result: made, recolored: Object.keys(part.styles).filter(id => part.styles[id].color) });
    const coded = made && ofCode!.valuesOf(part.code!, made, longer);
    const result = longer.length === 0 || !loaded ? undefined : loaded.calculate(
      longer.map(c => ({ ...c, time: c.time as Bar['time'] })), { ...entry.defaultInputs, ...part.inputs },
      minutes ? { ...context, timeframe: minutes >= 10080 ? '1W' : minutes >= 1440 ? '1D' : String(minutes) } : context,
    );
    const read = (id: string): number[] => {
      if (part.code) return coded?.[id] ?? longer.map(() => NaN);
      if (id === 'pattern') {
        const times = new Set(result?.markers?.map(m => Number(m.time)));
        return longer.map(c => (times.has(c.time) ? 1 : 0));
      }
      const event = entry.events?.find(e => e.id === id);
      if (event && ('alerts' in event || 'shape' in event)) {
        const times = eventTimes(event, result);
        return longer.map(c => (times.has(c.time) ? 1 : 0));
      }
      const at = new Map(result?.plots[id]?.map(v => [Number(v.time), v.value]));
      return longer.map(c => at.get(c.time) ?? NaN);
    };
    const outputs = outputsOf(part.indicator);
    let lines = outputs.map(({ id }) => {
      if (id !== 'line' || part.code) return read(id);
      const [up, down] = [read('plot0'), read('plot1')];
      return up.map((v, i) => (Number.isFinite(v) ? v : down[i]));
    });
    const changeLines = (change: (lines: number[][]) => number[][]) => {
      const changed = change(lines.filter((_, k) => !outputs[k].isEvent));
      lines = lines.map((line, k) => (outputs[k].isEvent ? line : changed.shift()!));
    };
    if (part.smooth > 1) changeLines(all => all.map(line => average(line, part.smooth)));
    if (part.isFitted) changeLines(fit);
    if (isLonger) {
      const closed = lastClosed(candles, seconds, longer, part.timeframe);
      const isNew = closed.map((j, i) => i === 0 || j !== closed[i - 1]);
      lines = lines.map((line, k) => closed.map((j, i) => (j < 0 ? NaN : outputs[k].isEvent && !isNew[i] ? 0 : line[j])));
    }
    outputs.forEach(({ id }, i) => { values[`${part.key}:${id}`] = lines[i]; if (isLonger) values[beforeRef(`${part.key}:${id}`)] = heldBefore(lines[i]); });
  }));

  recipe.mixes.forEach(({ key, left, right, kind }) => {
    const [a, b] = [values[left] ?? [], values[right] ?? []];
    values[`${key}:mix`] = candles.map((_, i) => {
      if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) return NaN;
      switch (kind) {
        case 'average': return (a[i] + b[i]) / 2;
        case 'difference': return a[i] - b[i];
        case 'ratio': return b[i] === 0 ? NaN : a[i] / b[i];
        case 'highest': return Math.max(a[i], b[i]);
        case 'lowest': return Math.min(a[i], b[i]);
      }
    });
  });

  addExtras(values, candles, [...recipe.signals.buy, ...recipe.signals.sell].flatMap(r => [r.left, r.right]), drawn);
  const drawing = drawRecipe(recipe, candles, values);
  return ofCode ? ofCode.addLook(drawing, looks, recipe.signals.buy.length + recipe.signals.sell.length > 0) : drawing;
};

/** How a recipe looks on a chart, from values that are there for each of its candles. */
export const drawRecipe = (recipe: Recipe, candles: Candle[], values: Record<Ref, number[]>): RecipeDrawing => {
  const lines = [
    ...recipe.parts.filter(p => !isPattern(p)).flatMap(part => linesOf(part.indicator).map(o => ({
      ref: `${part.key}:${o.id}`, color: part.styles[o.id]?.color ?? o.color, isHidden: isHiddenLine(part, o),
      style: part.isFitted || part.smooth > 1 ? undefined : o.style,
    }))),
    ...recipe.mixes.map(m => ({ ref: `${m.key}:mix`, color: m.color, isHidden: m.isHidden ?? false, style: undefined })),
  ];
  // A band can also use the price, which has no line of its own
  const bandPrices = [...new Set(recipe.bands.flatMap(b => [b.left, b.right]).filter(r => r in PRICES))]
    .map(ref => ({ ref, color: '#94a3b8', isHidden: true, style: undefined }));
  const drawn = [...lines, ...bandPrices];
  const bands = recipe.bands.filter(b => isOnPrice(recipe, b.left) === isOnPrice(recipe, b.right));
  const isAllOnPrice = drawsOnPrice(recipe);

  const sideColor = (band: Band, i: number, alpha = '') => {
    const [a, b] = [values[band.left]?.[i], values[band.right]?.[i]];
    return Number.isFinite(a) && Number.isFinite(b) ? (a >= b ? band.up : band.down) + alpha : 'transparent';
  };
  const buys = findSignals(recipe.signals.buy, values, candles.length);
  const sells = findSignals(recipe.signals.sell, values, candles.length);
  const markers = [
    ...buys.map(i => ({ time: candles[i].time, position: 'belowBar' as const, shape: 'arrowUp' as const, color: UP, text: 'Buy' })),
    ...sells.map(i => ({ time: candles[i].time, position: 'aboveBar' as const, shape: 'arrowDown' as const, color: DOWN, text: 'Sell' })),
  ].sort((a, b) => a.time - b.time);

  return {
    values, buys, sells,
    entry: {
      overlay: isAllOnPrice,
      plotConfig: drawn.map(({ ref, color, isHidden, style }) => ({
        id: ref, title: refName(recipe, ref), color, lineWidth: 2, style, display: isHidden ? 'none' : 'all', forceOverlay: !isAllOnPrice && isOnPrice(recipe, ref),
      })),
      hlineConfig: [],
      fillConfig: bands.map((b, i) => ({ id: `band${i}`, plot1: b.left, plot2: b.right, color: `${b.up}30` })),
    },
    result: {
      metadata: { title: recipe.name, overlay: isAllOnPrice },
      plots: Object.fromEntries(drawn.map(({ ref }) => {
        const band = bands.find(b => isRibbon(b) && (b.left === ref || b.right === ref));
        return [ref, candles.map((c, i) => ({ time: c.time, value: values[ref]?.[i] ?? NaN, ...(band ? { color: sideColor(band, i) } : {}) }))];
      })),
      fills: bands.map((b, k) => ({ id: `band${k}`, plot1: b.left, plot2: b.right, colors: candles.map((_, i) => sideColor(b, i, isRibbon(b) ? '40' : '14')) })),
      markers,
    } as IndicatorResult,
  };
};

/** Whether everything that is drawn belongs on the price chart. Hidden lines need no pane of their own. */
export const drawsOnPrice = (recipe: Recipe): boolean => [
  ...recipe.parts.filter(p => !isPattern(p)).flatMap(p => linesOf(p.indicator).filter(o => !isHiddenLine(p, o)).map(o => `${p.key}:${o.id}`)),
  ...recipe.mixes.filter(m => !m.isHidden).map(m => `${m.key}:mix`),
].every(ref => isOnPrice(recipe, ref));

/** The parts below the price whose scales have little in common, so one would flatten the other. */
export const clashingParts = (recipe: Recipe, values: Record<Ref, number[]>): Part[] => {
  const sized = recipe.parts.filter(p => !isPattern(p) && !partEntry(p).overlay && !p.isFitted).flatMap(part => {
    const seen = linesOf(part.indicator).filter(o => !isHiddenLine(part, o) && !isOnPrice(recipe, `${part.key}:${o.id}`)).flatMap(o => values[`${part.key}:${o.id}`] ?? []).filter(Number.isFinite);
    return seen.length === 0 ? [] : [{ part, low: Math.min(...seen), high: Math.max(...seen) }];
  });
  if (sized.length < 2) return [];
  const spans = sized.map(s => s.high - s.low);
  const all = Math.max(...sized.map(s => s.high)) - Math.min(...sized.map(s => s.low));
  return Math.min(...spans) < all * 0.25 ? sized.map(s => s.part) : [];
};

const band = (left: Ref, right: Ref): Band => ({ left, right, up: UP, down: DOWN });
const build = (id: string, name: string, make: (recipe: Recipe) => Recipe): Recipe => ({ ...make(emptyRecipe(name)), id });
const hidden = (...ids: string[]) => Object.fromEntries(ids.map(id => [id, { isHidden: true }]));

export interface Template { recipe: Recipe; about: string }

/** Ready-made recipes. The first ones can be added as they are; all of them can be a starting point. */
export const MICHAELS_BANDS: Template = {
  about: 'The 12 and 21 EMA with colour between them: green in an uptrend, red in a downtrend.',
  recipe: build('built-in-michaels-bands', 'Michael’s bands', r => ({
    ...addPart(addPart(r, 'ema', { inputs: { length: 12 } }), 'ema', { inputs: { length: 21 } }), bands: [band('p1:plot0', 'p2:plot0')],
  })),
};

export const TEMPLATES: Template[] = [
  MICHAELS_BANDS,
  {
    about: 'Three bands in one: 12/21, 50/100 and 100/200 EMA, for the short, middle and long trend.',
    recipe: build('built-in-triple-bands', 'Triple EMA bands', r => ({
      ...[12, 21, 50, 100, 200].reduce((made, length) => addPart(made, 'ema', { inputs: { length } }), r),
      bands: [band('p1:plot0', 'p2:plot0'), band('p3:plot0', 'p4:plot0'), band('p4:plot0', 'p5:plot0')],
    })),
  },
  {
    about: 'Buys a dip in an uptrend: price above the 200 EMA while RSI climbs back over 40.',
    recipe: build('built-in-trend-dip', 'Trend and dip', r => ({
      ...addPart(addPart(r, 'ema', { inputs: { length: 200 } }), 'rsi', { styles: hidden('plot0', 'plot1') }),
      signals: {
        buy: [{ left: 'close', test: 'above', right: 'p1:plot0' }, { left: 'p2:plot0', test: 'crosses-above', right: 40 }],
        sell: [{ left: 'close', test: 'below', right: 'p1:plot0' }, { left: 'p2:plot0', test: 'crosses-below', right: 60 }],
      },
    })),
  },
  {
    about: 'RSI and MACD on one 0 to 100 scale, with a signal when both turn the same way.',
    recipe: build('built-in-double-momentum', 'Double momentum', r => ({
      ...addPart(addPart(r, 'rsi', { styles: hidden('plot1') }), 'macd', { isFitted: true, styles: hidden('plot0') }),
      signals: {
        buy: [{ left: 'p2:plot1', test: 'crosses-above', right: 'p2:plot2' }, { left: 'p1:plot0', test: 'above', right: 50 }],
        sell: [{ left: 'p2:plot1', test: 'crosses-below', right: 'p2:plot2' }, { left: 'p1:plot0', test: 'below', right: 50 }],
      },
    })),
  },
  {
    about: 'Marks where price closes outside the Bollinger Bands and then comes back in.',
    recipe: build('built-in-band-bounce', 'Band bounce', r => ({
      ...addPart(r, 'bb'),
      signals: { buy: [{ left: 'close', test: 'crosses-above', right: 'p1:plot2' }], sell: [{ left: 'close', test: 'crosses-below', right: 'p1:plot1' }] },
    })),
  },
];

export const copyRecipe = (recipe: Recipe, name = recipe.name): Recipe => ({ ...structuredClone(recipe), id: emptyRecipe().id, name });

/** Keeps saved recipes that still make sense; backups can come from other versions of the app. */
export const cleanRecipes = (saved: unknown): Recipe[] => (Array.isArray(saved) ? saved : []).flatMap((r): Recipe[] => {
  if (!r || typeof r.id !== 'string' || typeof r.name !== 'string' || !Array.isArray(r.parts)) return [];
  const list = <T,>(value: T[] | undefined) => (Array.isArray(value) ? value.filter(Boolean) : []);
  try { return [tidy({
    id: r.id, name: r.name,
    parts: list<Part>(r.parts).flatMap((p): Part[] => {
      if (!p.code && !isCodeId(String(p.indicator))) return [p];
      const code = cleanCode(p.code);
      return code ? [{ ...p, code, indicator: registerCode(code) }] : [];
    }).map(p => ({ ...p, inputs: p.inputs ?? {}, styles: p.styles ?? {}, timeframe: Number(p.timeframe) || 0, smooth: Number(p.smooth) || 0, isFitted: Boolean(p.isFitted) })),
    mixes: list<Mix>(r.mixes), bands: list<Band>(r.bands), signals: { buy: list<Rule>(r.signals?.buy), sell: list<Rule>(r.signals?.sell) },
  })]; } catch { return []; /* one that is damaged does not take the others along */ }
});

const singles = new Map<string, Recipe>();
/** An indicator of the list as it is, to be tested without making anything first. Always the same one for an id. */
export const singleRecipe = (id: string): Recipe | undefined => {
  const entry = id.startsWith('one-') ? PART_INDICATORS.find(i => `one-${i.id}` === id) : undefined;
  if (entry && !singles.has(id)) singles.set(id, build(id, entry.name, r => addPart(r, entry.id)));
  return singles.get(id);
};
export const SINGLES = { 'Indicators': PART_INDICATORS.filter(i => i.group !== 'candlestick'), 'Candlestick patterns': PART_INDICATORS.filter(i => i.group === 'candlestick') };
