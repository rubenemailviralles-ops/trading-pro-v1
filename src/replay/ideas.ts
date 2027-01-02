import { mirrorFound, SPAN_OF } from './found';

/**
 * Reads what a description says about things that a trader would draw or look for by eye, such as an order block or the
 * high of a session. Each becomes a token in the text, which the rules are then read from.
 */
export interface Idea {
  shape: string;
  /** The side it is for, when the words say so */
  way: 'up' | 'down' | null;
  param?: string;
  inner?: string;
}
export interface Ideas {
  text: string;
  /** Things that happen: "@idea_0@" */
  ideas: Idea[];
  /** Prices: "@spot_0@" */
  spots: string[];
  /** The high and the low of the range that was named: "@range@" */
  range: { high: string; low: string } | null;
  assumed: string[];
  /** The candles to trade on when the text names none */
  timeframeId?: string;
}

interface Around {
  zone: string;
  isCrypto: boolean;
  /** What round numbers are apart, when that is not clear from the price */
  roundStep: number | null;
  /** The main line of an indicator, which is added to the recipe */
  line: (indicator: string, wants?: RegExp) => string;
}

const isUpWord = (word: string | undefined): 'up' | 'down' | null => (!word ? null : /^(bull|ris|asc|up|long|buy|green|inv)/.test(word) ? 'up' : /^(bear|fall|desc|down|short|sell|red)/.test(word) ? 'down' : null);
const ADJECTIVES = String.raw`(?:(?:fresh|untested|unmitigated|valid|nearest|nearby|last|latest|recent|clear|strong|first|new|good|key|small|big|proper|clean|nice) )*`;
const BULL = String.raw`(?:(bullish|bearish|bull|bear) )?`;
const OSCILLATORS: [string, string, RegExp?][] = [
  ['macd histogram', 'macd', /^histogram/i], ['macd(?: line)?', 'macd', /^macd/i], ['stoch(?:astic)? rsi', 'stoch-rsi'], ['rsi|relative strength index', 'rsi'], ['stoch(?:astic)?', 'stoch'], ['cci', 'cci'], ['mfi|money flow(?: index)?', 'mfi'],
  ['obv|on balance volume', 'obv'], ['awesome oscillator|ao', 'awesome-oscillator'], ['williams %?r', 'williams-r'], ['cmf', 'chaikin-mf'], ['momentum', 'momentum'], ['roc', 'roc'], ['tsi', 'tsi'],
];
const OSCILLATOR = OSCILLATORS.map(o => o[0]).join('|');
const PLACES = String.raw`asian?|tokyo|london|new york|ny|us|american|european`;
const CLOCK = String.raw`(\d{1,2})[:h.](\d{2})(?!\d)\s*(am|pm)?`;
const LOOSE_CLOCK = String.raw`(\d{1,2})(?:[:h.](\d{2}))?(?![.:]?\d)\s*(am|pm)?`;
const ZONE = String.raw`(?:\s*(utc|gmt|london|new york|ny|est|et|tokyo)(?: time)?)?`;

const minutes = (h: string, m?: string, half?: string) => (half ? (Number(h) % 12) + (half === 'pm' ? 12 : 0) : Number(h)) * 60 + Number(m ?? 0);
const zoneOf = (name: string | undefined, or: string) => (!name ? or : /utc|gmt/.test(name) ? 'UTC' : /london/.test(name) ? 'Europe/London' : /tokyo/.test(name) ? 'Asia/Tokyo' : 'America/New_York');
const sessionOf = (name: string) => SPAN_OF[/asia|tokyo/.test(name) ? 'Asian session' : /london|europ/.test(name) ? 'London session' : 'New York session'];
const ratioOf = (text: string) => { const n = parseFloat(text); const ratio = n > 1.9 ? n / 100 : n; return ({ 0.62: 0.618, 0.38: 0.382, 0.24: 0.236, 0.79: 0.786, 0.78: 0.786, 0.89: 0.886 } as Record<number, number>)[ratio] ?? Number(ratio.toFixed(3)); };
const SECONDS: Record<string, number> = { m: 60, h: 3600, d: 86400, w: 604800 };

export const readIdeas = (source: string, { zone, isCrypto, roundStep, line }: Around): Ideas => {
  const ideas: Idea[] = [];
  const spots: string[] = [];
  const assumed: string[] = [];
  let range: Ideas['range'] = null;
  let timeframeId: string | undefined;
  let text = source;
  const assume = (note: string) => { if (!assumed.includes(note)) assumed.push(note); };
  const idea = (shape: string, way: Idea['way'], more: Partial<Idea> = {}) => ` @idea_${ideas.push({ shape, way, ...more }) - 1}@ `;
  const spot = (ref: string) => { const known = spots.indexOf(ref); return ` @spot_${known < 0 ? spots.push(ref) - 1 : known}@ `; };
  const take = (pattern: string | RegExp, use: (...found: string[]) => string) => {
    text = text.replace(/ {2,}/g, ' ').replace(typeof pattern === 'string' ? new RegExp(pattern, 'g') : pattern, (all, ...found) => use(...found.slice(0, -2).map(f => (typeof f === 'string' ? f : '')), all));
  };
  /** What was said about a range: its high, its low, or all of it */
  const edge = (said: string, span: string) => {
    range = { high: `span-high.${span}`, low: `span-low.${span}` };
    return /high|top/.test(said) && !/low|bottom/.test(said) ? spot(range.high) : /low|bottom/.test(said) && !/high|top/.test(said) ? spot(range.low) : ' @range@ ';
  };

  // --- What was bought and what was sold ---
  const CVD = String.raw`(?:cvd|cumulative (?:volume )?delta)(?: line)?`;
  const flow = (word: string, turns: string) => { const isUp = /^(?:pos|bull|green|buy|up|ris)/.test(word); return ` ${spot('delta')} ${turns ? 'crosses' : 'is'} ${isUp ? 'above' : 'below'} 0 `; };
  const strongFlow = (word: string) => ` ${spot('delta')} is ${/^(?:pos|bull|green|buy)/.test(word) ? `above ${spot('times@2|avgof@20|absdelta')}` : `below ${spot('times@-2|avgof@20|absdelta')}`} `;
  const BIG = '(?:very |really )?(?:strong(?:ly)?|large|big|high|huge|heavy|aggressive|extreme|spikes?)';
  take(String.raw`\b(?:(hidden) )?${BULL}(?:(hidden) )?(?:${CVD}|delta) divergences?\b|\b(?:(hidden) )?${BULL}divergences? (?:on|with|in|of|between|from)(?: (?:the|price|and))* (?:${CVD}|delta)\b`, (h1, way1, h2, h3, way2) => { assume('A divergence with what is bought and sold uses the cumulative delta.'); return idea(h1 || h2 || h3 ? 'hidden' : 'div', isUpWord(way1 || way2), { inner: 'cvd' }); });
  take(/\b(?:volume )?delta (?:is |turns |goes |gets |becomes )*(?:very |strongly |heavily |extremely )(positive|negative|bullish|bearish)\b/g, strongFlow);
  take(new RegExp(String.raw`\b(?:an? )?${BIG} (positive|negative|bullish|bearish|buying|buy|selling|sell)(?: (?:volume )?delta| pressure| volume| order ?flow)(?: (?:comes? in|appears?|steps? in|shows? up))?\b`, 'g'), strongFlow);
  take(/\b(?:volume )?(?:delta|order ?flow) (?:is |(turns|goes|flips|becomes|changes)(?: to)? )?(positive|negative|bullish|bearish|green|red)\b/g, (turns, way) => flow(way, turns));
  take(/\b(?:an? )?(positive|negative|bullish|bearish) (?:volume )?(?:delta|order ?flow)\b/g, way => flow(way, ''));
  take(/\b(?:there (?:is|are) )?more (?:is |was |being )*(buying|buyers|buy volume|bought|selling|sellers|sell volume|sold)(?: volume)? than (?:buy\w*|sell\w*|bought|sold)(?: volume)?\b/g, way => flow(/^(?:buy|bou)/.test(way) ? 'buy' : 'sell', ''));
  take(/\b(buyers|sellers) (?:are |is )?(?:in control|dominat\w+|(?:stronger|bigger|more active) than (?:the )?(?:buyers|sellers)|win(?:ning)?|outnumber (?:the )?(?:buyers|sellers)|in charge)\b/g, way => flow(way, ''));
  take(/\b(\d{2,3}) ?% of (?:the )?volume is (buy\w*|bought|sell\w*|sold)\b|\b(?:buy|buying) volume (?:is )?(?:above|over|more than|at least) (\d{2,3}) ?%(?: of (?:the )?(?:total )?volume)?/g, (n, way, n2) => (n && /^s/.test(way) ? ` ${spot('deltapct')} is below ${100 - Number(n)} ` : ` ${spot('deltapct')} is above ${n || n2} `));
  // "Delta turns positive above the 50 EMA" is about the delta and about price
  take(/(@spot_\d+@ +(?:is|crosses) (?:above|below) (?:0|\d+|@spot_\d+@)) +(?=(?:above|below|over|under|at|near) )/g, all => `${all} and price is `);
  take(/\b(?:buyers absorb(?: (?:the )?(?:selling|sellers))?|sellers (?:are|get|being)(?: being)? absorbed|(?:bullish|sell(?:ing)?) absorption)\b/g, () => idea('absorb', 'up'));
  take(/\b(?:sellers absorb(?: (?:the )?(?:buying|buyers))?|buyers (?:are|get|being)(?: being)? absorbed|(?:bearish|buy(?:ing)?) absorption)\b/g, () => idea('absorb', 'down'));
  take(/\b(?:an? |the )?absorption(?: (?:candle|happens|appears))?\b/g, () => idea('absorb', null));
  take(/\b(?:confirmed (?:by|with) |confirmation (?:from|by|of|with) |with |and )?(?:the )?order ?flow (?:is )?(?:confirm\w*|agree\w*|support\w*|in (?:my|the same|that) (?:favou?r|direction)|confirmation)(?: (?:it|this|the (?:move|trade|direction)))?\b|\b(?:confirmed (?:by|with)|confirmation (?:from|by|of|with)|with)(?: the)? (?:order ?flow|delta)\b/g, all => `${/^(?:with|and|confirm)/.test(all) ? ' and' : ''} ${idea('flow', null)}`);
  take(new RegExp(String.raw`\b(?:the )?${CVD}(?= |$)`, 'g'), () => spot('cvd'));
  take(/\b(?:the )?(?:volume |order ?flow )?delta\b(?! (?:neutral|force))/g, () => spot('delta'));
  take(/\b(?:the )?(?:taker |market |aggressive )?(buy|buying|sell|selling) volume\b/g, way => spot(way.startsWith('buy') ? 'buyvol' : 'sellvol'));
  if (spots.some(s => /delta|cvd|buyvol|sellvol/.test(s)) || ideas.some(i => /^(?:absorb|flow)$/.test(i.shape) || i.inner === 'cvd')) assume('What is bought and sold comes from Binance: trades at the asking price count as bought, the rest as sold.');

  // --- Where most was traded ---
  take(/\b(?:the )?(?:(?:previous|last|prior|yesterday'?s?) (?:day'?s? )?)?(?:(vah|value area highs?)|(val|value area lows?)|(?:(?:volume )?points? of control|v?pocs?))\b(?:(?: of| on| from| in)(?: the)?(?: (?:volume )?profile)?(?: (?:of )?(?:the )?(?:last|past|previous) (\d{1,3}) candles)?(?: (?:of )?(?:yesterday|the (?:previous|last) day))?)?/g, (high, low, n) => {
    assume(n ? 'I spread the volume of each candle over its prices to find where the most was traded.' : 'The volume profile is that of the day before. I spread the volume of each candle over its prices.');
    if (!n) timeframeId ??= '15m';
    return `${spot(`${high ? 'vah' : low ? 'val' : 'poc'}${n ? `@${n}` : ''}`)}`;
  });
  take(/\b(?:inside|within|in(?:to)?) (?:the )?(?:(?:previous day'?s?|yesterday'?s) )?value area\b/g, () => ` above ${spot('val')} and price is below ${spot('vah')} `);

  // --- Round numbers ---
  const ROUND = String.raw`(?:(?:an?|the|any|next|nearest|closest|big|major|key) )*(?:(?:round|whole|psychological|psychologic|even)(?: (?:price|number))?(?: (?:numbers?|levels?|figures?|prices?|handles?))?|big figures?|(?:\.?00|000) levels?|(?:multiples?|levels?|steps?) of \$?\d+(?:\.\d+)?|every \$?\d+(?:\.\d+)? (?:dollars?|points?|level))(?: (?:like|such as|for example|e\.?g\.?) (?:\$?\d[\d.]*k?(?: or | and |, | )?)+)?(?: \([^)]*\))?`;
  if (new RegExp(String.raw`\b${ROUND}`).test(text) && /\b(?:round|whole|psycholog|even (?:number|level)|big figure|00 level|multiples?|levels? of|every \$?\d)/.test(text)) {
    const said = /\b(?:multiples?|levels?|steps?) of \$?(\d+(?:\.\d+)?)|\bevery \$?(\d+(?:\.\d+)?) (?:dollars?|points?|level)|\bround (?:numbers?|levels?)[^.;]*?\bevery \$?(\d+(?:\.\d+)?)/.exec(text);
    const step = Number(said?.[1] ?? said?.[2] ?? said?.[3] ?? 0) || roundStep;
    // "1.1000 round number" names one of them
    take(String.raw`\b\d+\.?\d*k? (?=(?:big |major )?(?:round|whole|psychological) )`, () => '');
    const param = (what: string) => `${what}${step ? `-${step}` : ''}`;
    const level = (edge: string) => spot(`round-${edge}${step ? `@${step}` : ''}`);
    assume(step ? `I took a round number as every ${step}.` : 'Round numbers are a tenth of the size of the price apart: every 1,000 for Bitcoin at 60,000, and every 10 for a share at 200.');
    take(String.raw`\b((?:take profits?|(?:profit )?targets?|tp|aim|exit|close)(?: (?:is|at|for|to|on|the trade|it|when|price|reaches|hits|touches))*) ${ROUND}`, order => `${/^(?:exit|close)/.test(order) ? 'take profit' : order.replace(/ (?:when|price|reaches|hits|touches)/g, '')} ${level('over')}`);
    take(String.raw`\b(stop(?: loss)?(?: (?:is|goes|at|just|a bit))*) (?:below|under|above|over|beyond|behind) ${ROUND}`, order => `${order} below the level `);
    take(String.raw`\b(?:price |it |the candle |a candle )?(?:is |goes |closes? |crosses |breaks? (?:out )?|moves? |pushes )*(?:(?:up|down) )?(?:above|over|through|below|under|past) ${ROUND}`, () => idea('round', null, { param: param('break') }));
    take(String.raw`\b(?:price |it )?(?:the )?(?:breaks?(?: ?outs?)?(?: of)?|crosses|clears?) ${ROUND}`, () => idea('round', null, { param: param('break') }));
    take(String.raw`\b(?:price |it )?(?:bounces?|reject(?:s|ed|ion)?|holds?|turns?|reverses?|reacts?|retests?|pulls? back|comes? back|returns?|support|resistance|a? ?(?:bounce|touch))(?: (?:up|down|back))?(?: (?:off|from|at|to|of|on|by|above|below))*(?: support| resistance)?(?: at)? ${ROUND}`, () => idea('round', null, { param: param('bounce') }));
    take(String.raw`\b(?:price |it )?(?:is |gets |comes |touches |hits |reaches |tests |taps |trades |close |near |around |at |to |on )+${ROUND}`, all => (/touch|hit|test|tap|reach/.test(all) ? idea('round', null, { param: param('bounce') }) : idea('round', null, { param: param('near') })));
    take(String.raw`\b${ROUND}`, () => idea('round', null, { param: param('near') }));
  }

  // --- Elliott waves ---
  if (/\belliott?\b|\bwaves? ?[1-5]\b|\b(?:five|5|impulse|corrective) waves?\b|\b(?:third|fifth|3rd|5th) wave\b|\babc (?:correction|pattern|pullback)\b/.test(text)) {
    const wave = (kind: string, way: Idea['way'] = null) => {
      assume({ 3: 'I trade wave 3 when price closes past the end of wave 1, after a wave 2 that gave back 38 to 90% of it.', 5: 'I trade wave 5 once the end of wave 4 is clear, which is 4 candles later. Wave 4 may not come back into wave 1.', end: 'Five waves are complete once the end of the fifth is clear, which is 4 candles later.', c: 'An ABC correction is complete once the end of C is clear, which is 4 candles later.' }[kind]!);
      assume('People count waves differently. I use the firm rules only: wave 2 stays within wave 1, wave 3 is not the shortest and wave 4 stays out of wave 1.');
      return idea('wave', way, { param: kind });
    };
    const DONE = String.raw`(?:ends?|ended|is (?:over|done|complete[d]?|finished|ending)|completes?|completed|finish(?:es|ed)?|are (?:complete[d]?|done|finished))`;
    const E = String.raw`(?:an? |the )?(?:elliott? )?`;
    take(/\bwave (one|two|three|four|five)\b/g, n => `wave ${['one', 'two', 'three', 'four', 'five'].indexOf(n) + 1}`);
    take(/\b(?:the )?(1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth) (?:elliott? )?wave\b/g, n => `wave ${/\d/.exec(n)?.[0] ?? ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(n) + 1}`);
    take(String.raw`\b(?:(?:after|at|the) )*(?:end|completion) of ${E}waves? ?([1-5]|5 waves)\b`, n => `wave ${n[0]} ends`);
    take(String.raw`\b(?:after )?${E}(?:abc|a-b-c|corrective wave|wave c)(?: (?:correction|pattern|pullback|move))?(?: (?:up|down))?(?: ${DONE})?(?= |$|[,.;])`, () => wave('c'));
    take(String.raw`\b(?:after )?${E}(?:five|5)(?: elliott?)?(?: impulse)? waves?(?: (up|down))?(?: ${DONE})?(?= |$|[,.;])`, way => wave('end', way === 'up' ? 'down' : way === 'down' ? 'up' : null));
    take(String.raw`\b(?:after )?${E}wave ?5(?: (?:up|down))? ${DONE}`, () => wave('end'));
    take(String.raw`\b(?:after )?${E}wave ?4(?: (?:up|down|pullback|correction|retracement|low|high))?(?: ${DONE})?(?= |$|[,.;])`, () => wave('5'));
    take(String.raw`\b(?:after )?${E}wave ?2(?: (?:up|down|pullback|correction|retracement|low|high))?(?: ${DONE})?(?= |$|[,.;])`, () => wave('3'));
    take(String.raw`\b(?:(?:start|beginning|begin|break ?out|breakout) of )?${E}wave ?([35])(?: (?:up|down))?(?: (?:starts?|begins?|started|kicks? in|is starting|breaks? out|impulse))?(?= |$|[,.;])`, n => wave(n));
    take(/\b(?:the )?top of wave ?1\b/g, () => wave('3'));
    take(String.raw`\b${E}elliott?(?: (?:impulse|wave|waves|theory|count|pattern|setup|correction|wave count))*\b`, () => (ideas.some(i => i.shape === 'wave') ? ' ' : wave('3')));
  }

  // --- Smaller things ---
  take(/\b(?:the )?(?:last |previous |this week's )?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:'s)? (high|low)\b/g, (day, edge) => { timeframeId ??= '15m'; return spot(`${day.replace(/^tues|^wednes|^thurs|^satur/, d => d.slice(0, 3))}${edge}`); });
  take(/\b(?:at )?(?:least )?(\d{1,2}) (?:out )?of (?:the )?(?:last |past |previous )?(\d{1,2}) (?:candles?|bars?|days?)(?: (?:are|were|is|closed|closes))? (green|red|bullish|bearish|up|down)\b|\b(?:at )?(?:least )?(\d{1,2}) (?:out )?of (?:the )?(?:last |past )(\d{1,2}) (green|red) candles\b/g, (a, b, c, d, e, f) => ` ${spot(`${/green|bull|up/.test(c || f) ? 'rises' : 'falls'}@${b || e}`)} is above ${Number(a || d) - 1} `);
  const REGRESSION = String.raw`(?:linear |lin )?reg(?:ression)? (?:trend )?channel`;
  const regression = (edge: string, n: string) => { if (!n) assume('I used a regression channel of 100 candles, two standard deviations wide.'); return spot(`regline-${/upper|top|high/.test(edge) ? 'upper' : /lower|bottom|low/.test(edge) ? 'lower' : 'middle'}@${n || 100}`); };
  take(String.raw`\b(?:the )?(upper|lower|top|bottom|middle|high|low)(?: (?:line|band|edge|side|boundary))?(?: of)?(?: the)? (?:(\d{2,3}) (?:candle |period )?)?${REGRESSION}`, regression);
  take(String.raw`\b(?:the )?(?:(\d{2,3}) (?:candle |period )?)?${REGRESSION}(?:'s)?(?: (\d{2,3}))? (upper|lower|top|bottom|middle)(?: (?:line|band|edge))?`, (n, m, edge) => regression(edge, n || m));
  take(/\b(?:on |at )?(?:the )?(?:third|3rd) (?:touch|test|tap|bounce)(?: (?:of|on|off|from|at))?(?: (?:the|a|my))? ?(?=(?:rising |falling |up |down )?trend ?line)/g, () => { assume('A trendline goes through two turns, so its next touch is the third.'); return ' bounces off the '; });
  take(/\b(?:the )?(?:bollinger |bb )bands? (?:are |is |start(?:s|ing)? to |begin to )*(?:expand\w*|widen\w*|open(?:s|ing)?(?: up)?|get(?:ting)? wider)\b/g, () => ' bollinger bandwidth is rising ');
  take(/\b(?:the )?(?:bollinger |bb )bands? (?:are |is |start(?:s|ing)? to |begin to )*(?:narrow\w*|tighten\w*|shrink\w*|get(?:ting)? (?:tighter|narrower))\b/g, () => ' bollinger bandwidth is falling ');
  if (!/\b(?:donchian|keltner|bollinger|regression|trend|parallel|price|dc|kc|commodity) channels?\b|\bchannel index\b|@drawn_/.test(text)) take(/\b(?:the |a |its )?(?:(upper|lower|top|bottom|middle) (?:line |side |edge |end )?(?:of )?(?:the )?)?channel\b(?!s)/g, edge => { assume('You did not say which channel, so I used the Donchian channel: the highest and lowest price of 20 candles.'); return ` ${edge ? `${edge} ` : 'the '}donchian `; });

  take(/^(.*?)\bthe (high|low)(?= *(?:$|[,.;]| and | with | when ))/, (before, edge) => (/\b(?:breaks?|broken|breakout|above|below|sweeps?|takes?(?: out)?)(?: of)? $/.test(before) && !/\bcandles?\b|@|\bstop[^,.;]*$|\btrail[^,.;]*$/.test(before) ? (assume(`You did not say which ${edge}, so I used the ${edge === 'high' ? 'highest' : 'lowest'} price of 20 candles.`), `${before}the 20 candle ${edge}`) : `${before}the ${edge}`));
  take(/\b(stop(?: loss)?(?: (?:is|goes|placed|just|right|a bit|a little|slightly))*) (below|above|under|over|underneath|beneath)(?= *(?:$|[,.;]|and ))/g, order => `${order} below the low `);
  take(/\b(buy|sell|long|short) (?:\d+(?:\.\d+)?)(?: (?:units?|contracts?|shares?|coins?|lots?|btc|eth))?(?: of it)? (?=when\b|if\b|once\b|at the\b)/g, side => `${side} `);
  // The "and" between two lines does not start a new rule
  take(/\b(?:distance|gap|space|spread|difference) between (?:(?!\b(?:buy|sell|when|stop)\b)[^,;])*? and (?=[^,;]*?\b(?:grow|widen|increas|rising|expand|bigger|larger|wider|shrink|narrow|decreas|falling|smaller|tighten))/g, (...f) => f[f.length - 1].replace(/ and $/, ' vs '));
  take(/\b((?:the )?[\w ]{2,20}) and ((?:the )?(?:\w+ ){1,3})(?:are |is |keep |start )+(?:to )?(?:moving |spreading |fanning |drifting |getting )(?:further )?(apart|away from each other|out|closer|together)\b/g, (one, two, way) => { const names = one.split(/\b(?:when|if|and|buy|sell)\b/); const first = names.pop()!; return `${one.slice(0, one.length - first.length)} the gap between ${first.trim()} vs ${two.trim()} is ${/closer|together/.test(way) ? 'shrinking' : 'growing'}`; });
  take(/\b(?:on |at )?(?:the )?(?:third|3rd|second|2nd|fourth|4th) (?:touch|test|tap|bounce)(?: (?:of|on|off|from|at))(?= (?:the |a )?(?:support|resistance|level))/g, () => { assume('I don’t count how often a level was touched before, so this is every touch of it.'); return ' touches '; });
  // --- Words for the same thing ---
  take(/\b(?:goes|moves|turns?|changes?|switch(?:es)?|flips?|crosses)?\s*from (?:red to green|bearish to bullish)\b/g, () => ' turns green ');
  take(/\b(?:goes|moves|turns?|changes?|switch(?:es)?|flips?|crosses)?\s*from (?:green to red|bullish to bearish)\b/g, () => ' turns red ');
  if (!/\d ?(?:-|period|day|candle)? ?(?:ema|sma|ma|moving|exponential|simple)|\b(?:ema|sma|ma|averages?) ?\(?\d/.test(text)) {
    take(/\b(?:on|at|after|(?:when |if )?there(?: is|'s)|(?:when |if )?i see) (?:an? |the )?(?:bullish |bearish )?(?:(simple|exponential) )?(moving averages?|ma|ema|sma)(?: indicator)? cross(?:over|es)?s?\b/g, (kind, name) => {
      assume('I used averages of 9 and 21 candles for the crossover, as you named none.');
      const line = name === 'ema' || kind === 'exponential' ? 'ema' : 'sma';
      return ` when 9 ${line} crosses 21 ${line} `;
    });
  }
  take(/\b(above|over|below|under) (?:an? |the )?(green|bullish|red|bearish) (?:ichimoku )?(?:cloud|kumo)\b/g, (where, color) => `${where} the cloud and @kumo_is_${/green|bull/.test(color) ? 'green' : 'red'}@ `);
  take(/\b(?:the )?(?:future )?(?:ichimoku )?(?:cloud|kumo) (?:(is|are)\b ?)?(?:(turns?|flips?|changes?(?: to)?|twists?) )?(?:to )?(green|bullish|rising|red|bearish|falling)\b/g, (_is, turns, color) => ` @kumo_${turns ? 'turns' : 'is'}_${/green|bull|ris/.test(color) ? 'green' : 'red'}@ `);
  take(/\b(?:(?:flips?|turns?|changes?|switch(?:es)?)(?: to)?|(?:gives?|shows?|prints?|says?|signals?)|is (?:in|on))(?: an?)? (buy|long|sell|short)(?: signals?| mode)?\b/g, way => (/buy|long/.test(way) ? ' turns green ' : ' turns red '));
  take(/\b(?:goes|moves|turns|changes|crosses|flips)?\s*from negative to positive\b/g, () => ' crosses above zero ');
  take(/\b(?:goes|moves|turns|changes|crosses|flips)?\s*from positive to negative\b/g, () => ' crosses below zero ');
  take(/\b(?:the )?(?:parabolic |psar |sar )*dots? (?:\w+ )?(?:is |are )?(below|under|beneath)(?: (?:the )?(?:price|candles?|bars?))?/g, () => ' parabolic sar turns bullish ');
  take(/\b(?:the )?(?:parabolic |psar |sar )*dots? (?:\w+ )?(?:is |are )?(above|over)(?: (?:the )?(?:price|candles?|bars?))?/g, () => ' parabolic sar turns bearish ');
  take(/(?<!\w)(?:bollinger (?:bands? )?|bb )?%b\b|\b(?:bollinger (?:bands? )?|bb )?percent b\b/g, () => ' bb percent b ');
  take(/\baroon (up|down)\b/g, way => `aroon${way}`);
  take(/\bvi ?([+-])(?=\s|$)/g, sign => `vi${sign}`);
  // "And the MACD then turns up" is "and then the MACD turns up"
  take(/\b(and|,)\s+((?:the )?[a-z%]+(?: [a-z%]+)?) then (?=turns?|crosses|closes|goes|comes|breaks|drops|rises|falls)/g, (and, subject) => `${and} then ${subject} `);

  take(/\b(buy|sell) stops?(?: orders?)? (?:at |just |\d+ pips )*(above|below|at|on) /g, side => ` ${side} when price breaks ${side === 'buy' ? 'above' : 'below'} `);
  take(/\b(buy|sell) limits?(?: orders?)? (?:at|on|above|below) /g, side => ` ${side} when price touches `);
  take(/\bat \d{1,2}(?:[:.]\d{2})? ?(?:am|pm)?(?: (?:london|new york|utc)(?: time)?)?,? (?:i |we )?(?:put|place|set)\b/g, () => ' ');
  take(/\b(?:ict )?silver bullet\b/g, () => ' ');

  // --- Ranges between two times ---
  take(String.raw`\b(?:the )?(?:(?:price )?(?:range|box|high and low|highs? and lows?|high\/low)(?: (?:formed|made|set|of (?:the )?(?:price|candles|market)))?) (?:from|between|of) ${LOOSE_CLOCK} (?:to|and|until|till|-) ${LOOSE_CLOCK}${ZONE}`, (h1, m1, p1, h2, m2, p2, where, all) => {
    if (!m1 && !m2 && !p1 && !p2 && !where) return all;
    return edge('range', `${minutes(h1, m1, p1 || p2)}.${minutes(h2, m2, p2)}.${zoneOf(where, zone)}`);
  });
  const opening = (said: string, length: number, place: string) => {
    const isLondon = /london|europ/.test(place);
    const isDay = /\bday\b/.test(place) || (isCrypto && !place.trim());
    const [from, where, name] = isLondon ? [480, 'Europe/London', '08:00 London time'] : isDay ? [0, 'UTC', '00:00 UTC'] : [570, 'America/New_York', '09:30 New York time'];
    assume(`The opening range is the first ${length} minutes from ${name}.`);
    timeframeId ??= length < 15 ? '1m' : '5m';
    return edge(said, `${from}.${from + length}.${where}`);
  };
  const size = (n: string, unit: string) => (/h/.test(unit) ? 60 : 1) * (Number(n) || 1);
  let openLength = 15;
  let isFirstCandle = false;
  take(String.raw`\b(?:(?:the )?(high and low|high|low|range|box) (?:of|in|from|for) )?(?:the )?first (?:(\d+) ?(m|h|minutes?|hours?)|(hour)|(\d+) ?m candle)(?: candles?| range)?(?: (?:after|of|in|from)(?: the)?(?: (${PLACES}|market|stock|trading|cash))?(?:'s)? ?(?:open(?:ing)?|session|day|trading)(?: open)?)?(?:'s)?( high| low| range)?\b`, (said, n, unit, hour, candle, place, after, all) => {
    if (!said && !after && !/open|session|day|candle/.test(all)) return all;
    isFirstCandle = /candle/.test(all);
    openLength = candle ? Number(candle) : hour ? 60 : size(n, unit);
    return opening(said || after || 'range', openLength, `${place} ${/\bday\b/.test(all) && !place ? 'day' : ''}`);
  });
  take(String.raw`\b(?:(high and low|highs?|lows?|top|bottom) of (?:the )?)?(?:(${PLACES}) )?(?:(\d+) ?-?(m|h|minutes?|hours?) )?(?:opening range|orb)(?: break(?:s|out|outs)?)?(?:'s)?( high and low| high| low| top| bottom)?\b`, (before, place, n, unit, after) => {
    if (n) openLength = size(n, unit);
    if (range && !n && !place) return edge(before || after || 'range', range.high.slice('span-high.'.length));
    return opening(before || after || 'range', openLength, place);
  });
  take(String.raw`(?<!\b(?:${PLACES})(?: session| range| box)* )\b(?:the )?(high and low|highs?|lows?|range|box|top|bottom) (?:of|from|in|around|made in|made during) (?:the )?(${PLACES})(?: trading)?(?: sessions?| range| hours| box)*\b`, (said, place) => { assume(sessionNote(place)); return edge(said, sessionOf(place)); });
  take(String.raw`\b(?:the )?(${PLACES})(?: session| range| box)*(?:'s)? (high and low|highs?\b(?! of)|lows?\b(?! of)|range(?: highs?| lows?)?|box(?: high| low)?)\b`, (place, said) => { assume(sessionNote(place)); return edge(said, sessionOf(place)); });
  if (spots.some(s => s.startsWith('span-')) || range) timeframeId ??= '15m';

  if (isFirstCandle) take(/(\bstops?(?: loss)?(?: \w+){0,3} )(?:the |that )(?:candle|bar)\b/g, before => `${before}@range@`);
  if (isFirstCandle) take(/\b(?:the )?(high|low) of (?:that|the|this) (?:first )?candle\b|\b(?:that|the|this) (?:first )?candle'?s (high|low)\b/g, (a, b) => spot(range![(a || b) as 'high' | 'low']));

  // --- Inside bars and narrow days ---
  const bar = '(?:bars?|candles?|days?)';
  take(String.raw`\b(?:an? |the )?(?:nr ?(\d{1,2})(?: ${bar})?(?:,? (?:which is |meaning )?(?:the )?(?:narrowest|smallest|lowest) (?:trading )?(?:range|candle|day|bar)?(?: (?:of|in|over) (?:the )?(?:last|past|previous)? ?\d+ ${bar})?)?|(?:narrowest|smallest) (?:range |candle |bar |day )*(?:of|in|over) (?:the )?(?:last|past|previous)? ?(\d{1,2}) ${bar})`, (a, b) => {
    const n = a || b;
    range ??= { high: `narrow-high@${n}`, low: `narrow-low@${n}` };
    return idea('narrow', null, { param: n });
  });
  take(String.raw`\b(?:the )?(?:(high|top|low|bottom) of (?:the )?(?:mother|inside) (?:bar|candle)|(?:mother|inside) (?:bar|candle)(?:'s)? (high|low))\b`, (a, b) => { range = { high: 'mother-high', low: 'mother-low' }; return spot(/high|top/.test(a || b) ? range.high : range.low); });
  take(/\b(?:an? |the )?inside (?:bar|candle|day) breakouts?\b|\bbreakouts? (?:of|from) (?:an? |the )?inside (?:bar|candle|day)\b/g, () => { range ??= { high: 'mother-high', low: 'mother-low' }; return ' breaks @range@ '; });
  take(/\b(?:an? |the )?(?:two |double )?inside (?:bars?|candles?|days?)\b/g, () => { range ??= { high: 'mother-high', low: 'mother-low' }; return idea('inside', null); });
  take(/\b(?:the )?mother (?:bar|candle)\b/g, () => { range ??= { high: 'mother-high', low: 'mother-low' }; return ' @range@ '; });
  take(/\b(?:an? |the )?outside (?:bars?|candles?|days?)\b/g, () => idea('outside', null));
  // A quiet stretch, which a break out of is what counts
  take(/\b(?:(?:a|an|the|price|market|it|is|in|has been|starts?|goes|moves?|moving|stays?|trades?|trading) )*(?:consolidat(?:es?|ing|ion)|ranging|sideways|(?:a )?tight range|congestion|(?:the |in |a )*range(?= for))(?: (?:sideways|range|area|zone|phase|box|tightly))?(?: (?:for|of|over) (?:at least |about |the last )?(\d{1,3}) (?:candles?|bars?))?/g, n => {
    const count = Number(n) || 10;
    range ??= { high: `highest@${count}`, low: `lowest@${count}` };
    const most = Math.round(Math.sqrt(count));
    assume(`A consolidation is ${count} candles whose whole range is under ${most} average candles.`);
    return ` ${spot(`width@${count}`)} below ${most} `;
  });
  if (range && /width@/.test(spots.join())) take(/\bclos(?:es?|ing) outside(?: of)?(?: (?:it|the range|that))?\b/g, () => ' breaks @range@ ');
  if (range && /width@/.test(spots.join())) take(/\b(?:price )?(breaks?|broke)(?: out)?(?: of (?:it|the range|this range|that))?(?= *(?:$|[,.;]|\band\b|\bwith\b|\bi\b|\bbuy\b|\bthen\b|\bto the\b|\bup\b|\bdown\b))/g, () => ' breaks @range@ ');
  if (range) {
    const { high, low } = range as { high: string; low: string };
    const NOUN = '(?:the |that |this )?(?:range|box|@range@|breakout range)';
    take(String.raw`\b(?:the )?(?:other|opposite|far|opposing) (?:side|end|edge)(?: of ${NOUN})?(?!\w)`, () => ' @otherside@ ');
    if (/^(?:span-high|highest@)/.test(high)) take(String.raw`\b(?:the )?(?:middle|midpoint|mid|half|50 ?%)(?: point| level)? of ${NOUN}(?!\w)`, () => spot(high.replace('span-high', 'span-mid').replace('highest@', 'mid@')));
    take(String.raw`\b(?:the )?(high|top|low|bottom) of ${NOUN}(?!\w)|${NOUN}(?:'s)? (high|top|low|bottom)\b`, (a, b) => spot(/high|top/.test(a || b) ? high : low));
    take(String.raw`\b(above|over|below|under|beneath) ${NOUN}(?!\w)`, where => `${where} ${spot(/above|over/.test(where) ? high : low)}`);
    take(/\b(?:the|its) (high|low)\b(?! of| or| and (?:the )?(?:high|low))/g, end => spot(end === 'high' ? high : low));
    take(/(?:\bthe |\bthat )?\b(?:range|box)\b(?! of)/g, () => ' @range@ ');
  }

  // --- Levels of the calendar ---
  take(/\b(?:the )?(?:(?:last|previous|prior) week(?:'?s)?|weekly|week's) (high|low)\b|\bpw([hl])\b/g, (a, b) => spot(/^h/.test(a || b) ? 'weekhigh' : 'weeklow'));
  take(/\b(?:the )?(high|low) of (?:the )?(?:last|previous|prior) week\b/g, a => spot(`week${a}`));
  take(/\b(?:the )?(?:(?:last|previous|prior) month(?:'?s)?|monthly|month's) (high|low)\b/g, a => spot(`month${a}`));
  take(/\b(?:the )?(?:today'?s|daily|day's) open(?:ing price)?\b|\bopen(?:ing price)? of the day\b/g, () => spot('dayopen'));
  take(/\b(?:the )?(?:today'?s|current day'?s) (high|low)\b|\b(?:the )?(high|low) of (?:today|the day)\b/g, (a, b) => spot(`today${a || b}`));
  take(/\b(?:the )?(high|low) of (?:the )?(?:last|past|previous) (?:(\d{1,2}) ?)?(h|hours?|30m)\b(?! candle)/g, (end, n, unit) => { timeframeId ??= '5m'; return spot(`${end}est@${Number(n) || 1}~${unit === '30m' ? 1800 : 3600}`.replace('highest', 'highest').replace('lowest', 'lowest')); });
  take(/\b(?:the )?(?:(?:last|previous|prior) )?(\d{1,2}|one) ?-?(h|hours?) (high|low)\b/g, (n, _unit, end) => { timeframeId ??= '15m'; return spot(`${end}est@1~${(Number(n) || 1) * 3600}`); });
  take(/\b(?:the )?yesterday'?s clos(?:e|ing price)\b|\b(?:the )?(?:previous|last|prior) day'?s? clos(?:e|ing price)\b/g, () => spot('close~86400'));
  take(/\b(?:the )?(?:previous|last|prior) (?:candle'?s?|bar'?s?)? ?(close|open)(?:ing price)?\b/g, end => spot(`ago@1|${end}`));
  take(/\b(?:the )?(?:day|today) is (green|bullish|up|red|bearish|down)\b/g, color => ` price ${/green|bull|up/.test(color) ? 'above' : 'below'} ${spot('dayopen')} `);
  take(/\b(?:the )?(?:this week'?s|weekly|week's) open(?:ing price)?\b/g, () => spot('weekopen'));
  const hasPivots = /\bpivots?(?: points?| levels?)?\b/.test(text) || /\b[rs][123]\b/.test(text);
  const isCamarilla = /\bcam[ae]rill?as?\b/.test(text);
  if (isCamarilla) { take(/\bcam[ae]rill?as?(?: pivots?)?(?: points?| levels?)?\b/g, () => ' '); take(/\b(?:the )?([rs][1-4])\b/g, name => spot(`cam-${name}`)); } else if (hasPivots) {
    take(/\b(?:the )?(?:pivot )?(?:(?:support|resistance) )?([rs][123])(?: (?:pivots?|levels?|support|resistance))?\b/g, name => spot(`pivot-${name}`));
    take(/\b(?:the )?(?:central |daily |main )*pivot(?: points?| levels?| line)?\b/g, () => spot('pivot-p'));
  }

  // --- Order blocks, zones and gaps ---
  take(String.raw`\b(?:an? |the )?${ADJECTIVES}${BULL}${ADJECTIVES}(?:breaker(?: blocks?)?|mitigation blocks?)\b`, way => idea('breaker', isUpWord(way)));
  take(String.raw`\b(?:an? |the )?${ADJECTIVES}${BULL}${ADJECTIVES}(?:order ?blocks?|obs?)\b`, way => idea('block', isUpWord(way)));
  take(String.raw`\b(?:an? |the )?${ADJECTIVES}(?:(?:demand|supply) (?:and|or|&|\/) (?:demand|supply))(?: zones?| areas?| levels?)?\b`, () => idea('zone', null));
  take(String.raw`\b(?:an? |the )?${ADJECTIVES}(demand|supply)(?: zones?| areas?| levels?)?\b`, kind => idea('zone', kind === 'demand' ? 'up' : 'down'));
  take(String.raw`\b(?:an? |the )?${ADJECTIVES}${BULL}(?:inversed?|inverted|inversion) (?:fair value gaps?|fvgs?)\b|\bifvgs?\b`, way => idea('gapflip', isUpWord(way)));

  // --- Divergence ---
  const oscillator = (name: string | undefined): string => {
    const found = name ? OSCILLATORS.find(([words]) => new RegExp(`^(?:${words})$`).test(name.trim())) : undefined;
    if (!found) assume('I looked for the divergence on RSI 14.');
    return line(found?.[1] ?? 'rsi', found?.[2]);
  };
  const named = new RegExp(String.raw`\b(${OSCILLATOR})\b`).exec(text)?.[1];
  const divergence = (shape: string, way: Idea['way'], name: string) => idea(shape, way, { inner: oscillator(name || named) });
  take(String.raw`\b(?:an? |the )?(?:(hidden|regular|classic) )?(?:(bullish|bearish|bull|bear|positive|negative) )?(?:(hidden|regular|classic) )?(?:(${OSCILLATOR}) )?divergences?(?: pattern)?(?: (?:on|with|in|between|from|using)(?: price and)?(?: the)? (${OSCILLATOR})(?: and price)?)?\b`, (a, way, b, one, two) =>
    divergence(/hidden/.test(`${a}${b}`) ? 'hidden' : 'div', way === 'positive' ? 'up' : way === 'negative' ? 'down' : isUpWord(way), one || two));
  take(String.raw`\b(?:the )?price (?:makes?|made|prints?|forms?|is making|has)?\s*(?:an? )?(higher|lower) (highs?|lows?) (?:but|while|and|yet|as|whereas|when),?(?: the)? (${OSCILLATOR}) (?:\w+ ){0,3}?(higher|lower) (?:highs?|lows?)\b`, (price, end, name, other, all) => {
    if (price === other) return all;
    const isLow = end.startsWith('low');
    return divergence(isLow === (price === 'lower') ? 'div' : 'hidden', isLow ? 'up' : 'down', name);
  });

  take(String.raw`\b(?:the )?(${OSCILLATOR}) (?:\w+ ){0,2}?(?:an? )?(higher|lower) (highs?|lows?) (?:but|while|and|yet|as|whereas|when),?(?: the)? price (?:\w+ ){0,2}?(?:an? )?(higher|lower) (?:highs?|lows?)\b`, (name, other, end, price, all) => {
    if (price === other) return all;
    const isLow = end.startsWith('low');
    return divergence(isLow === (price === 'lower') ? 'div' : 'hidden', isLow ? 'up' : 'down', name);
  });
  take(/\b(?:price |it |market |the )*(?:makes?|made|prints?|forms?|puts? in|sets?|(then))(?: an?| another| the)+ (?:new )?(higher|lower) (high|low)\b(?! and (?:an? )?(?:higher|lower))/g, (then, way, end) => then + idea('swings', way === 'higher' ? 'up' : 'down', { param: end }));

  // --- Fib ---
  const hasFib = /\bfib|\bgolden (?:zone|pocket)\b|\bote\b|\boptimal trade entry\b|\bretracement\b/.test(text);
  let ratio = ''; // the last one that was named
  if (hasFib) {
    take(/(?<![\d.])(23\.6|38\.2|61\.8|70\.5|78\.6|88\.6)(?!\s*%|\d)/g, n => `${n}%`);
    const NUMBER = String.raw`(\d{1,2}(?:\.\d+)?\s*%|0?\.\d+|1\.\d+)`;
    const WORD = String.raw`(?:fib(?:onacci|s|o)?)`;
    take(String.raw`\b(1\.\d+|1[2-9]\d(?:\.\d+)?\s*%|2\d\d(?:\.\d+)?\s*%)\s*(?:${WORD} )?(?:extensions?|${WORD}(?: extensions?)?)(?: levels?)?\b|\b${WORD} extensions?(?: levels?)?(?: of| at)?\s*(1\.\d+)`, (a, b) => ` @reach_${Math.round(((v => (v > 9 ? v / 100 : v))(parseFloat(a || b))) * 1000)}@ `);
    const zoned = (a: number, b: number) => { ratio = a === b ? String(a) : `${Math.min(a, b)}-${Math.max(a, b)}`; return idea('fib', null, { param: ratio }); };
    take(String.raw`\b(?:the )?(?:optimal trade entry|ote)(?: (?:zone|area|level))?(?: (?:between|from|at|of)?(?: the)? ?${NUMBER} ?(?:and|to|-|or) ?(?:the )?${NUMBER}(?: ${WORD})?(?: levels?| retracements?)*)?`, (a, b) => (a ? zoned(ratioOf(a), ratioOf(b)) : zoned(0.618, 0.786)));
    take(String.raw`\b(?:the )?golden (?:zone|pocket)(?: of (?:the )?${WORD}(?: retracements?)?)?`, () => zoned(0.618, 0.65));
    const AFTER = String.raw`(?:\s*(?:${WORD}|retracements?|levels?|zones?|areas?))`;
    take(String.raw`(?:\b(?:the|between|from|a|an) )*(?:\b${WORD} (?:retracements? |levels? |zones? )*(?:of |at |between )?)?(?:the )?(?<![\d.])${NUMBER}\s*(?:and|to|-|or)\s*(?:the )?${NUMBER}${AFTER}+`, (a, b) => zoned(ratioOf(a), ratioOf(b)));
    take(String.raw`(?:\b(?:the|a|an) )*(?<![\d.])${NUMBER}${AFTER}+(?: (?:of|from) (?:the )?(?:move|swing|leg|impulse))?|(?:\bthe )?\b${WORD}(?: (?:retracements?|levels?|zones?))*(?: of| at)? ${NUMBER}(?! ?(?:stop|risk|target))`, (a, b, all) => (/^\s*(?:the )?\d+(?:\.\d+)?\s*%\s*(?:zone|area)/.test(all) ? all : zoned(ratioOf(a || b), ratioOf(a || b))));
    take(/\b(stop(?: loss)?|target|take profit)((?: (?:is|at|just|goes|below|above|under|over|beyond|to|the|on))*) (0?\.\d+|(?:23\.6|38\.2|50|61\.8|70\.5|78\.6|88\.6) ?%(?= (?:fib|level|retrace))|(?:23\.6|38\.2|61\.8|70\.5|78\.6|88\.6) ?%|1(?:\.0)?|0)(?: level)?(?![\d.]|\s*(?:%|r\b|:|atr|pips|x\b|times))/g, (order, between, n, all) => (/%/.test(n) || (Number(n) > 0 && Number(n) < 1) ? `${order}${between} @reach_${Math.round((1 - ratioOf(n)) * 1000)}@ ` : all));
    take(/\b(?:at|to|near|into|touches|hits|reaches|taps) (?:the )?(0?\.\d{1,3}|(?:23\.6|38\.2|61\.8|70\.5|78\.6|88\.6) ?%)(?: level)?(?!\d|\s*(?:%|r\b|:|atr))/g, n => zoned(ratioOf(n), ratioOf(n)));
    if (ratio) take(/\bthe (?:fib(?:onacci)?|retracement)(?: (?:level|zone|area))?\b/g, () => idea('fib', null, { param: ratio }));
    take(String.raw`\b(?:a |an |the |its )?(?:${WORD}(?: retracements?)?|retracements?)(?: (?:levels?|zones?|tool))?\b(?! ?(?:fans?|arcs?|circles?|time))`, (all: string) => { void all; if (!ratio) assume('You named no Fib level, so I used the zone from 0.5 to 0.618.'); return zoned(...((ratio ? ratio.split('-').map(Number) : [0.5, 0.618]).slice(0, 2).concat(ratio && !ratio.includes('-') ? [Number(ratio)] : []).slice(0, 2) as [number, number])); });
  }

  // --- Lines and chart patterns ---
  take(String.raw`\b(?:an? |the |my )?${ADJECTIVES}(?:(rising|falling|ascending|descending|upward|downward|up|down|bullish|bearish|support|resistance) )?(?:sloping )?(?:trend ?lines?)\b`, way => idea('line', /supp/.test(way) ? 'up' : /resis/.test(way) ? 'down' : isUpWord(way)));
  const NECK = String.raw`(?:(?:the |its |a )?neck ?lines?(?: of)? )?`;
  const LINE = String.raw`(?:'?s)?(?: patterns?| formations?)?(?:'?s)?(?: neck ?lines?)?`;
  take(String.raw`\b${NECK}(?:an? |the )?${ADJECTIVES}(double|triple) (bottoms?|tops?)${LINE}\b`, (count, end) => idea(count, end.startsWith('bottom') ? 'up' : 'down'));
  take(/\b(?:an? |the )?(?:(bullish|bearish|green|red) )?(?:pin ?bars?|rejection candles?)\b/g, way => idea('pin', /bull|green/.test(way) ? 'up' : way ? 'down' : undefined));
  take(String.raw`\b${NECK}(?:an? |the )?(w|m)[- ](?:patterns?|formations?|shapes?)\b`, letter => idea('double', letter === 'w' ? 'up' : 'down'));
  take(String.raw`\b${NECK}(?:an? |the )?${ADJECTIVES}(inversed?|inverted|reversed?|bullish|upside[- ]down)? ?(?:head (?:and|&|n) shoulders?|h&s)${LINE}\b`, way => idea('shoulders', way ? 'up' : 'down'));
  take(String.raw`\b(?:an? |the )?${ADJECTIVES}(bullish |bearish |bull |bear )?(?:flag|pennant)s?(?: patterns?)?\b`, way => idea('flag', isUpWord(way.trim())));
  take(String.raw`\b(?:an? |the )?${ADJECTIVES}(ascending|descending|symmetrical|symmetric|rising|falling)? ?triangles?(?: patterns?)?\b`, kind => idea('triangle', null, { param: /^(?:asc|ris)/.test(kind) ? 'asc' : /^(?:desc|fall)/.test(kind) ? 'desc' : kind ? 'sym' : undefined }));
  take(String.raw`\b(?:an? |the )?${ADJECTIVES}(ascending|descending|rising|falling)? ?wedges?(?: patterns?)?\b`, kind => idea('wedge', null, { param: /^(?:asc|ris)/.test(kind) ? 'rising' : kind ? 'falling' : undefined }));
  take(String.raw`\b(?:an? |the )?${ADJECTIVES}(inversed?|inverted|upside[- ]down)? ?cups?(?: (?:and|&|with)(?: a)? handles?)(?: patterns?)?\b`, way => idea('cup', way ? 'down' : 'up'));
  take(String.raw`\b(?:an? |the )?${BULL}${ADJECTIVES}(gartley|butterfly|bat|crab|cypher|ab ?= ?cd|abcd|harmonic|xabcd)s?(?: patterns?)?(?<!\bcrab)\b(?: patterns?)?`, (way, name, all) => (name === 'bat' && !/pattern|bullish|bearish/.test(all) ? all : idea('harmonic', isUpWord(way), { param: /harm|xabcd/.test(name) ? 'any' : name.replace(/[ =]/g, '') })));
  // "The pattern", "its neckline" and "it" are what was named before
  take(/(@idea_\d+@)([^.;]*)\b(?:the|its|that) (?:neck ?lines?|pattern|trend ?line|zone|block|flag|wedge|triangle)(?: (?:is|gets) broken)?\b/g, (token, between) => (/\b(?:stop|target|profit)\b/.test(between) ? `${token}${between} the pattern` : `${token}${between} ${token}`));
  take(/(@idea_\d+@)([^@#]{0,60}?)\b(above|below|under|over|through|to|touches|retests?|from|off|at|breaks|taps) it\b/g, (token, between, verb, all) => (/\b(?:ema|sma|vwap|rsi|support|resistance|level|average|price (?:is|closes) (?:above|below) the)\b/.test(between) || !['line', 'block', 'zone', 'breaker', 'gapflip', 'fib'].includes(ideas[Number(/\d+/.exec(token)![0])].shape) ? all : `${token}${between}${verb} ${token}`));

  // --- Candles ---
  const COLOR = '(green|bullish|red|bearish|up|down|white|black)';
  const isHeikin = /\b(?:heikin|heiken)[ -]?ashi\b|\bha candles?\b/.test(text);
  if (isHeikin) {
    assume('Heikin Ashi only decides the signals. Trades open and close at the real prices.');
    const HA = String.raw`(?:(?:heikin|heiken)[ -]?ashi|ha)`;
    take(String.raw`\b(\d+|two|three|four|five) (?:(?:consecutive|straight|strong) )?(?:${HA} )?${COLOR} (?:${HA} )?(?:candles?|bars?)?(?: ${HA})?(?: in a row)?(?: (?:with|that have) no (?:lower |upper |bottom |top )?(?:wicks?|shadows?|tails?))?`, (n, color, all) => {
      const count = ({ two: '2', three: '3', four: '4', five: '5' } as Record<string, string>)[n] ?? n;
      const way = /green|bull|up|white/.test(color) ? 'up' : 'down';
      return `${idea('hastreak', way, { param: count })}${/\bno /.test(all) ? ` and ${idea('hafull', way)}` : ''}`;
    });
    take(String.raw`\b(?:an? |the )?(?:first |strong )?(?:${COLOR} )?(?:${HA}(?: candles?| bars?)?|candles?)(?: (?:turns?|changes? to|flips?(?: to)?|becomes?|goes) ${COLOR}| (?:is|are|closes?) ${COLOR})?(?: (?:with|that has|has) no (?:lower |upper |bottom |top )?(?:wicks?|shadows?|tails?))?\b`, (before, turns, is, all) => {
      const color = before || turns || is;
      if (/^\s*(?:the )?candles?$/.test(all)) return all;
      if (!color) return ' ';
      const way = /green|bull|up|white/.test(color) ? 'up' : 'down';
      return /\bno /.test(all) ? idea('hafull', way) : idea(turns ? 'haturn' : 'hastreak', way, turns ? {} : { param: '1' });
    });
    take(/\bno (?:lower|bottom) (?:wicks?|shadows?|tails?)\b/g, () => idea('hafull', 'up'));
    take(/\bno (?:upper|top) (?:wicks?|shadows?|tails?)\b/g, () => idea('hafull', 'down'));
  }
  const COUNT = String.raw`(\d{1,2}|two|three|four|five|six|seven)`;
  const countOf = (n: string) => String(({ two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 } as Record<string, number>)[n] ?? n);
  if (isHeikin) take(/\b(?:they|it|candles?) turns? (green|red)\b/g, color => idea('haturn', color === 'green' ? 'up' : 'down'));
  take(String.raw`\b(?:the )?last ${COUNT} (?:candles?|bars?) (?:are|were|closed|is) (?:all |both )?${COLOR}\b(?:(,? and (?:the )?(?:one|candle) before(?: that| them| it)?|,? and before that(?: one)?) (?:was|is|closed|were) ${COLOR})?`, (n, color, before, other) => {
    const way = /green|bull|up|white/.test(color) ? 'up' : 'down';
    return `${idea('streak', way, { param: countOf(n) })}${before ? ` and @ago_${countOf(n)}_${/green|bull|up|white/.test(other) ? 'green' : 'red'}@ ` : ''}`;
  });
  take(String.raw`(?<!\b(?:daily|weekly|hourly|\d+ ?[mhd]|day)(?: charts?| timeframes?)?,? (?:the )?)\b(?:the )?(?:previous|last|prior) (?:candle|bar) (?:is|was|closed|closes) ${COLOR}\b`, color => ` @ago_1_${/green|bull|up|white/.test(color) ? 'green' : 'red'}@ `);
  take(String.raw`\b(?:after )?(?:(?:there (?:is|are)|i see|we see) )?${COUNT} (?:(?:consecutive|straight|strong|big) )*${COLOR} (?:(?:daily|hourly) )?(?:candles?|bars?|days?|closes?)(?: in a row)?\b`, (n, color, all) => (/\b(?:white soldiers|black crows)\b/.test(all) || (/day|close/.test(all) && !/in a row|consecutive|straight/.test(all)) ? all : idea('streak', /green|bull|up|white/.test(color) ? 'up' : 'down', { param: countOf(n) })));
  take(String.raw`\b(?:price )?(?:has )?(?:clos(?:es|ed)|falls?|fell|drops?|ris(?:es|en)|rose) (lower|down|higher|up)?\s*(?:for )?${COUNT} (?:days?|candles?|bars?|times) in a row\b|\b${COUNT} (?:consecutive |straight )?(lower|higher|down|up) closes(?: in a row)?\b`, (a, n, n2, b, all) => idea('closes', /low|down/.test(a || b) || /fall|fell|drop/.test(all) ? 'down' : 'up', { param: countOf(n || n2) }));

  take(/\b(?:price |it |the |current |candle )*(?:clos(?:es?|ed) )?(?:is |are )?(higher|lower|above|below) (?:than )?@spot_(\d+)@ (\d|two|three|four|five) (?:times|candles?|bars?|days?)(?: in a row)?/g, (way, n, count, all) => (spots[Number(n)] === 'ago@1|close' ? idea('closes', /high|above/.test(way) ? 'up' : 'down', { param: countOf(count) }) : all));

  // --- Moves in percent ---
  const PERIOD = String.raw`(?:in|within|over|during|from) (?:the )?(?:last |past |previous |a |an |one )?(?:(\d+)\s*)?(m|h|hours?|minutes?|days?|d|weeks?|candles?|bars?)\b`;
  const periodOf = (n: string, unit: string) => (/^(?:candle|bar)/.test(unit) ? `change@${Number(n) || 1}` : `change@${(Number(n) || 1) * SECONDS[unit[0]]}s`);
  const FALLS = String.raw`drops?|falls?|dips?|is down|goes down|down|dumps?|loses?|crash(?:es)?|declines?`;
  const RISES = String.raw`ris(?:es?)|jumps?|is up|goes up|up|pumps?|gains?|rall(?:ies|y)|climbs?|moves up`;
  const MORE = String.raw`(?: by)?(?: more than| at least| over| about| above)*`;
  take(/\b(?:price |it |the market )?(?:opens with a )?gaps? (up|down)(?: by)?(?: more than| at least| over)*(?: (\d+(?:\.\d+)?)\s*%)?(?: (?:at|on) (?:the )?(?:\w+ )?open(?:ing)?)?/g, (way, n) => ` ${spot('jump')} ${way === 'up' ? 'above' : 'below -'}${way === 'up' ? ' ' : ''}${n || '0.1'} `);
  take(String.raw`\b(?:price |it |the market )?(?:is |has |was )?(?:(${FALLS})|(${RISES}))${MORE} (\d+(?:\.\d+)?)\s*%(?: or more)?(?: ${PERIOD})?(?: from (?:the |its |a )?(?:recent |last |highest |lowest |swing |local )*(high|low|top|bottom))?`, (down, up, n, count, unit, end, all) => {
    if (!down && !up) return all;
    if (end) return ` ${spot(/high|top/.test(end) ? 'fromhigh@50' : 'fromlow@50')} ${down ? `below -${n}` : `above ${n}`} `;
    if (!unit) assume('I counted that move over 24 hours.');
    return ` ${spot(unit ? periodOf(count, unit) : 'change@86400s')} ${down ? `below -${n}` : `above ${n}`} `;
  });
  take(String.raw`\b(?:price |it |the market )(?:is |has |was )?(?:(down|lower|negative|falling)|(up|higher|positive|rising)) ${PERIOD}`, (down, _up, count, unit) => ` ${spot(periodOf(count, unit))} ${down ? 'below' : 'above'} zero `);

  // --- At a time ---
  const atTime = (minute: number, where: string) => idea('time', null, { param: `${minute}.${where}` });
  take(/\bsell (?=(?:it )?at the open(?:ing)? (?:of )?(?:the )?next day)/g, () => 'exit ');
  const OUT = '(close|exit|get out|sell out|leave)((?: (?:the|all|my|any|trades?|positions?|it|everything|out))*)';
  let lastZone = '';
  const whereOf = (where: string) => { if (where) lastZone = zoneOf(where, zone); return lastZone || zone; };
  const endOfDay = () => (isCrypto ? atTime(0, 'UTC') : atTime(960, 'America/New_York'));
  const DAY_END = '(?:at|before|by|on) (?:the )?(?:end of (?:the )?(?:day|session)|(?:market |daily |session |day )?close(?: of (?:the )?(?:day|market|session)|(?! of| above| below| over| under)))';
  take(String.raw`\b${OUT} ${DAY_END}\b`, (_out, what) => `exit${what} when ${endOfDay()}`);
  take(String.raw`\b${DAY_END}\b(?= |$)`, () => endOfDay());
  take(String.raw`\b${OUT} (?:at|by|before) (?:the )?${LOOSE_CLOCK}${ZONE}(?![\d:%]|\s*(?:r\b|%|pips|candles?|atr|x\b|times|ema|sma))`, (_out, what, h, m, half, where, all) => (m || half ? `exit${what} when ${atTime(minutes(h, m, half), whereOf(where || (/(london|new york|tokyo|utc)(?: time)?/.exec(text)?.[1] ?? '')))}` : all));
  take(String.raw`\b${OUT} at (?:the )?(?:next |daily |market )*(?:open|opening)(?: (?:of )?(?:the )?next day| tomorrow)?\b`, (_out, what) => `exit${what} when ${isCrypto ? atTime(0, 'UTC') : atTime(570, 'America/New_York')}`);
  take(String.raw`\b(?:exactly )?at (?:the )?${CLOCK}${ZONE}(?! (?:and|to|-|until) \d)`, (h, m, half, where) => atTime(minutes(h, m, half), zoneOf(where, zone)));
  take(String.raw`\b(?:exactly )?at (\d{1,2}) ?(am|pm)${ZONE}(?! (?:and|to|-|until) \d)`, (h, half, where) => atTime(minutes(h, undefined, half), zoneOf(where, zone)));
  take(String.raw`\bat (?:the )?(?:open(?:ing)? of (?:the )?)?(${PLACES}|market|stock market)(?:'s)?(?: session| market)?(?: open(?:ing)?)?\b(?= |$)`, (place, all) => {
    if (!/open/.test(all)) return all;
    const isLondon = /london|europ/.test(place);
    const isAsia = /asia|tokyo/.test(place);
    return isAsia ? atTime(540, 'Asia/Tokyo') : isLondon ? atTime(480, 'Europe/London') : atTime(570, 'America/New_York');
  });

  // --- What only says where to draw or what to look at ---
  text = text.split(/([;!?]|\.(?!\d))/).map(part => {
    if (!/@(?:idea|range|spot)|\b(?:support|resistance|high|low|highs|lows|levels?|chart)\b/.test(part) || /@drawn_/.test(part)) return part;
    return part.replace(/^(\s*(?:(?:and|then|first|i|we|you|to|on the [\w ]+?(?:chart|candles)(?: of [\w ]+)?|smart money|:|,) *)*)(?:draw|mark|plot|connect|measure|find|identify|locate)\b.*?(?=,? and (?:then )?(?:buy|sell|go|enter|wait|trade|if|when|i)\b|,? then\b|, (?:buy|sell|if|when|wait)\b|$)/, '$1');
  }).join('');
  return { text, ideas, spots, range, assumed, timeframeId };
};
const sessionNote = (place: string) => `I took the ${/asia|tokyo/.test(place) ? 'Asian session as 00:00 to 08:00' : /london|europ/.test(place) ? 'London session as 08:00 to 13:00' : 'New York session as 08:00 to 17:00'} ${/asia|tokyo|london|europ/.test(place) ? 'London' : 'New York'} time. Its high and low count once it is over.`;

/** The ref of an idea for one side, without the candle size it may be for. */
export const ideaRef = ({ shape, way, param, inner }: Idea, side: 'up' | 'down'): string => {
  const own = way ?? side;
  switch (shape) {
    case 'inside': case 'outside': return `is-${shape}`;
    case 'narrow': return `is-narrow@${param}`;
    case 'streak': case 'hastreak': case 'closes': return `${shape}-${own}@${param}`;
    case 'time': return `at-time.${param}`;
    default: return `find-${shape}-${own}${param ? `.${param}` : ''}${inner ? `|${inner}` : ''}`;
  }
};
/** Written for a buy: the one of a pair of levels that is above price */
export const topOf = (ref: string): string => (/(?:low|-s\d)\b/.test(ref.split('|')[0]) ? mirrorFound(ref, r => r) : ref);

/** What is filled in for each kind of idea */
export const IDEA_NAMES: Record<string, string> = { block: 'order blocks', breaker: 'breaker blocks', zone: 'supply and demand zones', fib: 'Fibonacci levels', line: 'trendlines', div: 'divergence', hidden: 'divergence', gapflip: 'broken gaps', time: 'a time of the day', shoulders: 'head and shoulders', double: 'double tops and bottoms', triple: 'triple tops and bottoms', cup: 'cup and handle' };
export const IDEA_NOTES: Record<string, string> = {
  block: 'An order block is the last candle against a fast move of at least 3 average candles. I trade the first time that price comes back to it.',
  breaker: 'A breaker block is an order block that price closed through. I trade the first time that price comes back to it.',
  zone: 'A supply or demand zone is the 3 candles before a fast move of at least 3 average candles. I trade the first time that price comes back to it.',
  gapback: 'I trade the first time that price comes back into a fair value gap.',
  gapflip: 'An inverse fair value gap is one that price closed through. I trade the first time that price comes back to it.',
  line: 'I draw trendlines through the last two falling highs or rising lows that no candle closed through.',
  fib: 'I draw the Fib over the last clear move, of at least 4 average candles.',
  double: 'I trade a double top or bottom when a candle closes past its neckline.',
  triple: 'I trade a triple top or bottom when a candle closes past its neckline.',
  shoulders: 'I trade head and shoulders when a candle closes past the neckline.',
  div: 'A divergence counts 3 candles after its second turn, when that turn is clear.', hidden: 'A divergence counts 3 candles after its second turn, when that turn is clear.',
  pin: 'I read a pin bar as a candle with a wick of at least 60% of its height, and little wick on the other side.',
  star: 'I read stars, soldiers and crows from the shape of the candles alone, as price hardly ever jumps between two candles in these markets.', soldiers: 'I read stars, soldiers and crows from the shape of the candles alone, as price hardly ever jumps between two candles in these markets.',
  harmonic: 'I trade a harmonic pattern 3 candles after its last point, when that turn is clear.',
  retest: 'I trade a retest when price comes back to the broken level within 50 candles and closes on the right side of it.',
};
