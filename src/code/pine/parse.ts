import { CodeError } from '../types';

/** The parts of a script. The other formula languages are turned into these as well, so that one engine runs them all. */
export type Node = { line?: number } & (
  | { t: 'lit'; v: any; isInt?: boolean }
  | { t: 'id'; name: string }
  | { t: 'mem'; obj: Node; name: string }
  | { t: 'call'; fn: Node; args: { name?: string; value: Node }[] }
  | { t: 'idx'; obj: Node; i: Node }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'tern'; c: Node; a: Node; b: Node }
  | { t: 'tuple'; items: Node[] }
  | { t: 'if'; c: Node; a: Node[]; b: Node[] | null }
  | { t: 'for'; v: string; from: Node; to: Node; by: Node | null; body: Node[] }
  | { t: 'forin'; i: string | null; v: string; of: Node; body: Node[] }
  | { t: 'while'; c: Node; body: Node[] }
  | { t: 'switch'; of: Node | null; cases: { c: Node | null; body: Node[] }[] }
  | { t: 'decl'; names: string[]; keep: boolean; value: Node; type?: string }
  | { t: 'set'; to: Node; op: string; value: Node }
  | { t: 'func'; name: string; params: Param[]; body: Node[]; isMethod: boolean }
  | { t: 'type'; name: string; fields: { name: string; type: string; value: Node | null }[] }
  | { t: 'enum'; name: string; fields: { name: string; value: Node | null }[] }
  | { t: 'break' }
  | { t: 'continue' }
);
export interface Param { name: string; type?: string; value: Node | null }
export interface Script { version: number; body: Node[] }

interface Token { k: 'num' | 'str' | 'id' | 'op' | 'color' | 'nl' | 'end'; v: string; line: number; indent: number }

const OPS = ['<=', '>=', '==', '!=', ':=', '+=', '-=', '*=', '/=', '%=', '=>'];
/** A line that ends with one of these, or starts with one, goes on. */
const OPEN_ENDED = new Set(['+', '-', '*', '/', '%', '<', '>', '<=', '>=', '==', '!=', '?', ':', ',', '=', ':=', '+=', '-=', '*=', '/=', '%=', '.', 'and', 'or', 'not']);
const STARTS_ON = new Set(['+', '*', '/', '%', '<', '>', '<=', '>=', '==', '!=', '?', ':', ',', '.', 'and', 'or', ')', ']']);

/** Whether the lines below this one are its block */
const isOpener = (tokens: Token[], from: number) => {
  for (let i = from; i < tokens.length; i++) if (tokens[i].k === 'id' && ['if', 'for', 'while', 'switch', 'else', 'type', 'enum'].includes(tokens[i].v)) return true;
  return tokens[tokens.length - 1]?.v === '=>';
};

const tokenize = (text: string): Token[] => {
  const tokens: Token[] = [];
  let depth = 0;
  let start = 0; // of the line that is being read, which can be wrapped over several
  const seen = new Set<number>();
  const lines = text.replace(/\r\n?/g, '\n').replace(/[\u00a0\u2003\u2002]/g, ' ').replace(/[\u200b\ufeff]/g, '').split('\n');
  lines.forEach((raw, n) => {
    const line = n + 1;
    const indent = /^[ \t]*/.exec(raw)![0].replace(/\t/g, '    ').length;
    let i = 0;
    let isFirst = true;
    while (i < raw.length) {
      const c = raw[i];
      if (c === ' ' || c === '\t') { i++; continue; }
      if (c === '/' && raw[i + 1] === '/') break;
      let token: Omit<Token, 'line' | 'indent'>;
      const rest = raw.slice(i);
      let m: RegExpExecArray | null;
      if ((m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest))) { token = { k: 'num', v: m[0] }; i += m[0].length; }
      else if ((m = /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b/.exec(rest))) { token = { k: 'color', v: m[0] }; i += m[0].length; }
      else if (c === '"' || c === "'" || c === '“' || c === '”') {
        const end = c === '“' || c === '”' ? /[“”]/ : null;
        let j = i + 1;
        let value = '';
        while (j < raw.length && !(end ? end.test(raw[j]) : raw[j] === c)) {
          if (raw[j] === '\\' && j + 1 < raw.length) { j++; value += raw[j] === 'n' ? '\n' : raw[j] === 't' ? '\t' : raw[j]; } else value += raw[j];
          j++;
        }
        if (j >= raw.length) throw new CodeError('A text in quotes is not closed.', 'wrong', line);
        token = { k: 'str', v: value };
        i = j + 1;
      } else if ((m = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(rest))) { token = { k: 'id', v: m[0] }; i += m[0].length; }
      else {
        const op = OPS.find(o => rest.startsWith(o)) ?? c;
        if (!/^[-+*/%<>=!?:,.()[\]]/.test(op)) throw new CodeError(`“${c}” does not belong in a Pine script.`, 'wrong', line);
        token = { k: 'op', v: op };
        i += op.length;
      }
      if (isFirst) {
        isFirst = false;
        const last = tokens[tokens.length - 1];
        // A wrapped line has a number of spaces that no block has
        const isWrapped = indent % 4 !== 0 && !seen.has(indent) && !isOpener(tokens, start);
        const goesOn = last && (depth > 0 || (OPEN_ENDED.has(last.v) && last.k !== 'str') || (STARTS_ON.has(token.v) && token.k !== 'str') || isWrapped);
        if (!goesOn) { start = tokens.length + 1; seen.add(indent); tokens.push({ k: 'nl', v: '\n', line, indent }); }
      }
      if (token.k === 'op' && /^[([]$/.test(token.v)) depth++;
      if (token.k === 'op' && /^[)\]]$/.test(token.v)) depth = Math.max(0, depth - 1);
      tokens.push({ ...token, line, indent });
    }
  });
  tokens.push({ k: 'nl', v: '\n', line: lines.length, indent: 0 }, { k: 'end', v: '', line: lines.length, indent: -1 });
  return tokens;
};

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'else', 'var', 'varip', 'not', 'and', 'or', 'true', 'false', 'import', 'export', 'break', 'continue']);
const QUALIFIERS = new Set(['series', 'simple', 'const', 'input']);
const SET_OPS = new Set([':=', '+=', '-=', '*=', '/=', '%=']);

class Parser {
  private i = 0;
  private own = 0; // the indent of the statement that is being read
  constructor(private readonly tokens: Token[]) {}

  private get now(): Token { return this.tokens[this.i]; }
  /** Whether the line ends here. Apart, as reading on changes what comes next. */
  private ends() { return this.now.k === 'nl' || this.now.k === 'end'; }
  private peek(by = 1) { return this.tokens[Math.min(this.i + by, this.tokens.length - 1)]; }
  private is(v: string, k: Token['k'] = 'op') { return this.now.v === v && this.now.k === k; }
  private word(v: string) { return this.is(v, 'id'); }
  private take(v: string, k: Token['k'] = 'op') { if (this.is(v, k)) { this.i++; return true; } return false; }
  private need(v: string) {
    if (this.take(v)) return;
    throw this.unexpected(`“${v}” was expected`);
  }
  private unexpected(what: string) {
    const { now } = this;
    return new CodeError(`${what}, but ${now.k === 'nl' || now.k === 'end' ? 'the line ends' : `“${now.v}” comes`} here.`, 'wrong', now.k === 'nl' ? this.tokens[this.i - 1]?.line ?? now.line : now.line);
  }
  private name(what = 'A name') { if (this.now.k !== 'id') throw this.unexpected(`${what} was expected`); return this.tokens[this.i++].v; }

  script(): Node[] {
    const body: Node[] = [];
    while (this.now.k !== 'end') {
      if (this.now.k === 'nl') { this.own = this.now.indent; this.i++; continue; }
      body.push(...this.statements());
      if (!this.ends()) throw this.unexpected('This line could not be read: a new line was expected');
    }
    return body;
  }

  /** One line can hold several, with commas between them. */
  private statements(): Node[] {
    const list = [this.statement()];
    while (this.take(',')) list.push(this.statement());
    return list;
  }

  private block(): Node[] {
    const parent = this.own;
    if (this.now.k !== 'nl') return this.statements();
    const { indent } = this.now;
    if (indent <= parent || this.peek().k === 'end') throw new CodeError('The lines that belong to this one should follow it with four spaces in front.', 'wrong', this.tokens[this.i - 1].line);
    const body: Node[] = [];
    while (this.now.k === 'nl' && this.now.indent > parent && this.peek().k !== 'end') {
      this.own = this.now.indent;
      this.i++;
      if (this.now.k === 'nl') continue;
      body.push(...this.statements());
    }
    this.own = parent;
    return body;
  }

  /** Reads a type such as `array<float>` or `float[]`, if one is there and a name follows it. */
  private type(): string | null {
    const start = this.i;
    let found = '';
    while (this.now.k === 'id' && QUALIFIERS.has(this.now.v) && this.peek().k === 'id') this.i++;
    if (this.i > start && this.now.k === 'id' && !['id'].includes(this.peek().k) && !['.', '<', '['].includes(this.peek().v)) return 'any';
    if (this.now.k === 'id' && !KEYWORDS.has(this.now.v)) {
      found = this.tokens[this.i++].v;
      while (this.is('.') && this.peek().k === 'id') { found += `.${this.peek().v}`; this.i += 2; }
      if (this.is('<')) { let d = 0; do { if (this.is('<')) d++; if (this.is('>')) d--; found += this.now.v; this.i++; } while (d > 0 && !this.ends()); }
      if (this.is('[') && this.peek().v === ']') { found += '[]'; this.i += 2; }
      if (this.now.k === 'id' && !['and', 'or', 'to', 'by', 'in'].includes(this.now.v) && found) return found;
    }
    this.i = start;
    return null;
  }

  private statement(): Node {
    const { line } = this.now;
    const start = this.i;
    if (this.word('export')) this.i++;
    if (this.word('import')) throw new CodeError('This script uses a library of someone else (“import”). Paste the functions it needs into the script instead.', 'unsupported', line);
    if (this.word('break') || this.word('continue')) { const t = this.tokens[this.i++].v as 'break' | 'continue'; return { t, line }; }
    if (this.word('type') && this.peek().k === 'id' && this.peek(2).k === 'nl') return this.typeDef(line);
    if (this.word('enum') && this.peek().k === 'id' && this.peek(2).k === 'nl') return this.enumDef(line);
    const isMethod = this.word('method') && this.peek().k === 'id';
    if (isMethod) this.i++;
    // name(a, b) =>
    if (this.now.k === 'id' && this.peek().v === '(' && this.peek().k === 'op') {
      let [d, j] = [0, this.i + 1];
      do { const t = this.tokens[j]; if (t.k === 'op') { if (t.v === '(') d++; if (t.v === ')') d--; } j++; } while (d > 0 && this.tokens[j].k !== 'end');
      if (this.tokens[j].k === 'op' && this.tokens[j].v === '=>') return this.func(isMethod, line);
    }
    let keep = false;
    if ((this.word('var') || this.word('varip')) && (this.peek().k === 'id')) { keep = true; this.i++; }
    if (this.is('[')) {
      const at = this.i;
      const names = this.tupleNames();
      if (names && this.take('=')) return { t: 'decl', names, keep: false, value: this.expression(), line };
      this.i = at;
    }
    const before = this.i;
    const type = this.type();
    if (this.now.k === 'id' && this.peek().k === 'op' && this.peek().v === '=') {
      const name = this.name();
      this.i++;
      return { t: 'decl', names: [name], keep, value: this.expression(), type: type ?? undefined, line };
    }
    if (keep) throw this.unexpected('A name and a value were expected after “var”');
    this.i = before;
    const value = this.expression();
    if (this.now.k === 'op' && SET_OPS.has(this.now.v)) {
      const op = this.tokens[this.i++].v;
      return { t: 'set', to: value, op, value: this.expression(), line };
    }
    if (this.is('=')) throw this.unexpected('This line could not be read');
    if (this.i === start) throw this.unexpected('Something else was expected');
    return value;
  }

  private tupleNames(): string[] | null {
    this.need('[');
    const names: string[] = [];
    while (this.now.k === 'id') { names.push(this.name()); if (!this.take(',')) break; }
    return this.take(']') ? names : null;
  }

  private func(isMethod: boolean, line: number): Node {
    const name = this.name();
    this.need('(');
    const params: Param[] = [];
    while (!this.take(')')) {
      const type = this.type() ?? undefined;
      const param: Param = { name: this.name(), type, value: null };
      if (this.take('=')) param.value = this.expression();
      params.push(param);
      if (!this.is(')')) this.need(',');
    }
    this.need('=>');
    return { t: 'func', name, params, body: this.block(), isMethod, line };
  }

  private typeDef(line: number): Node {
    this.i++;
    const name = this.name();
    const fields: { name: string; type: string; value: Node | null }[] = [];
    while (this.now.k === 'nl' && this.now.indent > this.own && this.peek().k !== 'end') {
      this.i++;
      if (this.word('varip')) this.i++;
      const type = this.type();
      if (!type) throw this.unexpected('A field with a type was expected');
      const field = this.name();
      fields.push({ name: field, type, value: this.take('=') ? this.expression() : null });
    }
    return { t: 'type', name, fields, line };
  }
  private enumDef(line: number): Node {
    this.i++;
    const name = this.name();
    const fields: { name: string; value: Node | null }[] = [];
    while (this.now.k === 'nl' && this.now.indent > this.own && this.peek().k !== 'end') {
      this.i++;
      const field = this.name();
      fields.push({ name: field, value: this.take('=') ? this.expression() : null });
    }
    return { t: 'enum', name, fields, line };
  }

  private expression(): Node {
    const { line } = this.now;
    if (this.word('if')) return this.ifNode();
    if (this.word('for')) return this.forNode();
    if (this.word('while')) { this.i++; const c = this.expression(); return { t: 'while', c, body: this.block(), line }; }
    if (this.word('switch')) return this.switchNode();
    return this.ternary();
  }

  private ifNode(): Node {
    const { line } = this.now;
    this.i++;
    const c = this.ternary();
    const a = this.block();
    let b: Node[] | null = null;
    if (this.now.k === 'nl' && this.now.indent === this.own && this.peek().k === 'id' && this.peek().v === 'else') {
      this.i += 2;
      b = this.word('if') ? [this.ifNode()] : this.block();
    }
    return { t: 'if', c, a, b, line };
  }
  private forNode(): Node {
    const { line } = this.now;
    this.i++;
    if (this.is('[')) {
      const names = this.tupleNames();
      if (!names || names.length !== 2 || !this.take('in', 'id')) throw this.unexpected('“[index, value] in” was expected');
      return { t: 'forin', i: names[0], v: names[1], of: this.ternary(), body: this.block(), line };
    }
    this.type();
    const v = this.name();
    if (this.take('in', 'id')) return { t: 'forin', i: null, v, of: this.ternary(), body: this.block(), line };
    this.need('=');
    const from = this.ternary();
    if (!this.take('to', 'id')) throw this.unexpected('“to” was expected');
    const to = this.ternary();
    const by = this.take('by', 'id') ? this.ternary() : null;
    return { t: 'for', v, from, to, by, body: this.block(), line };
  }
  private switchNode(): Node {
    const { line } = this.now;
    this.i++;
    const of = this.now.k === 'nl' ? null : this.ternary();
    const cases: { c: Node | null; body: Node[] }[] = [];
    const parent = this.own;
    while (this.now.k === 'nl' && this.now.indent > parent && this.peek().k !== 'end') {
      this.own = this.now.indent;
      this.i++;
      const c = this.is('=>') ? null : this.ternary();
      this.need('=>');
      cases.push({ c, body: this.block() });
    }
    this.own = parent;
    return { t: 'switch', of, cases, line };
  }

  private ternary(): Node {
    const c = this.binary(0);
    if (!this.is('?')) return c;
    const { line } = this.now;
    this.i++;
    const a = this.ternary();
    this.need(':');
    return { t: 'tern', c, a, b: this.ternary(), line };
  }

  private static readonly LEVELS = [['or'], ['and'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];
  private binary(level: number): Node {
    if (level === Parser.LEVELS.length) return this.unary();
    let a = this.binary(level + 1);
    while (Parser.LEVELS[level].includes(this.now.v) && (this.now.k === 'op' || this.now.k === 'id')) {
      const { v: op, line } = this.tokens[this.i++];
      a = { t: 'bin', op, a, b: this.binary(level + 1), line };
    }
    return a;
  }
  private unary(): Node {
    const { line } = this.now;
    if (this.is('-') || this.is('+') || this.word('not')) { const op = this.tokens[this.i++].v; return { t: 'un', op, a: op === 'not' ? this.binary(2) : this.unary(), line }; }
    return this.postfix(this.primary());
  }
  private postfix(start: Node): Node {
    let node = start;
    for (;;) {
      const { line } = this.now;
      if (this.is('.') && this.peek().k === 'id') { this.i++; node = { t: 'mem', obj: node, name: this.name(), line }; }
      else if (this.is('<') && (node.t === 'mem' || node.t === 'id') && this.skipTypeArgs()) continue;
      else if (this.is('(')) { this.i++; node = { t: 'call', fn: node, args: this.args(), line }; }
      else if (this.is('[')) { this.i++; const i = this.ternary(); this.need(']'); node = { t: 'idx', obj: node, i, line }; }
      else return node;
    }
  }
  /** `array.new<float>(`: what it holds makes no difference here. */
  private skipTypeArgs(): boolean {
    let [d, j] = [0, this.i];
    do {
      const t = this.tokens[j];
      if (t.v === '<') d++; else if (t.v === '>') d--; else if (t.k !== 'id' && !['.', ',', '[', ']'].includes(t.v)) return false;
      j++;
    } while (d > 0);
    if (this.tokens[j].v !== '(' || this.tokens[j].k !== 'op') return false;
    this.i = j;
    return true;
  }
  private args() {
    const args: { name?: string; value: Node }[] = [];
    while (!this.take(')')) {
      if (this.now.k === 'id' && this.peek().v === '=' && this.peek().k === 'op') { const name = this.name(); this.i++; args.push({ name, value: this.expression() }); }
      else args.push({ value: this.expression() });
      if (this.is(')')) continue;
      // The next line already starts, so the bracket is what is missing, and not a comma
      if ((this.now.line > this.tokens[this.i - 1].line || this.now.k === 'end' || this.now.k === 'nl') && !this.is(',')) throw new CodeError('A bracket “(” on this line is not closed.', 'wrong', this.tokens[this.i - 1].line);
      this.need(',');
    }
    return args;
  }
  private primary(): Node {
    const token = this.now;
    const { line } = token;
    if (token.k === 'num') { this.i++; return { t: 'lit', v: Number(token.v), isInt: /^\d+$/.test(token.v), line }; }
    if (token.k === 'str' || token.k === 'color') { this.i++; return { t: 'lit', v: token.v, line }; }
    if (token.k === 'id') {
      this.i++;
      if (token.v === 'true' || token.v === 'false') return { t: 'lit', v: token.v === 'true', line };
      if (token.v === 'na' && !this.is('(')) return { t: 'lit', v: NaN, line };
      if (['if', 'for', 'while', 'switch'].includes(token.v)) { this.i--; return this.expression(); }
      return { t: 'id', name: token.v, line };
    }
    if (this.take('(')) { const e = this.expression(); this.need(')'); return e; }
    if (this.take('[')) {
      const items: Node[] = [];
      while (!this.take(']')) { items.push(this.expression()); if (!this.is(']')) this.need(','); }
      return { t: 'tuple', items, line };
    }
    throw this.unexpected('A value was expected');
  }
}

export const parsePine = (text: string): Script => ({
  version: Number(/\/\/\s*@version\s*=\s*(\d+)/.exec(text)?.[1] ?? 1),
  body: new Parser(tokenize(text)).script(),
});
