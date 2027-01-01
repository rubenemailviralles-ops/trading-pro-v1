import { Candle, groupCandles } from './engine';
import { Timeframe, TIMEFRAMES } from './markets';
import { drawRecipe, isOnPrice, outputsOf, partOf, Recipe, RecipeDrawing, Ref, Rule, sizeOfExtra } from './recipe';
import { heikinAshi } from './chartLook';

export const MOST_FRAMES = 4;

/** Candles of one size, and which of the tested candles each of them is made of. */
export interface Frame {
  seconds: number;
  candles: Candle[];
  /** For each tested candle, the one of this size that it is part of. Null when they are the same. */
  within: Int32Array | null;
  /** The first tested candle of each one of this size */
  starts: Int32Array | null;
}

export const frameOf = (base: Candle[], baseSeconds: number, seconds: number): Frame => {
  if (seconds <= baseSeconds) return { seconds: baseSeconds, candles: base, within: null, starts: null };
  const candles = groupCandles(base, seconds);
  const within = new Int32Array(base.length);
  const starts = new Int32Array(candles.length);
  let at = -1;
  base.forEach((c, i) => {
    if (at < 0 || c.time >= candles[at].time + seconds) { at++; starts[at] = i; }
    within[i] = at;
  });
  return { seconds, candles, within, starts };
};

/** The place on a chart of this size of a tested candle. */
export const placeOn = (frame: Frame, index: number): number => {
  if (!frame.within) return index;
  return frame.within[Math.max(0, Math.min(index, frame.within.length - 1))];
};
/** The first tested candle of a candle of this size. */
export const startOf = (frame: Frame, place: number): number => (frame.starts ? frame.starts[Math.max(0, Math.min(place, frame.starts.length - 1))] : place);
/** How many candles of this size there are, the unfinished one too, once this many tested ones have been played. */
export const countOn = (frame: Frame, count: number): number => (count <= 0 ? 0 : placeOn(frame, count - 1) + 1);

/** The newest candle as far as it has come, so that nothing of its end is given away. */
export const formingAt = (frame: Frame, base: Candle[], count: number): Candle => {
  if (!frame.within) return base[count - 1];
  const place = frame.within[count - 1];
  const first = frame.starts![place];
  const made = { ...base[first], time: frame.candles[place].time };
  for (let i = first + 1; i < count; i++) {
    made.high = Math.max(made.high, base[i].high);
    made.low = Math.min(made.low, base[i].low);
    made.volume += base[i].volume;
  }
  made.close = base[count - 1].close;
  return made;
};

/** Whether all of the newest candle of this size has been played. */
export const isWhole = (frame: Frame, base: Candle[], baseSeconds: number, count: number): boolean =>
  !frame.within || base[count - 1].time + baseSeconds >= frame.candles[frame.within[count - 1]].time + frame.seconds;

/** A Heikin Ashi candle that is still forming, from the finished one before it. */
export const formingHeikin = (before: Candle | undefined, candle: Candle): Candle => {
  if (!before) return heikinAshi([candle])[0];
  const open = (before.open + before.close) / 2;
  const close = (candle.open + candle.high + candle.low + candle.close) / 4;
  return { ...candle, open, close, high: Math.max(candle.high, open, close), low: Math.min(candle.low, open, close) };
};

/**
 * A line that was worked out on these longer candles, with one value for each of them. In the test each tested candle
 * has the value of the last longer one that had closed by then.
 */
export const valuesOn = (frame: Frame, base: Candle[], baseSeconds: number, values: number[]): number[] => {
  if (!frame.starts) return values;
  return frame.candles.map((c, place) => {
    const next = frame.starts![place + 1] ?? base.length;
    // Without the last part of it, its value is known one candle later
    const isComplete = base[next - 1].time + baseSeconds >= c.time + frame.seconds;
    return values[isComplete ? next - 1 : next] ?? NaN;
  });
};

const sizeOfRef = (recipe: Recipe, ref: Ref | number): number => (typeof ref === 'number' ? 0 : sizeOfExtra(ref) || partOf(recipe, ref)?.timeframe || 0);
/** The longer candles that a rule looks at, or 0 for those that are traded. */
export const sizeOfRule = (recipe: Recipe, { left, right }: Rule): number => Math.max(sizeOfRef(recipe, left), sizeOfRef(recipe, right));

/** Every candle size that the strategy looks at, the traded one first. */
export const sizesOf = (recipe: Recipe, rules: Rule[], timeframe: Timeframe): Timeframe[] => {
  const used = new Set([...recipe.parts.map(p => p.timeframe), ...rules.map(r => sizeOfRule(recipe, r))]);
  return [timeframe, ...TIMEFRAMES.filter(t => t.seconds > timeframe.seconds && used.has(t.seconds))].slice(0, MOST_FRAMES);
};

/** One chart of a test: a candle size, and the strategy's lines that belong on it. */
export interface FrameView { timeframe: Timeframe; frame: Frame; recipe: Recipe; drawing: RecipeDrawing }

/**
 * The charts to watch a test on. Lines on longer candles are on the chart of their own size. The traded chart keeps
 * those that lie on the price, since its candles are compared with them.
 */
export const viewsOf = (recipe: Recipe, drawing: RecipeDrawing, candles: Candle[], sizes: Timeframe[]): FrameView[] => {
  const [traded, ...longer] = sizes;
  const shown = new Set(longer.map(t => t.seconds));
  const isElsewhere = (ref: Ref, timeframe: number) => shown.has(timeframe) && !isOnPrice(recipe, ref);
  const hasElsewhere = recipe.parts.some(p => outputsOf(p.indicator).some(o => isElsewhere(`${p.key}:${o.id}`, p.timeframe)));
  const own: Recipe = !hasElsewhere ? recipe : {
    ...recipe, parts: recipe.parts.map(p => ({
      ...p, styles: { ...p.styles, ...Object.fromEntries(outputsOf(p.indicator).filter(o => isElsewhere(`${p.key}:${o.id}`, p.timeframe)).map(o => [o.id, { ...p.styles[o.id], isHidden: true }])) },
    })),
  };
  return [
    { timeframe: traded, frame: frameOf(candles, traded.seconds, traded.seconds), recipe: own, drawing: hasElsewhere ? drawRecipe(own, candles, drawing.values) : drawing },
    ...longer.map((timeframe): FrameView => {
      const frame = frameOf(candles, traded.seconds, timeframe.seconds);
      const parts = recipe.parts.filter(p => p.timeframe === timeframe.seconds).map(p => ({ ...p, timeframe: 0 }));
      const refs = new Set(parts.flatMap(p => outputsOf(p.indicator).map(o => `${p.key}:${o.id}`)));
      const mixes = recipe.mixes.filter(m => refs.has(m.left) && refs.has(m.right));
      mixes.forEach(m => refs.add(`${m.key}:mix`));
      const made: Recipe = { ...recipe, parts, mixes, bands: recipe.bands.filter(b => refs.has(b.left) && refs.has(b.right)), signals: { buy: [], sell: [] } };
      const values = Object.fromEntries([...refs].map(ref => [ref, valuesOn(frame, candles, traded.seconds, drawing.values[ref] ?? [])]));
      return { timeframe, frame, recipe: made, drawing: drawRecipe(made, frame.candles, values) };
    }),
  ];
};
