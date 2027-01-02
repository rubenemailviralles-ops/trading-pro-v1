// @vitest-environment jsdom
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { describe, expect, it, vi } from 'vitest';
import type { Candle } from '../replay/engine';
import { isReplaced } from '../components/code/CodeForm';
import { calculateRecipe, cleanRecipes } from '../replay/recipe';
import { DEFAULT_SETUP } from '../replay/strategy';
import { guessLanguage, LANGUAGES } from './languages';
import { readCode, type ReadLanguage } from './read';
import { eventsIn } from './part';
import { recipeOfCode } from './recipeOf';
import { changesPast, checkBox, checkCode, runClosed, runCode, settingsIn } from './run';
import { resultOfTrades } from './trades';
import type { CodeEnv, CodeResult, CodeTrade, LanguageId } from './types';

const ENV: CodeEnv = { pair: 'BTC/USD', digits: 2, seconds: 3600, category: 'crypto', isLive: false };
/** A price that wanders, the same one each time */
const wander = (count: number, seed = 7): Candle[] => {
  let s = seed;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647;
  let price = 30_000;
  return Array.from({ length: count }, (_, i) => {
    const open = price;
    const close = open * (1 + (next() - 0.5) * 0.012 + Math.sin(i / 60) * 0.0012);
    price = Math.round(close * 100) / 100;
    return { time: 1_700_002_800 + i * 3600, open, high: Math.max(open, price) * (1 + next() * 0.003), low: Math.min(open, price) * (1 - next() * 0.003), close: price, volume: Math.round(10 + next() * 100) };
  });
};
const candles = wander(1200);
const run = (language: ReadLanguage, text: string, over = candles, inputs = {}): CodeResult => readCode(language, { text, candles: over, env: ENV, inputs });
const line = (r: CodeResult, title: string | RegExp) => { const l = r.lines.find(x => (typeof title === 'string' ? x.title === title : title.test(x.title))); if (!l) throw new Error(`no line ${title}: ${r.lines.map(x => x.title)}`); return l.values; };
/** The same numbers, wherever both have one, and they have most of them */
const same = (a: number[], b: number[], digits = 6, from = 300) => {
  let seen = 0;
  for (let i = from; i < a.length; i++) { expect(Number.isFinite(a[i]), `candle ${i}: ${a[i]} and ${b[i]}`).toBe(Number.isFinite(b[i])); if (Number.isFinite(a[i])) { expect(a[i]).toBeCloseTo(b[i], digits); seen++; } }
  expect(seen).toBeGreaterThan(100);
};

const SAMPLES = import.meta.glob<string>('./samples/*', { query: '?raw', import: 'default', eager: true });
const ENDS: [RegExp, ReadLanguage][] = [[/\.pine$/, 'pine'], [/\.mq4$/, 'mql4'], [/\.mq5$/, 'mql5'], [/\.tos$/, 'thinkscript'], [/\.el$/, 'easylanguage'], [/\.afl$/, 'afl'], [/\.pb$/, 'probuilder'], [/\.mst$/, 'metastock'], [/\.nt\.cs$/, 'ninjascript'], [/\.ct\.cs$/, 'ctrader']];
const samples = Object.entries(SAMPLES).map(([path, text]) => ({ name: path.slice(10), text, language: ENDS.find(([end]) => end.test(path))![1] }));

describe('well-known systems, in the language they were written in', () => {
  it.each(samples)('$name is recognised and runs', ({ text, language }) => {
    expect(guessLanguage(text)).toBe(language);
    const result = run(language, text);
    const numbers = result.lines.filter(l => l.values.some(Number.isFinite)).length;
    expect(numbers + result.trades.length + result.events.reduce((n, e) => n + e.at.length, 0)).toBeGreaterThan(0);
    result.lines.forEach(l => expect(l.values).toHaveLength(candles.length));
    result.trades.forEach(t => { expect(t.exitAt).toBeGreaterThanOrEqual(t.entryAt); expect(t.entry).toBeGreaterThan(0); });
  });

  it.each(samples)('$name says the same about a candle when later ones are not there yet', ({ text, language }) => {
    const cut = 800;
    expect(changesPast(run(language, text), run(language, text, candles.slice(0, cut)), cut - 1)).toBe(false);
  });

  it.each(LANGUAGES)('the example of $name is recognised', ({ id, example }) => { expect(guessLanguage(example)).toBe(id); });
});

describe('the same system in different languages', () => {
  const RSI: [ReadLanguage, string][] = [
    ['pine', '//@version=5\nindicator("x")\nplot(ta.rsi(close, 14), "r")'], ['thinkscript', 'plot r = RSI(length = 14);'], ['afl', 'Plot(RSI(14), "r", colorRed);'], ['metastock', 'RSI(14);'], ['probuilder', 'RETURN RSI[14](close) AS "r"'], ['easylanguage', 'Plot1(RSI(Close, 14), "r");'],
    ['mql4', '#property indicator_separate_window\n#property indicator_buffers 1\ndouble b[];\nint init(){SetIndexBuffer(0,b);return 0;}\nint start(){for(int i=Bars-1;i>=0;i--) b[i]=iRSI(NULL,0,14,PRICE_CLOSE,i);return 0;}'],
    ['ninjascript', 'public class R : Indicator { protected override void OnStateChange() { if (State == State.SetDefaults) AddPlot(Brushes.Red, "r"); } protected override void OnBarUpdate() { Value[0] = RSI(14, 1)[0]; } }'],
    ['ctrader', '[Indicator] public class R : Indicator { [Output("r")] public IndicatorDataSeries Result { get; set; } private RelativeStrengthIndex rsi; protected override void Initialize() { rsi = Indicators.RelativeStrengthIndex(Bars.ClosePrices, 14); } public override void Calculate(int index) { Result[index] = rsi.Result[index]; } }'],
  ];
  const expected = line(run('pine', RSI[0][1]), 'r');
  it.each(RSI)('RSI in %s', (language, text) => same(run(language, text).lines[0].values, expected, 4, 500));

  it('trades a crossing at the same candles in Pine Script and thinkScript', () => {
    const pine = run('pine', '//@version=5\nstrategy("x")\nif ta.crossover(ta.sma(close,9), ta.sma(close,21))\n    strategy.entry("L", strategy.long)\nif ta.crossunder(ta.sma(close,9), ta.sma(close,21))\n    strategy.close("L")');
    const think = run('thinkscript', 'def f = Average(close, 9); def s = Average(close, 21);\nAddOrder(OrderType.BUY_TO_OPEN, f crosses above s, open[-1]);\nAddOrder(OrderType.SELL_TO_CLOSE, f crosses below s, open[-1]);');
    const of = (r: CodeResult) => r.trades.filter(t => t.why !== 'end').map(t => [t.entryAt, t.entry, t.exitAt, t.exit]);
    expect(of(pine).length).toBeGreaterThan(10);
    expect(of(think)).toEqual(of(pine));
  });

  it('counts a condition as 1 or 0 inside a formula', () => {
    const ups = candles.map((_, i) => (i < 9 ? NaN : candles.slice(i - 9, i + 1).filter(c => c.close > c.open).length));
    ([['thinkscript', 'plot a = Sum(close > open, 10);'], ['afl', 'Plot(Sum(C > O, 10), "a", colorRed);'], ['metastock', 'Sum(C > O, 10);'], ['probuilder', 'RETURN summation[10](close > open) AS "a"']] as [ReadLanguage, string][])
      .forEach(([language, text]) => same(run(language, text).lines[0].values, ups));
  });
});

describe('against the indicators that the app already had', () => {
  const library = async (id: string, inputs: Record<string, unknown>): Promise<number[][]> => { const { calculate } = (await loadIndicator(id))!; return (Object.values(calculate(candles as never, inputs as never).plots) as { value: number }[][]).map(p => p.map(x => x.value)); };
  it('MACD', async () => {
    const made = run('pine', '//@version=5\nindicator("m")\n[a,b,c]=ta.macd(close,12,26,9)\nplot(a,"a")\nplot(b,"b")');
    const plots = await library('macd', {});
    expect(plots.some(p => Math.abs(p[1100] - line(made, 'a')[1100]) < 1e-6)).toBe(true);
    expect(plots.some(p => Math.abs(p[1100] - line(made, 'b')[1100]) < 1e-6)).toBe(true);
  });
  it('Supertrend, written out and built in', () => {
    const own = run('pine', `//@version=5
indicator("s", overlay=true)
a = ta.atr(10) * 3
up = hl2 - a
up := close[1] > nz(up[1], up) ? math.max(up, nz(up[1], up)) : up
dn = hl2 + a
dn := close[1] < nz(dn[1], dn) ? math.min(dn, nz(dn[1], dn)) : dn
var t = 1
t := t == -1 and close > dn[1] ? 1 : t == 1 and close < up[1] ? -1 : t
plot(t == 1 ? up : dn, "s")
[s, d] = ta.supertrend(3, 10)
plot(s, "b")`);
    same(line(own, 's'), line(own, 'b'));
  });
});

describe('AFL', () => {
  it('runs a loop through the candles, and remembers what has no [i]', () => {
    const r = run('afl', 'top = H; n = 0; for (i = 1; i < BarCount; i++) { if (C[i] > top[i-1]) { top[i] = H[i]; n = n + 1; } else top[i] = top[i-1]; }\nPlot(top, "top", colorRed); Plot(n, "n", colorRed);');
    let [top, n] = [candles[0].high, 0];
    const wanted = candles.map((c, i) => { if (i > 0 && c.close > top) { top = c.high; n++; } return [top, n]; });
    same(line(r, 'top'), wanted.map(x => x[0]), 6, 1);
    same(line(r, 'n'), wanted.map(x => x[1]), 6, 1);
  });
  it('keeps what Ref( ) read before a name got a new value', () => {
    const r = run('afl', 'a = C; b = Ref(a, -1); a = a * 2; Plot(b, "b", colorRed); Plot(a, "a", colorRed);');
    same(line(r, 'b'), candles.map((_, i) => candles[i - 1]?.close ?? NaN));
    same(line(r, 'a'), candles.map(c => c.close * 2));
  });
  it('runs a loop that counts', () => {
    same(line(run('afl', 's = 0; for (k = 0; k < 5; k++) s = s + Ref(C, -k); Plot(s / 5, "s", colorRed);'), 's'), line(run('afl', 'Plot(MA(C, 5), "s", colorRed);'), 's'));
  });
});

describe('what can’t be right is refused, with the reason', () => {
  const why = (language: ReadLanguage, text: string) => { try { run(language, text); } catch (e) { return `${(e as { kind: string }).kind} ${(e as { line: number }).line}: ${(e as Error).message}`; } return 'ran'; };
  it.each<[string, ReadLanguage, string, RegExp]>([
    ['a later candle in AFL', 'afl', 'Buy = Ref(C, 1) > C;', /unsupported 1: .*later candles/],
    ['a later candle in a loop', 'afl', 'x = C;\nfor (i = 0; i < BarCount; i++) { x[i] = C[i+1]; }', /later candle/],
    ['a later candle in thinkScript', 'thinkscript', 'plot x = close[-5];', /later candle/],
    ['an unknown function', 'pine', '//@version=5\nindicator("x")\nplot(ta.nothing(close))', /3: .*ta\.nothing/],
    ['another file', 'mql4', '#include <MyOwnStuff.mqh>\nint start(){return 0;}', /MyOwnStuff/],
    ['a bracket that is not closed', 'pine', '//@version=5\nindicator("x")\nplot(ta.sma(close, 5)', /wrong/],
  ])('%s', (_, language, text, reason) => { expect(why(language, text)).toMatch(reason); });
  it('stops a loop that never ends', () => {
    let now = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
    try { expect(why('pine', '//@version=5\nindicator("x")\nint i = 0\nwhile true\n    i += 1\nplot(i)')).toMatch(/too long|never ends/); } finally { clock.mockRestore(); }
  });
});

describe('code can’t reach the app', () => {
  const roads = ['constructor', '__proto__', 'prototype', 'globalThis', 'window', 'localStorage', 'fetch', 'process', 'Function', 'eval', 'toString', 'hasOwnProperty'];
  it.each(roads)('“%s” means nothing in it', road => {
    const tries: [ReadLanguage, string][] = [
      ['pine', `//@version=5\nindicator("x")\nplot(${road})`], ['pine', `//@version=5\nindicator("x")\nx = ${road}("return 1")\nplot(1)`], ['pine', `//@version=5\nindicator("x")\nx = array.new_float(1)\ny = x.${road}\nplot(1)`],
      ['thinkscript', `plot x = ${road}("a");`], ['afl', `x = ${road}("a"); Plot(x, "x", colorRed);`], ['easylanguage', `Plot1(${road}("a"), "x");`], ['probuilder', `RETURN ${road}(1)`],
      ['mql5', `void OnTick() { double x = ${road}("return 1"); }`], ['mql4', `int start() { string s = "a"; s.${road}("b"); return 0; }`], ['ninjascript', `public class X : Strategy { protected override void OnBarUpdate() { var x = Close.${road}; x("return 1")(); } }`], ['ctrader', `[Robot] public class X : Robot { protected override void OnBar() { var x = this.${road}; x("return 1")(); } }`],
    ];
    tries.forEach(([language, text]) => expect(() => run(language, text, candles.slice(0, 50)), `${language} ${text}`).toThrow());
  });
  it('takes nothing from Python or JavaScript but numbers and words of the right kind', () => {
    const few = candles.slice(0, 3);
    const bad = JSON.stringify({ title: { evil: 1 }, isStrategy: 'yes', lines: [{ title: '<img src=x onerror=alert(1)>', values: [1, '2', null], color: 'url(javascript:1)', __proto__: { polluted: 1 } }, { values: 'no' }, null], events: [{ title: 'Buy', side: 'hack', at: [0, 1, 99, -1, 'x'] }], trades: [{ isLong: true, entryAt: 99, entry: 1, exitAt: 2, exit: 1 }], levels: [], notes: [5] });
    const made = checkBox(bad, few, []);
    made.lines.forEach(l => { expect(l.values.every(v => typeof v === 'number')).toBe(true); expect(l.color).toMatch(/^#[0-9a-f]{6,8}$/i); });
    made.events.forEach(e => { expect(e.at.every(k => Number.isInteger(k) && k >= 0 && k < 3)).toBe(true); expect(['buy', 'sell', 'close-buy', 'close-sell', null]).toContain(e.side); });
    expect(made.trades).toHaveLength(0);
    expect(typeof made.title).toBe('string');
    expect(({} as { polluted?: number }).polluted).toBeUndefined();
  });
});

describe('other code over the old', () => {
  const pine = '//@version=5\nindicator("x")\nplot(ta.sma(close, 20))';
  it('is told from a change in it', () => {
    expect(isReplaced(pine, 'import pandas as pd\ndf["a"] = df.Close.rolling(20).mean()')).toBe(true);
    expect(isReplaced(pine, pine.replace('20', '50'))).toBe(false);
    expect(isReplaced(pine, `${pine}\nplot(close)`)).toBe(false);
    expect(isReplaced('', pine)).toBe(false);
    expect(isReplaced('x = 1', 'x = 12')).toBe(false);
  });
});

describe('settings', () => {
  it('finds them in Python and JavaScript, and puts the chosen ones in', () => {
    const python = settingsIn('python', 'import pandas as pd\nLENGTH = 20\nMULT = 2.5\nx = LENGTH * 2\n', { LENGTH: 50 });
    expect(python.inputs.map(i => [i.id, i.value])).toEqual([['LENGTH', 20], ['MULT', 2.5]]);
    expect(python.text).toContain('LENGTH = 50');
    expect(settingsIn('javascript', 'const LENGTH = 14;\nconst fast = ta.sma(close, LENGTH);', {}).inputs.map(i => i.id)).toEqual(['LENGTH']);
  });
  it('changes the lines of other languages', () => {
    const text = '//@version=5\nindicator("x")\nn = input.int(5, "Length")\nplot(ta.sma(close, n), "a")';
    const [input] = run('pine', text).inputs;
    expect(input).toMatchObject({ title: 'Length', value: 5, kind: 'int' });
    same(line(run('pine', text, candles, { [input.id]: 20 }), 'a'), line(run('pine', text.replace('5, "', '20, "')), 'a'));
  });
});

describe('in the app', () => {
  it('survives a line number that does not exist, and brackets without end', () => {
    const mq4 = samples.find(s => s.name === 'halftrend.mq4')!;
    const odd = mq4.text.replace(/(OnInit\s*\([^)]*\)\s*\{|int\s+init\s*\([^)]*\)\s*\{)/, '$1 SetIndexLabel(-1, "x"); SetIndexArrow(1000000000, 3);');
    expect(odd).not.toBe(mq4.text);
    expect(run('mql4', odd).lines.length).toBe(run('mql4', mq4.text).lines.length);
    expect(() => run('pine', `//@version=5\nindicator("x")\nplot(${'('.repeat(20_000)}close${')'.repeat(20_000)})`)).toThrow('calls itself too many times');
  });
  const utBot = SAMPLES['./samples/utbot.pine'];
  it('becomes an indicator whose arrows are the signals, also after saving', async () => {
    const source = { language: 'pine' as LanguageId, text: utBot, inputs: {} };
    const result = await runCode(source, candles, ENV);
    const recipe = recipeOfCode(source, result, candles);
    const [saved] = cleanRecipes(JSON.parse(JSON.stringify([recipe])));
    expect(saved.signals).toEqual(recipe.signals);
    const drawing = await calculateRecipe(saved, candles, 3600, { marketId: 'btcusd', symbol: 'BTC/USD' }, loadIndicator as never);
    const buys = result.events.find(e => e.side === 'buy')!.at;
    expect(buys.length).toBeGreaterThan(5);
    expect(drawing.buys.filter(i => i < candles.length - 1)).toEqual(buys.filter(i => i < candles.length - 1));
  });
  it('drops saved code that is not code', () => {
    const recipe = { id: 'x', name: 'x', parts: [{ key: 'a', indicator: 'code-1', inputs: {}, code: { language: 'cobol', text: 5 } }], mixes: [], bands: [], signals: { buy: [], sell: [] } };
    expect(cleanRecipes([recipe]).flatMap(r => r.parts).filter(p => p.code)).toHaveLength(0);
  });
  it('knows a signal of the newest candle before the next one opens', async () => {
    const text = '//@version=5\nstrategy("x")\nif ta.crossover(close, ta.sma(close, 10))\n    strategy.entry("L", strategy.long)';
    const closes = candles.map(c => c.close);
    const mean = (i: number) => closes.slice(i - 9, i + 1).reduce((a, b) => a + b, 0) / 10;
    const at = closes.findIndex((_, i) => i >= 10 && closes[i] > mean(i) && closes[i - 1] <= mean(i - 1));
    const closed = await runClosed({ language: 'pine', text, inputs: {} }, candles.slice(0, at + 1), ENV);
    expect(eventsIn(closed, candles).find(e => e.side === 'buy')!.at).toContain(at);
  });
  it('says so when code changes its past', async () => {
    const zigzag = '#property indicator_chart_window\n#property indicator_buffers 1\ndouble b[];\nint init(){SetIndexBuffer(0,b);return 0;}\nint start(){for(int i=Bars-1;i>=0;i--) b[i]=High[iHighest(NULL,0,MODE_HIGH,11,MathMax(0,i-5))];return 0;}';
    expect((await checkCode({ language: 'mql4', text: zigzag, inputs: {} }, candles, ENV)).repaints).toBe(true);
    expect((await checkCode({ language: 'mql4', text: SAMPLES['./samples/halftrend.mq4'], inputs: {} }, candles, ENV)).repaints).toBeFalsy();
  });
});

describe('the code’s own trades', () => {
  const trade = (change: Partial<CodeTrade>): CodeTrade => ({ isLong: true, entryAt: 20, entry: 100, exitAt: 25, exit: 110, why: 'target', isAtOpen: false, stop: 95, stops: [], target: 110, size: 1, entrySize: 1, ...change }) as CodeTrade;
  const flat: Candle[] = Array.from({ length: 60 }, (_, i) => ({ time: i * 3600, open: 100, high: 101, low: 99, close: 100, volume: 1 }));
  const test = (trades: CodeTrade[], change = {}) => resultOfTrades({ ...DEFAULT_SETUP, balance: 10_000, riskPct: 1, costPct: 0, side: 'both', ...change }, flat, trades, 0, 3600);
  it('are measured by the stop the code set', () => {
    expect(test([trade({})]).trades[0].r).toBeCloseTo(2);
    expect(test([trade({ exit: 95, why: 'stop' })]).endBalance).toBeCloseTo(9900);
    expect(test([trade({ isLong: false, stop: 105, exit: 90 })]).trades[0].r).toBeCloseTo(2);
  });
  it('are measured by two usual candles without a stop', () => { expect(test([trade({ stop: null, exit: 104 })]).trades[0].r).toBeCloseTo(1); });
  it('pay the fees', () => { expect(test([trade({})], { costPct: 0.05 }).trades[0].r).toBeCloseTo(2 - (0.0005 * 210) / 5); });
  it('that close in steps count as one', () => {
    const { trades } = test([trade({ size: 0.5, exit: 105 }), trade({ size: 0.5, exit: 110, exitAt: 30 })]);
    expect(trades).toHaveLength(1);
    expect(trades[0].r).toBeCloseTo(1.5);
  });
  it('fill at the next open, and the stop at its price', () => {
    const at = 20;
    const own = flat.map((c, i) => (i === at + 2 ? { ...c, open: 99, low: 90, close: 92 } : c));
    const { trades: [made] } = run('pine', `//@version=5\nstrategy("x")\nif bar_index == ${at}\n    strategy.entry("L", strategy.long)\n    strategy.exit("X", "L", stop=95, limit=120)`, own);
    expect(made).toMatchObject({ entryAt: at + 1, entry: 100, exitAt: at + 2, exit: 95, why: 'stop' });
  });
});
