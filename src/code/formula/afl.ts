import { runScript } from '../pine/engine';
import type { Node } from '../pine/parse';
import { CodeError, CodeResult, RunInput, unsupported } from '../types';
import { ago, all, bb, bin, C, call, decl, dema, dmi, enter, flag, H, id, L, leave, macd, mean, Meanings, NA, not, num, O, pick, Reader, set, tema, text, tokenize, V, when } from './common';

/** AFL, of AmiBroker, and the formulas of MetaStock, which look much alike. */

const n = num;
const neg = (x: Node): Node => ({ t: 'un', op: '-', a: x });
const PRICES: Record<string, Node> = { c: C, close: C, o: O, open: O, h: H, high: H, l: L, low: L, v: V, volume: V, avg: id('hlc3') };
const fastK = (l: Node, k: Node) => call('ta.sma', [call('ta.stoch', [C, H, L, l]), k]);
/** Both languages look back with a negative number: Ref(C, -1) */
const ref = (x?: Node, back?: Node): Node => {
  if (!x || !back) throw new CodeError('“Ref” needs a value and a number of candles.');
  const raw = back.t === 'un' && back.op === '-' ? back.a : back.t === 'lit' && back.v === 0 ? n(0) : null;
  if (!raw) {
    if (back.t === 'lit') throw unsupported('“Ref” with a positive number looks at later candles. That can’t be known while trading, so the app does not run it.', back.line);
    return ago(x, neg(back));
  }
  return ago(x, raw);
};
const shared: Meanings = {
  ref, hhv: 'ta.highest', llv: 'ta.lowest', sum: 'math.sum', stdev: (x, l) => call('ta.stdev', [x, l]), cum: 'ta.cum', barssince: 'ta.barssince', abs: 'math.abs', sqrt: 'math.sqrt', log: 'math.log', exp: 'math.exp', max: 'app.max', min: 'app.min', round: 'math.round', int: 'int', floor: 'math.floor', ceil: 'math.ceil', sin: 'math.sin', cos: 'math.cos', sign: 'math.sign',
  hhvbars: (x, l) => neg(call('ta.highestbars', [x, l])), llvbars: (x, l) => neg(call('ta.lowestbars', [x, l])), obv: () => id('ta.obv'), tema: (x, l) => tema(x!, l!), dema: (x, l) => dema(x!, l!), pdi: l => dmi(l ?? n(14), 0), mdi: l => dmi(l ?? n(14), 1), adx: l => dmi(l ?? n(14), 2), cci: l => call('ta.cci', [id('hlc3'), l ?? n(14)]), mfi: l => call('ta.mfi', [id('hlc3'), l ?? n(14)]), atr: l => call('ta.atr', [l ?? n(14)]),
  sar: (a, b) => call('ta.sar', [a ?? n(0.02), a ?? n(0.02), b ?? n(0.2)]), highest: 'ta.max', lowest: 'ta.min', prec: 'math.round',
};
const AFL: Meanings = {
  ...shared, iif: (c, a, b) => pick(c!, a!, b!), cross: 'ta.crossover', ma: 'ta.sma', ema: 'ta.ema', wma: 'ta.wma', wilders: 'ta.rma', hma: 'ta.hma', ama: (x, k) => call('app.ama', [x, k]), median: 'ta.median', rsi: l => call('ta.rsi', [C, l ?? n(14)]), rsia: 'ta.rsi', macd: (a, b) => macd(C, a ?? n(12), b ?? n(26), n(9), 0), signal: (a, b, s) => macd(C, a ?? n(12), b ?? n(26), s ?? n(9), 1),
  bbandtop: (x, l, k) => bb(x ?? C, l ?? n(15), k ?? n(2)), bbandbot: (x, l, k) => bb(x ?? C, l ?? n(15), neg(k ?? n(2))), stochk: (l, k) => fastK(l ?? n(14), k ?? n(3)), stochd: (l, k, d) => call('ta.sma', [fastK(l ?? n(14), k ?? n(3)), d ?? n(3)]), roc: (x, l) => call('ta.roc', [x, l]), linearreg: (x, l) => call('ta.linreg', [x, l, n(0)]), linregslope: (x, l) => bin('-', call('ta.linreg', [x, l, n(0)]), call('ta.linreg', [x, l, n(1)])), correlation: 'ta.correlation',
  exrem: 'app.exrem', flip: 'app.flip', valuewhen: (c, x, k) => call('ta.valuewhen', [c, x, bin('-', k ?? n(1), n(1))]), hold: (c, l) => call('app.within', [c, l]), barindex: () => id('bar_index'), nz: 'nz', isnull: 'na', null: () => NA, percentrank: 'ta.percentrank', frac: x => bin('-', x!, call('int', [x])), timenum: () => call('app.hhmmss', []), datenum: () => bin('+', bin('+', bin('*', bin('-', id('year'), n(1900)), n(10000)), bin('*', id('month'), n(100))), id('dayofmonth')),
  dayofweek: () => bin('-', id('dayofweek'), n(1)), day: () => id('dayofmonth'), month: () => id('month'), year: () => id('year'), hour: () => id('hour'), minute: () => id('minute'), insideday: () => all(bin('<', H, ago(H, 1)), bin('>', L, ago(L, 1))), gapup: () => bin('>', L, ago(H, 1)), gapdown: () => bin('<', H, ago(L, 1)), name: () => id('syminfo.ticker'), interval: () => call('timeframe.in_seconds', []),
  trix: l => call('ta.roc', [call('ta.ema', [call('ta.ema', [call('ta.ema', [C, l ?? n(9)]), l ?? n(9)]), l ?? n(9)]), n(1)]), writeval: x => call('str.tostring', [x]), numtostr: x => call('str.tostring', [x]), strformat: x => (x?.t === 'lit' ? text(String(x.v).replace(/\s*[({\[]?%[-+.\d]*[a-z].*$/i, '')) : text('')), _section_name: () => text(''), _param_values: () => text(''), _default_name: () => text(''), encodecolor: () => text(''), tick: () => id('syminfo.mintick'),
};
const AFL_COLORS: Record<string, string> = { red: '#F23645', darkred: '#880E4F', green: '#22C55E', brightgreen: '#00E676', darkgreen: '#15803D', lime: '#84CC16', blue: '#2196F3', lightblue: '#90CAF9', darkblue: '#311B92', yellow: '#FDD835', orange: '#FF9800', lightorange: '#FFCC80', white: '#FFFFFF', black: '#787B86', pink: '#F48FB1', violet: '#9C27B0', aqua: '#00BCD4', turquoise: '#26A69A', gold: '#F59E0B', brown: '#8D6E63', grey50: '#787B86', lightgrey: '#B2B5BE', darkgrey: '#434651' };
const SKIPPED = ['_section_begin', '_section_end', 'setchartoptions', 'setoption', '_n', 'title', 'addcolumn', 'addtextcolumn', 'settradedelays', 'setbarsrequired', 'setformulaname', 'setsortcolumns', 'plotgrid', 'plotohlc', 'enabletextoutput', 'graphxspace', 'printf', 'setbacktestmode', 'alertif', 'setpositionsize', 'plottext', 'requesttimedrefresh', 'say', '_trace', 'plotforeign'];
const SIDES = ['buy', 'sell', 'short', 'cover'] as const;
const LABELS = { buy: 'Buy', sell: 'Sell', short: 'Short', cover: 'Cover' };

/** The words of a name that is put together */
const titleOf = (node?: Node): string => (!node ? '' : node.t === 'lit' ? String(node.v).replace(/\s*[({\[]?%[-+.\d]*[a-z].*$/i, '').trim() : node.t === 'bin' ? titleOf(node.a) || titleOf(node.b) : '');

class Afl extends Reader {
  private readonly vars = new Set<string>();
  private readonly funcs = new Set<string>();
  private readonly starts: Node[] = [];
  private plots = 0;
  private inputs = 0;
  private stops: Node[] = [];
  constructor(source: string) {
    super(tokenize(source, { language: 'AFL', comments: /^(?:\/\/.*|\/\*[\s\S]*?\*\/|#(?:include|pragma).*)/, ops: ['==', '!=', '>=', '<=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '+', '-', '*', '/', '%', '^', '=', '<', '>', '(', ')', '[', ']', '{', '}', ',', ';', '!', '&', '|', '.'], escapes: true }));
  }
  read(): Node[] {
    const body: Node[] = [];
    while (!this.isDone) body.push(...this.statement());
    const used = SIDES.filter(s => this.vars.has(s));
    const isStrategy = used.length > 0;
    // Exits come first, so that one candle can close a trade and open the other side
    const trades: Node[] = used.length === 0 ? [] : [
      ...(this.vars.has('sell') ? [when(id('v_sell'), [leave(true)])] : []), ...(this.vars.has('cover') ? [when(id('v_cover'), [leave(false)])] : []),
      ...(this.vars.has('buy') ? [when(all(id('v_buy'), ...(this.vars.has('sell') ? [not(id('v_sell'))] : [])), [enter(true)])] : []), ...(this.vars.has('short') ? [when(all(id('v_short'), ...(this.vars.has('cover') ? [not(id('v_cover'))] : [])), [enter(false)])] : []),
      ...this.stops, ...used.map(s => call('app.event', [id(`v_${s}`), text(LABELS[s]), text({ buy: 'buy', sell: 'close-buy', short: 'sell', cover: 'close-sell' }[s])])),
    ];
    return [call('app.title', [text(''), NA, flag(isStrategy)]), ...this.starts, ...body, ...trades];
  }
  private own(name: string) { return `v_${name.replace(/^~/, 'x')}`; }
  private block(): Node[] {
    if (!this.take('{')) return this.statement();
    const body: Node[] = [];
    while (!this.take('}')) { if (this.isDone) throw this.unexpected('“}” was expected'); body.push(...this.statement()); }
    return body;
  }
  private know(low: string) {
    if (this.vars.has(low)) return;
    this.vars.add(low);
    if (this.depth === 0) this.starts.push({ t: 'decl', names: [this.own(low)], keep: false, value: NA });
  }
  private statement(): Node[] { const made = this.single(); return [...this.given.splice(0), ...made]; }
  private single(): Node[] {
    const { line, low } = this.now;
    if (this.take(';')) return [];
    if (this.is('{')) return this.block();
    if (this.take('if')) { this.need('('); const c = this.expression(); this.need(')'); const a = this.block(); return [when(c, a, this.take('else') ? this.block() : null, line)]; }
    if (this.is('for', 'while', 'do')) throw unsupported('This code goes through the candles with a loop of its own. The app runs AFL formulas, not loops, so write it with functions such as ExRem, Flip, ValueWhen and Ref.', line);
    if (this.is('function', 'procedure')) return this.func(line);
    if (this.take('return')) { const value = this.is(';') ? NA : this.expression(); this.end(); return [value]; }
    if (this.take('local', 'global', 'static')) { do { const { low: name } = this.name(); this.vars.add(name); this.starts.push({ t: 'decl', names: [this.own(name)], keep: false, value: NA }); } while (this.take(',')); this.end(); return []; }
    if (this.now.k === 'id' && (['=', '+=', '-=', '*=', '/='].includes(this.peek().v) || (this.peek().v === '[' && SKIPPED.includes(low)))) {
      this.i++;
      const op = this.tokens[this.i++].v;
      if (['positionsize', 'buyprice', 'sellprice', 'shortprice', 'coverprice', 'maxpos', 'positionscore', 'title', 'filter', 'graphzorder', 'roundlotsize', 'ticksize', 'margindeposit', 'pointvalue', 'numcolumns'].includes(low)) { while (!this.isDone && !this.is(';')) this.i++; this.end(); return []; }
      const given = this.expression(); // a = b = c gives both the same
      this.end();
      const name = this.own(low);
      const value = op === '=' ? given : bin(op[0], id(name), given, line);
      const isNew = !this.vars.has(low);
      this.know(low);
      return [isNew && this.depth > 0 ? decl(name, value, line) : set(name, value, line)];
    }
    if (this.now.k !== 'id') throw this.unexpected('A statement was expected');
    if (low === 'plot' || low === 'plotshapes' || low === 'applystop') {
      this.i++;
      const args = this.args();
      this.end();
      return low === 'plot' ? this.plot(args, line) : low === 'plotshapes' ? [] : this.stop(args, line);
    }
    if (SKIPPED.includes(low)) { while (!this.isDone && !this.take(';')) this.i++; return []; }
    const value = this.expression();
    this.end();
    return [value];
  }
  private end() { if (!this.isDone && !this.is('}')) this.need(';'); }
  private depth = 0;
  private func(line: number): Node[] {
    this.i++;
    const { low: name } = this.name();
    this.need('(');
    const params: string[] = [];
    while (!this.take(')')) { params.push(this.name().low); this.take(','); }
    const before = [...this.vars];
    params.forEach(x => this.vars.add(x));
    this.funcs.add(name);
    this.depth++;
    const body = this.block();
    this.depth--;
    this.vars.clear();
    before.forEach(x => this.vars.add(x));
    return [{ t: 'func', name: `f_${name}`, params: params.map(x => ({ name: this.own(x), value: null })), body, isMethod: false, line }];
  }
  private plot(args: Node[], line: number): Node[] {
    const [value, title, color, style] = args;
    if (!value || (value.t === 'id' && value.name === 'close' && /candle|64|128/.test(JSON.stringify(style ?? '')))) return [];
    const shape = JSON.stringify(style ?? '');
    return [call('plot', [value, titleOf(title) ? text(titleOf(title)) : text(`Line ${++this.plots}`), color && (color.t === 'lit' || color.t === 'tern') ? color : text('#2196F3')], line, { style: id(/histogram/.test(shape) ? 'plot.style_histogram' : /area/.test(shape) ? 'plot.style_area' : /dots|noline/.test(shape) ? 'plot.style_circles' : 'plot.style_line') })];
  }
  private stop([type, mode, amount]: Node[], line: number): Node[] {
    const word = (x?: Node) => (x?.t === 'lit' ? String(x.v) : '');
    const kind = { stoptypeloss: 0, 0: 0, stoptypeprofit: 1, 1: 1, stoptypetrailing: 2, 2: 2 }[word(type)];
    const isPercent = ['stopmodepercent', '1'].includes(word(mode));
    if (kind === undefined || !(isPercent || ['stopmodepoint', '2'].includes(word(mode)))) { this.starts.push(call('app.note', [text('A stop after a number of candles (ApplyStop) is left out.')])); return []; }
    const size = isPercent ? bin('*', id('strategy.position_avg_price'), bin('/', amount, n(100))) : amount;
    this.stops.push(call('app.protect', [text(`stop${kind}`), ...[0, 1, 2].map(k => (k === kind ? size : NA))], line));
    return [];
  }
  private args(): Node[] {
    const args: Node[] = [];
    this.need('(');
    while (!this.take(')')) { args.push(this.expression()); if (!this.is(')')) this.need(','); }
    return args;
  }
  /** Plot( x = MA(C, 9) ) gives x its value on the way */
  private readonly given: Node[] = [];
  expression(): Node {
    const { line, low } = this.now;
    if (this.now.k !== 'id' || this.peek().v !== '=') return this.level(0);
    this.i += 2;
    const value = this.expression();
    this.know(low);
    this.given.push(set(this.own(low), value, line));
    return id(this.own(low), line);
  }
  private level(level: number): Node {
    const { line } = this.now;
    if (level === 0) { let a = this.level(1); while (this.take('or', '||', '|')) a = bin('or', a, this.level(1), line); return a; }
    if (level === 1) { let a = this.level(2); while (this.take('and', '&&', '&')) a = bin('and', a, this.level(2), line); return a; }
    if (level === 2) {
      if (this.take('not', '!')) return not(this.level(2));
      const a = this.level(3);
      if (this.is('==', '!=', '>', '<', '>=', '<=')) { const op = this.tokens[this.i++].v; return bin(op, a, this.level(3), line); }
      return a;
    }
    if (level === 3) { let a = this.level(4); while (this.is('+', '-')) { const op = this.tokens[this.i++].v; a = bin(op, a, this.level(4), line); } return a; }
    if (level === 4) { let a = this.level(5); while (this.is('*', '/', '%')) { const op = this.tokens[this.i++].v; a = bin(op, a, this.level(5), line); } return a; }
    if (this.take('-')) return neg(this.level(5));
    if (this.take('+')) return this.level(5);
    if (this.take('!')) return not(this.level(5));
    const a = this.primary();
    return this.take('^') ? call('math.pow', [a, this.level(5)], line) : a;
  }
  private primary(): Node {
    const token = this.now;
    const { line, low } = token;
    this.i++;
    if (token.k === 'num') return num(Number(token.v), line);
    if (token.k === 'str') return text(token.v, line);
    if (token.v === '(') { const e = this.expression(); this.need(')'); return e; }
    if (token.k !== 'id') { this.i--; throw this.unexpected('A value was expected'); }
    if (this.is('[')) throw unsupported('This asks for one candle by its number, such as Close[i]. The app runs AFL formulas, so use Ref instead.', line);
    if (this.funcs.has(low) && this.is('(')) return { t: 'call', fn: { t: 'id', name: `f_${low}` }, args: this.args().map(value => ({ value })), line };
    if (low === 'true' || low === 'false') return flag(low === 'true');
    if (['param', 'optimize', 'paramtoggle', 'paramlist', 'paramfield', 'paramcolor', 'paramstyle', 'paramstr'].includes(low)) return this.setting(low, line);
    if (this.vars.has(low) && !this.is('(')) return id(this.own(low), line);
    if (PRICES[low] && !this.is('(')) return { ...PRICES[low], line };
    if (/^color/.test(low)) return text(AFL_COLORS[low.slice(5)] ?? (this.is('(') ? (this.args(), '#2196F3') : '#2196F3'));
    if (/^(?:style|shape|stoptype|stopmode|sigscaled|scorenorotate)/.test(low)) return text(low);
    if (['timeframeset', 'timeframecompress', 'timeframeexpand', 'foreign', 'setforeign', 'createobject', 'zig', 'peak', 'trough', 'peakbars', 'troughbars', 'lastvalue', 'staticvarget', 'beginvalue'].includes(low)) {
      throw unsupported(['zig', 'peak', 'trough', 'peakbars', 'troughbars', 'lastvalue'].includes(low) ? `“${token.v}” looks at later candles, so it changes its past. That can’t be known while trading, so the app does not run it.` : `“${token.v}” can’t be run yet.`, line);
    }
    const known = AFL[low];
    if (!known) throw this.is('(') ? unsupported(`I don’t know the function “${token.v}”.`, line) : new CodeError(`“${token.v}” is used before it gets a value.`, 'wrong', line);
    return mean(known, this.is('(') ? this.args() : [], line);
  }
  private setting(kind: string, line: number): Node {
    const args = this.args();
    const [title, value, min, max] = args;
    const name = `in_${++this.inputs}`;
    const made = kind === 'paramtoggle' ? call('input.bool', [bin('!=', args[2] ?? n(0), n(0)), title], line) : kind === 'paramfield' ? call('input.source', [C, title], line) : kind === 'paramcolor' || kind === 'paramstyle' ? (value ?? text('#2196F3')) : kind === 'paramlist' || kind === 'paramstr' ? call('input.string', [value?.t === 'lit' ? text(String(value.v).split(/[|,]/)[0]) : text(''), title], line)
      : call(value?.t === 'lit' && Number.isInteger(value.v) && !(args[4]?.t === 'lit' && !Number.isInteger(args[4].v)) ? 'input.int' : 'input.float', [value, title], line, { minval: min, maxval: max });
    if (made.t === 'lit') return made;
    this.starts.push(decl(name, made, line));
    return id(name, line);
  }
}
export const runAfl = (input: RunInput): CodeResult => runScript({ version: 0, body: new Afl(input.text).read() }, input);

// --- MetaStock ----------------------------------------------------------------

const METASTOCK: Meanings = {
  ...shared, if: (c, a, b) => pick(c!, a!, b!), cross: 'ta.crossover', rsi: l => call('ta.rsi', [C, l ?? n(14)]), macd: () => macd(C, n(12), n(26), n(9), 0), stoch: (l, k) => fastK(l ?? n(5), k ?? n(3)), valuewhen: (k, c, x) => call('ta.valuewhen', [c, x, bin('-', k ?? n(1), n(1))]), alert: (c, l) => call('app.within', [c, l]), power: 'math.pow', frac: x => bin('-', x!, call('int', [x])), typical: () => id('hlc3'), typ: () => id('hlc3'), mp: () => id('hl2'), wc: () => id('hlcc4'), atr: l => call('ta.atr', [l ?? n(14)]), linearreg: (x, l) => call('ta.linreg', [x, l, n(0)]),
  linregslope: (x, l) => bin('-', call('ta.linreg', [x, l, n(0)]), call('ta.linreg', [x, l, n(1)])), willr: l => call('ta.wpr', [l]), mo: l => bin('*', bin('/', C, ago(C, l!)), n(100)), cmo: (x, l) => call('ta.cmo', [x, l]), wilders: 'ta.rma', month: () => id('month'), dayofweek: () => bin('-', id('dayofweek'), n(1)), year: () => id('year'), dayofmonth: () => id('dayofmonth'), hour: () => id('hour'), minute: () => id('minute'), vol: (x, l) => call('ta.stdev', [x, l]), var: (x, l) => call('ta.variance', [x, l]), neg: x => neg(x!), var2: 'ta.variance',
};
const AVERAGES: Record<string, string> = { s: 'ta.sma', simple: 'ta.sma', e: 'ta.ema', exponential: 'ta.ema', w: 'ta.wma', weighted: 'ta.wma', vol: 'ta.vwma', volumeadjusted: 'ta.vwma', wilders: 'ta.rma' };

class MetaStock extends Reader {
  private readonly vars = new Set<string>();
  private readonly starts: Node[] = [];
  private readonly lines: Node[] = [];
  private inputs = 0;
  private making = '';
  constructor(source: string) {
    super(tokenize(source, { language: 'MetaStock', comments: /^(?:\{[^}]*\}|\/\/.*)/, ops: [':=', '<>', '>=', '<=', '+', '-', '*', '/', '=', '<', '>', '(', ')', ',', ';', ':', '^', '"'] }));
  }
  read(): Node[] {
    const sides: Partial<Record<(typeof SIDES)[number], Node>> = {};
    const body: Node[] = [];
    while (!this.isDone) {
      if (this.take(';')) continue;
      const side = (['enter long', 'buy'] as const).some(w => this.phrase(`${w} :`)) ? 'buy' : ['close long', 'exit long', 'sell'].some(w => this.phrase(`${w} :`)) ? 'sell' : ['enter short', 'sell short'].some(w => this.phrase(`${w} :`)) ? 'short' : ['close short', 'exit short', 'buy to cover'].some(w => this.phrase(`${w} :`)) ? 'cover' : null;
      if (side) { const { body: own, last } = this.formula(body); body.push(...own); if (last) sides[side] = last; continue; }
      const { line, v, low } = this.now;
      if (this.now.k === 'id' && this.peek().v === ':=') { body.push(this.give(low, line)); continue; }
      const value = this.expression();
      this.take(';');
      this.lines.push(call('plot', [value, text(v.length > 1 && value.t === 'id' ? v : `Line ${this.lines.length + 1}`), text(['#2196F3', '#F59E0B', '#A855F7', '#14B8A6'][this.lines.length % 4])], line));
    }
    const has = Object.keys(sides).length > 0;
    return [call('app.title', [text(''), NA, flag(has)]), ...this.starts, ...body, ...this.lines,
      ...(sides.sell ? [when(sides.sell, [leave(true)])] : []), ...(sides.cover ? [when(sides.cover, [leave(false)])] : []), ...(sides.buy ? [when(sides.buy, [enter(true)])] : []), ...(sides.short ? [when(sides.short, [enter(false)])] : [])];
  }
  /** The lines under a heading such as “Enter Long:”. The last value is the signal. */
  private formula(_: Node[]): { body: Node[]; last: Node | null } {
    const body: Node[] = [];
    let last: Node | null = null;
    while (!this.isDone && !(this.now.k === 'id' && /^(?:enter|close|exit|buy|sell)$/.test(this.now.low) && (this.peek().v === ':' || this.peek(2).v === ':' || this.peek(3).v === ':'))) {
      if (this.take(';')) continue;
      if (this.now.k === 'id' && this.peek().v === ':=') body.push(this.give(this.now.low, this.now.line)); else last = this.expression();
    }
    return { body, last };
  }
  private give(low: string, line: number): Node {
    this.i += 2;
    this.making = low;
    const value = this.expression();
    this.making = '';
    this.take(';');
    this.vars.add(low);
    return decl(`v_${low}`, value, line);
  }
  expression(): Node { return this.level(0); }
  private level(level: number): Node {
    const { line } = this.now;
    if (level === 0) { let a = this.level(1); while (this.take('or')) a = bin('or', a, this.level(1), line); return a; }
    if (level === 1) { let a = this.level(2); while (this.take('and')) a = bin('and', a, this.level(2), line); return a; }
    if (level === 2) { if (this.take('not')) return not(this.level(2)); const a = this.level(3); if (this.is('=', '<>', '>', '<', '>=', '<=')) { const op = this.tokens[this.i++].v; return bin(op === '=' ? '==' : op === '<>' ? '!=' : op, a, this.level(3), line); } return a; }
    if (level === 3) { let a = this.level(4); while (this.is('+', '-')) { const op = this.tokens[this.i++].v; a = bin(op, a, this.level(4), line); } return a; }
    if (level === 4) { let a = this.level(5); while (this.is('*', '/')) { const op = this.tokens[this.i++].v; a = bin(op, a, this.level(5), line); } return a; }
    if (this.take('-')) return neg(this.level(5));
    const a = this.primary();
    return this.take('^') ? call('math.pow', [a, this.level(5)], line) : a;
  }
  private primary(): Node {
    const token = this.now;
    const { line, low } = token;
    this.i++;
    if (token.k === 'num') return num(Number(token.v), line);
    if (token.k === 'str') return text(token.v, line);
    if (token.v === '(') { const e = this.expression(); this.need(')'); return e; }
    if (token.k !== 'id') { this.i--; throw this.unexpected('A value was expected'); }
    if (this.vars.has(low)) return id(`v_${low}`, line);
    // What this line was one candle ago
    if (low === 'prev' && this.making) return call('nz', [ago(id(`v_${this.making}`), 1)], line);
    if (PRICES[low] && low !== 'avg') return { ...PRICES[low], line };
    if (['true', 'false'].includes(low)) return flag(low === 'true');
    if (['zig', 'peak', 'trough', 'lastvalue', 'peakbars', 'troughbars'].includes(low)) throw unsupported(`“${token.v}” looks at later candles, so it changes its past. That can’t be known while trading, so the app does not run it.`, line);
    if (low === 'security' || low === 'fml' || low === 'fmlvar') throw unsupported(`“${token.v}” uses another ${low === 'security' ? 'market' : 'formula'}. Paste what it works out into the code.`, line);
    const args: Node[] = [];
    const words: string[] = [];
    if (this.take('(')) while (!this.take(')')) {
      const only = this.now.k === 'id' && [',', ')'].includes(this.peek().v) && !PRICES[this.now.low] && !this.vars.has(this.now.low) && !METASTOCK[this.now.low] && this.now.low !== 'prev' ? this.now.low : '';
      words.push(only || (this.now.k === 'id' ? this.now.low : ''));
      if (only) { this.i++; args.push(text(only)); } else args.push(this.expression());
      if (!this.is(')')) this.need(',');
    }
    if (low === 'input') {
      const name = `in_${++this.inputs}`;
      const value = args[3] ?? args[1];
      this.starts.push(decl(name, call(value?.t === 'lit' && Number.isInteger(value.v) ? 'input.int' : 'input.float', [value, args[0]], line, { minval: args[1], maxval: args[2] }), line));
      return id(name, line);
    }
    if (low === 'mov') { const kind = AVERAGES[words[2] || 's']; if (!kind) throw unsupported(`I don’t know the kind of average “${words[2]}”.`, line); return call(kind, args.slice(0, 2), line); }
    if (low === 'bbandtop' || low === 'bbandbot') return bb(args[0], args[1], low === 'bbandtop' ? args[3] : neg(args[3]));
    if (low === 'roc') return words[2] === '$' || words[2]?.startsWith('p') ? call('ta.change', args.slice(0, 2), line) : call('ta.roc', args.slice(0, 2), line);
    const known = METASTOCK[low];
    if (!known) throw unsupported(`I don’t know “${token.v}”.`, line);
    return mean(known, args, line);
  }
}
export const runMetaStock = (input: RunInput): CodeResult => runScript({ version: 0, body: new MetaStock(input.text).read() }, input);
