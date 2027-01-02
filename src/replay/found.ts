import { clockIn } from './clock';
import type { Candle } from './engine';

/**
 * What strategies talk about and a trader would draw by hand, found in the candles alone: order blocks, trendlines, Fib
 * pullbacks, chart patterns, session ranges and so on. Everything is known at the close of the candle that it is given
 * for, and never depends on later ones.
 *
 * A rule names these by a ref. "find-block-up" is something that happens, "span-high.0.480.Europe/London" is a price,
 * and "atrs@-2|p1:plot0" is worked out from another ref, the one after the bar.
 */
export type Values = Record<string, number[]>;

const SHAPES: Record<string, [up: string, down: string]> = {
  block: ['Price comes back to a bullish order block', 'Price comes back to a bearish order block'],
  breaker: ['Price comes back to a bullish breaker block', 'Price comes back to a bearish breaker block'],
  zone: ['Price comes back to a demand zone', 'Price comes back to a supply zone'],
  gapback: ['Price comes back into a bullish fair value gap', 'Price comes back into a bearish fair value gap'],
  gapflip: ['Price holds above a broken bearish fair value gap', 'Price holds below a broken bullish fair value gap'],
  linebreak: ['Price breaks above a falling trendline', 'Price breaks below a rising trendline'],
  linebounce: ['Price bounces up from a rising trendline', 'Price turns down at a falling trendline'],
  lineretest: ['Price breaks a falling trendline and comes back to it', 'Price breaks a rising trendline and comes back to it'],
  fib: ['Price pulls back to', 'Price pulls back up to'],
  double: ['Price breaks the neckline of a double bottom', 'Price breaks the neckline of a double top'],
  triple: ['Price breaks the neckline of a triple bottom', 'Price breaks the neckline of a triple top'],
  shoulders: ['Price breaks the neckline of an inverse head and shoulders', 'Price breaks the neckline of a head and shoulders'],
  triangle: ['Price breaks up out of', 'Price breaks down out of'],
  wedge: ['Price breaks up out of', 'Price breaks down out of'],
  flag: ['Price breaks up out of a bull flag', 'Price breaks down out of a bear flag'],
  cup: ['Price breaks out of a cup and handle', 'Price breaks down out of an upside-down cup and handle'],
  div: ['Bullish divergence with', 'Bearish divergence with'],
  hidden: ['Hidden bullish divergence with', 'Hidden bearish divergence with'],
  harmonic: ['completes', 'completes'],
  retest: ['Price breaks above and comes back to', 'Price breaks below and comes back to'],
  swings: ['Price makes higher highs and higher lows', 'Price makes lower highs and lower lows'],
  star: ['Morning star', 'Evening star'],
  pin: ['Bullish pin bar', 'Bearish pin bar'],
  soldiers: ['Three white soldiers', 'Three black crows'],
  cross: ['Bullish harami cross', 'Bearish harami cross'],
  wave: ['', ''],
  round: ['', ''],
  flow: ['More is bought than sold', 'More is sold than bought'],
  absorb: ['Buyers absorb the selling', 'Sellers absorb the buying'],
  hafull: ['Green Heikin Ashi candle without a lower wick', 'Red Heikin Ashi candle without an upper wick'],
};
const EVENTS = new RegExp(`^(?:find-(${Object.keys(SHAPES).join('|')})-(up|down)(?:\\.([\\w.-]+?))?|is-(inside|outside|narrow)(?:@(\\d{1,3}))?|(streak|hastreak|closes)-(up|down)@(\\d{1,2})|at-time\\.(\\d{1,4})\\.([\\w/+-]+))$`);
const PRICES = /^(?:ha-(?:open|high|low|close)|(?:week|month)(?:high|low)|(?:day|week)open|today(?:high|low)|pivot-(?:p|[rs][123])|cam-[rs][1-4]|swing(?:high|low)@\d{1,3}|mid@\d{1,3}|span-(?:(?:far-)?(?:high|low)|mid)\.\d{1,4}\.\d{1,4}\.[\w/+-]+|mother-(?:high|low)|round-(?:over|under)(?:@\d+(?:\.\d+)?)?|(?:poc|vah|val)(?:@\d{1,3})?|(?:mon|tue|wed|thu|fri|sat|sun)day(?:high|low)|regline-(?:upper|lower|middle)@\d{1,3}|narrow-(?:high|low)@\d{1,3})$/;
const MEASURES = /^(?:change@\d{1,8}s?|(?:fromhigh|fromlow|width)@\d{1,3}|size|jump|delta|absdelta|deltapct|cvd|buyvol|sellvol|rises@\d{1,2}|falls@\d{1,2})$/;
const WORKED_OUT = /^(?:(atrs|pcts|times|minof|maxof|avgof|ago|plus|slope|sizeof)@(-?\d+(?:\.\d+)?)|(stop|goal)-of(?:@(\d+(?:\.\d+)?))?)$/;
const NEEDS_INNER = /^find-(?:div|hidden|retest)-/;

const split = (ref: string): { own: string; inner: string | null } => {
  const [own, ...rest] = ref.replace(/~\d+$/, '').split('|');
  return { own, inner: rest.length > 0 ? rest.join('|') : null };
};
export const innerOf = (ref: string): string | null => split(ref).inner;
export const isFound = (ref: string): boolean => {
  const { own, inner } = split(ref);
  if (WORKED_OUT.test(own)) return inner !== null && (!/^(?:stop|goal)-of/.test(own) || isHappening(inner));
  return NEEDS_INNER.test(own) ? inner !== null && EVENTS.test(own) : inner === null && (EVENTS.test(own) || PRICES.test(own) || MEASURES.test(own));
};
/** Something that is so or not, rather than a number */
/** What can be picked from a menu. Words can ask for more. */
export const MENU_SHAPES: string[] = ['double', 'shoulders', 'triangle', 'flag', 'wedge', 'block', 'zone', 'gapback', 'fib', 'linebreak', 'linebounce', 'swings', 'wave.3', 'wave.5', 'round.bounce', 'round.break', 'absorb', 'pin', 'star', 'soldiers'].flatMap(shape => ['up', 'down'].map(way => `find-${shape.replace(/(?=\.)|$/, `-${way}`)}`));

export const isHappening = (ref: string): boolean => EVENTS.test(split(ref).own);
/** Stays so for a while, unlike an event */
export const isLasting = (ref: string): boolean => /^(?:find-(?:swings-(?:up|down)(?!\.)|hafull|flow|absorb|round-(?:up|down)\.near)|streak|hastreak|closes|is)-/.test(ref);
export const isFoundPrice = (ref: string): boolean => { const { own } = split(ref); return PRICES.test(own) || EVENTS.test(own) || /^(?:stop|goal)-of/.test(own); };

const SWAP: Record<string, string> = { over: 'under', under: 'over', vah: 'val', val: 'vah', buyvol: 'sellvol', sellvol: 'buyvol', rises: 'falls', falls: 'rises', upper: 'lower', lower: 'upper', up: 'down', down: 'up', high: 'low', low: 'high', asc: 'desc', desc: 'asc', rising: 'falling', falling: 'rising' };
const swap = (text: string, pattern: RegExp) => text.replace(pattern, word => SWAP[word]);
/** The same for the other side of the market. */
export const mirrorFound = (ref: string, mirrorInner: (ref: string) => string): string => {
  const size = /~\d+$/.exec(ref)?.[0] ?? '';
  const { own, inner } = split(ref);
  const back = `${inner === null ? '' : `|${mirrorInner(inner)}`}${size}`;
  if (/^(?:atrs|pcts|plus)@/.test(own)) return own.replace(/@(-?)/, (_, minus) => (minus ? '@' : '@-')) + back;
  if (/^times@/.test(own) && /absdelta$/.test(inner ?? '')) return own.replace(/@(-?)/, (_, minus) => (minus ? '@' : '@-')) + back;
  if (/^(?:minof|maxof)@/.test(own)) return own.replace(/minof|maxof/, m => (m === 'minof' ? 'maxof' : 'minof')) + back;
  if (/^find-/.test(own)) return swap(own, /(?<=-)(?:up|down)\b|(?<=\.)(?:asc|desc|rising|falling|high|low)\b/g) + back;
  if (/^(?:streak|hastreak|closes)-/.test(own)) return swap(own, /up|down/) + back;
  if (/^(?:pivot|cam)-[rs]/.test(own)) return own.replace(/-[rs]/, m => (m === '-r' ? '-s' : '-r')) + back;
  if (/^(?:round-|vah|val|buyvol|sellvol|rises|falls|regline)/.test(own)) return swap(own, /over|under|vah|val|buyvol|sellvol|rises|falls|upper|lower/) + back;
  if (/^(?:ha-|week|month|today|swing|span|mother|narrow|from|(?:mon|tue|wed|thu|fri|sat|sun)day)/.test(own)) return swap(own, /high|low/) + back;
  return own + back;
};

const SPANS: Record<string, string> = {
  '0.480.Europe/London': 'Asian session', '480.780.Europe/London': 'London session', '480.1020.America/New_York': 'New York session',
};
export const SPAN_OF: Record<string, string> = Object.fromEntries(Object.entries(SPANS).map(([span, name]) => [name, span]));
const clock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const placeName = (zone: string) => (zone === 'UTC' ? 'UTC' : `${zone.split('/').pop()!.replace(/_/g, ' ')} time`);
const HARMONICS: Record<string, string> = { any: 'harmonic', gartley: 'Gartley', bat: 'Bat', butterfly: 'Butterfly', crab: 'Crab', cypher: 'Cypher', abcd: 'ABCD' };
const pct = (ratio: string) => String(Number(ratio));

/** In words. `nameOf` names the ref that it is worked out from. */
export const foundName = (ref: string, nameOf: (ref: string) => string): string => {
  const { own, inner } = split(ref);
  const event = EVENTS.exec(own);
  const innerName = inner === null ? '' : nameOf(inner);
  const inside = innerName.replace(/^(Price|Open|High|Low|Volume|Highest|Lowest|Previous|Yesterday|Average|Last|This|Opening|Range|Size|Middle|Daily|One|The|Today)\b/, w => w.toLowerCase());
  if (event) {
    const [, shape, way, param, candle, size, run, runWay, count, minute, zone] = event;
    if (shape) {
      const base = SHAPES[shape][way === 'up' ? 0 : 1];
      if (shape === 'fib') { const [from, to] = (param ?? '0.5-0.618').split('-'); return `${base} the Fib ${to ? `${pct(from)} to ${pct(to)} zone` : `${pct(from)} level`}`; }
      if (shape === 'triangle') return `${base} ${{ asc: 'an ascending triangle', desc: 'a descending triangle', sym: 'a symmetrical triangle' }[param ?? ''] ?? 'a triangle'}`;
      if (shape === 'wedge') return `${base} ${param === 'rising' ? 'a rising wedge' : param === 'falling' ? 'a falling wedge' : 'a wedge'}`;
      if (shape === 'swings' && param) return `Price makes a ${param === 'high' ? (way === 'up' ? 'higher high' : 'lower high') : way === 'up' ? 'higher low' : 'lower low'}`;
      if (shape === 'round') {
        const [what, step] = (param ?? 'break').split('-');
        const number = `a round number${step ? ` (every ${Number(step)})` : ''}`;
        return what === 'near' ? `Price is at ${number}` : what === 'bounce' ? `Price ${way === 'up' ? 'bounces up from' : 'turns down at'} ${number}` : `Price closes ${way === 'up' ? 'above' : 'below'} ${number}`;
      }
      if (shape === 'wave') {
        const isUp = way === 'up';
        return param === '5' ? `Elliott wave 5 ${isUp ? 'up' : 'down'} begins` : param === 'end' ? `Five Elliott waves ${isUp ? 'down' : 'up'} are complete` : param === 'c' ? `ABC correction ${isUp ? 'down' : 'up'} is complete` : `Elliott wave 3 ${isUp ? 'up' : 'down'} begins`;
      }
      if (shape === 'harmonic') return `${way === 'up' ? 'Bullish' : 'Bearish'} ${HARMONICS[param ?? 'any'] ?? 'harmonic'} pattern ${base}`;
      return inner === null ? base : `${base} ${inside}`;
    }
    if (candle) return candle === 'inside' ? 'Inside bar' : candle === 'outside' ? 'Outside bar' : `Narrowest candle of the last ${size ?? 7}`;
    if (run) return run === 'closes' ? `${count} ${runWay === 'up' ? 'higher' : 'lower'} closes in a row` : `${count} ${runWay === 'up' ? 'green' : 'red'} ${run === 'hastreak' ? 'Heikin Ashi ' : ''}candles in a row`;
    return `It is ${clock(Number(minute))} ${placeName(zone)}`;
  }
  const made = WORKED_OUT.exec(own);
  if (made) {
    const [, kind, amount, edge, ratio] = made;
    const n = Math.abs(Number(amount));
    const isBelow = Number(amount) < 0;
    if (edge === 'goal' && ratio) return Number(ratio) < 1 ? `The Fib ${Number((1 - Number(ratio)).toFixed(3))} level` : `The Fib ${ratio} extension`;
    if (edge) return edge === 'stop' ? `the far side of it (${innerName.replace(/^./, c => c.toLowerCase())})` : `The target of “${innerName.replace(/^./, c => c.toLowerCase())}”`;
    switch (kind) {
      case 'atrs': return `${n} average ${n === 1 ? 'candle' : 'candles'} ${isBelow ? 'below' : 'above'} ${inside}`;
      case 'slope': return `The move of ${inside} over ${n} candles, in average candles,`;
      case 'sizeof': return inside.replace(/^Difference/i, 'The distance');
      case 'plus': return `${n} ${isBelow ? 'below' : 'above'} ${inside}`;
      case 'pcts': return `${n}% ${isBelow ? 'below' : 'above'} ${inside}`;
      case 'times': return `${isBelow ? 'minus ' : ''}${n} times ${inside}`;
      case 'ago': return n === 1 ? `The ${inside.replace(/^price$/, 'close')} one candle earlier` : `The ${inside.replace(/^price$/, 'close')} ${n} candles earlier`;
      case 'avgof': return `The average of ${inside} over ${n} candles`;
      default: return `${kind === 'minof' ? 'The lowest' : 'The highest'} ${inside} of the ${n} candles before`;
    }
  }
  const change = /^change@(\d+)(s?)$/.exec(own);
  if (change) {
    const n = Number(change[1]);
    const time = !change[2] ? `${n} ${n === 1 ? 'candle' : 'candles'}` : n % 86400 === 0 && n > 86400 ? `${n / 86400} days` : n % 3600 === 0 ? `${n / 3600} ${n === 3600 ? 'hour' : 'hours'}` : `${n / 60} minutes`;
    return `Price change over ${time}, in %,`;
  }
  const from = /^from(high|low)@(\d+)$/.exec(own);
  if (from) return `Distance from the ${from[1] === 'high' ? 'highest high' : 'lowest low'} of ${from[2]} candles, in %,`;
  const width = /^width@(\d+)$/.exec(own);
  if (width) return `Range of the ${width[1]} candles before, in average candles,`;
  const span = /^span-(far-)?(high|low|mid)\.(\d+)\.(\d+)\.(.+)$/.exec(own);
  if (span) {
    const [, far, edge, a, b, zone] = span;
    const named = SPANS[`${a}.${b}.${zone}`];
    const range = named ?? `${clock(Number(a))} to ${clock(Number(b))} range (${placeName(zone)})`;
    return far ? `One range ${edge === 'high' ? 'above' : 'below'} the ${range}` : `${{ high: 'High', low: 'Low', mid: 'Middle' }[edge]} of the ${range}`;
  }
  const round = /^round-(over|under)(?:@(.+))?$/.exec(own);
  if (round) return `The round number ${round[1] === 'over' ? 'above' : 'below'} price${round[2] ? `, in steps of ${round[2]}` : ''}`;
  const volume = /^(poc|vah|val)(?:@(\d+))?$/.exec(own);
  if (volume) return `${{ poc: 'Point of control', vah: 'Value area high', val: 'Value area low' }[volume[1]]} of ${volume[2] ? `the last ${volume[2]} candles` : 'the day before'}`;
  const weekday = /^((?!to)\w+day)(high|low)$/.exec(own);
  if (weekday) return `${weekday[1].replace(/^./, l => l.toUpperCase()).replace(/^(Tue|Wed|Thu|Sat)/, d => ({ Tue: 'Tues', Wed: 'Wednes', Thu: 'Thurs', Sat: 'Satur' }[d]!))}’s ${weekday[2]}`;
  const regression = /^regline-(upper|lower|middle)@(\d+)$/.exec(own);
  if (regression) return `${{ upper: 'Upper', lower: 'Lower', middle: 'Middle' }[regression[1]]} line of the regression channel of ${regression[2]} candles`;
  const many = /^(rises|falls)@(\d+)$/.exec(own);
  if (many) return `Number of ${many[1] === 'rises' ? 'green' : 'red'} candles in the last ${many[2]}`;
  const turn = /^swing(high|low)@(\d+)$/.exec(own);
  if (turn) return `${turn[1] === 'high' ? 'Highest high' : 'Lowest low'} of the last ${turn[2]} candles`;
  if (own.startsWith('mid@')) return `Middle of the last ${own.slice(4)} candles`;
  if (own.startsWith('cam-')) return `Camarilla ${own.slice(4).toUpperCase()}`;
  const narrow = /^narrow-(high|low)@(\d+)$/.exec(own);
  if (narrow) return `${narrow[1] === 'high' ? 'High' : 'Low'} of the narrowest candle of ${narrow[2]}`;
  return ({
    jump: 'Opening gap, in %,', delta: 'Delta (bought less sold)', absdelta: 'The size of the delta', deltapct: 'Share of the volume that was bought, in %,', cvd: 'Cumulative delta', buyvol: 'Buying volume', sellvol: 'Selling volume', size: 'Size of the candle', todayhigh: 'Today’s high so far', todaylow: 'Today’s low so far', 'ha-open': 'Heikin Ashi open', 'ha-close': 'Heikin Ashi close', 'ha-high': 'Heikin Ashi high', 'ha-low': 'Heikin Ashi low', weekhigh: 'Last week’s high', weeklow: 'Last week’s low',
    monthhigh: 'Last month’s high', monthlow: 'Last month’s low', dayopen: 'Today’s open', weekopen: 'This week’s open', 'mother-high': 'High of the mother bar', 'mother-low': 'Low of the mother bar', 'pivot-p': 'Daily pivot point',
  } as Record<string, string>)[own] ?? `Daily pivot ${own.slice(6).toUpperCase()}`;
};

// --- Tools -------------------------------------------------------------------

/** A line or box that shows what was found, in the candles that it was found in */
export type Sketch = { from: number; to: number; low: number; high: number; label: string } | { from: number; to: number; price: number; endPrice: number; label: string };
export interface Found {
  /** The candle at whose close it is known */
  at: number;
  /** Where it would be wrong */
  stop: number;
  /** How far it usually goes */
  goal?: number;
  /** The start and the end of the move that a Fib is drawn over */
  leg?: [number, number];
  shapes: Sketch[];
}
interface Pivot { i: number; price: number; known: number }
interface Tools { c: Candle[]; usual: Float64Array; highs: (k: number) => Pivot[]; lows: (k: number) => Pivot[] }

const IMPULSE_CANDLES = 5;
const IMPULSE_SIZE = 3; // average candles
/**
 * The candle that an impulse move began with, when this candle completes one: price went at least three average candles
 * one way within five candles, and kept most of that. Null without one.
 */
export const impulseFrom = (candles: Candle[], i: number, isUp: boolean): number | null => {
  const side = isUp ? 1 : -1;
  for (let start = i; start > i - IMPULSE_CANDLES && start >= 14; start--) {
    const move = side * (candles[i].close - candles[start].open);
    if (move <= 0) continue;
    let [high, low] = [-Infinity, Infinity];
    for (let k = start; k <= i; k++) { high = Math.max(high, candles[k].high); low = Math.min(low, candles[k].low); }
    if (move < (high - low) * 0.7) continue;
    let usual = 0;
    for (let k = start - 14; k < start; k++) usual += (candles[k].high - candles[k].low) / 14;
    if (usual > 0 && move >= usual * IMPULSE_SIZE) return start;
  }
  return null;
};

/** The size of a usual candle: the average of the last 14, this one included */
const usualOf = (c: Candle[]): Float64Array => {
  const usual = new Float64Array(c.length);
  let sum = 0;
  for (let i = 0; i < c.length; i++) {
    sum += c[i].high - c[i].low;
    if (i >= 14) sum -= c[i - 14].high - c[i - 14].low;
    usual[i] = sum / Math.min(i + 1, 14);
  }
  return usual;
};
/** Highs that no candle within `k` of them went past. They are known `k` candles later. */
const pivotsOf = (c: Candle[], k: number, isHigh: boolean): Pivot[] => {
  const side = isHigh ? 1 : -1;
  const price = (i: number) => side * (isHigh ? c[i].high : c[i].low);
  const found: Pivot[] = [];
  for (let i = k; i + k < c.length; i++) {
    const own = price(i);
    let isPivot = true;
    for (let j = 1; j <= k && isPivot; j++) isPivot = own > price(i - j) && own >= price(i + j);
    if (isPivot) found.push({ i, price: side * own, known: i + k });
  }
  return found;
};
const toolsOf = (c: Candle[]): Tools => {
  const kept = new Map<string, Pivot[]>();
  const pivots = (k: number, isHigh: boolean) => { const key = `${k}${isHigh}`; if (!kept.has(key)) kept.set(key, pivotsOf(c, k, isHigh)); return kept.get(key)!; };
  return { c, usual: usualOf(c), highs: k => pivots(k, true), lows: k => pivots(k, false) };
};
/** The market upside down, so that each thing only has to be found one way up. */
const flip = (c: Candle[]): Candle[] => c.map(k => ({ ...k, open: -k.open, close: -k.close, high: -k.low, low: -k.high, ...(k.bought === undefined ? {} : { bought: k.volume - k.bought }) }));

interface Kept { last: number; up: Tools; down?: Tools; found: Map<string, Found[]> }
const known = new WeakMap<Candle[], Kept>();
const keptFor = (candles: Candle[]): Kept => {
  let kept = known.get(candles);
  const last = candles[candles.length - 1]?.close ?? 0;
  if (!kept || kept.up.usual.length !== candles.length || kept.last !== last) known.set(candles, kept = { last, up: toolsOf(candles), found: new Map() });
  return kept;
};

const lineThrough = (a: Pivot, b: Pivot) => { const slope = (b.price - a.price) / (b.i - a.i); return (i: number) => a.price + (i - a.i) * slope; };
const along = (line: (i: number) => number, from: number, to: number, label: string): Sketch => ({ from, to, price: line(from), endPrice: line(to), label });
const level = (price: number, from: number, to: number, label: string): Sketch => ({ from, to, price, endPrice: price, label });
/** The first close above a line from when it is known, before one below the floor */
const firstAbove = ({ c }: Tools, from: number, until: number, line: (i: number) => number, floor: (i: number) => number): number => {
  for (let i = from; i <= Math.min(until, c.length - 1); i++) {
    if (c[i].close < floor(i)) return -1;
    if (c[i].close > line(i)) return i;
  }
  return -1;
};
/** One of each moment, in order */
const inOrder = (found: Found[]): Found[] => {
  const at = new Map<number, Found>();
  found.forEach(f => { if (!at.has(f.at)) at.set(f.at, f); });
  return [...at.values()].sort((a, b) => a.at - b.at);
};
const ROOM = 0.1; // usual candles between what was found and the stop behind it
const ZONE_LIFE = 300; // candles

// --- What can be found, all of it for a buy ------------------------------------

interface Zone { from: number; known: number; low: number; high: number }
const key = (z: Zone) => `${z.from}`;
const unique = (zones: Zone[]) => [...new Map(zones.slice().reverse().map(z => [key(z), z])).values()].reverse();

/** The last candle down before an impulse move up */
const blocksOf = ({ c }: Tools): Zone[] => {
  const zones: Zone[] = [];
  for (let i = 14; i < c.length; i++) {
    const start = impulseFrom(c, i, true);
    if (start === null) continue;
    for (let k = start; k >= Math.max(0, start - 3); k--) if (c[k].close < c[k].open) { zones.push({ from: k, known: i, low: c[k].low, high: c[k].high }); break; }
  }
  return unique(zones);
};
/** The small candles that an impulse move up came out of */
const basesOf = ({ c }: Tools): Zone[] => {
  const zones: Zone[] = [];
  for (let i = 14; i < c.length; i++) {
    const start = impulseFrom(c, i, true);
    if (start === null || start < 3) continue;
    const base = c.slice(start - 3, start);
    zones.push({ from: start - 3, known: i, low: Math.min(c[start].low, ...base.map(b => b.low)), high: Math.max(...base.map(b => Math.max(b.open, b.close))) });
  }
  return unique(zones);
};
const gapsOf = ({ c }: Tools): Zone[] => c.flatMap((k, i) => (i > 1 && k.low > c[i - 2].high ? [{ from: i - 2, known: i, low: c[i - 2].high, high: k.low }] : []));
/** The first time that price comes back into each zone and does not close through it */
const returns = ({ c, usual }: Tools, zones: Zone[], label: string): Found[] => zones.flatMap(z => {
  for (let i = z.known + 1; i < Math.min(c.length, z.known + ZONE_LIFE); i++) {
    if (c[i].close < z.low) return [];
    if (c[i].low <= z.high) return [{ at: i, stop: z.low - usual[i] * ROOM, shapes: [{ from: z.from, to: i, low: z.low, high: z.high, label }] }];
  }
  return [];
});
/** Zones of sellers that price closed above. From then on they hold price up. */
const broken = ({ c }: Tools, zones: Zone[]): Zone[] => zones.flatMap(z => {
  for (let i = z.known + 1; i < Math.min(c.length, z.known + ZONE_LIFE); i++) if (c[i].close > z.high) return [{ ...z, known: i }];
  return [];
});
const upsideDown = (zones: Zone[]): Zone[] => zones.map(z => ({ ...z, low: -z.high, high: -z.low }));

const LINE_LIFE = 150; // candles
/** Lines over falling highs (or under rising lows) that no candle has closed through yet */
const linesOf = ({ c }: Tools, pivots: Pivot[], isOver: boolean) => pivots.flatMap((b, n) => {
  const side = isOver ? 1 : -1;
  for (let k = n - 1; k >= Math.max(0, n - 3); k--) {
    const a = pivots[k];
    if (b.i - a.i > LINE_LIFE || side * (a.price - b.price) <= 0) continue;
    const line = lineThrough(a, b);
    let isClean = true;
    for (let i = a.i + 1; i <= b.known && isClean; i++) isClean = side * (c[i].close - line(i)) <= 0;
    if (isClean) return [{ a, b, line, until: Math.min(c.length - 1, b.known + LINE_LIFE, (pivots[n + 1]?.known ?? Infinity) + LINE_LIFE / 3) }];
  }
  return [];
});
const lowestSince = (c: Candle[], from: number, to: number) => { let low = Infinity; for (let i = from; i <= to; i++) low = Math.min(low, c[i].low); return low; };
const highestSince = (c: Candle[], from: number, to: number) => { let high = -Infinity; for (let i = from; i <= to; i++) high = Math.max(high, c[i].high); return high; };

const lineBreaks = (t: Tools, isRetest: boolean): Found[] => linesOf(t, t.highs(5), true).flatMap(({ a, b, line, until }) => {
  const { c, usual } = t;
  const at = firstAbove(t, b.known + 1, until, line, () => -Infinity);
  if (at < 0) return [];
  const found = (i: number, stop: number): Found[] => [{ at: i, stop: stop - usual[i] * ROOM, shapes: [along(line, a.i, i, 'Trendline')] }];
  if (!isRetest) return found(at, lowestSince(c, b.i, at));
  for (let i = at + 1; i < Math.min(c.length, at + 50); i++) {
    if (c[i].close < line(i) - usual[i] * 0.25) return [];
    if (i > at + 1 && c[i].low <= line(i) + usual[i] * 0.15 && c[i].close >= line(i)) return found(i, Math.min(line(i), c[i].low));
  }
  return [];
});
const lineBounces = (t: Tools): Found[] => linesOf(t, t.lows(5), false).flatMap(({ a, b, line, until }) => {
  const { c, usual } = t;
  const found: Found[] = [];
  let isAway = true;
  for (let i = b.known + 1; i <= until; i++) {
    if (c[i].close < line(i)) break;
    if (c[i].low <= line(i) + usual[i] * 0.15) {
      if (isAway) found.push({ at: i, stop: Math.min(line(i), c[i].low) - usual[i] * 0.25, shapes: [along(line, a.i, i, 'Trendline')] });
      isAway = false;
    } else if (c[i].low > line(i) + usual[i]) isAway = true;
  }
  return found;
});

/** Moves up of some size, each with the candles after its high in which price stayed between its ends */
const fibs = (t: Tools, param: string): Found[] => {
  const { c, usual } = t;
  const [near, far = near] = param.split('-').map(Number);
  return t.highs(3).flatMap((high): Found[] => {
    let start = high.i;
    for (let i = high.i - 1; i >= Math.max(0, high.i - 120) && c[i].high <= high.price; i--) if (c[i].low < c[start].low) start = i;
    const low = c[start].low;
    const size = high.price - low;
    if (start === high.i || size < usual[high.i] * 4) return [];
    const at = (ratio: number) => high.price - size * ratio;
    let wasThere = false;
    for (let i = high.i + 1; i < Math.min(c.length, high.i + 120); i++) {
      if (c[i].high > high.price || c[i].low < low) return [];
      if (c[i].low <= at(near)) wasThere = true;
      if (i >= high.known && wasThere && c[i].close >= at(far)) {
        const shapes: Sketch[] = [level(high.price, start, i, 'Fib 0'), near === far ? level(at(near), start, i, `Fib ${near}`) : { from: start, to: i, low: at(far), high: at(near), label: `Fib ${near} to ${far}` }, level(low, start, i, 'Fib 1')];
        return [{ at: i, stop: low - usual[i] * ROOM, goal: high.price, leg: [low, high.price], shapes }];
      }
    }
    return [];
  });
};

const bottoms = (t: Tools, count: number): Found[] => {
  const { c, usual } = t;
  const lows = t.lows(3);
  return lows.flatMap((last, n): Found[] => {
    for (let k = n - 1; k >= Math.max(0, n - 6); k--) {
      const first = lows[k];
      const near = usual[last.i] * 0.75;
      if (Math.abs(first.price - last.price) > near || last.i - first.i < 5 || last.i - first.i > 120) continue;
      const floor = Math.min(first.price, last.price);
      if (lowestSince(c, first.i, last.i) < floor - near / 3) continue;
      const middle = lows.slice(k + 1, n).find(p => Math.abs(p.price - last.price) <= near && p.i - first.i >= 5 && last.i - p.i >= 5);
      if (count === 3 && !middle) continue;
      const neck = highestSince(c, first.i, last.i);
      if (neck - Math.max(first.price, last.price) < usual[last.i] * 2.5) continue;
      const at = firstAbove(t, last.known, last.i + Math.max(20, last.i - first.i), () => neck, () => floor);
      if (at < 0) continue;
      return [{ at, stop: floor - usual[at] * ROOM, goal: neck + (neck - floor), shapes: [level(neck, first.i, at, ''), { from: first.i, to: last.i, low: floor, high: neck, label: count === 3 ? 'Triple' : 'Double' }] }];
    }
    return [];
  });
};

const shoulders = (t: Tools): Found[] => {
  const { c, usual } = t;
  return [3, 6].flatMap(k => {
    const lows = t.lows(k);
    return lows.flatMap((right, n): Found[] => {
      const [left, head] = [lows[n - 2], lows[n - 1]];
      if (!left || right.i - left.i > 160) return [];
      const size = usual[right.i];
      const peak = (a: Pivot, b: Pivot): Pivot => { let i = a.i; for (let j = a.i; j <= b.i; j++) if (c[j].high > c[i].high) i = j; return { i, price: c[i].high, known: b.known }; };
      const [one, two] = [peak(left, head), peak(head, right)];
      if (one.i >= two.i) return [];
      const line = lineThrough(one, two);
      const depth = line(head.i) - head.price;
      if (head.price > Math.min(left.price, right.price) - size * 0.5 || depth < size * 3 || Math.abs(left.price - right.price) > depth * 0.4 || Math.abs(one.price - two.price) > depth * 0.4) return [];
      const at = firstAbove(t, right.known, right.i + (right.i - left.i), line, () => right.price);
      return at < 0 ? [] : [{ at, stop: right.price - usual[at] * ROOM, goal: line(at) + depth, shapes: [along(line, left.i, at, 'Neckline'), { from: one.i, to: two.i, low: head.price, high: Math.max(one.price, two.price), label: 'Head' }] }];
    });
  });
};

/** The two highs and the two lows before a candle, and the lines through them */
const narrowing = (t: Tools, wants: (top: number, bottom: number) => boolean, label: string): Found[] => {
  const { c, usual } = t;
  return [3, 5].flatMap(k => {
    const [highs, lows] = [t.highs(k), t.lows(k)];
    const moments = [...new Set([...highs, ...lows].map(p => p.known))].sort((a, b) => a - b);
    let [h, l] = [-1, -1];
    const seen = new Set<string>();
    return moments.flatMap((now, n): Found[] => {
      while (h + 1 < highs.length && highs[h + 1].known <= now) h++;
      while (l + 1 < lows.length && lows[l + 1].known <= now) l++;
      if (h < 1 || l < 1) return [];
      const [h1, h2, l1, l2] = [highs[h - 1], highs[h], lows[l - 1], lows[l]];
      const start = Math.min(h1.i, l1.i);
      if (now - start > 120 || Math.max(h1.i, l1.i) >= Math.min(h2.i, l2.i)) return [];
      const [upper, lower] = [lineThrough(h1, h2), lineThrough(l1, l2)];
      const size = usual[now];
      const height = upper(start) - lower(start);
      // How far each side goes over the shape, in usual candles
      const [top, bottom] = [(upper(now) - upper(start)) / size, (lower(now) - lower(start)) / size];
      if (height < size * 2.5 || upper(now) - lower(now) > height * 0.85 || upper(now) <= lower(now) || !wants(top, bottom)) return [];
      const at = firstAbove(t, now, Math.min(moments[n + 1] ?? Infinity, now + 40), upper, lower);
      const id = `${at}`;
      if (at < 0 || seen.has(id)) return [];
      seen.add(id);
      return [{ at, stop: Math.min(l2.price, lower(at)) - usual[at] * ROOM, goal: upper(at) + height, shapes: [along(upper, h1.i, at, label), along(lower, l1.i, at, '')] }];
    });
  });
};
const isFlat = (n: number) => Math.abs(n) <= 0.75;
const triangles = (t: Tools, kind: string) => narrowing(t, (top, bottom) => {
  const [isAsc, isDesc, isSym] = [isFlat(top) && bottom > 0.75, isFlat(bottom) && top < -0.75, top < -0.75 && bottom > 0.75];
  return kind === 'asc' ? isAsc : kind === 'desc' ? isDesc : kind === 'sym' ? isSym : isAsc || isDesc || isSym;
}, 'Triangle');
const wedges = (t: Tools, kind: string) => narrowing(t, (top, bottom) => {
  const [isFalling, isRising] = [top < -0.75 && bottom < -0.75, top > 0.75 && bottom > 0.75];
  return kind === 'falling' ? isFalling : kind === 'rising' ? isRising : isFalling || isRising;
}, 'Wedge');

/** A fast move up, a small pullback that slopes down or sideways, and a close above its upper side */
const flags = ({ c, usual }: Tools): Found[] => c.flatMap((pole, top): Found[] => {
  const first = top - 8;
  if (first < 14 || highestSince(c, first, top) > pole.high || (c[top + 1] && c[top + 1].high > pole.high)) return [];
  let start = top;
  for (let i = first; i <= top; i++) if (c[i].low <= c[start].low) start = i;
  const size = pole.high - c[start].low;
  if (size < usual[first] * 4) return [];
  let slope = -Infinity; // from the top over the highs that follow it
  let low = Infinity;
  for (let i = top + 1; i < Math.min(c.length, top + 30); i++) {
    const line = (k: number) => pole.high + (k - top) * slope;
    if (i > top + 4 && c[i].close > line(i) && low < pole.high - usual[top] * 0.75) {
      return [{ at: i, stop: low - usual[i] * ROOM, goal: line(i) + size, shapes: [{ from: start, to: top, price: c[start].low, endPrice: pole.high, label: 'Pole' }, along(line, top, i, 'Flag'), { from: top, to: i, low, high: pole.high, label: '' }] }];
    }
    low = Math.min(low, c[i].low);
    if (low < pole.high - size * 0.5 || c[i].high > pole.high) return [];
    if (i > top + 1) slope = Math.max(slope, (c[i].high - pole.high) / (i - top));
  }
  return [];
});

const cups = (t: Tools): Found[] => {
  const { c, usual } = t;
  const highs = t.highs(5);
  return highs.flatMap((right, n): Found[] => {
    for (let k = n - 1; k >= Math.max(0, n - 12); k--) {
      const left = highs[k];
      const width = right.i - left.i;
      if (width < 20) continue;
      if (width > 250) break;
      let bottom = left.i;
      for (let i = left.i; i <= right.i; i++) if (c[i].low < c[bottom].low) bottom = i;
      const rim = Math.max(left.price, right.price);
      const depth = Math.min(left.price, right.price) - c[bottom].low;
      const place = (bottom - left.i) / width;
      if (depth < usual[right.i] * 4 || Math.abs(left.price - right.price) > depth * 0.2 || place < 0.25 || place > 0.75 || highestSince(c, left.i + 1, right.i - 1) > rim) continue;
      const floor = right.price - depth * 0.5;
      const at = firstAbove(t, right.known, right.i + width / 2, () => rim, () => floor);
      if (at < 0) continue;
      const handle = lowestSince(c, right.i + 1, at);
      return [{ at, stop: handle - usual[at] * ROOM, goal: rim + depth, shapes: [{ from: left.i, to: right.i, low: c[bottom].low, high: rim, label: 'Cup' }, { from: right.i, to: at, low: handle, high: rim, label: 'Handle' }] }];
    }
    return [];
  });
};

/** Price makes a lower low while the indicator makes a higher one. Hidden is the other way round. */
const divergences = (t: Tools, values: number[], isHidden: boolean): Found[] => {
  const { c, usual } = t;
  const lows = t.lows(3);
  const at = (i: number) => Math.min(...[i - 1, i, i + 1].map(k => values[k]).filter(Number.isFinite));
  return lows.flatMap((b, n): Found[] => {
    for (let k = n - 1; k >= Math.max(0, n - 3); k--) {
      const a = lows[k];
      if (b.i - a.i < 5) continue;
      if (b.i - a.i > 60) break;
      const [before, now] = [at(a.i), at(b.i)];
      if (!Number.isFinite(before) || !Number.isFinite(now)) continue;
      const isOne = isHidden ? b.price > a.price && now < before : b.price < a.price && now > before;
      if (!isOne || c[b.known].close < b.price) continue;
      return [{ at: b.known, stop: b.price - usual[b.known] * ROOM, shapes: [along(lineThrough(a, b), a.i, b.i, isHidden ? 'Hidden divergence' : 'Divergence')] }];
    }
    return [];
  });
};

const isNear = (n: number, wanted: number) => Math.abs(n - wanted) <= wanted * 0.08;
const isIn = (n: number, low: number, high: number) => n >= low * 0.95 && n <= high * 1.05;
const harmonics = (t: Tools, kind: string): Found[] => {
  const { usual } = t;
  const all = [...t.highs(3).map(p => ({ ...p, isHigh: true })), ...t.lows(3).map(p => ({ ...p, isHigh: false }))].sort((a, b) => a.known - b.known);
  const turns: typeof all = [];
  return all.flatMap((pivot): Found[] => {
    const last = turns[turns.length - 1];
    if (last?.isHigh === pivot.isHigh) {
      if (pivot.isHigh ? pivot.price <= last.price : pivot.price >= last.price) return [];
      turns[turns.length - 1] = pivot;
    } else turns.push(pivot);
    if (pivot.isHigh || turns.length < 4) return [];
    const [x, a, b, c, d] = turns.length > 4 ? turns.slice(-5) : [undefined, ...turns.slice(-4)];
    if (!a || !b || !c || !d || d.i - (x ?? a).i > 250) return [];
    const ab = a.price - b.price;
    const bc = (c.price - b.price) / ab;
    const isMatch = (name: string): boolean => {
      if (name === 'abcd') return isIn(bc, 0.382, 0.886) && isNear((c.price - d.price) / ab, 1) && d.price < b.price;
      if (!x) return false;
      const xa = a.price - x.price;
      const [first, end] = [ab / xa, (a.price - d.price) / xa];
      if (name === 'cypher') return isIn(first, 0.382, 0.618) && c.price > a.price && isIn((c.price - x.price) / xa, 1.13, 1.414) && isNear((c.price - d.price) / (c.price - x.price), 0.786);
      if (!isIn(bc, 0.382, 0.886)) return false;
      switch (name) {
        case 'gartley': return isNear(first, 0.618) && isNear(end, 0.786);
        case 'bat': return isIn(first, 0.382, 0.5) && isNear(end, 0.886);
        case 'butterfly': return isNear(first, 0.786) && isIn(end, 1.27, 1.618);
        case 'crab': return isIn(first, 0.382, 0.618) && isNear(end, 1.618);
        default: return false;
      }
    };
    const name = (kind === 'any' ? ['gartley', 'bat', 'butterfly', 'crab', 'cypher', 'abcd'] : [kind]).find(isMatch);
    if (!name) return [];
    const points = name === 'abcd' ? [a, b, c, d] : [x!, a, b, c, d];
    return [{
      at: d.known, stop: Math.min(d.price, name === 'abcd' ? d.price : x!.price) - usual[d.known] * 0.25, goal: d.price + (a.price - d.price) * 0.618,
      shapes: points.slice(1).map((p, i) => ({ from: points[i].i, to: p.i, price: points[i].price, endPrice: p.price, label: i === 0 ? HARMONICS[name] : '' })),
    }];
  });
};

/** The turns of a zigzag, as they become known. A turn that goes further the same way takes the place of the one before. */
const zigzag = (t: Tools, k: number, use: (turns: (Pivot & { isHigh: boolean })[]) => Found[]): Found[] => {
  const all = [...t.highs(k).map(p => ({ ...p, isHigh: true })), ...t.lows(k).map(p => ({ ...p, isHigh: false }))].sort((a, b) => a.known - b.known || a.i - b.i);
  const turns: typeof all = [];
  return all.flatMap(pivot => {
    const last = turns[turns.length - 1];
    if (last?.isHigh === pivot.isHigh) {
      if (pivot.isHigh ? pivot.price <= last.price : pivot.price >= last.price) return [];
      turns[turns.length - 1] = pivot;
    } else turns.push(pivot);
    return use(turns);
  });
};
/**
 * Elliott waves by their firm rules: wave 2 never goes back past the start of wave 1, wave 3 is never the shortest and
 * wave 4 never comes back into wave 1.
 */
const waves = (t: Tools, kind: string): Found[] => zigzag(t, 4, (turns): Found[] => {
  const { c, usual } = t;
  const last = turns[turns.length - 1];
  if (last.isHigh) return [];
  const at = last.known;
  const draw = (points: Pivot[], names: string[]): Sketch[] => points.slice(1).map((p, i) => ({ from: points[i].i, to: p.i, price: points[i].price, endPrice: p.price, label: names[i] }));
  const isBack = (part: number, whole: number, low: number, high: number) => part >= whole * low && part <= whole * high;
  if (kind === '3') {
    const [start, one, two] = turns.slice(-3);
    if (!two || one.price - start.price < usual[one.i] * 3 || two.price <= start.price || !isBack(one.price - two.price, one.price - start.price, 0.382, 0.9)) return [];
    const broke = firstAbove(t, at, at + 50, () => one.price, () => two.price);
    return broke < 0 ? [] : [{ at: broke, stop: two.price - usual[broke] * ROOM, goal: two.price + (one.price - start.price) * 1.618, shapes: draw([start, one, two], ['1', '2']) }];
  }
  if (kind === '5') {
    const [start, one, two, three, four] = turns.slice(-5);
    if (!four || c[at].close <= four.price) return [];
    const [first, third] = [one.price - start.price, three.price - two.price];
    const isOne = first >= usual[one.i] * 3 && two.price > start.price && three.price > one.price && third >= first && four.price > one.price && isBack(three.price - four.price, third, 0.14, 0.62);
    return isOne ? [{ at, stop: four.price - usual[at] * ROOM, goal: four.price + first, shapes: draw([start, one, two, three, four], ['1', '2', '3', '4']) }] : [];
  }
  if (kind === 'end') {
    // Five waves down, which a move up follows
    const [start, one, two, three, four, five] = turns.slice(-6);
    if (!five || c[at].close <= five.price) return [];
    const [first, third, fifth] = [start.price - one.price, two.price - three.price, four.price - five.price];
    const isOne = first >= usual[one.i] * 3 && two.price < start.price && three.price < one.price && four.price < one.price && five.price < three.price && third >= Math.min(first, fifth);
    return isOne ? [{ at, stop: five.price - usual[at] * ROOM, goal: four.price, shapes: draw([start, one, two, three, four, five], ['1', '2', '3', '4', '5']) }] : [];
  }
  const [start, top, a, b, end] = turns.slice(-5);
  if (!end || c[at].close <= end.price) return [];
  const isOne = top.price - start.price >= usual[top.i] * 4 && a.price > start.price && end.price > start.price && end.price < a.price && b.price < top.price && isBack(b.price - a.price, top.price - a.price, 0.3, 0.9);
  return isOne ? [{ at, stop: end.price - usual[at] * ROOM, goal: top.price, shapes: draw([top, a, b, end], ['A', 'B', 'C']) }] : [];
});

/** The prices on which people like to put their orders. Each candle counts from the last close, which they are above or below. */
export const roundStep = (price: number) => 10 ** (Math.floor(Math.log10(Math.abs(price))) - 1);
const rounds = ({ c, usual }: Tools, param: string): Found[] => {
  const [what, step] = param.split('-');
  return c.flatMap((k, i): Found[] => {
    if (i === 0) return [];
    const last = c[i - 1].close;
    const size = step ? Number(step) : roundStep(last);
    if (what === 'bounce') {
      const line = Number(((Math.ceil(last / size - 1e-9) - 1) * size).toPrecision(12));
      // From the last close down to the number, and back above it. One that opens further away can reach the next.
      return k.low <= line && k.close > line ? [{ at: i, stop: Math.min(k.low, line) - usual[i] * ROOM, goal: line + size, shapes: [level(line, Math.max(0, i - 10), i, 'Round number')] }] : [];
    }
    const line = Number(((Math.floor(last / size + 1e-9) + 1) * size).toPrecision(12));
    return k.close > line ? [{ at: i, stop: line - usual[i] * 0.5, goal: line + size, shapes: [level(line, Math.max(0, i - 10), i, 'Round number')] }] : [];
  });
};

/** Much more was sold than bought, and price closed higher all the same */
const absorptions = ({ c, usual }: Tools): Found[] => {
  const size = (k: Candle) => Math.abs(2 * (k.bought ?? NaN) - k.volume);
  return c.flatMap((k, i): Found[] => {
    if (i < 20 || k.bought === undefined || 2 * k.bought - k.volume >= 0 || k.close <= k.open) return [];
    const average = c.slice(i - 20, i).reduce((sum, one) => sum + size(one), 0) / 20;
    return size(k) >= average * 1.5 ? [{ at: i, stop: k.low - usual[i] * ROOM, shapes: [{ from: i, to: i, low: k.low, high: k.high, label: 'Absorption' }] }] : [];
  });
};

/** Price closes above a level, and later comes back to it and holds */
const retests = ({ c, usual }: Tools, levels: number[], isMoving: boolean): Found[] => {
  const found: Found[] = [];
  let at = -1;
  let price = NaN;
  for (let i = 1; i < c.length; i++) {
    if (at >= 0) {
      const now = isMoving ? levels[i] : price;
      if (i - at > 50 || c[i].close < now - usual[i] * 0.5) at = -1;
      else if (i > at + 1 && c[i].low <= now + usual[i] * 0.1 && c[i].close >= now) { found.push({ at: i, stop: Math.min(c[i].low, now) - usual[i] * 0.25, shapes: [level(now, at, i, 'Broken level')] }); at = -1; continue; }
    }
    if ((at < 0 || i - at > 10) && c[i].close > levels[i] && c[i - 1].close <= levels[i - 1]) { at = i; price = levels[i]; }
  }
  return found;
};

/**
 * Candle patterns that by the book need price to open away from the last close. Most markets here never stop trading,
 * so that the shape of the candles has to do without.
 */
const candlePatterns = ({ c, usual }: Tools, shape: string, param: string | undefined): Found[] => c.flatMap((k, i): Found[] => {
  if (i < 14) return [];
  const found = (count: number): Found[] => {
    const low = lowestSince(c, i - count + 1, i);
    return [{ at: i, stop: low - usual[i] * ROOM, shapes: [{ from: i - count + 1, to: i, low, high: highestSince(c, i - count + 1, i), label: '' }] }];
  };
  const body = (n: number) => c[n].close - c[n].open;
  const size = (n: number) => c[n].high - c[n].low;
  if (shape === 'star') {
    // A clear candle down, a small one at its end, and one up that closes past the middle of the first
    const [first, star] = [i - 2, i - 1];
    const isSmall = Math.abs(body(star)) <= (param === 'doji' ? size(star) * 0.1 : -body(first) * 0.35);
    return -body(first) >= usual[first] * 0.5 && isSmall && Math.max(c[star].open, c[star].close) <= c[first].close - body(first) * 0.4 && body(i) > 0 && k.close > (c[first].open + c[first].close) / 2 ? found(3) : [];
  }
  // A long wick under a small body at the top of the candle
  if (shape === 'pin') return size(i) >= usual[i] * 0.8 && Math.min(k.open, k.close) - k.low >= size(i) * 0.6 && k.high - Math.max(k.open, k.close) <= size(i) * 0.25 ? found(1) : [];
  if (shape === 'soldiers') {
    return [i - 2, i - 1, i].every(n => body(n) >= usual[n] * 0.4 && body(n) >= size(n) * 0.5 && c[n].high - c[n].close <= size(n) * 0.3
      && (n === i - 2 || (c[n].close > c[n - 1].close && c[n].open >= c[n - 1].open && c[n].open <= c[n - 1].close + usual[n] * 0.1))) ? found(3) : [];
  }
  // A doji inside the body of a clear candle down
  return -body(i - 1) >= usual[i - 1] * 0.7 && Math.abs(body(i)) <= size(i) * 0.1 && size(i) <= -body(i - 1) && Math.max(k.open, k.close) < c[i - 1].open && Math.min(k.open, k.close) >= c[i - 1].close ? found(2) : [];
});

/** All of one kind in these candles. `inner` are the values of the ref that it is about. */
export const findAll = (ref: string, candles: Candle[], inner?: number[]): Found[] => {
  const { own, inner: innerRef } = split(ref);
  const [, shape, way, param] = EVENTS.exec(own) ?? [];
  if (!shape) return [];
  const kept = keptFor(candles);
  const name = `${own}|${innerRef ?? ''}`;
  const before = innerRef?.includes(':') ? undefined : kept.found.get(name);
  if (before) return before;
  const isUp = way === 'up';
  if (!isUp) kept.down ??= toolsOf(flip(candles));
  const [t, other] = isUp ? [kept.up, () => (kept.down ??= toolsOf(flip(candles)))] : [kept.down!, () => kept.up];
  const lines = inner && !isUp ? inner.map(v => -v) : inner;
  const own2 = (p: string | undefined) => (isUp || !p ? p : SWAP[p] ?? p);
  const find = (): Found[] => {
    switch (shape) {
      case 'block': return returns(t, blocksOf(t), 'Order block');
      case 'breaker': return returns(t, broken(t, upsideDown(blocksOf(other()))), 'Breaker block');
      case 'zone': return returns(t, basesOf(t), isUp ? 'Demand zone' : 'Supply zone');
      case 'gapback': return returns(t, gapsOf(t), 'Fair value gap');
      case 'gapflip': return returns(t, broken(t, upsideDown(gapsOf(other()))), 'Broken gap');
      case 'linebreak': return lineBreaks(t, false);
      case 'lineretest': return lineBreaks(t, true);
      case 'linebounce': return lineBounces(t);
      case 'fib': return fibs(t, param ?? '0.5-0.618');
      case 'double': return bottoms(t, 2);
      case 'triple': return bottoms(t, 3);
      case 'shoulders': return shoulders(t);
      case 'triangle': return triangles(t, own2(param) ?? 'any');
      case 'wedge': return wedges(t, own2(param) ?? 'any');
      case 'flag': return flags(t);
      case 'cup': return cups(t);
      case 'pin': case 'star': case 'soldiers': case 'cross': return candlePatterns(t, shape, param);
      case 'div': return lines ? divergences(t, lines, false) : [];
      case 'hidden': return lines ? divergences(t, lines, true) : [];
      case 'wave': return waves(t, param ?? '3');
      case 'absorb': return absorptions(t);
      case 'round': return rounds(t, param ?? 'break');
      case 'harmonic': return harmonics(t, param ?? 'any');
      case 'retest': return lines ? retests(t, lines, Boolean(innerRef?.includes(':'))) : [];
      default: return [];
    }
  };
  const turn = (s: Sketch): Sketch => ('price' in s ? { ...s, price: -s.price, endPrice: -s.endPrice } : { ...s, low: -s.high, high: -s.low });
  let found = inOrder(find());
  if (!isUp) found = found.map(f => ({ at: f.at, stop: -f.stop, goal: f.goal === undefined ? undefined : -f.goal, leg: f.leg && [-f.leg[0], -f.leg[1]], shapes: f.shapes.map(turn) }));
  kept.found.set(name, found);
  return found;
};

// --- As values, one for each candle ---------------------------------------------

const heikinAshi = (c: Candle[]) => {
  let [open, close] = [NaN, NaN];
  return c.map((k, i) => {
    open = i === 0 ? (k.open + k.close) / 2 : (open + close) / 2;
    close = (k.open + k.high + k.low + k.close) / 4;
    return { open, close, high: Math.max(k.high, open, close), low: Math.min(k.low, open, close) };
  });
};
const deltaOf = (k: Candle) => 2 * (k.bought ?? NaN) - k.volume;

/**
 * At which prices the most was traded: yesterday, or in the last `length` candles. A candle does not tell at which of its
 * prices it traded how much, so its volume is spread over all of them.
 */
const profiles = (c: Candle[], length: number, wants: 'poc' | 'vah' | 'val'): number[] => {
  const ROWS = 48;
  const profile = (from: number, to: number): number => {
    const [low, high] = [lowestSince(c, from, to), highestSince(c, from, to)];
    const row = (high - low) / ROWS;
    if (!(row > 0)) return NaN;
    const rows = new Float64Array(ROWS);
    for (let i = from; i <= to; i++) {
      const [first, last] = [Math.max(0, Math.floor((c[i].low - low) / row)), Math.min(ROWS - 1, Math.floor((c[i].high - low) / row))];
      for (let n = first; n <= last; n++) rows[n] += c[i].volume / (last - first + 1);
    }
    const total = rows.reduce((sum, v) => sum + v, 0);
    if (!(total > 0)) return NaN;
    let top = 0;
    for (let n = 1; n < ROWS; n++) if (rows[n] > rows[top]) top = n;
    if (wants === 'poc') return low + (top + 0.5) * row;
    // The value area grows from there to the busier side until it has 70% of the volume
    let [under, over, sum] = [top, top, rows[top]];
    while (sum < total * 0.7) {
      const [below, above] = [under > 0 ? rows[under - 1] : -1, over < ROWS - 1 ? rows[over + 1] : -1];
      if (above >= below) sum += rows[++over]; else sum += rows[--under];
    }
    return wants === 'vah' ? low + (over + 1) * row : low + under * row;
  };
  if (length > 0) return c.map((_, i) => (i < length ? NaN : profile(i - length, i - 1)));
  let [start, value] = [0, NaN];
  let isWhole = c.length > 0 && c[0].time % 86400 === 0;
  return c.map((k, i) => {
    if (i > 0 && dayOf(k.time) !== dayOf(c[i - 1].time)) { value = isWhole ? profile(start, i - 1) : NaN; isWhole = true; start = i; }
    return value;
  });
};

/** The high, low, open and close of the day, week or month before each candle */
const before = (c: Candle[], periodOf: (time: number) => number) => {
  let period = NaN;
  // Prices can start in the middle of a period, which then says nothing about all of it
  let isWhole = c.length > 0 && periodOf(c[0].time - secondsOf(c)) !== periodOf(c[0].time);
  const unknown = { high: NaN, low: NaN, close: NaN, open: NaN };
  let now = { high: NaN, low: NaN, close: NaN, open: NaN };
  let last = now;
  return c.map(k => {
    const own = periodOf(k.time);
    if (own !== period) { [period, last] = [own, Number.isNaN(period) || isWhole ? now : unknown]; isWhole = isWhole || !Number.isNaN(now.close); now = { high: k.high, low: k.low, close: k.close, open: k.open }; }
    now = { ...now, high: Math.max(now.high, k.high), low: Math.min(now.low, k.low), close: k.close };
    return { last, open: isWhole ? now.open : NaN };
  });
};
const dayOf = (time: number) => Math.floor(time / 86400);
const weekOf = (time: number) => Math.floor((time / 86400 + 3) / 7); // Monday is the first day
const monthOf = (time: number) => { const d = new Date(time * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
const secondsOf = (c: Candle[]) => { let least = Infinity; for (let i = 1; i < Math.min(c.length, 60); i++) least = Math.min(least, c[i].time - c[i - 1].time); return Number.isFinite(least) ? least : 60; };

/** The high and the low between two times of the day, once that time is over. A short range, as at an opening, counts for the rest of a trading day. */
const span = (c: Candle[], from: number, to: number, zone: string) => {
  const length = (to - from + 1440) % 1440 || 1440;
  const life = length <= 60 ? 390 : 1440;
  const seconds = secondsOf(c);
  if (seconds > length * 60) return c.map(() => ({ high: NaN, low: NaN }));
  let now: { high: number; low: number } | null = null;
  let known = { high: NaN, low: NaN, since: 0 };
  return c.map((k, i) => {
    const passed = (clockIn(zone, k.time).minute - from + 1440) % 1440;
    if (passed < length) {
      const isNew = i === 0 || (clockIn(zone, c[i - 1].time).minute - from + 1440) % 1440 > passed || k.time - c[i - 1].time > length * 60;
      // A day that the prices start in the middle of is left out
      if (isNew) now = passed * 60 < seconds ? { high: k.high, low: k.low } : null;
      else if (now) now = { high: Math.max(now.high, k.high), low: Math.min(now.low, k.low) };
      return { high: NaN, low: NaN };
    }
    if (now) { known = { ...now, since: k.time }; now = null; }
    return k.time - known.since < life * 60 ? known : { high: NaN, low: NaN };
  });
};

const carried = (c: Candle[], found: Found[], price: (f: Found) => number | undefined): number[] => {
  let n = 0;
  let value = NaN;
  return c.map((_, i) => { while (n < found.length && found[n].at <= i) value = price(found[n++]) ?? NaN; return value; });
};
const flagged = (c: Candle[], is: (i: number) => boolean): number[] => c.map((_, i) => (is(i) ? 1 : 0));

/** The value of a ref on each candle: a price, or 1 on the candles where it happens. */
export const foundValues = (ref: string, candles: Candle[], innerValues: (ref: string) => number[]): number[] => {
  const c = candles;
  const { own, inner } = split(ref);
  const event = EVENTS.exec(own);
  if (event) {
    const [, shape, way, param, candle, size, run, runWay, count, minute, zone] = event;
    const side = way === 'up' || runWay === 'up' ? 1 : -1;
    if (shape === 'swings' && param) {
      // The moment that a new turn is known
      const turns = pivotsOf(c, 3, param === 'high');
      const at = new Set(turns.filter((p, n) => n > 0 && side * (p.price - turns[n - 1].price) > 0).map(p => p.known));
      return flagged(c, i => at.has(i));
    }
    if (shape === 'swings') {
      const [highs, lows] = [pivotsOf(c, 3, true), pivotsOf(c, 3, false)];
      let [h, l] = [-1, -1];
      return c.map((_, i) => {
        while (h + 1 < highs.length && highs[h + 1].known <= i) h++;
        while (l + 1 < lows.length && lows[l + 1].known <= i) l++;
        return h > 0 && l > 0 && side * (highs[h].price - highs[h - 1].price) > 0 && side * (lows[l].price - lows[l - 1].price) > 0 ? 1 : 0;
      });
    }
    if (shape === 'flow') return flagged(c, i => side * deltaOf(c[i]) > 0);
    if (shape === 'round' && param?.startsWith('near')) {
      const usual = usualOf(c);
      const step = param.split('-')[1];
      const [over, under] = ['over', 'under'].map(edge => foundValues(`round-${edge}${step ? `@${step}` : ''}`, c, innerValues));
      return flagged(c, i => over[i] - c[i].close <= usual[i] * 0.5 || c[i].close - under[i] <= usual[i] * 0.5);
    }
    if (shape === 'hafull') {
      const ha = heikinAshi(c);
      return flagged(c, i => side * (ha[i].close - ha[i].open) > 0 && (side > 0 ? ha[i].open - ha[i].low : ha[i].high - ha[i].open) <= (ha[i].high - ha[i].low) * 0.01);
    }
    if (shape) {
      const at = new Set(findAll(ref, c, inner === null ? undefined : innerValues(inner)).map(f => f.at));
      return flagged(c, i => at.has(i));
    }
    if (candle === 'inside') return flagged(c, i => i > 0 && c[i].high <= c[i - 1].high && c[i].low >= c[i - 1].low && c[i].high - c[i].low < c[i - 1].high - c[i - 1].low);
    if (candle === 'outside') return flagged(c, i => i > 0 && c[i].high > c[i - 1].high && c[i].low < c[i - 1].low);
    if (candle) return flagged(c, i => isNarrow(c, i, Number(size ?? 7)));
    if (run) {
      const ha = run === 'hastreak' ? heikinAshi(c) : null;
      let length = 0;
      return c.map((k, i) => {
        const move = ha ? ha[i].close - ha[i].open : run === 'closes' ? (i > 0 ? k.close - c[i - 1].close : 0) : k.close - k.open;
        length = side * move > 0 ? length + 1 : 0;
        return length >= Number(count) ? 1 : 0;
      });
    }
    // A trade opens as the next candle does, so this is the last candle before that time
    const seconds = secondsOf(c);
    return flagged(c, i => { const left = (Number(minute) - clockIn(zone, c[i].time).minute + 1440) % 1440; return left > 0 && left * 60 <= seconds; });
  }
  const made = WORKED_OUT.exec(own);
  if (made && inner !== null) {
    const [, kind, text, edge, ratio] = made;
    if (edge) {
      const about = split(inner).inner;
      const found = findAll(inner, c, about === null ? undefined : innerValues(about));
      return carried(c, found, f => (edge === 'stop' ? f.stop : ratio && f.leg ? f.leg[0] + (f.leg[1] - f.leg[0]) * Number(ratio) : f.goal));
    }
    const values = innerValues(inner);
    const n = Number(text);
    if (kind === 'atrs') { const usual = usualOf(c); return values.map((v, i) => v + n * usual[i]); }
    if (kind === 'plus') return values.map(v => v + n);
    if (kind === 'slope') { const usual = usualOf(c); return values.map((v, i) => Math.abs(v - (values[i - n] ?? NaN)) / usual[i]); }
    if (kind === 'sizeof') return values.map(Math.abs);
    if (kind === 'pcts') return values.map(v => v * (1 + n / 100));
    if (kind === 'times') return values.map(v => v * n);
    if (kind === 'ago') return values.map((_, i) => values[i - n] ?? NaN);
    return values.map((_, i) => {
      // An average has the candle itself in it. The lowest and highest are those of the candles before.
      const window = kind === 'avgof' ? values.slice(Math.max(0, i - n + 1), i + 1) : values.slice(Math.max(0, i - n), i);
      if (window.length < n || !window.every(Number.isFinite)) return NaN;
      return kind === 'avgof' ? window.reduce((a, b) => a + b, 0) / n : kind === 'minof' ? Math.min(...window) : Math.max(...window);
    });
  }
  const change = /^change@(\d+)(s?)$/.exec(own);
  if (change) {
    const n = Number(change[1]);
    let j = -1;
    return c.map((k, i) => {
      if (change[2]) { while (j + 1 < i && c[j + 1].time <= k.time - n) j++; } else j = i - n;
      return j < 0 ? NaN : (k.close / c[j].close - 1) * 100;
    });
  }
  const from = /^from(high|low)@(\d+)$/.exec(own);
  if (from) return c.map((k, i) => (i < Number(from[2]) ? NaN : (k.close / (from[1] === 'high' ? highestSince(c, i - Number(from[2]), i) : lowestSince(c, i - Number(from[2]), i)) - 1) * 100));
  if (own === 'size') return c.map(k => k.high - k.low);
  const width = /^width@(\d+)$/.exec(own);
  if (width) {
    const n = Number(width[1]);
    const usual = usualOf(c);
    return c.map((_, i) => (i <= n ? NaN : (highestSince(c, i - n, i - 1) - lowestSince(c, i - n, i - 1)) / usual[i - 1]));
  }
  const today = /^today(high|low)$/.exec(own)?.[1];
  if (today) {
    let [day, edge] = [NaN, NaN];
    const isWhole = c.length > 0 && c[0].time % 86400 === 0;
    return c.map(k => {
      if (dayOf(k.time) !== day) [day, edge] = [dayOf(k.time), NaN];
      const known = isWhole || day !== dayOf(c[0].time) ? edge : NaN;
      edge = Number.isNaN(edge) ? k[today as 'high' | 'low'] : today === 'high' ? Math.max(edge, k.high) : Math.min(edge, k.low);
      return known;
    });
  }
  if (own === 'jump') return c.map((k, i) => (i === 0 ? NaN : (k.open / c[i - 1].close - 1) * 100));
  const ha = /^ha-(open|high|low|close)$/.exec(own)?.[1] as 'open' | 'high' | 'low' | 'close' | undefined;
  if (ha) return heikinAshi(c).map(k => k[ha]);
  const period = /^(day|week|month)(high|low|open)$/.exec(own);
  if (period) {
    const days = before(c, period[1] === 'day' ? dayOf : period[1] === 'week' ? weekOf : monthOf);
    return days.map(d => (period[2] === 'open' ? d.open : d.last[period[2] as 'high' | 'low']));
  }
  const middle = Number(/^mid@(\d+)$/.exec(own)?.[1] ?? 0);
  if (middle) return c.map((_, i) => (i < middle ? NaN : (highestSince(c, i - middle, i - 1) + lowestSince(c, i - middle, i - 1)) / 2));
  const camarilla = /^cam-([rs])([1-4])$/.exec(own);
  if (camarilla) return before(c, dayOf).map(({ last: { high, low, close } }) => close + (camarilla[1] === 'r' ? 1 : -1) * (high - low) * 1.1 / [12, 6, 4, 2][Number(camarilla[2]) - 1]);
  const round = /^round-(over|under)(?:@(.+))?$/.exec(own);
  if (round) {
    return c.map(({ close }) => {
      const step = round[2] ? Number(round[2]) : roundStep(close);
      const place = close / step;
      // A close on a round number has the next one above it and the one before below it
      return Number(((round[1] === 'over' ? Math.floor(place + 1e-9) + 1 : Math.ceil(place - 1e-9) - 1) * step).toPrecision(12));
    });
  }
  if (own === 'delta') return c.map(deltaOf);
  if (own === 'absdelta') return c.map(k => Math.abs(deltaOf(k)));
  if (own === 'deltapct') return c.map(k => (k.volume > 0 ? ((k.bought ?? NaN) / k.volume) * 100 : NaN));
  if (own === 'buyvol') return c.map(k => k.bought ?? NaN);
  if (own === 'sellvol') return c.map(k => k.volume - (k.bought ?? NaN));
  if (own === 'cvd') { let sum = 0; return c.map(k => { const delta = deltaOf(k); if (Number.isFinite(delta)) sum += delta; return Number.isFinite(delta) ? sum : NaN; }); }
  const volume = /^(poc|vah|val)(?:@(\d+))?$/.exec(own);
  if (volume) return profiles(c, Number(volume[2] ?? 0), volume[1] as 'poc' | 'vah' | 'val');
  const weekday = /^(mon|tue|wed|thu|fri|sat|sun)day(high|low)$/.exec(own);
  if (weekday) {
    // The high or low of the last such day, once that day is over
    const wanted = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(weekday[1]);
    const edge = weekday[2] as 'high' | 'low';
    let [value, now, day] = [NaN, NaN, NaN];
    return c.map(k => {
      const own = dayOf(k.time);
      if (own !== day) { if (!Number.isNaN(now)) value = now; [now, day] = [NaN, own]; }
      if ((((own + 4) % 7) + 7) % 7 === wanted) now = Number.isNaN(now) ? k[edge] : edge === 'high' ? Math.max(now, k.high) : Math.min(now, k.low);
      return value;
    });
  }
  const regression = /^regline-(upper|lower|middle)@(\d+)$/.exec(own);
  if (regression) {
    // A straight line through the last closes, with two standard deviations to each side
    const n = Number(regression[2]);
    const side = { upper: 2, lower: -2, middle: 0 }[regression[1] as 'upper'];
    return c.map((_, i) => {
      if (i < n - 1) return NaN;
      let [sum, tilted] = [0, 0];
      for (let k = 0; k < n; k++) { const { close } = c[i - n + 1 + k]; sum += close; tilted += close * (k - (n - 1) / 2); }
      const [mean, slope] = [sum / n, tilted / ((n * (n * n - 1)) / 12)];
      let spread = 0;
      for (let k = 0; k < n; k++) spread += (c[i - n + 1 + k].close - mean - slope * (k - (n - 1) / 2)) ** 2;
      return mean + (slope * (n - 1)) / 2 + side * Math.sqrt(spread / n);
    });
  }
  const many = /^(rises|falls)@(\d+)$/.exec(own);
  if (many) return c.map((_, i) => (i < Number(many[2]) - 1 ? NaN : c.slice(i - Number(many[2]) + 1, i + 1).filter(k => (many[1] === 'rises' ? k.close > k.open : k.close < k.open)).length));
  const turn = /^swing(high|low)@(\d+)$/.exec(own);
  if (turn) return c.map((_, i) => (i < Number(turn[2]) ? NaN : (turn[1] === 'high' ? highestSince : lowestSince)(c, i - Number(turn[2]) + 1, i)));
  const pivot = /^pivot-(\w+)$/.exec(own)?.[1];
  if (pivot) {
    return before(c, dayOf).map(({ last: { high, low, close } }) => {
      const p = (high + low + close) / 3;
      return { p, r1: 2 * p - low, s1: 2 * p - high, r2: p + high - low, s2: p - high + low, r3: high + 2 * (p - low), s3: low - 2 * (high - p) }[pivot] ?? NaN;
    });
  }
  const range = /^span-(far-)?(high|low|mid)\.(\d+)\.(\d+)\.(.+)$/.exec(own);
  if (range) {
    return span(c, Number(range[3]), Number(range[4]), range[5]).map(({ high, low }) => (range[2] === 'mid' ? (high + low) / 2 : range[2] === 'high' ? high + (range[1] ? high - low : 0) : low - (range[1] ? high - low : 0)));
  }
  const bar = /^(mother|narrow)-(high|low)(?:@(\d+))?$/.exec(own);
  if (bar) {
    // The candle that starts it does not count as breaking out of it, and it is old news after ten
    let at = -Infinity;
    let value = NaN;
    return c.map((_, i) => {
      if (i > 0 && (bar[1] === 'mother' ? c[i - 1].high >= c[i].high && c[i - 1].low <= c[i].low && c[i].high - c[i].low < c[i - 1].high - c[i - 1].low : isNarrow(c, i, Number(bar[3])))) {
        // Inside an inside bar, the first mother still counts
        const isSame = bar[1] === 'mother' && i - at <= 10 && c[i - 1].high - c[i - 1].low < motherSize(c, i - 1);
        if (!isSame) value = c[bar[1] === 'mother' ? i - 1 : i][bar[2] as 'high' | 'low'];
        at = i;
      }
      return i - at <= 10 ? value : NaN;
    });
  }
  return c.map(() => NaN);
};
const isNarrow = (c: Candle[], i: number, n: number): boolean => {
  if (i < n - 1) return false;
  const size = c[i].high - c[i].low;
  for (let k = i - n + 1; k < i; k++) if (c[k].high - c[k].low <= size) return false;
  return true;
};
/** The size of the candle before, when this one is inside it */
const motherSize = (c: Candle[], i: number) => (i > 0 && c[i - 1].high >= c[i].high && c[i - 1].low <= c[i].low ? c[i - 1].high - c[i - 1].low : -Infinity);

/** Whether it needs to know what was bought and what was sold, which not every source of prices tells */
export const needsFlow = (ref: string): boolean => /(?:^|\|)(?:delta|absdelta|deltapct|cvd|buyvol|sellvol|find-absorb|find-flow)/.test(ref);
/** How long before the first trade prices have to start, in seconds, for what is counted in days, weeks or months */
export const needsSeconds = (ref: string): number => 86400 * (/(?:^|\|)month/.test(ref) ? 62 : /(?:^|\|)(?:week|(?:mon|tue|wed|thu|fri|sat|sun)day)/.test(ref) ? 15 : /(?:^|\|)(?:day|today|pivot|cam-|span|poc|vah|val)/.test(ref) ? 4 : 0);

/** How many candles are needed before this can be known */
export const needsCandles = (ref: string): number => {
  const { own, inner } = split(ref);
  const count = /@(\d{1,3})$/.exec(own)?.[1];
  return Math.max(inner && isFound(inner) ? needsCandles(inner) : 0, /^(?:find|stop|goal)-/.test(own) ? 250 : count ? Number(count) + 20 : 30);
};
