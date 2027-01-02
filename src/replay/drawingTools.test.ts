import { describe, expect, it } from 'vitest';
import { factoryStyleFor } from 'lightweight-charts-drawing';
import { GLYPHS } from '../components/replay/ToolIcon';
import { TOOL_GROUPS, TOOL_KEYS, TOOL_NAMES } from './drawingTools';
import { toolOf } from './placing';
import { baseFor, findTimeframe } from './markets';

describe('drawing tools', () => {
  it('lists each tool once, all known to the library', () => {
    const kinds = TOOL_GROUPS.flatMap(g => g.sections.flatMap(s => s.tools.map(([kind]) => kind)));
    expect(new Set(kinds).size).toBe(kinds.length);
    kinds.forEach(kind => expect(factoryStyleFor(toolOf(kind))).toBeTruthy());
    Object.values(TOOL_KEYS).forEach(({ tool }) => expect(TOOL_NAMES[tool]).toBeTruthy());
  });

  it('gives each tool an icon of its own', () => {
    const icons = Object.keys(TOOL_NAMES).map(kind => JSON.stringify(GLYPHS[kind as keyof typeof GLYPHS]));
    expect(icons).not.toContain(undefined);
    expect(new Set(icons).size).toBe(icons.length);
  });
});

describe('candles that a replay runs on', () => {
  const base = (wanted: string, current: string) => baseFor(findTimeframe(wanted), findTimeframe(current)).id;
  it('stays on short ones while that is quick, and goes down when shorter ones are asked for', () => {
    expect(base('1h', '15m')).toBe('15m');
    expect(base('4h', '5m')).toBe('5m');
    expect(base('5m', '1h')).toBe('5m');
    expect(base('1d', '1m')).toBe('30m');
  });
});
