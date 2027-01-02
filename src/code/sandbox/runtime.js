/*
 * Runs JavaScript of the user inside a closed box: a worker in a page of its own, without storage, network or any way
 * to the app. It gets candles and gives back plain numbers. It is loaded as text and never runs in the app itself.
 */
function runUserScript(data, code) {
  'use strict';
  const { time, open, high, low, close, volume } = data;
  const count = close.length;
  const candles = time.map((t, i) => ({ time: t, date: new Date(t * 1000), timestamp: t * 1000, open: open[i], high: high[i], low: low[i], close: close[i], volume: volume[i], index: i }));
  const made = { title: '', isOverlay: null, lines: [], levels: [], events: new Map(), notes: new Set() };
  const num = v => (typeof v === 'number' ? v : v === null || v === undefined || v === '' ? NaN : typeof v === 'boolean' ? (v ? 1 : 0) : Number(v));
  const list = v => Array.isArray(v) || ArrayBuffer.isView(v);
  /** Puts a list that is shorter than the candles at their end, as most libraries mean it */
  const fit = values => { const v = Array.from(values); return v.length >= count ? v.slice(v.length - count) : [...new Array(count - v.length).fill(undefined), ...v]; };
  const SIDES = { buy: 'buy', long: 'buy', enterlong: 'buy', longentry: 'buy', bull: 'buy', bullish: 'buy', up: 'buy', sell: 'sell', short: 'sell', entershort: 'sell', shortentry: 'sell', bear: 'sell', bearish: 'sell', down: 'sell', exitlong: 'close-buy', closelong: 'close-buy', longexit: 'close-buy', closebuy: 'close-buy', exitshort: 'close-sell', closeshort: 'close-sell', shortexit: 'close-sell', closesell: 'close-sell', cover: 'close-sell' };
  const sideOf = word => SIDES[String(word).toLowerCase().replace(/[^a-z]/g, '').replace(/signals?$/, '')] ?? null;
  const mark = (title, side, at) => { const e = made.events.get(title) ?? { title, side, at: new Set() }; if (at >= 0 && at < count) e.at.add(at); made.events.set(title, e); };
  const look = o => (typeof o === 'string' ? { color: o } : o && typeof o === 'object' ? o : {});
  let at = count - 1;

  const plot = (values, title, options, more) => {
    if (title && typeof title === 'object') [title, options] = [title.title ?? title.name, title];
    const { color, style, overlay, width } = { ...look(options), ...look(more) };
    const name = String(title ?? `Line ${made.lines.length + 1}`);
    // plot(one number) on each candle, or a whole list at once
    if (!list(values)) { let line = made.lines.find(l => l.title === name && l.isStep); if (!line) { line = { title: name, color, style, width, overlay, values: new Array(count).fill(NaN), isStep: true }; made.lines.push(line); } line.values[at] = num(values); return; }
    made.lines.push({ title: name, color, style, width, overlay, values: fit(values).map(num) });
  };
  const signal = (side, where, title) => { const s = sideOf(side) ?? null; const name = typeof where === 'string' ? where : title ?? String(side)[0].toUpperCase() + String(side).slice(1); if (list(where)) where.forEach((v, i) => { if (v === true || v === 1) mark(name, s, i); }); else mark(name, s, typeof where === 'number' ? where : where && typeof where === 'object' && typeof where.index === 'number' ? where.index : at); };
  const order = side => (where, title) => signal(side, where, title);

  // --- Sums ------------------------------------------------------------------

  const nan = () => new Array(count).fill(NaN);
  const over = (src, n, read) => { const v = Array.from(src, num); let bad = 0; return v.map((x, i) => { if (x !== x) bad = i + 1; return i + 1 - bad >= n ? read(v, i) : NaN; }); };
  const mean = (v, i, n) => { let s = 0; for (let k = i - n + 1; k <= i; k++) s += v[k]; return s / n; };
  const smooth = (src, n, k) => { let prev = NaN; let sum = 0; let seen = 0; return Array.from(src, x => { x = num(x); if (x !== x) return prev === prev ? prev : NaN; if (prev !== prev) { sum += x; if (++seen < n) return NaN; prev = sum / n; return prev; } prev += k * (x - prev); return prev; }); };
  const dev = (v, i, n) => { const m = mean(v, i, n); let s = 0; for (let k = i - n + 1; k <= i; k++) s += (v[k] - m) ** 2; return Math.sqrt(s / n); };
  const ta = {
    sma: (src, n) => over(src, n, (v, i) => mean(v, i, n)), ema: (src, n) => smooth(src, n, 2 / (n + 1)), rma: (src, n) => smooth(src, n, 1 / n), wma: (src, n) => over(src, n, (v, i) => { let s = 0; for (let k = 0; k < n; k++) s += v[i - k] * (n - k); return s / ((n * (n + 1)) / 2); }),
    highest: (src, n) => over(src, n, (v, i) => { let b = -Infinity; for (let k = i - n + 1; k <= i; k++) if (v[k] > b) b = v[k]; return b; }), lowest: (src, n) => over(src, n, (v, i) => { let b = Infinity; for (let k = i - n + 1; k <= i; k++) if (v[k] < b) b = v[k]; return b; }), stdev: (src, n) => over(src, n, (v, i) => dev(v, i, n)), sum: (src, n) => over(src, n, (v, i) => mean(v, i, n) * n),
    change: (src, n = 1) => Array.from(src, (x, i) => x - (src[i - n] ?? NaN)), roc: (src, n) => Array.from(src, (x, i) => (100 * (x - (src[i - n] ?? NaN))) / (src[i - n] ?? NaN)),
    tr: () => close.map((_, i) => (i ? Math.max(high[i] - low[i], Math.abs(high[i] - close[i - 1]), Math.abs(low[i] - close[i - 1])) : high[i] - low[i])), atr: (n = 14) => ta.rma(ta.tr(), n),
    rsi: (src, n = 14) => { const d = ta.change(src); const [u, l] = [ta.rma(d.map(x => Math.max(x, 0) + (x !== x ? NaN : 0)), n), ta.rma(d.map(x => Math.max(-x, 0) + (x !== x ? NaN : 0)), n)]; return u.map((x, i) => (l[i] === 0 ? 100 : 100 - 100 / (1 + x / l[i]))); },
    macd: (src, a = 12, b = 26, c = 9) => { const [x, y] = [ta.ema(src, a), ta.ema(src, b)]; const macd = x.map((v, i) => v - y[i]); const signal_ = ta.ema(macd, c); return { macd, signal: signal_, histogram: macd.map((v, i) => v - signal_[i]) }; },
    bollinger: (src, n = 20, k = 2) => { const [middle, d] = [ta.sma(src, n), ta.stdev(src, n)]; return { upper: middle.map((m, i) => m + k * d[i]), middle, lower: middle.map((m, i) => m - k * d[i]) }; },
    stoch: (n = 14, k = 3, d = 3) => { const [h, l] = [ta.highest(high, n), ta.lowest(low, n)]; const raw = close.map((c, i) => (100 * (c - l[i])) / (h[i] - l[i])); const K = ta.sma(raw, k); return { k: K, d: ta.sma(K, d) }; },
    cci: (n = 20) => { const t = close.map((c, i) => (c + high[i] + low[i]) / 3); return over(t, n, (v, i) => { const m = mean(v, i, n); let s = 0; for (let j = i - n + 1; j <= i; j++) s += Math.abs(v[j] - m); return (v[i] - m) / (0.015 * (s / n)); }); },
    adx: (n = 14) => { const up = high.map((h, i) => { const [a, b] = [h - high[i - 1], low[i - 1] - low[i]]; return a > b && a > 0 ? a : 0; }); const down = low.map((l, i) => { const [a, b] = [high[i] - high[i - 1], low[i - 1] - l]; return b > a && b > 0 ? b : 0; }); const t = ta.atr(n); const [p, m] = [ta.rma(up, n).map((x, i) => (100 * x) / t[i]), ta.rma(down, n).map((x, i) => (100 * x) / t[i])]; return { adx: ta.rma(p.map((x, i) => (100 * Math.abs(x - m[i])) / (x + m[i] || 1)), n), plus: p, minus: m }; },
    obv: () => { let t = 0; return close.map((c, i) => (t += i ? Math.sign(c - close[i - 1]) * volume[i] : 0)); }, vwap: () => { let [a, b, day] = [0, 0, -1]; return close.map((c, i) => { const d = Math.floor(time[i] / 86400); if (d !== day) [a, b, day] = [0, 0, d]; a += ((c + high[i] + low[i]) / 3) * volume[i]; b += volume[i]; return a / b; }); },
    crossover: (a, b) => Array.from(a, (x, i) => { const y = list(b) ? b : null; return i > 0 && x > (y ? y[i] : b) && a[i - 1] <= (y ? y[i - 1] : b); }), crossunder: (a, b) => Array.from(a, (x, i) => { const y = list(b) ? b : null; return i > 0 && x < (y ? y[i] : b) && a[i - 1] >= (y ? y[i - 1] : b); }),
    supertrend: (n = 10, k = 3) => { const t = ta.atr(n); const [line, direction] = [nan(), nan()]; let [u, l, d] = [NaN, NaN, 1]; for (let i = 0; i < count; i++) { const m = (high[i] + low[i]) / 2; const [nu, nl] = [m + k * t[i], m - k * t[i]]; const c = close[i - 1]; const [pu, pl] = [u, l]; u = pu !== pu || nu < pu || c > pu ? nu : pu; l = pl !== pl || nl > pl || c < pl ? nl : pl; d = pu !== pu ? 1 : close[i] > pu ? 1 : close[i] < pl ? -1 : d; line[i] = d > 0 ? l : u; direction[i] = d; } return { line, direction }; },
  };

  // The library “technicalindicators”, whose lists start at the first value that is known
  const known = v => v.filter(x => x === x && x !== undefined);
  const lib = (run, parts) => { const calc = o => run({ ...o, n: o.period }); const f = o => calc(o); f.calculate = calc; void parts; return f; };
  const together = o => { const keys = Object.keys(o); return o[keys[0]].map((_, i) => Object.fromEntries(keys.map(k => [k, o[k][i] === o[k][i] ? o[k][i] : undefined]))).filter(x => x[keys[0]] !== undefined); };
  const onPrices = (o, run) => { const keep = { high: [...high], low: [...low], close: [...close] }; const put = s => { ['high', 'low', 'close'].forEach(k => { ({ high, low, close })[k].splice(0, Infinity, ...s[k]); }); }; if (!o.close || o.close.length === count) return run(); put({ high: o.high ?? o.close, low: o.low ?? o.close, close: o.close }); try { return run(); } finally { put(keep); } };
  const technical = {
    SMA: lib(o => known(ta.sma(o.values, o.n))), EMA: lib(o => known(ta.ema(o.values, o.n))), WMA: lib(o => known(ta.wma(o.values, o.n))), WEMA: lib(o => known(ta.rma(o.values, o.n))), RSI: lib(o => known(ta.rsi(o.values, o.n))), ROC: lib(o => known(ta.roc(o.values, o.n))), SD: lib(o => known(ta.stdev(o.values, o.n))), Highest: lib(o => known(ta.highest(o.values, o.n))), Lowest: lib(o => known(ta.lowest(o.values, o.n))),
    MACD: lib(o => together((({ macd, signal: s, histogram }) => ({ MACD: macd, signal: s, histogram }))(ta.macd(o.values, o.fastPeriod, o.slowPeriod, o.signalPeriod)))), BollingerBands: lib(o => together((({ middle, upper, lower }) => ({ middle, upper, lower }))(ta.bollinger(o.values, o.n, o.stdDev)))), ATR: lib(o => onPrices(o, () => known(ta.atr(o.n)))), CCI: lib(o => onPrices(o, () => known(ta.cci(o.n)))), OBV: lib(o => onPrices(o, () => ta.obv().slice(1))), TrueRange: lib(o => onPrices(o, () => ta.tr().slice(1))),
    Stochastic: lib(o => onPrices(o, () => together(ta.stoch(o.n, 1, o.signalPeriod)))), ADX: lib(o => onPrices(o, () => together((({ adx, plus, minus }) => ({ adx, pdi: plus, mdi: minus }))(ta.adx(o.n))))), WilliamsR: lib(o => onPrices(o, () => { const [h, l] = [ta.highest(high, o.n), ta.lowest(low, o.n)]; return known(close.map((c, i) => (-100 * (h[i] - c)) / (h[i] - l[i]))); })),
    CrossUp: lib(o => ta.crossover(o.lineA, o.lineB)), CrossDown: lib(o => ta.crossunder(o.lineA, o.lineB)),
  };
  Object.keys(technical).forEach(k => { technical[k.toLowerCase()] = technical[k]; });

  // What the indicators of Tradovate and NinjaTrader’s web platform ask for
  const stepper = make => n => { const step = make(n); return step; };
  const tools = {
    SMA: n => { const w = []; const f = x => { f.state = { previous: f.avg }; w.push(x); if (w.length > n) w.shift(); f.avg = w.reduce((a, b) => a + b, 0) / w.length; return f.avg; }; f.avg = () => f.avg; f.reset = () => { w.length = 0; }; return f; },
    EMA: n => { let v = NaN; const f = x => (v = v === v ? v + (2 / (n + 1)) * (x - v) : x); f.reset = () => { v = NaN; }; return f; }, MMA: n => { let v = NaN; const f = x => (v = v === v ? v + (x - v) / n : x); f.reset = () => { v = NaN; }; return f; },
    WMA: n => { const w = []; return x => { w.push(x); if (w.length > n) w.shift(); let [s, t] = [0, 0]; w.forEach((y, i) => { s += y * (i + 1); t += i + 1; }); return s / t; }; }, StdDev: n => { const w = []; return x => { w.push(x); if (w.length > n) w.shift(); const m = w.reduce((a, b) => a + b, 0) / w.length; return Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / w.length); }; },
    MovingHigh: n => { const w = []; const f = x => { w.push(x); if (w.length > n) w.shift(); f.current = Math.max(...w); return f.current; }; f.push = f; return f; }, MovingLow: n => { const w = []; const f = x => { w.push(x); if (w.length > n) w.shift(); f.current = Math.min(...w); return f.current; }; f.push = f; return f; },
    trueRange: (now, was) => (was ? Math.max(now.high(), was.close()) - Math.min(now.low(), was.close()) : now.high() - now.low()), typicalPrice: d => (d.high() + d.low() + d.close()) / 3,
  };
  const pass = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : pass), apply: () => pass });
  const requires = name => {
    const n = String(name).replace(/^\.?\/?(?:tools\/)?/, '');
    if (/^technicalindicators/.test(name)) return technical;
    if (n === 'predef') return { paramSpecs: { period: v => ({ type: 'number', def: v }), number: v => ({ type: 'number', def: v }), bool: v => ({ type: 'bool', def: v }), enum: (_, v) => ({ type: 'enum', def: v }), color: v => ({ type: 'color', def: v }) }, plotters: pass, tags: pass, styles: pass, filters: pass };
    if (['graphics', 'plotting', 'meta', 'WasmPlotting'].includes(n)) return n === 'meta' ? { ParamType: pass, du: pass, px: pass } : pass;
    if (['trueRange', 'typicalPrice'].includes(n)) return tools[n];
    if (tools[n]) return stepper(tools[n]);
    throw new Error(`“${name}” is not available here. You can use ta, and the library technicalindicators.`);
  };

  // --- The code itself ---------------------------------------------------------

  const script = code
    .replace(/^\s*import\s+\*\s+as\s+(\w+)\s+from\s+(['"][^'"]+['"]);?/gm, 'const $1 = require($2);')
    .replace(/^\s*import\s+(\w+)\s*,?\s*(?:\{([^}]*)\})?\s*from\s+(['"][^'"]+['"]);?/gm, (_, d, rest, from) => `const ${d} = require(${from}).default ?? require(${from});${rest ? `const {${rest.replace(/\s+as\s+/g, ':')}} = require(${from});` : ''}`)
    .replace(/^\s*import\s+\{([^}]*)\}\s*from\s+(['"][^'"]+['"]);?/gm, (_, names, from) => `const {${names.replace(/\s+as\s+/g, ':')}} = require(${from});`)
    .replace(/^(\s*)export\s+default\s+/gm, '$1module.exports.default = ').replace(/^(\s*)export\s+(?=(?:async\s+)?function|const|let|var|class)/gm, '$1').replace(/^\s*export\s+\{[^}]*\};?/gm, '');
  const wanted = ['strategy', 'indicator', 'calculate', 'main', 'run', 'compute', 'onBar', 'onCandle', 'onTick', 'next'];
  const found = [...script.matchAll(/^(?:async\s+)?function\s+(\w+)|^(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:function|\([^)]*\)\s*=>|\w+\s*=>)|^class\s+(\w+)/gm)].map(m => m[1] ?? m[2] ?? m[3]);
  const module = { exports: {} };
  const settings = {};
  const names = { candles, bars: candles, data: candles, ohlcv: candles, open, high, low, close, volume, time, ta, plot, hline: (price, title, color) => { made.levels.push({ price: num(price), title: typeof title === 'string' ? title : '', color: typeof color === 'string' ? color : '' }); }, signal, buy: order('buy'), sell: order('sell'), closeBuy: order('closebuy'), closeSell: order('closesell'), exitLong: order('exitlong'), exitShort: order('exitshort'), input: (title, value) => value, indicator: (title, options) => { if (typeof title === 'string') { made.title = title; made.isOverlay = look(options).overlay ?? null; } }, require: requires, module, exports: module.exports, settings };
  // A name that the code makes itself comes first
  const given = Object.keys(names).filter(k => !new RegExp(`(?:^|[;{}\\s])(?:const|let|var|function|class)\\s+(?:\\{[^}=]*\\b${k}\\b[^}=]*\\}|${k}\\b)`, 'm').test(script) && !new RegExp(`^(?:const|let|var)\\s+[^=;\\n]*\\b${k}\\b`, 'm').test(script));
  const body = `${script}\n;return { ${found.map(n => `${JSON.stringify(n)}: typeof ${n} === 'undefined' ? undefined : ${n}`).join(', ')} };`;
  const own = new Function(...given, body)(...given.map(k => names[k]));

  // --- What comes out of it ------------------------------------------------------

  const entry = (key, value, i) => { const side = sideOf(key); if (side && (value === true || value === 1)) { mark(key, side, i); return true; } return side !== null && (value === false || value === 0 || value === null); };
  const isCandle = k => ['time', 'date', 'timestamp', 'open', 'high', 'low', 'close', 'volume', 'index'].includes(k);
  const byWord = (word, i, title) => { const side = sideOf(word); if (side) mark(title ?? String(word)[0].toUpperCase() + String(word).slice(1).toLowerCase(), side, i); return side !== null; };
  const take = (out, name) => {
    if (out === null || out === undefined) return;
    if (list(out)) {
      const first = Array.from(out).find(x => x !== null && x !== undefined && x === x);
      if (first === undefined) return;
      if (typeof first === 'object' && !list(first)) {
        // One thing for each candle, or a list of signals that say where they are
        const isPlaced = out.length < count && ['index', 'i', 'bar', 'time', 'timestamp', 'date'].some(k => k in first) && ['type', 'side', 'signal', 'action', 'direction'].some(k => k in first);
        if (isPlaced) { out.forEach(x => { const t = x.time ?? x.timestamp ?? x.date; const s = t instanceof Date ? t.getTime() / 1000 : t > 1e11 ? t / 1000 : t; const i = x.index ?? x.i ?? x.bar ?? time.indexOf(s); byWord(x.type ?? x.side ?? x.signal ?? x.action ?? x.direction, i); }); return; }
        const rows = fit(out);
        const keys = [...new Set(rows.flatMap(r => (r && typeof r === 'object' ? Object.keys(r) : [])))].filter(k => !isCandle(k));
        keys.forEach(k => take(rows.map(r => r?.[k]), k));
        return;
      }
      const values = fit(out);
      if (typeof first === 'string') { values.forEach((v, i) => { if (v) byWord(v, i); }); return; }
      if (typeof first === 'boolean' || (sideOf(name ?? '') && values.every(v => !v || v === 1))) { const title = name ?? 'Signal'; values.forEach((v, i) => { if (v === true || v === 1) mark(title, sideOf(title), i); }); return; }
      if (/^(?:signals?|positions?|trend|direction)$/i.test(name ?? '') && values.every(v => v === undefined || v !== v || [-1, 0, 1].includes(num(v)))) { const isHeld = !/^signals?$/i.test(name); let was = 0; values.forEach((v, i) => { const x = num(v) || 0; if (x === 1 && (!isHeld || was !== 1)) mark('Buy', 'buy', i); if (x === -1 && (!isHeld || was !== -1)) mark('Sell', 'sell', i); if (isHeld && x === 0 && was) mark(was > 0 ? 'Close buy' : 'Close sell', was > 0 ? 'close-buy' : 'close-sell', i); was = x; }); return; }
      plot(values, name);
      return;
    }
    if (typeof out === 'object') { if (typeof out.name === 'string' && !made.title) made.title = out.name; Object.entries(out).forEach(([k, v]) => { if (list(v) && !isCandle(k)) take(v, k); else if (v && typeof v === 'object' && !list(v) && !(v instanceof Date)) take(v, k); }); }
  };
  const named = v => { const args = (Function.prototype.toString.call(v).match(/^[^(]*\(([^)]*)\)/) ?? Function.prototype.toString.call(v).match(/^(?:async\s*)?(\w+)\s*=>/))?.[1] ?? ''; if (/^\s*\{/.test(args)) return ['allseries']; return args.split(',').map(a => a.trim().replace(/\s*=[\s\S]*$/, '').replace(/^[{[][\s\S]*$/, 'candle').toLowerCase()).filter(Boolean); };
  const feed = (f, self) => {
    const args = named(f);
    const isEach = args.length > 0 && /^(?:candle|bar|tick|row|d|c)$/.test(args[0]);
    const value = (a, i) => (a === 'allseries' ? { candles, time, open, high, low, close, volume, settings } : /^(?:i|idx|index|n)$/.test(a) ? i : /^(?:close|closes|closeprices?|prices?|values?|src|source|series)$/.test(a) ? close : /^(?:open|opens)$/.test(a) ? open : /^(?:high|highs)$/.test(a) ? high : /^(?:low|lows)$/.test(a) ? low : /^(?:volume|volumes)$/.test(a) ? volume : /^(?:settings|params|options|config|inputs)$/.test(a) ? settings : isEach ? (/^(?:history|candles|data|bars)$/.test(a) ? candles.slice(0, i + 1) : candles[i]) : candles);
    const call = i => f.call(self, ...args.flatMap((a, k) => { const v = value(a, i); return k > 0 && v === candles && !/^(?:candles|data|bars|history|ohlcv?|klines)$/.test(a) ? [undefined] : [v]; }));
    if (!isEach) return call(count - 1);
    const rows = [];
    for (at = 0; at < count; at++) { const r = call(at); rows.push(r); }
    at = count - 1;
    return rows;
  };
  const out = module.exports.default ?? module.exports;
  if (out && out.calculator) {
    // An indicator of Tradovate
    made.title = out.description ?? out.name ?? '';
    made.isOverlay = out.areaChoice ? /overlay/i.test(String(out.areaChoice)) : null;
    const props = Object.fromEntries(Object.entries(out.params ?? {}).map(([k, v]) => [k, v && typeof v === 'object' && 'def' in v ? v.def : v]));
    const one = Object.assign(new out.calculator(), { props });
    one.init?.();
    const rows = [];
    const wrap = i => ({ value: () => close[i], open: () => open[i], high: () => high[i], low: () => low[i], close: () => close[i], volume: () => volume[i], index: () => i, timestamp: () => new Date(time[i] * 1000), date: () => new Date(time[i] * 1000), isLast: () => i === count - 1 });
    const history = { prior: () => (at > 0 ? wrap(at - 1) : undefined), back: k => (at - k >= 0 ? wrap(at - k) : undefined), get: k => wrap(k), get data() { return candles.slice(0, at + 1).map((_, i) => wrap(i)); } };
    for (at = 0; at < count; at++) { const r = one.map(wrap(at), at, history); rows.push(typeof r === 'number' ? { value: r } : r ?? {}); }
    const plots = out.plots && typeof out.plots === 'object' ? Object.entries(out.plots) : [['value', { title: out.description ?? 'Value' }]];
    plots.forEach(([k, p]) => plot(rows.map(r => r[k]), p?.title ?? k, { color: out.schemeStyles?.dark?.[k]?.color }));
  } else if (made.lines.length === 0 && made.events.size === 0) {
    const all = Object.entries({ ...own, ...(typeof out === 'function' ? { default: out } : out) }).filter(([, v]) => typeof v === 'function');
    const pick = all.find(([k]) => k === 'default') ?? wanted.map(w => all.find(([k]) => k.toLowerCase().includes(w.toLowerCase()))).find(Boolean) ?? all[all.length - 1];
    if (pick) {
      const [name, f] = pick;
      if (/^class\b/.test(Function.prototype.toString.call(f))) {
        const one = new f(settings);
        ['buy', 'sell', 'closeBuy', 'closeSell', 'exitLong', 'exitShort', 'plot'].forEach(k => { if (!(k in one)) one[k] = names[k]; });
        one.init?.(candles);
        const step = wanted.map(w => one[w]).find(x => typeof x === 'function');
        if (!step) throw new Error(`“${name}” has no function such as onBar(candle) or calculate(candles).`);
        take(feed(step, one), undefined);
      } else take(feed(f, undefined), undefined);
    }
  }
  return { title: made.title, isOverlay: made.isOverlay, lines: made.lines.map(l => ({ title: l.title, color: l.color ?? '', style: l.style ?? '', width: num(l.width) || 1, overlay: l.overlay ?? null, values: l.values })), levels: made.levels, events: [...made.events.values()].map(e => ({ ...e, at: [...e.at].sort((a, b) => a - b) })), trades: [], notes: [...made.notes] };
}
