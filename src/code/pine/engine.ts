import type { Candle } from '../../replay/engine';
import { Broker } from '../broker';
import { Prices, pricesOf } from '../series';
import { Budget, CodeError, CodeEvent, CodeInput, CodeLine, CodeResult, InputValue, RunInput, unsupported } from '../types';
import { Node, Param, parsePine, Script } from './parse';
import { callBuiltin, hasBuiltin, kindOf, methodOf, variable } from './library';
import { Draw, drawnOf, isTrue } from './values';

/** Works out a value on the candle that is being looked at. */
export type Ev = () => any;
export interface Cell { v: any; /** The values on earlier candles, if the code ever asks for them */ past: any[] | null }
class Scope {
  readonly vars = new Map<string, Cell>();
  constructor(readonly parent: Scope | null) {}
  find(name: string): Cell | undefined { return this.vars.get(name) ?? this.parent?.find(name); }
}
/** An object of a type that the script made. */
export class Made { constructor(readonly type: string, readonly fields: Map<string, any>) {} }

type FuncNode = Extract<Node, { t: 'func' }>;
const MOST_COPIES = 6000; // functions are laid out again for each place that calls them

/** `timeframe` candles made of the chart's own, for request.security. */
interface Longer { engine: Engine; /** For each candle of the chart, the last longer one that had closed */ closed: Int32Array; /** and the one that it is part of */ within: Int32Array; kept: Map<number, any[]> }

const groupStart = (time: number, seconds: number, isMonth: boolean, months: number): number => {
  if (isMonth) { const d = new Date(time * 1000); return Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / months) * months) / 1000; }
  if (seconds % 604800 === 0) return Math.floor((time - 345600) / seconds) * seconds + 345600; // weeks start on Monday
  return Math.floor(time / seconds) * seconds;
};

/** How long a timeframe such as "240", "1D" or "W" is. */
export const readFrame = (text: string): { seconds: number; months: number } | null => {
  const m = /^(\d*)\s*([SDWMH]?)$/i.exec(text.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  const n = Number(m[1] || 1);
  const unit = m[2].toUpperCase();
  if (unit === 'M') return { seconds: n * 2_592_000, months: n };
  return { seconds: n * ({ S: 1, '': 60, H: 3600, D: 86400, W: 604800 }[unit] ?? 60), months: 0 };
};

export class Engine {
  readonly p: Prices;
  readonly count: number;
  readonly version: number;
  readonly broker: Broker;
  readonly budget: Budget;
  title = '';
  onPrice: boolean | null = null;
  isStrategy = false;
  readonly inputs: CodeInput[] = [];
  readonly lines: CodeLine[] = [];
  readonly events: CodeEvent[] = [];
  readonly levels: CodeResult['levels'] = [];
  readonly fills: CodeResult['fills'] = [];
  readonly draws: Draw[] = [];
  readonly most: Record<string, number> = { label: 50, line: 50, box: 50, polyline: 50 };
  readonly bars: { bg: { time: number; color: string }[]; own: { time: number; color: string }[]; marks: any[]; candles: Record<string, any[]> } = { bg: [], own: [], marks: [], candles: {} };
  readonly notes = new Set<string>();
  /** The name that the value being read is given, for inputs without a title */
  naming = '';
  /** Longer candles that the script asked for, in seconds */
  longest = 0;
  readonly enums = new Map<string, Map<string, string>>();
  private readonly types = new Map<string, Extract<Node, { t: 'type' }>>();
  private readonly funcs = new Map<string, FuncNode[]>();
  private readonly cells: Cell[] = [];
  private readonly after: (() => void)[] = [];
  private copies = 0;
  private depth = 0;
  private flow = 0; // 1 after break, 2 after continue
  private asked = 0; // how many times other candles are asked for, in the order of the script
  private readonly longer = new Map<string, Longer>();
  /** Names whose value is the same on every candle */
  private readonly settled = new Set<string>();

  constructor(readonly script: Script, readonly run: RunInput, readonly candles: Candle[], private readonly kept: Map<number, any[]> | null = null, budget?: Budget, readonly frame?: { seconds: number; months: number }) {
    this.p = pricesOf(candles);
    this.count = candles.length;
    this.version = script.version;
    this.broker = new Broker(this.p);
    this.budget = budget ?? new Budget();
  }

  get isSub() { return this.kept !== null; }
  get at() { return this.p.at; }
  get tick() { return 1 / 10 ** this.run.env.digits; }
  get seconds() { return this.frame?.seconds ?? this.run.env.seconds; }

  /** Something to do at the end of each candle */
  atEnd(work: () => void) { this.after.push(work); }
  fail(message: string, line?: number): never { throw new CodeError(message, 'failed', line); }

  /** A value that remembers what it was. */
  remembered(read: Ev): { back: (n: number) => any } {
    const past: any[] = [];
    this.after.push(() => { past[this.p.at] = read(); });
    return { back: n => (n === 0 ? read() : past[this.p.at - n]) };
  }

  private hoist(body: Node[]): Node[] {
    return body.filter(n => {
      if (n.t === 'func') { this.funcs.set(n.name, [...(this.funcs.get(n.name) ?? []), n]); return false; }
      if (n.t === 'type') { this.types.set(n.name, n); return false; }
      if (n.t === 'enum') {
        this.enums.set(n.name, new Map(n.fields.map(f => [f.name, f.value?.t === 'lit' ? String(f.value.v) : f.name])));
        return false;
      }
      return true;
    });
  }

  private block(body: Node[], scope: Scope, isGlobal = false): Ev {
    const inner = isGlobal ? scope : new Scope(scope);
    const works = body.map(n => this.statement(n, inner));
    if (works.length === 1) return works[0];
    return () => {
      let last: any = NaN;
      for (let i = 0; i < works.length; i++) { last = works[i](); if (this.flow !== 0) return last; }
      return last;
    };
  }

  private statement(n: Node, scope: Scope): Ev {
    switch (n.t) {
      case 'decl': return this.declare(n, scope);
      case 'set': return this.assign(n, scope);
      case 'break': return () => { this.flow = 1; };
      case 'continue': return () => { this.flow = 2; };
      case 'func': case 'type': case 'enum': this.hoist([n]); return () => NaN;
      default: return this.value(n, scope);
    }
  }

  private declare(n: Extract<Node, { t: 'decl' }>, scope: Scope): Ev {
    if (n.names.length > 1 || (n.names.length === 1 && n.value.t === 'tuple')) {
      const read = this.value(n.value, scope);
      const cells = n.names.map(name => { const cell: Cell = { v: NaN, past: null }; if (name !== '_') scope.vars.set(name, cell); return cell; });
      return () => { const all = read(); for (let i = 0; i < cells.length; i++) cells[i].v = Array.isArray(all) ? all[i] : NaN; return all; };
    }
    const [name] = n.names;
    if (n.value.t === 'lit' || (n.value.t === 'call' && /^input/.test(this.nameOf(n.value.fn, scope) ?? ''))) this.settled.add(name);
    const cell: Cell = { v: /^bool$/.test(n.type ?? '') ? false : NaN, past: null };
    // Old scripts can use what they are working out, as in x = nz(x[1]) + 1
    const isSelf = !scope.find(name);
    if (isSelf) scope.vars.set(name, cell);
    this.naming = name;
    let read = this.value(n.value, scope);
    this.naming = '';
    if (n.type === 'int' && n.value.t !== 'lit') { const raw = read; read = () => { const v = raw(); return typeof v === 'number' ? Math.trunc(v) : v; }; }
    scope.vars.set(name, cell);
    if (!n.keep) return () => (cell.v = read());
    let isSet = false;
    return () => { if (!isSet) { isSet = true; cell.v = read(); } return cell.v; };
  }

  private assign(n: Extract<Node, { t: 'set' }>, scope: Scope): Ev {
    const read = this.value(n.value, scope);
    const combine = n.op === ':=' ? null : this.operator(n.op[0], n.line);
    if (n.to.t === 'id') {
      const cell = scope.find(n.to.name);
      if (!cell) throw new CodeError(`“${n.to.name}” gets a value with “${n.op}” before it was made with “=”.`, 'wrong', n.line);
      return combine ? () => (cell.v = combine(cell.v, read())) : () => (cell.v = read());
    }
    if (n.to.t === 'mem') {
      const { name } = n.to;
      const owner = this.value(n.to.obj, scope);
      return () => {
        const made = owner();
        if (!(made instanceof Made) || !made.fields.has(name)) this.fail(`There is no “${name}” to change here.`, n.line);
        const v = read();
        made.fields.set(name, combine ? combine(made.fields.get(name), v) : v);
        return v;
      };
    }
    throw new CodeError('Only a name can be given a value.', 'wrong', n.line);
  }

  /** The full name of something built in, such as ta.sma. Null when it is a value of the script. */
  nameOf(n: Node, scope: Scope): string | null {
    if (n.t === 'id') return scope.find(n.name) ? null : n.name;
    if (n.t !== 'mem') return null;
    const owner = this.nameOf(n.obj, scope);
    return owner === null ? null : `${owner}.${n.name}`;
  }

  /** What a value is called in the script, to name what has no title */
  private called(n: Node | undefined): string {
    if (!n) return '';
    return n.t === 'id' ? n.name : n.t === 'mem' ? n.name : n.t === 'tern' ? this.called(n.c) || this.called(n.a) : n.t === 'bin' && n.op === 'and' ? this.called(n.a) || this.called(n.b) : n.t === 'call' ? n.args.map(a => this.called(a.value)).find(Boolean) ?? '' : '';
  }

  value(n: Node, scope: Scope): Ev {
    switch (n.t) {
      case 'lit': { const { v } = n; return () => v; }
      case 'id': case 'mem': return this.read(n, scope);
      case 'tuple': { const items = n.items.map(i => this.value(i, scope)); return () => items.map(i => i()); }
      case 'un': {
        const a = this.value(n.a, scope);
        return n.op === 'not' ? () => !isTrue(a()) : n.op === '-' ? () => -a() : a;
      }
      case 'bin': return this.binary(n, scope);
      case 'tern': { const [c, a, b] = [this.value(n.c, scope), this.value(n.a, scope), this.value(n.b, scope)]; return () => (isTrue(c()) ? a() : b()); }
      case 'idx': return this.earlier(n, scope);
      case 'call': return this.call(n, scope);
      case 'if': {
        const [c, a, b] = [this.value(n.c, scope), this.block(n.a, scope), n.b ? this.block(n.b, scope) : null];
        return () => (isTrue(c()) ? a() : b ? b() : NaN);
      }
      case 'switch': {
        const of = n.of && this.value(n.of, scope);
        const cases = n.cases.map(({ c, body }) => ({ c: c && this.value(c, scope), work: this.block(body, scope) }));
        return () => {
          const wanted = of?.();
          for (const { c, work } of cases) if (c === null || (of ? c() === wanted : isTrue(c()))) return work();
          return NaN;
        };
      }
      case 'while': {
        const [c, work] = [this.value(n.c, scope), this.block(n.body, scope)];
        return () => {
          let last: any = NaN;
          while (isTrue(c())) {
            this.budget.step();
            last = work();
            if (this.flow === 1) { this.flow = 0; break; }
            this.flow = 0;
          }
          return last;
        };
      }
      case 'for': {
        const [from, to, by] = [this.value(n.from, scope), this.value(n.to, scope), n.by && this.value(n.by, scope)];
        const inner = new Scope(scope);
        const cell: Cell = { v: NaN, past: null };
        inner.vars.set(n.v, cell);
        const work = this.block(n.body, inner);
        return () => {
          const [start, end] = [from(), to()];
          let last: any = NaN;
          if (!Number.isFinite(start) || !Number.isFinite(end)) return last;
          const step = Math.abs(by ? by() : 1) * (end < start ? -1 : 1);
          if (!step) this.fail('A loop goes on in steps of 0.', n.line);
          for (let i = start; step > 0 ? i <= end : i >= end; i += step) {
            this.budget.step();
            cell.v = i;
            last = work();
            if (this.flow === 1) { this.flow = 0; break; }
            this.flow = 0;
          }
          return last;
        };
      }
      case 'forin': {
        const of = this.value(n.of, scope);
        const inner = new Scope(scope);
        const [place, cell]: Cell[] = [{ v: NaN, past: null }, { v: NaN, past: null }];
        if (n.i) inner.vars.set(n.i, place);
        inner.vars.set(n.v, cell);
        const work = this.block(n.body, inner);
        return () => {
          const all = of();
          let last: any = NaN;
          const entries: [any, any][] = all instanceof Map ? [...all] : Array.isArray(all) ? all.map((v, i) => [i, v]) : [];
          for (const [i, v] of entries) {
            this.budget.step();
            place.v = i;
            cell.v = v;
            last = work();
            if (this.flow === 1) { this.flow = 0; break; }
            this.flow = 0;
          }
          return last;
        };
      }
      default: throw new CodeError('This can’t be used as a value.', 'wrong', n.line);
    }
  }

  private read(n: Extract<Node, { t: 'id' | 'mem' }>, scope: Scope): Ev {
    if (n.t === 'id') {
      const cell = scope.find(n.name);
      if (cell) return () => cell.v;
    }
    const name = this.nameOf(n, scope);
    if (name !== null) {
      const [first, second] = name.split('.');
      const own = this.enums.get(first);
      if (own && second) {
        if (!own.has(second)) throw new CodeError(`“${first}” has no “${second}”.`, 'wrong', n.line);
        return () => name;
      }
      const found = variable(this, name);
      if (found) return found.read;
      if (hasBuiltin(name, this.version)) throw new CodeError(`“${name}” needs brackets behind it: ${name}(…).`, 'wrong', n.line);
      if (n.t === 'id' || !scope.find(first)) throw new CodeError(`I don’t know “${name}”. Check how it is written, and that it is made above this line.`, 'wrong', n.line);
    }
    if (n.t !== 'mem') throw new CodeError('This could not be read.', 'wrong', n.line);
    const owner = this.value(n.obj, scope);
    // A value can have the name of a group of constants, as with "size" beside "size.tiny"
    const constant = n.obj.t === 'id' ? variable(this, `${n.obj.name}.${n.name}`) : null;
    return () => {
      const made = owner();
      if (made instanceof Made) return made.fields.get(n.name);
      if (made instanceof Map && made.has(n.name)) return made.get(n.name);
      if (constant) return constant.read();
      return this.fail(`“${n.name}” was asked of something that is empty (na).`, n.line);
    };
  }

  /** Keeps what a name was on earlier candles. */
  private keep(cell: Cell): Cell { if (!cell.past) { cell.past = []; this.cells.push(cell); } return cell; }

  private earlier(n: Extract<Node, { t: 'idx' }>, scope: Scope): Ev {
    const back = this.value(n.i, scope);
    const { p } = this;
    const steps = () => {
      const k = back();
      if (k !== k) return 0;
      if (k < 0) this.fail('The code looks at a later candle, with a negative number between [ ]. That can’t be known yet.', n.line);
      return Math.floor(k);
    };
    const cell = n.obj.t === 'id' ? scope.find(n.obj.name) : undefined;
    if (cell) {
      this.keep(cell);
      return () => { const k = steps(); if (k === 0) return cell.v; const v = k <= p.at ? cell.past![p.at - k] : undefined; return v === undefined ? NaN : v; };
    }
    const name = this.nameOf(n.obj, scope);
    const found = name === null ? null : variable(this, name);
    if (found) {
      const { at } = found;
      const reader = at ? null : this.remembered(found.read);
      return () => { const k = steps(); if (!(k <= p.at)) return NaN; const v = at ? at(p.at - k) : reader!.back(k); return v === undefined ? NaN : v; };
    }
    const read = this.value(n.obj, scope);
    const past: any[] = [];
    return () => { past[p.at] = read(); const k = steps(); const v = k <= p.at ? past[p.at - k] : undefined; return v === undefined ? NaN : v; };
  }

  /** A whole number that is written out in the code: in old versions dividing two of these drops the rest. */
  private isWhole(n: Node): boolean { return (n.t === 'lit' && Boolean(n.isInt)) || (n.t === 'bin' && ['+', '-', '*', '/'].includes(n.op) && this.isWhole(n.a) && this.isWhole(n.b)); }

  private binary(n: Extract<Node, { t: 'bin' }>, scope: Scope): Ev {
    const [a, b] = [this.value(n.a, scope), this.value(n.b, scope)];
    if (n.op === 'and' || n.op === 'or') {
      const isAnd = n.op === 'and';
      // Before version 6 both sides were always worked out, which matters to averages on the right side
      if (this.version >= 6) return isAnd ? () => isTrue(a()) && isTrue(b()) : () => isTrue(a()) || isTrue(b());
      return () => { const x = isTrue(a()); const y = isTrue(b()); return isAnd ? x && y : x || y; };
    }
    if (n.op === '/' && this.version < 6 && this.isWhole(n.a) && this.isWhole(n.b)) return () => Math.trunc(a() / b());
    const work = this.operator(n.op, n.line);
    return () => work(a(), b());
  }
  private operator(op: string, line?: number): (a: any, b: any) => any {
    switch (op) {
      case '+': return (a, b) => a + b;
      case '-': return (a, b) => a - b;
      case '*': return (a, b) => a * b;
      case '/': return (a, b) => (b === 0 ? NaN : a / b);
      case '%': return (a, b) => a % b;
      case '<': return (a, b) => a < b;
      case '>': return (a, b) => a > b;
      case '<=': return (a, b) => a <= b;
      case '>=': return (a, b) => a >= b;
      case '==': return (a, b) => (typeof a === 'boolean' || typeof b === 'boolean' ? isTrue(a) === isTrue(b) : a === b);
      case '!=': return (a, b) => (typeof a === 'number' && typeof b === 'number' ? a < b || a > b : typeof a === 'boolean' || typeof b === 'boolean' ? isTrue(a) !== isTrue(b) : a !== b);
      default: throw new CodeError(`“${op}” can’t be used here.`, 'wrong', line);
    }
  }

  private call(n: Extract<Node, { t: 'call' }>, scope: Scope): Ev {
    const args = n.args;
    // A function can have the same name as a value
    const name = n.fn.t === 'id' && this.funcs.has(n.fn.name) ? n.fn.name : this.nameOf(n.fn, scope);
    if (name !== null) {
      const own = this.funcs.get(name);
      if (own) return this.place(this.pick(own, args.length), args.map(a => ({ name: a.name, read: this.value(a.value, scope) })), n.line);
      const [first, second] = name.split('.');
      const type = this.types.get(first);
      if (type && second === 'new') return this.make(type, args.map(a => ({ name: a.name, read: this.value(a.value, scope) })), scope);
      if (type && second === 'copy') { const read = this.value(args[0].value, scope); return () => { const made = read(); return made instanceof Made ? new Made(made.type, new Map(made.fields)) : NaN; }; }
      if (name === 'request.security' || name === 'security') return this.security(n, scope);
      if (hasBuiltin(name, this.version)) return this.builtin(name, args, scope, n.line);
      if (n.fn.t === 'id' || (!scope.find(first) && variable(this, first) === null)) throw unsupported(`“${name}()” is not something this app can run yet.`, n.line);
    }
    // A value with the name of a function or a group of them does not hide those, as in atr = 3 * atr(14)
    const full = n.fn.t === 'id' ? n.fn.name : n.fn.t === 'mem' && n.fn.obj.t === 'id' && (n.fn.name === 'new' || /^(?:color|ta|math|str|input|strategy|request|ticker|timeframe)$/.test(n.fn.obj.name)) ? `${n.fn.obj.name}.${n.fn.name}` : null;
    if (full && /^(?:request\.)?security$/.test(full)) return this.security(n, scope);
    if (full && hasBuiltin(full, this.version)) return this.builtin(full, args, scope, n.line);
    if (n.fn.t === 'mem') return this.method(n.fn, args, scope, n.line);
    throw new CodeError('This can’t be called.', 'wrong', n.line);
  }

  private pick(funcs: FuncNode[], count: number): FuncNode {
    return funcs.find(f => count <= f.params.length && count >= f.params.filter(q => !q.value).length) ?? funcs[funcs.length - 1];
  }

  /** Lays out a function of the script for one place that calls it, as each place has its own memory. */
  private place(f: FuncNode, args: { name?: string; read: Ev }[], line?: number): Ev {
    if (++this.copies > MOST_COPIES || this.depth > 60) throw unsupported(`“${f.name}” calls itself, or too many others. Pine does not allow that either.`, line);
    const scope = new Scope(this.root());
    const cells = f.params.map((param: Param) => { const cell: Cell = { v: NaN, past: null }; scope.vars.set(param.name, cell); return cell; });
    const reads = f.params.map((param, i) => {
      const given = args.find(a => a.name === param.name) ?? (args[i] && !args[i].name ? args[i] : undefined);
      if (given) return given.read;
      if (!param.value) throw new CodeError(`“${f.name}” needs a value for “${param.name}”.`, 'wrong', line);
      return this.value(param.value, scope);
    });
    this.depth++;
    const work = this.block(f.body, scope);
    this.depth--;
    const count = cells.length;
    return () => {
      // All of them are read before any is set, as one call can be the value of another
      const values = reads.map(r => r());
      for (let i = 0; i < count; i++) cells[i].v = values[i];
      return work();
    };
  }
  private global: Scope | null = null;
  private root(): Scope { return this.global!; }

  private make(type: Extract<Node, { t: 'type' }>, args: { name?: string; read: Ev }[], scope: Scope): Ev {
    const reads = type.fields.map((field, i) => {
      const given = args.find(a => a.name === field.name) ?? (args[i] && !args[i].name ? args[i] : undefined);
      const read = given?.read ?? (field.value ? this.value(field.value, scope) : () => (field.type === 'bool' ? false : NaN));
      return [field.name, read] as const;
    });
    return () => new Made(type.name, new Map(reads.map(([name, read]) => [name, read()])));
  }

  private builtin(name: string, args: { name?: string; value: Node }[], scope: Scope, line?: number): Ev {
    const naming = this.naming;
    const reads = args.map(a => ({ name: a.name, read: this.value(a.value, scope), node: a.value }));
    this.naming = naming;
    return callBuiltin(this, name, reads, { line, called: this.called(args[0]?.value), nameOf: node => this.nameOf(node, scope) });
  }

  /** thing.does(x): which one it is depends on what the thing is, which is only known once it runs. */
  private method(fn: Extract<Node, { t: 'mem' }>, args: { name?: string; value: Node }[], scope: Scope, line?: number): Ev {
    const owner = this.value(fn.obj, scope);
    const rest = args.map(a => ({ name: a.name, read: this.value(a.value, scope), node: a.value }));
    let thing: any;
    const self = { name: undefined as string | undefined, read: () => thing, node: fn.obj };
    const own = (this.funcs.get(fn.name) ?? []).filter(f => f.isMethod || f.params.length > 0);
    const placed = own.map(f => ({ type: f.params[0]?.type?.replace(/<.*|\[\]/, m => (m === '[]' ? 'array' : '')) ?? '', count: f.params.length, needed: f.params.filter(q => !q.value).length, work: this.place(f, [self, ...rest], line) }));
    const works = new Map<string, Ev>();
    return () => {
      thing = owner();
      const kind = kindOf(thing);
      if (placed.length > 0) {
        const fits = placed.filter(x => args.length + 1 <= x.count && args.length + 1 >= x.needed);
        const best = fits.find(x => x.type === kind || (x.type.includes('array') && kind === 'array') || (thing instanceof Made && x.type === thing.type)) ?? fits[0] ?? placed[0];
        return best.work();
      }
      if (thing instanceof Made && fn.name === 'copy') return new Made(thing.type, new Map(thing.fields));
      let work = works.get(kind);
      if (!work) {
        const name = methodOf(kind, fn.name);
        if (!name) this.fail(thing !== thing || thing === null ? `“.${fn.name}()” was asked of something that is empty (na).` : `“.${fn.name}()” is not something this app can run yet.`, line);
        works.set(kind, work = callBuiltin(this, name!, [self, ...rest], { line, called: '', nameOf: node => this.nameOf(node, scope) }));
      }
      return work();
    };
  }

  /** Whether a value only uses candles before the newest one, so that it was known when that one started. */
  private isPast(n: Node): boolean {
    if (n.t === 'idx') return !(n.i.t === 'lit' && n.i.v === 0);
    if (n.t === 'lit') return true;
    if (n.t === 'tuple') return n.items.every(i => this.isPast(i));
    if (n.t === 'bin') return this.isPast(n.a) && this.isPast(n.b);
    if (n.t === 'id') return this.settled.has(n.name);
    if (n.t === 'call' && n.fn.t === 'mem') return /^(?:highest|lowest|sma|ema|rma|wma|max|min|avg|abs|round|sum)$/.test(n.fn.name) && n.args.length > 1 && n.args.every(a => this.isPast(a.value));
    return false;
  }

  private security(n: Extract<Node, { t: 'call' }>, scope: Scope): Ev {
    const names = ['symbol', 'timeframe', 'expression', 'gaps', 'lookahead'];
    const arg = (name: string, other?: string) => n.args.find(a => a.name === name || (other && a.name === other)) ?? (n.args[names.indexOf(name)]?.name ? undefined : n.args[names.indexOf(name)]);
    const expression = arg('expression')?.value;
    const [symbol, frame] = [arg('symbol'), arg('timeframe', 'resolution')].map(a => a && this.value(a.value, scope));
    if (!expression || !symbol || !frame) throw new CodeError('request.security needs a symbol, a timeframe and a value.', 'wrong', n.line);
    const [gaps, ahead] = [arg('gaps'), arg('lookahead')].map(a => a && this.value(a.value, scope));
    const place = this.asked++;
    const read = this.value(expression, scope);
    if (this.kept) {
      const values: any[] = [];
      this.kept.set(place, values);
      return () => (values[this.p.at] = read());
    }
    let longer: Longer | null | undefined;
    let values: any[] = [];
    let [hasGaps, isAhead] = [false, false];
    return () => {
      if (longer === undefined) {
        longer = this.longerFor(String(symbol()), String(frame() ?? ''), n.line);
        hasGaps = /gaps_on|^true$/.test(String(gaps?.() ?? ''));
        isAhead = /lookahead_on|^true$/.test(String(ahead?.() ?? ''));
        if (longer) values = longer.kept.get(place) ?? [];
        if (longer && isAhead && !this.isPast(expression)) {
          isAhead = false;
          this.notes.add('It asks for longer candles before they have closed (lookahead_on), which would show the future in a test. I use them once they have closed.');
        }
      }
      if (longer === null) return read();
      const { at } = this.p;
      const j = isAhead ? longer.within[at] : longer.closed[at];
      if (hasGaps && at > 0 && j === (isAhead ? longer.within[at - 1] : longer.closed[at - 1])) return NaN;
      const v = j < 0 ? undefined : values[j];
      return v === undefined ? NaN : v;
    };
  }

  private longerFor(symbol: string, frame: string, line?: number): Longer | null {
    const isHeikin = symbol.startsWith('heikinashi:');
    const wanted = symbol.replace(/^heikinashi:/, '');
    const { pair } = this.run.env;
    const plain = (s: string) => s.replace(/^.*:/, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (wanted !== '' && plain(wanted) !== plain(pair)) throw unsupported(`This code also needs the prices of ${wanted}. The app can only give it the market on the chart.`, line);
    const size = frame === '' ? { seconds: this.run.env.seconds, months: 0 } : readFrame(frame);
    if (!size) throw new CodeError(`“${frame}” is not a timeframe.`, 'wrong', line);
    const own = this.run.env.seconds;
    if (size.seconds < own) throw unsupported(`This code needs candles of ${frame.replace(/^(\d+)$/, '$1 minutes')}, which are shorter than those on the chart. Pick a chart with candles at least that short.`, line);
    if (size.seconds === own && !isHeikin) return null;
    const key = `${isHeikin}${size.seconds}`;
    const known = this.longer.get(key);
    if (known) return known;
    this.longest = Math.max(this.longest, size.seconds);
    const { candles } = this;
    const grouped: Candle[] = [];
    const within = new Int32Array(candles.length);
    candles.forEach((c, i) => {
      const time = groupStart(c.time, size.seconds, size.months > 0, size.months);
      const last = grouped[grouped.length - 1];
      if (last && last.time === time) { last.high = Math.max(last.high, c.high); last.low = Math.min(last.low, c.low); last.close = c.close; last.volume += c.volume; }
      else grouped.push({ ...c, time });
      within[i] = grouped.length - 1;
    });
    const closed = new Int32Array(candles.length);
    candles.forEach((c, i) => {
      const { time } = grouped[within[i]];
      const end = size.months > 0 ? (() => { const d = new Date(time * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + size.months) / 1000; })() : time + size.seconds;
      // The last of its candles closes it. The newest one on a live chart can still be forming.
      const isWhole = c.time + own >= end && !(this.run.env.isLive && i === candles.length - 1);
      closed[i] = isWhole ? within[i] : within[i] - 1;
    });
    let used = grouped;
    if (isHeikin) {
      let before: Candle | null = null;
      used = grouped.map(c => {
        const close = (c.open + c.high + c.low + c.close) / 4;
        const open = before ? (before.open + before.close) / 2 : (c.open + c.close) / 2;
        return (before = { ...c, open, close, high: Math.max(c.high, open, close), low: Math.min(c.low, open, close) });
      });
    }
    const kept = new Map<number, any[]>();
    const { at } = this.p;
    const engine = new Engine(this.script, this.run, used, kept, this.budget, size);
    engine.execute();
    this.p.at = at;
    const longer = { engine, closed, within, kept };
    this.longer.set(key, longer);
    return longer;
  }

  execute(): this {
    // Functions read the names of the script itself
    this.global = new Scope(null);
    const { global } = this;
    const body = this.hoist(this.script.body);
    const work = this.block(body, global, true);
    const { p, count, broker, cells, after } = this;
    for (let i = 0; i < count; i++) {
      p.at = i;
      this.budget.step();
      if (this.isStrategy) { broker.atOpen(); broker.during(); }
      this.flow = 0;
      work();
      if (this.isStrategy && broker.onClose) broker.atOpen(p.close[i]);
      for (let k = 0; k < cells.length; k++) cells[k].past![i] = cells[k].v;
      for (let k = 0; k < after.length; k++) after[k]();
    }
    if (this.isStrategy) broker.finish();
    return this;
  }

  /** The code does not say where its lines go */
  private get isAuto() { return this.onPrice === null && this.script.version === 0; }

  result(): CodeResult {
    const events = this.events.filter(e => e.at.length > 0 || e.side);
    // Languages that do not say where their lines belong: on the price, if they keep close to it
    if (this.isAuto) this.lines.forEach(l => { l.onPrice = keepsToPrice(l.values, this.p.close); });
    return {
      title: this.title, isStrategy: this.isStrategy, onPrice: this.onPrice ?? (this.lines.length === 0 || this.lines.some(l => l.onPrice)), inputs: this.inputs, lines: this.lines, levels: this.levels, fills: this.fills,
      events, trades: this.broker.trades, drawn: drawnOf(this), notes: [...this.notes],
    };
  }
}

/** Whether a line lies around the price */
export const keepsToPrice = (values: number[], close: number[]): boolean => {
  const step = Math.max(1, Math.floor(values.length / 400));
  let [near, seen] = [0, 0];
  for (let i = values.length - 1; i >= 0; i -= step) if (Number.isFinite(values[i])) { seen++; if (Math.abs(values[i] / close[i] - 1) < 0.3) near++; }
  if (seen < 3 || near / seen < 0.9) return false;
  // An index such as 50 can lie near a price of 50 by chance. It does not go along with it.
  const known = values.flatMap((v, i) => (i % step === 0 && Number.isFinite(v) ? [[v, close[i]]] : []));
  const mean = (k: number) => known.reduce((s, x) => s + x[k], 0) / known.length;
  const [a, b] = [mean(0), mean(1)];
  const of = (f: (x: number[]) => number) => known.reduce((s, x) => s + f(x), 0);
  const [va, vb] = [of(x => (x[0] - a) ** 2), of(x => (x[1] - b) ** 2)];
  return va === 0 || vb === 0 || of(x => (x[0] - a) * (x[1] - b)) / Math.sqrt(va * vb) > 0.2;
};

export const runScript = (script: Script, input: RunInput): CodeResult => {
  const engine = new Engine(script, input, input.candles);
  try {
    engine.execute();
  } catch (e) {
    if (e instanceof RangeError) throw new CodeError('This code calls itself too many times.', 'failed');
    throw e;
  }
  return { ...engine.result(), longest: engine.longest };
};

export const runPine = (input: RunInput): CodeResult => runScript(parsePine(input.text), input);
export type { InputValue };
