import { runScript } from '../pine/engine';
import type { Node } from '../pine/parse';
import { CodeError, CodeResult, RunInput, unsupported } from '../types';
import { ago, all, bb, bin, C, call, decl, dmi, enter, flag, H, HOUR_MINUTE, id, item, keepVar, L, leave, macd, mean, Meanings, NA, not, num, O, pick, Reader, set, text, tokenize, V, when } from './common';

/** EasyLanguage, of TradeStation, and PowerLanguage, of MultiCharts. */

const n = num;
const size = id('strategy.position_size');
const PRICES: Record<string, Node> = { close: C, c: C, open: O, o: O, high: H, h: H, low: L, l: L, volume: V, v: V, vol: V, ticks: V, upticks: V, medianprice: id('hl2'), typicalprice: id('hlc3'), avgprice: id('ohlc4'), weightedclose: id('hlcc4') };
const noArgs = (node: Node) => () => node;
const KNOWN: Meanings = {
  average: 'ta.sma', averagefc: 'ta.sma', xaverage: 'ta.ema', waverage: 'ta.wma', smoothedaverage: 'ta.rma', highest: 'ta.highest', lowest: 'ta.lowest', highestfc: 'ta.highest', lowestfc: 'ta.lowest', highestbar: (p, l) => ({ t: 'un', op: '-', a: call('ta.highestbars', [p, l]) }), lowestbar: (p, l) => ({ t: 'un', op: '-', a: call('ta.lowestbars', [p, l]) }),
  summation: 'math.sum', standarddev: (p, l) => call('ta.stdev', [p, l]), stddev: (p, l) => call('ta.stdev', [p, l]), rsi: 'ta.rsi', cci: l => call('ta.cci', [id('hlc3'), l]), momentum: (p, l) => call('ta.change', [p, l]), rateofchange: 'ta.roc', avgtruerange: l => call('ta.sma', [id('ta.tr'), l]), truerange: noArgs(id('ta.tr')),
  adx: l => dmi(l!, 2), dmiplus: l => dmi(l!, 0), dmiminus: l => dmi(l!, 1), bollingerband: (p, l, k) => bb(p!, l!, k!), keltnerchannel: (p, l, k) => bin('+', call('ta.sma', [p, l]), bin('*', k!, call('ta.sma', [id('ta.tr'), l]))), macd: (p, a, b) => macd(p!, a!, b!, n(9), 0), percentr: l => bin('+', call('ta.wpr', [l]), n(100)), moneyflow: l => call('ta.mfi', [id('hlc3'), l]),
  fastk: l => call('ta.stoch', [C, H, L, l]), fastd: l => call('ta.sma', [call('ta.stoch', [C, H, L, l]), n(3)]), slowk: l => call('ta.sma', [call('ta.stoch', [C, H, L, l]), n(3)]), slowd: l => call('ta.sma', [call('ta.sma', [call('ta.stoch', [C, H, L, l]), n(3)]), n(3)]), linearregvalue: (p, l, k) => call('ta.linreg', [p, l, k]), parabolicsar: a => call('ta.sar', [a, a, n(0.2)]), obv: noArgs(id('ta.obv')),
  absvalue: 'math.abs', square: x => bin('*', x!, x!), squareroot: 'math.sqrt', power: 'math.pow', log: 'math.log', expvalue: 'math.exp', maxlist: 'math.max', minlist: 'math.min', intportion: 'int', fracportion: x => bin('-', x!, call('int', [x])), floor: 'math.floor', ceiling: 'math.ceil', round: 'math.round', mod: (a, b) => bin('%', a!, b!), sign: 'math.sign', sine: x => call('math.sin', [call('math.toradians', [x])]), cosine: x => call('math.cos', [call('math.toradians', [x])]), neg: x => ({ t: 'un', op: '-', a: x! }), pos: 'math.abs',
  iff: (c, a, b) => pick(c!, a!, b!), iffstring: (c, a, b) => pick(c!, a!, b!), countif: (c, l) => call('math.sum', [pick(c!, n(1), n(0)), l]), mro: (c, l, k) => pick(bin('<', call('ta.barssince', [c]), l!), call('ta.barssince', [c]), { t: 'un', op: '-', a: k ?? n(1) }), numtostr: x => call('str.tostring', [x]), text: x => call('str.tostring', [x]),
  currentbar: noArgs(bin('+', id('bar_index'), n(1))), barnumber: noArgs(bin('+', id('bar_index'), n(1))), time: noArgs(call('app.hhmm', [])), date: noArgs(bin('+', bin('+', bin('*', bin('-', id('year'), n(1900)), n(10000)), bin('*', id('month'), n(100))), id('dayofmonth'))), dayofweek: noArgs(bin('-', id('dayofweek'), n(1))), month: noArgs(id('month')), dayofmonth: noArgs(id('dayofmonth')), year: noArgs(bin('-', id('year'), n(1900))), barinterval: noArgs(id('timeframe.multiplier')),
  marketposition: noArgs(call('math.sign', [size])), currentcontracts: noArgs(call('math.abs', [size])), currentshares: noArgs(call('math.abs', [size])), entryprice: noArgs(call('nz', [id('strategy.position_avg_price')])), avgentryprice: noArgs(call('nz', [id('strategy.position_avg_price')])), barssinceentry: noArgs(call('app.held', [])), openpositionprofit: noArgs(id('strategy.openprofit')), netprofit: noArgs(id('strategy.netprofit')), totaltrades: noArgs(id('strategy.closedtrades')),
  minmove: noArgs(n(1)), pricescale: noArgs(id('syminfo.pricescale')), bigpointvalue: noArgs(n(1)), pointvalue: noArgs(id('syminfo.mintick')), pi: noArgs(id('math.pi')),
  highd: k => daily('high', k!), lowd: k => daily('low', k!), closed: k => daily('close', k!), opend: k => daily('open', k!),
};
const daily = (what: string, back: Node): Node => {
  if (back.t === 'lit' && back.v === 0) return what === 'open' ? call('ta.valuewhen', [call('timeframe.change', [text('D')]), O, n(0)]) : what === 'close' ? C : call('app.sofar', [text(what)]);
  return call('request.security', [id('syminfo.tickerid'), text('D'), ago(id(what), bin('-', back, n(1)))]);
};
const COLORS: Record<string, string> = { red: '#F23645', green: '#22C55E', blue: '#2196F3', yellow: '#FDD835', cyan: '#00BCD4', magenta: '#E040FB', white: '#FFFFFF', black: '#363A45', darkgreen: '#15803D', darkred: '#880E4F', lightgray: '#B2B5BE', darkgray: '#787B86', orange: '#FF9800' };
const IGNORED = ['#', 'print', 'commentary', 'setexitonclose', 'setpositionsize', 'noplot', 'playsound', 'fileappend', 'cleardebug', 'setplotcolor', 'setplotwidth', 'setplotbgcolor'];
const STOPS: Record<string, 'loss' | 'profit' | 'trail'> = { setstoploss: 'loss', setprofittarget: 'profit', setdollartrailing: 'trail', setpercenttrailing: 'trail' };

class EasyLanguage extends Reader {
  private readonly body: Node[] = [];
  private readonly starts: Node[] = [];
  private readonly vars = new Set<string>();
  private readonly lists = new Set<string>();
  private readonly plots = new Map<string, { title: string; color: string }>();
  private hasOrders = false;
  private isOnPrice = false;
  private copies = 0;
  constructor(source: string) {
    super(tokenize(source, { language: 'EasyLanguage', comments: /^(?:\{[^}]*\}|\/\/.*)/, ops: ['<>', '>=', '<=', '+=', '-=', '*=', '/=', '+', '-', '*', '/', '=', '<', '>', '(', ')', '[', ']', ',', ';', ':', '.', '#', '%', '&'], names: /^[\p{L}_@][\p{L}\p{N}_.#]*/u }));
  }
  read(): Node[] {
    while (!this.isDone) this.body.push(...this.statement());
    this.plots.forEach(({ title, color }, name) => this.body.push(call('plot', [id(name), text(title), text(color)])));
    return [call('app.title', [text(''), flag(this.hasOrders || this.isOnPrice), flag(this.hasOrders)]), ...this.starts, ...[...this.plots.keys()].map(p => decl(p, NA)), ...(this.hasOrders ? [call('app.clear', [])] : []), ...this.body];
  }
  private own(name: string) { return `v_${name.replace(/[^\p{L}\p{N}_]/gu, '_')}`; }

  private statement(): Node[] {
    const { line } = this.now;
    if (this.take(';')) return [];
    if (this.take('input', 'inputs')) return this.declare(line, true);
    if (this.take('var', 'vars', 'variable', 'variables')) return this.declare(line, false);
    if (this.take('array', 'arrays')) return this.declare(line, false);
    if (this.take('once')) { const name = `once${++this.copies}`; this.starts.push(keepVar(name, flag(false))); const c = this.take('(') ? (() => { const e = this.expression(); this.need(')'); return e; })() : flag(true); return [when(all(not(id(name)), c), [set(name, flag(true)), ...this.block()])]; }
    if (this.is('begin')) return this.block();
    if (this.take('if')) return this.condition(line);
    if (this.take('for')) return this.loop(line);
    if (this.take('while')) { const c = this.expression(); this.take('do'); return [{ t: 'while', c, body: this.block(), line }]; }
    if (this.take('#')) { while (this.now.line === line && !this.isDone) this.i++; return []; }
    if (this.is('buy', 'sell', 'sellshort', 'buytocover', 'exitlong', 'exitshort')) return this.order(line);
    const word = this.now.low;
    if (this.now.k !== 'id') throw this.unexpected('A statement was expected');
    if (/^plot\d+$/.test(word)) return this.plot(line);
    if (STOPS[word]) return this.protect(line);
    if (['setstopshare', 'setstopcontract', 'setstopposition'].includes(word)) { this.i++; this.end(); return []; }
    if (word === 'alert') { this.i++; let said = 'Alert'; if (this.take('(')) { const e = this.expression(); if (e.t === 'lit') said = String(e.v); this.need(')'); } this.end(); return [call('app.event', [flag(true), text(said)], line)]; }
    if (IGNORED.includes(word)) { while (!this.isDone && !this.take(';')) this.i++; return []; }
    if (/^(?:tl_|text_|arw_|elsystem|method|using)/.test(word)) throw unsupported(`“${this.now.v}” draws or uses objects, which can’t be run yet.`, line);
    // A value is given to a name
    const name = this.now.low;
    this.i++;
    let back: Node | null = null;
    if (this.lists.has(name) && this.take('[')) { back = this.expression(); this.need(']'); }
    if (!this.is('=', '+=', '-=', '*=', '/=')) { this.i--; throw unsupported(`“${this.now.v}” can’t be run here. If it is a function of your own, paste what it works out into the code.`, line); }
    const op = this.tokens[this.i++].v;
    this.know(name);
    const given = this.expression();
    this.end();
    const value = op === '=' ? given : bin(op[0], id(this.own(name)), given, line);
    return [back ? call('array.set', [id(this.own(name)), back, value], line) : set(this.own(name), value, line)];
  }
  /** Value1 and Condition1 are there without being made */
  private know(name: string) {
    if (this.vars.has(name) || this.lists.has(name)) return;
    if (!/^(?:value|condition)\d+$/.test(name)) throw new CodeError(`“${name}” is used before it is made. Add it under “Vars:”.`, 'wrong', this.now.line);
    this.vars.add(name);
    this.starts.push(keepVar(this.own(name), name.startsWith('value') ? n(0) : flag(false)));
  }
  private end() { if (!this.isDone && !this.is('end', 'else')) this.need(';'); }

  private declare(line: number, isInput: boolean): Node[] {
    this.need(':');
    do {
      this.take('intrabarpersist');
      if (this.now.k === 'id' && this.peek().k === 'id' && ['int', 'float', 'double', 'bool', 'string', 'numericsimple', 'numericseries', 'truefalse', 'numeric'].includes(this.now.low)) this.i++;
      const token = this.name();
      const { low: name } = token;
      let length: Node | null = null;
      if (this.take('[')) { length = this.expression(); this.need(']'); }
      this.need('(');
      const value = this.expression();
      while (this.take(',')) this.expression();
      this.need(')');
      const own = this.own(name);
      if (isInput) {
        this.vars.add(name);
        const raw = value.t === 'lit' ? value.v : value.t === 'un' && value.a.t === 'lit' ? -value.a.v : undefined;
        this.starts.push(decl(own, typeof raw === 'number' ? call(Number.isInteger(raw) ? 'input.int' : 'input.float', [value, text(token.v)], line) : typeof raw === 'boolean' ? call('input.bool', [value, text(token.v)], line) : typeof raw === 'string' ? call('input.string', [value, text(token.v)], line) : value.t === 'id' ? call('input.source', [value, text(token.v)], line) : value, line));
      } else if (length) { this.lists.add(name); this.starts.push(keepVar(own, call('array.new', [bin('+', length, n(1)), value], line))); }
      else { this.vars.add(name); this.starts.push(keepVar(own, value)); }
    } while (this.take(','));
    this.take(';');
    return [];
  }
  private block(): Node[] {
    if (!this.take('begin')) return this.statement();
    const body: Node[] = [];
    while (!this.take('end')) { if (this.isDone) throw this.unexpected('“End” was expected'); body.push(...this.statement()); }
    this.take(';');
    return body;
  }
  private condition(line: number): Node[] {
    const c = this.expression();
    this.need('then');
    const a = this.block();
    return [when(c, a, this.take('else') ? this.block() : null, line)];
  }
  private loop(line: number): Node[] {
    const { low } = this.name();
    this.know(low);
    this.need('=');
    const from = this.expression();
    const isDown = this.take('downto');
    if (!isDown) this.need('to');
    const to = this.expression();
    const i = `i${++this.copies}`;
    return [when(bin(isDown ? '>=' : '<=', from, to), [{ t: 'for', v: i, from, to, by: null, body: [set(this.own(low), id(i)), ...this.block()], line }])];
  }

  private plot(line: number): Node[] {
    const name = `plot_${this.now.low}`;
    this.i++;
    if (!this.take('(')) throw this.unexpected('“(” was expected');
    const value = this.expression();
    let title = name.replace('plot_plot', 'Plot ');
    let color = '';
    while (this.take(',')) { const e = this.expression(); if (e.t === 'lit' && typeof e.v === 'string') { if (e.v.startsWith('#')) color = e.v; else title = e.v; } }
    this.need(')');
    this.end();
    if (!this.plots.has(name)) { this.plots.set(name, { title, color: color || ['#2196F3', '#F59E0B', '#A855F7', '#14B8A6'][this.plots.size % 4] }); if (this.usesPrice(value)) this.isOnPrice = true; }
    return [set(name, value, line)];
  }
  /** Averages and bands lie on the price. Anything that counts or divides does not. */
  private usesPrice(node: Node): boolean {
    const words = JSON.stringify(node);
    return /"(?:close|open|high|low|hl2)"/.test(words) && !/"(?:rsi|macd|stoch|cci|roc|change|mfi|wpr|dmi|stdev|volume)"|"op":"[/-]"/.test(words.replace(/"name":"ta".*?"name":"(sma|ema|highest|lowest|wma)"/g, '')) || /v_(?:upper|lower|avg|mid)/.test(words);
  }

  private order(line: number): Node[] {
    this.hasOrders = true;
    const word = this.tokens[this.i++].low;
    let isLong = true;
    let isEntry = true;
    if (word === 'buy') { if (this.phrase('to cover')) { isLong = false; isEntry = false; } }
    else if (word === 'sell') { if (this.take('short')) isLong = false; else isEntry = false; }
    else if (word === 'sellshort') isLong = false;
    else if (word === 'buytocover' || word === 'exitshort') { isLong = false; isEntry = false; }
    else isEntry = false;
    if (this.take('(')) { let d = 1; while (d > 0 && !this.isDone) { if (this.now.v === '(') d++; if (this.now.v === ')') d--; this.i++; } }
    if (this.phrase('from entry')) { this.take('('); this.i++; this.take(')'); }
    // How many is left to the app, which sizes trades by their risk
    while (!this.is('next', 'this', 'at', ';', 'on') && !this.isDone) this.i++;
    this.take('on');
    if (this.phrase('next bar')) { /* the next candle is where all orders go */ } else if (this.phrase('this bar')) { this.starts.push(call('app.note', [text('Orders “this bar at close” are filled at the open of the next candle.')])); }
    this.take('at', 'on');
    let price: Node | null = null;
    if (!this.take('market', 'open', 'close')) price = this.take('limit', 'stop') ? (() => { throw this.unexpected('A price was expected'); })() : this.expression();
    const kind = price ? (this.take('limit') ? 'limit' : this.take('stop') ? 'stop' : this.phrase('or higher') ? (isLong === isEntry ? 'stop' : 'limit') : this.phrase('or lower') ? (isLong === isEntry ? 'limit' : 'stop') : 'limit') : null;
    this.end();
    if (isEntry) return [enter(isLong, line, kind ? { [kind]: price! } : {})];
    if (!kind) return [leave(isLong, line)];
    return [call('app.exit', [text(`x${isLong}${kind}${++this.copies}`), text(isLong ? 'L' : 'S'), kind === 'stop' ? price! : NA, kind === 'limit' ? price! : NA], line)];
  }
  private protect(line: number): Node[] {
    const { low } = this.tokens[this.i++];
    this.hasOrders = true;
    this.need('(');
    const amount = this.expression();
    while (this.take(',')) this.expression();
    this.need(')');
    this.end();
    const kind = STOPS[low];
    if (low === 'setpercenttrailing') throw unsupported('“SetPercentTrailing” can’t be run yet. Use the app’s own trailing stop instead.', line);
    this.starts.push(call('app.note', [text(`${low === 'setstoploss' ? 'The stop' : 'An exit'} in dollars is read as a distance in price, as for one share or contract worth $1 a point.`)]));
    return [call('app.protect', [text(low), ...(['loss', 'profit', 'trail'] as const).map(k => (k === kind ? amount : NA))], line)];
  }

  expression(): Node { return this.level(0); }
  private level(level: number): Node {
    const { line } = this.now;
    if (level === 0) { let a = this.level(1); while (this.take('or')) a = bin('or', a, this.level(1), line); return a; }
    if (level === 1) { let a = this.level(2); while (this.take('and')) a = bin('and', a, this.level(2), line); return a; }
    if (level === 2) { if (this.take('not')) return not(this.level(2)); return this.compare(); }
    if (level === 3) { let a = this.level(4); while (this.is('+', '-')) { const op = this.tokens[this.i++].v; a = bin(op, a, this.level(4), line); } return a; }
    let a = this.unary();
    while (this.is('*', '/')) { const op = this.tokens[this.i++].v; a = bin(op, a, this.unary(), line); }
    return a;
  }
  private compare(): Node {
    const { line } = this.now;
    const a = this.level(3);
    if (this.take('crosses', 'cross')) {
      const isUp = this.take('over', 'above');
      if (!isUp && !this.take('under', 'below')) throw this.unexpected('“over” or “under” was expected');
      return call(isUp ? 'ta.crossover' : 'ta.crossunder', [a, this.level(3)], line);
    }
    if (this.is('=', '<>', '>', '<', '>=', '<=')) { const op = this.tokens[this.i++].v; return bin(op === '=' ? '==' : op === '<>' ? '!=' : op, a, this.level(3), line); }
    return a;
  }
  private unary(): Node {
    const { line } = this.now;
    if (this.take('-')) return { t: 'un', op: '-', a: this.unary(), line };
    if (this.take('+')) return this.unary();
    let node = this.primary();
    for (;;) {
      if (this.take('[')) { const back = this.expression(); this.need(']'); node = ago(node, back, line); }
      else if (this.is('of') && this.peek(2).low.startsWith('bar') && this.peek(3).low === 'ago') { this.i++; const back = num(Number(this.tokens[this.i++].v)); this.i += 2; node = ago(node, back, line); }
      else return node;
    }
  }
  private primary(): Node {
    const token = this.now;
    const { line, low } = token;
    this.i++;
    if (token.k === 'num') return num(Number(token.v), line);
    if (token.k === 'str') return text(token.v, line);
    if (token.v === '(') { const e = this.expression(); this.need(')'); return e; }
    if (token.k !== 'id') { this.i--; throw this.unexpected('A value was expected'); }
    if (this.lists.has(low)) { this.need('['); const at = this.expression(); this.need(']'); return call('array.get', [id(this.own(low)), at], line); }
    if (this.vars.has(low)) return id(this.own(low), line);
    if (/^(?:value|condition)\d+$/.test(low)) { this.know(low); return id(this.own(low), line); }
    if (low === 'true' || low === 'false') return flag(low === 'true');
    if (PRICES[low]) { if (this.is('of') && /^data\d/.test(this.peek().low)) throw unsupported('This uses a second market or timeframe (data2), which can’t be run yet.', line); return { ...PRICES[low], line }; }
    if (COLORS[low]) return text(COLORS[low]);
    if (low === 'rgb' && this.take('(')) { const parts = [this.expression(), (this.need(','), this.expression()), (this.need(','), this.expression())]; this.need(')'); return parts.every(x => x.t === 'lit') ? text(`#${parts.map(x => Number((x as { v: number }).v).toString(16).padStart(2, '0')).join('')}`) : text('#2196F3'); }
    if (/^data\d+$/.test(low)) throw unsupported('This uses a second market or timeframe (data2), which can’t be run yet.', line);
    const known = KNOWN[low];
    if (!known) throw unsupported(`I don’t know “${token.v}”. If it is a function of your own, paste what it works out into the code.`, line);
    const args: Node[] = [];
    if (this.take('(')) while (!this.take(')')) { args.push(this.expression()); if (!this.is(')')) this.need(','); }
    return mean(known, args, line);
  }
}
void HOUR_MINUTE; void item;

export const runEasyLanguage = (input: RunInput): CodeResult => runScript({ version: 5, body: new EasyLanguage(input.text).read() }, input);
