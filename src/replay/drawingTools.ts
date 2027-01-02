import type { DrawingKind } from 'lightweight-charts-drawing';
import { type Preset, PRESET_SECTIONS, type PresetId, presetOf } from './presets';

/** Tools that exist only in this app: a pointer, and one that deletes what it touches. */
export type ToolId = PlacedTool | 'eraser';
/** A tool of the library, or a ready-made drawing */
export type PlacedTool = DrawingKind | PresetId;

export interface ToolGroup {
  id: string;
  name: string;
  sections: { name: string; tools: [PlacedTool, string][] }[];
}

const ready = (presets: Preset[]): [PlacedTool, string][] => presets.map(p => [p.id, p.name]);

/** Every drawing tool, in the order of the bar beside the chart. */
export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: 'lines', name: 'Lines', sections: [
      { name: 'Lines', tools: [
        ['trend-line', 'Trend line'], ['ray', 'Ray'], ['info-line', 'Info line'], ['extended-line', 'Extended line'], ['trend-angle', 'Trend angle'],
        ['horizontal-line', 'Horizontal line'], ['horizontal-ray', 'Horizontal ray'], ['vertical-line', 'Vertical line'], ['cross-line', 'Cross line'],
      ] },
      { name: 'Levels and structure', tools: ready([...PRESET_SECTIONS.levels, ...PRESET_SECTIONS.structure]) },
      { name: 'Channels', tools: [['parallel-channel', 'Parallel channel'], ['regression-trend', 'Regression trend'], ['flat-top-bottom', 'Flat top or bottom'], ['disjoint-channel', 'Disjoint channel']] },
      { name: 'Pitchforks', tools: [['pitchfork', 'Pitchfork'], ['schiff-pitchfork', 'Schiff pitchfork'], ['modified-schiff-pitchfork', 'Modified Schiff pitchfork'], ['inside-pitchfork', 'Inside pitchfork']] },
    ],
  },
  {
    id: 'fib', name: 'Fibonacci and Gann', sections: [
      { name: 'Fibonacci', tools: [
        ['fib-retracement', 'Fib retracement'], ['trend-based-fib-extension', 'Trend-based fib extension'], ['fib-channel', 'Fib channel'], ['fib-time-zone', 'Fib time zone'],
        ['fib-speed-resistance-fan', 'Fib speed resistance fan'], ['trend-based-fib-time', 'Trend-based fib time'], ['fib-circles', 'Fib circles'], ['fib-spiral', 'Fib spiral'],
        ['fib-speed-resistance-arcs', 'Fib speed resistance arcs'], ['fib-wedge', 'Fib wedge'], ['pitchfan', 'Pitchfan'],
      ] },
      { name: 'Ready-made levels', tools: ready(PRESET_SECTIONS.fibs) },
      { name: 'Gann', tools: [['gann-box', 'Gann box'], ['gann-square-fixed', 'Gann square, fixed'], ['gann-square', 'Gann square'], ['gann-fan', 'Gann fan']] },
    ],
  },
  {
    id: 'trades', name: 'Trades and measuring', sections: [
      { name: 'Trades', tools: [['long-position', 'Long position'], ['short-position', 'Short position'], ['position-forecast', 'Forecast'], ['bar-pattern', 'Bar pattern'], ['ghost-feed', 'Ghost feed']] },
      { name: 'Measure', tools: [['price-range', 'Price range'], ['date-range', 'Date range'], ['date-and-price-range', 'Date and price range']] },
      { name: 'Volume', tools: [['anchored-vwap', 'Anchored VWAP'], ['fixed-range-volume-profile', 'Fixed range volume profile'], ['anchored-volume-profile', 'Anchored volume profile']] },
    ],
  },
  {
    id: 'shapes', name: 'Zones, brushes and shapes', sections: [
      { name: 'Zones', tools: ready(PRESET_SECTIONS.zones) },
      { name: 'Brushes and arrows', tools: [['brush', 'Brush'], ['highlighter', 'Highlighter'], ['arrow', 'Arrow'], ['arrow-marker', 'Arrow marker'], ['arrow-mark-up', 'Arrow up'], ['arrow-mark-down', 'Arrow down']] },
      { name: 'Shapes', tools: [
        ['rectangle', 'Rectangle'], ['rotated-rectangle', 'Rotated rectangle'], ['path', 'Path'], ['circle', 'Circle'], ['ellipse', 'Ellipse'], ['polyline', 'Polyline'],
        ['triangle', 'Triangle'], ['arc', 'Arc'], ['curve', 'Curve'], ['double-curve', 'Double curve'], ['sector', 'Sector'],
      ] },
    ],
  },
  {
    id: 'patterns', name: 'Patterns', sections: [
      { name: 'Chart patterns', tools: [
        ['xabcd-pattern', 'XABCD pattern'], ['cypher-pattern', 'Cypher pattern'], ['head-and-shoulders', 'Head and shoulders'], ['abcd-pattern', 'ABCD pattern'],
        ['triangle-pattern', 'Triangle pattern'], ['three-drives-pattern', 'Three drives pattern'],
      ] },
      { name: 'Ready-made chart patterns', tools: ready(PRESET_SECTIONS.classic) },
      { name: 'Harmonic patterns', tools: ready(PRESET_SECTIONS.harmonic) },
      { name: 'Elliott waves', tools: [
        ['elliott-impulse', 'Impulse wave (12345)'], ['elliott-correction', 'Correction wave (ABC)'], ['elliott-triangle', 'Triangle wave (ABCDE)'],
        ['elliott-double-combo', 'Double combo (WXY)'], ['elliott-triple-combo', 'Triple combo (WXYXZ)'],
      ] },
      { name: 'Cycles', tools: [['cyclic-lines', 'Cyclic lines'], ['time-cycles', 'Time cycles'], ['sine-line', 'Sine line']] },
    ],
  },
  {
    id: 'text', name: 'Text and notes', sections: [
      { name: 'Text', tools: [
        ['text', 'Text'], ['note', 'Note'], ['price-note', 'Price note'], ['pin', 'Pin'], ['callout', 'Callout'], ['comment', 'Comment'],
        ['price-label', 'Price label'], ['signpost', 'Signpost'], ['flag-mark', 'Flag'], ['table', 'Table'],
      ] },
      { name: 'Icons', tools: [['font-icon', 'Icon']] },
    ],
  },
];

export const TOOL_NAMES = Object.fromEntries(TOOL_GROUPS.flatMap(g => g.sections.flatMap(s => s.tools))) as Partial<Record<PlacedTool, string>>;
/** What kind of drawing this is, such as "Order block" or "Trend line" */
export const toolName = (d: { kind: DrawingKind; style?: object }): string | undefined => presetOf(d)?.name ?? TOOL_NAMES[d.kind];

export const ICONS = ['🚀', '🔥', '⭐', '✅', '❌', '⚠️', '❓', '❗', '💰', '💎', '🎯', '🛑', '🐂', '🐻', '📈', '📉', '👀', '🧠', '👍', '👎', '⬆️', '⬇️', '🔔', '📰'];

/** Shortcuts with Alt held, by the key's place on the keyboard, as Alt changes the letter on a Mac. */
export const TOOL_KEYS: Record<string, { tool: DrawingKind; label: string }> = {
  KeyT: { tool: 'trend-line', label: 'Alt T' },
  KeyH: { tool: 'horizontal-line', label: 'Alt H' },
  KeyJ: { tool: 'horizontal-ray', label: 'Alt J' },
  KeyV: { tool: 'vertical-line', label: 'Alt V' },
  KeyC: { tool: 'cross-line', label: 'Alt C' },
  KeyF: { tool: 'fib-retracement', label: 'Alt F' },
  KeyR: { tool: 'rectangle', label: 'Alt R' },
};
