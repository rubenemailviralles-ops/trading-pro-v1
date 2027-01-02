// Translates every text of the app into every language:
//   node scripts/translate.mjs            only what is new since the last time
//   node scripts/translate.mjs --all      everything again
//   node scripts/translate.mjs --all es   everything again in one language
//
// The sentences are translated on this computer by Mozilla's free models, the ones Firefox uses, which are downloaded
// the first time. Trading words that they get wrong come from words-1.txt to words-3.txt. To correct a translation,
// change its line in src/i18n/langs. It stays until that language is translated again with --all.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { cpus } from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import zlib from 'node:zlib';
import { extract } from './extract-texts.mjs';
import { hasOwnSentence, inTradersWords, plainer, TRADE_WORD } from './plainer.mjs';

const HERE = import.meta.dirname;
const LANGS = path.join(HERE, '../src/i18n/langs');
const TEXTS = path.join(HERE, '../src/i18n/texts.json');
const CACHE = path.join(HERE, '../node_modules/.cache/translate');
const MODELS = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data';
const ENGINE = '@browsermt/bergamot-translator@0.4.9';

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, list) => fs.writeFileSync(file, `[\n${list.map(t => JSON.stringify(t)).join(',\n')}\n]\n`);

// ---- Words that were translated by hand ----

const words = ['words-1.txt', 'words-2.txt', 'words-3.txt'].map(name => Object.fromEntries(
  fs.readFileSync(path.join(HERE, name), 'utf8').trim().split('\n').map(line => { const [code, ...rest] = line.split('|'); return [code, rest]; }),
));
const SAME_AS = {
  long: 'Long', short: 'Short', be: 'Breakeven', 'break even': 'Breakeven', colour: 'Color', sl: 'Stop loss', wins: 'Wins', buys: 'Buy', sells: 'Sell', save: 'Save', favourites: 'Favourites', 'live journal': 'Journal',
  'weekly review': 'Weekly review', until: 'to', outcome: 'Result', 'trade outcome': 'Result', bought: 'Buy', sold: 'Sell', 'clear all': 'Clear', 'add trade': 'New trade', 'log trade': 'New trade', 'log a trade': 'New trade',
  'new live trade': 'New trade', 'save note': 'Save', 'add note': 'Note', mins: 'Min', stocks: 'Stocks', 'backtest trades': 'Backtest', reverse: 'Direction',
};
delete SAME_AS.mins; delete SAME_AS.until; delete SAME_AS['add note']; delete SAME_AS['save note']; delete SAME_AS.reverse; delete SAME_AS['live journal'];

const ownWords = code => {
  const own = new Map();
  words.forEach(table => table.en.forEach((word, i) => { if (table[code] && !own.has(word.toLowerCase())) own.set(word.toLowerCase(), table[code][i]); }));
  for (const [from, to] of Object.entries(SAME_AS)) if (!own.has(from) && own.has(to.toLowerCase())) own.set(from, own.get(to.toLowerCase()));
  return own;
};

// ---- Names that every computer knows ----

const COUNTRIES = { Japan: 'JP', Australia: 'AU', Canada: 'CA', Swiss: 'CH', 'New Zealand': 'NZ', 'South Africa': 'ZA', 'South Korea': 'KR', Brazil: 'BR', Europe: '150', Asia: '142', Germany: 'DE', 'United Kingdom': 'GB', China: 'CN', India: 'IN', Kazakhstan: 'KZ', Indonesia: 'ID', Singapore: 'SG', 'Hong Kong': 'HK' };
const MONEY = { Euro: 'EUR', Pound: 'GBP', Yen: 'JPY', Aussie: 'AUD', Loonie: 'CAD', Franc: 'CHF', Kiwi: 'NZD', Rand: 'ZAR', 'Mexican peso': 'MXN', 'Turkish lira': 'TRY', 'Chinese yuan': 'CNY', 'Swedish krona': 'SEK', 'Norwegian krone': 'NOK', 'Singapore dollar': 'SGD' };
const upperFirst = (text, code) => text.charAt(0).toLocaleUpperCase(code) + text.slice(1);

const knownNames = code => {
  const names = new Map();
  const region = new Intl.DisplayNames(code, { type: 'region' });
  const currency = new Intl.DisplayNames(code, { type: 'currency' });
  for (const [name, id] of Object.entries(COUNTRIES)) names.set(name, region.of(id));
  for (const [name, id] of Object.entries(MONEY)) names.set(name, upperFirst(currency.of(id), code));
  const list = new Intl.ListFormat(code);
  const byWord = Object.fromEntries(Object.entries(MONEY).map(([name, id]) => [name.toLowerCase(), currency.of(id)]));
  for (const a of Object.keys(byWord)) for (const b of Object.keys(byWord)) names.set(`${a} and ${b}`, upperFirst(list.format([byWord[a], byWord[b]]), code));
  const day = (width, n, locale) => new Date(Date.UTC(2023, 0, 1 + n)).toLocaleDateString(locale, { weekday: width, timeZone: 'UTC' });
  const month = (n, locale) => new Date(Date.UTC(2023, n, 15)).toLocaleDateString(locale, { month: 'long', timeZone: 'UTC' });
  for (let n = 0; n < 7; n++) {
    names.set(day('long', n, 'en'), upperFirst(day('long', n, code), code));
    names.set(`${day('long', n, 'en')}s`, upperFirst(day('long', n, code), code));
    names.set(day('short', n, 'en'), upperFirst(day('short', n, code), code));
    names.set(day('short', n, 'en').slice(0, 2), upperFirst(day('short', n, code), code).replace(/\.$/, '').slice(0, 3));
  }
  for (let n = 0; n < 12; n++) names.set(month(n, 'en'), upperFirst(new Date(Date.UTC(2023, n, 15)).toLocaleDateString(code, { month: 'long', timeZone: 'UTC' }), code));
  return names;
};
/** "5 minutes" and "{0} hours" */
const amount = (text, code) => {
  const [, n, unit] = /^(\d+|\{0\}) (minute|hour|day|week|month|year)s?$/.exec(text) ?? [];
  if (!unit) return null;
  const count = n === '{0}' ? (/s$/.test(text) ? 37 : 1) : Number(n);
  return latin(new Intl.NumberFormat(`${code}-u-nu-latn`, { style: 'unit', unit, unitDisplay: 'long' }).format(count)).replace(n === '{0}' ? String(count) : '', n === '{0}' ? '{0}' : '');
};

/** Everyday words that the translator gets right without a sentence around them. */
const PLAIN = new Set(`Overview|Details|Everything|Filters|Intensity|Legend|Range|Adjust|Samples|Weekday|Compare|Notification|Passphrase|Funding|Connecting|Reconnecting|Checking|Timeframe|Statistics|Distance|Angle|Labels|Preview|Thickness|Comment|Icon|Icons|Currencies|Copper|Platinum|Wheat|Corn|Soybeans|Median|Metric|Curve|Ellipse|Flag|Cycles|Double|Triple|Local|Opening|Closing|Testing|Comparing|Loading|Focus|Yesterday|Tomorrow|Welcome|Continue|Skip|Next|Back|Finish|Question|Answer|Level|Goal|London|Tokyo|Sydney|Chicago|Toronto|Moscow|Dubai|Mumbai|Auckland|Johannesburg|Nairobi|Karachi|Lagos|Rapid|Normal|Prolonged|Moderate|Momentum|Midnight|Neon|Violet|Butterfly|Crab|Bat|Highlighter|Eurozone|Minimum`.split('|').map(w => w.toLowerCase()));

// ---- The translator ----

const download = async (url, file) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  let data = Buffer.from(await response.arrayBuffer());
  if (url.endsWith('.gz')) data = zlib.gunzipSync(data);
  fs.writeFileSync(`${file}.part`, data);
  fs.renameSync(`${file}.part`, file);
};

const prepare = async () => {
  fs.mkdirSync(CACHE, { recursive: true });
  const engine = path.join(CACHE, 'engine');
  if (!fs.existsSync(engine)) {
    const packed = execFileSync('npm', ['pack', ENGINE, '--silent'], { cwd: CACHE, encoding: 'utf8' }).trim();
    const unpacked = path.join(CACHE, 'unpacked');
    fs.mkdirSync(unpacked, { recursive: true });
    execFileSync('tar', ['xzf', path.join(CACHE, packed), '-C', unpacked]);
    // Its worker is CommonJS, although its package says otherwise
    fs.writeFileSync(path.join(unpacked, 'package/worker/package.json'), '{"type":"commonjs"}');
    fs.renameSync(path.join(unpacked, 'package'), engine);
  }
  if (!fs.existsSync(path.join(CACHE, 'models.json'))) await download(`${MODELS}/db/models.json`, path.join(CACHE, 'models.json'));
};

const SIZES = ['base', 'base-memory', 'tiny'];
const MODEL_NAMES = { 'zh-Hant': 'zh_hant' };
const modelsFor = code => (readJson(path.join(CACHE, 'models.json')).models[`en-${MODEL_NAMES[code] ?? code}`] ?? [])
  .filter(m => m.releaseStatus).sort((a, b) => SIZES.indexOf(a.architecture) - SIZES.indexOf(b.architecture));

const openTranslator = async code => {
  const { files } = modelsFor(code)[0];
  const load = async ({ path: remote }) => {
    const file = path.join(CACHE, remote.replace(/\//g, '_'));
    if (!fs.existsSync(file)) await download(`${MODELS}/${remote}`, file);
    const data = fs.readFileSync(file);
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  };
  const worker = new Worker(path.join(CACHE, 'engine/worker/translator-worker.js'));
  const waiting = new Map();
  let calls = 0;
  worker.on('message', ({ id, result, error }) => { const [done, fail] = waiting.get(id); waiting.delete(id); if (error) fail(new Error(error.message)); else done(result); });
  const call = (name, ...args) => new Promise((done, fail) => { waiting.set(++calls, [done, fail]); worker.postMessage({ id: calls, name, args }); });
  await call('initialize', {});
  const [model, shortlist, source] = await Promise.all([load(files.model), load(files.lexicalShortlist), load(files.srcVocab ?? files.vocab)]);
  const vocabs = files.trgVocab ? [source, await load(files.trgVocab)] : [source];
  const pair = { from: 'en', to: code };
  await call('loadTranslationModel', pair, { model, shortlist, vocabs, config: { 'gemm-precision': /alphas/.test(files.model.path) ? 'int8shiftAlphaAll' : 'int8shiftAll' } });
  return {
    translate: async texts => {
      const result = [];
      for (let i = 0; i < texts.length; i += 64) {
        const part = await call('translate', { models: [pair], texts: texts.slice(i, i + 64).map(text => ({ text, html: false })) });
        result.push(...part.map(r => r.target.text));
      }
      return result;
    },
    close: () => worker.terminate(),
  };
};

// ---- One language ----

// What stands in for the holes: a number reads best before a countable thing, a market's name elsewhere
const NUMBERS = ['37', '48', '59', '63', '74', '85'];
const NAMES = ['EURUSD', 'GBPJPY', 'XAUUSD', 'AUDCAD', 'USDCHF', 'NZDJPY'];
const COUNTED = /^(?:\s*[%×x](?!\w)|R\b|:|\/|\.\d| (?:more |live |earlier |average |calendar |green |red |lower |higher |closed |losing |demo |new )?(?:trades?|candles?|pips?|days?|hours?|minutes?|mins|weeks?|charts?|tags?|systems?|signals?|times|drawings?|wins?|losses|rows?|setups?|logs|units|lots|indicators?|markets?|seconds|sessions|entries|levels|buys?|sells?|won|lost|closed|open|deleted)\b)/i;
const fillings = [
  (rest, before, n) => (COUNTED.test(rest) || /(?:[#+$-]|\d|x|trade|day|chart|level|last)\s?$/i.test(before) ? NUMBERS : NAMES)[n],
  (rest, before, n) => NUMBERS[n],
  (rest, before, n) => NAMES[n],
  (rest, before, n) => `{${n}}`,
];
const fill = (text, way) => text.replace(/\{(\d+)\}/g, (hole, n, at) => fillings[way](text.slice(at + hole.length), text.slice(0, at), Number(n)));
const occurrences = (text, part) => text.split(part).length - 1;

const DIGITS = [...'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹০১২৩৪৫৬৭৮৯०१२३४५६७८९'];
const latin = text => text.replace(/[٠-٩۰-۹০-৯०-९]/g, d => String(DIGITS.indexOf(d) % 10)).replace(/٪/g, '%');

/** Puts the holes back. Null when the translation lost or repeated one. */
const reopen = (translated, text, way) => {
  let result = translated;
  const holes = [...text.matchAll(/\{(\d+)\}/g)];
  for (const { 0: hole, 1: n, index } of holes) {
    const used = fillings[way](text.slice(index + hole.length), text.slice(0, index), Number(n));
    if (occurrences(result, used) !== 1) return null;
    result = result.replace(used, hole);
  }
  return result;
};

const isShouted = text => /\p{Lu}{3}/u.test(text) && !/\p{Ll}{2}/u.test(text);
const ACRONYM = /^(?:\(?[≥≤]?-?\d*R(?:\/[td])?\)?|[A-Z\d&/+.-]{2,}s?|[A-Z][a-z]+[A-Z]\w*|Bybit|Binance|Google|Excel|Microsoft|Sheets|Anthropic|Claude|Twelve|Data|Heikin|Ashi|Fib|Fibonacci|Gann|Monte|Carlo|Bollinger|London|Asian|York|Tokyo|Sydney|Schiff|Elliott|Windows|Android|English|Console|Management|Demo|Trading|Futures|Testnet|Spot|Perpetual|Pearson’s|I|R|RSI)$/;
/** Headings In Capitals are translated word by word, so they are written as a sentence first. */
const calm = text => {
  const parts = text.split(' ');
  const wordy = parts.filter(w => /^\p{L}/u.test(w));
  if (isShouted(text)) return upperFirst(text.toLowerCase().replace(/\b(csv|tsv|pdf|json|r|utc)\b/g, w => w.toUpperCase()), 'en');
  if (wordy.length < 2 || wordy.length > 9 || wordy.filter(w => /^\p{Lu}/u.test(w)).length / wordy.length < 0.6) return text;
  const isName = /Twelve Data|Google Sheets|Demo Trading|API Management|Perpetual Futures/.test(text);
  return isName ? text : parts.map((w, i) => (i === 0 || ACRONYM.test(w) || ACRONYM.test(w.replace(/[^\p{L}\d]/gu, '')) ? w : w.toLowerCase())).join(' ');
};

/** A heading is looked up as it is written first. */
const calmed = (text, code) => { const own = plainer(text, code); return own !== text && !isShouted(text) && !/\{/.test(text) ? calm(own) : plainer(calm(text), code); };

const tidy = (translated, text, code) => {
  let result = latin(translated).replace(/\s+/g, ' ').trim();
  if (!/\?/.test(text)) result = result.replace(/[¿?？؟]/g, '');
  if (!/!/.test(text)) result = result.replace(/[¡!！]/g, '');
  if (!/[.。:…]$/.test(text)) result = result.replace(/(?<!\.)[.。।۔]$/, '');
  if (/^\p{Lu}/u.test(text)) result = upperFirst(result, code);
  else if (/^\p{Ll}/u.test(text) && code !== 'de') result = result.charAt(0).toLocaleLowerCase(code) + result.slice(1);
  if (isShouted(text)) result = result.toLocaleUpperCase(code);
  return result.trim();
};
const isSound = (translated, text, longest) => {
  if (!translated || /\uFFFD|(.{3,})\1\1/u.test(translated)) return false;
  return translated.length <= Math.max(24, text.length * 3.2, longest * 2) && translated.length >= text.length * 0.12;
};

const translateAll = async (code, texts) => {
  const own = ownWords(code);
  const names = knownNames(code);
  const result = new Map();
  const open = [];
  for (const text of texts) {
    const core = text.replace(/^[^\p{L}{]+|[^\p{L}\p{N}})%]+$/gu, '');
    const word = own.get(core.toLowerCase());
    if (word !== undefined) {
      const cased = isShouted(core) ? word.toLocaleUpperCase(code) : /^\p{Lu}/u.test(core) ? upperFirst(word, code) : code === 'de' ? word : word.charAt(0).toLocaleLowerCase(code) + word.slice(1);
      result.set(text, text.replace(core, () => cased));
    } else if (names.has(text)) result.set(text, names.get(text));
    else if (amount(text, code)?.includes(/\d+|\{0\}/.exec(text)[0])) result.set(text, amount(text, code));
    // A single word without a sentence around it is a guess, so it stays in English unless it is in the lists
    else if (/^[\p{L}’'-]+$/u.test(core) && !hasOwnSentence(text) && !PLAIN.has(core.toLowerCase())) continue;
    // "{0} trades" and the like, where the word is known
    else if (/^\{0\} [A-Za-z ]+$/.test(text) && own.has(text.slice(4).toLowerCase()) && !/ (?:and|or|to|open|closed|won|lost|close|buy|sell|added|clear|save|edit)$/.test(text)) {
      const known = own.get(text.slice(4).toLowerCase());
      result.set(text, `{0} ${code === 'de' ? known : known.charAt(0).toLocaleLowerCase(code) + known.slice(1)}`);
    }
    else open.push(text);
  }
  if (!modelsFor(code).length) return result;
  const translator = await openTranslator(code);
  // A picture or bullet before a text confuses the translator, so it goes back in front afterwards
  const symbols = text => /^[^\p{L}\p{N}{}()"“+%$-]+/u.exec(text)?.[0] ?? '';
  const source = new Map(open.map(text => [text, calmed(text.slice(symbols(text).length), code)]));
  let left = open;
  for (let way = 0; way < fillings.length && left.length; way++) {
    const done = await translator.translate(left.map(text => fill(source.get(text), way)));
    left = left.filter((text, i) => {
      const whole = reopen(latin(done[i]), source.get(text), way);
      const ready = whole === null ? null : symbols(text) + tidy(inTradersWords(whole, code, text), text.slice(symbols(text).length), code);
      if (ready === null || !isSound(ready, text, source.get(text).length)) return true;
      result.set(text, ready);
      return false;
    }).filter((text, i, all) => way < 3 && (/\{/.test(text) || all.length < 0));
  }
  await translator.close();
  return result;
};

// ---- All of them ----

const args = process.argv.slice(2);
if (args[0] === '--one') {
  const [, code, isAll] = args;
  const texts = readJson(TEXTS);
  const file = path.join(LANGS, `${code}.json`);
  const before = isAll === 'all' || !fs.existsSync(file) ? [] : readJson(file);
  const missing = texts.filter((_, i) => before[i] === undefined || before[i] === null);
  const done = await translateAll(code, missing);
  // An empty text means that it was tried and stays in English
  const list = texts.map((text, i) => before[i] ?? done.get(text) ?? '');
  writeJson(file, list);
  console.log(`${code}: ${list.filter(Boolean).length} of ${texts.length}`);
} else {
  const isAll = args.includes('--all');
  const chosen = args.filter(a => !a.startsWith('--'));
  const codes = Object.keys(words[0]).filter(c => c !== 'en' && (!chosen.length || chosen.includes(c)));
  const now = [...extract().keys()];
  const before = fs.existsSync(TEXTS) ? readJson(TEXTS) : [];
  // New texts go at the end, so the lines of the others stay where they are
  const known = new Set(before);
  writeJson(TEXTS, [...before, ...now.filter(t => !known.has(t))]);
  fs.mkdirSync(LANGS, { recursive: true });
  await prepare();
  const run = async () => {
    for (let code = codes.shift(); code; code = codes.shift()) {
      await new Promise((done, fail) => spawn(process.execPath, [import.meta.filename, '--one', code, isAll ? 'all' : 'new'], { stdio: 'inherit' })
        .on('exit', status => (status ? fail(new Error(`${code} failed`)) : done())));
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, cpus().length) }, run));
}
