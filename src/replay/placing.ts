import { type Drawing, type DrawingKind, type DrawingStyle, factoryStyleFor } from 'lightweight-charts-drawing';
import type { Candle } from './engine';
import { findPreset, type Preset } from './presets';

/** A stamp is dragged as a box, which the pattern then takes the place of */
export const toolOf = (id: string): DrawingKind => { const preset = findPreset(id); return preset ? (preset.stamp ? 'rectangle' : preset.base) : id as DrawingKind; };
export const styleOf = (preset: Preset): DrawingStyle => ({ ...factoryStyleFor(preset.base), ...JSON.parse(JSON.stringify(preset.style)), preset: preset.id });
/** The look while it is being placed */
export const previewOf = (preset: Preset): DrawingStyle => (preset.stamp ? { ...factoryStyleFor('rectangle'), color: preset.style.color!, backgroundColor: preset.style.color, transparency: 92, lineStyle: 'dashed', width: 1 } : styleOf(preset));

const LEAST_CANDLES = 2; // between two points of a pattern

/** What a drawing that was just placed is to become: with its name and its own style, and as the whole pattern for a stamp. */
export const finished = (d: Drawing, preset: Preset, candles: Candle[], style = styleOf(preset)): Drawing => {
  const made = { ...d, kind: preset.base, style, ...(preset.text ? { text: preset.text } : {}) } as unknown as Drawing;
  const [a, b] = d.points;
  const put = (points: { time: number; price: number }[]) => ({ ...made, points } as unknown as Drawing);
  if (preset.turn === 'flat') return put([{ time: Number(a.time), price: a.price }, { time: Number(b.time), price: a.price }]);
  if (preset.turn === 'up') return a.price <= b.price ? made : put([{ time: Number(b.time), price: b.price }, { time: Number(a.time), price: a.price }]);
  if (!preset.stamp || candles.length < 2) return made;
  // Counted in candles, as charts leave no room for weekends
  const last = candles.length - 1;
  const step = Math.min(...candles.slice(-20).flatMap((c, i, all) => (i ? [c.time - all[i - 1].time] : [])));
  const indexOf = (time: number) => (time >= candles[last].time ? last + Math.round((time - candles[last].time) / step) : Math.max(0, candles.findIndex(c => c.time >= time)));
  const timeOf = (i: number) => (i > last ? candles[last].time + (i - last) * step : candles[i].time);
  const [from, to] = [indexOf(Number(a.time)), indexOf(Number(b.time))];
  const first = from <= to ? a : b;
  const wide = Math.max(Math.abs(to - from), (preset.stamp.points.length - 1) * LEAST_CANDLES);
  const left = Math.min(from, to);
  let [low, high] = [Math.min(a.price, b.price), Math.max(a.price, b.price)];
  const isDown = Boolean(preset.stamp.turns) && high > low && first.price === high;
  const near = candles.slice(Math.max(0, Math.min(left, last) - 14), Math.min(left, last) + 1);
  const usual = near.reduce((sum, c) => sum + c.high - c.low, 0) / near.length;
  // Two taps on almost one spot still give a pattern that can be seen and moved
  if (high - low < usual) { const middle = (high + low) / 2; [low, high] = [middle - usual * 2, middle + usual * 2]; }
  return put(preset.stamp.points.map(([x, y]) => ({ time: timeOf(Math.round(left + wide * x)), price: low + (high - low) * (isDown ? 1 - y : y) })));
};
