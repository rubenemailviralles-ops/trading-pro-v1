import { CodeError } from '../types';
import type { Node } from '../pine/parse';

/**
 * What the formula languages share. Each of them is read into the same parts as a Pine script, which the one engine
 * then runs, so an average is the same average in all of them.
 */

export type Arg = { name?: string; value: Node };
export const num = (v: number, line?: number): Node => ({ t: 'lit', v, line });
export const text = (v: string, line?: number): Node => ({ t: 'lit', v, line });
export const flag = (v: boolean): Node => ({ t: 'lit', v });
export const NA: Node = { t: 'lit', v: NaN };
export const id = (name: string, line?: number): Node => {
  const [first, ...rest] = name.split('.');
  return rest.reduce<Node>((obj, n) => ({ t: 'mem', obj, name: n, line }), { t: 'id', name: first, line });
};
export const call = (name: string, args: (Node | undefined)[], line?: number, named: Record<string, Node | undefined> = {}): Node => ({
  t: 'call', fn: id(name, line), line,
  args: [...args.map(a => ({ value: a ?? NA })), ...Object.entries(named).flatMap(([n, value]) => (value ? [{ name: n, value }] : []))],
});
export const bin = (op: string, a: Node, b: Node, line?: number): Node => ({ t: 'bin', op, a, b, line });
export const not = (a: Node): Node => ({ t: 'un', op: 'not', a });
export const pick = (c: Node, a: Node, b: Node): Node => ({ t: 'tern', c, a, b });
export const ago = (obj: Node, i: Node | number, line?: number): Node => ({ t: 'idx', obj, i: typeof i === 'number' ? num(i) : i, line });
export const keepVar = (name: string, value: Node): Node => ({ t: 'decl', names: [name], keep: true, value });
export const decl = (name: string, value: Node, line?: number): Node => ({ t: 'decl', names: [name], keep: false, value, line });
export const set = (name: string, value: Node, line?: number): Node => ({ t: 'set', to: id(name), op: ':=', value, line });
export const when = (c: Node, a: Node[], b: Node[] | null = null, line?: number): Node => ({ t: 'if', c, a, b, line });
export const item = (tuple: Node, n: number): Node => call('app.item', [tuple, num(n)]);
export const all = (...nodes: Node[]): Node => nodes.reduce((a, b) => bin('and', a, b));
export const LONG = id('strategy.long');
export const SHORT = id('strategy.short');
export const enter = (isLong: boolean, line?: number, named: Record<string, Node | undefined> = {}): Node => {
  const order = call('strategy.entry', [text(isLong ? 'L' : 'S'), isLong ? LONG : SHORT], line, named);
  // An order at a price that is not known yet is no order
  const prices = Object.values(named).filter((x): x is Node => x !== undefined);
  return prices.length === 0 ? order : when(all(...prices.map(x => not(call('na', [x])))), [order], null, line);
};
export const leave = (isLong: boolean, line?: number): Node => call('strategy.close', [text(isLong ? 'L' : 'S')], line);

export interface Token { k: 'num' | 'str' | 'id' | 'op' | 'nl' | 'end'; v: string; /** in small letters, as most of these languages do not tell them apart */ low: string; line: number; isSpaced: boolean }
export interface Lexicon { language: string; comments: RegExp; ops: string[]; hasLines?: boolean; names?: RegExp; escapes?: boolean }

export const tokenize = (source: string, { language, comments, ops, hasLines = false, names = /^[\p{L}_][\p{L}\p{N}_]*/u, escapes = false }: Lexicon): Token[] => {
  const code = source.replace(/\r\n?/g, '\n').replace(/[\u00a0\u2002\u2003]/g, ' ').replace(/[\u200b\ufeff]/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  const sorted = [...ops].sort((a, b) => b.length - a.length);
  const tokens: Token[] = [];
  let [i, line, isSpaced] = [0, 1, false];
  const push = (k: Token['k'], v: string) => { tokens.push({ k, v, low: v.toLowerCase(), line, isSpaced }); isSpaced = false; };
  while (i < code.length) {
    const c = code[i];
    if (c === '\n') { if (hasLines && tokens[tokens.length - 1]?.k !== 'nl') push('nl', '\n'); line++; i++; isSpaced = true; continue; }
    if (/\s/.test(c)) { i++; isSpaced = true; continue; }
    const rest = code.slice(i, i + 400);
    const comment = comments.exec(code.slice(i));
    if (comment) { line += (comment[0].match(/\n/g) ?? []).length; i += comment[0].length; isSpaced = true; continue; }
    let m: RegExpExecArray | null;
    if ((m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest))) { push('num', m[0]); i += m[0].length; continue; }
    if (c === '"' || c === "'") {
      let [j, v] = [i + 1, ''];
      while (j < code.length && code[j] !== c && code[j] !== '\n') { if (escapes && code[j] === '\\') { j++; v += code[j] === 'n' ? '\n' : code[j]; } else v += code[j]; j++; }
      if (code[j] !== c) throw new CodeError('A text in quotes is not closed.', 'wrong', line);
      push('str', v); i = j + 1; continue;
    }
    if ((m = names.exec(rest))) { push('id', m[0]); i += m[0].length; continue; }
    const op = sorted.find(o => rest.startsWith(o));
    if (!op) throw new CodeError(`“${c}” does not belong in ${language}. Check that you picked the right language.`, 'wrong', line);
    push('op', op);
    i += op.length;
  }
  if (hasLines) push('nl', '\n');
  push('end', '');
  return tokens;
};

/** Reads on from token to token. The languages add their own statements to it. */
export class Reader {
  i = 0;
  constructor(readonly tokens: Token[]) {}
  get now(): Token { return this.tokens[this.i]; }
  peek(by = 1): Token { return this.tokens[Math.min(this.i + by, this.tokens.length - 1)]; }
  get isDone(): boolean { return this.now.k === 'end'; }
  is(...words: string[]): boolean { return this.now.k !== 'str' && words.includes(this.now.low); }
  take(...words: string[]): boolean { if (this.is(...words)) { this.i++; return true; } return false; }
  /** Several words in a row */
  phrase(words: string): boolean { const list = words.split(' '); if (!list.every((w, k) => this.peek(k).low === w && this.peek(k).k !== 'str')) return false; this.i += list.length; return true; }
  need(word: string) { if (!this.take(word)) throw this.unexpected(`“${word}” was expected`); }
  unexpected(what: string): CodeError { const { now } = this; return new CodeError(`${what}, but ${now.k === 'nl' || now.k === 'end' ? 'the line ends' : `“${now.v}” comes`} here.`, 'wrong', now.line); }
  name(what = 'A name'): Token { if (this.now.k !== 'id') throw this.unexpected(`${what} was expected`); return this.tokens[this.i++]; }
  skipLines() { while (this.now.k === 'nl') this.i++; }
}

/** What a function of the language is in terms of the engine. A string names the same function there. */
export type Meaning = string | ((...args: (Node | undefined)[]) => Node);
export type Meanings = Record<string, Meaning>;
export const mean = (meaning: Meaning, args: Node[], line?: number): Node => { const made = typeof meaning === 'string' ? call(meaning, args, line) : meaning(...args); return made.line === undefined ? { ...made, line } : made; };

export const C = id('close'), O = id('open'), H = id('high'), L = id('low'), V = id('volume');
export const bb = (src: Node, n: Node, up: Node): Node => bin('+', call('ta.sma', [src, n]), bin('*', up, call('ta.stdev', [src, n])));
export const dmi = (n: Node, which: number, smooth = n): Node => item(call('ta.dmi', [n, smooth]), which);
export const macd = (src: Node, fast: Node, slow: Node, signal: Node, which: number): Node => item(call('ta.macd', [src, fast, slow, signal]), which);
export const dema = (src: Node, n: Node): Node => { const e = call('ta.ema', [src, n]); return bin('-', bin('*', num(2), e), call('ta.ema', [e, n])); };
export const tema = (src: Node, n: Node): Node => { const e = call('ta.ema', [src, n]); const e2 = call('ta.ema', [e, n]); return bin('+', bin('*', num(3), bin('-', e, e2)), call('ta.ema', [e2, n])); };
export const HOUR_MINUTE = bin('+', bin('*', id('hour'), num(100)), id('minute'));
