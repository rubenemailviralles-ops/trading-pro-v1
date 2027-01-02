import { PART_INDICATORS } from './recipe';

/**
 * Finds the app's own and the shared indicators in a sentence by their names and nicknames, such as "wavetrend" or
 * "UT bot", and what they say, such as "gives a buy signal". Each becomes one word that nothing else reads, as the
 * names are full of words with a meaning of their own.
 */
export const isAdded = (entry: (typeof PART_INDICATORS)[number]) => entry.group === 'custom' || Boolean(entry.credit);

const letters = (n: number) => String.fromCharCode(97 + Math.floor(n / 26), 97 + (n % 26));
/** The word for each, by its id */
export const CODES = new Map(PART_INDICATORS.filter(isAdded).map(({ id }, i) => [`zq${letters(i)}zq`, id]));

/** These also mean what they say, so they need the word "indicator" behind them */
const COMMON = new RegExp(`^(?:${[
  'structure', 'market structure', 'order blocks?', 'fvg', 'fair value gaps?', 'liquidity.*', 'premium(?: and discount)?', 'discount', '(?:automatic )?trendlines?.*', 'trendline (?:breakouts|targets).*', 'false break.*', 'inside.*', '1-2-3 bars',
  'smart money.*', 'smc', 'signals', 'squeeze', 'impulse', 'divergences?', 'profile', '.*volume profile', 'day profile', 'previous.*', 'pdh.*', 'opening range.*', 'orb', 'kill ?zones?', 'double.*', 'heat map', 'retests?', 'breaks? and retests?', 'support.*resistance.*',
  's/r zones', '(?:smoothed )?heikin.*', 'efficiency', 'elliott?.*', 'wyckoff', 'macro trend', 'volume trend', 'volume rsi', 'rsi lines', 'rsi tops', 'rsi divergence', 'kdj', 'ehlers', 'redk', 'harmonic.*', 'gartley', 'butterfly', 'crab', 'shark', 'cypher', 'three drives',
  'turtle soup', 'breakers?', 'breaker blocks?', 'inversion.*', 'ifvg', 'imbalances?', 'sessions?', 'asia.*', 'london.*', 'new york.*', 'equal (?:highs|lows)', 'bos', 'choch', 'mss', 'pivots?', 'ote', 'optimal trade entry', 'anchored vwap', 'gaussian', 'poc', 'value area',
  'dev bands', 'zero lag', 'sweeps?', 'stop hunts?', 'swing stop', 'action zone', 'trend template', 'machine learning', 'money flow', 'range breakout', 'adr', 'hull', 'hull ma', 'ema clouds?', 'triangle', 'supply.*', 'demand.*', 'signal targets', 'z score', 'fib.*', 'inside bars?', 'outside bars?', 'rolling vwap', 'vwap bands',
].join('|')})$`);

const names = new Map<string, string>();
for (const [code, id] of CODES) {
  const entry = PART_INDICATORS.find(e => e.id === id)!;
  for (const name of [entry.name, entry.shortName, ...(entry.aliases ?? [])]) if (name.length > 1 && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), code);
}
// What the library calls by the same name stays what it was
for (const { name, shortName } of PART_INDICATORS.filter(e => !isAdded(e))) [name, shortName].forEach(n => names.delete(n.toLowerCase()));

const pattern = (list: string[]) => list.sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\?[- ]/g, '[- ]?').replace(/['’]/g, "['’]?")).join('|');
const squash = (name: string) => name.toLowerCase().replace(/[-\s'’]/g, '');
const bySquashed = new Map([...names].map(([name, code]) => [squash(name), code]));
const ANY = new RegExp(String.raw`(?<![\w-])(${pattern([...names.keys()])}) (?:indicator|oscillator)(?![\w-])`, 'gi');
const PLAIN = new RegExp(String.raw`(?<![\w-])(${pattern([...names.keys()].filter(n => !COMMON.test(n)))})(?![\w-])`, 'gi');

const SHOWS = String.raw`(?:\s+(?:is|gives?|giving|shows?|showing|prints?|fires?|flashes|has|makes?|turns?|flips?|goes|went|says?|paints?|signals?|to|us|me|an?|the|new|fresh))*`;
const UP = String.raw`(?:buy|long|bullish|green|up|upward)`;
const DOWN = String.raw`(?:sell|short|bearish|red|down|downward)`;
const THING = String.raw`(?:\s+(?:signals?|arrows?|dots?|alerts?|labels?|triangles?|markers?))`;
// "WaveTrend is green" and "UT bot buy" are signals, and "UT bot buy above 50" is not
const firing = (way: string) => new RegExp(String.raw`(zq[a-z]{2}zq)(?:${SHOWS}\s+${way}${THING}|(?:\s+(?:gives?|shows?|prints?|fires?|flashes|turns?|flips?|goes|says?|paints?|signals?))+(?:\s+an?)?\s+${way}\b)`, 'gi');
const [FIRES_UP, FIRES_DOWN] = [firing(UP), firing(DOWN)];
const FIRES_FIRST = new RegExp(String.raw`\b(?:an?\s+)?(${UP}|${DOWN})${THING}\s+(?:from|on|of|by|in)\s+(?:the\s+)?(zq[a-z]{2}zq)`, 'gi');
const FIRES = new RegExp(String.raw`(zq[a-z]{2}zq)\s+(?:(?:gives?|shows?|prints?|fires?|flashes)(?:\s+(?:an?|the|its))?${THING}|signals?\b|fires\b)`, 'gi');

export const readNames = (sentence: string): string => {
  const found = sentence.replace(ANY, (_, name) => bySquashed.get(squash(name))!).replace(PLAIN, (_, name) => bySquashed.get(squash(name))!);
  if (found === sentence) return sentence;
  return found.replace(FIRES_FIRST, (_, way, code) => `${code} @fires${new RegExp(`^${UP}$`, 'i').test(way) ? 'up' : 'down'}@`)
    .replace(FIRES_UP, '$1 @firesup@').replace(FIRES_DOWN, '$1 @firesdown@').replace(FIRES, '$1 @fires@');
};
