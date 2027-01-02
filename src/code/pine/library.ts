import { isNewPeriod, TA } from '../series';
import { bare, CodeError, CodeEvent, CodeInput, InputValue, LineStyle, sideOf, unsupported } from '../types';
import { type Engine, type Ev, Made, readFrame } from './engine';
import type { Node } from './parse';
import { clockAt, colorOrNull, COLORS, Draw, faded, isInSession, isNa, isTrue, momentIn, partsOf, rgb, textOf } from './values';

/** What Pine itself offers. Scripts can reach nothing but what is listed here. */

interface Arg { name?: string; read: Ev; node: Node }
interface Place { line?: number; /** What the first value is called in the script */ called: string; nameOf: (node: Node) => string | null }
/** Makes the work of one place in the script. An argument that was not given is undefined. */
type Maker = (e: Engine, args: (Ev | undefined)[], place: Place, given: (Arg | undefined)[], all: Arg[]) => Ev;
interface Builtin { names: string[]; make: Maker }

const library = new Map<string, Builtin>();
const add = (name: string, names: string, make: Maker) => { name.split(' ').forEach(n => library.set(n, { names: names ? names.split(',') : [], make })); };
/** Something that only depends on its arguments */
const plain = (name: string, names: string, work: (...args: any[]) => any) => add(name, names, (_, args) => {
  const [a, b, c] = args;
  if (args.length === 1 && a) return () => work(a());
  if (args.length === 2 && a && b) return () => work(a(), b());
  if (args.length === 3 && a && b && c) return () => work(a(), b(), c());
  return () => work(...args.map(x => x?.()));
});
const many = (name: string, work: (...args: any[]) => any) => add(name, '', (_, __, ___, ____, all) => () => work(...all.map(x => x.read())));

// --- Averages and other analysis ---------------------------------------------

const ta = (name: string, names: string, own = name) => add(`ta.${name}`, names, (e, args) => {
  const work = TA[own](e.p);
  // In other languages than Pine, yes counts as 1 and no as 0, such as in Sum(close > open, 10)
  const conditions = names.split(',').map(n => n === 'condition');
  const [a, b] = args.map((x, k) => (x && !conditions[k] ? () => { const v = x(); return v === true ? 1 : v === false ? 0 : v; } : x));
  const rest = args.map((x, k) => (k === 0 ? a : k === 1 ? b : x));
  let last = args.length;
  while (last > 0 && !args[last - 1]) last--;
  if (last === 1) return () => work(a!());
  if (last === 2 && a && b) return () => work(a(), b());
  const used = rest.slice(0, last);
  return () => work(...used.map(x => x?.()));
});
['sma', 'ema', 'rma', 'wma', 'vwma', 'hma', 'dev', 'median', 'mode', 'range', 'percentrank', 'cog', 'highest', 'lowest', 'highestbars', 'lowestbars', 'rising', 'falling', 'change', 'mom', 'roc', 'rsi', 'cci'].forEach(n => ta(n, 'source,length'));
ta('swma', 'source'); ta('cum', 'source'); ta('max', 'source'); ta('min', 'source');
ta('alma', 'series,length,offset,sigma,floor'); ta('linreg', 'source,length,offset'); ta('variance', 'source,length,biased'); ta('stdev', 'source,length,biased');
ta('percentile_linear_interpolation', 'source,length,percentage'); ta('percentile_nearest_rank', 'source,length,percentage');
ta('macd', 'source,fastlen,slowlen,siglen'); ta('tr', 'handle_na'); ta('atr', 'length'); ta('stoch', 'source,high,low,length'); ta('mfi', 'series,length'); ta('cmo', 'series,length');
ta('tsi', 'source,short_length,long_length'); ta('wpr', 'length'); ta('correlation', 'source1,source2,length'); ta('bb', 'series,length,mult'); ta('bbw', 'series,length,mult');
ta('kc', 'series,length,mult,useTrueRange'); ta('kcw', 'series,length,mult,useTrueRange'); ta('dmi', 'diLength,adxSmoothing'); ta('supertrend', 'factor,atrPeriod'); ta('sar', 'start,inc,max');
ta('cross', 'source1,source2'); ta('crossover', 'source1,source2'); ta('crossunder', 'source1,source2'); ta('barssince', 'condition'); ta('valuewhen', 'condition,source,occurrence');
ta('pivothigh', 'source,leftbars,rightbars'); ta('pivotlow', 'source,leftbars,rightbars'); ta('vwap', 'source,anchor,stdev_mult');
add('ta.pivot_point_levels', 'type,anchor,developing', () => { throw unsupported('“ta.pivot_point_levels” is not something this app can run yet.'); });

// --- Numbers ------------------------------------------------------------------

(['abs', 'acos', 'asin', 'atan', 'cos', 'exp', 'log', 'log10', 'sin', 'sqrt', 'tan', 'floor', 'ceil'] as const).forEach(n => plain(`math.${n}`, 'number', x => (isNa(x) ? NaN : Math[n](x))));
plain('math.pow', 'base,exponent', (a, b) => a ** b);
plain('math.sign', 'number', x => Math.sign(x));
plain('math.round', 'number,precision', (x, digits) => { if (isNa(x)) return NaN; const k = 10 ** (digits || 0); return (Math.sign(x) * Math.round(Math.abs(x) * k + 1e-9)) / k; });
plain('math.todegrees', 'radians', x => (x * 180) / Math.PI);
plain('math.toradians', 'degrees', x => (x * Math.PI) / 180);
add('math.round_to_mintick', 'number', (e, [x]) => () => Number((Math.round(x!() / e.tick) * e.tick).toFixed(e.run.env.digits)));
add('math.sum', 'source,length', (e, [a, b]) => { const work = TA.sum(e.p); return () => { const v = a!(); return work(v === true ? 1 : v === false ? 0 : v, b!()); }; });
many('math.max', (...all) => (all.some(isNa) ? NaN : Math.max(...all)));
many('math.min', (...all) => (all.some(isNa) ? NaN : Math.min(...all)));
many('math.avg', (...all) => all.reduce((a, b) => a + b, 0) / all.length);
// The same numbers each time, so that a test can be repeated
add('math.random', 'min,max,seed', (_, [min, max]) => { let s = 42; return () => { s = (s * 16807) % 2147483647; const [a, b] = [min?.() ?? 0, max?.() ?? 1]; return a + (s / 2147483647) * (b - a); }; });
plain('nz', 'source,replacement', (x, other) => (isNa(x) ? other ?? 0 : x));
plain('na', 'x', x => isNa(x));
add('fixnan', 'source', (_, [x]) => { let last: any = NaN; return () => { const v = x!(); if (!isNa(v)) last = v; return last; }; });
plain('int', 'x', x => (isNa(x) ? NaN : Math.trunc(Number(x))));
plain('float', 'x', x => (isNa(x) ? NaN : Number(x)));
plain('bool', 'x', x => isTrue(x));
['string', 'color', 'label', 'line', 'box', 'table', 'linefill', 'polyline'].forEach(n => plain(n, 'x', x => x));
plain('iff', 'condition,then,_else', (c, a, b) => (isTrue(c) ? a : b));
add('offset', 'source,offset', (e, [x, n]) => { const seen: any[] = []; return () => { seen[e.at] = x!(); return seen[e.at - n!()] ?? NaN; }; });

// --- Text ---------------------------------------------------------------------

add('str.tostring', 'value,format', (e, [v, f]) => () => textOf(v!(), f?.(), e));
plain('str.tonumber', 'string', x => { const n = parseFloat(x); return /^\s*[-+]?[\d.]+(e[-+]?\d+)?\s*$/i.test(String(x)) ? n : NaN; });
plain('str.length', 'string', s => String(s).length);
plain('str.contains', 'source,str', (s, x) => String(s).includes(x));
plain('str.startswith', 'source,str', (s, x) => String(s).startsWith(x));
plain('str.endswith', 'source,str', (s, x) => String(s).endsWith(x));
plain('str.pos', 'source,str', (s, x) => { const i = String(s).indexOf(x); return i < 0 ? NaN : i; });
plain('str.substring', 'source,begin_pos,end_pos', (s, a, b) => String(s).slice(a, b));
plain('str.upper', 'source', s => String(s).toUpperCase());
plain('str.lower', 'source', s => String(s).toLowerCase());
plain('str.trim', 'source', s => String(s).trim());
plain('str.repeat', 'source,repeat,separator', (s, n, sep = '') => Array(Math.min(4096, Math.max(0, n))).fill(s).join(sep));
plain('str.split', 'string,separator', (s, sep) => String(s).split(sep));
plain('str.replace', 'source,target,replacement,occurrence', (s, a, b, n = 0) => { let i = -1; for (let k = 0; k <= n; k++) { i = String(s).indexOf(a, i + 1); if (i < 0) return s; } return s.slice(0, i) + b + s.slice(i + a.length); });
plain('str.replace_all', 'source,target,replacement', (s, a, b) => String(s).split(a).join(b));
add('str.format', '', (e, _, __, ___, all) => () => {
  const [pattern, ...rest] = all.map(a => a.read());
  return String(pattern).replace(/\{(\d+)(?:,\s*(\w+)(?:,\s*([^}]*))?)?\}/g, (_m, i, kind, style) => {
    const v = rest[Number(i)];
    if (kind === 'date' || kind === 'time') return dateText(v, style || (kind === 'date' ? 'yyyy-MM-dd' : 'HH:mm'), 'UTC');
    return typeof v === 'number' ? textOf(v, style ? (style === 'integer' ? '#' : style === 'percent' ? '#%' : style === 'currency' ? '$#,##0.00' : style) : '#.###', e) : textOf(v, undefined, e);
  });
});
const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dateText = (ms: number, format: string, zone: string) => {
  if (isNa(ms)) return 'NaN';
  const d = clockAt(zone, ms);
  return format.replace(/yyyy|yy|MMMM|MMM|MM|M|dd|d|EEEE|EEE|E|HH|H|hh|h|mm|ss|a|'[^']*'/g, m => ({
    yyyy: String(d.getUTCFullYear()), yy: String(d.getUTCFullYear()).slice(2), MMMM: MONTHS[d.getUTCMonth()], MMM: MONTHS[d.getUTCMonth()].slice(0, 3), MM: pad(d.getUTCMonth() + 1), M: String(d.getUTCMonth() + 1),
    dd: pad(d.getUTCDate()), d: String(d.getUTCDate()), EEEE: DAYS[d.getUTCDay()], EEE: DAYS[d.getUTCDay()].slice(0, 3), E: DAYS[d.getUTCDay()].slice(0, 3), HH: pad(d.getUTCHours()), H: String(d.getUTCHours()),
    hh: pad(d.getUTCHours() % 12 || 12), h: String(d.getUTCHours() % 12 || 12), mm: pad(d.getUTCMinutes()), ss: pad(d.getUTCSeconds()), a: d.getUTCHours() < 12 ? 'AM' : 'PM',
  } as Record<string, string>)[m] ?? m.replace(/'/g, ''));
};
plain('str.format_time', 'time,format,timezone', (t, f = "yyyy-MM-dd'T'HH:mm:ss", zone = 'UTC') => dateText(t, f, zone));

// --- Colours ------------------------------------------------------------------

plain('color.new', 'color,transp', (c, t) => faded(c, t));
plain('color.rgb', 'red,green,blue,transp', (r, g, b, t) => rgb(r, g, b, t ?? 0));
plain('color.r', 'color', c => partsOf(c)[0]); plain('color.g', 'color', c => partsOf(c)[1]); plain('color.b', 'color', c => partsOf(c)[2]); plain('color.t', 'color', c => partsOf(c)[3]);
plain('color.from_gradient', 'value,bottom_value,top_value,bottom_color,top_color', (v, lo, hi, a, b) => {
  const share = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  const [x, y] = [partsOf(a), partsOf(b)];
  const [r, g, bl, t] = x.map((n, i) => n + (y[i] - n) * share);
  return rgb(r, g, bl, t);
});

// --- Lists --------------------------------------------------------------------

const list = (name: string, names: string, work: (...args: any[]) => any) => add(`array.${name}`, names ? `id,${names}` : 'id', (e, args, place) => () => {
  const all = args.map(x => x?.());
  if (!Array.isArray(all[0])) e.fail(`“array.${name}” was asked of a list that is empty (na).`, place.line);
  return work(...all);
});
const numbers = (a: any[]) => a.filter(x => !isNa(x));
const meanOf = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const varianceOf = (a: number[], isBiased = true) => { const m = meanOf(a); return a.reduce((s, x) => s + (x - m) ** 2, 0) / (isBiased ? a.length : a.length - 1); };
const MOST_ITEMS = 100_000;
['new', 'new_float', 'new_int', 'new_bool', 'new_string', 'new_color', 'new_label', 'new_line', 'new_box', 'new_table', 'new_linefill'].forEach(n => plain(`array.${n}`, 'size,initial_value', (size = 0, v = n === 'new_bool' ? false : NaN) => {
  if (size > MOST_ITEMS) throw new CodeError('A list is longer than 100,000 items, which Pine does not allow either.', 'failed');
  return Array(size).fill(v);
}));
many('array.from', (...all) => all);
const placeIn = (a: any[], i: number) => {
  const at = i < 0 ? a.length + i : i;
  if (!(at >= 0 && at < a.length)) throw new CodeError(`The code asks for item ${i} of a list of ${a.length}.`, 'failed');
  return Math.floor(at);
};
list('get', 'index', (a, i) => a[placeIn(a, i)]);
list('set', 'index,value', (a, i, v) => { a[placeIn(a, i)] = v; });
list('push', 'value', (a, v) => { if (a.length >= MOST_ITEMS) throw new CodeError('A list is longer than 100,000 items, which Pine does not allow either.', 'failed'); a.push(v); });
list('unshift', 'value', (a, v) => { a.unshift(v); });
list('pop', '', a => (a.length ? a.pop() : placeIn(a, 0)));
list('shift', '', a => (a.length ? a.shift() : placeIn(a, 0)));
list('insert', 'index,value', (a, i, v) => { a.splice(i, 0, v); });
list('remove', 'index', (a, i) => a.splice(placeIn(a, i), 1)[0]);
list('clear', '', a => { a.length = 0; });
list('size', '', a => a.length);
list('first', '', a => a[placeIn(a, 0)]);
list('last', '', a => a[placeIn(a, -1)]);
list('copy', '', a => [...a]);
list('concat', 'id2', (a, b) => { a.push(...b); return a; });
list('slice', 'index_from,index_to', (a, i, j) => a.slice(i, j));
list('reverse', '', a => { a.reverse(); });
list('fill', 'value,index_from,index_to', (a, v, i = 0, j) => { a.fill(v, i, isNa(j) ? a.length : j); });
list('includes', 'value', (a, v) => a.includes(v));
list('indexof', 'value', (a, v) => a.indexOf(v));
list('lastindexof', 'value', (a, v) => a.lastIndexOf(v));
list('join', 'separator', (a, s = '') => a.join(s));
list('sum', '', a => numbers(a).reduce((s, x) => s + x, 0));
list('avg', '', a => meanOf(numbers(a)));
list('max', 'nth', (a, n = 0) => numbers(a).sort((x, y) => y - x)[n] ?? NaN);
list('min', 'nth', (a, n = 0) => numbers(a).sort((x, y) => x - y)[n] ?? NaN);
list('range', '', a => Math.max(...numbers(a)) - Math.min(...numbers(a)));
list('median', '', a => { const s = numbers(a).sort((x, y) => x - y); const m = s.length >> 1; return s.length === 0 ? NaN : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; });
list('mode', '', a => { const c = new Map<number, number>(); numbers(a).sort((x, y) => x - y).forEach(x => c.set(x, (c.get(x) ?? 0) + 1)); return [...c].reduce((b, x) => (x[1] > b[1] ? x : b), [NaN, 0])[0]; });
list('variance', 'biased', (a, b = true) => varianceOf(numbers(a), b));
list('stdev', 'biased', (a, b = true) => Math.sqrt(varianceOf(numbers(a), b)));
list('covariance', 'id2,biased', (a, b, isBiased = true) => { const [x, y] = [meanOf(a), meanOf(b)]; return a.reduce((s: number, v: number, i: number) => s + (v - x) * (b[i] - y), 0) / (isBiased ? a.length : a.length - 1); });
list('standardize', '', a => { const [m, d] = [meanOf(a), Math.sqrt(varianceOf(a))]; return a.map((x: number) => (d === 0 ? 1 : (x - m) / d)); });
list('abs', '', a => a.map((x: number) => Math.abs(x)));
list('some', '', a => a.some(isTrue));
list('every', '', a => a.every(isTrue));
list('sort', 'order', (a, order) => { a.sort((x: any, y: any) => (x < y ? -1 : x > y ? 1 : 0)); if (order === 'order.descending') a.reverse(); });
list('sort_indices', 'order', (a, order) => { const s = a.map((_: any, i: number) => i).sort((i: number, j: number) => a[i] - a[j]); return order === 'order.descending' ? s.reverse() : s; });
list('binary_search', 'val', (a, v) => a.indexOf(v));
list('binary_search_leftmost', 'val', (a, v) => { const i = a.indexOf(v); return i >= 0 ? i : a.filter((x: number) => x < v).length - 1; });
list('binary_search_rightmost', 'val', (a, v) => { const i = a.lastIndexOf(v); return i >= 0 ? i : a.filter((x: number) => x < v).length; });
list('percentrank', 'index', (a, i) => (a.filter((x: number, j: number) => j !== i && x <= a[i]).length * 100) / (a.length - 1));
list('percentile_linear_interpolation', 'percentage', (a, q) => { const s = numbers(a).sort((x, y) => x - y); const pos = (q / 100) * s.length - 0.5; if (pos <= 0) return s[0] ?? NaN; if (pos >= s.length - 1) return s[s.length - 1]; const lo = Math.floor(pos); return s[lo] + (pos - lo) * (s[lo + 1] - s[lo]); });
list('percentile_nearest_rank', 'percentage', (a, q) => { const s = numbers(a).sort((x, y) => x - y); return s[Math.min(s.length, Math.max(1, Math.ceil((q / 100) * s.length))) - 1] ?? NaN; });

const pairs = (name: string, names: string, work: (...args: any[]) => any) => plain(`map.${name}`, names ? `id,${names}` : 'id', work);
plain('map.new', '', () => new Map());
pairs('put', 'key,value', (m, k, v) => { const before = m.get(k); m.set(k, v); return before ?? NaN; });
pairs('get', 'key', (m, k) => m.get(k) ?? NaN);
pairs('contains', 'key', (m, k) => m.has(k));
pairs('remove', 'key', (m, k) => { const v = m.get(k); m.delete(k); return v ?? NaN; });
pairs('size', '', m => m.size);
pairs('keys', '', m => [...m.keys()]);
pairs('values', '', m => [...m.values()]);
pairs('clear', '', m => m.clear());
pairs('copy', '', m => new Map(m));
pairs('put_all', 'id2', (m, o) => o.forEach((v: any, k: any) => m.set(k, v)));

class Grid { constructor(public rows: any[][]) {} }
const grid = (name: string, names: string, work: (...args: any[]) => any) => plain(`matrix.${name}`, names ? `id,${names}` : 'id', work);
plain('matrix.new', 'rows,columns,initial_value', (r = 0, c = 0, v = NaN) => { if (r * c > MOST_ITEMS) throw new CodeError('A matrix is too big.', 'failed'); return new Grid(Array.from({ length: r }, () => Array(c).fill(v))); });
grid('get', 'row,column', (m, r, c) => m.rows[r]?.[c] ?? NaN);
grid('set', 'row,column,value', (m, r, c, v) => { if (!m.rows[r] || c >= m.rows[r].length) throw new CodeError('The code asks for a place outside a matrix.', 'failed'); m.rows[r][c] = v; });
grid('rows', '', m => m.rows.length);
grid('columns', '', m => m.rows[0]?.length ?? 0);
grid('elements_count', '', m => m.rows.length * (m.rows[0]?.length ?? 0));
grid('row', 'row', (m, r) => [...m.rows[r]]);
grid('col', 'column', (m, c) => m.rows.map((r: any[]) => r[c]));
grid('add_row', 'row,array_id', (m, r, a) => { m.rows.splice(r ?? m.rows.length, 0, a ? [...a] : Array(m.rows[0]?.length ?? 0).fill(NaN)); });
grid('add_col', 'column,array_id', (m, c, a) => { if (m.rows.length === 0 && a) m.rows = a.map(() => []); m.rows.forEach((r: any[], i: number) => r.splice(c ?? r.length, 0, a ? a[i] : NaN)); });
grid('remove_row', 'row', (m, r) => m.rows.splice(r ?? m.rows.length - 1, 1)[0]);
grid('remove_col', 'column', (m, c) => m.rows.map((r: any[]) => r.splice(c ?? r.length - 1, 1)[0]));
grid('fill', 'value', (m, v) => { m.rows.forEach((r: any[]) => r.fill(v)); });
grid('copy', '', m => new Grid(m.rows.map((r: any[]) => [...r])));
grid('transpose', '', m => new Grid((m.rows[0] ?? []).map((_: any, c: number) => m.rows.map((r: any[]) => r[c]))));
grid('sum', '', m => m.rows.flat().reduce((a: number, b: number) => a + b, 0));
grid('avg', '', m => meanOf(m.rows.flat()));
grid('max', '', m => Math.max(...m.rows.flat()));
grid('min', '', m => Math.min(...m.rows.flat()));
grid('mult', 'id2', (m, o) => (o instanceof Grid ? new Grid(m.rows.map((r: number[]) => o.rows[0].map((_, c) => r.reduce((s, v, k) => s + v * o.rows[k][c], 0))))
  : Array.isArray(o) ? m.rows.map((r: number[]) => r.reduce((s, v, k) => s + v * o[k], 0)) : new Grid(m.rows.map((r: number[]) => r.map(v => v * o)))));

// --- Time ---------------------------------------------------------------------

const clockPart = (read: (d: Date) => number): Maker => (e, [t, zone]) => () => { const ms = t ? t() : e.p.time[e.at] * 1000; return isNa(ms) ? NaN : read(clockAt(zone?.() ?? 'UTC', ms)); };
const weekOf = (d: Date) => { const day = new Date(d); day.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); return Math.ceil(((day.getTime() - Date.UTC(day.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7); };
const CLOCK: Record<string, (d: Date) => number> = {
  year: d => d.getUTCFullYear(), month: d => d.getUTCMonth() + 1, dayofmonth: d => d.getUTCDate(), dayofweek: d => d.getUTCDay() + 1, hour: d => d.getUTCHours(), minute: d => d.getUTCMinutes(), second: d => d.getUTCSeconds(), weekofyear: weekOf,
};
Object.entries(CLOCK).forEach(([name, read]) => add(name, 'time,timezone', clockPart(read)));
add('timestamp', '', (_, __, ___, ____, all) => () => {
  const v = all.map(a => a.read());
  if (v.length === 1) { const ms = Date.parse(String(v[0]).replace(/^(\d{1,2} \w{3} \d{4})(?: (\d{2}:\d{2}))?(?: ?([+-]\d{4}))?$/, (_m, d, t, z) => `${d} ${t ?? '00:00'} ${z ?? '+0000'}`).replace(/^(\d{4}-\d{2}-\d{2})$/, '$1T00:00:00Z').replace(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/, '$1T$2Z')); return ms; }
  const zone = typeof v[0] === 'string' ? v.shift() : 'UTC';
  const named = Object.fromEntries(all.filter(a => a.name).map(a => [a.name, a.read()]));
  return momentIn(zone, v[0] ?? named.year, v[1] ?? named.month, v[2] ?? named.day, v[3] ?? 0, v[4] ?? 0, v[5] ?? 0);
});
const frameStart = (e: Engine, text: string, line?: number) => {
  const t = e.p.time[e.at];
  if (text === '') return t;
  const size = readFrame(text);
  if (!size) throw new CodeError(`“${text}” is not a timeframe.`, 'wrong', line);
  if (size.seconds <= e.seconds) return t;
  if (size.months) { const d = new Date(t * 1000); return Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / size.months) * size.months) / 1000; }
  return size.seconds % 604800 === 0 ? Math.floor((t - 345600) / size.seconds) * size.seconds + 345600 : Math.floor(t / size.seconds) * size.seconds;
};
const timeOf = (isClose: boolean): Maker => (e, [frame, session, zone], place) => () => {
  const [f, s] = [String(frame?.() ?? ''), session?.()];
  const at = e.p.time[e.at] * 1000;
  if (typeof s === 'string' && !isInSession(s, at, zone?.() ?? 'UTC')) return NaN;
  const start = frameStart(e, f, place.line);
  return (isClose ? start + Math.max(e.seconds, readFrame(f)?.seconds ?? 0) : start) * 1000;
};
add('time', 'timeframe,session,timezone', timeOf(false));
add('time_close', 'timeframe,session,timezone', timeOf(true));
add('timeframe.in_seconds', 'timeframe', (e, [f]) => () => { const text = f?.(); return isNa(text) || text === '' ? e.seconds : readFrame(String(text))?.seconds ?? NaN; });
add('timeframe.from_seconds', 'seconds', (_, [s]) => () => { const n = s!(); return n >= 604800 ? `${Math.round(n / 604800)}W` : n >= 86400 ? `${Math.round(n / 86400)}D` : String(Math.max(1, Math.round(n / 60))); });
add('timeframe.change', 'timeframe', (e, [f], place) => { let before: number | null = null; return () => { const now = frameStart(e, String(f?.() ?? ''), place.line); const is = before === null || now !== before; before = now; return is; }; });
plain('ticker.heikinashi heikinashi', 'symbol', s => `heikinashi:${s}`);
plain('ticker.new', 'prefix,ticker,session,adjustment', (p, t) => (p ? `${p}:${t}` : t));
plain('ticker.standard ticker.modify', 'symbol', s => String(s ?? '').replace(/^heikinashi:/, ''));
['renko', 'linebreak', 'kagi', 'pointfigure'].forEach(n => add(`ticker.${n}`, '', (_, __, place) => { throw unsupported(`This code uses ${n} candles, which the app does not have.`, place.line); }));
['security_lower_tf', 'financial', 'economic', 'earnings', 'dividends', 'splits', 'quandl', 'seed', 'footprint', 'currency_rate'].forEach(n => add(`request.${n}`, '', (_, __, place) => { throw unsupported(`“request.${n}” asks for data that the app does not have.`, place.line); }));

// --- Settings -----------------------------------------------------------------

const SOURCES = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume'];
type Kind = CodeInput['kind'];
const input = (e: Engine, kind: Kind, args: Record<string, Ev | undefined>, first: Arg | undefined, place: Place): Ev => {
  const value = first?.read ?? (() => NaN);
  const naming = e.naming;
  const id = `in${e.inputs.length}`;
  const title = args.title?.();
  const made: CodeInput = { id, title: typeof title === 'string' && title.trim() ? title.trim() : naming.replace(/_/g, ' ').trim() || `Setting ${e.inputs.length + 1}`, kind, value: '' };
  const given: InputValue | undefined = e.run.inputs[id];
  e.inputs.push(made);
  if (kind === 'source') {
    const name = first ? place.nameOf(first.node) ?? '' : 'close';
    made.value = SOURCES.includes(name) ? name : 'code';
    made.options = [...SOURCES, ...(made.value === 'code' ? ['code'] : [])];
    return given !== undefined && given !== 'code' && SOURCES.includes(String(given)) ? variable(e, String(given))!.read : value;
  }
  let start = value();
  if (isNa(start)) start = kind === 'text' ? '' : NaN;
  const options = args.options?.() ?? (Array.isArray(args.minval?.()) ? args.minval!() : undefined);
  if (Array.isArray(options)) { made.options = options; made.kind = 'choice'; }
  else if (kind === 'int' || kind === 'float') {
    const [min, max] = [args.minval?.(), args.maxval?.()];
    if (!isNa(min)) made.min = min;
    if (!isNa(max)) made.max = max;
  }
  made.value = start;
  const used = given !== undefined && typeof given === typeof start ? given : start;
  return () => used;
};
const INPUT_NAMES = 'defval,title,minval,maxval,step,tooltip,inline,group,confirm,display,active,options';
const asInput = (kind: Kind): Maker => (e, args, place, given) => input(e, kind, Object.fromEntries(INPUT_NAMES.split(',').map((n, i) => [n, args[i]])), given[0], place);
(['int', 'float'] as const).forEach(k => add(`input.${k}`, INPUT_NAMES, asInput(k)));
(['bool', 'color', 'source'] as const).forEach(k => add(`input.${k}`, 'defval,title,tooltip,inline,group,confirm,display,active', (e, args, place, given) => input(e, k, { title: args[1] }, given[0], place)));
['string', 'text_area', 'timeframe', 'session', 'symbol', 'enum', 'resolution'].forEach(k => add(`input.${k}`, 'defval,title,options,tooltip,inline,group,confirm,display,active', (e, args, place, given) => input(e, 'text', { title: args[1], options: args[2] && Array.isArray(args[2]()) ? args[2] : undefined }, given[0], place)));
plain('input.price input.time', 'defval,title', v => v);
add('input', 'defval,title,type,minval,maxval,confirm,step,options,tooltip,inline,group', (e, [, title, type, min, max, , , options], place, given) => {
  const told = String(type?.() ?? '').replace(/^input\./, '');
  const name = given[0] ? place.nameOf(given[0].node) : null;
  const isSource = told === 'source' || (told === '' && name !== null && SOURCES.includes(name));
  const now = isSource ? NaN : given[0]?.read();
  const kind: Kind = isSource ? 'source' : told === 'integer' ? 'int' : told === 'float' ? 'float' : told === 'bool' || typeof now === 'boolean' ? 'bool' : told === 'color' || (typeof now === 'string' && /^#[0-9a-f]{6,8}$/i.test(now)) ? 'color'
    : typeof now === 'number' ? (given[0]?.node.t === 'lit' && !given[0].node.isInt ? 'float' : Number.isInteger(now) ? 'int' : 'float') : 'text';
  return input(e, kind, { title, minval: min, maxval: max, options }, given[0], place);
});

// --- What is drawn ------------------------------------------------------------

const declare = (isStrategy: boolean): Maker => (e, _, place, ___, all) => {
  const names = ['title', 'shorttitle', 'overlay'];
  const read = (name: string) => { const a = all.find(x => x.name === name) ?? (names.indexOf(name) >= 0 && all[names.indexOf(name)] && !all[names.indexOf(name)].name ? all[names.indexOf(name)] : undefined); return a?.read(); };
  e.title = String(read('title') ?? read('shorttitle') ?? '');
  e.onPrice = read('overlay') === true;
  e.isStrategy = isStrategy;
  ['label', 'line', 'box', 'polyline'].forEach(k => { const n = read(`max_${k}s_count`); if (n > 0) e.most[k] = Math.min(500, n); });
  if (isStrategy) {
    const { broker } = e;
    broker.capital = read('initial_capital') ?? (e.version >= 6 ? 1_000_000 : 100_000);
    broker.pyramiding = Math.max(0, (read('pyramiding') ?? 0) - 1);
    broker.onClose = read('process_orders_on_close') === true;
    const [kind, n] = [String(read('default_qty_type') ?? 'strategy.fixed'), read('default_qty_value') ?? 1];
    broker.sizeOf = price => (kind.endsWith('percent_of_equity') ? ((broker.capital + broker.netProfit + broker.openProfit(price)) * (n / 100)) / price : kind.endsWith('cash') ? n / price : n);
    if (read('calc_on_every_tick') === true || read('calc_on_order_fills') === true) e.notes.add('This strategy asks to be worked out on every price change. Here it is worked out once, when each candle closes.');
  }
  const frame = read('timeframe');
  if (typeof frame === 'string' && frame !== '' && (readFrame(frame)?.seconds ?? 0) !== e.seconds) e.notes.add(`The script asks to be worked out on ${frame} candles. Here it runs on those of the chart.`);
  void place;
  return () => NaN;
};
add('indicator study', 'title', declare(false));
add('strategy', 'title', declare(true));
['library'].forEach(n => add(n, '', (_, __, place) => { throw unsupported('This is a library, which only holds parts for other scripts. Paste an indicator or a strategy.', place.line); }));

const STYLES: Record<string, LineStyle> = { line: 'line', linebr: 'line', stepline: 'stepline', stepline_diamond: 'stepline', steplinebr: 'stepline', histogram: 'histogram', columns: 'columns', area: 'area', areabr: 'area', circles: 'circles', cross: 'cross' };
const styleOf = (v: any): LineStyle => STYLES[String(v ?? '').replace(/^.*style_/, '')] ?? 'line';
/** Old versions gave the transparency apart from the colour */
const withTransp = (e: Engine, color: Ev | undefined, all: Arg[]): Ev | undefined => { const t = e.version < 5 ? all.find(a => a.name === 'transp') : undefined; return color && t ? () => { const c = color(); return partsOf(c)[3] > 0 ? c : faded(c, t.read()); } : color; };

add('plot', 'series,title,color,linewidth,style,trackprice,histbase,offset,join,editable,show_last,display,format,precision,force_overlay', (e, args, place, _, all) => {
  const [series, title, , width, style, , , offset] = args;
  const color = withTransp(e, args[2], all);
  const text = title?.();
  const id = `l${e.lines.length}`;
  const values = Array<number>(e.count).fill(NaN);
  const colors: (string | null)[] = [];
  const shown = String(args[11]?.() ?? '');
  const line = { id, title: typeof text === 'string' && text.trim() ? text.trim() : place.called.replace(/_/g, ' ') || `Line ${e.lines.length + 1}`, color: COLORS.blue, style: styleOf(style?.()), width: 1, onPrice: args[14]?.() === true, isHidden: /none|data_window|status_line|price_scale/.test(shown) && !/all|pane/.test(shown), shift: 0, values, colors };
  e.lines.push(line);
  const reference = new Made('plot', new Map([['id', id]]));
  let isMixed = false;
  return () => {
    const { at } = e;
    const v = series!();
    values[at] = typeof v === 'number' ? v : isTrue(v) ? 1 : v === false ? 0 : NaN;
    if (at === 0) { line.width = Math.max(1, Math.min(4, width?.() || 1)); }
    if (offset) { const n = offset(); if (!isNa(n)) line.shift = n; }
    if (color) {
      const c = colorOrNull(color());
      colors[at] = c;
      if (!isMixed && at > 0 && c !== colors[at - 1]) isMixed = true;
      if (c && (at === 0 || line.color === COLORS.blue)) line.color = c;
      if (at === e.count - 1 && !isMixed) { line.colors = undefined as never; if (c === null) line.isHidden = true; }
    } else line.colors = undefined as never;
    return reference;
  };
});
add('hline', 'price,title,color,linestyle,linewidth,editable,display', (e, [price, title, color]) => {
  let isNew = true;
  const reference = new Made('hline', new Map());
  return () => {
    if (isNew) { isNew = false; const v = price!(); if (Number.isFinite(v)) e.levels.push({ price: v, title: String(title?.() ?? ''), color: colorOrNull(color?.()) ?? '#787B86' }); }
    return reference;
  };
});
add('fill', 'hline1,hline2,color,transp,title,editable,show_last,fillgaps,display', (e, args, _, __, all) => {
  const [a, b] = args;
  const color = args[2] ?? all.find(x => x.name === 'top_color' || x.name === 'bottom_color')?.read;
  const transp = args[3];
  const colors: (string | null)[] = [];
  let made: CodeEventFill | null = null;
  return () => {
    const c0 = color?.();
    const c = colorOrNull(transp && typeof transp() === 'number' && typeof c0 === 'string' ? faded(c0, transp()) : c0);
    if (!made) {
      const [x, y] = [a!(), b!()];
      if (x instanceof Made && y instanceof Made && x.type === 'plot' && y.type === 'plot') { made = { a: x.fields.get('id'), b: y.fields.get('id'), color: c ?? '#2196F330', colors }; e.fills.push(made); }
    }
    colors[e.at] = c;
    return NaN;
  };
});
interface CodeEventFill { a: string; b: string; color: string; colors: (string | null)[] }

/** Something that the script announces. Its name and look say what it means. */
const event = (e: Engine, title: string, side: CodeEvent['side']): CodeEvent => { const made: CodeEvent = { id: `e${e.events.length}`, title: title || `Signal ${e.events.length + 1}`, side, at: [] }; e.events.push(made); return made; };
const SHAPES: Record<string, string> = { triangleup: 'triangleUp', triangledown: 'triangleDown', arrowup: 'arrowUp', arrowdown: 'arrowDown', circle: 'circle', cross: 'cross', xcross: 'xcross', diamond: 'diamond', square: 'square', flag: 'flag', labelup: 'labelUp', labeldown: 'labelDown' };
const mark = (isChar: boolean): Maker => (e, args, place) => {
  // plotchar has the character where plotshape has its style
  const [series, title, style, location, color, , text, textcolor, , size] = args;
  const force = args[13] ?? args[12];
  const named = title?.();
  const look = isChar ? '' : String(style?.() ?? 'shape.xcross').replace('shape.', '');
  const where = String(location?.() ?? 'location.abovebar').replace('location.', '');
  let made: CodeEvent | null = null;
  const show = (said: any) => {
    if (made) return made;
    const name = typeof named === 'string' && named.trim() ? named.trim() : typeof said === 'string' && said.trim() ? said.trim() : place.called.replace(/_/g, ' ');
    const guess = sideOf(String(named ?? '')) ?? sideOf(String(said ?? '')) ?? sideOf(place.called) ?? (/up$/.test(look) && where === 'belowbar' ? 'buy' : /down$/.test(look) && where === 'abovebar' ? 'sell' : null);
    return (made = event(e, name, guess));
  };
  let isFirst = true;
  return () => {
    const v = series!();
    const said = text?.();
    const c = colorOrNull(color ? color() : COLORS.blue);
    const extra = typeof textcolor?.() === 'string' ? textcolor!() : undefined;
    if (isFirst) { isFirst = false; show(said); }
    if (!isTrue(v)) return NaN;
    made!.at.push(e.at);
    if (e.isSub || c === null && !said) return NaN;
    const position = where === 'belowbar' ? 'belowBar' : where === 'abovebar' ? 'aboveBar' : where === 'absolute' ? 'inBar' : where === 'top' ? 'top' : 'bottom';
    e.bars.marks.push({
      time: e.p.time[e.at], position, ...(where === 'absolute' ? { price: Number(v) } : {}), shape: isChar ? 'circle' : SHAPES[look] ?? 'circle', color: c ?? 'transparent', size: String(size?.() ?? 'size.auto').replace('size.', ''),
      ...(typeof said === 'string' && said ? { text: said } : {}), ...(extra ? { textColor: extra } : {}), ...(isChar ? { char: String(style?.() ?? '★') } : {}), ...(force?.() === true ? { forceOverlay: true } : {}),
    });
    return NaN;
  };
};
add('plotshape', 'series,title,style,location,color,offset,text,textcolor,editable,size,show_last,display,format,force_overlay', mark(false));
add('plotchar', 'series,title,char,location,color,offset,text,textcolor,editable,size,show_last,display,format,force_overlay', mark(true));
add('plotarrow', 'series,title,colorup,colordown', (e, [series, title, up, down]) => {
  const name = String(title?.() ?? 'Arrow');
  const [a, b] = [event(e, `${name} up`, 'buy'), event(e, `${name} down`, 'sell')];
  return () => {
    const v = series!();
    if (isNa(v) || v === 0) return NaN;
    (v > 0 ? a : b).at.push(e.at);
    if (!e.isSub) e.bars.marks.push({ time: e.p.time[e.at], position: v > 0 ? 'belowBar' : 'aboveBar', shape: v > 0 ? 'arrowUp' : 'arrowDown', color: colorOrNull((v > 0 ? up : down)?.()) ?? (v > 0 ? COLORS.green : COLORS.red) });
    return NaN;
  };
});
add('alertcondition', 'condition,title,message', (e, [condition, title, message], place) => {
  const named = String(title?.() ?? '');
  const made = event(e, named || place.called.replace(/_/g, ' '), sideOf(named) ?? sideOf(String(message?.() ?? '')) ?? sideOf(place.called));
  return () => { if (isTrue(condition!())) made.at.push(e.at); return NaN; };
});
add('alert', 'message,freq', (e, [message]) => {
  let made: CodeEvent | null = null;
  return () => { const said = String(message?.() ?? ''); made ??= event(e, said.slice(0, 60), sideOf(said)); if (made.at[made.at.length - 1] !== e.at) made.at.push(e.at); return NaN; };
});
const tint = (key: 'bg' | 'own'): Maker => (e, args, _, __, all) => { const color = withTransp(e, args[0], all); return () => { const c = colorOrNull(color!()); if (c && !e.isSub) e.bars[key].push({ time: e.p.time[e.at], color: c }); return NaN; }; };
add('bgcolor', 'color,offset,editable,show_last,title', tint('bg'));
add('barcolor', 'color,offset,editable,show_last,title', tint('own'));
add('plotcandle plotbar', 'open,high,low,close,title,color,wickcolor,editable,show_last,bordercolor,display', (e, [o, h, l, c, , color, wick, , , border]) => {
  const id = `c${Object.keys(e.bars.candles).length}`;
  const kept: any[] = e.bars.candles[id] = [];
  return () => {
    const [open, high, low, close] = [o!(), h!(), l!(), c!()];
    if (![open, high, low, close].every(Number.isFinite) || e.isSub) return NaN;
    const own = colorOrNull(color?.()) ?? undefined;
    kept.push({ time: e.p.time[e.at], open, high: Math.max(open, high, low, close), low: Math.min(open, high, low, close), close, color: own, borderColor: colorOrNull(border?.()) ?? own, wickColor: colorOrNull(wick?.()) ?? own });
    return NaN;
  };
});

const DRAWN: Record<string, string> = {
  label: 'x,y,text,xloc,yloc,color,style,textcolor,size,textalign,tooltip,text_font_family,force_overlay,text_formatting',
  line: 'x1,y1,x2,y2,xloc,extend,color,style,width,force_overlay',
  box: 'left,top,right,bottom,border_color,border_width,border_style,extend,xloc,bgcolor,text,text_size,text_color,text_halign,text_valign,text_wrap,text_font_family,force_overlay,text_formatting',
  linefill: 'line1,line2,color', polyline: 'points,curved,closed,xloc,line_color,fill_color,line_style,line_width,force_overlay',
};
const point = (index: number, time: number, price: number) => new Made('chart.point', new Map([['index', index], ['time', time], ['price', price]]));
/** Scripts can give a place as a point instead of as two numbers */
const spread = (kind: string, fields: Map<string, any>, all: any[]) => {
  const ends: Record<string, string[][]> = { label: [['x', 'y']], line: [['x1', 'y1'], ['x2', 'y2']], box: [['left', 'top'], ['right', 'bottom']] };
  ends[kind]?.forEach(([x, y], i) => { const q = all[i]; fields.set(x, fields.get('xloc') === 'xloc.bar_time' ? q.fields.get('time') : q.fields.get('index')); fields.set(y, q.fields.get('price')); });
};
Object.entries(DRAWN).forEach(([kind, names]) => {
  const list = names.split(',');
  const pointed = [...(kind === 'label' ? ['point'] : kind === 'line' ? ['first_point', 'second_point'] : kind === 'box' ? ['top_left', 'bottom_right'] : []), ...list.slice(kind === 'label' ? 2 : 4)];
  add(`${kind}.new`, '', (e, _, place, __, all) => {
    let made: CodeEvent | null | undefined;
    return () => {
      const values = all.map(a => a.read());
      const isPoint = values[0] instanceof Made && kind !== 'polyline';
      const order = isPoint ? pointed : list;
      const fields = new Map<string, any>();
      all.forEach((a, i) => fields.set(a.name ?? order[i], values[i]));
      if (isPoint) spread(kind, fields, pointed.slice(0, kind === 'label' ? 1 : 2).map(n => fields.get(n)));
      const draw = new Draw(kind, fields);
      if (e.isSub) return draw;
      e.draws.push(draw);
      if (e.draws.length > 4000) e.draws.splice(0, e.draws.length, ...e.draws.filter(d => !d.isGone).slice(-3000));
      if (kind === 'label') {
        // Many scripts mark their signals with labels
        const said = fields.get('text');
        if (made === undefined) { const side = typeof said === 'string' ? sideOf(said) : null; made = side ? event(e, said.trim().slice(0, 60), side) : null; }
        if (made && made.at[made.at.length - 1] !== e.at) made.at.push(e.at);
      }
      void place;
      return draw;
    };
  });
  plain(`${kind}.delete`, 'id', d => { if (d instanceof Draw) d.isGone = true; return NaN; });
  add(`${kind}.copy`, 'id', (e, [d]) => () => { const from = d!(); if (!(from instanceof Draw)) return NaN; const copy = new Draw(kind, new Map(from.fields)); e.draws.push(copy); return copy; });
});
const change = (kind: string, name: string, fields: string[]) => add(`${kind}.set_${name}`, ['id', ...fields].join(','), (_, args) => () => { const d = args[0]!(); if (d instanceof Draw) fields.forEach((f, i) => { const v = args[i + 1]?.(); if (v !== undefined) d.fields.set(f, v); }); return NaN; });
Object.entries(DRAWN).forEach(([kind, names]) => names.split(',').forEach(f => { change(kind, f, [f]); add(`${kind}.get_${f}`, 'id', (_, [d]) => () => { const v = d!(); return v instanceof Draw ? v.fields.get(f) ?? NaN : NaN; }); }));
change('label', 'xy', ['x', 'y']); change('label', 'xloc', ['x', 'xloc']); change('line', 'xy1', ['x1', 'y1']); change('line', 'xy2', ['x2', 'y2']); change('line', 'xloc', ['x1', 'x2', 'xloc']); change('box', 'lefttop', ['left', 'top']); change('box', 'rightbottom', ['right', 'bottom']);
const movePoint = (name: string, x: string, y: string) => plain(name, 'id,point', (d, q) => { if (d instanceof Draw && q instanceof Made) { d.fields.set(x, d.fields.get('xloc') === 'xloc.bar_time' ? q.fields.get('time') : q.fields.get('index')); d.fields.set(y, q.fields.get('price')); } return NaN; });
movePoint('label.set_point', 'x', 'y'); movePoint('line.set_first_point', 'x1', 'y1'); movePoint('line.set_second_point', 'x2', 'y2'); movePoint('box.set_top_left_point', 'left', 'top'); movePoint('box.set_bottom_right_point', 'right', 'bottom');
plain('line.get_price', 'id,x', (d, x) => { if (!(d instanceof Draw)) return NaN; const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map(k => d.fields.get(k)); return x1 === x2 ? NaN : y1 + ((y2 - y1) * (x - x1)) / (x2 - x1); });
plain('chart.point.new', 'time,index,price', (t, i, v) => point(i, t, v));
add('chart.point.now', 'price', (e, [v]) => () => point(e.at, e.p.time[e.at] * 1000, v ? v() : e.p.close[e.at]));
add('chart.point.from_index', 'index,price', (_, [i, v]) => () => point(i!(), NaN, v!()));
add('chart.point.from_time', 'time,price', (_, [t, v]) => () => point(NaN, t!(), v!()));
plain('chart.point.copy', 'id', q => (q instanceof Made ? new Made(q.type, new Map(q.fields)) : NaN));
['new', 'cell', 'delete', 'clear', 'merge_cells', 'set_position', 'set_bgcolor', 'set_border_color', 'set_border_width', 'set_frame_color', 'set_frame_width', 'cell_set_text', 'cell_set_bgcolor', 'cell_set_text_color', 'cell_set_text_size', 'cell_set_text_halign', 'cell_set_text_valign', 'cell_set_tooltip', 'cell_set_width', 'cell_set_height', 'cell_set_text_font_family', 'cell_set_text_formatting']
  .forEach(n => add(`table.${n}`, '', (e, _, __, ___, all) => () => { all.forEach(a => a.read()); e.notes.add('Tables of text in the corner of the chart are left out.'); return n === 'new' ? new Draw('table', new Map()) : NaN; }));
['log.info', 'log.warning', 'log.error'].forEach(n => many(n, () => NaN));
add('runtime.error', 'message', (e, [m], place) => () => e.fail(`The code stopped itself: ${m?.() ?? ''}`, place.line));
many('max_bars_back', () => NaN);

// --- Orders -------------------------------------------------------------------

const isNum = (v: any): v is number => typeof v === 'number' && Number.isFinite(v);
const orderNames = 'id,direction,qty,limit,stop,oca_name,oca_type,comment,alert_message,disable_alert,when';
const oldOrderNames = 'id,direction,qty,limit,stop,oca_name,oca_type,comment,when,alert_message';
const order = (isEntry: boolean): Maker => (e, _, place, __, all) => {
  const names = (e.version < 5 ? oldOrderNames : orderNames).split(',');
  const arg = (n: string) => { const i = names.indexOf(n); return (all.find(a => a.name === n || (n === 'direction' && a.name === 'long')) ?? (all[i] && !all[i].name ? all[i] : undefined))?.read; };
  const [id, direction, qty, limit, stop, oca, when, comment] = ['id', 'direction', 'qty', 'limit', 'stop', 'oca_name', 'when', 'comment'].map(arg);
  void place;
  return () => {
    if (when && !isTrue(when())) return NaN;
    const d = direction?.();
    const size = qty?.();
    const [l, s, o, c] = [limit?.(), stop?.(), oca?.(), comment?.()];
    if (isNum(size) && size <= 0) return NaN;
    e.broker.order({ id: String(id?.()), isLong: d === true || d === 'strategy.long' || d === 1, size: isNum(size) ? size : null, limit: isNum(l) ? l : undefined, stop: isNum(s) ? s : undefined, isEntry, oca: typeof o === 'string' && o ? o : undefined, comment: typeof c === 'string' ? c : undefined });
    return NaN;
  };
};
add('strategy.entry', '', order(true));
add('strategy.order', '', order(false));
add('strategy.exit', 'id,from_entry,qty,qty_percent,profit,limit,loss,stop,trail_price,trail_points,trail_offset,oca_name,comment,comment_profit,comment_loss,comment_trailing,alert_message,alert_profit,alert_loss,alert_trailing,disable_alert,when', (e, args) => {
  const [id, from, qty, share, profit, limit, loss, stop, trailPrice, trailPoints, trailOffset] = args;
  const when = args[21];
  const num = (x?: Ev) => { const v = x?.(); return isNum(v) ? v : undefined; };
  const ticks = (x?: Ev) => { const v = num(x); return v === undefined ? undefined : v * e.tick; };
  return () => {
    if (when && !isTrue(when())) return NaN;
    const source = from?.();
    const rule = {
      id: String(id?.()), from: typeof source === 'string' && source !== '' ? source : null, size: num(qty) ?? null, share: num(share) ?? null, stop: num(stop), limit: num(limit), loss: ticks(loss), profit: ticks(profit),
      trailPrice: num(trailPrice), trailAfter: ticks(trailPoints), trailBy: trailPrice || trailPoints ? ticks(trailOffset) ?? 0 : undefined,
    };
    if ([rule.stop, rule.limit, rule.loss, rule.profit].every(v => v === undefined) && (rule.trailBy === undefined || (rule.trailPrice === undefined && rule.trailAfter === undefined))) return NaN;
    e.broker.exit(rule);
    return NaN;
  };
});
const closing = (isAll: boolean): Maker => (e, _, __, ___, all) => {
  const names = (isAll ? (e.version < 5 ? 'when,comment' : 'comment,alert_message,immediately') : e.version < 5 ? 'id,when,comment,qty,qty_percent' : 'id,comment,qty,qty_percent,alert_message,immediately').split(',');
  const arg = (n: string) => (all.find(a => a.name === n) ?? (all[names.indexOf(n)] && !all[names.indexOf(n)].name ? all[names.indexOf(n)] : undefined))?.read;
  const [id, when, qty, share, now] = ['id', 'when', 'qty', 'qty_percent', 'immediately'].map(arg);
  return () => {
    if (when && !isTrue(when())) return NaN;
    const from = isAll ? null : String(id?.());
    const [size, part] = [qty?.(), share?.()];
    const held = e.broker.lots.filter(l => from === null || l.id === from).reduce((s, l) => s + l.size, 0);
    e.broker.close(from, isNum(size) ? size : isNum(part) ? (held * part) / 100 : null);
    if (now && isTrue(now())) e.broker.atOpen(e.p.close[e.at]);
    return NaN;
  };
};
add('strategy.close', '', closing(false));
add('strategy.close_all', '', closing(true));
add('strategy.cancel', 'id,when', (e, [id, when]) => () => { if (!when || isTrue(when())) e.broker.cancel(String(id?.())); return NaN; });
add('strategy.cancel_all', 'when', (e, [when]) => () => { if (!when || isTrue(when())) e.broker.cancelAll(); return NaN; });
plain('strategy.convert_to_account strategy.convert_to_symbol', 'value', v => v);
add('strategy.default_entry_qty', 'fill_price', (e, [v]) => () => e.broker.sizeOf(v!()));
['allow_entry_in', 'max_cons_loss_days', 'max_drawdown', 'max_intraday_filled_orders', 'max_intraday_loss', 'max_position_size'].forEach(n => add(`strategy.risk.${n}`, '', (e, _, __, ___, all) => () => {
  all.forEach(a => a.read());
  e.notes.add(`“strategy.risk.${n}” is left out. Use the app’s own settings for that.`);
  return NaN;
}));
type TradeRead = (e: Engine, i: number) => number | string;
const ofTrade: Record<string, TradeRead> = {
  profit: (e, i) => { const t = e.broker.trades[i]; return t ? (t.isLong ? 1 : -1) * (t.exit - t.entry) * t.size : NaN; },
  profit_percent: (e, i) => { const t = e.broker.trades[i]; return t ? ((t.isLong ? 1 : -1) * (t.exit - t.entry) * 100) / t.entry : NaN; },
  entry_price: (e, i) => e.broker.trades[i]?.entry ?? NaN, exit_price: (e, i) => e.broker.trades[i]?.exit ?? NaN, entry_bar_index: (e, i) => e.broker.trades[i]?.entryAt ?? NaN, exit_bar_index: (e, i) => e.broker.trades[i]?.exitAt ?? NaN,
  entry_time: (e, i) => { const t = e.broker.trades[i]; return t ? e.p.time[t.entryAt] * 1000 : NaN; }, exit_time: (e, i) => { const t = e.broker.trades[i]; return t ? e.p.time[t.exitAt] * 1000 : NaN; },
  size: (e, i) => { const t = e.broker.trades[i]; return t ? (t.isLong ? t.size : -t.size) : NaN; }, commission: () => 0, max_runup: () => NaN, max_drawdown: () => NaN, entry_id: () => '', exit_id: () => '', entry_comment: () => '', exit_comment: () => '',
};
const ofOpen: Record<string, TradeRead> = {
  profit: (e, i) => { const l = e.broker.lots[i]; return l ? (l.isLong ? 1 : -1) * (e.p.close[e.at] - l.entry) * l.size : NaN; }, profit_percent: (e, i) => { const l = e.broker.lots[i]; return l ? ((l.isLong ? 1 : -1) * (e.p.close[e.at] - l.entry) * 100) / l.entry : NaN; },
  entry_price: (e, i) => e.broker.lots[i]?.entry ?? NaN, entry_bar_index: (e, i) => e.broker.lots[i]?.entryAt ?? NaN, entry_time: (e, i) => { const l = e.broker.lots[i]; return l ? e.p.time[l.entryAt] * 1000 : NaN; },
  size: (e, i) => { const l = e.broker.lots[i]; return l ? (l.isLong ? l.size : -l.size) : NaN; }, entry_id: (e, i) => e.broker.lots[i]?.id ?? '', commission: () => 0, max_runup: () => NaN, max_drawdown: () => NaN, entry_comment: (e, i) => e.broker.lots[i]?.comment ?? '',
};
Object.entries(ofTrade).forEach(([n, read]) => add(`strategy.closedtrades.${n}`, 'trade_num', (e, [i]) => () => read(e, i!())));
Object.entries(ofOpen).forEach(([n, read]) => add(`strategy.opentrades.${n}`, 'trade_num', (e, [i]) => () => read(e, i!())));

// --- For the other formula languages -------------------------------------------

/** Orders there only count for one candle */
add('app.clear', '', e => () => { e.broker.clearOld(); return NaN; });
add('app.exit', 'id,from,stop,limit,trail', (e, [id, from, stop, limit, trail]) => () => {
  const num = (x?: Ev) => { const v = x?.(); return isNum(v) ? v : undefined; };
  const [s, l, t] = [num(stop), num(limit), num(trail)];
  if (s !== undefined || l !== undefined || t !== undefined) e.broker.exit({ id: String(id!()), from: String(from!()), size: null, share: null, stop: s, limit: l, trailBy: t, trailAfter: t === undefined ? undefined : 0 });
  return NaN;
});
/** A stop or target at a distance from the entry, which stays until the trade closes */
add('app.protect', 'id,loss,profit,trail,share', (e, [id, loss, profit, trail, share]) => () => {
  const num = (x?: Ev) => { const v = x?.(); return isNum(v) && v > 0 ? v : undefined; };
  const [l, p, t] = [num(loss), num(profit), num(trail)];
  if (l !== undefined || p !== undefined || t !== undefined) ['L', 'S'].forEach(from => e.broker.exit({ id: String(id!()), from, size: null, share: null, loss: l, profit: p, trailBy: t, trailAfter: t === undefined ? undefined : 0, isShare: share?.() === true }));
  return NaN;
});
/** The first signal after the other one, without those that repeat it */
add('app.exrem', 'a,b', (_, [a, b]) => { let isOn = false; return () => { const [x, y] = [isTrue(a!()), isTrue(b!())]; const is = x && !isOn; if (x) isOn = true; if (y && !x) isOn = false; return is; }; });
add('app.flip', 'a,b', (_, [a, b]) => { let isOn = false; return () => { const [x, y] = [isTrue(a!()), isTrue(b!())]; if (x) isOn = true; else if (y) isOn = false; return isOn; }; });
add('app.title', 'title,onprice,strategy', (e, [title, on, isStrategy]) => { e.title = String(title?.() ?? ''); const isOn = on?.(); e.onPrice = typeof isOn === 'boolean' ? isOn : null; e.isStrategy = isStrategy?.() === true; return () => NaN; });
/** As in the languages where a value that is not known yet leaves the other one */
add('app.max', 'a,b', (_, [a, b]) => () => { const [x, y] = [a!(), b!()]; return isNa(x) ? y : isNa(y) ? x : Math.max(x, y); });
add('app.min', 'a,b', (_, [a, b]) => () => { const [x, y] = [a!(), b!()]; return isNa(x) ? y : isNa(y) ? x : Math.min(x, y); });
add('app.note', 'text', (e, [text]) => { e.notes.add(String(text!())); return () => NaN; });
add('app.held', '', e => () => { const lot = e.broker.lots[0]; return lot ? e.at - lot.entryAt : 0; });
/** Whether something was true on any of the last candles */
add('app.within', 'source,length', (e, [x, n]) => { let last = -Infinity; return () => { if (isTrue(x!())) last = e.at; return e.at - last < n!(); }; });
add('app.event', 'condition,title,side', (e, [c, title, side]) => { const t = String(title!()); const s = side?.(); const made = event(e, t, typeof s === 'string' ? s as CodeEvent['side'] : sideOf(t)); return () => { if (isTrue(c!())) made.at.push(e.at); return NaN; }; });

// --- Names --------------------------------------------------------------------

/** `at` reads it on an earlier candle, for what can be looked up. */
export interface Variable { read: Ev; at?: (i: number) => any }
type VariableOf = (e: Engine) => Variable;
const own = (read: (e: Engine) => any): VariableOf => e => ({ read: () => read(e) });
const price = (read: (p: Engine['p'], i: number) => number): VariableOf => ({ p }) => ({ read: () => read(p, p.at), at: i => read(p, i) });
const fixed = (v: any): VariableOf => () => ({ read: () => v, at: () => v });
const studied = (name: string, ...args: any[]): VariableOf => e => { const work = TA[name](e.p); const values: any[] = []; e.atEnd(() => { if (values.length <= e.at) values[e.at] = work(...args); }); const read = () => { if (values.length <= e.at) values[e.at] = work(...args); return values[e.at]; }; return { read, at: i => (i === e.at ? read() : values[i]) }; };
const sumTrades = (pick: (profit: number) => number) => own(e => e.broker.trades.reduce((s, t) => s + pick((t.isLong ? 1 : -1) * (t.exit - t.entry) * t.size), 0));

const VARIABLES: Record<string, VariableOf> = {
  open: price((p, i) => p.open[i]), high: price((p, i) => p.high[i]), low: price((p, i) => p.low[i]), close: price((p, i) => p.close[i]), volume: price((p, i) => p.volume[i]),
  hl2: price((p, i) => (p.high[i] + p.low[i]) / 2), hlc3: price((p, i) => (p.high[i] + p.low[i] + p.close[i]) / 3), ohlc4: price((p, i) => (p.open[i] + p.high[i] + p.low[i] + p.close[i]) / 4), hlcc4: price((p, i) => (p.high[i] + p.low[i] + p.close[i] * 2) / 4),
  time: price((p, i) => p.time[i] * 1000), time_close: e => ({ read: () => (e.p.time[e.at] + e.seconds) * 1000, at: i => (e.p.time[i] + e.seconds) * 1000 }), time_tradingday: price((p, i) => Math.floor(p.time[i] / 86400) * 86_400_000),
  bar_index: price((_, i) => i), last_bar_index: own(e => e.count - 1), last_bar_time: own(e => e.p.time[e.count - 1] * 1000), timenow: own(e => (e.p.time[e.count - 1] + e.seconds) * 1000), ask: own(e => e.p.close[e.at]), bid: own(e => e.p.close[e.at]),
  ...Object.fromEntries(Object.entries(CLOCK).map(([n, read]) => [n, price((p, i) => read(new Date(p.time[i] * 1000)))])),
  'math.pi': fixed(Math.PI), 'math.e': fixed(Math.E), 'math.phi': fixed(1.618033988749895), 'math.rphi': fixed(0.618033988749895),
  'ta.tr': studied('tr', true), 'ta.obv': studied('obv'), 'ta.accdist': studied('accdist'), 'ta.pvt': studied('pvt'), 'ta.wad': studied('wad'), 'ta.wvad': studied('wvad'), 'ta.iii': studied('iii'), 'ta.nvi': studied('nvi'), 'ta.pvi': studied('pvi'), 'ta.vwap': studied('vwap'),
  'barstate.isfirst': own(e => e.at === 0), 'barstate.islast': own(e => e.at === e.count - 1), 'barstate.ishistory': own(e => !(e.run.env.isLive && e.at === e.count - 1)), 'barstate.isrealtime': own(e => e.run.env.isLive && e.at === e.count - 1), 'barstate.isnew': fixed(true),
  'barstate.isconfirmed': own(e => !(e.run.env.isLive && e.at === e.count - 1)), 'barstate.islastconfirmedhistory': own(e => e.at === e.count - (e.run.env.isLive ? 2 : 1)),
  'syminfo.ticker': own(e => e.run.env.pair.replace('/', '')), 'syminfo.tickerid': own(e => e.run.env.pair.replace('/', '')), 'syminfo.root': own(e => e.run.env.pair.split('/')[0]), 'syminfo.prefix': fixed(''), 'syminfo.description': own(e => e.run.env.pair), 'syminfo.main_tickerid': own(e => e.run.env.pair.replace('/', '')),
  'syminfo.mintick': own(e => e.tick), 'syminfo.minmove': fixed(1), 'syminfo.pricescale': own(e => 10 ** e.run.env.digits), 'syminfo.pointvalue': fixed(1), 'syminfo.mincontract': fixed(0.000001), 'syminfo.type': own(e => ({ commodities: 'cfd', indices: 'index', stocks: 'stock' }[e.run.env.category] ?? e.run.env.category)),
  'syminfo.currency': own(e => e.run.env.pair.split('/')[1] ?? 'USD'), 'syminfo.basecurrency': own(e => e.run.env.pair.split('/')[0]), 'syminfo.timezone': fixed('UTC'), 'syminfo.session': fixed('24x7'), 'syminfo.volumetype': fixed('base'), 'syminfo.country': fixed(''), 'syminfo.sector': fixed(''), 'syminfo.industry': fixed(''),
  'timeframe.period timeframe.main_period': own(e => (e.seconds >= 604800 * 4 ? 'M' : e.seconds % 604800 === 0 ? `${e.seconds / 604800 === 1 ? '' : e.seconds / 604800}W` : e.seconds % 86400 === 0 ? `${e.seconds / 86400 === 1 ? '' : e.seconds / 86400}D` : String(e.seconds / 60))),
  'timeframe.multiplier': own(e => (e.seconds < 86400 ? e.seconds / 60 : 1)), 'timeframe.isintraday': own(e => e.seconds < 86400), 'timeframe.isminutes': own(e => e.seconds < 86400), 'timeframe.isseconds': fixed(false), 'timeframe.isticks': fixed(false),
  'timeframe.isdaily': own(e => e.seconds === 86400), 'timeframe.isweekly': own(e => e.seconds === 604800), 'timeframe.ismonthly': own(e => e.seconds > 604800), 'timeframe.isdwm': own(e => e.seconds >= 86400),
  'session.ismarket': fixed(true), 'session.ispremarket': fixed(false), 'session.ispostmarket': fixed(false), 'session.isfirstbar session.isfirstbar_regular': e => ({ read: () => isNewPeriod(e.p, 'day') }), 'session.islastbar session.islastbar_regular': own(e => (e.p.time[e.at] + e.seconds) % 86400 === 0),
  'chart.bg_color': fixed('#0B0D12'), 'chart.fg_color': fixed('#ECEFF3'), 'chart.is_standard': fixed(true), 'chart.is_heikinashi': fixed(false), 'chart.is_renko': fixed(false), 'chart.left_visible_bar_time': own(e => e.p.time[Math.max(0, e.count - 200)] * 1000), 'chart.right_visible_bar_time': own(e => e.p.time[e.count - 1] * 1000),
  'strategy.position_size': own(e => e.broker.size), 'strategy.position_avg_price': own(e => e.broker.averagePrice), 'strategy.position_entry_name': own(e => e.broker.lots[0]?.id ?? ''), 'strategy.opentrades': own(e => e.broker.lots.length), 'strategy.closedtrades': own(e => e.broker.trades.length),
  'strategy.initial_capital': own(e => e.broker.capital), 'strategy.netprofit': own(e => e.broker.netProfit), 'strategy.openprofit': own(e => e.broker.openProfit(e.p.close[e.at])), 'strategy.equity': own(e => e.broker.capital + e.broker.netProfit + e.broker.openProfit(e.p.close[e.at])),
  'strategy.wintrades': sumTrades(x => (x > 0 ? 1 : 0)), 'strategy.losstrades': sumTrades(x => (x < 0 ? 1 : 0)), 'strategy.eventrades': sumTrades(x => (x === 0 ? 1 : 0)), 'strategy.grossprofit': sumTrades(x => Math.max(0, x)), 'strategy.grossloss': sumTrades(x => Math.max(0, -x)),
  'strategy.max_drawdown': fixed(NaN), 'strategy.max_runup': fixed(NaN), 'strategy.account_currency': fixed('USD'), 'strategy.margin_liquidation_price': fixed(NaN), 'strategy.netprofit_percent': own(e => (e.broker.netProfit / e.broker.capital) * 100),
  'label.all': own(e => e.draws.filter(d => d.kind === 'label' && !d.isGone)), 'line.all': own(e => e.draws.filter(d => d.kind === 'line' && !d.isGone)), 'box.all': own(e => e.draws.filter(d => d.kind === 'box' && !d.isGone)), 'linefill.all': own(e => e.draws.filter(d => d.kind === 'linefill' && !d.isGone)), 'polyline.all': own(e => e.draws.filter(d => d.kind === 'polyline' && !d.isGone)), 'table.all': fixed([]),
  'dayofweek.sunday': fixed(1), 'dayofweek.monday': fixed(2), 'dayofweek.tuesday': fixed(3), 'dayofweek.wednesday': fixed(4), 'dayofweek.thursday': fixed(5), 'dayofweek.friday': fixed(6), 'dayofweek.saturday': fixed(7),
};
const variables = new Map(Object.entries(VARIABLES).flatMap(([names, v]) => names.split(' ').map(n => [n, v] as const)));
Object.entries(COLORS).forEach(([n, c]) => variables.set(`color.${n}`, fixed(c)));

/** Names that stand for themselves, such as shape.triangleup */
const CONSTANTS = /^(?:location|shape|size|plot|hline|extend|xloc|yloc|text|position|display|format|scale|currency|alert|order|barmerge|font|session|adjustment|dividends|earnings|splits|backadjustment|settlement_as_close|strategy\.(?:commission|oca|direction)|label\.style|line\.style|box\.style|input|syminfo|table)\b[\w.]*$|^(?:label|line)\.style_\w+$|^strategy\.(?:long|short|fixed|cash|percent_of_equity)$/;
/** What older versions called things */
const OLD_NAMES: Record<string, string> = {
  tr: 'ta.tr', obv: 'ta.obv', accdist: 'ta.accdist', vwap: 'ta.vwap', pvt: 'ta.pvt', wad: 'ta.wad', wvad: 'ta.wvad', iii: 'ta.iii', nvi: 'ta.nvi', pvi: 'ta.pvi', n: 'bar_index', tickerid: 'syminfo.tickerid', ticker: 'syminfo.ticker', period: 'timeframe.period', interval: 'timeframe.multiplier', isintraday: 'timeframe.isintraday', isdaily: 'timeframe.isdaily', isweekly: 'timeframe.isweekly',
  ismonthly: 'timeframe.ismonthly', isdwm: 'timeframe.isdwm', sunday: 'dayofweek.sunday', monday: 'dayofweek.monday', tuesday: 'dayofweek.tuesday', wednesday: 'dayofweek.wednesday', thursday: 'dayofweek.thursday', friday: 'dayofweek.friday', saturday: 'dayofweek.saturday',
  integer: 'input.integer', resolution: 'input.resolution', symbol: 'input.symbol', source: 'input.source', session: 'input.session', dashed: 'hline.style_dashed', dotted: 'hline.style_dotted', solid: 'hline.style_solid', bool: 'input.bool', float: 'input.float', string: 'input.string',
};
Object.keys(STYLES).forEach(s => { OLD_NAMES[s] ??= `plot.style_${s}`; });
Object.keys(COLORS).forEach(c => { OLD_NAMES[c] = `color.${c}`; });

export const variable = (e: Engine, name: string): Variable | null => {
  const found = variables.get(name) ?? (e.version < 5 && OLD_NAMES[name] ? variables.get(OLD_NAMES[name]) : undefined);
  if (found) return found(e);
  const constant = e.version < 5 && OLD_NAMES[name] ? OLD_NAMES[name] : name;
  if (CONSTANTS.test(constant)) return { read: () => constant, at: () => constant };
  return null;
};

const OLD_CALLS: Record<string, string> = { study: 'indicator', tostring: 'str.tostring', tonumber: 'str.tonumber', sum: 'math.sum', max: 'math.max', min: 'math.min' };
const resolve = (name: string, version: number): Builtin | undefined => {
  const found = library.get(name);
  if (found || (version >= 5 && !OLD_CALLS[name]) || name.includes('.')) return found;
  return library.get(OLD_CALLS[name] ?? '') ?? library.get(`ta.${name}`) ?? library.get(`math.${name}`) ?? library.get(`str.${name}`);
};
export const hasBuiltin = (name: string, version: number) => resolve(name, version) !== undefined;

/** Names that arguments had in older versions, or that go by two names */
const ALIASES: Record<string, string> = { x: 'source', y: 'length', resolution: 'timeframe', id: 'id', number1: 'number', series: 'source', source: 'series', fastlen: 'fastlen', input: 'defval', long: 'direction', text: 'string', plot1: 'hline1', plot2: 'hline2' };
export const callBuiltin = (e: Engine, name: string, all: Arg[], place: Place): Ev => {
  const { names, make } = resolve(name, e.version)!;
  const given: (Arg | undefined)[] = names.map(() => undefined);
  let next = 0;
  all.forEach(a => {
    if (a.name === undefined) { if (names.length > 0) { if (next >= names.length) { next++; return; } given[next++] = a; } return; }
    const i = names.indexOf(a.name) >= 0 ? names.indexOf(a.name) : names.indexOf(ALIASES[a.name]);
    if (i >= 0) given[i] = a;
  });
  if (names.length > 0 && next > names.length && !/^(?:indicator|study|strategy|table|plot|fill|hline)/.test(name)) throw new CodeError(`“${name}” takes at most ${names.length} values.`, 'wrong', place.line);
  const isBare = names.length > 0 && given.every(g => !g) && !/^(?:time|timeframe|array\.new|map\.new|matrix\.new|year|month|day|hour|minute|second|week|strategy|ta\.(?:tr|vwap)|chart|app|indicator|str|math\.random|input)/.test(name);
  if (isBare) throw new CodeError(`“${name}” needs a value between its brackets.`, 'wrong', place.line);
  return make(e, given.map(g => g?.read), place, given, all);
};

/** What sort of thing a value is, to know what can be asked of it. */
export const kindOf = (v: any): string => {
  if (Array.isArray(v)) return 'array';
  if (v instanceof Map) return 'map';
  if (v instanceof Grid) return 'matrix';
  if (v instanceof Draw) return v.kind;
  if (v instanceof Made) return v.type;
  return typeof v === 'string' ? 'str' : 'na';
};
export const methodOf = (kind: string, name: string): string | null => { const full = `${kind}.${name}`; return kind !== 'na' && library.has(full) ? full : null; };
export { TA };
plain('app.item', 'tuple,n', (t, n) => (Array.isArray(t) ? t[n] : NaN));
add('app.hhmm', '', e => () => { const d = new Date(e.p.time[e.at] * 1000); return d.getUTCHours() * 100 + d.getUTCMinutes(); });
add('app.hhmmss', '', e => () => { const d = new Date(e.p.time[e.at] * 1000); return d.getUTCHours() * 10000 + d.getUTCMinutes() * 100; });
/** The high or low of this day until now */
add('app.sofar', 'what', (e, [what]) => { let best = NaN; const isHigh = what!() === 'high'; return () => { const v = isHigh ? e.p.high[e.at] : e.p.low[e.at]; best = isNewPeriod(e.p, 'day') || isNa(best) ? v : isHigh ? Math.max(best, v) : Math.min(best, v); return best; }; });
add('app.ama', 'source,factor', (_, [x, k]) => { let v = NaN; return () => { const s = x!(); v = isNa(v) ? s : v + k!() * (s - v); return v; }; });
bare(CLOCK, STYLES, SHAPES, DRAWN, ofTrade, ofOpen, VARIABLES, OLD_NAMES, OLD_CALLS, ALIASES);
