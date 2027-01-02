import { drawnNoun, isDrawn, Piece, piecesAt } from './drawn';
import { Candle } from './engine';
import { findAll, innerOf, isFound, isFoundPrice, isHappening, Sketch } from './found';
import { Frame, frameOf, isWhole, placeOn, sizeOfRule, startOf } from './frames';
import { Market, Timeframe, TIMEFRAMES } from './markets';
import { impulseFrom, isOnPrice, midSentence, isPattern, isSignal, partEntry, partOf, Recipe, Ref, refName, Rule, ruleText, setsOf, sizeOfExtra, truthOf, waitingSince } from './recipe';
import { StrategySetup, StrategyTrade } from './strategy';

/** Something on the chart that a trade is based on. Places are those of the tested candles. */
export type Mark = {
  /** The size of the candles that it was found on. On longer ones it is too small to see. */
  seconds: number;
} & (
  | { kind: 'box'; from: number; to: number; low: number; high: number; label: string; tone: 'up' | 'down' | 'plain' }
  | { kind: 'line'; from: number; to: number; price: number; /** Where it ends, for a line that is not level */ endPrice?: number; label: string; tone: 'up' | 'down' | 'plain' }
  | { kind: 'dot'; at: number; price: number }
);

/** Why a trade was opened and closed, in words and as marks on the chart. */
export interface Story {
  /** The candle that gave the signal. Everything about the setup is known once it has closed. */
  signal: number;
  marks: Mark[];
  setup: string[];
  stop: string;
  target: string | null;
  /** What closed it, which only counts once it has closed */
  exitMarks: Mark[];
  exit: string;
}

interface Told { setup: StrategySetup; recipe: Recipe; market: Market; timeframe: Timeframe; candles: Candle[]; values: Record<Ref, number[]>; drawn: Piece[] }

/** Candles that a pattern is made of. */
const patternCandles = (indicator: string) => (/three|morning|evening|abandoned|tri-?star|tasuki/.test(indicator) ? 3 : /engulfing|harami|piercing|dark-cloud|tweezer|window|kicking|on-neck/.test(indicator) ? 2 : 1);
const range = (candles: Candle[], from: number, to: number) => {
  let [low, high] = [Infinity, -Infinity];
  for (let i = Math.max(0, from); i <= to; i++) { low = Math.min(low, candles[i].low); high = Math.max(high, candles[i].high); }
  return { low, high };
};

/** Tells the story of each trade of a test when it is asked for, as there can be thousands. */
export const storyTeller = ({ setup, recipe, market, timeframe, candles, values, drawn }: Told) => {
  const frames = new Map<number, Frame>();
  const frameFor = (seconds: number) => {
    const size = Math.max(seconds, timeframe.seconds);
    if (!frames.has(size)) frames.set(size, frameOf(candles, timeframe.seconds, size));
    return frames.get(size)!;
  };
  const truths = new Map<Rule, boolean[]>();
  const waiting = new Map<Rule, number[]>();
  /** When a rule was true itself, apart from the time it may count for */
  const truth = (rule: Rule) => {
    if (!truths.has(rule)) truths.set(rule, truthOf({ ...rule, within: 0 }, values, candles.length));
    return truths.get(rule)!;
  };
  /** The candle on which a rule last came true, or null if it did not count */
  const metAt = (rule: Rule, at: number): number | null => {
    if (rule.waits) {
      if (!waiting.has(rule)) waiting.set(rule, waitingSince(rule, [recipe.signals.buy, recipe.signals.sell, setup.exits.buy, setup.exits.sell].flatMap(setsOf).find(set => set.includes(rule)) ?? [rule], values, candles.length));
      const since = waiting.get(rule)![at];
      return since < 0 ? null : since;
    }
    for (let back = 0; back <= (rule.within ?? 0) && back <= at; back++) if (truth(rule)[at - back]) return at - back;
    return null;
  };
  const price = (n: number) => n.toFixed(market.digits);
  const label = (ref: Ref) => refName(recipe, ref);

  const marksOf = (rule: Rule, at: number, signal: number): Mark[] => {
    const marks: Mark[] = [];
    [rule.left, rule.right].forEach(ref => {
      if (typeof ref !== 'string') return;
      if (isDrawn(ref)) {
        piecesAt(ref, drawn, candles, at).forEach(piece => {
          const from = Math.max(0, Math.min(piece.startAt?.(at) ?? piece.start, at));
          const mark = { seconds: Infinity, from, to: signal, label: piece.name, tone: 'plain' as const };
          const [low, high] = [piece.low(at), piece.high(at)];
          marks.push(high > low ? { ...mark, kind: 'box', low, high } : { ...mark, kind: 'line', price: piece.low(from), endPrice: piece.low(signal) });
        });
        return;
      }
      const part = partOf(recipe, ref);
      const frame = frameFor(sizeOfExtra(ref) || part?.timeframe || 0);
      const own = placeOn(frame, at);
      const { seconds } = frame;
      // The last candle of this size that had closed by then
      const last = isWhole(frame, candles, timeframe.seconds, at + 1) ? own : own - 1;
      if (last < 0) return;
      const end = (place: number) => (place + 1 < frame.candles.length ? startOf(frame, place + 1) - 1 : candles.length - 1);
      if (isFound(ref)) {
        const event = ref.replace(/~\d+$/, '');
        const tone = /-up\b/.test(event) ? 'up' as const : /-down\b/.test(event) ? 'down' as const : 'plain' as const;
        const inner = innerOf(ref);
        if (/^find-/.test(event)) {
          // What an indicator did on longer candles has no values here to look at
          if (inner !== null && sizeOfExtra(ref)) return;
          const found = findAll(event, frame.candles, inner === null ? undefined : values[inner]).find(f => f.at === last);
          const place = (s: Sketch) => ({ seconds, from: startOf(frame, s.from), to: s.to >= last ? at : end(s.to), label: s.label, tone });
          found?.shapes.forEach(s => marks.push('price' in s ? { ...place(s), kind: 'line', price: s.price, endPrice: s.endPrice } : { ...place(s), kind: 'box', low: s.low, high: s.high }));
        } else if (/^(?:is|streak|hastreak|closes)-/.test(event)) {
          const count = /^is-(?:inside|outside)/.test(event) ? 2 : Number(/@(\d+)/.exec(event)?.[1] ?? 1);
          const first = Math.max(0, last - count + 1);
          marks.push({ seconds, kind: 'box', from: startOf(frame, first), to: end(last), ...range(frame.candles, first, last), label: label(ref), tone });
        } else if (isFoundPrice(ref) && !isHappening(ref) && inner === null && !/^ha-/.test(ref)) {
          // From the candle that made the level, when it is one that price was at
          const level = values[ref]?.[at];
          if (!Number.isFinite(level)) return;
          let from = at;
          while (from > 0 && at - from < 1000 && candles[from].high !== level && candles[from].low !== level) from--;
          if (at - from >= 1000 || from === 0) from = Math.max(0, at - 30);
          marks.push({ seconds: timeframe.seconds, kind: 'line', from, to: signal, price: level, label: label(ref), tone: /high|-r\d/.test(ref) ? 'up' : /low|-s\d/.test(ref) ? 'down' : 'plain' });
        }
        return;
      }
      const [, kind, digits] = /^(highest|lowest)@(\d+)/.exec(ref) ?? [];
      if (kind) {
        const from = last - Number(digits);
        if (from < 0) return;
        const edges = range(frame.candles, from, last - 1);
        const level = kind === 'highest' ? edges.high : edges.low;
        if (Number(digits) > 1) marks.push({ seconds, kind: 'box', from: startOf(frame, from), to: end(last - 1), ...edges, label: '', tone: 'plain' });
        marks.push({ seconds, kind: 'line', from: startOf(frame, from), to: signal, price: level, label: label(ref), tone: kind === 'highest' ? 'up' : 'down' });
      } else if (ref === 'dayhigh' || ref === 'daylow') {
        const level = values[ref]?.[at];
        let from = at;
        while (from > 0 && candles[from][ref === 'dayhigh' ? 'high' : 'low'] !== level) from--;
        if (Number.isFinite(level)) marks.push({ seconds, kind: 'line', from, to: signal, price: level, label: label(ref), tone: ref === 'dayhigh' ? 'up' : 'down' });
      } else if (/^gap-/.test(ref) && last > 1) {
        const [first, third] = [frame.candles[last - 2], frame.candles[last]];
        const isUp = ref.startsWith('gap-up');
        marks.push({ seconds, kind: 'box', from: startOf(frame, last - 2), to: signal, low: isUp ? first.high : third.high, high: isUp ? third.low : first.low, label: label(ref), tone: isUp ? 'up' : 'down' });
      } else if (/^impulse-/.test(ref)) {
        const isUp = ref.startsWith('impulse-up');
        const start = impulseFrom(frame.candles, last, isUp);
        if (start !== null) marks.push({ seconds, kind: 'box', from: startOf(frame, start), to: end(last), ...range(frame.candles, start, last), label: label(ref), tone: isUp ? 'up' : 'down' });
      } else if (part && partEntry(part).group !== 'candlestick' && isSignal(recipe, ref)) {
        // What an indicator marked, on the candle that it did
        marks.push({ seconds, kind: 'box', from: startOf(frame, last), to: end(last), ...range(frame.candles, last, last), label: label(ref), tone: /-down$/.test(ref) ? 'down' : 'up' });
      } else if (part && isPattern(part)) {
        const first = Math.max(0, last - patternCandles(part.indicator) + 1);
        marks.push({ seconds, kind: 'box', from: startOf(frame, first), to: end(last), ...range(frame.candles, first, last), label: label(ref), tone: /bearish/i.test(part.indicator) ? 'down' : /bullish/i.test(part.indicator) ? 'up' : 'plain' });
      }
    });
    if (/crosses/.test(rule.test) && typeof rule.right === 'string' && isOnPrice(recipe, rule.left) && isOnPrice(recipe, rule.right)) {
      const level = values[rule.right]?.[at];
      if (Number.isFinite(level)) marks.push({ seconds: timeframe.seconds, kind: 'dot', at, price: level });
    }
    return marks;
  };

  /** The rules that were met on a candle, and where */
  const metOn = (rules: Rule[], at: number) => {
    const met = setsOf(rules).filter(set => set.every(r => metAt(r, at) !== null)).flat().filter((r, i, all) => all.findIndex(o => o.left === r.left && o.test === r.test && o.right === r.right) === i);
    const marks = met.flatMap(r => marksOf(r, metAt(r, at)!, at)).filter((m, i, all) => all.findIndex(o => JSON.stringify(o) === JSON.stringify(m)) === i);
    const lines = met.map(rule => {
      const back = at - metAt(rule, at)!;
      const size = TIMEFRAMES.find(t => t.seconds === sizeOfRule(recipe, rule));
      const met = isDrawn(rule.left) ? piecesAt(rule.left, drawn, candles, metAt(rule, at)!) : [];
      const sayings = met.flatMap(p => p.events?.find(e => e.at === metAt(rule, at))?.said ?? []);
      const names = [...new Set(met.filter(p => !p.events?.some(e => e.at === metAt(rule, at) && e.said)).map(p => p.said))];
      const rough = ruleText(recipe, { ...rule, within: undefined, waits: undefined });
      const text = names.length === 0 && sayings.length > 0 ? [...new Set(sayings)].join(' and ') : names.length > 0 ? rough.replace(drawnNoun(rule.left), `your ${names.join(' and your ')}`) : rough;
      return `${text}${size && !text.includes(size.label) ? ` on the ${size.label}` : ''}${back > 0 ? `, ${back} ${back === 1 ? 'candle' : 'candles'} earlier` : ''}`;
    });
    return { marks, lines };
  };

  const told = new Map<StrategyTrade, Story>();
  return (trade: StrategyTrade, opened: number, closed: number): Story => {
    const known = told.get(trade);
    if (known) return known;
    const { position, exit, reason } = trade;
    const isLong = position.direction === 'long';
    const side = isLong ? 'buy' : 'sell';
    const signal = opened - 1;
    const coded = trade.asCoded;
    const met = metOn(recipe.signals[side], signal);
    const edge = isLong ? 'low' : 'high';
    const count = Math.round(setup.stopSize);
    const stopWhy = coded ? (coded.stop ? 'set by the code' : 'which only measures the risk, as the code sets no stop') : setup.stopKind === 'swing' ? (count === 1 ? `the ${edge} of the signal candle` : `the ${isLong ? 'lowest low' : 'highest high'} of the last ${count} candles`)
      : setup.stopKind === 'line' && setup.stopRef ? (/^stop-of/.test(setup.stopRef) ? 'just past what gave the signal' : `on ${midSentence(label(setup.stopRef))}`)
        : setup.stopKind === 'range' ? `${setup.stopSize} average candles away` : `${setup.stopSize}${setup.stopKind === 'percent' ? '%' : setup.stopSize === 1 ? ' pip' : ' pips'} away`;
    const marks = [...met.marks];
    if (setup.stopKind === 'swing' && !trade.asDrawn?.stop && !coded) {
      let from = signal;
      while (from > opened - count && from > 0 && candles[from][edge] !== position.initialStop) from--;
      marks.push({ seconds: timeframe.seconds, kind: 'line', from, to: opened, price: position.initialStop, label: '', tone: 'down' });
    }
    const ruled = reason === 'rule' && !coded ? metOn(setup.exits[side], closed - 1) : null;
    const moved = trade.stops.length - 1;
    const why: Record<StrategyTrade['reason'], string> = {
      stop: 'Price hit the stop', trail: `Price hit the stop, which had moved ${moved} ${moved === 1 ? 'time' : 'times'}${setup.isStopToSignals && !coded ? ', each time to a new candle with the same signal' : ''}`, even: 'Price came back to the entry, where the stop had moved to', target: 'Price reached the target', manual: 'Closed',
      rule: ruled && ruled.lines.length > 0 ? ruled.lines.map((l, i) => (i ? midSentence(l) : l)).join(' and ') : coded ? 'The code closed it' : 'A closing rule was met', signal: `The opposite signal came: ${metOn(recipe.signals[isLong ? 'sell' : 'buy'], closed - 1).lines.map(midSentence).join(' and ')}`.replace(/: $/, ''),
      time: `The trade was open for ${setup.maxCandles} candles`, end: 'The test ended with the trade still open',
    };
    const story: Story = {
      signal, marks, setup: met.lines.length === 0 && coded ? [`The code opened a ${side}`] : met.lines,
      stop: `${price(position.initialStop)}, ${trade.asDrawn?.stop ? 'where you drew it' : stopWhy}`,
      target: position.target === null ? null : `${price(position.target)}, ${coded ? 'set by the code' : trade.asDrawn?.target ? 'where you drew it' : trade.goal ? (trade.goal.startsWith('goal-of') ? 'the level that the setup aims for' : `on ${midSentence(label(trade.goal))}`) : setup.targetKind === 'R' ? `${setup.targetR} times the risk` : `${setup.targetR}${setup.targetKind === 'percent' ? '%' : ' pips'} away`}`,
      exitMarks: ruled?.marks ?? [], exit: `${trade.parts ? `${trade.parts.map((p, i) => `${Math.round(p.share * 100)}%${i === 0 ? ' was closed' : ''} at ${price(p.price)}`).join(', ')} first. ` : ''}${why[reason]} at ${price(exit.price)}${trade.costR >= 0.05 ? `. Fees and spread took ${trade.costR.toFixed(2)}R` : ''}`,
    };
    told.set(trade, story);
    return story;
  };
};

export type Teller = ReturnType<typeof storyTeller>;
