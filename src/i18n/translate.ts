/**
 * The app is written in English and translated at the moment something is shown. Everything behind the screen, such as
 * saved trades and comparisons, keeps working with the English text.
 *
 * Texts with a part that changes are kept with a hole for it: "{0} trades need a note".
 */
interface Pattern { test: RegExp; translation: string; /** The longest fixed part, to rule most patterns out quickly */ fixed: string; weight: number }
interface Dictionary { exact: Map<string, string>; patterns: Pattern[]; known: Map<string, string> }

const HAS_WORD = /\p{L}{2,}/u;
/** Stand in for parts that are not text, such as a button in the middle of a sentence. */
export const PART = 0xE000;
const MOST_KNOWN = 8000;
/** A hole that swallowed this many English words belongs to another sentence. */
const MANY_WORDS = 5;

let dictionary: Dictionary | null = null;
let language = 'en';
let isRightToLeft = false;
/** Whether these very words have a translation. */
export const isKnown = (text: string) => dictionary !== null && dictionary.exact.has(text);
export const isTranslated = () => dictionary !== null;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const setDictionary = (texts: string[] | null, translations: string[] = [], code = 'en', rightToLeft = false) => {
  language = code;
  isRightToLeft = rightToLeft;
  if (!texts) { dictionary = null; return; }
  const exact = new Map<string, string>();
  const patterns: Pattern[] = [];
  texts.forEach((text, i) => {
    const translation = translations[i];
    if (!translation) return;
    const parts = text.split(/\{\d+\}/);
    if (parts.length === 1) { exact.set(text, translation); return; }
    add(text, translation);
    // What fills the first or last hole may be missing, such as a second sentence that only shows at times
    if (parts.join('').match(/\p{L}{2,}/gu)!.length >= 3) {
      const last = `{${parts.length - 2}}`;
      if (text.endsWith(` ${last}`)) add(text.slice(0, -last.length).trim(), translation.replace(last, '').trim());
      if (text.startsWith('{0} ') && parts.length === 2) add(text.slice(4), translation.replace('{0}', '').trim());
    }
  });
  function add(text: string, translation: string) {
    const parts = text.split(/\{\d+\}/);
    if (parts.length === 1) { if (!exact.has(text)) exact.set(text, translation); return; }
    patterns.push({
      test: new RegExp(`^${parts.map(escape).join('([\\s\\S]+?)')}$`, 'u'), translation,
      fixed: parts.reduce((a, b) => (b.length > a.length ? b : a)), weight: parts.join('').length,
    });
  }
  patterns.sort((a, b) => b.weight - a.weight);
  dictionary = { exact, patterns, known: new Map() };
};

const wordsIn = (text: string) => text.match(/\p{L}{2,}/gu)?.length ?? 0;

/** The translation, or null if there is none. */
const find = (text: string, { exact, patterns }: Dictionary, depth = 0): string | null => {
  const whole = exact.get(text);
  if (whole !== undefined) return whole;
  if (depth > 4) return null;
  for (const { test, translation, fixed } of patterns) {
    if (!text.includes(fixed)) continue;
    const match = test.exec(text);
    if (!match) continue;
    const holes: string[] = [];
    for (const hole of match.slice(1)) {
      const found = HAS_WORD.test(hole) ? findLoose(hole, dictionary!, depth + 1) : hole;
      if (found === null && wordsIn(hole) >= MANY_WORDS) break;
      holes.push(found ?? hole);
    }
    if (holes.length === match.length - 1) return translation.replace(/\{(\d+)\}/g, (_, n) => holes[Number(n)] ?? '');
  }
  // Several sentences in a row that are written apart in the code
  const sentences = text.split(/(?<=[.!?]) (?=[\p{Lu}\d\uE000-\uE0FF])/u);
  if (sentences.length < 2) return null;
  const each = sentences.map(s => findLoose(s, dictionary!, depth + 1));
  return each.some(s => s !== null) ? each.map((s, i) => s ?? sentences[i]).join(' ') : null;
};

/** Also finds "buy and sell" when only "Buy and sell" is known, and the other way round, and texts within spaces or punctuation. */
const findLoose = (text: string, from: Dictionary, depth = 0): string | null => {
  const [, before, middle, after] = /^([\s,(·:+–-]*)([\s\S]*?)([\s,):·]*)$/u.exec(text)!;
  const attempts = [text, middle];
  for (const t of attempts) {
    const found = find(t, from, depth);
    if (found !== null) return t === text ? found : before + found + after;
  }
  // "JUNE 2026", when "June" is known
  const [, name, year] = /^(\p{L}+)( \d{4})$/u.exec(middle) ?? [];
  if (name) { const found = findLoose(name, from, depth + 1); if (found !== null) return before + found + year + after; }
  // "London (UTC+1)"
  const [, place, zone] = /^([^()]+)( \(UTC[^)]*\))$/u.exec(text) ?? [];
  if (place) { const found = findLoose(place, from, depth + 1); if (found !== null) return found + zone; }
  if (/\p{Lu}{2}/u.test(middle) && !/\p{Ll}/u.test(middle) && depth < 4) {
    const found = findLoose(middle.charAt(0) + middle.slice(1).toLowerCase(), from, 4);
    if (found !== null) return before + found.toLocaleUpperCase(language) + after;
  }
  const first = middle.charAt(0);
  const isUpper = first !== first.toLowerCase();
  const swapped = (isUpper ? first.toLowerCase() : first.toUpperCase()) + middle.slice(1);
  const other = from.exact.get(swapped) ?? (first !== swapped.charAt(0) && depth === 0 ? find(swapped, from, depth + 1) : null);
  if (other === null) return null;
  return before + (isUpper ? other.charAt(0).toLocaleUpperCase(language) : language === 'de' ? other.charAt(0) : other.charAt(0).toLocaleLowerCase(language)) + other.slice(1) + after;
};

/** Keeps the sign of a number in front of it where text runs from right to left. */
const isolate = (text: string) => (isRightToLeft ? text.replace(/(^|[\s(])(?=[+\-−$][$\d])/g, '$1\u200E') : text);

/** The text in the chosen language, or as it is when there is no translation. */
export const tr = (text: string): string => {
  if (!dictionary) return text;
  if (!HAS_WORD.test(text)) return isolate(text);
  const { known } = dictionary;
  const before = known.get(text);
  if (before !== undefined) return before;
  const [, left, middle, right] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  const found = findLoose(middle.replace(/\s+/g, ' '), dictionary);
  const result = isolate(found === null ? text : left + found + right);
  if (known.size > MOST_KNOWN) known.clear();
  known.set(text, result);
  return result;
};
