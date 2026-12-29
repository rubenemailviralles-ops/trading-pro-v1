import {
  addPart, DOWN, emptyRecipe, isHiddenInput, isPattern, outputsOf, Part, PART_INDICATORS, partEntry, partName, Recipe, Ref, Rule, Side, Test, tidy, UP,
} from './recipe';
import { TIMEFRAMES } from './markets';

/**
 * Turns a sentence such as "12 and 21 EMA bands, buy when RSI crosses above 30" into a recipe, on the device and
 * without AI. Whatever it can't place is returned in `skipped`, so the user is never left guessing.
 */
export interface Reading { recipe: Recipe; skipped: string[] }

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
  ichimoku: 'ichimoku', alligator: 'williams-alligator', 'average true range': 'atr', 'relative strength index': 'rsi', 'money flow index': 'mfi', aroon: 'aroon', choppiness: 'choppiness',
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
const LIST = String.raw`\d+(?:\s*(?:,\s*and|,|and|&|\/|\+)\s*\d+)*`;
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

export const describeToRecipe = (sentence: string): Reading => {
  let recipe = emptyRecipe();
  const skipped: string[] = [];
  const terms: string[][] = []; // the parts each phrase stands for
  let last = -1; // the indicator that "upper band" or "signal line" belongs to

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
  const place = (keys: string[]) => ` #${terms.push(keys) - 1}# `;
  const time = (...found: (string | undefined)[]) => {
    const text = found.find(Boolean);
    const seconds = readTimeframe(text);
    if (seconds === undefined) skipped.push(text!);
    return seconds ?? 0;
  };
  const numbersIn = (text: string) => [...text.matchAll(/\d+/g)].map(m => Number(m[0]));

  let text = ` ${sentence.toLowerCase().replace(/[’‘]/g, "'")} `;
  const averages = (before: string | undefined, name: string, list: string, after: string | undefined) => place(numbersIn(list).map(n => add(MOVING_AVERAGES[name.replace(/-/g, ' ')] ?? 'ema', [n], time(before, after))));
  let wantsBand = false;
  text = text.replace(MICHAEL, () => { wantsBand = true; return place([add('ema', [12], 0), add('ema', [21], 0)]); });
  text = text.replace(NUMBER_FIRST, (_, before, list, name, after) => averages(before, name, list, after));
  text = text.replace(NAME_FIRST, (_, before, name, list, after) => averages(before, name, list, after));
  text = text.replace(new RegExp(String.raw`\b${BEFORE}(${MA})s?\b${AFTER}`, 'g'), (_, before, name, after) => averages(before, name, '20', after));
  text = text.replace(OTHER, (_, before, name: string, inBrackets, bare, after) => {
    const id = NAMES.get(name) ?? NAMES.get(name.replace(/-/g, ' ')) ?? [...NAMES].find(([n]) => n.replace(/[- ]/g, '') === name.replace(/[- ]/g, ''))![1];
    return place([add(id, numbersIn(inBrackets ?? bare ?? ''), time(before, after))]);
  });

  // Where the signals start
  const START = /\b(?:go\s+)?(buy|long|sell|short)(?:\s*(?:and|or|\/)\s*(?:go\s+)?(buy|long|sell|short))?(?:\s+(?:signals?|arrows?))?\s*(?:it\s+)?(?:when(?:ever)?|if|once|on|after|as)\b/g;
  const starts = [...text.matchAll(START)];
  const sideOf = (word: string | undefined): Side | null => (word === undefined ? null : /buy|long/.test(word) ? 'buy' : 'sell');
  let lines = text.slice(0, starts[0]?.index ?? text.length);

  const colors = [...lines.matchAll(new RegExp(String.raw`\b(${Object.keys(COLORS).join('|')})\b`, 'g'))].map(m => COLORS[m[1]]);
  const partAt = (key: string) => recipe.parts.find(p => p.key === key)!;
  const only = (key: string): Ref => `${key}:${outputsOf(partAt(key).indicator)[0].id}`;
  const isPlain = (key: string) => { const p = partAt(key); return partEntry(p).overlay && outputsOf(p.indicator).length === 1; };

  // Colour between lines
  if (wantsBand || /\b(bands?|clouds?|ribbons?|fill(?:ed)?|shad(?:e|ed|ing)|colou?r(?:ed)? between)\b/.test(lines)) {
    const groups = terms.filter(keys => keys.length > 1 && keys.every(isPlain));
    const singles = [...new Set(terms.filter(keys => keys.length === 1 && isPlain(keys[0])).flat())].slice(0, 2);
    const list = groups.length > 0 ? groups : singles.length === 2 ? [singles] : [];
    if (list.length === 0) skipped.push('band (it needs two lines)');
    const [up, down] = colors.length > 1 ? colors : [UP, DOWN];
    for (const keys of list) for (let i = 1; i < keys.length; i++) recipe.bands.push({ left: only(keys[i - 1]), right: only(keys[i]), up, down });
  } else if (colors.length > 0) {
    recipe = { ...recipe, parts: recipe.parts.map((p, i): Part => (colors[i] ? { ...p, styles: { ...p.styles, [outputsOf(p.indicator)[0].id]: { color: colors[i] } } } : p)) };
  }

  const namedLine = (words: string): Ref | null => {
    const inPart = last >= 0 ? [recipe.parts[last], ...recipe.parts] : recipe.parts;
    const want = /upper|top/.test(words) ? /^upper/i : /lower|bottom/.test(words) ? /^lower/i : /signal/.test(words) ? /signal|^%d$|^d$/i : /^(basis|middle|median)/i;
    for (const p of inPart) {
      const output = p && outputsOf(p.indicator).find(o => want.test(o.title));
      if (output) return `${p.key}:${output.id}`;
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
  const OPERAND = String.raw`#\d+#|(?:upper|lower|top|bottom|middle)(?:\s+(?:bollinger|keltner|donchian))?(?:\s+(?:band|line|channel))?|(?:its\s+)?signal(?:\s+line)?|price|candles?|close|volume|open|high|low|-?\d+(?:\.\d+)?`;
  const readOperand = (found: string | undefined): Ref | number | null => {
    if (!found) return null;
    const term = /^#(\d+)#$/.exec(found);
    if (term) return mainLine(terms[Number(term[1])][0]);
    if (/^-?\d/.test(found)) return Number(found);
    if (/^(price|candles?|close)$/.test(found)) return 'close';
    if (/^(volume|open|high|low)$/.test(found)) return found;
    return namedLine(found);
  };

  const readRule = (piece: string, side: Side): Rule | null => {
    const operands = [...piece.matchAll(new RegExp(String.raw`(?<!\w)(${OPERAND})(?![\w#])`, 'g'))];
    const operand = operands[0]?.[1];
    const whole = operand && /^#(\d+)#$/.exec(operand);
    const keys = whole ? terms[Number(whole[1])] : [];
    if (keys.length > 0 && isPattern(partAt(keys[0]))) return { left: only(keys[0]), test: 'appears', right: 0 };

    const isUp = side === 'buy';
    const extreme = /over\s?(bought|sold)/.exec(piece);
    if (extreme) {
      const part = keys.length > 0 ? partAt(keys[0]) : recipe.parts.find(p => /rsi|stoch|mfi/.test(p.indicator));
      if (!part) return null;
      const edge = /stoch|mfi/.test(part.indicator) ? 20 : 30;
      return extreme[1] === 'sold' ? { left: mainLine(part.key), test: 'below', right: edge } : { left: mainLine(part.key), test: 'above', right: 100 - edge };
    }

    const turned = /\bturn(?:s|ed|ing)?\s+(green|bullish|up|red|bearish|down)\b/.exec(piece);
    if (turned) {
      const isGood = /green|bullish|up/.test(turned[1]);
      const pair = keys.length > 1 ? keys : recipe.bands.length > 0 && keys.length === 0 ? recipe.bands[0] : null;
      if (pair) {
        const [left, right] = Array.isArray(pair) ? [only(pair[0]), only(pair[1])] : [pair.left, pair.right];
        return { left, test: isGood ? 'crosses-above' : 'crosses-below', right };
      }
      if (keys.length === 0) return null;
      if (partEntry(partAt(keys[0])).overlay) return { left: 'close', test: isGood ? 'crosses-above' : 'crosses-below', right: mainLine(keys[0]) };
      return { left: mainLine(keys[0]), test: isGood ? 'rising' : 'falling', right: 0 };
    }

    const crossing = /\b(?:cross(?:es|ed|ing|over)?|breaks?)\b\s*(?:back\s+|out\s+)?(above|over|up|below|under|down)?/.exec(piece);
    const position = /\b(above|over|greater|higher|more)\b|>/.exec(piece) ? 'above' : /\b(below|under|less|lower|beneath)\b(?!\s+(?:band|bollinger|line|channel|keltner|donchian))|</.exec(piece) ? 'below' : null;
    const direction = /\b(ris(?:es|ing)|going up|goes up)\b/.test(piece) ? 'rising' : /\b(fall(?:s|ing)|going down|goes down|drop(?:s|ping))\b/.test(piece) ? 'falling' : null;
    let test: Test | null = direction;
    if (crossing) test = /above|over|up/.test(crossing[1] ?? '') ? 'crosses-above' : crossing[1] ? 'crosses-below' : isUp ? 'crosses-above' : 'crosses-below';
    else if (position) test = position;
    if (!test) return null;
    const at = crossing?.index ?? piece.search(/\b(above|over|greater|higher|more|below|under|less|beneath|ris|fall|going|goes|drop)|[<>]/);
    const leftText = operands.filter(o => o.index < at).pop()?.[1];
    const rightText = operands.find(o => o.index > at)?.[1];
    if (test === 'rising' || test === 'falling') {
      const left = readOperand(leftText);
      return typeof left === 'string' ? { left, test, right: 0 } : null;
    }
    // "12 and 21 EMA cross": the first against the second
    if (keys.length > 1 && !rightText) return { left: only(keys[0]), test, right: only(keys[1]) };
    const left = leftText ? readOperand(leftText) : 'close';
    const right = readOperand(rightText);
    if (left === null || right === null || left === right) return null;
    return typeof left === 'number' ? null : { left, test, right };
  };

  const mirror = ({ left, test, right }: Rule): Rule => {
    const part = recipe.parts.find(p => left.startsWith(`${p.key}:`));
    if (test === 'appears' && part) {
      const other = part.indicator.replace(/bullish|bearish/, m => (m === 'bullish' ? 'bearish' : 'bullish'));
      return outputsOf(other).length > 0 ? { left: only(add(other, [], part.timeframe)), test, right } : { left, test, right };
    }
    const isPercent = part && /^(rsi|stoch|stoch-rsi|mfi|connors-rsi)$/.test(part.indicator);
    const swap: Record<string, RegExp> = { Upper: /^lower$/i, Lower: /^upper$/i };
    const outputs = typeof right === 'string' ? outputsOf(recipe.parts.find(p => right.startsWith(`${p.key}:`))?.indicator ?? '') : [];
    const wanted = outputs.find(o => String(right).endsWith(`:${o.id}`));
    const facing = wanted && swap[wanted.title] && outputs.find(o => swap[wanted.title].test(o.title));
    return { left, test: OPPOSITE[test], right: typeof right === 'number' ? (isPercent ? 100 - right : right) : facing ? right.replace(/:.*/, `:${facing.id}`) : right };
  };

  starts.forEach((start, i) => {
    const first = sideOf(start[1])!;
    const second = sideOf(start[2]);
    const clause = text.slice(start.index + start[0].length, starts[i + 1]?.index ?? text.length);
    const other: Side = first === 'buy' ? 'sell' : 'buy';
    if (/\b(opposite|reverse|other way)\b/.test(clause)) {
      if (recipe.signals[other].length === 0) skipped.push('opposite');
      recipe.signals[first] = recipe.signals[other].map(mirror);
      return;
    }
    const rules = clause.split(/\b(?:and|while|with|plus|but|when|if)\b|[,;&]|\.(?!\d)/).filter(p => /[a-z0-9]/.test(p)).flatMap(piece => {
      const rule = readRule(piece, first);
      if (!rule) skipped.push(piece.replace(/#(\d+)#/g, (_, n) => terms[Number(n)].map(k => partEntry(partAt(k)).shortName).join('/')).replace(/\s+/g, ' ').trim());
      return rule ? [rule] : [];
    });
    recipe.signals[first] = [...recipe.signals[first], ...rules];
    if (second && second !== first) recipe.signals[second] = rules.map(mirror);
  });

  // Words that meant nothing here
  lines = lines.replace(/#\d+#/g, ' ').replace(new RegExp(String.raw`\b(${Object.keys(COLORS).join('|')})\b`, 'g'), ' ');
  const FILLER = /^(a|an|the|and|or|with|in|of|on|my|me|i|want|need|show|draw|add|make|create|build|give|please|plus|both|between|colou?r(ed)?|bands?|clouds?|ribbons?|fill(ed)?|shad(e|ed|ing)|lines?|indicators?|combined?|combining|mix|together|one|to|for|it|that|is|as|chart|price|from|like|using|use|trend|when|up|down|uptrend|downtrend|then|if|new|custom|signals?)$/;
  skipped.push(...lines.split(/[^\w%'.-]+/).map(w => w.replace(/^[.'-]+|[.'-]+$/g, '')).filter(w => w && !FILLER.test(w)));
  recipe = tidy(recipe);
  const parts = [...new Set(recipe.parts.map(partName))];
  recipe.name = `${parts.slice(0, 3).join(' + ')}${parts.length > 3 ? ' and more' : ''}`.slice(0, 40);
  return { recipe, skipped: [...new Set(skipped)] };
};
