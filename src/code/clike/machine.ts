import { Budget, CodeError, unsupported } from '../types';
import type { Arg, Class, Expr, Func, Made, Program, Stmt, Type } from './parse';

/**
 * Runs C-like code. Everything that the code can reach is a number, a text, or one of the classes below, and members are
 * looked up in their own tables. So there is no way from the code to the app, the page, or anything of the user.
 */

export interface Ref { get: () => any; set: (v: any) => void }
export class List {
  isSeries = false;
  /** Goes up with each change, so that what was worked out from it can be kept */
  version = 0;
  constructor(public data: any[], readonly fill: any = 0, readonly type = 'double') {}
  place(i: number) { return this.isSeries ? this.data.length - 1 - i : i; }
  resize(n: number) { const size = Math.max(0, Math.min(5_000_000, Math.trunc(n))); const { length } = this.data; this.version++; if (size < length) this.data.length = size; else for (let k = length; k < size; k++) this.data.push(typeof this.fill === 'function' ? this.fill() : this.fill); }
}
/** Something of the platform, such as a position or an indicator */
export class Thing {
  readonly get = new Map<string, () => any>();
  readonly set = new Map<string, (v: any) => void>();
  readonly calls = new Map<string, (...args: any[]) => any>();
  at?: (i: any) => any;
  put?: (i: any, v: any) => void;
  items?: () => any[];
  /** What it counts as where a number is needed */
  value?: () => any;
  constructor(readonly kind: string, get: Record<string, () => any> = {}, calls: Record<string, (...args: any[]) => any> = {}) {
    Object.entries(get).forEach(([k, v]) => this.get.set(k, v));
    Object.entries(calls).forEach(([k, v]) => this.calls.set(k, v));
  }
}
export class Obj { readonly fields: Record<string, any> = Object.create(null); constructor(readonly cls: Made_) {} }
interface Made_ { name: string; def: Class; base: Made_ | null; hostBase: string | null }

export interface HostName { type: string; dims?: number; get: () => any; set?: (v: any) => void }
export interface HostFunc { type: string; run: (...args: any[]) => any; /** Arguments that it gives a value back in */ refs?: number[] }
export interface Host {
  language: string;
  isSharp: boolean;
  name: (name: string) => HostName | undefined;
  func: (name: string) => HostFunc | undefined;
  /** Something of a class that has no object, such as Math.PI or MovingAverageType.Simple */
  fixed: (of: string, name: string) => HostName | undefined;
  fixedFunc: (of: string, name: string) => HostFunc | undefined;
  make: (type: Type, args: any[]) => any;
  /** Reading beyond the end of a list gives this instead of an error */
  beyond?: number;
}

type Run = (f: any[]) => any;
interface Value { run: Run; type: string; dims: number }
interface Slot { slot: number; type: string; dims: number; isRef: boolean; cell?: { v: any } }
class Names { readonly all = new Map<string, Slot>(); constructor(readonly parent: Names | null) {} find(n: string): Slot | undefined { return this.all.get(n) ?? this.parent?.find(n); } }
interface Context { cls: Made_ | null; names: Names; size: number; returns: string }

const INTS = new Set(['int', 'uint', 'long', 'ulong', 'short', 'ushort', 'char', 'uchar', 'byte', 'sbyte', 'datetime', 'color']);
export const isInt = (type: string) => INTS.has(type);
const isNumeric = (type: string) => INTS.has(type) || type === 'double' || type === 'float' || type === 'decimal' || type === 'bool';
export const plain = (v: any): any => (v instanceof Thing && v.value ? v.value() : v);
const numberOf = (v: any): number => { const x = plain(v); return typeof x === 'number' ? x : typeof x === 'boolean' ? (x ? 1 : 0) : x === null || x === undefined ? 0 : typeof x === 'string' ? Number(x) || 0 : NaN; };
const truthy = (v: any): boolean => { const x = plain(v); return typeof x === 'number' ? x !== 0 : Boolean(x); };
export const textOf = (v: any, isSharp = false): string => { const x = plain(v); return x === null || x === undefined ? '' : typeof x === 'boolean' ? (isSharp ? (x ? 'True' : 'False') : String(x)) : typeof x === 'number' ? String(Number.isInteger(x) ? x : Number(x.toPrecision(15))) : typeof x === 'string' ? x.replace(/^\w+\.(?=\w+$)/, isSharp ? '' : '$&') : x instanceof Thing ? x.kind : ''; };
const same = (a: any, b: any): boolean => { const [x, y] = [plain(a), plain(b)]; return x === y || (x === undefined ? null : x) === (y === undefined ? null : y) || (typeof x !== typeof y && ['number', 'boolean'].includes(typeof x) && ['number', 'boolean'].includes(typeof y) && Number(x) === Number(y)); };
/** 0.00, F2, N1 … */
export const formatted = (v: any, format?: string): string => {
  if (typeof v !== 'number' || !format) return textOf(v, true);
  const m = /^[FfNn](\d*)$/.exec(format);
  if (m) return v.toFixed(Math.min(20, Number(m[1] || 2)));
  const dots = /^[#0,]*(?:\.([#0]+))?/.exec(format);
  return dots ? v.toFixed(Math.min(20, dots[1]?.length ?? 0)) : String(v);
};

export class Machine {
  readonly budget = new Budget();
  private readonly globals = new Map<string, Slot>();
  private readonly classes = new Map<string, Made_>();
  private readonly enums = new Map<string, Map<string, any>>();
  private readonly loose = new Map<string, any>();
  private readonly ready = new Map<Func, { run: (self: any, args: any[]) => any }>();
  private depth = 0;
  constructor(readonly program: Program, readonly host: Host) {
    const learn = (list: Class[]) => list.forEach(def => { this.classes.set(def.name, { name: def.name, def, base: null, hostBase: def.base }); learn(def.classes); this.learnEnums(def.enums); });
    this.learnEnums(program.enums);
    learn(program.classes);
    this.classes.forEach(c => { c.base = c.def.base ? this.classes.get(c.def.base) ?? null : null; if (c.base === c) c.base = null; if (c.base) c.hostBase = c.base.hostBase; });
  }
  private learnEnums(list: Program['enums']) {
    list.forEach(({ name, items }) => {
      const made = new Map<string, any>();
      let next = 0;
      items.forEach(x => {
        if (x.value) next = numberOf(this.constant(x.value));
        const v = this.host.isSharp ? `${name}.${x.name}` : next;
        next++;
        made.set(x.name, v);
        if (!this.host.isSharp) this.loose.set(x.name, v);
      });
      this.enums.set(name, made);
    });
  }
  enumOf(name: string) { return this.enums.get(name); }
  constant(e: Expr): any { const c = this.context(null); return this.expr(e, c).run(new Array(c.size + 4)); }
  private context(cls: Made_ | null): Context { return { cls, names: new Names(null), size: 2, returns: 'void' }; }

  /** Makes the names of the program itself. `given` replaces first values, for settings. */
  start(given: (field: Program['fields'][number], value: any) => any = (_, v) => v) {
    this.program.fields.forEach(field => {
      const { type, made } = field;
      const slot: Slot = { slot: -1, type: type.name, dims: type.dims + made.dims.length, isRef: false, cell: { v: undefined } };
      const c = this.context(null);
      const value = this.first(type, made, c).run(new Array(c.size + 4));
      slot.cell!.v = given(field, value);
      this.globals.set(made.name, slot);
    });
  }
  global(name: string): { v: any } | undefined { return this.globals.get(name)?.cell; }
  has(name: string) { return this.program.funcs.some(f => f.name === name && f.body.t !== 'none'); }
  call(name: string, args: any[]): any {
    const f = this.program.funcs.find(x => x.name === name && x.body.t !== 'none');
    return f ? this.function(f, null).run(null, args) : undefined;
  }
  callOn(obj: Obj, name: string, args: any[]): any { const found = this.method(obj.cls, name, args.length); return found ? this.function(found.func, found.cls).run(obj, args) : undefined; }
  hasMethod(obj: Obj, name: string) { return Boolean(this.method(obj.cls, name, null)); }
  classNamed(name: string) { return this.classes.get(name); }

  create(cls: Made_, args: any[] = []): Obj {
    const obj = new Obj(cls);
    const fill = (c: Made_) => {
      if (c.base) fill(c.base);
      c.def.fields.forEach(({ type, made, read }) => { if (read) return; const ctx = this.context(c); const f = new Array(8); f[0] = obj; const v = this.first(type, made, ctx).run; obj.fields[made.name] = v(f); });
    };
    fill(cls);
    const build = (c: Made_) => { const maker = c.def.makers.find(m => m.body.t !== 'none' && m.params.length === (c === cls ? args.length : 0)) ?? c.def.makers.find(m => m.body.t !== 'none' && m.params.filter(p => !p.init).length <= args.length); if (c.base) build(c.base); if (maker) this.function(maker, c).run(obj, c === cls ? args : []); };
    build(cls);
    return obj;
  }
  private method(cls: Made_ | null, name: string, count: number | null, args?: Value[]): { func: Func; cls: Made_ } | null {
    for (let c = cls; c; c = c.base) { const func = this.best(c.def.funcs.filter(f => f.name === name && f.body.t !== 'none'), count, args); if (func) return { func, cls: c }; }
    return null;
  }
  /** Of several functions with one name, the one that fits what it is given */
  private best(list: Func[], count: number | null, args?: Value[]): Func | null {
    if (count === null || list.length <= 1) return list[0] ?? null;
    const fits = list.filter(f => count <= f.params.length && count >= f.params.filter(p => !p.init).length);
    if (fits.length <= 1 || !args) return fits[0] ?? null;
    const score = (f: Func) => args.reduce((s, a, k) => { const p = f.params[k].type; return s + (p.dims > 0 !== a.dims > 0 ? -5 : p.name === a.type ? 2 : isNumeric(p.name) === isNumeric(a.type) ? 1 : -3); }, 0);
    return [...fits].sort((a, b) => score(b) - score(a))[0];
  }

  private function(func: Func, cls: Made_ | null): { run: (self: any, args: any[]) => any } {
    const known = this.ready.get(func);
    if (known) return known;
    const made = { run: (_: any, __: any[]): any => undefined };
    this.ready.set(func, made);
    const c: Context = { cls, names: new Names(null), size: 2, returns: func.type.name };
    const params = func.params.map(p => {
      const slot = this.add(c, p.name, p.type.name, p.type.dims, p.isRef && p.type.dims === 0);
      return { slot: slot.slot, init: p.init ? this.expr(p.init, c).run : null, convert: p.isRef ? (v: any) => v : this.convert(p.type.name, p.type.dims) };
    });
    const body = this.stmt(func.body, c);
    const back = this.convert(func.type.name, func.type.dims);
    made.run = (self, args) => {
      if (++this.depth > 400) throw new CodeError('This code calls itself too many times.', 'failed', func.line);
      this.budget.step();
      const f = new Array(c.size);
      f[0] = self;
      for (let k = 0; k < params.length; k++) { const p = params[k]; f[p.slot] = k < args.length && args[k] !== undefined ? p.convert(args[k]) : p.init ? p.convert(p.init(f)) : 0; }
      body(f);
      this.depth--;
      return f[1] === undefined ? undefined : back(f[1]);
    };
    return made;
  }
  private add(c: Context, name: string, type: string, dims: number, isRef = false): Slot { const slot = { slot: c.size++, type, dims, isRef }; c.names.all.set(name, slot); return slot; }
  private convert(type: string, dims = 0): (v: any) => any {
    if (dims > 0) return v => v;
    if (isInt(type)) return v => { const x = numberOf(v); return x !== x ? 0 : Math.trunc(x); };
    if (type === 'double' || type === 'float' || type === 'decimal') return numberOf;
    if (type === 'bool') return truthy;
    if (type === 'string') return v => (v === null || v === undefined ? (this.host.isSharp ? null : '') : textOf(v, this.host.isSharp));
    return v => v;
  }
  /** What a name holds before it is given anything */
  private zero(type: Type, dims: number): () => any {
    if (dims > 0) return () => (this.host.isSharp ? null : new List([], this.zero(type, 0)(), type.name));
    if (isNumeric(type.name)) return () => (type.name === 'bool' ? false : 0);
    if (type.name === 'string') return () => (this.host.isSharp ? null : '');
    const cls = this.classes.get(type.name);
    if (this.host.isSharp) { const first = this.enums.get(type.name)?.values().next().value; return () => first ?? null; }
    if (cls) return () => this.create(cls);
    if (this.enums.has(type.name) || /^ENUM_/.test(type.name)) return () => 0;
    return () => this.host.make(type, []) ?? 0;
  }
  private first(type: Type, made: Made, c: Context): Value {
    const dims = type.dims + made.dims.length;
    const value = (run: Run): Value => ({ run, type: type.name, dims });
    if (made.dims.length > 0) {
      const sizes = made.dims.map(d => (d ? this.expr(d, c).run : null));
      const zero = this.zero(type, 0);
      const isPlain = isNumeric(type.name) || type.name === 'string';
      const items = made.init?.t === 'list' ? made.init.items : null;
      const build = (f: any[], level: number, given: Expr[] | null): List => {
        const size = sizes[level] ? Math.trunc(numberOf(sizes[level]!(f))) : given?.length ?? 0;
        const isLast = level === sizes.length - 1;
        const list = new List([], isLast ? (isPlain ? zero() : zero) : () => build(f, level + 1, null), type.name);
        list.resize(size);
        given?.forEach((e, k) => { if (k < list.data.length || !sizes[level]) list.data[k] = e.t === 'list' ? build(f, level + 1, e.items) : this.convert(type.name)(this.expr(e, c).run(f)); });
        return list;
      };
      return value(f => build(f, 0, items));
    }
    if (made.args) { const cls = this.classes.get(type.name); const args = made.args.map(a => this.expr(a.value, c).run); return value(f => { const given = args.map(a => a(f)); return cls ? this.create(cls, given) : this.host.make(type, given); }); }
    if (!made.init) { const zero = this.zero(type, dims); return value(zero); }
    if (made.init.t === 'list') {
      const items = made.init.items.map(e => this.expr(e, c).run);
      if (dims > 0) return value(f => new List(items.map(x => x(f)), 0, type.name));
      const zero = this.zero(type, 0);
      const cls = this.classes.get(type.name);
      return value(f => { const made_ = zero(); if (made_ instanceof Obj) cls!.def.fields.forEach((x, k) => { if (items[k]) made_.fields[x.name] = items[k](f); }); return made_; });
    }
    const init = this.expr(made.init, c);
    if (type.name === 'var') return { run: init.run, type: init.type, dims: init.dims };
    const convert = this.convert(type.name, dims);
    return value(f => convert(init.run(f)));
  }

  // --- Statements. They answer 0 to go on, 1 for break, 2 for continue and 3 for return. ---

  private body(list: Stmt[], c: Context): (f: any[]) => number {
    const runs = list.filter(s => s.t !== 'none').map(s => this.stmt(s, c));
    const { length } = runs;
    return f => { for (let k = 0; k < length; k++) { const r = runs[k](f); if (r !== 0) return r; } return 0; };
  }
  private inner(c: Context): Context { const names = new Names(c.names); return new Proxy2(c, names) as unknown as Context; }
  private stmt(s: Stmt, c: Context): (f: any[]) => number {
    switch (s.t) {
      case 'none': return () => 0;
      case 'block': return this.body(s.body, this.inner(c));
      case 'expr': { const { run } = this.expr(s.e, c); return f => { run(f); return 0; }; }
      case 'var': {
        const runs = s.names.map(made => {
          const first = this.first(s.type, made, c);
          const slot = this.add(c, made.name, first.type, first.dims);
          if (!s.isStatic) return (f: any[]) => { f[slot.slot] = first.run(f); };
          const cell = { v: undefined as any };
          slot.cell = cell;
          let isMade = false;
          return (f: any[]) => { if (!isMade) { isMade = true; cell.v = first.run(f); } };
        });
        return f => { for (const run of runs) run(f); return 0; };
      }
      case 'if': { const test = this.expr(s.c, c).run; const a = this.stmt(s.a, this.inner(c)); const b = s.b ? this.stmt(s.b, this.inner(c)) : null; return f => (truthy(test(f)) ? a(f) : b ? b(f) : 0); }
      case 'for': {
        const own = this.inner(c);
        const start = s.start ? this.stmt(s.start, own) : null;
        const test = s.c ? this.expr(s.c, own).run : null;
        const body = this.stmt(s.body, this.inner(own));
        const steps = s.step.map(e => this.expr(e, own).run);
        return f => { start?.(f); while (!test || truthy(test(f))) { this.budget.step(); const r = body(f); if (r === 1) break; if (r === 3) return 3; for (const step of steps) step(f); } return 0; };
      }
      case 'each': {
        const own = this.inner(c);
        const of = this.expr(s.of, own);
        const slot = this.add(own, s.name, s.type.name === 'var' ? 'any' : s.type.name, s.type.dims).slot;
        const body = this.stmt(s.body, this.inner(own));
        return f => { const all = of.run(f); const items = all instanceof List ? [...all.data] : all instanceof Thing && all.items ? [...all.items()] : []; for (const item of items) { this.budget.step(); f[slot] = item; const r = body(f); if (r === 1) break; if (r === 3) return 3; } return 0; };
      }
      case 'while': {
        const test = this.expr(s.c, c).run;
        const body = this.stmt(s.body, this.inner(c));
        return f => { if (!s.isAfter && !truthy(test(f))) return 0; do { this.budget.step(); const r = body(f); if (r === 1) break; if (r === 3) return 3; } while (truthy(test(f))); return 0; };
      }
      case 'switch': {
        const on = this.expr(s.on, c).run;
        const own = this.inner(c);
        const cases = s.cases.map(x => ({ of: x.of.map(e => this.expr(e, own).run), body: this.body(x.body, own) }));
        const other = s.cases.findIndex(x => x.isDefault);
        return f => { const v = on(f); let k = cases.findIndex(x => x.of.some(e => same(e(f), v))); if (k < 0) k = other; if (k < 0) return 0; for (; k < cases.length; k++) { const r = cases[k].body(f); if (r === 1) return 0; if (r !== 0) return r; } return 0; };
      }
      case 'break': return () => 1;
      case 'continue': return () => 2;
      case 'return': { if (!s.value) return () => 3; const { run } = this.expr(s.value, c); return f => { f[1] = run(f); return 3; }; }
      case 'try': { const body = this.stmt(s.body, this.inner(c)); const last = s.last ? this.stmt(s.last, this.inner(c)) : null; return f => { const r = body(f); last?.(f); return r; }; }
    }
  }

  // --- Values ----------------------------------------------------------------

  private expr(e: Expr, c: Context): Value {
    const value = (type: string, run: Run, dims = 0): Value => ({ run, type, dims });
    switch (e.t) {
      case 'lit': { const { v } = e; return value(e.type, () => v); }
      case 'join': { const parts = e.parts.map(p => (typeof p === 'string' ? p : { run: this.expr(p.e, c).run, format: p.format })); return value('string', f => parts.map(p => (typeof p === 'string' ? p : formatted(plain(p.run(f)), p.format))).join('')); }
      case 'id': return this.name(e.name, e.line, c);
      case 'un': {
        const a = this.expr(e.a, c);
        if (e.op === '!') return value('bool', f => !truthy(a.run(f)));
        if (e.op === '~') return value('int', f => ~numberOf(a.run(f)));
        return value(a.type === 'bool' ? 'int' : a.type, e.op === '-' ? f => -numberOf(a.run(f)) : f => numberOf(a.run(f)));
      }
      case 'bin': return this.binary(e.op, this.expr(e.a, c), this.expr(e.b, c), e.line);
      case 'tern': { const [t, a, b] = [this.expr(e.c, c), this.expr(e.a, c), this.expr(e.b, c)]; return value(a.type === b.type ? a.type : isNumeric(a.type) && isNumeric(b.type) ? 'double' : isNumeric(a.type) ? b.type : a.type, f => (truthy(t.run(f)) ? a.run(f) : b.run(f)), a.dims); }
      case 'cast': { const a = this.expr(e.a, c); const convert = this.convert(e.type.name, e.type.dims); return value(e.type.name, f => convert(a.run(f)), e.type.dims); }
      case 'is': { const a = this.expr(e.a, c); return value('bool', f => { const v = a.run(f); return v instanceof Thing ? v.kind === e.type.name : v instanceof Obj ? v.cls.name === e.type.name : v !== null && v !== undefined; }); }
      case 'list': { const items = e.items.map(x => this.expr(x, c)); return value(items[0]?.type ?? 'double', f => new List(items.map(x => x.run(f)), 0), 1); }
      case 'step': {
        const by = e.op === '++' ? 1 : -1;
        const slot = e.a.t === 'id' ? c.names.find(e.a.name) : undefined;
        if (slot && !slot.isRef && !slot.cell) { const s = slot.slot; return value(slot.type, e.isAfter ? f => { const v = f[s]; f[s] = v + by; return v; } : f => (f[s] += by)); }
        const place = this.place(e.a, c);
        return value(place.type, f => { const ref = place.at(f); const v = numberOf(ref.get()); ref.set(v + by); return e.isAfter ? v : v + by; });
      }
      case 'set': return this.assign(e, c);
      case 'idx': {
        const [obj, i] = [this.expr(e.obj, c), this.expr(e.i, c)];
        const read = this.reader(e.line);
        return value(obj.dims > 0 ? obj.type : obj.type === 'string' ? 'int' : 'any', f => read(obj.run(f), i.run(f)), Math.max(0, obj.dims - 1));
      }
      case 'mem': return this.member(e, c);
      case 'call': return this.calling(e.fn, e.args, e.line, c);
      case 'new': return this.making(e, c);
      case 'out': { const slot = this.add(c, e.name, e.type.name === 'var' ? 'any' : e.type.name, e.type.dims); return value(e.type.name, f => f[slot.slot]); }
      case 'lambda': {
        const own = this.inner(c);
        const slots = e.params.map(p => this.add(own, p, 'any', 0).slot);
        const body = this.expr(e.body, own);
        return value('any', f => (...args: any[]) => { slots.forEach((s, k) => { f[s] = args[k]; }); return plain(body.run(f)); });
      }
    }
  }
  private reader(line: number): (obj: any, i: any) => any {
    const { beyond } = this.host;
    return (obj, i) => {
      if (obj instanceof List) {
        const k = obj.place(numberOf(i));
        const v = obj.data[Math.trunc(k)];
        if (v !== undefined) return v;
        if (k >= 0 && k < obj.data.length) return 0;
        if (beyond !== undefined) return beyond;
        throw new CodeError(`This asks for place ${numberOf(i)} of a list that has ${obj.data.length} places.`, 'failed', line);
      }
      if (obj instanceof Thing && obj.at) return obj.at(typeof i === 'string' ? i : plain(i));
      if (typeof obj === 'string') return obj.charCodeAt(numberOf(i)) || 0;
      if (obj === null || obj === undefined) throw new CodeError('This uses something that was never made (it is empty here).', 'failed', line);
      throw new CodeError('This can’t be read with [ ].', 'wrong', line);
    };
  }
  private writer(line: number): (obj: any, i: any, v: any) => void {
    return (obj, i, v) => {
      if (obj instanceof List) {
        const k = Math.trunc(obj.place(numberOf(i)));
        if (!(k >= 0 && k < obj.data.length)) { if (this.host.beyond !== undefined) return; throw new CodeError(`This writes to place ${numberOf(i)} of a list that has ${obj.data.length} places.`, 'failed', line); }
        obj.data[k] = isInt(obj.type) ? Math.trunc(numberOf(v)) : plain(v);
        obj.version++;
      } else if (obj instanceof Thing && obj.put) obj.put(typeof i === 'string' ? i : plain(i), plain(v));
      else throw new CodeError(obj === null || obj === undefined ? 'This uses something that was never made (it is empty here).' : 'This can’t be written to with [ ].', 'failed', line);
    };
  }

  private name(name: string, line: number, c: Context): Value {
    const slot = c.names.find(name);
    if (slot) { const { slot: s, cell, type, dims } = slot; return { type, dims, run: cell ? () => cell.v : slot.isRef ? f => f[s].get() : f => f[s] }; }
    if (name === 'this') return { type: c.cls?.name ?? 'any', dims: 0, run: f => f[0] };
    const own = this.fieldOf(c.cls, name);
    if (own) return own.read ? { type: own.type.name, dims: own.type.dims, run: f => this.function(own.read!, c.cls).run(f[0], []) } : { type: own.type.name, dims: own.type.dims + own.made.dims.length, run: f => f[0].fields[name] };
    const global = this.globals.get(name);
    if (global) { const cell = global.cell!; return { type: global.type, dims: global.dims, run: () => cell.v }; }
    if (this.loose.has(name)) { const v = this.loose.get(name); return { type: 'int', dims: 0, run: () => v }; }
    // A function of the code that is handed over, as in Positions.Closed += OnClosed
    const handed = this.method(c.cls, name, null);
    if (handed) return { type: 'function', dims: 0, run: f => { const self = f[0]; return (...args: any[]) => this.function(handed.func, handed.cls).run(self, args); } };
    const host = this.host.name(name);
    if (host) return { type: host.type, dims: host.dims ?? 0, run: host.get };
    if (this.program.fields.some(x => x.name === name)) throw new CodeError(`“${name}” is used before it is made.`, 'wrong', line);
    throw new CodeError(`I don’t know “${name}”. Either it is misspelled, or it is something of ${this.host.language} that the app doesn’t have yet.`, 'unsupported', line);
  }
  private fieldOf(cls: Made_ | null, name: string) { for (let k = cls; k; k = k.base) { const x = k.def.fields.find(f => f.made.name === name); if (x) return x; } return null; }

  /** A place that can be written to */
  private place(e: Expr, c: Context): { type: string; at: (f: any[]) => Ref } {
    if (e.t === 'out') { const { type } = this.expr(e, c); const slot = c.names.find(e.name)!; return { type, at: f => ({ get: () => f[slot.slot], set: v => { f[slot.slot] = v; } }) }; }
    if (e.t === 'id') {
      const slot = c.names.find(e.name);
      if (slot) { const { slot: s, cell, type } = slot; return { type, at: cell ? () => ({ get: () => cell.v, set: v => { cell.v = v; } }) : slot.isRef ? f => f[s] : f => ({ get: () => f[s], set: v => { f[s] = v; } }) }; }
      const own = this.fieldOf(c.cls, e.name);
      if (own) return { type: own.type.name, at: f => { const { fields } = f[0]; return { get: () => fields[e.name], set: v => { fields[e.name] = v; } }; } };
      const global = this.globals.get(e.name);
      if (global) { const cell = global.cell!; return { type: global.type, at: () => ({ get: () => cell.v, set: v => { cell.v = v; } }) }; }
      const host = this.host.name(e.name);
      if (host?.set) { const ref = { get: host.get, set: host.set }; return { type: host.type, at: () => ref }; }
      throw new CodeError(host ? `“${e.name}” belongs to ${this.host.language} and can’t be changed.` : `“${e.name}” is given a value before it is made.`, host ? 'unsupported' : 'wrong', e.line);
    }
    if (e.t === 'idx') { const [obj, i] = [this.expr(e.obj, c), this.expr(e.i, c)]; const [read, write] = [this.reader(e.line), this.writer(e.line)]; return { type: obj.dims > 0 ? obj.type : 'any', at: f => { const [o, k] = [obj.run(f), i.run(f)]; return { get: () => read(o, k), set: v => write(o, k, v) }; } }; }
    if (e.t === 'mem') {
      const obj = this.expr(e.obj, c);
      const field = this.fieldOf(this.classes.get(obj.type) ?? null, e.name);
      const read = this.member(e, c);
      return { type: field?.type.name ?? 'any', at: f => ({ get: () => read.run(f), set: v => this.put(obj.run(f), e.name, v, e.line) }) };
    }
    if (e.t === 'cast') return this.place(e.a, c);
    throw new CodeError('Nothing can be stored here.', 'wrong', e.line);
  }
  private put(obj: any, name: string, v: any, line: number) {
    if (obj instanceof Obj) { obj.fields[name] = v; return; }
    const set = obj instanceof Thing ? obj.set.get(name) : undefined;
    if (!set) throw unsupported(`“${name}” can’t be set here.`, line);
    set(plain(v));
  }
  private assign(e: Extract<Expr, { t: 'set' }>, c: Context): Value {
    const given = this.expr(e.value, c);
    const op = given.type === 'function' ? '' : e.op.slice(0, -1);
    if (!op) {
      const slot = e.to.t === 'id' ? c.names.find(e.to.name) : undefined;
      if (slot && !slot.cell && !slot.isRef) { const s = slot.slot; const convert = this.convert(slot.type, slot.dims); return { type: slot.type, dims: slot.dims, run: f => (f[s] = convert(given.run(f))) }; }
      if (e.to.t === 'idx') { const [obj, i] = [this.expr(e.to.obj, c), this.expr(e.to.i, c)]; const write = this.writer(e.line); return { type: given.type, dims: 0, run: f => { const o = obj.run(f); const k = i.run(f); const v = given.run(f); write(o, k, v); return v; } }; }
    }
    const place = this.place(e.to, c);
    const isList = given.dims > 0;
    const convert = place.type === 'any' || isList ? (v: any) => v : this.convert(place.type);
    if (!op) return { type: place.type, dims: 0, run: f => { const v = given.run(f); const made = convert(v); place.at(f).set(made); return made; } };
    let [left, right]: any[] = [];
    const work = this.binary(op, { type: place.type, dims: 0, run: () => left }, { ...given, run: () => right }, e.line).run;
    return { type: place.type, dims: 0, run: f => {
      const ref = place.at(f);
      const g = given.run(f);
      left = ref.get();
      right = g;
      if (op === '??') { if (left === null || left === undefined) ref.set(g); return ref.get(); }
      const made = convert(work(f));
      ref.set(made);
      return made;
    } };
  }
  private binary(op: string, a: Value, b: Value, line: number): Value {
    const made = (type: string, run: Run): Value => ({ type, dims: 0, run });
    const [x, y] = [a.run, b.run];
    const isQuick = isNumeric(a.type) && isNumeric(b.type) && a.type !== 'bool' && b.type !== 'bool' && a.dims === 0 && b.dims === 0;
    const number = isInt(a.type) && isInt(b.type) ? 'int' : isNumeric(a.type) && isNumeric(b.type) ? (a.type === 'bool' && b.type === 'bool' ? 'int' : isInt(a.type) || a.type === 'bool' ? (isInt(b.type) || b.type === 'bool' ? 'int' : 'double') : 'double') : 'double';
    switch (op) {
      case ',': return made(b.type, f => { x(f); return y(f); });
      case '&&': return made('bool', f => truthy(x(f)) && truthy(y(f)));
      case '||': return made('bool', f => truthy(x(f)) || truthy(y(f)));
      case '??': return made(a.type, f => x(f) ?? y(f));
      case '==': return made('bool', isQuick ? f => x(f) === y(f) : f => same(x(f), y(f)));
      case '!=': return made('bool', isQuick ? f => x(f) !== y(f) : f => !same(x(f), y(f)));
      case '+': {
        if (a.type === 'string' || b.type === 'string') return made('string', f => textOf(x(f), this.host.isSharp) + textOf(y(f), this.host.isSharp));
        if (isQuick) return made(number, f => x(f) + y(f));
        return made(isNumeric(a.type) && isNumeric(b.type) ? number : 'any', f => { const [p, q] = [plain(x(f)), plain(y(f))]; return typeof p === 'string' || typeof q === 'string' ? textOf(p) + textOf(q) : numberOf(p) + numberOf(q); });
      }
      case '-': return made(number, isQuick ? f => x(f) - y(f) : f => numberOf(x(f)) - numberOf(y(f)));
      case '*': return made(number, isQuick ? f => x(f) * y(f) : f => numberOf(x(f)) * numberOf(y(f)));
      case '/': {
        const isZero = () => { throw new CodeError('This divides by 0.', 'failed', line); };
        if (number === 'int') return made('int', f => { const [p, q] = [numberOf(x(f)), numberOf(y(f))]; return q === 0 ? isZero() : Math.trunc(p / q); });
        // MetaTrader stops at a division by 0, and C# goes on with a value that is not a number
        return made('double', this.host.isSharp ? f => numberOf(x(f)) / numberOf(y(f)) : f => { const q = numberOf(y(f)); return q === 0 ? isZero() : numberOf(x(f)) / q; });
      }
      case '%': return made(number, f => numberOf(x(f)) % numberOf(y(f)));
      case '<': return made('bool', f => this.order(x(f), y(f), (p, q) => p < q));
      case '>': return made('bool', f => this.order(x(f), y(f), (p, q) => p > q));
      case '<=': return made('bool', f => this.order(x(f), y(f), (p, q) => p <= q));
      case '>=': return made('bool', f => this.order(x(f), y(f), (p, q) => p >= q));
      case '&': return a.type === 'bool' && b.type === 'bool' ? made('bool', f => truthy(x(f)) && truthy(y(f))) : made('int', f => numberOf(x(f)) & numberOf(y(f)));
      case '|': return a.type === 'bool' && b.type === 'bool' ? made('bool', f => { const p = truthy(x(f)); return truthy(y(f)) || p; }) : made('int', f => numberOf(x(f)) | numberOf(y(f)));
      case '^': return made('int', f => numberOf(x(f)) ^ numberOf(y(f)));
      case '<<': return made('int', f => numberOf(x(f)) * 2 ** numberOf(y(f)));
      case '>>': return made('int', f => Math.floor(numberOf(x(f)) / 2 ** numberOf(y(f))));
      default: throw unsupported(`“${op}” can’t be run yet.`, line);
    }
  }
  private order(a: any, b: any, test: (a: any, b: any) => boolean): boolean { if (typeof a === 'number' && typeof b === 'number') return test(a, b); const [p, q] = [plain(a), plain(b)]; return typeof p === 'string' && typeof q === 'string' ? test(p, q) : test(numberOf(p), numberOf(q)); }

  /** The name of a class or group before a dot, such as Math in Math.Max */
  private groupOf(e: Expr, c: Context): string | null {
    if (e.t === 'mem') { const inner = this.groupOf(e.obj, c); return inner ? e.name : null; }
    if (e.t !== 'id' || c.names.find(e.name) || this.fieldOf(c.cls, e.name) || this.globals.has(e.name)) return null;
    return e.name;
  }
  private member(e: Extract<Expr, { t: 'mem' }>, c: Context): Value {
    const { name, line } = e;
    const group = this.groupOf(e.obj, c);
    if (group) {
      const set = this.enums.get(group);
      if (set) { if (!set.has(name)) throw new CodeError(`“${group}” has no “${name}”.`, 'wrong', line); const v = set.get(name); return { type: this.host.isSharp ? group : 'int', dims: 0, run: () => v }; }
      const cls = this.classes.get(group);
      const field = cls ? this.fieldOf(cls, name) : null;
      if (cls && field) { const held = this.shared(cls); return { type: field.type.name, dims: field.type.dims, run: () => held().fields[name] }; }
      const fixed = this.host.fixed(group, name);
      if (fixed) return { type: fixed.type, dims: fixed.dims ?? 0, run: fixed.get };
    }
    const obj = this.expr(e.obj, c);
    const field = this.fieldOf(this.classes.get(obj.type) ?? null, name);
    const type = field?.type.name ?? (['Length', 'Count', 'Index', 'Minute', 'Hour', 'Day'].includes(name) ? 'int' : 'any');
    return { type, dims: field ? field.type.dims + field.made.dims.length : 0, run: f => this.read(obj.run(f), name, line, e.isMaybe) };
  }
  private readonly kept = new Map<Made_, Obj>();
  private shared(cls: Made_) { return () => { let o = this.kept.get(cls); if (!o) { o = this.create(cls); this.kept.set(cls, o); } return o; }; }
  private read(v: any, name: string, line: number, isMaybe = false): any {
    if (v instanceof Obj) { const field = this.fieldOf(v.cls, name); if (field?.read) return this.function(field.read, v.cls).run(v, []); if (name in v.fields) return v.fields[name]; const host = this.host.name(name); if (host) return host.get(); }
    if (v instanceof Thing) { const get = v.get.get(name); if (get) return get(); }
    if (v instanceof List && (name === 'Length' || name === 'Count')) return v.data.length;
    if (typeof v === 'string' && name === 'Length') return v.length;
    if (v === null || v === undefined) { if (isMaybe) return null; throw new CodeError(`This asks for “${name}” of something that is empty here.`, 'failed', line); }
    throw unsupported(`I don’t know “${name}”${v instanceof Thing ? ` of ${v.kind}` : ''}.`, line);
  }
  private making(e: Extract<Expr, { t: 'new' }>, c: Context): Value {
    const { type } = e;
    const args = e.args.map(a => this.expr(a.value, c).run);
    const items = e.items?.map(x => this.expr(x, c).run);
    if (type.dims > 0) { const size = e.size ? this.expr(e.size, c).run : null; const zero = this.zero({ ...type, dims: 0 }, type.dims - 1); return { type: type.name, dims: type.dims, run: f => { const list = new List(items ? items.map(x => x(f)) : [], zero(), type.name); if (size) list.resize(numberOf(size(f))); return list; } }; }
    const cls = this.classes.get(type.name);
    const fields = e.fields.map(([name, x]) => [name, this.expr(x, c).run] as const);
    return { type: type.name, dims: 0, run: f => {
      const given = args.map(a => a(f));
      const made = cls ? this.create(cls, given) : this.host.make(type, given);
      if (made === undefined) throw unsupported(`I don’t know how to make “${type.name}”.`, e.line);
      fields.forEach(([name, x]) => this.put(made, name, x(f), e.line));
      if (items && made instanceof Thing) items.forEach(x => made.calls.get('Add')?.(x(f)));
      return made;
    } };
  }
  private arg(a: Arg, isRef: boolean, c: Context): Run {
    if (!isRef) return this.expr(a.value, c).run;
    try { const place = this.place(a.value, c); return f => place.at(f); } catch (e) { if (a.value.t === 'id' || a.value.t === 'idx') { const { run, dims } = this.expr(a.value, c); if (dims > 0) return run; throw e; } const { run } = this.expr(a.value, c); return f => { let v = run(f); return { get: () => v, set: (x: any) => { v = x; } }; }; }
  }
  /** Puts arguments that are given by name in their places */
  private inPlace(args: Arg[], names: string[]): Arg[] {
    if (!args.some(a => a.name)) return args;
    const made: Arg[] = [];
    args.forEach((a, k) => { const at = a.name ? names.indexOf(a.name) : k; if (at >= 0) made[at] = a; });
    return Array.from(made, a => a ?? { value: { t: 'lit', v: null, type: 'any', line: 0 } });
  }
  private calling(fn: Expr, given: Arg[], line: number, c: Context): Value {
    const toFunc = (func: Func, cls: Made_ | null, self: Run): Value => {
      const args = this.inPlace(given, func.params.map(p => p.name)).map((a, k) => this.arg(a, Boolean(func.params[k]?.isRef && func.params[k].type.dims === 0 && !this.isHeld(func.params[k].type.name)), c));
      const target = this.function(func, cls);
      return { type: func.type.name, dims: func.type.dims, run: f => target.run(self(f), args.map(a => a(f))) };
    };
    const toHost = (host: HostFunc): Value => {
      const args = given.map((a, k) => this.arg(a, Boolean(host.refs?.includes(k)), c));
      const names = given.map(a => a.name);
      const hasNames = names.some(Boolean);
      return { type: host.type, dims: 0, run: f => { try { const values = args.map(a => a(f)); return hasNames ? host.run(...values.filter((_, k) => !names[k]), new Map(names.flatMap((n, k) => (n ? [[n, values[k]] as const] : [])))) : host.run(...values); } catch (x) { throw this.at(x, line); } } };
    };
    const types = (list: Arg[]) => { try { return list.map(a => (a.value.t === 'out' ? { type: a.value.type.name, dims: 0, run: () => 0 } : this.expr(a.value, { ...c, names: new Names(c.names) } as Context))); } catch { return undefined; } };
    if (fn.t === 'id') {
      const own = this.method(c.cls, fn.name, given.length, c.cls ? types(given) : undefined);
      if (own) return toFunc(own.func, own.cls, f => f[0]);
      const list = this.program.funcs.filter(x => x.name === fn.name && x.body.t !== 'none');
      const func = list.length > 0 ? this.best(list, given.length, types(given)) : null;
      if (func) return toFunc(func, null, () => null);
      if (list.length > 0) throw new CodeError(`“${fn.name}” does not get the number of values that it needs.`, 'wrong', line);
      const host = this.host.func(fn.name);
      if (host) return toHost(host);
      throw unsupported(`I don’t know “${fn.name}( )”. Either it is misspelled, or it is something of ${this.host.language} that the app doesn’t have yet.`, line);
    }
    if (fn.t !== 'mem') throw unsupported('This can’t be called.', line);
    const { name } = fn;
    // base.OnStart() of the platform does nothing
    if (fn.obj.t === 'id' && fn.obj.name === 'base') { const up = this.method(c.cls?.base ?? null, name, given.length); return up ? toFunc(up.func, up.cls, f => f[0]) : { type: 'void', dims: 0, run: () => undefined }; }
    const group = this.groupOf(fn.obj, c);
    if (group) {
      const cls = this.classes.get(group);
      const own = cls ? this.method(cls, name, given.length) : null;
      if (own) { const held = this.shared(own.cls); return toFunc(own.func, own.cls, () => (own.func.isStatic ? held() : held())); }
      const fixed = this.host.fixedFunc(group, name);
      if (fixed) return toHost(fixed);
    }
    const obj = this.expr(fn.obj, c);
    const typed = this.method(this.classes.get(obj.type) ?? null, name, given.length, types(given));
    const refs = typed?.func.params.map(p => p.isRef && p.type.dims === 0 && !this.isHeld(p.type.name));
    const args = given.map((a, k) => this.arg(a, Boolean(refs?.[k]), c));
    const names = given.map(a => a.name);
    const hasNames = names.some(Boolean);
    return { type: typed?.func.type.name ?? (/^(?:ToString|Substring|ToUpper|ToLower|Trim|Replace|Comment|Name|Symbol)$/.test(name) ? 'string' : 'any'), dims: typed?.func.type.dims ?? 0, run: f => {
      const on = obj.run(f);
      let values = args.map(a => a(f));
      if (on instanceof Obj) { const found = this.method(on.cls, name, given.length); if (found) return this.function(found.func, found.cls).run(on, values); const host = on.cls.hostBase ? this.host.func(name) : undefined; if (host) return host.run(...values); }
      if (on instanceof Thing) { const run = on.calls.get(name); if (run) { if (hasNames) values = [...values.filter((_, k) => !names[k]), new Map(names.flatMap((n, k) => (n ? [[n, values[k]] as const] : [])))]; try { return run(...values); } catch (x) { throw this.at(x, line); } } if (name === 'ToString' && on.value) return formatted(on.value(), values[0]); if (name === 'Equals') return on === values[0]; }
      if ((on === null || on === undefined)) { if (fn.isMaybe) return null; throw new CodeError(`This calls “${name}” on something that is empty here.`, 'failed', line); }
      return this.onPlain(on, name, values, line);
    } };
  }
  private isHeld(type: string) { return this.classes.has(type) || (!isNumeric(type) && type !== 'string' && !this.enums.has(type) && !/^ENUM_|^(?:any|var)$/.test(type)); }
  private at(x: unknown, line: number) { return x instanceof CodeError && x.line === undefined ? new CodeError(x.message, x.kind, line) : x; }
  plainCall(v: any, name: string, args: any[]) { return this.onPlain(v, name, args, 0); }
  /** What C# can do with any number, text or list */
  private onPlain(v: any, name: string, args: any[], line: number): any {
    if (name === 'ToString') return formatted(v, typeof args[0] === 'string' ? args[0] : undefined);
    if (name === 'Equals') return same(v, args[0]);
    if (name === 'CompareTo') { const [a, b] = [plain(v), plain(args[0])]; return a < b ? -1 : a > b ? 1 : 0; }
    if (name === 'GetHashCode') return 0;
    if (typeof v === 'string') {
      const [a, b] = args.map(plain);
      switch (name) {
        case 'ToUpper': case 'ToUpperInvariant': return v.toUpperCase();
        case 'ToLower': case 'ToLowerInvariant': return v.toLowerCase();
        case 'Trim': return v.trim();
        case 'Contains': return v.includes(textOf(a));
        case 'StartsWith': return v.startsWith(textOf(a));
        case 'EndsWith': return v.endsWith(textOf(a));
        case 'IndexOf': return v.indexOf(textOf(a));
        case 'Replace': return v.split(textOf(a)).join(textOf(b));
        case 'Substring': return b === undefined ? v.slice(a) : v.slice(a, a + b);
        case 'Split': return new List(v.split(textOf(a)), '', 'string');
        default:
      }
    }
    if (v instanceof List) {
      const numbers = v.data.map(numberOf);
      const f = typeof args[0] === 'function' ? args[0] : null;
      switch (name) {
        case 'Max': return Math.max(...numbers); case 'Min': return Math.min(...numbers); case 'Sum': return numbers.reduce((a, b) => a + b, 0); case 'Average': return numbers.reduce((a, b) => a + b, 0) / numbers.length;
        case 'Count': return f ? v.data.filter(f).length : v.data.length; case 'Any': return f ? v.data.some(f) : v.data.length > 0; case 'All': return f ? v.data.every(f) : true;
        case 'GetLength': case 'GetUpperBound': return v.data.length - (name === 'GetUpperBound' ? 1 : 0); case 'Clone': case 'ToArray': case 'ToList': return new List([...v.data], v.fill, v.type);
        case 'Where': case 'FindAll': return new List(v.data.filter(f ?? (() => true)), v.fill, v.type); case 'Select': return new List(v.data.map(x => f?.(x)), 0);
        case 'FirstOrDefault': case 'First': case 'Find': return (f ? v.data.find(f) : v.data[0]) ?? null; case 'LastOrDefault': case 'Last': return (f ? [...v.data].reverse().find(f) : v.data[v.data.length - 1]) ?? null;
        case 'Take': return new List(v.data.slice(0, args[0]), v.fill, v.type); case 'Skip': return new List(v.data.slice(args[0]), v.fill, v.type); case 'Contains': return v.data.some(x => same(x, args[0]));
        case 'OrderBy': case 'OrderByDescending': { const way = name === 'OrderBy' ? 1 : -1; return new List([...v.data].sort((x, y) => way * (numberOf(f?.(x)) - numberOf(f?.(y)))), v.fill, v.type); }
        // List<double> grows and shrinks
        case 'Add': v.data.push(args[0]); v.version++; return undefined; case 'Clear': v.data.length = 0; v.version++; return undefined; case 'RemoveAt': v.data.splice(args[0], 1); v.version++; return undefined; case 'Insert': v.data.splice(args[0], 0, args[1]); v.version++; return undefined; case 'Remove': { const k = v.data.indexOf(args[0]); if (k >= 0) v.data.splice(k, 1); v.version++; return k >= 0; }
        default:
      }
    }
    throw unsupported(`I don’t know “${name}( )” here.`, line);
  }
}
/** The same function, with names of a block of its own */
class Proxy2 { constructor(private readonly from: Context, readonly names: Names) {} get cls() { return this.from.cls; } get returns() { return this.from.returns; } get size() { return this.from.size; } set size(n: number) { this.from.size = n; } }
