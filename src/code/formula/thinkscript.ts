import { runScript } from '../pine/engine';
import type { Node } from '../pine/parse';
import { bare, CodeError, CodeResult, RunInput, unsupported } from '../types';
import { ago, all, Arg, bb, bin, C, call, decl, dmi, enter, flag, H, id, item, L, leave, macd, NA, not, num, pick, Reader, set, text, tokenize, V, when } from './common';

/** thinkScript, of thinkorswim. */

const PRICES: Record<string, Node> = { open: id('open'), high: H, low: L, close: C, volume: V, hl2: id('hl2'), hlc3: id('hlc3'), ohlc4: id('ohlc4'), last: C, vwap: id('ta.vwap') };
const FRAMES: Record<string, string> = { min: '1', two_min: '2', three_min: '3', five_min: '5', ten_min: '10', fifteen_min: '15', twenty_min: '20', thirty_min: '30', hour: '60', two_hours: '120', four_hours: '240', day: 'D', two_days: '2D', three_days: '3D', four_days: '4D', week: 'W', month: 'M' };
const COLORS: Record<string, string> = { red: '#F23645', dark_red: '#880E4F', light_red: '#FF8A80', green: '#22C55E', dark_green: '#15803D', light_green: '#86EFAC', blue: '#2196F3', cyan: '#00BCD4', magenta: '#E040FB', yellow: '#FDD835', orange: '#FF9800', dark_orange: '#E65100', light_orange: '#FFCC80', white: '#FFFFFF', black: '#363A45', gray: '#787B86', light_gray: '#B2B5BE', dark_gray: '#434651', pink: '#F48FB1', lime: '#84CC16', violet: '#9C27B0', plum: '#9C27B0', uptick: '#22C55E', downtick: '#EF4444' };
const zero = num(0);
const average = (type: string): string => ({ simple: 'ta.sma', exponential: 'ta.ema', weighted: 'ta.wma', wilders: 'ta.rma', hull: 'ta.hma' }[type] ?? 'ta.sma');

/** Functions with the names of their values, and what each of them is when it is left out */
type Known = [names: string, defaults: (Node | undefined)[], make: (...a: Node[]) => Node];
const one = (name: string, defaults: (Node | undefined)[] = []): Known => ['data,length', defaults, (...a) => call(name, a)];
const n = num;
const stoch = (k: Node, d: Node, which: 'k' | 'd', slow: Node = n(3)): Node => { const fast = call('ta.stoch', [C, H, L, k]); const full = call('ta.sma', [fast, slow]); return which === 'k' ? full : call('ta.sma', [full, d]); };
const KNOWN: Record<string, Known> = {
  average: one('ta.sma', [, n(12)]), simplemovingavg: ['price,length,displace', [C, n(9), zero], (p, l) => call('ta.sma', [p, l])], movavgexponential: ['price,length,displace', [C, n(9), zero], (p, l) => call('ta.ema', [p, l])], movavgweighted: ['price,length', [C, n(9)], (p, l) => call('ta.wma', [p, l])],
  expaverage: one('ta.ema', [, n(12)]), wildersaverage: one('ta.rma'), wildersaverages: one('ta.rma'), wma: one('ta.wma', [, n(9)]), hullmovingavg: ['price,length', [C, n(20)], (p, l) => call('ta.hma', [p, l])],
  highest: one('ta.highest', [, n(12)]), lowest: one('ta.lowest', [, n(12)]), sum: one('math.sum', [, n(12)]), stdev: one('ta.stdev', [, n(12)]), standarddeviation: one('ta.stdev', [, n(12)]), inertia: one('ta.linreg', [, n(12)]), linearregcurve: ['price,length', [C, n(9)], (p, l) => call('ta.linreg', [p, l, zero])],
  totalsum: one('ta.cum'), entryprice: ['', [], () => id('strategy.position_avg_price')], truerange: ['high,close,low', [H, C, L], () => id('ta.tr')], atr: ['length,averagetype', [n(14), text('wilders')], (l, t) => call(average(t.t === 'lit' ? String(t.v) : ''), [id('ta.tr'), l])],
  rsi: ['length,overbought,oversold,price,averagetype', [n(14), n(70), n(30), C], (l, _a, _b, p) => call('ta.rsi', [p, l])], cci: ['length', [n(14)], l => call('ta.cci', [id('hlc3'), l])], momentum: ['price,length', [C, n(12)], (p, l) => call('ta.change', [p, l])], rateofchange: ['length,price', [n(14), C], (l, p) => call('ta.roc', [p, l])],
  adx: ['length', [n(14)], l => dmi(l, 2)], diplus: ['length', [n(14)], l => dmi(l, 0)], diminus: ['length', [n(14)], l => dmi(l, 1)], moneyflowindex: ['length', [n(14)], l => call('ta.mfi', [id('hlc3'), l])], onbalancevolume: ['', [], () => id('ta.obv')], parabolicsar: ['accelerationfactor,accelerationlimit', [n(0.02), n(0.2)], (a, b) => call('ta.sar', [a, a, b])],
  absvalue: one('math.abs'), sqrt: one('math.sqrt'), sqr: ['x', [], x => bin('*', x, x)], power: one('math.pow'), log: one('math.log'), lg: one('math.log10'), exp: one('math.exp'), floor: one('math.floor'), ceil: one('math.ceil'), sign: one('math.sign'), sin: one('math.sin'), cos: one('math.cos'), tan: one('math.tan'), atan: one('math.atan'),
  max: one('math.max'), min: one('math.min'), round: ['number,numberofdigits', [, n(2)], (x, d) => call('math.round', [x, d])], rounddown: ['number,numberofdigits', [, zero], x => call('math.floor', [x])], roundup: ['number,numberofdigits', [, zero], x => call('math.ceil', [x])], roundtickSize: one('math.round_to_mintick'), isnan: one('na'), random: ['', [], () => call('math.random', [zero, n(1)])],
  barnumber: ['', [], () => bin('+', id('bar_index'), n(1))], ticksize: ['', [], () => id('syminfo.mintick')], tickvalue: ['', [], () => id('syminfo.mintick')], getvalue: ['dynamicindex,offset', [], (x, o) => ago(x, o)], crosses: ['data1,data2,direction', [, , text('any')], (a, b, d) => call(d.t === 'lit' && /above/.test(String(d.v)) ? 'ta.crossover' : d.t === 'lit' && /below/.test(String(d.v)) ? 'ta.crossunder' : 'ta.cross', [a, b])],
  between: ['data,low,high', [], (x, a, b) => all(bin('>=', x, a), bin('<=', x, b))], if: ['condition,a,b', [], (c, a, b) => pick(c, a, b)], getday: ['', [], () => bin('+', id('weekofyear'), zero)], getdayofweek: ['date', [], () => pick(bin('==', id('dayofweek'), n(1)), n(7), bin('-', id('dayofweek'), n(1)))], getyear: ['', [], () => id('year')], getmonth: ['', [], () => id('month')], getdayofmonth: ['date', [], () => id('dayofmonth')],
  getyyyymmdd: ['', [], () => bin('+', bin('+', bin('*', id('year'), n(10000)), bin('*', id('month'), n(100))), id('dayofmonth'))], gettime: ['', [], () => id('time')], secondsfromtime: ['time', [], t => seconds(t, 1)], secondstilltime: ['time', [], t => seconds(t, -1)], getaggregationperiod: ['', [], () => bin('*', call('timeframe.in_seconds', []), n(1000))],
  stochasticfull: ['over_bought,over_sold,kperiod,dperiod,priceh,pricel,pricec,slowing_period', [n(80), n(20), n(10), n(10), H, L, C, n(3)], (_a, _b, k, _d, _h, _l, _c, s) => stoch(k, n(1), 'k', s)], stochasticslow: ['over_bought,over_sold,kperiod,dperiod', [n(80), n(20), n(10), n(10)], (_a, _b, k) => stoch(k, n(1), 'k')], stochasticfast: ['over_bought,over_sold,kperiod,dperiod', [n(80), n(20), n(10), n(3)], (_a, _b, k) => stoch(k, n(1), 'k', n(1))],
  macd: ['fastlength,slowlength,macdlength,averagetype', [n(12), n(26), n(9)], (a, b, s) => macd(C, a, b, s, 0)], bollingerbands: ['price,displace,length,num_dev_dn,num_dev_up', [C, zero, n(20), n(-2), n(2)], (p, _d, l) => call('ta.sma', [p, l])], keltnerchannels: ['displace,factor,length,price', [zero, n(1.5), n(20), C], (_d, _f, l, p) => call('ta.sma', [p, l])], supertrend: ['atrmult,natr', [n(1), n(4)], (m, l) => item(call('ta.supertrend', [m, l]), 0)], donchianchannel: ['length', [n(20)], l => call('ta.highest', [H, l])],
};
/** Lines of a study that are asked for by name, as in MACD().Diff */
const PARTS: Record<string, (...a: Node[]) => Node> = {
  'macd.value': (a, b, s) => macd(C, a, b, s, 0), 'macd.avg': (a, b, s) => macd(C, a, b, s, 1), 'macd.diff': (a, b, s) => macd(C, a, b, s, 2),
  'bollingerbands.upperband': (p, _d, l, _lo, up) => bb(p, l, up), 'bollingerbands.lowerband': (p, _d, l, lo) => bb(p, l, lo), 'bollingerbands.midline': (p, _d, l) => call('ta.sma', [p, l]),
  'keltnerchannels.upper_band': (_d, f, l, p) => bin('+', call('ta.sma', [p, l]), bin('*', f, call('ta.sma', [id('ta.tr'), l]))), 'keltnerchannels.lower_band': (_d, f, l, p) => bin('-', call('ta.sma', [p, l]), bin('*', f, call('ta.sma', [id('ta.tr'), l]))),
  'stochasticfull.fullk': (_a, _b, k, _d, _h, _l, _c, s) => stoch(k, n(1), 'k', s), 'stochasticfull.fulld': (_a, _b, k, d, _h, _l, _c, s) => stoch(k, d, 'd', s), 'stochasticslow.slowk': (_a, _b, k) => stoch(k, n(1), 'k'), 'stochasticslow.slowd': (_a, _b, k, d) => stoch(k, d, 'd'), 'stochasticfast.fastk': (_a, _b, k) => stoch(k, n(1), 'k', n(1)), 'stochasticfast.fastd': (_a, _b, k, d) => stoch(k, d, 'd', n(1)),
  'donchianchannel.upperband': l => call('ta.highest', [H, l]), 'donchianchannel.lowerband': l => call('ta.lowest', [L, l]), 'dmi.di+': l => dmi(l, 0), 'dmi.di-': l => dmi(l, 1),
};
const seconds = (t: Node, sign: number): Node => {
  // Times are those of New York
  const now = bin('+', bin('*', call('hour', [id('time'), text('America/New_York')]), n(3600)), bin('*', call('minute', [id('time'), text('America/New_York')]), n(60)));
  const then = bin('+', bin('*', call('math.floor', [bin('/', t, n(100))]), n(3600)), bin('*', bin('%', t, n(100)), n(60)));
  return sign > 0 ? bin('-', now, then) : bin('-', then, now);
};
const SKIPPED = ['addlabel', 'addcloud', 'addverticalline', 'assignpricecolor', 'assignbackgroundcolor', 'globalcolor', 'hideprice', 'hidevolume', 'playsound'];

interface Study { inputs: { name: string; value: Node }[]; body: Node[]; plots: string[] }

class Thinkscript extends Reader {
  readonly body: Node[] = [];
  private readonly known = new Set<string>();
  private readonly plots = new Map<string, { title: string; line: number; style: string; color: string | null; isHidden: boolean }>();
  private readonly scripts = new Map<string, Study>();
  private readonly words = new Map<string, string[]>();
  private making = '';
  private isLower = false;
  private hasOrders = false;
  private copies = 0;
  constructor(source: string) {
    super(tokenize(source, { language: 'thinkScript', comments: /^(?:#.*|\/\/.*)/, ops: ['==', '!=', '<>', '>=', '<=', '&&', '||', '+', '-', '*', '/', '%', '=', '<', '>', '(', ')', '[', ']', '{', '}', ',', ';', ':', '.', '!'] }));
  }

  read(): Node[] {
    while (!this.isDone) this.body.push(...this.statement());
    this.plots.forEach(({ title, line, style, color, isHidden }, name) => {
      const value = id(name);
      if (/arrow|boolean|wedge/.test(style)) {
        const isUp = /up/.test(style);
        const isDown = /down/.test(style);
        this.body.push(call('plotshape', [value, text(title), id(isUp ? 'shape.triangleup' : isDown ? 'shape.triangledown' : 'shape.circle'), id(isUp ? 'location.belowbar' : 'location.abovebar'), text(color ?? (isUp ? '#22C55E' : isDown ? '#EF4444' : '#2196F3'))], line));
      } else this.body.push(call('plot', [value, text(title), text(color ?? '#2196F3')], line, { style: id(/histogram/.test(style) ? 'plot.style_histogram' : /points/.test(style) ? 'plot.style_circles' : 'plot.style_line'), display: isHidden ? id('display.none') : undefined }));
    });
    return [call('app.title', [text(''), flag(!this.isLower), flag(this.hasOrders)]), ...this.body];
  }

  private statement(): Node[] {
    const { line } = this.now;
    if (this.take(';')) return [];
    if (this.take('declare')) { const what = this.name().low; if (['lower', 'on_volume'].includes(what)) this.isLower = true; while (!this.take(';')) this.i++; return []; }
    if (this.take('input')) return this.input(line);
    if (this.take('def', 'rec', 'plot')) return this.define(this.tokens[this.i - 1].low === 'plot', line);
    if (this.is('script') && this.peek().k === 'id' && this.peek(2).v === '{') return this.script(line);
    if (this.is('if') ) return this.condition(line);
    if (this.now.k !== 'id') throw this.unexpected('A statement was expected');
    const name = this.now.low;
    // Plot.SetDefaultColor(...)
    if (this.peek().v === '.' && this.plots.has(this.local(name))) return this.look(this.local(name));
    if (this.peek().v === '=' && this.known.has(this.local(name))) { this.i += 2; this.making = this.local(name); const value = this.expression(); this.making = ''; this.end(); return [set(this.local(name), value, line)]; }
    if (name === 'addorder') return this.order(line);
    if (name === 'alert') { this.i++; const [c, said] = this.args(); this.end(); return [call('app.event', [c.value, said?.value.t === 'lit' ? said.value : text('Alert')], line)]; }
    if (name === 'addchartbubble') { this.i++; const a = this.args(); this.end(); const label = a.find(x => x.name === 'text')?.value ?? a[2]?.value; return a[0] && label?.t === 'lit' ? [call('app.event', [a[0].value, label], line)] : []; }
    if (name === 'profile' || SKIPPED.includes(name)) { let d = 0; while (!this.isDone && !(d === 0 && this.is(';'))) { if (this.now.v === '(') d++; if (this.now.v === ')') d--; this.i++; } this.take(';'); return []; }
    throw new CodeError(`“${this.now.v}” is not a statement that I know.`, 'unsupported', line);
  }
  private end() { if (!this.isDone && !this.is('}')) this.need(';'); }
  private local(name: string) { return `v_${name}`; }

  private input(line: number): Node[] {
    const token = this.name();
    const name = this.local(token.low);
    this.known.add(name);
    this.need('=');
    let value: Node;
    let options: Node | undefined;
    if (this.take('{')) {
      // {default yes, no}
      const words: string[] = [];
      let start = '';
      while (!this.take('}')) { const isStart = this.take('default'); const w = this.tokens[this.i++].v; words.push(w); if (isStart || !start) start = w; this.take(','); }
      value = text(start);
      options = { t: 'tuple', items: words.map(w => text(w)) };
      this.words.set(name, words.map(w => w.toLowerCase()));
    } else value = this.expression();
    this.end();
    const title = text(token.v);
    const simple = value.t === 'lit' ? value.v : value.t === 'un' && value.a.t === 'lit' ? -value.a.v : undefined;
    const made = typeof simple === 'number' ? call(Number.isInteger(simple) && !/\./.test(String(this.tokens[this.i - 2]?.v)) ? 'input.int' : 'input.float', [value, title], line) : typeof simple === 'boolean' ? call('input.bool', [value, title], line) : typeof simple === 'string' ? call('input.string', [value, title], line, { options })
      : value.t === 'id' ? call('input.source', [value, title], line) : value;
    return [decl(name, made, line)];
  }

  private define(isPlot: boolean, line: number): Node[] {
    const made: Node[] = [];
    do {
      const token = this.name();
      const name = this.local(token.low);
      this.known.add(name);
      if (isPlot) this.plots.set(name, { title: token.v, line, style: '', color: null, isHidden: false });
      if (!this.take('=')) { made.push({ t: 'decl', names: [name], keep: false, value: NA, line }); continue; }
      const before = this.making;
      this.making = name;
      made.push(decl(name, this.expression(), line));
      this.making = before;
    } while (this.take(','));
    this.end();
    return made;
  }

  private script(line: number): Node[] {
    this.i++;
    const name = this.name().low;
    this.need('{');
    const [known, plots] = [new Set(this.known), new Map(this.plots)];
    this.known.clear();
    this.plots.clear();
    const inputs: Study['inputs'] = [];
    const body: Node[] = [];
    while (!this.take('}')) {
      if (this.isDone) throw new CodeError('A script { … } is not closed.', 'wrong', line);
      if (this.take('input')) { const own = this.local(this.name().low); this.known.add(own); this.need('='); inputs.push({ name: own, value: this.expression() }); this.end(); }
      else body.push(...this.statement());
    }
    this.scripts.set(name, { inputs, body, plots: [...this.plots.keys()] });
    this.known.clear(); known.forEach(k => this.known.add(k));
    this.plots.clear(); plots.forEach((v, k) => this.plots.set(k, v));
    return [];
  }

  private block(): Node[] {
    if (!this.take('{')) return this.statement();
    const body: Node[] = [];
    while (!this.take('}')) { if (this.isDone) throw this.unexpected('“}” was expected'); body.push(...this.statement()); }
    return body;
  }
  private condition(line: number): Node[] {
    this.need('if');
    const c = this.expression();
    this.take('then');
    const a = this.block();
    let b: Node[] | null = null;
    if (this.take('else')) b = this.is('if') ? this.condition(line) : this.block();
    return [when(c, a, b, line)];
  }

  private look(name: string): Node[] {
    const plot = this.plots.get(name)!;
    this.i += 2;
    const does = this.name().low;
    const start = this.i;
    let d = 0;
    do { if (this.now.v === '(') d++; if (this.now.v === ')') d--; this.i++; } while (d > 0 && !this.isDone);
    const words = this.tokens.slice(start, this.i).map(t => t.low);
    this.take(';');
    if (does === 'setpaintingstrategy') plot.style = words.find(w => /_|line|histogram|points|squares|triangles|arrow/.test(w) && w !== 'paintingstrategy') ?? '';
    if (does === 'setdefaultcolor') plot.color = words.map(w => COLORS[w]).find(Boolean) ?? null;
    if (does === 'hide') plot.isHidden = true;
    return [];
  }

  private order(line: number): Node[] {
    this.i++;
    const args = this.args();
    this.end();
    const kind = args[0]?.value.t === 'lit' ? String(args[0].value.v) : '';
    const c = (args.find(a => a.name === 'condition') ?? args[1])?.value ?? flag(true);
    this.hasOrders = true;
    const size = id('strategy.position_size');
    switch (kind) {
      case 'buy_auto': return [when(c, [enter(true, line)])];
      case 'sell_auto': return [when(c, [enter(false, line)])];
      case 'buy_to_open': return [when(all(c, bin('>=', size, n(0))), [enter(true, line)])];
      case 'sell_to_open': return [when(all(c, bin('<=', size, n(0))), [enter(false, line)])];
      case 'sell_to_close': return [when(c, [leave(true, line)])];
      case 'buy_to_close': return [when(c, [leave(false, line)])];
      default: throw new CodeError('An order needs a type, such as OrderType.BUY_TO_OPEN.', 'wrong', line);
    }
  }

  private args(): Arg[] {
    const args: Arg[] = [];
    this.need('(');
    while (!this.take(')')) {
      let name: string | undefined;
      if (this.now.k === 'id' && this.peek().v === '=') { name = this.now.low; this.i += 2; }
      else if (this.now.k === 'str' && this.peek().v === '=') { name = this.now.low.replace(/ /g, '_'); this.i += 2; }
      args.push({ name, value: this.expression(name === undefined && args.length >= 2) });
      if (!this.is(')')) this.need(',');
    }
    return args;
  }

  /** In an order the price can be that of the next candle, which is where it is filled anyway. */
  private mayLookAhead = false;
  expression(mayLookAhead = false): Node {
    const before = this.mayLookAhead;
    this.mayLookAhead = mayLookAhead;
    const made = this.is('if') ? this.choice() : this.is('fold') ? this.fold() : this.is('switch') ? (() => { throw unsupported('“switch” in thinkScript can’t be run yet. Write it with if … then … else.', this.now.line); })() : this.level(0);
    this.mayLookAhead = before;
    return made;
  }
  private choice(): Node {
    const { line } = this.now;
    this.need('if');
    const c = this.expression();
    this.need('then');
    const a = this.expression();
    this.need('else');
    return { t: 'tern', c, a, b: this.expression(), line };
  }
  private fold(): Node {
    const { line } = this.now;
    this.need('fold');
    const i = this.local(this.name().low);
    this.need('=');
    const from = this.expression();
    this.need('to');
    const to = this.expression();
    const sum = this.take('with') ? this.local(this.name().low) : 'v__sum';
    const start = this.take('=') ? this.expression() : n(0);
    this.known.add(i); this.known.add(sum);
    const goesOn = this.take('while') ? this.expression() : null;
    this.need('do');
    const value = this.expression();
    // The end is not part of it, as in thinkScript itself
    return when(flag(true), [decl(sum, start), when(bin('>', to, from), [{ t: 'for', v: i, from, to: bin('-', to, n(1)), by: null, body: [...(goesOn ? [when(not(goesOn), [{ t: 'break' }])] : []), set(sum, value)], line }]), id(sum)], null, line);
  }

  private level(level: number): Node {
    const { line } = this.now;
    if (level === 0) { let a = this.level(1); while (this.take('or', '||')) a = bin('or', a, this.level(1), line); return a; }
    if (level === 1) { let a = this.level(2); while (this.take('and', '&&')) a = bin('and', a, this.level(2), line); return a; }
    if (level === 2) { if (this.take('not')) return not(this.level(2)); return this.compare(); }
    if (level === 3) { let a = this.level(4); while (this.is('+', '-')) { const op = this.tokens[this.i++].v; a = bin(op, a, this.level(4), line); } return a; }
    if (level === 4) { let a = this.unary(); while (this.is('*', '/', '%')) { const op = this.tokens[this.i++].v; a = bin(op, a, this.unary(), line); } return a; }
    return this.unary();
  }
  private compare(): Node {
    const { line } = this.now;
    const a = this.level(3);
    const made = (() => {
      if (this.phrase('crosses above')) return call('ta.crossover', [a, this.level(3)], line);
      if (this.phrase('crosses below')) return call('ta.crossunder', [a, this.level(3)], line);
      if (this.take('crosses')) return call('ta.cross', [a, this.level(3)], line);
      if (this.take('between')) { const low = this.level(3); this.need('and'); return all(bin('>=', a, low), bin('<=', a, this.level(3))); }
      if (this.phrase('is greater than or equal to')) return bin('>=', a, this.level(3), line);
      if (this.phrase('is less than or equal to')) return bin('<=', a, this.level(3), line);
      if (this.phrase('is greater than')) return bin('>', a, this.level(3), line);
      if (this.phrase('is less than')) return bin('<', a, this.level(3), line);
      if (this.phrase('is equal to') || this.take('equals')) return bin('==', a, this.level(3), line);
      if (this.phrase('is not equal to')) return bin('!=', a, this.level(3), line);
      if (this.phrase('is true')) return a;
      if (this.phrase('is false')) return not(a);
      if (this.is('==', '=', '!=', '<>', '>', '<', '>=', '<=')) {
        const op = this.tokens[this.i++].v;
        // input choice == choice.Word
        const b = this.level(3);
        return bin(op === '=' ? '==' : op === '<>' ? '!=' : op, a, b, line);
      }
      return a;
    })();
    if (this.take('within')) { const count = this.level(3); this.take('bars', 'bar'); return call('app.within', [made, count], line); }
    return made;
  }
  private unary(): Node {
    const { line } = this.now;
    if (this.take('-')) return { t: 'un', op: '-', a: this.unary(), line };
    if (this.take('+')) return this.unary();
    if (this.take('!')) return not(this.unary());
    return this.postfix(this.primary());
  }
  private postfix(start: Node): Node {
    let node = start;
    while (this.is('[')) {
      const { line } = this.now;
      this.i++;
      const back = this.expression();
      this.need(']');
      if (back.t === 'un' && back.op === '-' && !(back.a.t === 'id' && this.known.has(back.a.name))) {
        if (!this.mayLookAhead) throw unsupported('This looks at a later candle, with a negative number between [ ]. That can’t be known while trading, so the app does not run it.', line);
        continue;
      }
      node = ago(node, back, line);
      // What a value was before its first candle counts as 0
      if (start.t === 'id' && start.name === this.making) node = call('nz', [node], line);
    }
    return node;
  }
  private primary(): Node {
    const token = this.now;
    const { line } = token;
    this.i++;
    if (token.k === 'num') return num(Number(token.v), line);
    if (token.k === 'str') return text(token.v, line);
    if (token.v === '(') { const e = this.expression(); this.need(')'); return e; }
    if (token.k !== 'id') { this.i--; throw this.unexpected('A value was expected'); }
    const name = token.low;
    if (name === 'yes' || name === 'true') return flag(true);
    if (name === 'no' || name === 'false') return flag(false);
    if (name === 'nan') return NA;
    if (name === 'if') { this.i--; return this.choice(); }
    const own = this.local(name);
    const isSetting = ['averagetype', 'aggregationperiod', 'color'].includes(name) && !this.plots.has(own);
    if (this.is('.') && (isSetting || !(this.known.has(own) && !this.words.has(own)))) {
      const part = this.peek().low;
      if (name === 'double') { this.i += 2; return part === 'nan' ? NA : part === 'pi' ? id('math.pi') : num(part === 'positive_infinity' ? Infinity : -Infinity); }
      if (this.words.has(own)) { this.i += 2; return text(this.peek(-1).v); }
      if (['averagetype', 'ordertype', 'crossingdirection', 'paintingstrategy', 'curve', 'sound', 'alert', 'location', 'pricetype'].includes(name)) { this.i += 2; return text(part); }
      if (name === 'color') { this.i += 2; return text(COLORS[part] ?? '#2196F3'); }
      if (name === 'aggregationperiod') { this.i += 2; if (!FRAMES[part]) throw unsupported(`I don’t know AggregationPeriod.${part.toUpperCase()}.`, line); return text(FRAMES[part]); }
    }
    if (this.known.has(own) && !this.is('(')) return id(own, line);
    if (name === 'reference') return this.primary();
    if (PRICES[name]) {
      if (!this.is('(')) return { ...PRICES[name], line };
      const args = this.args();
      const frame = args.find(a => a.name === 'period' || !a.name)?.value;
      if (args.some(a => a.name === 'symbol') || (args[0] && !args[0].name && args[0].value.t === 'lit' && !Object.values(FRAMES).includes(args[0].value.v))) throw unsupported('This asks for the prices of another market. The app can only give it the one on the chart.', line);
      return frame ? call('request.security', [id('syminfo.tickerid'), frame, PRICES[name]], line) : { ...PRICES[name], line };
    }
    if (name === 'compoundvalue') { const [, visible] = this.args(); return visible?.value ?? NA; }
    if (name === 'movingaverage') {
      const args = this.args();
      const type = args[0]?.value;
      const rest = args.slice(1).map(a => a.value);
      if (type?.t === 'lit') return call(average(String(type.v)), rest, line);
      // The kind of average is one of the settings
      return ['exponential', 'weighted', 'wilders', 'hull'].reduce<Node>((other, k) => pick(bin('==', call('str.lower', [type]), text(k)), call(average(k), rest, line), other), call('ta.sma', rest, line));
    }
    if (['highestall', 'lowestall'].includes(name)) throw unsupported(`“${token.v}” looks at all candles, later ones too. That can’t be known while trading.`, line);
    const script = this.scripts.get(name);
    if (script) return this.study(script, this.is('(') ? this.args() : [], line);
    const known = KNOWN[name];
    if (!known) throw unsupported(`I don’t know “${token.v}”. If it is a study of your own, add it to the code as script ${token.v} { … }.`, line);
    const given = this.is('(') ? this.args() : [];
    const [names, defaults, make] = known;
    const list = names ? names.split(',') : [];
    const values = Array.from({ length: Math.max(list.length, given.length, defaults.length) }, (_, k) => defaults[k]);
    given.forEach((a, k) => { const at = a.name ? list.indexOf(a.name.replace(/ /g, '_')) : k; if (at >= 0) values[at] = a.value; });
    while (values.length > 0 && values[values.length - 1] === undefined) values.pop();
    if (this.is('.')) {
      const part = `${name}.${this.peek().low}`;
      this.i += 2;
      if (!PARTS[part]) throw unsupported(`I don’t know the line “${this.peek(-1).v}” of ${token.v}.`, line);
      return PARTS[part](...(values as Node[]));
    }
    return { ...make(...(values as Node[])), line };
  }
  /** Lays out a script { } where it is used */
  private study({ inputs, body, plots }: Study, args: Arg[], line: number): Node {
    const values = inputs.map((input, k) => decl(input.name, (args.find(a => a.name && this.local(a.name) === input.name) ?? (args[k] && !args[k].name ? args[k] : undefined))?.value ?? input.value));
    let wanted = plots[0];
    if (this.is('.')) { wanted = this.local(this.peek().low); this.i += 2; }
    // The values of the caller are read before names inside the script can hide them
    const copy = ++this.copies;
    const given = values.map((v, k) => ({ ...v, names: [`a${copy}_${k}`] }));
    return when(flag(true), [...given, when(flag(true), [...inputs.map((input, k) => decl(input.name, id(`a${copy}_${k}`))), ...body, id(wanted)])], null, line);
  }
}

export const runThinkscript = (input: RunInput): CodeResult => runScript({ version: 5, body: new Thinkscript(input.text).read() }, input);
bare(PRICES, FRAMES, COLORS, KNOWN, PARTS);
