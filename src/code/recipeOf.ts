import type { Candle } from '../replay/engine';
import { addPart, emptyRecipe, Part, Recipe, registerCode, Rule, Side, tidy } from '../replay/recipe';
import { languageOf } from './languages';
import { PartCode, partCode } from './part';
import type { CodeResult, CodeSource } from './types';

const appears = (key: string, id: string): Rule => ({ left: `${key}:${id}`, test: 'appears', right: 0 });
const firstOf = (code: PartCode, key: string, side: PartCode['events'][number]['side']): Rule[] => code.events.filter(e => e.side === side).slice(0, 1).map(e => appears(key, e.id));

/** The signals that code gives itself. */
export const signalsOf = (code: PartCode, key: string): Record<Side, Rule[]> => ({ buy: firstOf(code, key, 'buy'), sell: firstOf(code, key, 'sell') });
/** Where it closes them, if it says so. */
export const exitsOf = (code: PartCode, key: string): Record<Side, Rule[]> => ({ buy: firstOf(code, key, 'close-buy'), sell: firstOf(code, key, 'close-sell') });

export const codePartOf = (recipe: Recipe): (Part & { code: PartCode }) | undefined => recipe.parts.find((p): p is Part & { code: PartCode } => Boolean(p.code));

const nameFor = (source: CodeSource, result: CodeResult) => (result.title || `My ${languageOf(source.language).short} code`).slice(0, 40);

/** Whether code is another version of the same work, instead of something new. */
export const isSameWork = (a: string, b: string): boolean => {
  const linesOf = (text: string) => new Set(text.split('\n').map(l => l.trim()).filter(l => l.length > 3));
  const [one, two] = [linesOf(a), linesOf(b)];
  return [...one].filter(l => two.has(l)).length >= 0.5 * Math.max(1, Math.min(one.size, two.size));
};

/** An indicator out of code that ran, or the same indicator with its code changed. */
export const recipeOfCode = (source: CodeSource, result: CodeResult, candles: Candle[], before?: Recipe | null): Recipe => {
  const old = before && codePartOf(before);
  const code = partCode(source, result, candles, result.title || !old ? nameFor(source, result) : old.code.name);
  const indicator = registerCode(code);
  if (!old) {
    const made = addPart(emptyRecipe(code.name), indicator, { code, inputs: source.inputs });
    return { ...made, signals: signalsOf(code, made.parts[0].key) };
  }
  const part: Part = { ...old, code, indicator, inputs: Object.fromEntries(Object.entries(source.inputs).filter(([id]) => code.inputs.some(i => i.id === id))) };
  const next = tidy({ ...before, name: before.name === old.code.name ? code.name : before.name, parts: before.parts.map(p => (p.key === old.key ? part : p)) });
  const isBare = next.signals.buy.length + next.signals.sell.length === 0;
  return isBare ? { ...next, signals: signalsOf(code, old.key) } : next;
};
