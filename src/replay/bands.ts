import type { Side } from './recipe';

/**
 * Systems that trade two lines with a colour between them, such as Michael's Bands: "price crosses the bands, wait for
 * the first red candle if they are red, short. Green for long." People leave half of that unsaid, so it is read as a
 * whole here instead of rule by rule.
 */
export interface BandSystem {
  /** The two lines, the faster one first. Null when the words name no lines */
  lines: { average: 'ema' | 'sma'; lengths: [number, number] } | null;
  sides: Side[];
  /** Price goes through both lines, is past both of them, or neither was said */
  price: 'crosses' | 'past' | 'touches' | null;
  /** Price goes through the bands the other way first: "bands are red, price crosses above them, sell the first red candle" */
  isAgainst: boolean;
  /** The bands have the colour of the side, or have just taken it on */
  color: 'is' | 'turns' | null;
  /** The colour of the signal candle, as that of the side or the other one, for a pullback */
  candle: 'same' | 'other' | null;
  /** "Wait for the first green candle": what came before only has to have happened */
  isWaiting: boolean;
  /** What else the text says, for the other reader */
  rest: string;
}

export const MICHAEL = String.raw`(?:prof(?:essor)?\.?\s+)?(?:mich(?:ae|ea)l|mike)(?: ?['’]? ?s)?(?:\s+g(?:['’]?s)?)?\s+(?:ema\s+)?(?:bands?|ribbons?|clouds?)`;
const BAND = '(?:bands?|ribbons?|clouds?)';
const PAIR = String.raw`(\d{1,3})\s*(?:\/|,|&|-|and)\s*(?:ema|sma)?\s*(\d{1,3})`;
const NAMED = new RegExp(String.raw`\b(?:the |my )?(?:${MICHAEL}(?: \(?(?:emas? )?(?:of )?(\d{1,3})(?: |/|,|-|and|&)+(\d{1,3})(?: emas?)?\)?(?! ?(?:m|h|min|r|%|candles?|days?)\b))?|(?:${PAIR}\s*(ema|sma)s?|(ema|sma)s?\s*\(?${PAIR}\)?)\s+${BAND}|(?:ema|sma) ${BAND}\s*\(?(?:of )?${PAIR}\)?)(?![a-z])`, 'g');
const OTHERS = /\b(?:bollinger|bb|keltner|donchian|vwap|atr|ichimoku|kumo|envelopes?|deviation|supertrend|(?:upper|lower|top|bottom|middle|outer|inner)(?: \w+)? (?:band|line)s?|band width|bandwidth)\b/;
const UP = '(?:green|bullish)';
const DOWN = '(?:red|bearish)';
const COLOR = `(?:${UP}|${DOWN})`;
const CROSS = String.raw`(?:cross(?:es|ed|ing)?|breaks?|broke|breaking|passe?s?|cuts?|(?:clos|go|goes|mov|com)\w*(?= (?:back )?(?:above|below|over|under|through|past|beyond|outside|out)))`;
const LONG = String.raw`(?:buy(?:s|ing)?|longs?)`;
const SHORT = String.raw`(?:sell(?:s|ing)?|shorts?|shorting)`;
const ORDER = /\b(?:stop|stops|sl|tp|take profit|targets?|exit|risk|trail\w*|breakeven|break even|partials?|hold|close (?:the |my |all |any )?(?:trade|position|it|when|if|on|at|longs?|shorts?|buys?|sells?)|get out|\d+r)\b/;
/** Every word that such an entry can be made of. With any other, the piece goes to the other reader. */
const KNOWN = new RegExp(String.raw`^(?:${COLOR}|${CROSS}|${LONG}|${SHORT}|bands?|ribbons?|clouds?|both|price|market|it|its|it's|they|them|they're|there|the|a|an|i|we|you|my|to|be|is|are|was|were|has|have|do|does|been|for|of|on|in|at|as|so|when|whenever|if|once|after|then|and|or|but|while|until|till|only|also|just|first|next|new|one|wait(?:s|ing)?|look(?:s|ing)?|see|get|gets|want|need|needs|must|should|will|can|candles?|candlesticks?|bars?|clos(?:e|es|ed|ing)|opens?|above|below|over|under|through|past|beyond|outside|out|back|up|down|upwards?|downwards?|upside|downside|turn(?:s|ed|ing)?|flip(?:s|ped|ping)?|chang(?:e|es|ed|ing)|switch(?:es|ed)?|becom(?:e|es|ing)|go(?:es|ing)?|mov(?:e|es|ing)|com(?:e|es|ing)|colou?rs?|colou?red|same|with|that|this|these|which|signals?|enter|entry|entries|entering|trades?|take|place|open|position|positions|system|strategy|rules?|method|mirror(?:ed)?|opposite|reverse|vice|versa|other|way|around|round|here|use|using|i'm|im|called|based|simple|side|direction|directional|appears?|forms?|prints?|shows?|comes|starts?|now|happens?|happened|crossing|like|too|pull(?:s|ed|ing)?|pullbacks?|retest(?:s|ed|ing)?|tests?|touch(?:es|ed|ing)?|taps?|bounc(?:e|es|ing)|dips?|returns?|retrac\w*|into|inside|off|from|means?|equals?|each|every|time|again|either)$`);

const has = (text: string, pattern: string) => new RegExp(`\\b${pattern}\\b`).test(text);

/** The colours and the sides in the order they are named in. "Red short, green long" and "long if green, short if red" both pair up. */
const agree = (colors: string[], sides: string[]): boolean | null => {
  if (colors.length === 0 || sides.length === 0) return null;
  return new RegExp(`^${UP}$`).test(colors[0]) === new RegExp(`^${LONG}$`).test(sides[0]);
};

const lengths = (lines: BandSystem['lines']): [string, string] => { const { average, lengths: [fast, slow] } = lines ?? { average: 'ema', lengths: [12, 21] }; return [`${fast} ${average}`, `${slow} ${average}`]; };
/** "Exit when the bands turn red" and "when price closes back through the bands", in the words of the lines themselves. Without a colour it is the way out of a buy. */
const exitsOf = (text: string, [fast, slow]: [string, string]): string => text
  .replace(new RegExp(String.raw`(?:\b(?:the|color|colour|of) )*\bbands(?: (?:are|is|the|have|has))* (?:turn\w*|flip\w*|chang\w*|switch\w*|becom\w*|go|goes)(?: (?:the|their|its|to|back|colou?rs?|over))*(?: (${COLOR}))?`, 'g'), (_, color) => ` ${fast} crosses ${color && new RegExp(UP).test(color) ? 'above' : 'below'} ${slow} `)
  .replace(/\b(stop(?: ?loss)?|sl)((?: \w+){0,3}?) (?:under|below|above|over|behind|beyond|past|at|on|outside)(?: (?:the|other|side|of))* bands\b/g, `$1$2 below ${slow}`)
  .replace(new RegExp(String.raw`\b(?:the )?(?:price|candle|it) (?:\w+ )??${CROSS}( back)?(?: (?:on|to|the|other|side|of|through|inside|into|in|above|below|over|under|past))* bands`, 'g'), all => { const way = /\b(?:above|over)\b/.test(all) ? 'above' : 'below'; return ` price is ${way} ${fast} and price is ${way} ${slow} `; });

export const readBandSystem = (said: string): BandSystem | null => {
  let lines: BandSystem['lines'] = null;
  let text = said.replace(NAMED, (_all, a0, b0, a1, b1, kind1, kind2, a2, b2, a3, b3) => {
    const numbers = [a0 ?? a1 ?? a2 ?? a3 ?? 12, b0 ?? b1 ?? b2 ?? b3 ?? 21].map(Number).sort((a, b) => a - b) as [number, number];
    lines = { average: (kind1 ?? kind2) === 'sma' || /\bsma\b/.test(_all) ? 'sma' : 'ema', lengths: numbers };
    return ' bands ';
  });
  const isColored = has(text, COLOR);
  if (!has(text, BAND) || (!lines && (OTHERS.test(text) || !has(text, '(?:bands?|ribbons?)') || !isColored)) || /#\d+#/.test(text)) return null;
  // Without a name, other averages in the text may be the lines that are meant
  if (!lines && /\b(?:ema|sma|wma|hma|ma|moving averages?)s?\b/.test(text)) return null;
  text = text.replace(new RegExp(`\\b${BAND}\\b`, 'g'), 'bands').replace(/\s+/g, ' ');
  // "The first candle with the same colour as the bands"
  let isMatching = false;
  text = text.replace(/\b(?:with |of |in |has |is |that is )*(?:the )?same colou?rs? (?:as|like|of) (?:the |my )?bands\b/g, () => { isMatching = true; return ''; });

  const read: string[] = [];
  const more: string[] = []; // conditions besides
  const rest: string[] = [];
  text = text.replace(/\b(stop(?: ?loss)?|sl|tp|take profit|targets?|exit)\s*[:=]/g, '$1 ');
  text.split(/(?:[.;:](?=\s|$)|\n)/).forEach(sentence => {
    // What follows an order belongs to it
    const at = sentence.search(new RegExp(String.raw`(?:^|,|\band\b|\bthen\b|\bwith\b)\s*(?:\w+\s+){0,3}?${ORDER.source}`));
    const [entry, orders] = at < 0 ? [sentence, ''] : [sentence.slice(0, at), sentence.slice(at)];
    if (orders.trim()) rest.push(orders.replace(/^\s*(?:,|and\b|then\b)/, ''));
    entry.split(/,|=|\s-\s|\b(?=and\b|when\b|if\b|then\b|while\b|with\b)/).forEach(piece => {
      const unknown = piece.split(/[^a-z\d'%.]+/).filter(Boolean).filter(w => !KNOWN.test(w.replace(/^[.']+|[.']+$/g, '')));
      if (unknown.length === 0) read.push(piece);
      else if (/\b(?:above|below|over|under|cross\w*|rising|falling|is|are|at|near)\b/.test(piece) && !has(piece, 'chart|timeframe')) more.push(piece.replace(/^\s*(?:and|when|if|then|while|with|only)\b/, ''));
      else rest.push(piece.replace(/\b(?:use |using |on |with )?(?:the )?bands\b/g, ' '));
    });
  });
  const all = ` ${read.join(' , ')} `.replace(new RegExp(`\\b(?:${LONG}) ?(?:and|or|,|/| )+ ?(?:${SHORT})\\b`, 'g'), ' both ways ');
  if (!has(all, 'bands') && !lines) return null;
  if (isMatching && !/\bcandles?\b/.test(all)) return null;

  // --- Which colour belongs to a candle and which to the bands ---
  const colors: { at: number; color: string; isCandle: boolean }[] = [];
  const candle = new RegExp(String.raw`\b(${COLOR})(?: \w+){0,1}? (?:candles?|candlesticks?|bars?|close)\b|\b(?:candles?|candlesticks?|bars?)\b(?:(?! bands| ${COLOR}|,| if\b| when\b)[^,])*? (${COLOR})\b(?! bands)`, 'g');
  const marked = all.replace(candle, (found, before, after, at: number) => { colors.push({ at, color: before ?? after, isCandle: true }); return ' '.repeat(found.length); });
  [...marked.matchAll(new RegExp(String.raw`\b${COLOR}\b`, 'g'))].forEach(m => {
    // In "the first candle that closes red for short or green for long" both are about the candle
    const isOfCandle = colors.some(c => c.isCandle) && !/\b(?:bands|they|it|its|it's|if|when|once|are|is|turn\w*|go|goes)\b[^,]{0,12}$/.test(marked.slice(0, m.index)) && !/^ bands\b/.test(marked.slice(m.index + m[0].length));
    colors.push({ at: m.index, color: m[0], isCandle: isOfCandle });
  });
  colors.sort((a, b) => a.at - b.at);
  const sides = [...all.matchAll(new RegExp(String.raw`\b(?:${LONG}|${SHORT})\b`, 'g'))].map(m => m[0]);
  const ofBands = colors.filter(c => !c.isCandle).map(c => c.color);
  const ofCandles = colors.filter(c => c.isCandle).map(c => c.color);
  if (agree(ofBands, sides) === false) return null; // buying red bands is not what this knows
  const isPullback = agree(ofCandles, sides) === false;

  const isBoth = isMatching && sides.length === 0 || /\b(?:both|opposite|reverse|vice|mirror\w*|either)\b|\bother way\b/.test(all) || (has(all, UP) && has(all, DOWN) && !isPullback) || /\bboth ways\b/.test(all);
  const [isUp, isDown] = [sides.some(s => new RegExp(`^${LONG}$`).test(s)), sides.some(s => new RegExp(`^${SHORT}$`).test(s))];
  const isGreen = has(all, UP);
  const found: Side[] = isBoth || (isUp && isDown) ? ['buy', 'sell'] : isUp ? ['buy'] : isDown ? ['sell'] : isGreen ? ['buy'] : ['sell'];

  const turning = String.raw`(?:turn\w*|flip\w*|chang\w*|switch\w*|becom\w*|go|goes|going|cross\w*)`;
  const isTurn = new RegExp(String.raw`\b(?:bands|they|colou?rs?)\b(?: (?:the|have|has|just|to|change|colou?rs?|is|are))* ${turning}\b(?! (?:above|below|over|under|by|through))`).test(all);
  const through = new RegExp(String.raw`(?<!\bbands )\b${CROSS}\b[^,]*?\b(?:bands|them|it|through|both)\b`);
  const isCrossed = through.test(all) || /\bprice (?:\w+ )?cross\w*(?: over| above| below)? *(?:,|$)/.test(all) || /\b(?:after|on|since) (?:the |a |it |price |that )*(?:cross\w*|break\w*)\b/.test(all) || /\bbands\b(?: are| is| get| gets| have been)* (?:crossed|broken)\b/.test(all);
  const isPast = /\b(?:above|below|over|under|outside) (?:of )?(?:the |both |my )*bands\b/.test(all);
  const isWaiting = /\b(?:first|wait\w*|next|after|then|once|until|till)\b/.test(all) && (isMatching || ofCandles.length > 0);
  const isTouched = /\b(?:pull\w*(?: back)?|retest\w*|tests?|touch\w*|taps?|bounc\w*|dips?|returns?|retrac\w*|comes? back)\b[^,]*\bbands\b/.test(all);
  const price = isCrossed ? 'crosses' : isTouched ? 'touches' : isPast ? 'past' : null;
  if (!isMatching && ofBands.length + ofCandles.length === 0 && (price === null || price === 'touches' || sides.length === 0)) return null;
  // "Crosses above" belongs to a buy, or is the pullback before a sell
  const ways = [...all.matchAll(new RegExp(String.raw`\b${CROSS}\b(?: back)?(?: up| down)? ?(above|over|below|under|upwards?|downwards?)\b`, 'g'))].map(m => (/^(?:above|over|up)/.test(m[1]) ? 'green' : 'red'));
  const isAgainst = agree(ways, sides) === false;
  if (isAgainst && ofBands.length === 0) return null;
  return {
    lines, sides: found, price, isAgainst, candle: isMatching ? 'same' : ofCandles.length === 0 ? null : isPullback ? 'other' : 'same', isWaiting: isWaiting && (price === 'crosses' || isMatching || ofBands.length > 0),
    color: isMatching && price ? 'is' : ofBands.length === 0 && !isTurn && !isMatching ? null : isTurn || (price !== 'crosses' && price !== 'touches' && (isWaiting || ofCandles.length === 0)) ? (price === 'crosses' || price === 'touches' ? 'is' : 'turns') : 'is',
    rest: [...rest.map(r => exitsOf(r, lengths(lines))), ...(more.length > 0 ? [`${found[0]} when ${more.join(' and ')}`] : []), ...(more.length > 0 && found.length > 1 ? ['sell when the opposite'] : [])].join(' ; '),
  };
};

const STOP = String.raw`(?:(?:the|my|your|our) )?(?:stop ?loss(?:es)?|stops?|sl)`;
const AGAIN = String.raw`(?:(?:the )?(?:same|next|new|newest|latest|following)|each|every|another|a new)`;
const ENTRY = String.raw`(?:entry|entries|signals?|set ?ups?|system)`;
const MOVE = String.raw`(?:mov(?:e|es|ing)|bring|shift|drag|raise|trail(?:ing|s)?|push|follow|adjust|update|change|put|set|place)`;
const REPEATED = String.raw`(?:${AGAIN}\b[^,;]*?\b${ENTRY}|(?:candle|one)\b[^,;]*?\b(?:gives?|gave|giving|shows?|has|with|triggers?|makes?)\b[^,;]*?\b${AGAIN}\b[^,;]*?\b${ENTRY})`;
const TO_SIGNALS = [
  // "Move the stop to the candle that gives the same entry", "trail the stop behind each new signal"
  new RegExp(String.raw`\b${MOVE} ${STOP}\b(?![^,;]*\b(?:opposite|\d+ ?r|first)\b)[^,;]*?\b${REPEATED}\b[^,;]*`, 'g'),
  new RegExp(String.raw`\b(?:mov(?:e|es|ing)|bring|shift|drag|raise|trail(?:ing|s)?) ${STOP} (?:to|on|at|under|below|behind|beyond|above) (?![^,;]*\b\d+ ?r\b)(?:(?:the|low|high|low or high|of|candle) )*(?:last|previous|prior) ${ENTRY}\b[^,;]*`, 'g'),
  // "Under every new bullish engulfing"
  new RegExp(String.raw`\b${MOVE} ${STOP} (?:to|on|at|under|below|behind|beyond|above) (?:(?:the|low|high|low or high|of) )*(?:each|every) (?:new|next|other)\b(?! (?:\w+ )?(?:candles?|bars?|lows?|highs?|swings?|days?|hours?|levels?|r|\d+|pivots?|structures?|legs?|tops?|bottoms?|peaks?|waves?))[^,;]+`, 'g'),
  // "When the same signal comes again, move the stop under that candle"
  new RegExp(String.raw`\b(?:when|if|each time|every time|once|on)\b[^,;]*?\b${AGAIN}\b[^,;]*?\b${ENTRY}\b[^,;]*,? (?:then )?(?:i )?${MOVE} ${STOP}\b[^,;]*`, 'g'),
  // "Each new signal moves the stop to its candle"
  new RegExp(String.raw`\b${AGAIN}\b[^,;]*?\b${ENTRY}\b[^,;]*?\b${MOVE} ${STOP}\b[^,;]*`, 'g'),
  // "SL to the candle of the next same entry", "use the next same signal as my new stop"
  new RegExp(String.raw`\b${STOP} (?:to|on|at|under|below|behind|beyond) (?![^,;]*\b(?:opposite|\d+ ?r)\b)[^,;]*?\b${REPEATED}\b[^,;]*`, 'g'),
  new RegExp(String.raw`\buse (?:the )?${REPEATED}\b(?! opposite)[^,;]*? (?:as|for) (?:the |my )?(?:new )?(?:stop ?loss|stop|sl)\b`, 'g'),
  new RegExp(String.raw`\b${STOP} (?:is |gets |then |always )*(?:moves?|moved|trails?|follows?|goes|trailed)\b(?![^,;]*\b(?:opposite|\d+ ?r)\b)[^,;]*?\b${REPEATED}\b[^,;]*`, 'g'),
];
const WAY_OUT = String.raw`(?:take profit|tp|targets?|exit|close(?: (?:the |my |it|all )?(?:trade|position)?)?|get out|hold|stay in|profit)`;
const AGAIN_IT = new RegExp(String.raw`\b(?:when|if|each time|every time|once)\b[^,;]*?\b${AGAIN}\b[^,;]*?\b${ENTRY}\b[^,;]*?,? (?:then )?(?:i )?${MOVE} it\b[^,;]*`, 'g');
const OPPOSITE = [
  new RegExp(String.raw`\b${WAY_OUT}\b(?![^,;]*#)[^,;]*?\b(?:opposite|reverse|contrary) (?:signals?|entry|set ?ups?|system|candle|trade)\b[^,;]*`, 'g'),
  new RegExp(String.raw`\b(?:use |make )?(?:the )?(?:next )?opposite (?:signals?|entry|set ?ups?)(?: candle)? (?:is|as|for|=) (?:the |my )?(?:take profit|tp|targets?|exit)\b`, 'g'),
];
const TILL_STOPPED = /\b(?:stay in|hold|let (?:it|the trade|them|my trade) run|ride it|keep it open|stay)\b[^,;]*?\buntil\b[^,;]*?\b(?:stopped(?: out)?|stop(?: ?loss)? (?:is |gets )?hit|hits? (?:the |my )?(?:stop|sl)(?: ?loss)?)\b/g;

/** "Move the stop under each new candle", "move my stop to the low of the last 2 candles after every candle" */
const TO_CANDLES = new RegExp(String.raw`(?:^|[,;]|\b(?:and|then)\b)\s*(?:i |always )*(?:move|bring|shift|drag|raise|moving) ${STOP}\b(?![^,;]*(?:\b(?:entry|signal|opposite|first|breakeven|swing|ema|sma)\b|\d ?r\b|#|%))[^,;]*?\b(?:(?:(?:last|previous|prior|latest) (\d+ )?|(?:each|every|a) (?:new |last |closed )?|new )candles?)\b[^,;]*`, 'g');

/** Ways out that depend on the signals of the system itself, taken out of the text */
export const readSignalExits = (said: string): { text: string; isStopToSignals: boolean; exitsOnOpposite: boolean; isTillStopped: boolean; candles: number | null } => {
  let text = said.replace(/\.(?=\s)/g, ' ; ');
  const take = (patterns: RegExp[]) => patterns.reduce((found, pattern) => { const before = text; text = text.replace(pattern, ' '); return found || text !== before; }, false);
  let isStopToSignals = take(TO_SIGNALS);
  if (!isStopToSignals && new RegExp(String.raw`\b${STOP}\b`).test(text) && take([AGAIN_IT])) { isStopToSignals = true; text = text.replace(new RegExp(String.raw`(?:\band )?\b${MOVE} ${STOP}\b[^,;]*?\b(?:that|this|the signal|the entry) candle\b[^,;]*`, 'g'), ' '); }
  // "Stop under the signal candle and move it to every new one"
  if (!isStopToSignals && /\b(?:stop|sl)\b[^;]*\b(?:signal|entry|setup)\b/.test(text)) text = text.replace(new RegExp(String.raw`(?:\b(?:and|then) )*\b${MOVE} it\b[^,;]*?\b(?:each|every|the next|next)(?: new| next)? (?:one|candle|signal|entry|setup)\b[^,;]*`, 'g'), () => { isStopToSignals = true; return ' '; });
  // What is said besides of a stop that takes the profit
  if (isStopToSignals) text = text.replace(/(?:^|[,;]|\band\b)\s*(?:so )?(?:use )?(?:that|this|it|which)(?:'s)?(?: (?:is|will be|acts as|becomes|as|also|how i))* (?:the |my )?(?:take profit|tp|exit|target|profit)\b|\b(?:as|for|to) (?:the |my )?(?:take profit|tp)\b(?! \d)|\bno (?:fixed )?(?:take profit|tp|target)\b/g, ' ');
  const exitsOnOpposite = take(OPPOSITE);
  const isTillStopped = take([TILL_STOPPED]);
  let candles: number | null = null;
  // Once, at some profit, is not the same as with each candle
  if (!/\b\d+(?:\.\d+)? ?(?:r|%|pips?|points?)\b[^;]*\bmov\w* /.test(text)) text = text.replace(TO_CANDLES, (_all, n) => { candles = Number(n ?? 1); return ' '; });
  return candles !== null || isStopToSignals || exitsOnOpposite || isTillStopped ? { text, isStopToSignals, exitsOnOpposite, isTillStopped, candles } : { text: said, isStopToSignals, exitsOnOpposite, isTillStopped, candles };
};
