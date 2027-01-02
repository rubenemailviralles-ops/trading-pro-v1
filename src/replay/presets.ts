import type { DrawingKind, DrawingStyle } from 'lightweight-charts-drawing';

/**
 * Ready-made drawings: a tool of the library with its own levels, colours and name, such as a demand zone, or a whole
 * pattern that is placed with one drag and can then be moved point by point. The test reads them by what they are.
 */
export type PresetId = `preset:${string}`;
type Style = Partial<DrawingStyle>;
/** From left to right and from bottom to top, both from 0 to 1 */
type Place = [x: number, y: number];

export interface Stamp {
  points: Place[];
  /** Upside down when dragged downward */
  turns?: boolean;
  /** The points that its line to break runs through, or one for a flat line. The pattern counts from its point before the last. Left out where price is to turn at the last point. */
  line?: [number] | [number, number];
}

export interface Preset {
  id: PresetId;
  name: string;
  /** The tool that it is drawn with */
  base: DrawingKind;
  style: Style;
  stamp?: Stamp;
  /** The words beside a zone */
  text?: string;
  /** Flat, or with its second point as the higher one, however it was dragged */
  turn?: 'flat' | 'up';
  /** Levels that only show where the move was, which the test does not trade */
  guides?: number[];
}

export const [GREEN, RED, BLUE, VIOLET, AMBER, GREY] = ['#22c55e', '#ef4444', '#3b82f6', '#a855f7', '#f59e0b', '#94a3b8'];
const [line, dashed] = [{ width: 2, lineStyle: 'solid' }, { width: 2, lineStyle: 'dashed' }] as const;

const zone = (id: string, name: string, color: string, more: Style = {}): Preset => ({
  id: `preset:${id}`, name, base: 'rectangle', text: name,
  style: { ...line, width: 1, color, fillBackground: true, backgroundColor: color, transparency: 82, textColor: color, fontSize: 12, horzLabelsAlign: 'left', vertLabelsAlign: 'top', ...more } as Style,
});
const level = (id: string, name: string, color: string, more: Style = {}): Preset => ({
  id: `preset:${id}`, name, base: 'horizontal-ray', style: { text: name, ...line, color, textColor: color, showPriceLabels: true, fontSize: 12, horzLabelsAlign: 'left', vertLabelsAlign: 'bottom', ...more } as Style,
});
const mark = (id: string, name: string, color: string): Preset => ({
  id: `preset:${id}`, name, base: 'trend-line', turn: 'flat', style: { text: name, ...dashed, width: 1, color, textColor: color, fontSize: 12, horzLabelsAlign: 'center', vertLabelsAlign: 'bottom' } as Style,
});
/** Counted back from the end of the move: 0 is its end, 1 its start, and below 0 lies beyond its end */
const fib = (id: string, name: string, levels: [number, string, string?][], { guides, turn }: Pick<Preset, 'guides' | 'turn'> = {}): Preset => ({
  id: `preset:${id}`, name, base: 'fib-retracement', guides, turn,
  style: { ...line, color: GREY, showCoeffs: !levels.some(l => l[2]), fillBackground: true, transparency: 90, levels: levels.map(([coeff, color, text]) => ({ coeff, color, visible: true, ...(text ? { text } : {}) })) } as Style,
});
const stamp = (id: string, name: string, points: Place[], more: Partial<Stamp> & { base?: DrawingKind; color?: string } = {}): Preset => {
  const { base = 'path', color = BLUE, ...rest } = more;
  return {
    id: `preset:${id}`, name, base, stamp: { points, ...rest },
    style: { ...line, color, ...(base === 'path' ? { leftEnd: 0, rightEnd: 0 } : { textColor: '#ffffff', backgroundColor: color, fillBackground: true, transparency: 85, fontSize: 12 }) } as Style,
  };
};
const flipped = (points: Place[]): Place[] => points.map(([x, y]) => [x, 1 - y]);
/** X, A, B, C and D from how far B goes back over XA, C over AB, and D over XA */
const harmonic = (id: string, name: string, ab: number, bc: number, xd: number): Preset => {
  const b = 1 - ab;
  const prices = [0, 1, b, b + bc * ab, 1 - xd];
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  return stamp(id, name, prices.map((p, i): Place => [i / 4, (p - low) / (high - low)]), { base: 'xabcd-pattern', turns: true });
};

const HEAD_SHOULDERS: Place[] = [[0, 0.1], [0.16, 0.65], [0.32, 0.3], [0.5, 1], [0.68, 0.3], [0.84, 0.65], [1, 0.1]];
const DOUBLE_TOP: Place[] = [[0, 0], [0.25, 1], [0.5, 0.4], [0.75, 1], [1, 0.4]];
const TRIPLE_TOP: Place[] = [[0, 0], [0.16, 1], [0.34, 0.4], [0.5, 1], [0.67, 0.4], [0.84, 1], [1, 0.4]];
const FLAG: Place[] = [[0, 0], [0.4, 1], [0.55, 0.72], [0.7, 0.9], [0.85, 0.6], [1, 0.79]];
const CUP: Place[] = [[0, 1], [0.08, 0.6], [0.18, 0.25], [0.3, 0.05], [0.4, 0], [0.5, 0.05], [0.62, 0.25], [0.72, 0.6], [0.8, 1], [0.9, 0.7], [1, 1]];
const QUASIMODO: Place[] = [[0, 0.2], [0.2, 0.7], [0.4, 0.35], [0.6, 1], [0.8, 0], [1, 0.7]];

export const PRESET_SECTIONS = {
  levels: [
    level('support', 'Support', GREEN), level('resistance', 'Resistance', RED), level('buy-side', 'Buy-side liquidity', BLUE, dashed), level('sell-side', 'Sell-side liquidity', AMBER, dashed),
  ],
  zones: [
    zone('demand', 'Demand zone', GREEN), zone('supply', 'Supply zone', RED, { vertLabelsAlign: 'bottom' }), zone('order-block', 'Order block', BLUE), zone('fvg', 'Fair value gap', VIOLET), zone('breaker', 'Breaker block', AMBER),
    zone('range', 'Trading range', GREY, { rectMiddleLine: { visible: true, color: GREY, width: 1, style: 'dashed' } }),
  ],
  structure: [mark('bos', 'BOS', GREEN), mark('choch', 'CHoCH', AMBER), mark('sweep', 'Sweep', RED)],
  fibs: [
    fib('golden-pocket', 'Golden pocket', [[0, GREY], [0.618, AMBER], [0.65, AMBER], [1, GREY]], { guides: [0, 1] }),
    fib('ote', 'Optimal trade entry', [[0, GREY], [0.5, GREY], [0.62, AMBER], [0.705, GREEN], [0.79, AMBER], [1, GREY]], { guides: [0, 0.5, 1] }),
    fib('premium', 'Premium and discount', [[0, RED, 'Premium'], [0.5, GREY, 'Middle'], [1, GREEN, 'Discount']], { turn: 'up' }),
    fib('targets', 'Fib targets', [[1, GREY], [0, GREY], [-0.272, GREEN, '1.272'], [-0.414, GREEN, '1.414'], [-0.618, BLUE, '1.618'], [-1, VIOLET, '2']], { guides: [0, 1] }),
    fib('projections', 'Deviation projections', [[1, GREY], [0, GREY], [-1, GREEN, '1'], [-2, BLUE, '2'], [-2.5, AMBER, '2.5'], [-4, RED, '4']], { guides: [0, 1] }),
    fib('r-ladder', 'Risk ladder', [[1, RED, 'Stop'], [0, GREY, 'Entry'], [-1, GREEN, '1R'], [-2, GREEN, '2R'], [-3, GREEN, '3R'], [-5, GREEN, '5R']], { guides: [0, 1] }),
    { id: 'preset:measured-move', name: 'Measured move', base: 'trend-based-fib-extension', guides: [0, 0.5], style: { ...line, color: BLUE, levels: [{ coeff: 0, color: GREY, visible: true }, { coeff: 0.5, color: GREY, visible: true }, { coeff: 1, color: GREEN, visible: true }] } as Style } satisfies Preset,
  ],
  harmonic: [
    harmonic('gartley', 'Gartley', 0.618, 0.618, 0.786), harmonic('bat', 'Bat', 0.45, 0.618, 0.886), harmonic('butterfly', 'Butterfly', 0.786, 0.618, 1.27), harmonic('crab', 'Crab', 0.5, 0.618, 1.618), harmonic('shark', 'Shark', 0.5, 1.3, 0.886),
    stamp('wolfe', 'Wolfe wave', [[0, 0.5], [0.25, 1], [0.5, 0.3], [0.75, 0.75], [1, 0]], { turns: true }),
  ],
  classic: [
    stamp('double-top', 'Double top', DOUBLE_TOP, { line: [2], color: RED }), stamp('double-bottom', 'Double bottom', flipped(DOUBLE_TOP), { line: [2], color: GREEN }),
    stamp('triple-top', 'Triple top', TRIPLE_TOP, { line: [2, 4], color: RED }), stamp('triple-bottom', 'Triple bottom', flipped(TRIPLE_TOP), { line: [2, 4], color: GREEN }),
    stamp('inverse-head', 'Inverse head and shoulders', flipped(HEAD_SHOULDERS), { base: 'head-and-shoulders', color: GREEN }),
    stamp('bull-flag', 'Bull flag', FLAG, { line: [1, 3], color: GREEN }), stamp('bear-flag', 'Bear flag', flipped(FLAG), { line: [1, 3], color: RED }),
    stamp('rising-wedge', 'Rising wedge', [[0, 0], [0.3, 0.7], [0.65, 0.62], [1, 1]], { base: 'triangle-pattern', color: RED }), stamp('falling-wedge', 'Falling wedge', [[0, 1], [0.3, 0.3], [0.65, 0.38], [1, 0]], { base: 'triangle-pattern', color: GREEN }),
    stamp('ascending-triangle', 'Ascending triangle', [[0, 0], [0.3, 1], [0.6, 0.5], [0.9, 1]], { base: 'triangle-pattern', color: GREEN }), stamp('descending-triangle', 'Descending triangle', [[0, 1], [0.3, 0], [0.6, 0.5], [0.9, 0]], { base: 'triangle-pattern', color: RED }),
    stamp('cup', 'Cup and handle', CUP, { line: [0, 8], color: GREEN }), stamp('quasimodo', 'Quasimodo', QUASIMODO, { turns: true, color: RED }),
  ],
} satisfies Record<string, Preset[]>;

const byId = new Map<string, Preset>(Object.values(PRESET_SECTIONS).flat().map(p => [p.id, p]));
export const findPreset = (id: string | undefined): Preset | undefined => (id ? byId.get(id) : undefined);
/** The ready-made drawing that this one was made as */
export const presetOf = (d: { style?: object }): Preset | undefined => findPreset((d.style as { preset?: string } | undefined)?.preset);
/** What the user calls a drawing by: what is written on it, or else what it was made as */
export const nameOf = (d: { text?: string; style?: object }): string | undefined => d.text || (d.style as { text?: string } | undefined)?.text || presetOf(d)?.name;
