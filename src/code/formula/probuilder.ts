import { runScript } from '../pine/engine';
import type { Node } from '../pine/parse';
import { CodeError, CodeResult, RunInput, unsupported } from '../types';
import { ago, all, bb, bin, C, call, dema, dmi, enter, flag, H, id, item, keepVar, L, leave, macd, NA, not, num, O, Reader, set, tema, text, tokenize, V, when } from './common';

/** ProBuilder and ProOrder, of ProRealTime. */

const n = num;
const neg = (x: Node): Node => ({ t: 'un', op: '-', a: x });
const PRICES: Record<string, Node> = { close: C, open: O, high: H, low: L, volume: V, typicalprice: id('hlc3'), medianprice: id('hl2'), totalprice: id('ohlc4'), weightedclose: id('hlcc4'), customclose: C, range: bin('-', H, L), tr: id('ta.tr'), truerange: id('ta.tr') };
const WORDS: Record<string, Node> = {
  barindex: id('bar_index'), intradaybarindex: call('ta.barssince', [call('timeframe.change', [text('D')])]), undefined: NA, pi: id('math.pi'), onmarket: bin('!=', id('strategy.position_size'), n(0)), longonmarket: bin('>', id('strategy.position_size'), n(0)), shortonmarket: bin('<', id('strategy.position_size'), n(0)), countofposition: id('strategy.position_size'), tradeprice: id('strategy.position_avg_price'), positionprice: id('strategy.position_avg_price'), strategyprofit: id('strategy.netprofit'), pointsize: id('syminfo.mintick'), pipsize: id('syminfo.mintick'), ticksize: id('syminfo.mintick'), pointvalue: n(1), pipvalue: n(1),
  time: call('app.hhmmss', []), opentime: call('app.hhmmss', []), hour: id('hour'), minute: id('minute'), day: id('dayofmonth'), month: id('month'), year: id('year'), dayofweek: bin('-', id('dayofweek'), n(1)), opendayofweek: bin('-', id('dayofweek'), n(1)), date: bin('+', bin('+', bin('*', id('year'), n(10000)), bin('*', id('month'), n(100))), id('dayofmonth')), obv: id('ta.obv'), sar: call('ta.sar', [n(0.02), n(0.02), n(0.2)]),
};
type Maker = (p: Node[], src: Node) => Node;
const avg = (name: string): Maker => (p, s) => call(name, [s, p[0]]);
/** Indicators with their settings between [ ] and what they look at between ( ) */
const KNOWN: Record<string, Maker> = {
  average: (p, s) => call(p[1]?.t === 'lit' ? ['ta.sma', 'ta.ema', 'ta.wma', 'ta.rma', 'ta.sma', 'ta.linreg', 'ta.vwma', 'ta.hma'][p[1].v] ?? 'ta.sma' : 'ta.sma', [s, p[0]]), exponentialaverage: avg('ta.ema'), weightedaverage: avg('ta.wma'), wilderaverage: avg('ta.rma'), hullaverage: avg('ta.hma'), dema: (p, s) => dema(s, p[0]), tema: (p, s) => tema(s, p[0]), linearregression: (p, s) => call('ta.linreg', [s, p[0], n(0)]), linearregressionslope: (p, s) => bin('-', call('ta.linreg', [s, p[0], n(0)]), call('ta.linreg', [s, p[0], n(1)])), volumeadjustedaverage: avg('ta.vwma'),
  highest: avg('ta.highest'), lowest: avg('ta.lowest'), std: avg('ta.stdev'), summation: avg('math.sum'), rsi: avg('ta.rsi'), cci: (p, s) => call('ta.cci', [s === C ? id('hlc3') : s, p[0]]), momentum: avg('ta.change'), roc: avg('ta.roc'), averagetruerange: p => call('ta.atr', [p[0]]), williams: p => call('ta.wpr', [p[0]]), moneyflowindex: p => call('ta.mfi', [id('hlc3'), p[0]]), adx: p => dmi(p[0], 2), diplus: p => dmi(p[0], 0), diminus: p => dmi(p[0], 1), di: p => bin('-', dmi(p[0], 0), dmi(p[0], 1)),
  bollingerup: (p, s) => bb(s, p[0], n(2)), bollingerdown: (p, s) => bb(s, p[0], n(-2)), bollingerbandwidth: (p, s) => bin('/', bin('*', n(4), call('ta.stdev', [s, p[0]])), call('ta.sma', [s, p[0]])), macd: (p, s) => macd(s, p[0], p[1], p[2], 2), macdline: (p, s) => macd(s, p[0], p[1], p[2], 0), macdsignal: (p, s) => macd(s, p[0], p[1], p[2], 1), stochastic: (p, s) => call('ta.sma', [call('ta.stoch', [s, H, L, p[0]]), p[1] ?? n(3)]), stochasticd: (p, s) => call('ta.sma', [call('ta.sma', [call('ta.stoch', [s, H, L, p[0]]), p[1]]), p[2] ?? n(3)]), smoothedstochastic: (p, s) => call('ta.sma', [call('ta.stoch', [s, H, L, p[0]]), p[1]]),
  sar: p => call('ta.sar', [p[0], p[1], p[2]]), supertrend: p => item(call('ta.supertrend', [p[0], p[1]]), 0), donchianup: p => call('ta.highest', [H, p[0]]), donchiandown: p => call('ta.lowest', [L, p[0]]), donchianchannelup: p => call('ta.highest', [H, p[0]]), donchianchanneldown: p => call('ta.lowest', [L, p[0]]), chandemomentum: avg('ta.cmo'), trix: (p, s) => call('ta.roc', [call('ta.ema', [call('ta.ema', [call('ta.ema', [s, p[0]]), p[0]]), p[0]]), n(1)]), dhigh: p => day('high', p[0]), dlow: p => day('low', p[0]), dclose: p => day('close', p[0]), dopen: p => day('open', p[0]),
};
const day = (what: string, back: Node): Node => (back.t === 'lit' && back.v === 0 ? (what === 'open' ? call('ta.valuewhen', [call('timeframe.change', [text('D')]), O, n(0)]) : what === 'close' ? C : call('app.sofar', [text(what)])) : call('request.security', [id('syminfo.tickerid'), text('D'), ago(id(what), bin('-', back, n(1)))]));
const MATHS: Record<string, string> = { abs: 'math.abs', max: 'math.max', min: 'math.min', square: 'sq', sqrt: 'math.sqrt', exp: 'math.exp', log: 'math.log', round: 'math.round', floor: 'math.floor', ceil: 'math.ceil', sgn: 'math.sign', sin: 'math.sin', cos: 'math.cos', atan: 'math.atan', pow: 'math.pow', barssince: 'ta.barssince' };
const COLORS: Record<string, string> = { red: '#F23645', green: '#22C55E', blue: '#2196F3', yellow: '#FDD835', orange: '#FF9800', white: '#FFFFFF', black: '#787B86', cyan: '#00BCD4', magenta: '#E040FB', purple: '#9C27B0' };

class ProBuilder extends Reader {
  private readonly vars = new Set<string>();
  private readonly starts: Node[] = [];
  private readonly lines: Node[] = [];
  private hasOrders = false;
  private copies = 0;
  constructor(source: string) {
    super(tokenize(source, { language: 'ProBuilder', comments: /^(?:\/\/.*|rem\b.*|\/\*[\s\S]*?\*\/)/i, ops: ['<>', '>=', '<=', '+', '-', '*', '/', '=', '<', '>', '(', ')', '[', ']', ',', ';', ':', '%', '$', '.'], hasLines: true }));
  }
  read(): Node[] {
    const body = this.until();
    const words = JSON.stringify(this.lines);
    const isOnPrice = this.hasOrders || (!/"(?:rsi|macd|stoch|cci|roc|change|mfi|wpr|dmi|volume|cmo|tern)"/.test(JSON.stringify(body) + words));
    return [call('app.title', [text(''), flag(isOnPrice), flag(this.hasOrders)]), ...this.starts, ...(this.hasOrders ? [call('app.clear', [])] : []), ...body, ...this.lines];
  }
  /** Statements up to one of these words, which is left to be read */
  private until(...ends: string[]): Node[] {
    const body: Node[] = [];
    for (;;) {
      while (this.now.k === 'nl' || this.is(';', ':')) this.i++;
      if (this.isDone) { if (ends.length > 0) throw this.unexpected(`“${ends[0].toUpperCase()}” was expected`); return body; }
      if (this.is(...ends)) return body;
      body.push(...this.statement());
    }
  }
  private know(name: string, value: Node = n(0)) { if (!this.vars.has(name)) { this.vars.add(name); this.starts.push(keepVar(`v_${name}`, value)); } }

  private statement(): Node[] {
    const { line, low } = this.now;
    if (this.take('if')) return this.condition(line);
    if (this.take('for')) return this.loop(line);
    if (this.take('while')) { const c = this.expression(); this.take('do'); const body = this.until('wend'); this.i++; return [{ t: 'while', c, body, line }]; }
    if (this.take('defparam')) { while (this.now.k !== 'nl') this.i++; return []; }
    if (this.take('break')) return [{ t: 'break', line }];
    if (this.take('continue')) return [{ t: 'continue', line }];
    if (this.take('once')) { const { low: name } = this.name(); this.need('='); const value = this.expression(); this.know(name); return [when(bin('==', id('bar_index'), n(0)), [set(`v_${name}`, value)], null, line)]; }
    if (this.take('return')) return this.returns(line);
    if (this.is('buy', 'sell', 'sellshort', 'exitshort')) return this.order(line);
    if (this.take('set')) return this.protect(line);
    if (/^(?:draw|graph|print|clearprint|quit|call|timeframe|cumulateorders)/.test(low)) {
      if (low === 'call') throw unsupported('This uses another indicator (CALL). Paste what it works out into the code.', line);
      if (low === 'timeframe') throw unsupported('TIMEFRAME(…) can’t be run yet. Pick the candle size on the chart instead.', line);
      // An arrow is a signal, the rest is only drawn
      const isArrow = /^drawarrow(up|down)?$/.exec(low);
      while (this.now.k !== 'nl') this.i++;
      return isArrow?.[1] ? [call('app.event', [flag(true), text(isArrow[1] === 'up' ? 'Arrow up' : 'Arrow down'), text(isArrow[1] === 'up' ? 'buy' : 'sell')], line)] : [];
    }
    const token = this.name('A statement');
    if (this.take('[')) throw unsupported('Lists ($name[ ]) can’t be run yet.', line);
    this.need('=');
    const value = this.expression();
    this.know(token.low);
    return [set(`v_${token.low}`, value, line)];
  }
  private condition(line: number): Node[] {
    const c = this.expression();
    this.need('then');
    const a = this.until('endif', 'else', 'elsif');
    if (this.take('elsif')) return [when(c, a, this.condition(line), line)];
    let b: Node[] | null = null;
    if (this.take('else')) b = this.until('endif');
    this.need('endif');
    return [when(c, a, b, line)];
  }
  private loop(line: number): Node[] {
    const { low } = this.name();
    this.know(low);
    this.need('=');
    const from = this.expression();
    const isDown = this.take('downto');
    if (!isDown) this.need('to');
    const to = this.expression();
    this.take('do');
    const i = `i${++this.copies}`;
    const body = this.until('next');
    this.need('next');
    return [when(bin(isDown ? '>=' : '<=', from, to), [{ t: 'for', v: i, from, to, by: null, body: [set(`v_${low}`, id(i)), ...body], line }])];
  }
  private returns(line: number): Node[] {
    do {
      const token = this.now;
      const value = this.expression();
      let [title, color, style] = [token.k === 'id' ? token.v : '', '', 'line'];
      while (!this.is(',') && this.now.k !== 'nl' && !this.isDone) {
        if (this.take('as')) title = this.tokens[this.i++].v;
        else if (this.take('coloured', 'colored')) { this.take('by'); if (this.take('(')) { const parts: number[] = []; while (!this.take(')')) { if (this.now.k === 'num') parts.push(Number(this.now.v)); if (this.now.k === 'str') color = COLORS[this.now.low] ?? ''; this.i++; } if (parts.length >= 3) color = `#${parts.slice(0, 3).map(x => Math.min(255, x).toString(16).padStart(2, '0')).join('')}`; } else this.expression(); }
        else if (this.take('style')) { this.need('('); style = this.name().low; while (!this.take(')')) this.i++; }
        else throw this.unexpected('A line, or how it looks, was expected');
      }
      const name = `return${this.lines.length}`;
      this.starts.push(keepVar(name, NA));
      this.lines.push(call('plot', [id(name), text(title || `Line ${this.lines.length + 1}`), text(color || ['#2196F3', '#F59E0B', '#A855F7', '#14B8A6'][this.lines.length % 4])], line, { style: id(style === 'histogram' ? 'plot.style_histogram' : 'plot.style_line') }));
      this.pending.push(set(name, value, line));
    } while (this.take(','));
    return this.pending.splice(0);
  }
  private readonly pending: Node[] = [];

  private order(line: number): Node[] {
    this.hasOrders = true;
    const word = this.tokens[this.i++].low;
    const isLong = word === 'buy' || word === 'sell';
    const isEntry = word === 'buy' || word === 'sellshort';
    while (!this.is('at') && this.now.k !== 'nl') this.i++;
    let [price, kind]: [Node | null, string] = [null, ''];
    if (this.take('at') && !this.take('market')) { price = this.expression(); kind = this.take('stop') ? 'stop' : (this.take('limit'), 'limit'); }
    while (this.now.k !== 'nl' && !this.is('endif', 'else', 'elsif')) this.i++;
    if (isEntry) return [enter(isLong, line, price ? { [kind]: price } : {})];
    return [price ? call('app.exit', [text(`x${isLong}${kind}${++this.copies}`), text(isLong ? 'L' : 'S'), kind === 'stop' ? price : NA, kind === 'limit' ? price : NA], line) : leave(isLong, line)];
  }
  private protect(line: number): Node[] {
    this.hasOrders = true;
    const isStop = this.take('stop');
    if (!isStop) this.need('target');
    const how = this.name().low;
    const isTrail = /trailing/.test(how);
    const isPrice = this.take('breakeven');
    if (isPrice || this.is('breakeven')) throw unsupported('SET STOP BREAKEVEN can’t be run yet. Use the app’s own break-even setting.', line);
    const value = this.expression();
    const size = how.startsWith('%') || this.take('%') ? bin('*', id('strategy.position_avg_price'), bin('/', value, n(100))) : how.startsWith('p') && how !== 'profit' ? bin('*', value, id('syminfo.mintick')) : value;
    return [call('app.protect', [text(how), isStop && !isTrail ? size : NA, isStop ? NA : size, isTrail ? size : NA], line)];
  }

  expression(): Node { return this.level(0); }
  private level(level: number): Node {
    const { line } = this.now;
    if (level === 0) { let a = this.level(1); while (this.take('or')) a = bin('or', a, this.level(1), line); return a; }
    if (level === 1) { let a = this.level(2); while (this.take('and')) a = bin('and', a, this.level(2), line); return a; }
    if (level === 2) {
      if (this.take('not')) return not(this.level(2));
      const a = this.level(3);
      if (this.take('crosses')) { const isUp = this.take('over'); if (!isUp) this.need('under'); return call(isUp ? 'ta.crossover' : 'ta.crossunder', [a, this.level(3)], line); }
      if (this.is('=', '<>', '>', '<', '>=', '<=')) { const op = this.tokens[this.i++].v; return bin(op === '=' ? '==' : op === '<>' ? '!=' : op, a, this.level(3), line); }
      return a;
    }
    if (level === 3) { let a = this.level(4); while (this.is('+', '-')) { const op = this.tokens[this.i++].v; a = bin(op, a, this.level(4), line); } return a; }
    if (level === 4) { let a = this.unary(); while (this.is('*', '/') || this.take('mod')) { const op = this.peek(-1).low === 'mod' ? '%' : this.tokens[this.i++].v; a = bin(op, a, this.unary(), line); } return a; }
    return this.unary();
  }
  private unary(): Node {
    const { line } = this.now;
    if (this.take('-')) return neg(this.unary());
    if (this.take('+')) return this.unary();
    let node = this.primary();
    while (this.take('[')) { const back = this.expression(); this.need(']'); node = ago(node, back, line); }
    return node;
  }
  private group(): Node { this.need('('); const e = this.expression(); this.need(')'); return e; }
  private primary(): Node {
    const token = this.now;
    const { line, low } = token;
    this.i++;
    if (token.k === 'num') return num(Number(token.v), line);
    if (token.v === '(') { const e = this.expression(); this.need(')'); return e; }
    if (token.v === '$') throw unsupported('Lists ($name[ ]) can’t be run yet.', line);
    if (token.k !== 'id') { this.i--; throw this.unexpected('A value was expected'); }
    if (this.vars.has(low)) return id(`v_${low}`, line);
    if (low === 'square') { const x = this.group(); return bin('*', x, x); }
    if (MATHS[low] && this.is('(')) { this.i++; const args: Node[] = []; while (!this.take(')')) { args.push(this.expression()); this.take(','); } return call(MATHS[low], args, line); }
    const known = KNOWN[low];
    if (known && (this.is('[') || !WORDS[low])) {
      const settings: Node[] = [];
      if (this.take('[')) while (!this.take(']')) { settings.push(this.expression()); this.take(','); }
      const of = this.is('(') ? this.group() : C;
      return { ...known(settings, of), line };
    }
    if (PRICES[low]) return { ...PRICES[low], line };
    if (WORDS[low]) return { ...WORDS[low], line };
    // A name that gets its value further down, or is a setting of the indicator
    if (this.is('[') || this.is('(')) throw unsupported(`I don’t know “${token.v}”.`, line);
    if (!this.tokens.some((t, i) => t.low === low && t.k === 'id' && this.tokens[i + 1]?.v === '=' && [undefined, 'nl', 'op'].includes(this.tokens[i - 1]?.k) || (t.low === 'once' && this.tokens[i + 1]?.low === low))) throw new CodeError(`“${token.v}” has no value. If it is a setting of your indicator, add a line such as ${token.v} = 14 at the top.`, 'wrong', line);
    this.know(low);
    return id(`v_${low}`, line);
  }
}
void all;
export const runProBuilder = (input: RunInput): CodeResult => runScript({ version: 5, body: new ProBuilder(input.text).read() }, input);
