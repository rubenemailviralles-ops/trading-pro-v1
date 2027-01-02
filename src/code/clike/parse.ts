import { CodeError, unsupported } from '../types';

/** Reads the languages that look like C: MQL4 and MQL5 of MetaTrader, and C# as NinjaTrader and cTrader use it. */

export interface Type { name: string; dims: number; of?: Type[] }
export type Expr = { line: number } & (
  | { t: 'lit'; v: number | string | boolean | null; type: string }
  | { t: 'id'; name: string }
  | { t: 'bin'; op: string; a: Expr; b: Expr }
  | { t: 'un'; op: string; a: Expr }
  | { t: 'step'; op: '++' | '--'; isAfter: boolean; a: Expr }
  | { t: 'set'; op: string; to: Expr; value: Expr }
  | { t: 'tern'; c: Expr; a: Expr; b: Expr }
  | { t: 'call'; fn: Expr; args: Arg[] }
  | { t: 'idx'; obj: Expr; i: Expr }
  | { t: 'mem'; obj: Expr; name: string; isMaybe?: boolean }
  | { t: 'new'; type: Type; args: Arg[]; size: Expr | null; items: Expr[] | null; fields: [string, Expr][] }
  | { t: 'cast'; type: Type; a: Expr }
  | { t: 'is'; a: Expr; type: Type }
  | { t: 'list'; items: Expr[] }
  | { t: 'lambda'; params: string[]; body: Expr }
  | { t: 'out'; type: Type; name: string }
  | { t: 'join'; parts: (string | { e: Expr; format: string })[] });
export interface Arg { value: Expr; name?: string }
export interface Made { name: string; dims: (Expr | null)[]; init: Expr | null; args?: Arg[] }
export type Stmt = { line: number } & (
  | { t: 'block'; body: Stmt[] }
  | { t: 'var'; type: Type; names: Made[]; isStatic: boolean }
  | { t: 'if'; c: Expr; a: Stmt; b: Stmt | null }
  | { t: 'for'; start: Stmt | null; c: Expr | null; step: Expr[]; body: Stmt }
  | { t: 'each'; type: Type; name: string; of: Expr; body: Stmt }
  | { t: 'while'; c: Expr; body: Stmt; isAfter: boolean }
  | { t: 'switch'; on: Expr; cases: { of: Expr[]; isDefault: boolean; body: Stmt[] }[] }
  | { t: 'break' } | { t: 'continue' } | { t: 'return'; value: Expr | null }
  | { t: 'try'; body: Stmt; last: Stmt | null }
  | { t: 'expr'; e: Expr } | { t: 'none' });
export interface Param { name: string; type: Type; isRef: boolean; init: Expr | null }
export interface Func { name: string; type: Type; params: Param[]; body: Stmt; line: number; isStatic: boolean }
export interface Attribute { name: string; args: Arg[] }
export interface Field { name: string; type: Type; made: Made; isInput: boolean; isStatic: boolean; isConst: boolean; notes: Attribute[]; comment: string; line: number; /** a name that is worked out each time */ read?: Func; isProperty?: boolean }
export interface Class { name: string; base: string | null; fields: Field[]; funcs: Func[]; makers: Func[]; enums: Enum[]; notes: Attribute[]; classes: Class[] }
export interface Enum { name: string; items: { name: string; value: Expr | null; comment: string }[] }
export interface Program { fields: Field[]; funcs: Func[]; classes: Class[]; enums: Enum[]; properties: Map<string, string>; uses: string[] }

interface Token { k: 'num' | 'str' | 'id' | 'op' | 'end' | 'join'; v: string; line: number; type?: string; comment?: string; parts?: (string | { e: Expr; format: string })[] }
const OPS = ['<<=', '>>=', '...', '??=', '=>', '::', '->', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '&&', '||', '==', '!=', '<=', '>=', '<<', '>>', '??', '?.', '+', '-', '*', '/', '%', '=', '<', '>', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}', '@', '#'];
const SKIP = new Set(['public', 'private', 'protected', 'internal', 'static', 'const', 'readonly', 'virtual', 'override', 'sealed', 'abstract', 'partial', 'async', 'input', 'extern', 'sinput', 'new', 'volatile', 'unsafe', 'inline']);
const PRIMITIVE = new Set(['int', 'uint', 'long', 'ulong', 'short', 'ushort', 'char', 'uchar', 'byte', 'sbyte', 'double', 'float', 'decimal', 'bool', 'string', 'datetime', 'color', 'void', 'var', 'object']);
const WORDS = new Set(['return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'new', 'delete', 'throw', 'goto', 'in', 'is', 'as', 'foreach', 'try', 'using', 'true', 'false', 'null', 'NULL']);

export class CParser {
  private tokens: Token[] = [];
  private i = 0;
  private readonly macros = new Map<string, { params: string[] | null; body: Token[] }>();
  readonly properties = new Map<string, string>();
  readonly uses: string[] = [];
  private readonly types = new Set<string>();
  constructor(source: string, private readonly isSharp: boolean, private readonly language: string) {
    this.tokens = this.expand(this.tokenize(source.replace(/\r\n?/g, '\n').replace(/[\u00a0]/g, ' ').replace(/[\u200b\ufeff]/g, '')));
    this.tokens.push({ k: 'end', v: '', line: this.tokens[this.tokens.length - 1]?.line ?? 1 });
    this.tokens.forEach((t, k) => { if (t.k === 'id' && ['class', 'struct', 'enum', 'interface'].includes(t.v) && this.tokens[k + 1].k === 'id') this.types.add(this.tokens[k + 1].v); });
  }

  // --- Words ---------------------------------------------------------------

  private tokenize(code: string): Token[] {
    const tokens: Token[] = [];
    let [i, line] = [0, 1];
    let skipping = 0;
    while (i < code.length) {
      const c = code[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (code.startsWith('//', i)) {
        const end = code.indexOf('\n', i);
        const said = code.slice(i, end < 0 ? undefined : end);
        // The words after an input are its name in MetaTrader
        const last = tokens[tokens.length - 1];
        if (last && last.line === line) last.comment = said.replace(/^\/+\s*/, '').trim();
        i = end < 0 ? code.length : end;
        continue;
      }
      if (code.startsWith('/*', i)) { const end = code.indexOf('*/', i + 2); const said = code.slice(i, end < 0 ? undefined : end + 2); line += said.split('\n').length - 1; i += said.length; continue; }
      if (c === '#' && /^[ \t]*$/.test(code.slice(code.lastIndexOf('\n', i - 1) + 1, i))) {
        let end = i;
        let text = '';
        for (;;) { const at = code.indexOf('\n', end); const part = code.slice(end, at < 0 ? undefined : at); const isOn = /\\\s*$/.test(part); text += isOn ? part.replace(/\\\s*$/, ' ') : part; end = at < 0 ? code.length : at; if (!isOn || at < 0) break; line++; end++; }
        i = end;
        this.direct(text, line, skipping, n => { skipping = n; });
        continue;
      }
      if (skipping > 0) { const at = code.indexOf('\n', i); i = at < 0 ? code.length : at; continue; }
      const rest = code.slice(i, i + 200);
      let m: RegExpExecArray | null;
      if ((m = /^[DC]'([^'\n]*)'/.exec(rest)) && !this.isSharp) {
        const v = m[0][0] === 'D' ? Date.parse(`${m[1].trim().replace(/\./g, '-').replace(' ', 'T')}${m[1].includes(':') ? '' : 'T00:00'}Z`) / 1000 : m[1].split(',').reduce((s, x, k) => s + (Number(x) << (8 * k)), 0);
        tokens.push({ k: 'num', v: String(Number.isFinite(v) ? v : 0), line, type: 'int' }); i += m[0].length; continue;
      }
      if ((m = /^0[xX][0-9a-fA-F]+[uUlL]*/.exec(rest))) { tokens.push({ k: 'num', v: String(parseInt(m[0], 16)), line, type: 'int' }); i += m[0].length; continue; }
      if ((m = /^(?:\d[\d_]*(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?\.?(?![\w.])|^(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fFdDmMuUlL]*/.exec(rest)) && m[0]) {
        tokens.push({ k: 'num', v: m[0].replace(/[fFdDmMuUlL_]+$/g, '').replace(/_/g, ''), line, type: /[.eEfFdDmM]/.test(m[0]) ? 'double' : 'int' }); i += m[0].length; continue;
      }
      if (this.isSharp && (m = /^(?:\$@|@\$|[$@])"/.exec(rest))) {
        const isRaw = m[0].includes('@');
        let [j, v] = [i + m[0].length, ''];
        while (j < code.length) { if (code[j] === '"') { if (isRaw && code[j + 1] === '"') { v += '"'; j += 2; continue; } break; } if (!isRaw && code[j] === '\\') { v += escape(code[j + 1]); j += 2; continue; } v += code[j++]; }
        tokens.push(m[0].includes('$') ? { k: 'join', v, line, parts: this.join(v, line) } : { k: 'str', v, line });
        line += v.split('\n').length - 1; i = j + 1; continue;
      }
      if (c === '"' || c === "'") {
        let [j, v] = [i + 1, ''];
        while (j < code.length && code[j] !== c && code[j] !== '\n') { if (code[j] === '\\') { v += escape(code[j + 1]); j += 2; } else v += code[j++]; }
        if (code[j] !== c) throw new CodeError('A text in quotes is not closed.', 'wrong', line);
        tokens.push(c === "'" && !this.isSharp ? { k: 'num', v: String(v.charCodeAt(0) || 0), line, type: 'int' } : { k: 'str', v, line }); i = j + 1; continue;
      }
      if ((m = /^@?[\p{L}_][\p{L}\p{N}_]*/u.exec(rest))) { const v = m[0].replace('@', ''); tokens.push({ k: 'id', v, line }); i += m[0].length; continue; }
      const op = OPS.find(o => rest.startsWith(o));
      if (!op) throw new CodeError(`“${c}” does not belong in ${this.language}. Check that you picked the right language.`, 'wrong', line);
      tokens.push({ k: 'op', v: op, line }); i += op.length;
    }
    return tokens;
  }
  private join(text: string, line: number): Token['parts'] {
    return text.split(/(\{\{|\}\}|\{[^{}]*\})/).filter(Boolean).map(part => {
      if (part === '{{') return '{';
      if (part === '}}') return '}';
      if (!part.startsWith('{')) return part;
      const [, code, format] = /^\{(.*?)(?:,-?\d+)?(?::([^:{}]*))?\}$/.exec(part) ?? ['', '0', ''];
      const inner = new CParser(code, this.isSharp, this.language);
      const e = inner.expression();
      return { e: { ...e, line }, format: format ?? '' };
    });
  }
  /** Lines that start with # */
  private direct(text: string, line: number, skipping: number, skip: (n: number) => void) {
    const m = /^#\s*(\w+)\s*(.*)$/s.exec(text.trim());
    if (!m) return;
    const [, what, rest] = m;
    if (['ifdef', 'ifndef', 'if'].includes(what)) { if (skipping > 0) { skip(skipping + 1); return; } const isOn = what === 'if' ? !/^(?:false|0)/i.test(rest) : this.defines(rest) === (what === 'ifdef'); if (!isOn) skip(1); return; }
    if (what === 'else' || what === 'elif') { if (skipping === 1) skip(0); else if (skipping === 0) skip(1); return; }
    if (what === 'endif') { if (skipping > 0) skip(skipping - 1); return; }
    if (skipping > 0) return;
    if (what === 'property') { const [name, ...value] = rest.replace(/\/\/.*$/, '').trim().split(/\s+/); this.properties.set(name, value.join(' ').replace(/^"|"$/g, '')); }
    if (what === 'include') this.uses.push(rest.replace(/["<>]/g, '').replace(/\/\/.*$/, '').trim());
    if (what === 'import' && rest.trim()) throw unsupported(`This loads another program (${rest.trim()}), which the app can’t run.`, line);
    if (what === 'resource') throw unsupported('This loads another file (#resource), which the app can’t run.', line);
    if (what === 'define') {
      const d = /^(\w+)(\(([^)]*)\))?\s*(.*)$/s.exec(rest.replace(/\/\/.*$/, ''));
      if (d) this.macros.set(d[1], { params: d[2] ? d[3].split(',').map(x => x.trim()).filter(Boolean) : null, body: d[4].trim() ? this.tokenize(d[4]).map(t => ({ ...t, line })) : [] });
    }
  }
  private defines(name: string) { const n = name.trim().split(/\s/)[0]; return this.macros.has(n) || n === (this.language === 'MQL5' ? '__MQL5__' : '__MQL4__'); }
  /** Puts what #define says in its places */
  private expand(tokens: Token[], depth = 0): Token[] {
    if (this.macros.size === 0 || depth > 8) return tokens;
    const out: Token[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const macro = token.k === 'id' ? this.macros.get(token.v) : undefined;
      if (!macro) { out.push(token); continue; }
      let body = macro.body;
      if (macro.params) {
        if (tokens[i + 1]?.v !== '(') { out.push(token); continue; }
        const args: Token[][] = [[]];
        let d = 0;
        for (i += 1; i < tokens.length; i++) { const { v, k } = tokens[i]; if (k === 'op' && v === '(' && d++ === 0) continue; if (k === 'op' && v === ')' && --d === 0) break; if (k === 'op' && v === ',' && d === 1) args.push([]); else args[args.length - 1].push(tokens[i]); }
        body = body.flatMap(t => { const at = t.k === 'id' ? macro.params!.indexOf(t.v) : -1; return at < 0 ? [t] : args[at] ?? []; });
      }
      out.push(...this.expand(body, depth + 1).map(t => ({ ...t, line: token.line })));
    }
    return out;
  }

  // --- Reading on ----------------------------------------------------------

  private get now(): Token { return this.tokens[this.i]; }
  private get isOver(): boolean { return this.tokens[this.i].k === 'end'; }
  private peek(by = 1): Token { return this.tokens[Math.min(this.i + by, this.tokens.length - 1)]; }
  private is(...words: string[]) { const { k, v } = this.now; return (k === 'op' || k === 'id') && words.includes(v); }
  private take(...words: string[]) { if (this.is(...words)) { this.i++; return true; } return false; }
  private wrong(what: string): CodeError { const { k, v, line } = this.now; return new CodeError(`${what}, but ${k === 'end' ? 'the code ends' : `“${v}” comes`} here.`, 'wrong', line); }
  private need(word: string) {
    // List<List<double>> ends with >>
    if (word === '>' && this.is('>>')) { this.now.v = '>'; return; }
    if (!this.take(word)) throw this.wrong(`“${word}” was expected`);
  }
  private name(): string { if (this.now.k !== 'id') throw this.wrong('A name was expected'); return this.tokens[this.i++].v; }

  private type(): Type {
    this.take('const');
    if (this.take('enum', 'struct', 'class')) { /* enum TYPE x; */ }
    if (this.take('unsigned')) { /* the same numbers here */ }
    let name = this.name();
    while (this.is('.', '::') && this.peek().k === 'id') { this.i++; name = this.name(); }
    const type: Type = { name, dims: 0 };
    if (this.is('<') && (this.isSharp || this.types.has(name))) { this.i++; type.of = []; do type.of.push(this.type()); while (this.take(',')); this.need('>'); }
    this.take('?');
    while (this.is('[') && (this.peek().v === ']' || this.peek().v === ',')) { this.i++; type.dims++; while (this.take(',')) type.dims++; this.need(']'); }
    while (!this.isSharp && (this.is('*') || (this.is('&') && this.peek().k === 'id'))) { if (this.is('&')) break; this.i++; }
    return type;
  }
  /** Whether a name is made here: a type, then a name */
  private isDeclaration(): boolean {
    if (this.now.k !== 'id' || WORDS.has(this.now.v)) return false;
    const start = this.i;
    const before = this.now.v;
    try {
      this.type();
      const isSo = this.now.k === 'id' && !['in', 'is', 'as'].includes(this.now.v) && ((this.peek().k === 'op' && ['=', ';', ',', '(', '[', ':', ')', '{'].includes(this.peek().v)) || this.peek().v === 'in' || (this.peek().k === 'op' && this.peek().v === '=>' ));
      return isSo;
    } catch { return false; } finally { this.i = start; if (this.now.v !== before) this.now.v = before; }
  }

  // --- Program -------------------------------------------------------------

  program(): Program {
    const made: Program = { fields: [], funcs: [], classes: [], enums: [], properties: this.properties, uses: this.uses };
    while (this.now.k !== 'end') {
      if (this.take(';', '}')) continue;
      if (this.isSharp && this.is('using')) { while (!this.take(';')) { if (this.isOver) throw this.wrong('“;” was expected'); this.i++; } continue; }
      if (this.isSharp && this.take('namespace')) { while (!this.take('{', ';')) { if (this.isOver) throw this.wrong('“{” was expected'); this.i++; } continue; }
      this.member(made, null);
    }
    return made;
  }
  private attributes(): Attribute[] {
    const notes: Attribute[] = [];
    while (this.isSharp && this.is('[')) {
      this.i++;
      do { let name = this.name(); while (this.take('.')) name = this.name(); notes.push({ name, args: this.is('(') ? this.args() : [] }); } while (this.take(',') && !this.is(']'));
      this.need(']');
    }
    return notes;
  }
  private enumeration(): Enum {
    const name = this.now.k === 'id' ? this.name() : '';
    if (this.take(':')) this.type();
    this.need('{');
    const items: Enum['items'] = [];
    while (!this.take('}')) {
      this.attributes();
      const at = this.now;
      const item = { name: this.name(), value: this.take('=') ? this.expression(2) : null, comment: at.comment ?? '' };
      if (this.is(',')) item.comment ||= this.now.comment ?? '';
      else item.comment ||= this.tokens[this.i - 1].comment ?? '';
      items.push(item);
      if (!this.is('}')) this.need(',');
    }
    this.take(';');
    return { name, items };
  }
  private member(into: Pick<Class, 'fields' | 'funcs' | 'classes' | 'enums'>, owner: Class | null) {
    const notes = this.attributes();
    const { line } = this.now;
    if (this.take('template')) throw unsupported('Templates can’t be run yet.', line);
    const flags = new Set<string>();
    while (this.now.k === 'id' && SKIP.has(this.now.v) && !(this.now.v === 'color')) { flags.add(this.now.v); this.i++; if (owner && !this.isSharp && this.take(':')) { /* public: */ } }
    if (owner && this.is('}')) return;
    // input group "Averages"
    if (flags.has('input') && this.is('group') && this.peek().k === 'str') { this.i += 2; this.take(';'); return; }
    if (this.take('enum')) { const e = this.enumeration(); if (this.now.k === 'id' && this.peek().v === ';') this.i += 2; into.enums.push(e); return; }
    if (this.is('class', 'struct', 'interface') && this.peek().k === 'id' && ['{', ':', ';'].includes(this.peek(2).v)) { this.i++; const c = this.klass(); if (c) into.classes.push({ ...c, notes }); return; }
    if (this.is('delegate', 'event')) throw unsupported('Delegates and events can’t be run yet.', line);
    // A constructor or destructor
    const isGone = this.take('~');
    if (isGone || (owner && this.is(owner.name) && this.peek().v === '(')) {
      const name = this.name();
      const f = this.func(name, { name: 'void', dims: 0 }, line, false);
      if (!isGone) owner!.makers.push(f);
      return;
    }
    const type = this.type();
    while (!this.isSharp && this.take('*', '&')) { /* a pointer is the object itself */ }
    let name = this.name();
    // void CThing::Method()
    if (this.take('::')) {
      const isEnd = this.take('~');
      const method = this.name();
      const home = this.classes.get(name);
      const f = this.func(method, type, line, false);
      if (home && !isEnd) { home.funcs = home.funcs.filter(x => x.name !== method || x.body.t !== 'none' || x.params.length !== f.params.length); home.funcs.push(f); }
      return;
    }
    if (type.name === name && this.is('::')) throw unsupported('This way of writing a class can’t be read yet.', line);
    if (this.is('(')) { into.funcs.push(this.func(name, type, line, flags.has('static'))); return; }
    const common = { type, isInput: flags.has('input') || flags.has('extern') || flags.has('sinput'), isStatic: flags.has('static') || flags.has('const'), isConst: flags.has('const'), notes, line, comment: '' };
    // int Period { get; set; } = 14;
    if (this.isSharp && (this.is('{') || this.is('=>'))) {
      const body = this.property(line);
      const init = this.take('=') ? this.expression() : null;
      if (init) this.need(';');
      into.fields.push({ ...common, name, made: { name, dims: [], init }, isProperty: true, read: body ? { name, type, params: [], body, line, isStatic: false } : undefined });
      return;
    }
    const first = into.fields.length;
    for (;;) {
      const made = this.made(name);
      into.fields.push({ ...common, name, made });
      if (!this.take(',')) break;
      this.take('*');
      name = this.name();
    }
    if (this.is(';') && this.now.comment) for (let k = first; k < into.fields.length; k++) into.fields[k].comment = this.now.comment;
    this.need(';');
  }
  private property(line: number): Stmt | null {
    if (this.take('=>')) { const value = this.expression(); this.need(';'); return { t: 'return', value, line }; }
    this.need('{');
    let read: Stmt | null = null;
    while (!this.take('}')) {
      this.attributes();
      while (this.take('private', 'protected', 'internal', 'public')) { /* who may use it does not matter */ }
      const what = this.name();
      if (this.take(';')) continue;
      const body: Stmt = this.take('=>') ? (() => { const value = this.expression(); this.need(';'); return { t: 'return' as const, value, line }; })() : this.statement();
      if (what === 'get') read = body;
    }
    return read;
  }
  private made(name: string): Made {
    const dims: (Expr | null)[] = [];
    while (this.take('[')) { dims.push(this.is(']') ? null : this.expression()); this.need(']'); }
    // CThing thing(1, 2);
    if (!this.isSharp && this.is('(')) return { name, dims, init: null, args: this.args() };
    return { name, dims, init: this.take('=') ? this.value() : null };
  }
  /** A value, or { 1, 2, 3 } */
  private value(): Expr {
    if (!this.is('{')) return this.expression();
    const { line } = this.now;
    this.i++;
    const items: Expr[] = [];
    while (!this.take('}')) { items.push(this.value()); if (!this.is('}')) this.need(','); }
    return { t: 'list', items, line };
  }
  private readonly classes = new Map<string, Class>();
  private klass(): Class | null {
    const name = this.name();
    const made: Class = { name, base: null, fields: [], funcs: [], makers: [], enums: [], notes: [], classes: [] };
    if (this.take(';')) return null;
    if (this.take(':')) { do { this.take('public', 'private', 'protected'); const t = this.type(); made.base ??= t.name; } while (this.take(',')); }
    this.classes.set(name, made);
    this.need('{');
    while (!this.take('}')) {
      if (this.isOver) throw this.wrong('“}” was expected');
      if (this.take(';')) continue;
      this.member(made, made);
    }
    this.take(';');
    return made;
  }
  private func(name: string, type: Type, line: number, isStatic: boolean): Func {
    this.need('(');
    const params: Param[] = [];
    while (!this.take(')')) {
      if (this.is('void') && this.peek().v === ')') { this.i++; continue; }
      this.attributes();
      let isRef = this.take('ref', 'out');
      this.take('this', 'params', 'in');
      const t = this.type();
      if (this.take('&')) isRef = true;
      const n = this.now.k === 'id' ? this.name() : `_${params.length}`;
      while (this.take('[')) { if (!this.is(']')) this.expression(); this.need(']'); t.dims++; }
      params.push({ name: n, type: t, isRef, init: this.take('=') ? this.expression() : null });
      if (!this.is(')')) this.need(',');
    }
    this.take('const', 'override');
    // What a constructor gives to its fields first
    const first: Stmt[] = [];
    if (this.take(':')) do {
      const n = this.name();
      const args = this.args();
      if (n !== 'base' && n !== 'this' && args.length === 1) first.push({ t: 'expr', e: { t: 'set', op: '=', to: { t: 'id', name: n, line }, value: args[0].value, line }, line });
    } while (this.take(','));
    if (this.take('=')) { this.expression(); this.need(';'); return { name, type, params, body: { t: 'none', line }, line, isStatic }; }
    if (this.take(';')) return { name, type, params, body: { t: 'none', line }, line, isStatic };
    if (this.take('=>')) { const e = this.expression(); this.need(';'); return { name, type, params, body: type.name === 'void' ? { t: 'expr', e, line } : { t: 'return', value: e, line }, line, isStatic }; }
    const body = this.statement();
    return { name, type, params, body: first.length > 0 ? { t: 'block', body: [...first, body], line } : body, line, isStatic };
  }

  // --- Statements ----------------------------------------------------------

  private statement(): Stmt {
    const { line } = this.now;
    if (this.take(';')) return { t: 'none', line };
    if (this.take('{')) { const body: Stmt[] = []; while (!this.take('}')) { if (this.isOver) throw this.wrong('“}” was expected'); body.push(this.statement()); } return { t: 'block', body, line }; }
    if (this.take('if')) { this.need('('); const c = this.expression(); this.need(')'); const a = this.statement(); return { t: 'if', c, a, b: this.take('else') ? this.statement() : null, line }; }
    if (this.take('foreach')) { this.need('('); const type = this.type(); const name = this.name(); this.need('in'); const of = this.expression(); this.need(')'); return { t: 'each', type, name, of, body: this.statement(), line }; }
    if (this.take('for')) {
      this.need('(');
      const start = this.is(';') ? (this.i++, null) : this.isDeclaration() ? this.declare() : (() => { const list = [this.expression()]; while (this.take(',')) list.push(this.expression()); this.need(';'); return { t: 'block' as const, body: list.map(e => ({ t: 'expr' as const, e, line })), line }; })();
      const c = this.is(';') ? null : this.expression();
      // for (a; b, c; d) goes by the last one
      let last = c;
      while (this.take(',')) { const next = this.expression(); last = { t: 'bin', op: ',', a: last!, b: next, line }; }
      this.need(';');
      const step: Expr[] = [];
      while (!this.take(')')) { step.push(this.expression()); this.take(','); }
      return { t: 'for', start, c: last, step, body: this.statement(), line };
    }
    if (this.take('while')) { this.need('('); const c = this.expression(); this.need(')'); return { t: 'while', c, body: this.statement(), isAfter: false, line }; }
    if (this.take('do')) { const body = this.statement(); this.need('while'); this.need('('); const c = this.expression(); this.need(')'); this.take(';'); return { t: 'while', c, body, isAfter: true, line }; }
    if (this.take('switch')) {
      this.need('('); const on = this.expression(); this.need(')'); this.need('{');
      const cases: { of: Expr[]; isDefault: boolean; body: Stmt[] }[] = [];
      while (!this.take('}')) {
        const one = { of: [] as Expr[], isDefault: false, body: [] as Stmt[] };
        while (this.is('case', 'default')) { if (this.take('default')) one.isDefault = true; else { this.i++; one.of.push(this.expression(2)); } this.need(':'); }
        while (!this.is('case', 'default', '}')) one.body.push(this.statement());
        cases.push(one);
      }
      return { t: 'switch', on, cases, line };
    }
    if (this.take('break')) { this.need(';'); return { t: 'break', line }; }
    if (this.take('continue')) { this.need(';'); return { t: 'continue', line }; }
    if (this.take('return')) { const value = this.is(';') ? null : this.expression(); this.need(';'); return { t: 'return', value, line }; }
    if (this.take('try')) {
      const body = this.statement();
      let last: Stmt | null = null;
      while (this.take('catch')) { if (this.take('(')) while (!this.take(')')) this.i++; this.statement(); }
      if (this.take('finally')) last = this.statement();
      return { t: 'try', body, last, line };
    }
    if (this.take('throw')) { while (!this.take(';')) this.i++; return { t: 'return', value: null, line }; }
    if (this.take('delete')) { this.expression(); this.need(';'); return { t: 'none', line }; }
    if (this.is('lock', 'using') && this.peek().v === '(') throw unsupported(`“${this.now.v}” can’t be run yet.`, line);
    if (this.is('goto')) throw unsupported('“goto” can’t be run.', line);
    if (this.is('static', 'const', 'readonly') || this.isDeclaration()) return this.declare();
    const e = this.expression();
    const more: Stmt[] = [{ t: 'expr', e, line }];
    while (this.take(',')) more.push({ t: 'expr', e: this.expression(), line });
    this.need(';');
    return more.length === 1 ? more[0] : { t: 'block', body: more, line };
  }
  private declare(): Stmt {
    const { line } = this.now;
    let isStatic = false;
    while (this.is('static', 'const', 'readonly')) { if (this.take('static')) isStatic = true; else this.i++; }
    const type = this.type();
    const names: Made[] = [];
    do { this.take('*'); names.push(this.made(this.name())); } while (this.take(','));
    this.need(';');
    return { t: 'var', type, names, isStatic, line };
  }

  // --- Values --------------------------------------------------------------

  args(): Arg[] {
    this.need('(');
    const args: Arg[] = [];
    while (!this.take(')')) {
      const name = this.isSharp && this.now.k === 'id' && (this.peek().v === ':' || (this.peek().v === '=' && this.peek(2).v !== '=')) && this.peek().k === 'op' ? this.name() : undefined;
      if (name) this.i++;
      const { line } = this.now;
      if (this.isSharp && this.is('out', 'ref') ) { this.i++; if (this.isDeclaration()) { const type = this.type(); args.push({ value: { t: 'out', type, name: this.name(), line } }); } else args.push({ value: this.expression() }); }
      // An argument that is left out
      else if (this.is(',')) args.push({ value: { t: 'lit', v: 0, type: 'int', line } });
      else args.push({ name, value: this.value() });
      if (!this.is(')')) { this.need(','); }
    }
    return args;
  }
  expression(level = 0): Expr {
    const { line } = this.now;
    if (level === 0) {
      // x => x.Label == "me"
      if (this.isSharp && this.now.k === 'id' && this.peek().v === '=>') { const p = this.name(); this.i++; return { t: 'lambda', params: [p], body: this.expression(), line }; }
      if (this.isSharp && this.is('(') && this.peek().k === 'id' && ((this.peek(2).v === ')' && this.peek(3).v === '=>') || (this.peek(2).v === ',' && this.peek(4).v === ')' && this.peek(5).v === '=>'))) { this.i++; const params: string[] = []; while (!this.take(')')) { params.push(this.name()); this.take(','); } this.need('=>'); return { t: 'lambda', params, body: this.expression(), line }; }
      const a = this.expression(1);
      if (this.now.k === 'op' && /^(?:=|[-+*/%&|^]=|<<=|>>=|\?\?=)$/.test(this.now.v)) { const op = this.tokens[this.i++].v; return { t: 'set', op, to: a, value: this.value(), line }; }
      return a;
    }
    if (level === 1) {
      const c = this.expression(2);
      if (!this.take('?')) return c;
      const a = this.expression();
      this.need(':');
      return { t: 'tern', c, a, b: this.expression(), line };
    }
    return this.binary(0);
  }
  private static readonly LEVELS = [['??'], ['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>=', 'is', 'as'], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
  private binary(level: number): Expr {
    if (level === CParser.LEVELS.length) return this.unary();
    let a = this.binary(level + 1);
    while (this.now.k !== 'str' && this.now.k !== 'num' && CParser.LEVELS[level].includes(this.now.v)) {
      const { line, v: op } = this.now;
      if (op === 'is' || op === 'as') { if (!this.isSharp) return a; this.i++; if (op === 'is' && this.take('null')) { a = { t: 'bin', op: '==', a, b: { t: 'lit', v: null, type: 'any', line }, line }; continue; } const type = this.type(); a = op === 'is' ? { t: 'is', a, type, line } : a; continue; }
      this.i++;
      a = { t: 'bin', op, a, b: this.binary(level + 1), line };
    }
    return a;
  }
  private unary(): Expr {
    const { line } = this.now;
    if (this.now.k === 'op') {
      if (this.take('-', '+', '!', '~')) { const op = this.tokens[this.i - 1].v; return { t: 'un', op, a: this.unary(), line }; }
      if (this.take('++', '--')) { const op = this.tokens[this.i - 1].v as '++' | '--'; return { t: 'step', op, isAfter: false, a: this.unary(), line }; }
      if (!this.isSharp && this.take('&', '*')) return this.unary();
      // (int) x
      if (this.is('(') && this.peek().k === 'id' && (PRIMITIVE.has(this.peek().v) || this.types.has(this.peek().v))) {
        const start = this.i;
        this.i++;
        const type = this.type();
        if (this.take(')') && (this.now.k !== 'op' || this.is('(', '-', '!', '~', '+'))) return { t: 'cast', type, a: this.unary(), line };
        this.i = start;
      }
      if (this.isSharp && this.is('(') && this.peek().k === 'id' && this.peek(2).v === ')' && this.peek(3).k === 'id' && !['is', 'as'].includes(this.peek(3).v)) { this.i += 3; return this.unary(); }
    }
    return this.postfix(this.primary());
  }
  private postfix(start: Expr): Expr {
    let e = start;
    for (;;) {
      const { line } = this.now;
      if (this.now.k !== 'op') return e;
      if (this.is('(')) e = { t: 'call', fn: e, args: this.args(), line };
      else if (this.take('[')) { do e = { t: 'idx', obj: e, i: this.expression(), line }; while (this.take(',')); this.need(']'); }
      else if (this.is('.', '->', '::', '?.')) {
        const isMaybe = this.is('?.');
        this.i++;
        const name = this.name();
        // Something<int>()
        if (this.isSharp && this.is('<') && (PRIMITIVE.has(this.peek().v) || this.types.has(this.peek().v)) && this.peek(2).v === '>') this.i += 3;
        e = { t: 'mem', obj: e, name, isMaybe, line };
      } else if (this.take('++', '--')) e = { t: 'step', op: this.tokens[this.i - 1].v as '++' | '--', isAfter: true, a: e, line };
      else return e;
    }
  }
  private primary(): Expr {
    const token = this.now;
    const { line } = token;
    this.i++;
    if (token.k === 'num') return { t: 'lit', v: Number(token.v), type: token.type ?? 'double', line };
    if (token.k === 'str') { let v = token.v; while (this.now.k === 'str') v += this.tokens[this.i++].v; return { t: 'lit', v, type: 'string', line }; }
    if (token.k === 'join') return { t: 'join', parts: token.parts ?? [], line };
    if (token.k === 'op' && token.v === '(') { const e = this.expression(); this.need(')'); return e; }
    if (token.k === 'op' && token.v === '::') return { t: 'id', name: this.name(), line };
    if (token.k !== 'id') { this.i--; throw this.wrong('A value was expected'); }
    const { v } = token;
    if (v === 'true' || v === 'false') return { t: 'lit', v: v === 'true', type: 'bool', line };
    if (v === 'null' || v === 'NULL') return { t: 'lit', v: null, type: 'any', line };
    if (v === 'typeof' || v === 'nameof') { this.need('('); let name = ''; while (!this.take(')')) name = this.tokens[this.i++].v; return { t: 'lit', v: name, type: 'string', line }; }
    if (v === 'new') return this.make(line);
    // int(x) is the same as (int) x
    if (PRIMITIVE.has(v) && this.is('(')) { this.i++; const a = this.expression(); this.need(')'); return { t: 'cast', type: { name: v, dims: 0 }, a, line }; }
    return { t: 'id', name: v, line };
  }
  private make(line: number): Expr {
    const made = { t: 'new' as const, args: [] as Arg[], size: null as Expr | null, items: null as Expr[] | null, fields: [] as [string, Expr][], line };
    if (this.is('[')) { this.i++; this.need(']'); return { ...made, type: { name: 'double', dims: 1 }, items: this.items() }; }
    let name = this.name();
    while (this.is('.', '::')) { this.i++; name = this.name(); }
    const type: Type = { name, dims: 0 };
    if (this.take('<')) { type.of = []; do type.of.push(this.type()); while (this.take(',')); this.need('>'); }
    if (this.take('[')) { type.dims = 1; const size = this.is(']') ? null : this.expression(); while (this.take(',')) { type.dims++; this.expression(); } this.need(']'); while (this.take('[')) { type.dims++; this.need(']'); } return { ...made, type, size, items: this.is('{') ? this.items() : null }; }
    const args = this.is('(') ? this.args() : [];
    const fields: [string, Expr][] = [];
    let items: Expr[] | null = null;
    if (this.is('{')) {
      if (this.peek().k === 'id' && this.peek(2).v === '=') { this.i++; while (!this.take('}')) { const n = this.name(); this.need('='); fields.push([n, this.value()]); this.take(','); } } else items = this.items();
    }
    return { ...made, type, args, items, fields };
  }
  private items(): Expr[] { const v = this.value(); return v.t === 'list' ? v.items : [v]; }
}
const escape = (c: string) => ({ n: '\n', t: '\t', r: '\r', 0: '\0' } as Record<string, string>)[c] ?? c;
