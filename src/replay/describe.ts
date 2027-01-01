import { correct, isOrdinary } from './spelling';
import { DrawnKind, isDrawn, mirrorDrawn } from './drawn';
import { defaultCost, pipOf, SESSIONS, StrategySetup, TradingHours } from './strategy';
import {
  addPart, DOWN, emptyRecipe, isHiddenInput, isPattern, outputsOf, Part, PART_INDICATORS, partEntry, partName, Recipe, Ref, refName, Rule, Side, sizeOfExtra, Test, tidy, UP,
} from './recipe';
import { findMarket, Market, MARKETS, TIMEFRAMES } from './markets';

/**
 * Turns a sentence such as "12 and 21 EMA bands, buy when RSI crosses above 30" into a recipe, on the device and
 * without AI. Whatever it can't place is returned in `skipped`, so the user is never left guessing.
 */
export interface Reading {
  recipe: Recipe;
  skipped: string[];
  /** Things it knows, but that no rule can express */
  untestable: string[];
  /** Spelling that was corrected */
  fixes: { from: string; to: string }[];
  /** What it filled in for itself, in whole sentences */
  assumed: string[];
}

/** What else a strategy says, apart from when to get in. */
export interface StrategyReading extends Reading { setup: Partial<StrategySetup> }

const COLORS: Record<string, string> = {
  green: UP, red: DOWN, blue: '#3b82f6', orange: '#f97316', yellow: '#eab308', purple: '#a855f7', pink: '#ec4899', teal: '#14b8a6', white: '#e5e7eb', grey: '#9ca3af', gray: '#9ca3af',
};
const MOVING_AVERAGES: Record<string, string> = {
  ema: 'ema', 'exponential moving average': 'ema', sma: 'sma', 'simple moving average': 'sma', 'moving average': 'sma', ma: 'sma', wma: 'wma', hma: 'hma', 'hull moving average': 'hma',
  vwma: 'vwma', smma: 'smma', dema: 'dema', tema: 'tema',
};
const ALIASES: Record<string, string> = {
  'bollinger bands': 'bb', 'bollinger band': 'bb', bollinger: 'bb', 'stochastic rsi': 'stoch-rsi', 'stoch rsi': 'stoch-rsi', stochastic: 'stoch', stoch: 'stoch', 'super trend': 'supertrend',
  'parabolic sar': 'parabolic-sar', psar: 'parabolic-sar', 'keltner channel': 'keltner', 'keltner channels': 'keltner', keltner: 'keltner', 'donchian channel': 'donchian', donchian: 'donchian',
  ichimoku: 'ichimoku', alligator: 'williams-alligator', 'average true range': 'atr', 'relative strength index': 'rsi', 'money flow index': 'mfi', aroon: 'aroon', choppiness: 'choppiness', chop: 'choppiness', 'directional index': 'adx', sar: 'parabolic-sar', 'on balance volume': 'obv', 'williams %r': 'williams-r', 'williams r': 'williams-r', cmf: 'chaikin-mf',
  'volume weighted average price': 'vwap', 'awesome oscillator': 'awesome-oscillator', bb: 'bb', bbs: 'bb', bbands: 'bb', bollingers: 'bb', kc: 'keltner',
};
// Indicator names that are also everyday words
const TOO_COMMON = ['median', 'momentum', 'envelope', 'mom', 'bop', 'dc', 'kc', 'env'];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\?[- ]/g, '[- ]?');
const byLength = (a: string, b: string) => b.length - a.length;
const oneOf = (names: string[]) => [...names].sort(byLength).map(escape).join('|');

const NAMES = new Map<string, string>();
for (const entry of PART_INDICATORS) {
  if (entry.group === 'candlestick') {
    const [, pattern, mood] = /^(.*?)(?: \((\w+)\))?$/.exec(entry.name.toLowerCase())!;
    if (mood) { NAMES.set(`${mood} ${pattern}`, entry.id); NAMES.set(`${pattern} ${mood}`, entry.id); }
    if (!NAMES.has(pattern)) NAMES.set(pattern, entry.id);
  } else {
    for (const name of [entry.name.toLowerCase(), entry.shortName.toLowerCase()]) {
      if (name.length > 2 && !TOO_COMMON.includes(name) && !NAMES.has(name)) NAMES.set(name, entry.id);
    }
  }
}
Object.entries(ALIASES).forEach(([name, id]) => { if (outputsOf(id).length > 0) NAMES.set(name, id); });

const TIME = String.raw`(?:(?:\d+)[- ]?(?:minutes?|mins?|m|hours?|hrs?|hr|h)\b|1[- ]?d(?:ay)?\b|hourly\b|daily\b)`;
const LIST = String.raw`\d+(?:\s*(?:,\s*and|,|and|&|\/|\+)\s*\d+(?!\d|\s*(?:m|h|d|mins?|minutes?|hrs?|hours?|days?|r|pips?)\b|\s*%|[:.]\d))*`;
const MA = oneOf(Object.keys(MOVING_AVERAGES));
const BEFORE = String.raw`(?:(${TIME})\s+)?`;
const AFTER = String.raw`(?:\s+(?:on|from|of)\s+(?:the\s+)?(${TIME})(?:\s+(?:chart|timeframe|candles?))?)?`;
const NUMBER_FIRST = new RegExp(String.raw`\b${BEFORE}(${LIST})[- ]*(?:periods?|days?)?\s*(${MA})s?\b${AFTER}`, 'g');
const NAME_FIRST = new RegExp(String.raw`\b${BEFORE}(${MA})s?\s*(?:of\s+)?\(?(${LIST})\)?${AFTER}`, 'g');
const MICHAEL = /\b(?:prof(?:essor)?\.?\s+)?mich(?:ae|ea)l['’]?s?\s+(?:ema\s+)?bands?\b/g;
const OTHER = new RegExp(String.raw`\b${BEFORE}(${oneOf([...NAMES.keys()])})\b(?:\s*\((\d+(?:[\s,/]+\d+)*)\)|\s+(\d+(?:[\s,/]+\d+)*)(?!\s*%))?${AFTER}`, 'g');

const readTimeframe = (text: string | undefined): number | undefined => {
  if (!text) return 0;
  if (/hourly/.test(text)) return 3600;
  if (/daily|d(ay)?$/.test(text)) return 86400;
  const seconds = parseInt(text, 10) * (/h/.test(text) ? 3600 : 60);
  return TIMEFRAMES.some(t => t.seconds === seconds) ? seconds : undefined;
};

const OPPOSITE: Record<Test, Test> = {
  'crosses-above': 'crosses-below', 'crosses-below': 'crosses-above', above: 'below', below: 'above', rising: 'falling', falling: 'rising', appears: 'appears',
};

/** The word that can stand for either side, with the pattern that fits a buy. The one for a sell is its mirror. */
const EITHER = new Map<string, string>();
for (const entry of PART_INDICATORS) {
  const pattern = /^(.*) \(bullish\)$/.exec(entry.name.toLowerCase())?.[1];
  if (entry.group === 'candlestick' && pattern && PART_INDICATORS.some(e => e.id === entry.id.replace('bullish', 'bearish') && e.id !== entry.id)) EITHER.set(pattern, entry.id);
}
EITHER.set('pin bar', 'hammer');
EITHER.set('pinbar', 'hammer');
/** Patterns whose counterpart has a name of its own */
const COUNTERPARTS = [
  ['hammer', 'shooting-star'], ['inverted-hammer', 'hanging-man'], ['morning-star', 'evening-star'], ['morning-doji-star', 'evening-doji-star'], ['three-white-soldiers', 'three-black-crows'],
  ['tweezer-bottom', 'tweezer-top'], ['piercing', 'dark-cloud-cover'], ['marubozu-white', 'marubozu-black'], ['dragonfly-doji', 'gravestone-doji'], ['long-lower-shadow', 'long-upper-shadow'],
  ['rising-three-methods', 'falling-three-methods'], ['rising-window', 'falling-window'], ['upside-tasuki-gap', 'downside-tasuki-gap'],
];
const counterpart = (id: string): string => {
  const pair = COUNTERPARTS.find(p => p.includes(id));
  return pair ? pair[pair[0] === id ? 1 : 0] : id.replace(/bullish|bearish/, m => (m === 'bullish' ? 'bearish' : 'bullish'));
};

const MARKET_NAMES: Record<string, string> = {
  bitcoin: 'btc', btc: 'btc', ethereum: 'eth', ether: 'eth', eth: 'eth', solana: 'sol', sol: 'sol', ripple: 'xrp', xrp: 'xrp', dogecoin: 'doge', doge: 'doge', bnb: 'bnb', cardano: 'ada', ada: 'ada', litecoin: 'ltc', ltc: 'ltc', chainlink: 'link', avax: 'avax',
  avalanche: 'avax', polkadot: 'dot', tron: 'trx', shiba: 'shib', pepe: 'pepe', gold: 'gold', xau: 'gold', xauusd: 'gold', silver: 'slv', xagusd: 'slv', platinum: 'pplt', copper: 'cper', 'natural gas': 'ung', natgas: 'ung', 'crude oil': 'uso', 'us oil': 'uso', usoil: 'uso', wti: 'uso', oil: 'uso', brent: 'bno',
  nasdaq: 'qqq', 'nasdaq 100': 'qqq', nas100: 'qqq', us100: 'qqq', ustec: 'qqq', nq: 'qqq', 's&p 500': 'spy', 's&p500': 'spy', 's&p': 'spy', sp500: 'spy', spx: 'spy', spx500: 'spy', us500: 'spy', us30: 'dia', 'dow jones': 'dia', dow: 'dia', russell: 'iwm', us2000: 'iwm',
  tesla: 'tsla', nvidia: 'nvda', microsoft: 'msft', amazon: 'amzn', google: 'googl', netflix: 'nflx', palantir: 'pltr', coinbase: 'coin', alibaba: 'baba', 'apple stock': 'aapl', aapl: 'aapl', tsla: 'tsla', nvda: 'nvda',
};
for (const m of MARKETS) {
  const [base, quote] = m.pair.toLowerCase().split('/');
  // Some pairs come from two places. The first in the list needs no key.
  if (quote) for (const name of [`${base}/${quote}`, `${base}${quote}`, `${base} ${quote}`, ...(m.category === 'crypto' ? [`${base}usdt`, `${base}/usdt`] : [])]) MARKET_NAMES[name] ??= m.id;
}
const KNOWN_MARKETS = new Set(MARKETS.map(m => m.id));
const MARKET = new RegExp(String.raw`(?<![\w#@/])(${Object.keys(MARKET_NAMES).filter(n => KNOWN_MARKETS.has(MARKET_NAMES[n])).sort(byLength).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\w#@/])`, 'g');

/** Words the spelling check may correct to, besides its own */
const DRAWING_WORDS = ['head and shoulders neckline', 'pitchfork pitchforks pitchfan schiff median', 'triangle triangles pattern patterns xabcd abcd cypher gartley harmonic elliott elliot wave waves three drives', 'freehand brush stroke highlighter scribble polyline curve path', 'circle ellipse shape shapes gann regression anchored', 'forecast forecasts ghost feed position positions drawn note notes label labels arrow arrows callout comment signpost flag icon', 'vertical cyclic cycle cycles sine spiral arcs wedge extension fan profile point control value area poc vah val'];
const NAME_WORDS = new Set([...NAMES.keys(), ...Object.keys(MOVING_AVERAGES), ...Object.keys(MARKET_NAMES), ...DRAWING_WORDS].flatMap(n => n.split(/[^a-z]+/)).filter(w => w.length > 1));

// Ideas that need an eye on the chart, or something the test does not have
const UNTESTABLE: [RegExp, string][] = [
  [/\b(?:bullish |bearish )?order ?blocks?\b|\bob\b/g, 'order blocks'], [/\b(?:supply|demand)(?:\s+(?:and|or|&)\s+(?:supply|demand))?(?: zones?| areas?| levels?)?\b/g, 'supply and demand zones'],
  [/\btrend ?lines?\b/g, 'trendlines'], [/\bfib(?:onacci|s|o)?\b(?: retracements?| levels?| zones?)?(?:\s+(?:0?\.\d+|\d+(?:\.\d+)?\s*%))?|\bgolden (?:zone|pocket)\b|\bote\b/g, 'Fibonacci levels'],
  [/\b(?:hidden )?(?:bullish |bearish |rsi |macd )*divergences?\b/g, 'divergence'], [/\b(?:inverse(?:d)? )?head (?:and|&) shoulders?\b/g, 'head and shoulders'], [/\b(?:double|triple) (?:tops?|bottoms?)\b/g, 'double tops and bottoms'],
  [/\b(?:ascending |descending |symmetrical )?(?:triangles?|wedges?|pennants?)\b|\b(?:bull |bear |bullish |bearish )flags?\b|\bcup (?:and|&) handle\b/g, 'chart shapes such as flags and triangles'],
  [/\belliott?(?: waves?)?\b|\bwyckoff\b/g, 'wave counts'], [/\b(?:heikin|heiken)[ -]?ashi\b|\brenko\b/g, 'other candle types'],
  [/\b(?:avoid|no|not|skip|stay out|don't trade|before|after|during|around)?\s*(?:trades? |trading )?(?:during |around |before |on )?(?:high impact |red folder |big )?news(?: events?| releases?| days?)?\b|\b(?:nfp|cpi|fomc)\b/g, 'news'],
  [/\b(?:take|close|sell|book|scale out(?: of)?|bank)\s+(?:a |the )?(?:half|partials?|some|part|\d+\s*%)(?:\s+(?:off|of)(?: (?:my|the|it))?(?: (?:position|trade|profits?))?)?(?:\s+(?:at|when)\s+(?:the\s+)?(?:first target|\d+(?:\.\d+)?\s*r\b|\d+\s*:\s*\d+|\d+\s*(?:pips|%)))?|\bpartials?(?: profits?)?\b|\bscal(?:e|ing) (?:in|out)\b/g, 'closing part of a trade'],
  [/\bmartingale\b|\b(?:double|increase) (?:my |the )?(?:lot|size|position|risk)\b|\bgrid\b|\baverag(?:e|ing) down\b/g, 'changing the size between trades'],
  [/\b(?:asian?|tokyo|london|new york|ny)(?:'s)?(?: session| range)?(?:'s)? (?:highs?|lows?|range)\b/g, 'the high or low of a session'],
  [/\b(?:\d+|two|three|four|five|several|consecutive)(?: consecutive)? (?:green|red|bullish|bearish|up|down)(?: candles?| bars?)*(?: in a row)?\b(?<=\b(?:candles?|bars?|row))|\bin a row\b/g, 'several candles of one colour in a row'],
  [/\b(?:drops?|falls?|dips?|ris(?:es?)|moves?|pumps?|dumps?|goes (?:up|down)|up|down|gains?|loses?)(?: by| more than| at least| over)* \d+(?:\.\d+)?\s*%(?: (?:in|within|from|over) [^,;.]*)?/g, 'moves of a set percentage'],
  [/\b(?:at|on) (?:the )?(?:\w+ )?(?:session )?open(?: of (?:the )?[\w ]*?(?:session|day|market))?\b/g, 'getting in at a set time'],
  [/\border ?flow\b|\bfootprint\b|\bdelta\b|\bvolume profile\b|\bpoc\b|\bvah\b|\bval\b/g, 'order flow'], [/\b(?:inside|outside) (?:bars?|candles?)\b/g, 'inside bars'], [/\bwait for (?:a )?confirmation\b/g, ''],
];

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const NUMBER_WORD = Object.keys(NUMBER_WORDS).join('|');

/** One way of writing everything that can be written in several */
const plain = (sentence: string): string => ` ${sentence.toLowerCase()} `
  .replace(/[’‘`]/g, "'").replace(/[–—]/g, ' - ').replace(/[“”"*_]/g, ' ').replace(/\r?\n\s*>\s*/g, ' ; ').replace(/\r?\n+/g, ' ; ').replace(/(?:^|\s)[-•▪●✓]\s+(?=[a-z\d])/g, ' ; ').replace(/(?:;|:(?=\s)|\.(?=\s)|^)\s*\d{1,2}[.)]\s+(?=[a-z])/g, ' ; ')
  .replace(/(?<=[a-z\d])\s+\d\)\s*(?=[a-z\d])/g, ' and ').replace(/\s\+\s*(?=[a-z\d])(?!di\b)/g, ' and ').replace(/\b(?:above|below)\s*(?:\/|or|and)\s*(?:above|below)\b/g, ' beyond ')
  .replace(/>=?|≥|⬆/g, ' above ').replace(/<=?|≤|⬇/g, ' below ').replace(/(\d),(\d{3})\b/g, '$1$2')
  .replace(/\b(\d+(?:\.\d+)?)k\b/g, (_, n) => String(Number(n) * 1000))
  .replace(/\b(\d+)(ema|sma|wma|hma|ma|rsi)s?\b/g, '$1 $2').replace(/\b(ema|sma|wma|hma|ma|rsi|atr|adx|cci)(\d+)\b/g, '$1 $2')
  .replace(/\b([mhd])(1|3|5|15|30|45|4)\b/g, '$2$1').replace(/\b(\d+)\s*(?:hrs?|hours?|hr)\b/g, '$1h').replace(/\b(\d+)\s*(?:mins?|minutes?)\b/g, '$1m').replace(/\bone hour\b/g, '1h');

const words = (text: string): string => text.replace(/\s*\bper ?cent\b/g, '%')
  .replace(new RegExp(String.raw`\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[- ](one|two|three|four|five|six|seven|eight|nine)\b`, 'g'), (_, a, b) => String(NUMBER_WORDS[a] + NUMBER_WORDS[b]))
  .replace(/\b(?:a |one )?hundred\b/g, '100').replace(/\b(\w+) 100\b/g, (all, n) => (NUMBER_WORDS[n] ? String(NUMBER_WORDS[n] * 100) : all))
  // "Three white soldiers" is a name, and "once" and "one" can mean other things
  .replace(new RegExp(String.raw`\b(above|below|over|under|at|than|to|hits|reaches|of|stop|target)\s+(${NUMBER_WORD})\b`, 'g'), (_, before, n) => `${before} ${NUMBER_WORDS[n]}`)
  .replace(new RegExp(String.raw`\b(${NUMBER_WORD})\b(?=\s*(?:x|times|r\b|%|percent|pips?|points?|candles?|bars?|trades?|h\b|m\b|days?|weeks?|months?|years?|periods?|ema|sma|ma\b|moving|exponential|simple|and \w+ (?:ema|sma|ma|moving)))`, 'g'), (_, n) => String(NUMBER_WORDS[n]));

/** Common ways of saying the same thing. The order matters. */
const PHRASES: [RegExp, string][] = [
  [/\b(?:strategy|system|method|setup)\s+(?:is\s+)?(?:called|named)\s+[^;.:,]*/g, ' '], [/\b(turns?|goes?|becomes?|gets?|crosses)(?: to)? (positive|negative)\b/g, 'crosses $2'], [/\bcrosses positive\b/g, 'crosses above zero'], [/\bcrosses negative\b/g, 'crosses below zero'], [/\bpositive\b/g, 'above zero'], [/\bnegative\b/g, 'below zero'],
  [/\b(?:risk|money|trade) management\b/g, ' '], [/(?<!pin )\bbars?\b/g, 'candles'], [/\bcandle ?sticks?\b/g, 'candle'], [/\b(?:by|bye|bay|boy)(?=\s+(?:when|if|once|signal))/g, 'buy'], [/\bcell(?=\s+(?:when|if|once|signal))/g, 'sell'],
  [/\b(?:as long as|provided(?: that)?|given that|in case|every ?time|as soon as|whenever|only when|only if)\b/g, 'when'], [/\btime ?frames?\b|\btf\b/g, 'timeframe'], [/\bhas to be|\bmust be|\bneeds? to be|\bshould be|\bhave to be/g, 'is'],
  [/\bbreak[- ]?even\b/g, 'breakeven'], [/\bvice[- ]versa\b|\bother way (?:a)?round\b|\bthe (?:reverse|inverse|same but opposite)\b|\bopposite (?:rules|conditions|way)\b|\bmirror(?:ed)?\b|\b(?:reverse|flip|invert)(?: it)?(?= for\b| (?:sell|short|buy|long))|\bsame(?= for (?:sells?|shorts?|buys?|longs?|selling|shorting)\b)/g, 'opposite'],
  [/\b(?:short|fast|quick)(?:er)?[- ](?:term )?(?=(?:\d+ )?(?:period )?(?:ema|sma|ma\b|moving))/g, ''], [/\b(?:long|slow)(?:er)?[- ](?:term )?(?=(?:\d+ )?(?:period )?(?:ema|sma|ma\b|moving))/g, ''],
  [/\bsell to (?:close|exit)\b/g, 'exit buy'], [/\bbuy to (?:close|exit|cover)\b/g, 'exit sell'],
  [/\b\w+ outside (?:of )?(?:the )?(upper|top)\b/g, 'crosses above the $1'], [/\b\w+ outside (?:of )?(?:the )?(lower|bottom)\b/g, 'crosses below the $1'], [/\b\w+ (?:back )?inside (?:of )?(?:the )?(upper|top)\b/g, 'crosses below the $1'], [/\b\w+ (?:back )?inside (?:of )?(?:the )?(lower|bottom)\b/g, 'crosses above the $1'],
  [/\b(?:the )?(?:previous|last|prior) candle (?:was|is|closed|closes)(?: as)?\b/g, '@before@'],
  [/\b(?:golden cross)\b/g, '50 sma crosses above 200 sma'], [/\b(?:death cross)\b/g, '50 sma crosses below 200 sma'],
  [/\b(?:break(?:s|ing)?|broke|push(?:es)?|go(?:es)?|gets?|mov(?:es?|ing)|climb(?:s)?|jump(?:s)?|ris(?:es?|ing)|com(?:es?|ing)|clos(?:es?|ing)|closed|cross(?:es|ed|ing|over)?|pok(?:es?)|spik(?:es?)|shoot(?:s)?)(?: (?:out|back|up|its way|right|and closes?|higher))* (?:above|over|out above|up through|through the top of|outside the top of)\b/g, 'crosses above'],
  [/\b(?:break(?:s|ing)?|broke|push(?:es)?|go(?:es)?|gets?|mov(?:es?|ing)|drop(?:s|ping)?|dip(?:s)?|fall(?:s|ing)?|slip(?:s)?|sink(?:s)?|com(?:es?|ing)|clos(?:es?|ing)|closed|cross(?:es|ed|ing|under)?|los(?:es?)|tank(?:s)?)(?: (?:out|back|down|right|and closes?|lower))* (?:below|under|beneath|down through)\b/g, 'crosses below'],
  [/\bcrossunder\b/g, 'crosses below'], [/\bbullish cross(?:es|over)?\b/g, 'crosses up'], [/\bbearish cross(?:es|over)?\b/g, 'crosses down'], [/\bcross ?over\b/g, 'cross'], [/\bback (?:above|over)\b/g, 'crosses above'], [/\bback (?:below|under)\b/g, 'crosses below'], [/\breclaims?\b/g, 'crosses above'], [/\bbreakouts?(?: (?:of|from|above|over))?\b/g, 'breaks'], [/\bbreakdowns?(?: (?:of|from|below|under))?\b/g, 'crosses below'],
  [/\b(?:on|in) (?:the )?(?:oversold|over sold)(?: (?:zone|area|territory|region|levels?))?\b|\bover[- ]sold\b/g, 'oversold'], [/\b(?:on|in) (?:the )?(?:overbought|over bought)(?: (?:zone|area|territory|region|levels?))?\b|\bover[- ]bought\b/g, 'overbought'],
  [/\b(?:slop(?:es?|ing)|point(?:s|ing)|head(?:s|ing)|trend(?:s|ing)|angl(?:ed|ing)|curl(?:s|ing))(?: is)? (?:up|upwards?|higher)\b|\bincreas(?:es|ing)\b|\bgoing higher\b/g, 'rising'],
  [/\b(?:slop(?:es?|ing)|point(?:s|ing)|head(?:s|ing)|trend(?:s|ing)|angl(?:ed|ing)|curl(?:s|ing))(?: is)? (?:down|downwards?|lower)\b|\bdecreas(?:es|ing)\b|\bgoing lower\b/g, 'falling'],
  [/\bflips?\b|\bchang(?:es|ing) to\b|\bgoes (?=green|red|bullish|bearish)/g, 'turns '],
  [/\btrend (?:with|using|by|on|from|according to|based on) (?:the )?/g, 'trend '],
  // Prices to look at. Numbers after the underscore are candles.
  [/\b(?:the )?(?:highest(?: high| price)?|high) (?:of|from|in|over) (?:the )?(?:last|past|previous|prior) (\d+) candles?\b|\b(?:last |the )?(\d+)[- ]candles? high\b/g, '@highest_$1$2@'],
  [/\b(?:the )?(?:lowest(?: low| price)?|low) (?:of|from|in|over) (?:the )?(?:last|past|previous|prior) (\d+) candles?\b|\b(?:last |the )?(\d+)[- ]candles? low\b/g, '@lowest_$1$2@'],
  [/\b(?:the )?(?:yesterday(?:'s)?|(?:previous|last|prior) day(?:'s)?|daily) high\b|\bpdh\b|\bhigh of (?:yesterday|the previous day)\b/g, '@dayhigh@'], [/\b(?:the )?(?:yesterday(?:'s)?|(?:previous|last|prior) day(?:'s)?|daily) low\b|\bpdl\b|\blow of (?:yesterday|the previous day)\b/g, '@daylow@'],
  [/\b(?:the )?(?:previous|last|prior) candles?(?:'s)? high\b|\b(?:the )?high of the (?:previous|last|prior) candle\b/g, '@highest_1@'], [/\b(?:the )?(?:previous|last|prior) candles?(?:'s)? low\b|\b(?:the )?low of the (?:previous|last|prior) candle\b/g, '@lowest_1@'],
  [/\b(?:the |that )?(?:liquidity )?(?:sweeps?|swept|grab)(?:'s)? (?:low|high|wick)\b|\b(?:low|high|wick) of (?:the )?sweep\b/g, '@candles_10@'], [/\b(?:using |use |trade |with )?(?:smart money(?: concepts?)?|smc|ict|price action)(?: concepts?| strategy| trader)?\b/g, ' '],
  [/\b(?:the )?(?:signal|entry|entry candle|setup|trigger|that|engulfing|rejection)(?: candle)?(?:'s)? (?:low|high|wick)\b|\b(?:the )?(?:low|high|wick) of the (?:signal |entry |setup |trigger |engulfing |rejection |same )?candle\b|\b(?:low|high|wick) of (?:that|this) candle\b|\b(?:the|its) wicks?\b|\bthe candle(?:'s)? (?:low|high|wick)\b|\b(?:the |that )?(?:signal|entry|setup|trigger|rejection) candle\b|\bthe engulfing candle\b|(?<=\bstop(?: loss)?(?: \w+){0,3} )(?:pin ?bar|engulfing|hammer|shooting star)(?: candle)?\b/g, '@candle@'],
  [/\bhigher highs?(?: (?:and|,|\/) (?:higher lows?|hl))?\b|\bhh (?:and|\/) hl\b|\bhigher lows?\b|\b(?:bullish|up(?:ward)?)[- ]?(?:trend|market|bias)(?:ing)?\b|\btrend is (?:up|bullish)\b/g, '@uptrend@'],
  [/\blower lows?(?: (?:and|,|\/) (?:lower highs?|lh))?\b|\bll (?:and|\/) lh\b|\blower highs?\b|\b(?:bearish|down(?:ward)?)[- ]?(?:trend|market|bias)(?:ing)?\b|\btrend is (?:down|bearish)\b/g, '@downtrend@'],
  [/\b(?:if|when|once) ([^;.]*?)(?:,|\bthen\b)?\s*(?:its|it's|it is|that is|that's|thats|this is|we are|we're|i am|means|the trend is|i say)\s+(?:in )?(?:an? )?@uptrend@/g, ' filterbuy when $1 , '],
  [/\b(?:if|when|once) ([^;.]*?)(?:,|\bthen\b)?\s*(?:its|it's|it is|that is|that's|thats|this is|we are|we're|i am|means|the trend is|i say)\s+(?:in )?(?:an? )?@downtrend@/g, ' filtersell when $1 , '],
  [/(^|[;.,:]|\bstrategy|\bsystem)((?:\s+(?:my|the|an?|i|it|is|we|system|strategy|use|say|look|for|define|of|trend|and))*)\s*:?\s*@uptrend@(?:\s+is)?\s*(?=\b(?:when|if|means)\b|[=:])/g, '$1 filterbuy '],
  [/(^|[;.,:])((?:\s+(?:my|the|an?|i|it|is|we|use|say|define|of|trend|and))*)\s*:?\s*@downtrend@(?:\s+is)?\s*(?=\b(?:when|if|means)\b|[=:])/g, '$1 filtersell '],
  [/\b(?:in the direction of|with|follow(?:ing)?|along) the (?:main |overall |higher timeframe |bigger )?trend\b/g, ' and @trend@ '],
  [/\b(?:liquidity|stop) (?:sweeps?|grabs?|hunts?|raids?|runs?)\b|\b(?:sweeps?|grabs?|takes?(?: out)?|raids?) (?:the |of )?(?:liquidity|stops)\b|\bliquidity (?:is |gets )?(?:taken|swept|grabbed)\b/g, '@sweep@'],
  [/\b(?:bullish |bearish |a )*(?:break of (?:market )?structure|bos|market structure (?:shift|break)|structure (?:shift|break)|break(?:s|ing)? (?:of )?(?:the )?(?:market )?structure|change of character|choch|mss)\b/g, '@structure@'],
  [/\b(?:an? |the )?(?:(?:strong|big|large|clear) )?(?:bullish|up(?:ward)?s?) (?:impuls(?:e|ive)|displacement)s?(?: (?:moves?|legs?|candles?|waves?))?(?: up(?:wards?)?)?\b|\b(?:an? |the )?(?:(?:strong|big|large|clear) )?(?:impuls(?:e|ive)|displacement)s?(?: (?:moves?|legs?|candles?|waves?))? (?:up|higher|upwards?|to the upside)\b/g, '@impulse_up@'],
  [/\b(?:an? |the )?(?:(?:strong|big|large|clear) )?(?:bearish|down(?:ward)?s?) (?:impuls(?:e|ive)|displacement)s?(?: (?:moves?|legs?|candles?|waves?))?(?: down(?:wards?)?)?\b|\b(?:an? |the )?(?:(?:strong|big|large|clear) )?(?:impuls(?:e|ive)|displacement)s?(?: (?:moves?|legs?|candles?|waves?))? (?:down|lower|downwards?|to the downside)\b/g, '@impulse_down@'],
  [/\b(?:an? |the )?(?:(?:strong|big|large|clear) )?(?:impuls(?:e|ive)|displacement)s?(?: (?:moves?|legs?|candles?|waves?))?\b/g, '@impulse@'],
  [/\bbullish (?:fair value gaps?|fvgs?|imbalances?)\b/g, '@gap_up@'], [/\bbearish (?:fair value gaps?|fvgs?|imbalances?)\b/g, '@gap_down@'], [/\b(?:fair value gaps?|fvgs?|imbalances?)\b/g, '@gap@'],
  [/\b(?:the |a |key |major |strong )*(?:resistance|swing highs?|(?:recent|previous|last|prior) (?:swing )?highs?|range highs?|new highs?)(?: (?:level|zone|area|line))?\b/g, '@highest_20@'],
  [/\b(?:the |a |key |major |strong )*(?:support|swing lows?|(?:recent|previous|last|prior) (?:swing )?lows?|range lows?|new lows?)(?: (?:level|zone|area|line))?\b/g, '@lowest_20@'],
  [/\b(?:the |a |last |recent )*swing(?: point)?\b/g, '@candles_10@'],
  [/\bvolume (?:is |crosses )?(?:above|higher than|greater than|more than|over|bigger than) (?:the |its )?(?:\d+ (?:period |candle )?)?(?:average|avg|normal|usual|ma|sma)(?: volume)?\b|\b(?:high|strong|big|good|above average|rising|increased|heavy|higher)(?:er)? volume\b|\bvolume (?:spikes?|confirm(?:s|ation)|surge|increases?|is high|is strong|rising)\b/g, '@volume@'],
  [/\b(?:(?:candle |price |it )*(?:closes?|closed)|candle (?:is|turns)) (?:bullish|green)\b|\b(?:(?:strong|big) )?(?:bullish|green|up) candles?(?: closes?| close)?\b/g, '@green@'], [/\b(?:(?:candle |price |it )*(?:closes?|closed)|candle (?:is|turns)) (?:bearish|red)\b|\b(?:(?:strong|big) )?(?:bearish|red|down) candles?(?: closes?| close)?\b/g, '@red@'],
];

const ATR = /(?:(\d+(?:\.\d+)?)\s*(?:x|\*|times|crosses)?\s*(?:the\s+)?(?:atrs?|average true range|average candles?)\b(?:\s*\(\d+\))?)|(?:\b(?:atr|average true range)\s*(?:\(\d+\)\s*)?(?:x|\*|times|multiplier(?: of)?|crosses|(?<=stop(?: loss)? (?:of |at |is )?(?:atr|average true range)\s+))\s*(\d+(?:\.\d+)?))/g;

type Unit = '%' | 'pips' | 'range' | 'r' | '';
interface Amount { size: number; unit: Unit; index: number; end: number }
const AMOUNT = /(\$)?(?<![\w#@.:_])(\d+(?:\.\d+)?)\s*(%|pips?|points?|ticks?|rangex|r\b|rr\b)?(?![\w#@:]|\s*(?:candles?|ema|sma|trades))/g;
const amountsIn = (text: string): Amount[] => [...text.matchAll(AMOUNT)].filter(m => !m[1]).map(m => ({
  size: Number(m[2]), unit: !m[3] ? '' : m[3] === '%' ? '%' : m[3] === 'rangex' ? 'range' : m[3].startsWith('r') ? 'r' : 'pips', index: m.index, end: m.index + m[0].length,
}));

export const PERCENTAGES = /^(rsi|stoch|stoch-rsi|mfi|connors-rsi|ultimate-osc)$/;
/** Indicators that measure how much, not which way */
const STRENGTHS = /^(adx|atr|adr|choppiness|bb-bandwidth|hist-volatility|stdev|ulcer-index|mass-index|relative-volume-at-time|24-hour-volume)$/;
const MIRRORED: Record<Ref, Ref> = { high: 'low', low: 'high', dayhigh: 'daylow', daylow: 'dayhigh', 'gap-up': 'gap-down', 'gap-down': 'gap-up', 'impulse-up': 'impulse-down', 'impulse-down': 'impulse-up' };
const MIRRORED_LINES: Record<string, RegExp> = { Upper: /^lower$/i, Lower: /^upper$/i, 'Upper Band': /^lower band$/i, 'Lower Band': /^upper band$/i, '+DI': /^-DI$/, '-DI': /^\+DI$/, 'Long exit': /^short exit$/i, 'Short exit': /^long exit$/i };

const SIDE = String.raw`buy(?:s|ing)?|longs?|bullish entr(?:y|ies)|sell(?:s|ing)?|shorts?|shorting|bearish entr(?:y|ies)|filterbuy|filtersell`;
const MARK = new RegExp(String.raw`\b(?:(exit|get out|leave|cover|bail|close(?=\s+(?:the|my|all|any|a|it|out|trades?|positions?|(?:${SIDE})|$)(?![a-z])))(?:\s+(?:the|my|all|any|a|an|out|of|it|trades?|positions?|early))*(?:\s+(${SIDE})\b)?|(${SIDE}))\b(?:\s+(?:trades?|positions?|signals?|setups?|entr(?:y|ies)|arrows?|orders?|it|here|only))*`, 'g');
const sideOf = (word: string): Side => (/^(filter)?(buy|long|bull)/.test(word) ? 'buy' : 'sell');
const otherSide = (side: Side): Side => (side === 'buy' ? 'sell' : 'buy');
const LINK = /(,|\b(?:(?:i )?(?:wait|look|am waiting|am looking) for|and|or|then|after that|followed by|while|with|plus|but|also|when|if|once|after|on|as|unless|where|because|for confirmation)\b)/;
const STARTS_CONDITION = /^(when|if|once|after|on|as|where)$/;
const NEGATIVE = /\b(?:don't|dont|do not|never|avoid|no trades?|not|stay out|isn't|without)\b/;
/** Words that change nothing when they are left over in a rule */
const FILLER = new RegExp(`^(${`a|an|the|i|we|my|me|you|it|its|is|are|be|was|will|to|for|of|in|at|by|on|as|so|just|only|also|both|then|when|if|and|or|that|this|there|these|them|they|see|seeing|sees|wait|waiting|want|look|looking|like|use|using|have|has|get|gets
|trade|trades|trading|take|taking|enter|entry|entries|entering|open|opens|position|positions|go|going|setup|setups|signal|signals|confirmation|confirm|confirms|confirmed|please|first|always|usually|again|back|next|new|current|chart|candle|candles|close|closes|closed
|price|market|rules?|conditions?|strategy|system|now|same|time|each|every|all|one|must|need|needs|should|do|place|immediately|side|direction|with|from|happens|happen|yes|ok|put|set|sit|goes|does|area|level|zone|line|time|loss|profit|stop|out|even|still|full|clear|good|strong|clearly|which|means|because|very|really|timeframe|order|orders|pending|test|between`.replace(/\s/g, '')})$`);
const ORDINARY_IN_LINES = /^(show|draw|add|make|create|build|give|plus|colou?r(ed)?|bands?|clouds?|ribbons?|fill(ed)?|shad(e|ed|ing)|lines?|indicators?|combined?|combining|mix|together|custom|period|days?|trend|up|down|average|length)$/;

const mirrorRef = (recipe: Recipe, ref: Ref): Ref => {
  if (isDrawn(ref)) return mirrorDrawn(ref);
  const [own, size] = ref.split('~');
  if (MIRRORED[own]) return MIRRORED[own] + (size ? `~${size}` : '');
  if (/^(highest|lowest)@/.test(ref)) return ref.replace(/highest|lowest/, m => (m === 'highest' ? 'lowest' : 'highest'));
  const outputs = outputsOf(recipe.parts.find(p => ref.startsWith(`${p.key}:`))?.indicator ?? '');
  const line = outputs.find(o => ref.endsWith(`:${o.id}`));
  const facing = line && MIRRORED_LINES[line.title] && outputs.find(o => MIRRORED_LINES[line.title].test(o.title));
  return facing ? ref.replace(/:.*/, `:${facing.id}`) : ref;
};
/** The same rule for the other side. `addPattern` puts the counterpart of a candle pattern in the recipe and gives its key. */
export const mirrorRule = (recipe: Recipe, rule: Rule, addPattern: (id: string, timeframe: number) => string): Rule => {
  const { left, test, right } = rule;
  const part = recipe.parts.find(p => left.startsWith(`${p.key}:`));
  if (left === 'volume' || (part && STRENGTHS.test(part.indicator)) || (part?.indicator === 'dmi' && left.endsWith(':plot0'))) return rule;
  if (test === 'appears' && part) {
    const other = counterpart(part.indicator);
    return outputsOf(other).length > 0 ? { ...rule, left: `${addPattern(other, part.timeframe)}:${outputsOf(other)[0].id}` } : rule;
  }
  const facing = typeof right !== 'number' ? mirrorRef(recipe, right) : part && PERCENTAGES.test(part.indicator) ? 100 - right : part?.indicator === 'williams-r' ? -100 - right : right === 0 ? 0 : -right;
  return { ...rule, left: mirrorRef(recipe, left), test: OPPOSITE[test], right: facing };
};

const DRAWN_WORDS: [string, DrawnKind | 'any', boolean?][] = [
  ['(?:fib(?:onacci)? )?time (?:lines?|zones?|cycles?)|cyclic lines?|date ranges?', 'time', true], ['vertical lines?', 'time'], ['sine (?:lines?|waves?)', 'line', true],
  ['(?:the )?(?:volume profiles?(?: levels?)?|points? of control|poc|value areas?(?: highs?| lows?)?|vah|val)', 'profile'],
  ['forecasts?|ghost feeds?|bar patterns?|drawn (?:long |short )?(?:trades?|positions?)', 'trade', true], ['(?:long |short )?(?:trades?|positions?) (?:that |which )?i(?:\'ve| have)? (?:drew|drawn|made|marked|put)', 'trade'],
  ['(?:text |price )?(?:notes?|labels?)|(?:up |down )?arrows?|callouts?|comments?|signposts?|flags?|pins?|icons?', 'note', true],
  [String.raw`(?:(?:modified )?schiff |inside )?pitch ?(?:fork|fan)s?(?: (?:middle|median|upper|lower|outer) lines?| lines?)?`, 'fork'],
  [String.raw`(?:inverted |inverse |inversed )?head (?:and|&|n) shoulders?(?: patterns?)?(?:(?:'?s)? neck ?lines?)?|neck ?lines?|(?:ascending |descending |symmetrical )?triangles?(?: patterns?| sides?)?|(?:xabcd|abcd|cypher|gartley|harmonic|three drives|chart) patterns?|elliott?(?: waves?)?(?: patterns?)?`, 'pattern'], ['patterns?|waves?', 'pattern', true],
  [String.raw`free ?hand(?: (?:lines?|drawings?|strokes?))?|brush(?: ?(?:strokes?|lines?))?|highlighter(?: (?:lines?|strokes?))?|scribbles?|poly ?lines?`, 'freehand'], ['strokes?|curves?|arcs?|paths?', 'freehand', true],
  ['regression (?:trends?|lines?|channels?)|gann fans?|anchored vwaps?', 'line'], ['circles?|ellipses?|shapes?|gann (?:box(?:es)?|squares?)', 'box', true],
  [String.raw`(?:(?:0?\.\d+|\d+(?:\.\d+)?\s*%)\s+)?fib(?:onacci|s|o)?(?: (?:(?:speed )?(?:resistance )?(?:fans?|arcs?)|circles?|spirals?|wedges?|channels?|extensions?))?(?: retracements?| levels?| zones?)?(?:\s+(?:0?\.\d+|\d+(?:\.\d+)?\s*%))?|golden (?:zone|pocket)`, 'fib'],
  ['(?:bullish |bearish |up |down )?trend ?lines?|(?:price )?channels?', 'line'],
  [String.raw`(?:(?:supply|demand)(?: (?:and|or|&) (?:supply|demand))?(?: zones?| areas?)?|(?:bullish |bearish )?order ?blocks?)`, 'box'], ['(?<!draw (?:a |the )?)(?:box(?:es)?|rectangles?)', 'box'], ['zones?|areas?', 'box', true],
  ['horizontal (?:lines?|levels?)', 'level'], ['(?:key |support |resistance |support (?:and|or|&) resistance )*(?:levels?|support|resistance)', 'level', true], ['lines?|drawings?', 'any', true],
];

const MOST_EARLIER = 400; // candles

interface Context { sides: Side[]; isExit: boolean; isNegative: boolean; isFilter: boolean; isNew: boolean }

const interpret = (sentence: string, market: Market, zone: string, isStrategy: boolean, drawn: DrawnKind[] = []): StrategyReading => {
  let recipe = emptyRecipe();
  const skipped: string[] = [];
  const untestable: string[] = [];
  const assumed: string[] = [];
  const setup: Partial<StrategySetup> = {};
  const terms: { keys: string[]; either?: string }[] = []; // the parts each phrase stands for
  let last = -1; // the indicator that "upper band" or "signal line" belongs to
  const assume = (note: string) => { if (!assumed.includes(note)) assumed.push(note); };

  const partAt = (key: string) => recipe.parts.find(p => p.key === key)!;
  const only = (key: string): Ref => `${key}:${outputsOf(partAt(key).indicator)[0].id}`;
  const isPlain = (key: string) => { const p = partAt(key); return partEntry(p).overlay && outputsOf(p.indicator).length === 1; };

  const add = (indicator: string, numbers: number[], timeframe: number): string => {
    const numeric = PART_INDICATORS.find(i => i.id === indicator)!.inputConfig.filter(i => (i.type === 'int' || i.type === 'float') && !isHiddenInput(i.id) && i.display !== 'none');
    const inputs: Record<string, number> = {};
    numbers.forEach((n, i) => {
      const input = numeric[i];
      if (input && n >= (input.min ?? 1) && n <= (input.max ?? 5000)) inputs[input.id] = n;
      else skipped.push(String(n));
    });
    const same = recipe.parts.find(p => p.indicator === indicator && p.timeframe === timeframe
      && (numbers.length === 0 || JSON.stringify(p.inputs) === JSON.stringify(inputs)));
    if (same) return same.key;
    const before = recipe.parts.length;
    recipe = addPart(recipe, indicator, { inputs, timeframe });
    return recipe.parts[before].key;
  };
  const place = (keys: string[], either?: string) => ` #${terms.push({ keys, either }) - 1}# `;
  /** The parts of a phrase. A pattern without a direction gets the one that fits the side. */
  const keysOf = (found: string | undefined, side: Side): string[] => {
    const term = found === undefined ? undefined : terms[Number(/^#(\d+)#$/.exec(found)?.[1] ?? -1)];
    if (!term) return [];
    return term.either ? [add(side === 'buy' ? term.either : counterpart(term.either), [], 0)] : term.keys;
  };
  let chartSize = 0; // the candles that are traded: the smallest that the text names
  const time = (...found: (string | undefined)[]) => {
    const text = found.find(Boolean);
    const seconds = readTimeframe(text);
    if (seconds === undefined) skipped.push(text!);
    return seconds === chartSize ? 0 : seconds ?? 0;
  };
  const numbersIn = (text: string) => [...text.matchAll(/\d+/g)].map(m => Number(m[0]));

  // --- Spelling and phrases ---
  const corrected = correct(plain(sentence), NAME_WORDS);
  let text = words(corrected.text);
  let wantsBand = false;
  text = text.replace(MICHAEL, () => { wantsBand = true; return place([add('ema', [12], 0), add('ema', [21], 0)]); });
  // What the user drew. Without "my", it is theirs when the chart has one of it.
  if (isStrategy) {
    DRAWN_WORDS.forEach(([noun, kind, isOnlyOwn]) => {
      text = text.replace(new RegExp(String.raw`\b(my |our )?(?:own )?(drawn )?(?:${noun})(?:,? (?:that |which )?(?:i(?:'ve| have)? (?:drew|drawn|draw|made|marked|put)(?: (?:on|in) (?:the|my) chart)?))?\b`, 'g'), (all, mine, made, ...found) => {
        const isOwn = Boolean(mine || made) || / i(?:'ve| have)? /.test(all);
        if (!isOwn && (isOnlyOwn || !drawn.includes(kind as DrawnKind))) return all;
        const ratio = kind === 'fib' ? /golden|ote/.test(all) ? 0.618 : Number(/(0?\.\d+)/.exec(all)?.[1] ?? Number(/(\d+(?:\.\d+)?)\s*%/.exec(all)?.[1] ?? 0) / 100) : 0;
        return ` @drawn_${kind}${ratio ? `_${Math.round(ratio * 1000)}` : ''}@ `;
      });
    });
    // "The zone" is the one that was named before, and "break and retest" is the retest of something broken
    ([['box', 'zones?|areas?|box(?:es)?'], ['level', 'levels?'], ['line', '(?:trend ?)?lines?'], ['fork', 'pitch ?forks?|lines?'], ['pattern', 'patterns?|neck ?lines?|lines?|triangles?'], ['freehand', 'strokes?|lines?|drawings?'], ['time', 'lines?'], ['profile', 'poc|levels?|profiles?'], ['note', 'notes?|arrows?|labels?']] as const).forEach(([kind, noun]) => {
      if (text.includes(`@drawn_${kind}@`)) text = text.replace(new RegExp(String.raw`\b(?:the|that|this|its) (?:${noun})\b`, 'g'), `@drawn_${kind}@`);
    });
    if (text.includes('@drawn_')) text = text.replace(/\b(?:break(?:s|out)?|broke) (?:and|&|then) (?=(?:a )?retest)|\s+after (?:(?:the|a|it|its|price|has|been|is) )*(?:break\w*|broke\w*)\b/g, '');
  }
  UNTESTABLE.forEach(([pattern, name]) => {
    text = text.replace(pattern, found => {
      if (!found.trim()) return found;
      if (name && !untestable.includes(name)) untestable.push(name);
      return !name ? ' ' : /^(news|closing|changing)/.test(name) ? ' , @no@ , ' : ' @no@ ';
    });
  });
  text = text.replace(ATR, (_, before, after) => ` ${before ?? after} rangex `);

  // --- Settings that stand on their own ---
  const daily = (days: string) => {
    if (!new RegExp(`\\b${TIME}`).test(text.replace(/\b(?:daily|1 ?d(?:ay)?)\b/g, ' '))) setup.timeframeId = '1d';
    else assume('I counted days as candles. Pick daily candles for that to be exact.');
    return Number(days);
  };
  text = text.replace(/\b(\d+)[- ]days? (highs?|lows?)\b/g, (_, n, end) => `${daily(n)} candles ${end.replace('s', '')}`);
  const take = (pattern: RegExp, use: (...found: string[]) => boolean | void) => { text = text.replace(pattern, (all, ...found) => (use(...found) === false ? all : ' , ')); };
  take(/\b(\d{1,3}(?:\.\d+)?)\s*(?::|to)\s*(\d{1,3}(?:\.\d+)?)\s*(?:r:?r\b|risk[- ]?(?:to[- ])?(?:\/ ?)?reward|risk reward|reward)(?:\s+ratio)?/g, (a, b) => { setup.targetR = Math.max(+a, +b) / Math.min(+a, +b); setup.targetKind = 'R'; });
  take(/\b(?:minimum |at least )?(?:(?:risk|reward)[- ]?(?:to|\/|:|and|vs)?[- ]?(?:reward|risk)|r\s*[:/]?\s*r)(?:\s+ratio)?(?:\s+(?:of|is|at|minimum|at least))*\s*:?\s*(\d+(?:\.\d+)?)(?:\s*(?::|to|\/)\s*(\d+(?:\.\d+)?))?\s*r?\b/g, (a, b) => {
    setup.targetR = b === undefined ? +a : Math.max(+a, +b) / Math.min(+a, +b); setup.targetKind = 'R';
  });
  const isRisk = (n: string) => { if (+n <= 0 || +n > 100) return false; setup.riskPct = +n; return true; };
  take(/\brisk(?:ing)?\s+(?:is |only |about |max |maximum |a |of |up to )*(\d+(?:\.\d+)?)\s*%(?:\s+(?:of|on|from)\s+(?:my |the )?(?:account|balance|capital|equity))?(?:\s+(?:per|a|each|every|on each)\s+trade)?/g, isRisk);
  take(/\b(\d+(?:\.\d+)?)\s*%\s+(?:risk|(?:of|from) (?:my |the )?(?:account|balance|capital|equity)|per trade|a trade|each trade)(?:\s+(?:per|a|each|every) trade)?/g, isRisk);
  take(/\b(?:starting |start with |begin with )?(?:balance|account|capital)(?:\s+(?:of|is|size|size of))*\s*:?\s*\$?(\d{2,9})(?!\s*%)\b|(?:\b(?:start|starting|begin) with )?\$(\d{2,9})\s+(?:account|balance|capital)|\b(?:start|starting|begin)(?: with)? \$?(\d{3,9})\b(?!\s*(?:ema|sma|ma|candles))/g, (a, b, c) => { setup.balance = +(a ?? b ?? c); });
  take(/\b(?:fees?|commissions?|spread|costs?)(?:\s+(?:of|is|are))*\s*:?\s*(\d+(?:\.\d+)?)\s*%|\b(\d+(?:\.\d+)?)\s*%\s+(?:fees?|commissions?|spread)/g, (a, b) => { setup.costPct = Math.min(5, +(a ?? b)); });
  take(/\b(?:max(?:imum)?|only|no more than|up to|at most|limit)?\s*(?:of\s+|take\s+)?(\d+)\s+(?:trades?|entr(?:y|ies)|setups?)(?:\s+(?:max|maximum|only))?\s+(?:a|per|each|every)\s+day\b(?:\s+(?:max|maximum|only))?/g, n => { setup.maxPerDay = +n; });
  take(/\b(?:hold|close|exit|get out)(?:\s+(?:it|the|my|trade|trades|position|for|after|a|max|maximum|within|of|up to|all))*\s+(\d+)\s+candles\b/g, n => { setup.maxCandles = +n; });
  take(/\b(?:over|for|test(?:ed)?(?: it)?(?: on| over)?|on|from|in)?\s*(?:the\s+)?(?:last|past|previous)\s+(\d+\s+(?=day)|\d+\s+|(?!day))(days?|weeks?|months?|years?)\b(?!\s*(?:high|low|'s|open|close))(?:\s+of\s+(?:data|prices|history))?|\b(\d+)\s+(weeks?|months?|years?)\s+(?:of\s+)?(?:data|history|back|prices|test|period)\b/g, (a, unit, b, unit2) => {
    const each = /day/.test(unit ?? unit2) ? 1 : /week/.test(unit ?? unit2) ? 7 : /month/.test(unit ?? unit2) ? 30.4 : 365;
    setup.days = Math.round((parseInt(a ?? b ?? '1', 10) || 1) * each);
  });
  take(/\b(?:hold|close|exit|get out)(?:\s+(?:it|the|my|trade|position|for|after|a|max|maximum|within))*\s+(\d+)\s+days\b/g, n => { setup.maxCandles = daily(n); });
  take(/\b(?:hold|stay in|stay|exit|close|get out|leave)(?:\s+(?:it|the|my|trades?|positions?|in|only))*\s+(?:until|till|on|at|with|when|if)(?:\s+(?:there is|there's|i get|we get|it gives|the|an|a|next))*\s+(?:opposite|opposing|reverse|other)\s+(?:signal|cross|arrow|entry|setup|trade)s?(?:\s+(?:appears|comes|happens|shows))?/g, () => { setup.exitsOnOpposite = true; });
  take(/\b(?:(?:take profits?|(?:profit )?targets?|aim(?:ing)?(?: for)?|for|at|is|a|my|of)\s+)*(?:(\d+(?:\.\d+)?)\s*(?:x|times|crosses)?|twice|double|triple)\s+(?:the |my |what i |of )*(?:risk|stop(?: loss)?(?: size| distance)?)\b(?!\s*(?:is|at|of|below|above|under|:|\d))/g, (n, ...at) => {
    if (!n && !/twice|double|triple/.test(String(at[1]).slice(Number(at[0])).slice(0, 60))) return false;
    if (n && !new RegExp(`${n}\\s*(?:x|times|crosses)`).test(String(at[1]).slice(Number(at[0])).slice(0, 80))) return false;
    setup.targetR = n ? +n : /triple/.test(String(at[1]).slice(Number(at[0])).slice(0, 60)) ? 3 : 2;
    setup.targetKind = 'R';
    return true;
  });
  const sayHours = (hours: TradingHours) => { setup.hours = hours; };
  const CLOCK = String.raw`(\d{1,2})(?:[:h.](\d{2}))?\s*(am|pm)?`;
  take(new RegExp(String.raw`\b(?:only\s+)?(?:trade\s+)?(?:between|from)\s+${CLOCK}\s*(?:and|to|-|until|till)\s*${CLOCK}\s*(utc|gmt|london|new york|ny|est|sast|local)?(?:\s+time)?`, 'g'), (h1, m1, p1, h2, m2, p2, where) => {
    // "Between 40 and 60" is about an indicator
    if (!p1 && !p2 && !m1 && !m2 && !where) return false;
    const minutes = (h: string, m: string | undefined, half: string | undefined) => ((+h % 12) + (half === 'pm' || (!half && +h >= 12) ? 12 : 0)) * 60 + +(m ?? 0);
    const [from, to] = [minutes(h1, m1, p1 ?? (p2 === 'pm' && +h1 < +h2 && +h1 !== 12 ? 'pm' : p2 && 'am')), minutes(h2, m2, p2)];
    if (+h1 > 24 || +h2 > 24 || from === to) return false;
    const there = /utc|gmt/.test(where ?? '') ? 'UTC' : /london/.test(where ?? '') ? 'Europe/London' : /new york|ny|est/.test(where ?? '') ? 'America/New_York' : /sast/.test(where ?? '') ? 'Africa/Johannesburg' : zone;
    sayHours({ from, to, zone: there, name: '' });
  });
  take(/\b(?:only |trade |during |in |at |on )*(?:the )?(asian?|tokyo|london|new york|ny|us|american|european)(?:\s+(?:and|&|\/|or)\s+(?:the )?(asian?|tokyo|london|new york|ny|us|american))?\s+(?:trading )?(?:sessions?|open|hours|killzones?|kill zones?|time)(?: only)?\b/g, (a, b) => {
    const named = (n: string) => SESSIONS.find(s => s.name === (/asia|tokyo/.test(n) ? 'Asia' : /london|europ/.test(n) ? 'London' : 'New York'))!;
    if (b && named(a) !== named(b)) {
      // Two sessions run on two clocks. London's covers both, five hours longer at its end.
      const isLater = [named(a).name, named(b).name].sort().join() === 'London,New York';
      sayHours(isLater ? { name: 'London and New York', from: 480, to: 1320, zone: 'Europe/London' } : { name: `${named(a).name} and ${named(b).name}`, from: named(a).from, to: named(b).to, zone: named(a).zone });
      if (!isLater) assume('I kept the hours of the first session you named.');
    } else sayHours(named(a));
  });
  take(/\b(?:only\s+)?(?:trade|trading|during)\s+(?:only\s+)?(?:the\s+|in\s+)?(asia|tokyo|london|new york|ny)(?:\s+only)?\b/g, a => { sayHours(SESSIONS.find(s => s.name === (/asia|tokyo/.test(a) ? 'Asia' : a === 'london' ? 'London' : 'New York'))!); });
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  take(new RegExp(String.raw`\b(?:no|not|never|don't|dont|do not|avoid|skip|except)(?:\s+(?:trades?|trading|trade|on|any|take|enter|open))*\s+((?:(?:on\s+)?(?:${DAYS.join('|')}|weekend)s?(?:\s*(?:,|and|or|&)\s*)?)+)`, 'g'), found => {
    setup.daysOff = DAYS.flatMap((d, i) => (found.includes(d) || (found.includes('weekend') && (i === 0 || i === 6)) ? [i] : []));
  });
  take(new RegExp(String.raw`\b(?:only\s+)?(?:trade\s+)?(?:from\s+|on\s+)?(${DAYS.join('|')})s?\s+(?:to|till|until|through|-)\s+(${DAYS.join('|')})s?(?:\s+only)?\b`, 'g'), (a, b) => {
    const [from, to] = [DAYS.indexOf(a), DAYS.indexOf(b)];
    setup.daysOff = DAYS.map((_, i) => i).filter(i => (from <= to ? i < from || i > to : i < from && i > to));
  });
  take(/\b(?:only (?:take |trade |do )?|just )(buys?|longs?|sells?|shorts?)(?: only)?(?:\s+trades?)?(?=\s*(?:[,.;]|$|and\b))|\b(buys?|longs?|sells?|shorts?)(?:\s+trades?)? only\b/g, (a, b, ...at) => {
    // "In an uptrend only take buys" is a condition, not a choice
    const said = String(at[1]).slice(0, Number(at[0])).split(/[;.](?!\d)/).pop()!;
    if (/\b(if|when|trend|uptrend|downtrend|above|below|bullish|bearish)\b/.test(said)) return false;
    setup.side = sideOf(a ?? b);
    return true;
  });
  take(/\b(?:no|never|don't|dont|do not)(?: (?:take|trade|do|any))*\s+(shorts?|shorting|sells?|longs?|buys?)(?=\s*(?:[,.;]|$))/g, a => { setup.side = otherSide(sideOf(a)); });
  take(/\b(?:move|put|bring|set|shift|take)?\s*(?:my |the )?(?:stop loss|stop)?\s*(?:to|at)?\s*(?:breakeven|(?<=stop(?: loss)? to )(?:my |the )?entry)\b(?:\s+(?:at|after|when|once|if|on|price|is|in|profit|reaches|hits|the|trade|we|i|am|are|it|gets|up|to))*\s*(?:(\d+(?:\.\d+)?)\s*(?:r\b|rr\b)|(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?))?/g, (r, a, b) => {
    setup.breakEvenR = r ? +r : a ? Math.max(+a, +b) / Math.min(+a, +b) : 1;
    if (!r && !a) assume('I move the stop to break even once a trade is 1R in profit.');
  });

  take(/\b(?:(?:take profits?|(?:profit )?targets?|aim(?:ing)?(?: for)?|for|with|of|at|is|a|my|minimum)\s+)*:?\s*1\s*:\s*(\d{1,2}(?:\.\d+)?)\b(?!\s*(?:am|pm))(?:\s*(?:r|ratio|minimum)\b)?/g, a => { setup.targetR = +a; setup.targetKind = 'R'; });

  // --- Indicators and prices ---
  const named = [...new Set([...text.matchAll(new RegExp(`\\b${TIME}`, 'g'))].map(m => readTimeframe(m[0])).filter(n => n !== undefined))];
  if (isStrategy && named.length > 0) chartSize = Math.min(...named);
  text = text.replace(new RegExp(String.raw`\b(${TIME})\s+(?:candles?|bars?)\s+(?:is |was |closes |closed |turns )?(?:bullish|bearish|green|red)\b`, 'g'), (all, size) => {
    if ((readTimeframe(size) ?? 0) <= chartSize) return all;
    if (!untestable.includes('the colour of a bigger candle')) untestable.push('the colour of a bigger candle');
    return ' @no@ ';
  });
  text = text.replace(/\bvolume (?:is |of )?(?:at least |more than |over )?\d+(?:\.\d+)?\s*(?:x|times|crosses) (?:the |its )?(?:average|avg|normal)(?: volume)?/g, () => { assume('I test volume as above its average, not as a number of times the average.'); return 'high volume'; });
  PHRASES.forEach(([pattern, to]) => { text = text.replace(pattern, to); });
  text = text.replace(/\bbetween\s+(-?\d+(?:\.\d+)?)\s+(?:and|to|-)\s+(-?\d+(?:\.\d+)?)(?!\s*(?:ema|sma|ma|period))/g, 'between $1~$2');
  // "On the 4h, look at the 200 EMA": a candle size counts for the rest of its sentence
  if (isStrategy && named.length > 1) {
    const indicator = new RegExp(String.raw`\b(?:${TIME}\s+)?(?:(?:${LIST})[- ]*(?:periods?|days?)?\s*(?:${MA})s?|(?:${MA})s?\s*(?:of\s+)?\(?${LIST}\)?|(?:${oneOf([...NAMES.keys()])}))\b(?:\s+(?:on|from|of)\s+(?:the\s+)?${TIME})?`, 'g');
    text = text.split(/([;!?]|\.(?!\d))/).map(part => {
      const times = [...part.matchAll(new RegExp(`\\b${TIME}`, 'g'))];
      return times.length === 0 ? part : part.replace(indicator, (all: string, ...rest) => {
        if (new RegExp(TIME).test(all)) return all;
        const index = rest.find(r => typeof r === 'number') as number;
        const nearest = times.filter(t => t.index < index).pop() ?? times[0];
        return `${nearest[0]} ${all}`;
      });
    }).join('');
    // "On the 1h wait for an impulse move, on the 5m buy when": what price did on longer candles
    const TOKEN = '@(?:impulse|gap)(?:_up|_down)?@|@structure@|@(?:highest|lowest)_\\d+@';
    const sized = (token: string, size: string) => ((readTimeframe(size) ?? 0) > chartSize ? token.replace(/@$/, `~${readTimeframe(size)}@`) : token);
    text = text.replace(new RegExp(String.raw`(${TOKEN})(\s+(?:on|from|of|in)\s+(?:the\s+)?)(${TIME})`, 'g'), (_, token, between, size) => `${sized(token, size)}${between}${size}`)
      .split(/([;!?]|\.(?!\d))/).map(part => part.replace(new RegExp(TOKEN, 'g'), (token, index: number, whole: string) => {
        if (new RegExp(String.raw`^\s+(?:on|from|of|in)\s+(?:the\s+)?${TIME}`).test(whole.slice(index + token.length))) return token;
        const before = [...whole.slice(0, index).matchAll(new RegExp(`\\b${TIME}`, 'g'))].pop();
        const isNamed = before && !/\b(?:buy|sell|long|short|enter|entry)\b/.test(whole.slice(before.index, index)) && (/^\s*(?:charts?|timeframes?|candles?)?\s*(?:has|had|shows?|makes?|made|forms?|formed|gives?|prints?|leaves?)?\s*(?:an?|the)?\s*$/.test(whole.slice(before.index + before[0].length, index)) || /\b(?:on|in|at|from)\s+(?:the\s+)?$/.test(whole.slice(0, before.index)));
        return isNamed ? sized(token, before[0]) : token;
      })).join('');
  }
  text = text.replace(new RegExp(String.raw`\b(?:\d|two|three|four|five)\s+(${MA})s?\s*[:(,-]*\s*(${LIST})`, 'g'), '$1 $2');
  const averages = (before: string | undefined, name: string, list: string, after: string | undefined) => place(numbersIn(list).map(n => add(MOVING_AVERAGES[name.replace(/-/g, ' ')] ?? 'ema', [n], time(before, after))));
  text = text.replace(NUMBER_FIRST, (_, before, list, name, after) => averages(before, name, list, after));
  text = text.replace(NAME_FIRST, (_, before, name, list, after) => averages(before, name, list, after));
  // "The 21" once there is a 21 EMA
  text = text.replace(/\bthe (\d{1,3})\b(?!\s*(?:%|pips?|points?|candles?|m\b|h\b|d\b|minutes?|hours?|days?|[:.]\d))/g, (all, n) => {
    const known = recipe.parts.filter(p => Object.values(MOVING_AVERAGES).includes(p.indicator) && Object.values(p.inputs)[0] === Number(n));
    return known.length === 1 ? place([known[0].key]) : all;
  });
  text = text.replace(new RegExp(String.raw`\b${BEFORE}(${MA})s?\b${AFTER}`, 'g'), (_, before, name, after) => averages(before, name, '20', after));
  text = text.replace(new RegExp(String.raw`\b(${oneOf([...EITHER.keys()])})(?:\s+(?:candles?|patterns?))?\b`, 'g'), (all, name: string, index: number, whole: string) =>
    (/(?:bullish|bearish)\s+$/.test(whole.slice(0, index)) || /^\s+(?:bullish|bearish)/.test(whole.slice(index + all.length)) ? (name.startsWith('pin') ? (/bearish\s+$/.test(whole.slice(0, index)) ? 'shooting star' : 'hammer') : name) : place([], EITHER.get(name.replace(/-/g, ' ')))));
  text = text.replace(OTHER, (_, before, name: string, inBrackets, bare: string | undefined, after) => {
    const id = NAMES.get(name) ?? NAMES.get(name.replace(/-/g, ' ')) ?? [...NAMES].find(([n]) => n.replace(/[- ]/g, '') === name.replace(/[- ]/g, ''))![1];
    // "RSI 30" is a level, "RSI 14" is a length
    const isLevel = bare !== undefined && PERCENTAGES.test(id) && /^(?:1[05]|2[05]|[3-9]\d)$/.test(bare.trim());
    return `${place([add(id, numbersIn(inBrackets ?? (isLevel ? '' : bare) ?? ''), time(before, after))])}${isLevel ? `${bare} ` : ''}`;
  });
  text = text.replace(/\b(?:bullish|bearish)\s+(?=#)/g, '').replace(/\b(upper|lower|top|bottom|middle)(?: (?:band|line|channel))? (?:of|on) (?:the )?(#\d+#)/g, '$1 $2').replace(/(#\d+#)\s+(upper|lower|top|bottom|middle)\b(?: (?:band|line|channel))?/g, '$2 $1').replace(/\b(upper|lower|top|bottom|middle)\s+(?=#)/g, '$1 ');

  text = text.replace(/(#\d+#)\s+an\s+(?=#\d+#)/g, '$1 and ');

  // The chart that is traded
  const chartTimes: number[] = [];
  text = text.replace(MARKET, (_, name: string) => {
    const id = MARKET_NAMES[name];
    if (setup.marketId === undefined) setup.marketId = findMarket(id).pair === market.pair ? market.id : id;
    else if (findMarket(id).pair !== findMarket(setup.marketId).pair) assume(`A test runs on one market at a time, so I took ${findMarket(setup.marketId).pair}.`);
    return ' ';
  });
  text = text.replace(new RegExp(String.raw`(?:\b(?:on|in|using|with|at)\s+)?(?:\b(?:the|a)\s+)?\b(${TIME})(?:\s*(?:chart|timeframe|candles?|charts))*`, 'g'), (all, found: string) => {
    const seconds = readTimeframe(found);
    if (!seconds) { if (seconds === undefined) skipped.push(`${found} candles`); return ' '; }
    chartTimes.push(seconds);
    return ' ';
  });
  text = text.replace(/\bweekly\b|\b1 ?w(?:eek)?\b/g, () => { if (!untestable.includes('weekly candles')) untestable.push('weekly candles'); return ' '; });

  // A title, such as "Donchian breakout:"
  text = text.replace(/(^|[;.])\s*[^;.:]*\b(?:strategy|system|breaks?|breakout|method|scalping)\b[^;.:]{0,30}:/g, (all, start: string) => (new RegExp(String.raw`\b(?:${SIDE}|when|if|above|below|stop|target)\b`).test(all) ? all : start));

  // --- Colour between lines ---
  const firstMark = text.search(new RegExp(String.raw`\b(?:${SIDE})\b`));
  const lines = firstMark < 0 ? text : text.slice(0, firstMark);
  const colors = [...lines.matchAll(new RegExp(String.raw`\b(${Object.keys(COLORS).join('|')})\b`, 'g'))].map(m => COLORS[m[1]]);
  if (wantsBand || /(?<!\b(?:upper|lower|top|bottom|middle)\s+)\b(bands?|clouds?|ribbons?|fill(?:ed)?|shad(?:e|ed|ing)|colou?r(?:ed)? between)\b/.test(lines)) {
    const groups = terms.map(t => t.keys).filter(keys => keys.length > 1 && keys.every(isPlain));
    const singles = [...new Set(terms.map(t => t.keys).filter(keys => keys.length === 1 && isPlain(keys[0])).flat())].slice(0, 2);
    const list = groups.length > 0 ? groups : singles.length === 2 ? [singles] : [];
    if (list.length === 0 && recipe.parts.every(p => isPlain(p.key))) skipped.push('band (it needs two lines)');
    const [up, down] = colors.length > 1 ? colors : [UP, DOWN];
    for (const keys of list) for (let i = 1; i < keys.length; i++) recipe.bands.push({ left: only(keys[i - 1]), right: only(keys[i]), up, down });
  } else if (colors.length > 0) {
    recipe = { ...recipe, parts: recipe.parts.map((p, i): Part => (colors[i] ? { ...p, styles: { ...p.styles, [outputsOf(p.indicator)[0].id]: { color: colors[i] } } } : p)) };
  }

  // --- Reading one rule ---
  const namedLine = (found: string): Ref | null => {
    const inPart = last >= 0 ? [recipe.parts[last], ...recipe.parts] : recipe.parts;
    const want = /upper|top/.test(found) ? /^upper/i : /lower|bottom/.test(found) ? /^lower/i : /signal/.test(found) ? /signal|^%d$|^d$/i : /histogram/.test(found) ? /^histogram/i
      : /\+ ?di/.test(found) ? /^\+di/i : /- ?di/.test(found) ? /^-di/i : /%?k/.test(found) && found.length < 3 ? /^%?k$/i : /%?d/.test(found) && found.length < 3 ? /^%?d$/i : /lips|teeth|jaw/.test(found) ? new RegExp(`^${found.replace(/s$/, '')}`, 'i') : /conversion|tenkan/.test(found) ? /^conversion/i : /base|kijun/.test(found) ? /^base/i : /^(basis|middle|median)/i;
    for (const p of inPart) {
      const output = p && outputsOf(p.indicator).find(o => want.test(o.title));
      if (output) return `${p.key}:${output.id}`;
    }
    if (/di$/.test(found)) return `${add('dmi', [], 0)}:${outputsOf('dmi').find(o => want.test(o.title))!.id}`;
    if (/upper|lower|middle|top|bottom/.test(found) && /band|bollinger/.test(found)) {
      assume('I used Bollinger Bands of 20 for the band you mentioned.');
      add('bb', [], 0);
      return namedLine(found);
    }
    return null;
  };
  const mainLine = (key: string): Ref => {
    const p = partAt(key);
    last = recipe.parts.indexOf(p);
    const outputs = outputsOf(p.indicator);
    const main = outputs.find(o => o.title.toLowerCase() === partEntry(p).shortName.toLowerCase());
    return `${key}:${(main ?? outputs.find(o => /^(basis|%k|k)$/i.test(o.title)) ?? outputs[0]).id}`;
  };
  const partOf = (found: string) => { const key = keysOf(/#\d+#/.exec(found)?.[0], 'buy')[0]; return key ? partAt(key) : undefined; };
  const signalLine = (key: string): Ref | null => {
    const part = recipe.parts.find(p => p.key === key);
    const output = part && outputsOf(part.indicator).find(o => /^signal|^%d$|^d$|^trigger$/i.test(o.title));
    return output ? `${key}:${output.id}` : null;
  };
  const OPERAND = String.raw`(?:upper|lower|top|bottom|middle) #\d+#|#\d+#|@(?:highest_\d+(?:~\d+)?|lowest_\d+(?:~\d+)?|dayhigh|daylow)@|(?:upper|lower|top|bottom|middle)(?:\s+(?:bollinger|keltner|donchian))?(?:\s+(?:bands?|line|channel))?|(?:its\s+|the\s+)?signal(?:\s+line)?|histogram|[+-] ?di\b|%[kd]\b|\b[kd]\b(?:\s+line)?|tenkan|kijun|conversion line|base line|lips|teeth|jaws?|zero|price|candles?|close|volume|open|high|low|-?\d+(?:\.\d+)?`;
  const operandsIn = (piece: string) => [...piece.matchAll(new RegExp(String.raw`(?<![\w@#.~])(${OPERAND})(?![\w#@~]|\.\d)`, 'g'))];
  const readOperand = (found: string | undefined, side: Side): Ref | number | null => {
    if (!found) return null;
    const banded = /^(\w+) #(\d+)#$/.exec(found);
    if (banded && terms[Number(banded[2])].keys[0]) {
      last = recipe.parts.findIndex(p => p.key === terms[Number(banded[2])].keys[0]);
      return namedLine(banded[1]);
    }
    const [key] = keysOf(found, side);
    if (key) return isPattern(partAt(key)) ? null : mainLine(key);
    const level = /^@(\w+?)(?:_(\d+)(~\d+)?)?@$/.exec(found);
    if (level) return level[2] ? `${level[1]}@${level[2]}${level[3] ?? ''}` : level[1];
    if (found === 'zero') return 0;
    if (/^-?\d/.test(found)) return Number(found);
    if (/^(price|candles?|close)$/.test(found)) return 'close';
    if (/^(volume|open|high|low)$/.test(found)) return found;
    return namedLine(found);
  };
  const isPriceLine = (ref: Ref) => { const part = recipe.parts.find(p => ref.startsWith(`${p.key}:`)); return part ? partEntry(part).overlay : ref !== 'volume' && !ref.startsWith('volavg'); };
  const isPercent = (ref: Ref) => { const part = recipe.parts.find(p => ref.startsWith(`${p.key}:`)); return Boolean(part && PERCENTAGES.test(part.indicator)); };
  const titleOf = (ref: Ref) => { const part = recipe.parts.find(p => ref.startsWith(`${p.key}:`)); return part ? outputsOf(part.indicator).find(o => ref.endsWith(`:${o.id}`))?.title ?? '' : ref; };
  let lastCross: Rule | null = null;
  let mentioned = ''; // the indicator that was named last
  let recent: Rule | null = null; // what "it" and a bare "below" refer to

  const readRule = (whole: string, side: Side): Rule[] | null => {
    let within: number | undefined;
    const piece = whole.replace(/\b(?:with)?in (?:the )?(?:last|past|previous|next)?\s*(\d+) candles?\b/g, (_, n) => { within = Math.min(200, Number(n)); return ' '; }).replace(/\brecently\b/g, () => { within ??= 10; return ' '; }).replace(/@before@/g, () => { within ??= 2; return ' '; });
    const rules = readPlainRule(piece, side);
    if (!rules || rules.length === 0) return rules;
    recent = rules[rules.length - 1];
    if (/crosses/.test(recent.test) && typeof recent.right === 'string' && recipe.parts.some(p => recent!.left.startsWith(`${p.key}:`))) lastCross = recent;
    return within === undefined ? rules : rules.map(r => ({ ...r, within }));
  };

  const readPlainRule = (piece: string, side: Side): Rule[] | null => {
    const isUp = side === 'buy';
    const rule = (left: Ref, test: Test, right: Rule['right'] = 0): Rule => ({ left, test, right });
    /** Went through a level and came back to close on the right side of it */
    const rejects = (line: Ref, up = isUp) => (up ? [rule('low', 'below', line), rule('close', 'above', line)] : [rule('high', 'above', line), rule('close', 'below', line)]);
    const allKeys = operandsIn(piece).flatMap(o => keysOf(o[1], side));
    if (/\btrend\b/.test(piece) && allKeys.length === 1 && isPlain(allKeys[0]) && !/\b(above|below|crosses|rising|falling)\b/.test(piece)) return [rule('close', isUp ? 'above' : 'below', only(allKeys[0]))];
    if (/@(up|down)?trend@/.test(piece)) {
      const averagesUsed = recipe.parts.filter(p => /^(ema|sma|wma|hma|smma|vwma)$/.test(p.indicator)).map(p => ({ key: p.key, length: Number(Object.values(p.inputs)[0] ?? 0) })).sort((a, b) => b.length - a.length);
      const key = averagesUsed[0]?.length >= 50 ? averagesUsed[0].key : add('ema', [200], 0);
      const goesUp = /@uptrend@/.test(piece) || (/@trend@/.test(piece) && isUp);
      assume(`I read the trend as price being above or below ${partName(partAt(key))}.`);
      return [rule('close', goesUp ? 'above' : 'below', only(key))];
    }
    if (/@volume@/.test(piece)) return [rule('volume', 'above', 'volavg@20')];
    const structure = /@structure(~\d+)?@/.exec(piece);
    if (structure) {
      const size = structure[1] ?? '';
      assume('I read a break of structure as a close beyond the highest or lowest price of the last 20 candles.');
      return [isUp ? rule('close', 'crosses-above', `highest@20${size}`) : rule('close', 'crosses-below', `lowest@20${size}`)];
    }
    const gap = /@gap(?:_(up|down))?(~\d+)?@/.exec(piece);
    if (gap) {
      if (/\b(fill|retest|retrace|return|back|into|touch|tap|inside|reach|pullback)/.test(piece)) assume('I trade a fair value gap when it forms. Waiting for price to come back into it can’t be tested yet.');
      return [rule((gap[1] ?? (isUp ? 'up' : 'down')) === 'up' ? `gap-up${gap[2] ?? ''}` : `gap-down${gap[2] ?? ''}`, 'appears')];
    }
    const own = /@drawn_([a-z]+)(?:_(\d+))?@/.exec(piece);
    if (own) {
      const kind = own[1] + (own[2] ? Number(own[2]) / 1000 : '');
      const action = /\b(?:bounc\w*|reject\w*|retest\w*|retrace\w*|returns?|holds?|respects?|pulls? back|pullback|comes? back)\b/.test(piece) ? `bounce-${isUp ? 'up' : 'down'}`
        : /crosses above/.test(piece) ? 'break-up' : /crosses below/.test(piece) ? 'break-down' : /\b(?:breaks?|broken|breaking|crosses)\b/.test(piece) ? `break-${isUp ? 'up' : 'down'}`
          : /\b(?:touch\w*|taps?|hits?|reach\w*|enters?|inside|into|in)\b/.test(piece) ? 'touch' : /\babove\b/.test(piece) ? 'over' : /\bbelow\b/.test(piece) ? 'under' : `bounce-${isUp ? 'up' : 'down'}`;
      assume('The test uses the drawings on your saved chart of this market. Each counts from when it could have been drawn.');
      return [rule(`drawn-${action}.${kind}`, 'appears')];
    }
    const impulse = /@impulse(?:_(up|down))?(~\d+)?@/.exec(piece);
    if (impulse) {
      assume('I read an impulse move as price going at least 3 average candles one way within 5 candles.');
      if (/\b(retest|retrace\w*|returns?|back|into|pullback|pulls?)\b/.test(piece)) assume('I trade once the impulse move has happened. Waiting for price to come back into it can’t be tested yet, unless you name a line that it comes back to.');
      return [rule((impulse[1] ?? (isUp ? 'up' : 'down')) === 'up' ? `impulse-up${impulse[2] ?? ''}` : `impulse-down${impulse[2] ?? ''}`, 'appears')];
    }
    const operands = operandsIn(piece);
    const levels = operands.map(o => o[1]).filter(o => /^@/.test(o));
    if (/@sweep@|\b(sweeps?|sweeping|swept|takes? out|raids?|grabs?)\b/.test(piece)) {
      const line = (readOperand(levels[0], side) as Ref | null) ?? (isUp ? 'lowest@20' : 'highest@20');
      if (!levels[0]) assume('I read a liquidity sweep as price going past the high or low of the last 20 candles and closing back inside.');
      return rejects(line, /low/.test(line));
    }
    if (/@green@/.test(piece) || /@red@/.test(piece)) return [rule('close', /@green@/.test(piece) ? 'above' : 'below', 'open')];

    const keys = keysOf(/#\d+#/.exec(operands[0]?.[1] ?? '')?.[0], side);
    if (keys.length > 0 && isPattern(partAt(keys[0]))) {
      // "A hammer at support" is the candle and the place
      const place = operands[1] && /\b(at|on|near|off|from|around|above|below|under|over|touching)\b/.exec(piece.slice(operands[0].index));
      const spot = place ? readPlainRule(`${/above|over|below|under/.test(place[1]) ? `price ${place[1]}` : 'price touches'} ${operands[1][1]}`, side) : null;
      return [rule(only(keys[0]), 'appears'), ...(spot ?? [])];
    }
    if (/@(?:highest|lowest)_20(?:~\d+)?@/.test(piece)) assume('I read support and resistance as the lowest and highest price of the last 20 candles.');

    const extreme = /over(bought|sold)/.exec(piece);
    if (extreme) {
      let part = keys.length > 0 ? partAt(keys[0]) : recipe.parts.find(p => /rsi|stoch|mfi/.test(p.indicator));
      if (!part) { part = partAt(add('rsi', [], 0)); assume('I used RSI 14 for overbought and oversold.'); }
      const edge = /stoch|mfi/.test(part.indicator) ? 20 : 30;
      const left = mainLine(part.key);
      const leaves = /\b(leaves?|exits?|out of|comes? back|coming|from|recovers?|crosses)\b/.test(piece);
      if (extreme[1] === 'sold') return [rule(left, leaves ? 'crosses-above' : 'below', edge)];
      return [rule(left, leaves ? 'crosses-below' : 'above', 100 - edge)];
    }

    const range = /between\s+(-?\d+(?:\.\d+)?)~(-?\d+(?:\.\d+)?)/.exec(piece);
    if (range) {
      const left = readOperand(operands[0]?.[1], side) ?? recent?.left;
      const [low, high] = [Number(range[1]), Number(range[2])].sort((a, b) => a - b);
      return typeof left === 'string' ? [rule(left, 'above', low), rule(left, 'below', high)] : null;
    }

    if (/\b(?:stacked|aligned|lined up|in order)\b/.test(piece)) {
      const own = operands.flatMap(o => keysOf(o[1], side));
      const averagesHere = (own.length > 1 ? own.map(partAt) : recipe.parts.filter(p => Object.values(MOVING_AVERAGES).includes(p.indicator))).sort((a, b) => Number(Object.values(a.inputs)[0]) - Number(Object.values(b.inputs)[0]));
      const up = /bullish|up/.test(piece) || (!/bearish|down/.test(piece) && isUp);
      return averagesHere.length > 1 ? averagesHere.slice(1).map((p, i) => rule(only(averagesHere[i].key), up ? 'above' : 'below', only(p.key))) : null;
    }

    const turned = /\b(?:turn(?:s|ed|ing)?|is|are|stays?)\s+(green|bullish|up|red|bearish|down)\b/.exec(piece) ?? /#\d+#\s+(green|bullish|red|bearish)\b/.exec(piece);
    if (turned) {
      const isGood = /green|bullish|up/.test(turned[1]);
      const isNow = !/^turn/.test(turned[0]);
      const pair = keys.length > 1 ? keys : recipe.bands.length > 0 && keys.length === 0 ? recipe.bands[0] : null;
      const above = isNow ? 'above' : 'crosses-above';
      const below = isNow ? 'below' : 'crosses-below';
      if (pair) {
        const [left, right] = Array.isArray(pair) ? [only(pair[0]), only(pair[1])] : [pair.left, pair.right];
        return [rule(left, isGood ? above : below, right)];
      }
      if (keys.length === 0 && !/histogram/.test(piece)) {
        const about = recipe.parts.find(p => recent && String(recent.left).startsWith(`${p.key}:`)) ?? recipe.parts.find(p => recent && String(recent.right).startsWith(`${p.key}:`)) ?? recipe.parts.find(p => p.key === mentioned) ?? recipe.parts.find(p => !isPattern(p));
        if (!about) return null;
        keys.push(about.key);
      }
      if (keys.length === 0) return null;
      const signal = signalLine(keys[0]);
      if (partEntry(partAt(keys[0])).overlay) return [rule('close', isGood ? above : below, mainLine(keys[0]))];
      if (/histogram/.test(piece)) return [rule(namedLine('histogram')!, isGood ? above : below, 0)];
      if (signal && partAt(keys[0]).indicator === 'macd') return [rule(mainLine(keys[0]), isGood ? above : below, signal)];
      return [rule(mainLine(keys[0]), isGood ? 'rising' : 'falling')];
    }

    // The cloud is two lines, and price has to be past both
    if (/\b(kumo|cloud|ribbon)\b/.test(piece) || (operands.some(o => partOf(o[1])?.indicator === 'ichimoku') && !/tenkan|kijun|conversion|base/.test(piece))) {
      const found = /\b(above|over|below|under|crosses|breaks?)\b/.test(piece);
      if (!found) return null;
      const up = /above|over/.test(piece) || (!/below|under/.test(piece) && isUp);
      const band = recipe.parts.some(p => p.indicator === 'ichimoku') ? undefined : recipe.bands[0];
      const key = band ? '' : recipe.parts.find(p => p.indicator === 'ichimoku')?.key ?? add('ichimoku', [], 0);
      return (band ? [band.left, band.right] : [`${key}:plot3`, `${key}:plot4`]).map(line => rule('close', up ? 'above' : 'below', line));
    }

    // "They cross back": the lines that crossed before, the other way
    if (operands.length === 0 && lastCross && /\bcross(?:es)?\b/.test(piece) && /\b(they|them|back|again|it|lines|averages)\b/.test(piece)) return [{ ...lastCross, within: undefined, test: isUp ? 'crosses-above' : 'crosses-below' }];
    // "Both are above the 50 EMA": the two that were just compared
    const shared = /\b(?:both|they|all)\b.*\b(above|over|below|under)\b/.exec(piece);
    if (shared && operands.length === 1 && recent && typeof recent.right === 'string' && recipe.parts.some(p => recent!.left.startsWith(`${p.key}:`))) {
      const line = readOperand(operands[0][1], side);
      if (line !== null) return [recent.left, recent.right].map(l => rule(l, /above|over/.test(shared[1]) ? 'above' : 'below', line));
    }

    const crossing = /\b(?:cross(?:es|ed|ing)?|breaks?|breaking)\b\s*(?:back\s+|out\s+|the\s+)?(above|over|up|below|under|down)?/.exec(piece);
    const contact = /\b(bounc\w*|reject\w*|retest\w*|pull ?backs?|pulls? back|retrac\w*|respects?|holds?|supports?|touch\w*|taps?|hits?|reach\w*|(?:comes?|gets?|goes?|moves?|falls?|drops?|trades?|is|returns?) (?:back |down |up )*(?:to|into|at|near|on)|returns?|dips?|at|near)\b/.exec(piece);
    const position = /\b(above|over|greater|higher|more|bigger)\b/.exec(piece) ? 'above' : /\b(below|under|less|lower(?!\s+(?:#|band|bollinger|line|channel|keltner|donchian))|beneath|smaller)\b/.exec(piece) ? 'below' : null;
    const direction = /\b(rising|rises?|going up|goes up|green)\b/.test(piece) ? 'rising' : /\b(falling|falls?|going down|goes down|drop(?:s|ping)|red)\b/.test(piece) ? 'falling' : null;

    if (contact && !crossing && !(position && operands.length > 1 && !/bounc|reject|pull|retest/.test(contact[1]))) {
      const isTouch = /^(touch|tap|hit|reach|come|get|return|dip|go|move|fall|drop|trade|is|at|near)/.test(contact[1]);
      const after = [...operands].reverse().find(o => !/^(price|candles?|close)$/.test(o[1]) && o[1] !== 'open' && (o.index > contact.index || operands.length === 1 || !/^-?\d/.test(o[1])));
      const target = after ? readOperand(after[1], side) : /\b(it|that|level|retest\w*)\b/.test(piece) && recent && typeof recent.right === 'string' && isPriceLine(recent.right) ? recent.right : null;
      if (typeof target === 'string' && /^(highest|lowest)@/.test(target) && (!after || /retest|pull|retrac|return/.test(contact[1]))) {
        if (!untestable.includes('coming back to a level that was broken')) untestable.push('coming back to a level that was broken');
        return [];
      }
      if (typeof target === 'number') {
        const left = readOperand(operands.find(o => o !== after)?.[1], side) ?? recent?.left;
        if (typeof left !== 'string' || isPriceLine(left)) return null;
        return [rule(left, target < 50 && isPercent(left) || target < 0 ? 'crosses-below' : 'crosses-above', target)];
      }
      if (typeof target === 'string' && isPriceLine(target)) {
        const many = keysOf(after?.[1], side);
        const targets = many.length > 1 ? [only(many[0])] : [target];
        if (!isTouch) return rejects(targets[0]);
        const title = titleOf(target);
        // A trade that is closed at a line comes to it from the side it opened on
        if (context?.isExit && !/^(upper|highest|dayhigh|lower|lowest|daylow)/i.test(title)) return [isUp ? rule('low', 'below', target) : rule('high', 'above', target)];
        if (/^(upper|highest|dayhigh)/i.test(title)) return [rule('high', 'above', target)];
        if (/^(lower|lowest|daylow)/i.test(title)) return [rule('low', 'below', target)];
        return [rule('low', 'below', target), rule('high', 'above', target)];
      }
      if (typeof target === 'string' && operands.length > 1) return null;
    }

    // "9 EMA above 21 EMA above 50 EMA"
    const steps = [...piece.matchAll(/\b(above|below)\b/g)];
    if (!crossing && steps.length > 1 && operands.length === steps.length + 1) {
      const lines = operands.map(o => readOperand(o[1], side));
      if (lines.every(l => typeof l === 'string')) return steps.map((s, i) => rule(lines[i] as Ref, s[1] as Test, lines[i + 1] as Ref));
    }

    let test: Test | null = null;
    const way = crossing && !crossing[1] ? (/\b(up|upwards?|upside|from below|from under)\b/.test(piece) ? 'up' : /\b(down|downwards?|downside|from above)\b/.test(piece) ? 'down' : undefined) : crossing?.[1];
    if (crossing) test = /above|over|up/.test(way ?? '') ? 'crosses-above' : way ? 'crosses-below' : /@(lowest|daylow)|\blower|\bbottom/.test(piece) ? 'crosses-below' : /@(highest|dayhigh)|\bupper|\btop/.test(piece) ? 'crosses-above' : isUp ? 'crosses-above' : 'crosses-below';
    else if (position) test = position;
    else if (direction) test = direction;
    // "RSI 30": past it on its own side of the middle
    const level = operands.find(o => /^-?\d/.test(o[1]));
    if (!test && keys.length === 1 && level && isPercent(only(keys[0]))) return [rule(mainLine(keys[0]), Number(level[1]) < 50 ? 'below' : 'above', Number(level[1]))];
    if (!test) return null;
    const at = crossing?.index ?? piece.search(/\b(above|over|greater|higher|more|bigger|below|under|less|lower(?! (?:#|band|line|channel))|beneath|smaller|ris|fall|going|goes|drop|green|red)/);
    const leftText = operands.filter(o => o.index < at).pop()?.[1];
    const rightText = operands.find(o => o.index > at)?.[1];
    if (test === 'rising' || test === 'falling') {
      const left = readOperand(leftText ?? rightText, side) ?? (/\bit\b/.test(piece) && recent ? (recipe.parts.some(p => String(recent!.right).startsWith(`${p.key}:`)) && /^(close|low|high|open)$/.test(recent.left) ? recent.right as Ref : recent.left) : null);
      return typeof left === 'string' ? [rule(left, test)] : null;
    }
    // "12 and 21 EMA cross": the first against the second
    const leftKeys = keysOf(leftText, side);
    const rightKeys = keysOf(rightText, side);
    if (leftKeys.length > 1 && !rightText) return leftKeys.slice(1).map((key, i) => rule(only(leftKeys[i]), test!, only(key)));
    if (keys.length > 1 && operands.length === 1) return [rule(only(keys[0]), test, only(keys[1]))];
    let right = readOperand(rightText, side);
    let left = leftText ? readOperand(leftText, side) : null;
    // "MACD crosses up", "stochastic crossover"
    if (right === null && typeof left === 'string' && leftKeys.length === 1) right = signalLine(leftKeys[0]) ?? (isPriceLine(left) ? null : null);
    if (left === null && leftText === undefined) {
      if (right === null && recent) { const own = recipe.parts.find(p => recent!.left.startsWith(`${p.key}:`)); [left, right] = [recent.left, (typeof recent.right === 'number' && crossing && own && signalLine(own.key)) || recent.right]; }
      else if (typeof right === 'string' && signalLine(rightKeys[0] ?? '') && crossing && !crossing[1]) [left, right] = [right, signalLine(rightKeys[0])];
      else left = typeof right === 'number' && recent && !isPriceLine(recent.left) ? recent.left : 'close';
    }
    // "Price crosses the 50 EMA" leaves it to the EMA alone to say what is crossed
    if (right === null && typeof left === 'string' && left !== 'close' && isPriceLine(left) && crossing) [left, right] = ['close', left];
    // "If price is above, only buy": above the line that was just named
    if (right === null && left === 'close' && !rightText && mentioned && isPlain(mentioned)) right = only(mentioned);
    if (left === null || right === null || left === right || typeof left === 'number') return null;
    // An indicator with a scale of its own, compared with price, is a slip
    if (typeof right === 'number' && left === 'close' && right <= 100 && recipe.parts.some(p => PERCENTAGES.test(p.indicator)) && !/price/.test(piece)) left = mainLine(recipe.parts.find(p => PERCENTAGES.test(p.indicator))!.key);
    if (rightKeys.length > 1) return rightKeys.map(key => rule(left as Ref, test!, only(key)));
    // "Crosses the signal line below zero", "crosses above %D under 20"
    const also = operands.filter(o => o.index > at && o[1] !== rightText).find(o => o[1] === 'zero' || /^-?\d/.test(o[1]));
    const where = also && /\b(above|over|below|under)\s*$/.exec(piece.slice(0, also.index));
    if (also && where && crossing && !isPriceLine(left)) return [rule(left, test, right), rule(left, /above|over/.test(where[1]) ? 'above' : 'below', also[1] === 'zero' ? 0 : Number(also[1]))];
    return [rule(left, test, right)];
  };

  const mirror = (rule: Rule): Rule => mirrorRule(recipe, rule, (id, timeframe) => add(id, [], timeframe));

  // --- Stops and targets ---
  const exits: Record<Side, Rule[][]> = { buy: [], sell: [] };
  const anyExits: Rule[][] = []; // for whichever side is traded, written for a buy
  const pipsOf = (m: Market) => pipOf(m) !== 1;
  const traded = () => findMarket(setup.marketId ?? market.id);
  const readOrders = (sentenceText: string): string => {
    let rest = sentenceText;
    const ORDER = /\b(trailing stop(?: loss)?|trail(?:ing|s)?(?: (?:my|the|it|a|rest|remaining|remainder|runner|other|half|stop|stop loss))*|stop loss|stops?(?! trading| when| if| buying| selling)|take profits?|(?:profit )?targets?|aim(?:ing)?(?: for| at)?|exit (?:at|for)|profit of)\b/g;
    const taken: [number, number][] = [];
    const orders = [...rest.matchAll(ORDER)].filter((o, i, all) => i === 0 || o.index > all[i - 1].index + all[i - 1][0].length + 1 || !/stop/.test(all[i - 1][0]));
    orders.forEach((order, n) => {
      const start = order.index;
      const end = start + order[0].length;
      const next = orders[n + 1]?.index ?? rest.length;
      const ahead = rest.slice(end, next);
      const cut = ahead.search(/,(?!\s*\d)|\b(?:buy|sell|long|short|when|if|and (?=(?:a |my |the |price|exit|risk|#|move))|exit|risk)\b/);
      const after = cut < 0 ? ahead : ahead.slice(0, cut);
      const floor = n === 0 ? 0 : Math.max(orders[n - 1].index + orders[n - 1][0].length, ...taken.map(t => t[1]));
      const behind = rest.slice(floor, start);
      const from = floor + Math.max(0, behind.search(/[^,;]*$/), behind.lastIndexOf(' and ') + 1, behind.lastIndexOf(' with ') + 1);
      const before = rest.slice(from, start);
      const [first] = amountsIn(after);
      const priors = amountsIn(before);
      const prior = priors[priors.length - 1];
      // "2% stop loss 4% take profit": the numbers come first, so the next one belongs to the next word
      const priorFits = prior && /^\s*(?:a |an |the |my |fixed |of )*$/.test(before.slice(prior.end));
      const amount = priorFits && (!first || (n + 1 < orders.length && cut < 0)) ? prior : first ?? (priorFits ? prior : undefined);
      const isPrior = amount !== undefined && amount === prior;
      const place = isPrior ? '' : after;
      const isTrail = /^trail/.test(order[0]);
      const reached = !isTrail && !/^stop/.test(order[0]) ? /(#\d+#)\s*(?:is |at |of |above |below |crosses |hits |reaches )*(\d+)/.exec(place) : null;
      const gauge = reached && readOperand(reached[1], 'buy');
      const isStop = !isTrail && /^stop/.test(order[0]);
      let isRead = true;
      const swing = /@(?:(?:highest|lowest|candles)_(\d+)|candle)@/.exec(place);
      const line = /(?:(?:upper|lower|middle|top|bottom) )?#\d+#|(?:upper|lower|middle|top|bottom)(?: (?:band|line|channel|bollinger|keltner))+/.exec(place)?.[0];
      if (reached && typeof gauge === 'string' && isPercent(gauge)) {
        // Written for a buy, whose targets are in the upper half
        anyExits.push([{ left: gauge, test: 'crosses-above', right: Math.max(+reached[2], 100 - +reached[2]) }]);
        setup.targetR ??= null;
      } else if (isStop && !amount && /@drawn_/.test(place)) {
        const [, kind, ratio] = /@drawn_([a-z]+)(?:_(\d+))?@/.exec(place)!;
        Object.assign(setup, { stopKind: 'line', stopRef: `drawn-stop.${kind}${ratio ? Number(ratio) / 1000 : ''}` });
        assume('The stop goes a quarter of an average candle beyond your drawing.');
      } else if (isStop && swing) {
        setup.stopKind = 'swing';
        setup.stopSize = swing[1] === undefined ? 1 : swing[1] === '20' ? 10 : Number(swing[1]);
        setup.stopRef = null;
        if (swing[1] === '20' || swing[1] === '10') assume('I put the stop at the lowest or highest price of the last 10 candles.');
      } else if (isStop && line && !amount) {
        const ref = readOperand(line, 'buy');
        if (typeof ref === 'string' && isPriceLine(ref)) Object.assign(setup, { stopKind: 'line', stopRef: ref });
        else isRead = false;
      } else if (isStop && amount) {
        const kind = amount.unit === '%' ? 'percent' : amount.unit === 'range' ? 'range' : amount.unit === 'pips' || (amount.unit === '' && pipsOf(traded())) ? 'pips' : null;
        if (kind) Object.assign(setup, { stopKind: kind, stopSize: amount.size, stopRef: null });
        else isRead = false;
      } else if (isStop) {
        isRead = false;
      } else if (isTrail) {
        const stopSize = setup.stopSize ?? 2;
        if (line) {
          const ref = readOperand(line, 'buy');
          if (typeof ref === 'string') { anyExits.push([{ left: 'close', test: 'crosses-below', right: ref }]); assume('A stop that trails along a line closes the trade when a candle closes past it.'); }
        } else if (amount && (amount.unit === 'r' || amount.unit === '')) setup.trailR = amount.size;
        else if (amount && setup.stopKind === undefined) Object.assign(setup, { stopKind: amount.unit === '%' ? 'percent' : amount.unit === 'range' ? 'range' : 'pips', stopSize: amount.size, stopRef: null, trailR: 1 });
        else if (amount && ((amount.unit === '%' && setup.stopKind === 'percent') || (amount.unit === 'range' && (setup.stopKind ?? 'range') === 'range') || (amount.unit === 'pips' && setup.stopKind === 'pips'))) setup.trailR = Number((amount.size / stopSize).toFixed(2));
        else { setup.trailR = 1; assume('The stop trails 1R behind the best price.'); }
      } else if (amount) {
        if (amount.unit === 'r' || (amount.unit === '' && amount.size <= 20 && !pipsOf(traded()))) Object.assign(setup, { targetR: amount.size, targetKind: 'R' });
        else if (amount.unit === '%') Object.assign(setup, { targetR: amount.size, targetKind: 'percent' });
        else if (amount.unit === 'pips' || (amount.unit === '' && pipsOf(traded()))) Object.assign(setup, amount.unit === '' && amount.size <= 5 ? { targetR: amount.size, targetKind: 'R' } : { targetR: amount.size, targetKind: 'pips' });
        else if (amount.unit === 'range' && (setup.stopKind ?? 'range') === 'range') Object.assign(setup, { targetR: Number((amount.size / (setup.stopSize ?? 2)).toFixed(2)), targetKind: 'R' });
        else isRead = false;
      } else if (/@(?:highest|dayhigh|lowest|daylow)|#\d+#|\b(?:upper|lower|middle|opposite) (?:band|line|channel|bollinger)/.test(place)) {
        // A target at a line is an exit rule. Written for a buy, whose targets are above it.
        const found = /@\w+@|(?:(?:upper|lower|middle|top|bottom) )?#\d+#|(?:upper|lower|middle) \w+/.exec(place)?.[0].replace('lowest', 'highest').replace('daylow', 'dayhigh').replace(/^lower/, 'upper');
        const ref = readOperand(found ?? 'upper band', 'buy');
        if (typeof ref === 'string' && isPriceLine(ref)) { anyExits.push([{ left: 'high', test: 'above', right: ref }]); setup.targetR = null; } else isRead = false;
      } else if (/^\s*(?:$|,|when|if|once)/.test(rest.slice(end)) || cut >= 0) {
        // "Take profit when RSI is above 70" is an exit rule, which is read with the others
        if (/^(?:take profit|target)/.test(order[0]) && /^\s*(?:when|if|once|at|on)?\s*/.test(rest.slice(end)) && /\b(?:when|if|once)\b/.test(rest.slice(end))) { taken.push([start, end]); setup.targetR ??= null; exitWords.push(start); return; }
        isRead = false;
      } else isRead = false;
      // "TP RR 2": the ratio was read on its own
      if (!isRead && !isStop && !isTrail && setup.targetR && !/[a-z0-9]/.test(place.replace(/\b(at|is|of|a|the|my)\b/g, ''))) isRead = true;
      if (isRead) taken.push(isPrior ? [from + prior!.index, end] : [start, end + (amount && !swing && !line ? amount.end + (/^\s*(?:away )?(?:below|above|under|over|from|beyond)(?: (?:the|my))? (?:entry|price|it|open)(?: price)?/.exec(after.slice(amount.end))?.[0].length ?? 0) : after.length)]);
      else if (!/@no@/.test(rest.slice(start, end + after.length))) { skipped.push(say(rest.slice(isPrior ? from : start, end + after.length))); taken.push([start, end + after.length]); } else taken.push([start, end + after.length]);
    });
    taken.sort((a, b) => b[0] - a[0]).forEach(([a, b]) => { rest = `${rest.slice(0, a)}${exitWords.includes(a) ? ' exit ' : ' , '}${rest.slice(b)}`; });
    exitWords.length = 0;
    return rest;
  };
  const exitWords: number[] = [];
  /** A piece of the text in the user's words again */
  const say = (piece: string) => piece.replace(/#(\d+)#/g, (_, n) => { const t = terms[Number(n)]; return t.either ? partEntry({ indicator: t.either } as Part).name.replace(/ \(.*/, '') : t.keys.map(k => partEntry(partAt(k)).shortName).join('/'); })
    .replace(/@highest_(\d+)@/g, 'high of $1 candles').replace(/@lowest_(\d+)@/g, 'low of $1 candles').replace(/@candles?(?:_\d+)?@/g, 'swing').replace(/@drawn_(\w+?)(?:_\d+)?@/g, (_, w) => `your ${({ any: 'drawing', fork: 'pitchfork', pattern: 'chart pattern', freehand: 'freehand drawing', note: 'note', time: 'time line', profile: 'volume profile', trade: 'drawn trade' } as Record<string, string>)[w] ?? w}`).replace(/@(\w+)@/g, (_, w) => w.replace('_', ' ')).replace(/~/g, ' and ').replace(/rangex/g, 'ATR').replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');

  // --- Reading the sentences ---
  const entries: Record<Side, Rule[][]> = { buy: [], sell: [] };
  const filters: Record<Side | 'any', Rule[]> = { buy: [], sell: [], any: [] };
  const mirrored: Side[] = [];
  let isMarked = false; // whether any rule named a side
  let context: Context | null = null;
  const negate = (rules: Rule[]): Rule[] | null => (rules.length === 1 && ['above', 'below', 'rising', 'falling'].includes(rules[0].test) ? [{ ...rules[0], test: OPPOSITE[rules[0].test] }] : null);

  const marks0 = (piece: string) => [...piece.matchAll(MARK)].length;
  text.replace(/=/g, ' ').split(/[;!?\n]|\.(?!\d)/).map(readOrders).forEach(part => {
    const links = part.replace(/[/()[\]:=]/g, ' ').replace(/\b(buys?|longs?)\s+(?:and|or|&)?\s*(sells?|shorts?)\b/g, 'buy or sell').split(LINK);
    let link = '';
    let saidSide = false; // whether this sentence has named a side yet
    let hasRules = false; // since the last side was named
    let isRuleFirst = false; // "RSI above 50 then buy, RSI below 50 then sell"
    let isUnless = false;
    let isAfterThen = false;
    let waiting: { rules: Rule[]; or: boolean; then: boolean }[] = []; // rules from before the side in "when RSI is above 50, buy"

    let choices: number | null = null; // the first of several candles joined by "or"
    /** What was so before "then" need not still be so */
    const earlier = (set: Rule[]) => {
      const isMoment = (r: Rule) => /crosses|appears/.test(r.test) || typeof r.right === 'number' || /^(low|high)$/.test(r.left) || set.some(o => /^(low|high)$/.test(o.left) && o.right === r.right && r.left === 'close');
      if (set.some(r => isMoment(r) && !r.within)) assume('Where one thing has to happen before another, the first may be up to 10 candles earlier.');
      set.forEach((r, i) => { if (!r.within && isMoment(r)) set[i] = { ...r, within: 10 }; });
    };
    const store = (rules: Rule[], isOr: boolean) => {
      const to = context;
      const put = (sets: Rule[][], list: Rule[]) => {
        const previous = sets[sets.length - 1];
        // "Sweeps the low and closes back above it" says one thing twice
        list = list.filter(n => !(n.left === 'close' && /crosses/.test(n.test) && previous?.some(r => /^(low|high)$/.test(r.left) && r.right === n.right) && previous.some(r => r.left === 'close' && r.right === n.right)));
        if (list.length === 0) return;
        if (isOr && previous?.length > 0 && previous.every(r => r.test === 'appears') && list[0].test === 'appears') choices = sets.length - 1;
        else if (isOr) choices = null;
        const [first, ...rest] = list;
        if (choices !== null && isOr) {
          // "A hammer or an engulfing at support, with RSI below 40": what follows counts for both
          sets.push([first]);
          for (let i = choices; i < sets.length; i++) sets[i].push(...rest);
          return;
        }
        if (sets.length === 0 || (isOr && previous.length > 0)) sets.push([]);
        const set = sets[sets.length - 1];
        if (isAfterThen) earlier(set);
        for (let i = choices ?? sets.length - 1; i < sets.length; i++) {
          // "Oversold and crosses up" on one line can't both be so on one candle. The crossing says it all.
          const kept = sets[i].filter(r => !list.some(n => /crosses/.test(n.test) && /^(above|below)$/.test(r.test) && !r.within && n.left === r.left && n.right === r.right));
          sets[i] = [...kept, ...list];
        }
      };
      if (!to) {
        if (isAfterThen) earlier(filters.any);
        isAfterThen = false;
        filters.any.push(...rules);
        return;
      }
      if (to.isFilter && !to.isExit) { to.sides.forEach((s, i) => filters[s].push(...(i === 0 ? rules : rules.map(mirror)))); hasRules = true; return; }
      if (to.isExit) {
        if (to.sides.length === 0) { if (isOr || anyExits.length === 0 || to.isNew) anyExits.push([...rules]); else anyExits[anyExits.length - 1].push(...rules); }
        to.sides.forEach((s, i) => { if (to.isNew && exits[s].length > 0) exits[s].push([]); put(exits[s], i === 0 ? rules : rules.map(mirror)); });
      } else if (to.isNegative) to.sides.forEach((s, i) => filters[s].push(...(i === 0 ? rules : rules.map(mirror))));
      else to.sides.forEach((s, i) => { if (to.isNew && entries[s].length > 0) entries[s].push([]); put(entries[s], i === 0 ? rules : rules.map(mirror)); });
      to.isNew = false;
      isAfterThen = false;
      hasRules = true;
      isMarked = true;
    };

    const condition = (piece: string, isWaiting: boolean, next?: Side) => {
      if (/@no@/.test(piece)) return;
      if (!/[a-z0-9@#]/.test(piece)) return;
      const isNegative = isUnless || NEGATIVE.test(piece);
      const side: Side = isWaiting ? next ?? 'buy' : !context ? 'buy' : context.sides.length === 0 ? 'sell' : context.isExit ? otherSide(context.sides[0]) : context.sides[0];
      let rules = readRule(piece, side);
      if (rules && isNegative && !context?.isNegative) rules = negate(rules);
      else if (rules && context?.isNegative) rules = negate(rules);
      if (rules) {
        const isOr = link === 'or' && (isWaiting ? waiting.length > 0 : hasRules);
        if (rules.length === 0) return;
        if (isWaiting) { waiting.push({ rules, or: isOr, then: isAfterThen }); isAfterThen = false; }
        else store(rules, isOr);
        return;
      }
      const left = piece.replace(/#\d+#|@\w+@/g, ' ').split(/[^\w%'.-]+/).map(w => w.replace(/^[.'-]+|[.'-]+$/g, '')).filter(Boolean);
      const isInRule = context !== null || /\b(above|below|crosses|over|under)\b/.test(piece);
      if (isInRule && !isWaiting) { if (left.some(w => !FILLER.test(w)) || /@\w+@/.test(piece)) skipped.push(say(piece)); } else {
        const colorless = left.filter(w => !(w in COLORS) && !FILLER.test(w) && !ORDINARY_IN_LINES.test(w));
        if (isInRule && colorless.length > 0) skipped.push(say(piece));
        else skipped.push(...colorless.filter(w => !isOrdinary(w)));
      }
    };

    links.forEach((piece, n) => {
      if (n % 2 === 1) {
        // "Or when" is still an "or"
        if (!(link === 'or' && (piece === ',' || !/[a-z0-9@#]/.test(links[n - 1])))) link = piece; if (/^(then|after that|followed by)$/.test(piece)) isAfterThen = true; if (piece === 'unless') isUnless = true;
        return;
      }
      const named = /#\d+#/.exec(piece)?.[0];
      if (named) mentioned = keysOf(named, 'buy')[0] ?? mentioned;
      if (/\bopposite\b/.test(piece)) {
        const named = [...piece.matchAll(MARK)].find(m => m[3] ?? m[2]);
        if (/\bopposite (?:signal|direction|cross|trade|buy|sell)/.test(piece) && (context?.isExit || /\b(?:exit|close|get out)\b/.test(piece))) { setup.exitsOnOpposite = true; return; }
        if (context?.isExit && !named) { setup.exitsOnOpposite = true; return; }
        const to: Side = named ? sideOf(named[3] ?? named[2]) : context && context.sides.length === 1 && entries[context.sides[0]].length === 0 ? context.sides[0] : entries.buy.length > 0 ? 'sell' : 'buy';
        mirrored.push(to);
        hasRules = true;
        return;
      }
      if (marks0(piece) === 0 && NEGATIVE.test(piece) && /\b(trade|trades|trading|enter|entries|take)\b/.test(piece)) isUnless = true;
      if (/\bonly trade|\btrade only|\btrades? only\b|\bfilter\b/.test(piece) && !new RegExp(String.raw`\b(?:${SIDE})\b`).test(piece)) context = null;
      const marks = [...piece.matchAll(MARK)];
      let from = 0;
      marks.forEach((mark, i) => {
        const before = piece.slice(from, mark.index);
        const opensCondition = i === marks.length - 1 && STARTS_CONDITION.test(links[n + 1] ?? '') && !/[a-z0-9@#]/.test(piece.slice(mark.index + mark[0].length));
        // "Above the EMA for buys, below it for sells": the side comes after its rule
        // "Buy EMA 9 above EMA 20 sell EMA 9 below EMA 20": what is said right after a side is its rule
        const goesOn = /[a-z0-9@#]/.test(`${piece.slice(mark.index + mark[0].length)} ${links.slice(n + 1).join(' ')}`);
        const isForLast = saidSide && !hasRules && context !== null && !isRuleFirst && goesOn && /[#@]\w+[#@]|\b(?:above|below|crosses)\b/.test(before);
        const isForMark = !(saidSide && opensCondition) && !isForLast;
        const sides = (mark[2] ?? mark[3]) ? [sideOf(mark[2] ?? mark[3])] : [];
        const next: Context = { sides, isExit: Boolean(mark[1]), isNegative: !mark[1] && (NEGATIVE.test(before) || isUnless), isFilter: /^filter/.test(mark[3] ?? '') || /\bonly\b/.test(`${before} ${mark[0]}`), isNew: !/\bonly\b/.test(`${before} ${mark[0]}`) && !NEGATIVE.test(before) };
        const isJoined = saidSide && !hasRules && context !== null && context.isExit === next.isExit && waiting.length === 0 && !/[a-z0-9]{3,}/.test(before.replace(/\b(go|enter|and|the|look|for|take)\b/g, ''));
        if (next.isExit && sides.length === 0 && context && saidSide) next.sides = context.sides;
        if (isForMark) {
          const held = context;
          context = isJoined ? { ...next, sides: [...new Set([...held!.sides, ...sides])] } : next;
          hasRules = isJoined ? hasRules : false;
          const rule = before.replace(NEGATIVE, ' ');
          waiting.forEach(w => { if (w.then) isAfterThen = true; store(w.rules, w.or); });
          if (waiting.length > 0) isRuleFirst = true;
          if (waiting.length > 0 && link === 'then') isAfterThen = true;
          waiting = [];
          if (/\b(above|below|crosses|over|under|rising|falling|turns|is|bounc\w*|touch\w*|breaks?|hits?|overbought|oversold)\b|[#@]\w+[#@]/.test(rule)) condition(rule, false);
        } else {
          condition(before, false);
          context = isJoined ? { ...next, sides: [...new Set([...context!.sides, ...sides])] } : next;
          hasRules = false;
        }
        saidSide = true;
        from = mark.index + mark[0].length;
      });
      const tail = piece.slice(from);
      // The next side in the sentence, if what comes before it is its rule
      const rest = links.slice(n + 1).join(' ');
      const [ahead] = [...rest.matchAll(MARK)];
      const claims = ahead && !/^\s*,?\s*(?:when|if|once)\b/.test(rest.slice(ahead.index + ahead[0].length));
      const isStart = !saidSide && marks.length === 0 && (/\b(?:when|if|once|wait|waiting|then|after|needs?|want|look|see)\b/.test(part) || Boolean(claims));
      const word = ahead?.[2] ?? ahead?.[3];
      condition(tail, Boolean(ahead && (isStart ? claims || !ahead[1] : isRuleFirst && claims)), word ? sideOf(word) : undefined);
    });
    if (waiting.length > 0) waiting.forEach(w => store(w.rules, w.or));
  });

  // --- Putting it together ---
  // "Only buy when ..." is a condition on top of the others, unless there are no others
  const hasEntries = entries.buy.length + entries.sell.length > 0;
  (['buy', 'sell'] as const).forEach(side => { if (!hasEntries && filters[side].length > 0 && filters.any.length === 0) { entries[side] = [filters[side]]; filters[side] = []; } });
  mirrored.forEach(side => {
    const from = otherSide(side);
    if (entries[from].length === 0) skipped.push('opposite');
    entries[side] = entries[from].map(set => set.map(mirror));
    if (exits[side].length === 0) exits[side] = exits[from].map(set => set.map(mirror));
    if (filters[side].length === 0) filters[side] = filters[from].map(mirror);
  });
  if (entries.buy.length + entries.sell.length === 0 && filters.any.length > 0) {
    if (!setup.side || setup.side === 'both') assume('You didn’t say when to buy and when to sell, so I buy on these rules and sell on their opposite.');
    if (setup.side !== 'sell') entries.buy = [[]];
    if (setup.side !== 'buy') entries.sell = [[]];
  }
  const isNeutral = setup.side === 'sell' && entries.buy.length === 0 && !isMarked;
  const isTwoSided = entries.buy.length > 0 && entries.sell.length > 0;
  (['buy', 'sell'] as const).forEach(side => {
    if (entries[side].length === 0) return;
    const shared = filters.any.map(r => (side === 'sell' && (isTwoSided || isNeutral) ? mirror(r) : r));
    entries[side].forEach(set => set.push(...filters[side], ...shared));
    exits[side].push(...anyExits.map(set => (side === 'sell' ? set.map(mirror) : set)));
  });
  // A sweep, the break after it and the gap that it leaves are never one and the same candle
  [...entries.buy, ...entries.sell].forEach(set => {
    const isSweep = (r: Rule) => /^(low|high)$/.test(r.left) && /^(highest|lowest|day)/.test(String(r.right)) && set.some(o => o !== r && o.left === 'close' && o.right === r.right);
    const swept = set.filter(isSweep).map(r => r.right);
    const isBreak = (r: Rule) => r.left === 'close' && /crosses/.test(r.test) && /^(highest|lowest|day)/.test(String(r.right)) && !swept.includes(r.right);
    const hasGap = set.some(r => /^gap-/.test(r.left));
    const hasBreak = set.some(isBreak);
    // What comes after an impulse move or something on longer candles, such as a cross on the 5m, is never on the very same candle
    const sizeOf = (r: Rule) => recipe.parts.find(p => r.left.startsWith(`${p.key}:`))?.timeframe || sizeOfExtra(r.left);
    const isEarlier = (r: Rule) => r.test === 'appears' && (/^(?:impulse|drawn-(?!over|under))/.test(r.left) || sizeOf(r) > 0);
    if (set.some(o => !isEarlier(o) && (/crosses|appears/.test(o.test) || /^(low|high)$/.test(o.left)))) {
      set.forEach((r, i) => {
        if (!isEarlier(r) || r.within) return;
        set[i] = { ...r, within: Math.min(MOST_EARLIER, 20 * Math.max(1, chartSize ? sizeOf(r) / chartSize : 1)) };
        assume(`“${refName(recipe, r.left)}” may be up to ${set[i].within} candles before the rest of the rules.`);
      });
    }
    set.forEach((r, i) => {
      if (r.within || !((hasGap || hasBreak) && swept.includes(r.right)) && !(hasGap && isBreak(r))) return;
      set[i] = { ...r, within: 10 };
      assume('Where one thing has to happen before another, the first may be up to 10 candles earlier.');
    });
  });
  // "Wait for RSI to go below 40, buy when it is back above 40": down first, then up
  (['buy', 'sell'] as const).forEach(side => entries[side].forEach(set => set.forEach((r, i) => {
    const goesBack = set.some(o => o !== r && o.left === r.left && (o.right === r.right || (/crosses/.test(r.test) && r.left !== 'close')) && /crosses/.test(o.test) && o.test.includes('above') !== r.test.includes('above'));
    if (goesBack && !r.within && /above|below/.test(r.test) && r.test.includes(side === 'buy' ? 'below' : 'above')) set[i] = { ...r, within: 10 };
  })));
  const flat = (sets: Rule[][]): Rule[] => sets.filter((set, i) => set.length > 0 && sets.findIndex(o => JSON.stringify(o) === JSON.stringify(set)) === i).flatMap((set, i) => {
    const unique = set.filter((r, k) => set.findIndex(o => JSON.stringify([o.left, o.test, o.right]) === JSON.stringify([r.left, r.test, r.right])) === k);
    return unique.map((r, k) => (i > 0 && k === 0 ? { ...r, or: true } : r));
  });
  recipe.signals = { buy: flat(entries.buy), sell: flat(entries.sell) };
  if (exits.buy.length + exits.sell.length > 0) setup.exits = { buy: flat(exits.buy), sell: flat(exits.sell) };

  if (isStrategy) {
    const rules = JSON.stringify([recipe.signals, setup.exits, setup.stopRef]);
    const isUsed = (p: Part) => rules.includes(`"${p.key}:`);
    recipe.parts.filter(p => !isUsed(p) && !recipe.parts.some(o => o.indicator === p.indicator && isUsed(o))).forEach(p => skipped.push(`${partName(p)} (I found no rule for it)`));
    recipe = { ...recipe, parts: recipe.parts.filter(isUsed), bands: [] };
  }

  // With one candle size in the text, that is the chart. With several, the shortest is.
  const sizes = [...new Set([chartSize, ...chartTimes, ...recipe.parts.map(p => p.timeframe).filter(Boolean)])].sort((a, b) => a - b);
  const chart = chartSize || (chartTimes.length > 0 ? Math.min(...chartTimes) : sizes[0]);
  if (chart) setup.timeframeId = TIMEFRAMES.find(t => t.seconds === chart)!.id;

  recipe = tidy(recipe);
  const parts = [...new Set(recipe.parts.map(partName))];
  recipe.name = `${parts.slice(0, 3).join(' + ')}${parts.length > 3 ? ' and more' : ''}`.slice(0, 40) || 'Price action';
  return { recipe, setup, skipped: [...new Set(skipped.filter(Boolean))], untestable, fixes: corrected.fixes, assumed };
};

/** For drawing: the lines, bands and arrows of a description. */
export const describeToRecipe = (sentence: string): Reading => {
  const { setup, ...reading } = interpret(sentence, MARKETS[0], 'UTC', false);
  const hasOrders = setup.exits !== undefined || setup.stopKind !== undefined || setup.targetR !== undefined || setup.trailR !== undefined;
  return { ...reading, skipped: [...reading.skipped, ...reading.untestable, ...(hasOrders ? ['stops, targets and exits (Strategy test under Backtesting reads those)'] : [])] };
};

/** For testing: everything that a description says about a strategy. `zone` is the clock that times are meant in. */
export const readStrategy = (sentence: string, market: Market, zone: string, drawn: DrawnKind[] = []): StrategyReading => {
  const reading = interpret(sentence, market, zone, true, drawn);
  const { marketId, costPct } = reading.setup;
  return { ...reading, setup: { ...reading.setup, ...(marketId && costPct === undefined ? { costPct: defaultCost(findMarket(marketId)) } : {}) } };
};
