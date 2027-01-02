import type { RecipeDrawing } from '../replay/recipe';
import type { Candle } from '../replay/engine';
import { eventsIn, PartCode, sameIn } from './part';
import { envOf, runClosed, runCode } from './run';
import type { CodeResult, CodeSource } from './types';

/** What code gave on a chart's own candles, to draw more of it than its lines. */
export interface CodeLook { key: string; code: PartCode; result: CodeResult; /** Lines whose colour the user chose */ recolored: string[] }

export const sourceOf = (code: PartCode, inputs: Record<string, unknown>): CodeSource => ({
  language: code.language, text: code.text, inputs: Object.fromEntries(Object.entries(inputs).filter(([id, v]) => code.inputs.some(i => i.id === id) && ['number', 'string', 'boolean'].includes(typeof v))) as CodeSource['inputs'],
});

export const runPart = (code: PartCode, inputs: Record<string, unknown>, candles: Candle[], seconds: number, context: Record<string, unknown>): Promise<CodeResult> => {
  const env = envOf(context, seconds);
  const source = sourceOf(code, inputs);
  return code.isStrategy && !env.isLive ? runClosed(source, candles, env) : runCode(source, candles, env);
};

/** One value for each candle, by the ids under which the lines and signals of the code were saved. */
export const valuesOf = (code: PartCode, result: CodeResult, candles: Candle[]): Record<string, number[]> => {
  const events = eventsIn(result, candles);
  const values: Record<string, number[]> = {};
  code.lines.forEach((line, k) => {
    const own = result.lines.length === code.lines.length ? result.lines[k] : sameIn(result.lines, code.lines, line);
    // What is drawn to one side is still only known on its own candle, which is what rules go by
    values[line.id] = own?.values ?? candles.map(() => NaN);
  });
  code.events.forEach(event => {
    const at = new Set(sameIn(events, code.events, event)?.at);
    values[event.id] = candles.map((_, i) => (at.has(i) ? 1 : 0));
  });
  return values;
};

/** Adds the colours, levels, fills and drawings of the code to how the indicator looks. */
export const addLook = (drawing: RecipeDrawing, looks: CodeLook[], hasSignals: boolean): RecipeDrawing => {
  if (looks.length === 0) return drawing;
  const { entry, result } = drawing;
  const more = result as unknown as Record<string, any>;
  const fills = [...(entry.fillConfig ?? [])];
  const levels = [...(entry.hlineConfig ?? [])];
  looks.forEach(({ key, code, result: own, recolored }) => {
    const idOf = (id: string) => { const k = own.lines.findIndex(l => l.id === id); return k < 0 || !code.lines[k] ? null : `${key}:${code.lines[k].id}`; };
    own.lines.forEach((line, k) => {
      const ref = idOf(line.id);
      const plot = ref && result.plots[ref];
      if (!plot || !line.colors || recolored.includes(code.lines[k].id) || plot.some(v => v.color)) return;
      plot.forEach((v, i) => { const color = line.colors![i]; v.color = color === null ? 'transparent' : color; });
    });
    own.levels.forEach((l, k) => levels.push({ id: `${key}-level${k}`, price: l.price, title: l.title, color: l.color, linestyle: 'dashed' }));
    own.fills.forEach((f, k) => {
      const [a, b] = [idOf(f.a), idOf(f.b)];
      if (!a || !b) return;
      fills.push({ id: `${key}-fill${k}`, plot1: a, plot2: b, color: f.color });
      (more.fills ??= []).push({ id: `${key}-fill${k}`, plot1: a, plot2: b, colors: f.colors?.map(c => c ?? 'transparent') });
    });
    Object.entries(own.drawn).forEach(([kind, list]) => {
      // The app marks the signals of the rules itself
      if (!list || (kind === 'markers' && hasSignals)) return;
      more[kind] = Array.isArray(list) ? [...(more[kind] ?? []), ...list] : { ...more[kind], ...list };
    });
  });
  if (Array.isArray(more.markers)) more.markers.sort((a: { time: number }, b: { time: number }) => a.time - b.time);
  return { ...drawing, entry: { ...entry, fillConfig: fills, hlineConfig: levels } };
};
