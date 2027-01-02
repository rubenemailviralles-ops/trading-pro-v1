import React from 'react';
import type { PlacedTool } from '../../replay/drawingTools';
import { type Preset, PRESET_SECTIONS } from '../../replay/presets';

/** A small picture of what a tool draws, on a grid of 24 by 24 */
interface Glyph {
  /** Lines */
  d: string;
  /** Faint lines, such as the far levels of a fib */
  soft?: string;
  /** Filled lightly */
  fill?: string;
  /** The points that the user places, as "x,y x,y" */
  dots?: string;
  dashed?: string;
  /** Letters or digits: x, y and the text */
  letters?: [number, number, string][];
}

/** A ready-made pattern in small, with its line to break */
const patternGlyph = ({ base, stamp }: Preset): Glyph => {
  const at = ([x, y]: [number, number]) => [x, y].map((v, i) => Number((i ? 20 - v * 16 : 2.5 + v * 19).toFixed(1)));
  const spots = stamp!.points.map(at);
  const from = (points: number[][]) => `M${points.map(p => p.join(' ')).join('L')}`;
  const [p, q] = (stamp!.line ?? []).map(i => spots[i]);
  const side = (a: number[], b: number[]) => `M${a.join(' ')}L21.5 ${Number((a[1] + (21.5 - a[0]) * (b[1] - a[1]) / (b[0] - a[0])).toFixed(1))}`;
  return {
    d: from(spots),
    ...(base === 'xabcd-pattern' ? { fill: `${from(spots.slice(0, 3))}z${from(spots.slice(2))}z` } : {}),
    ...(base === 'triangle-pattern' ? { soft: side(spots[0], spots[2]) + side(spots[1], spots[3]) } : {}),
    ...(base === 'head-and-shoulders' ? { dashed: `M2 ${spots[2][1]}H22` } : p ? { dashed: q ? side(p, q) : `M2 ${p[1]}H22` } : {}),
    ...(stamp!.line || base !== 'path' ? {} : { dots: spots[spots.length - 1].join(',') }),
  };
};

export const GLYPHS: Partial<Record<PlacedTool, Glyph>> = {
  // Ready-made
  ...Object.fromEntries([...PRESET_SECTIONS.harmonic, ...PRESET_SECTIONS.classic].map(p => [p.id, patternGlyph(p)])),
  'preset:support': { d: 'M2 18h20', soft: 'M3 5l5 11 5-8 4 8 4-9' },
  'preset:resistance': { d: 'M2 6h20', soft: 'M3 19 8 8l5 8 4-8 4 9' },
  'preset:buy-side': { d: 'M4 20 8 10l4 6 4-6 4 8', dashed: 'M2 6h20', letters: [[12, 5, '$']] },
  'preset:sell-side': { d: 'M4 4l4 10 4-6 4 6 4-8', dashed: 'M2 18h20', letters: [[12, 24, '$']] },
  'preset:bos': { d: 'M3 20 9 9l4 6 7-12M17 3h3.500v3.5', dashed: 'M9 9h12' },
  'preset:choch': { d: 'M3 4l4 8 3-4 4 11 3-7 4-7', dashed: 'M10 8h11' },
  'preset:sweep': { d: 'M3 19l7-11 2-5 2 5 6 11', dashed: 'M2 8h20' },
  'preset:demand': { d: 'M3 15h18v6H3zM6 4l5 11 7-10M14.5 5H18v3.5', fill: 'M3 15h18v6H3z' },
  'preset:supply': { d: 'M3 3h18v6H3zM6 20l5-11 7 10M14.5 19H18v-3.5', fill: 'M3 3h18v6H3z' },
  'preset:order-block': { d: 'M5 9v10M3 11h4v6H3zM12 13V6M12 6l3-3 3 3', fill: 'M3 11h19v6H3z', soft: 'M7 11h15M7 17h15' },
  'preset:fvg': { d: 'M3 15h4v6H3zM10 7h4v11h-4zM17 3h4v5h-4z', fill: 'M7 8h10v7H7z', dashed: 'M7 15h14M3 8h14' },
  'preset:breaker': { d: 'M3 10h18v5H3zM5 4l5 17 4-6 5-11', fill: 'M3 10h18v5H3z' },
  'preset:range': { d: 'M3 5h18v14H3zM5 17l4-10 4 10 4-10 2 5', dashed: 'M3 12h18' },
  'preset:golden-pocket': { d: 'M3 11h18M3 15h18', fill: 'M3 11h18v4H3z', soft: 'M3 4h18M3 21h18', dots: '12,13' },
  'preset:ote': { d: 'M3 12h18M3 19h18', dashed: 'M3 15.500h18', fill: 'M3 12h18v7H3z', soft: 'M3 21.5 14 3l4 12.5' },
  'preset:premium': { d: 'M4 3h16v18H4zM4 12h16', fill: 'M4 3h16v9H4z', letters: [[12, 10.5, '%']] },
  'preset:targets': { d: 'M3 21l6-9 3 4 7-12', soft: 'M12 12h9M12 8h9M12 4h9' },
  'preset:projections': { d: 'M4 20 10 14', dots: '4,20 10,14', soft: 'M10 14h11M10 10.500h11M10 7h11M10 3.500h11' },
  'preset:r-ladder': { d: 'M7 3v18M17 3v18M7 17h10M7 12.500h10M7 8h10', letters: [[12, 7, 'R']] },
  'preset:measured-move': { d: 'M4 20V11M4 20l7-9 3 5 7-9M21 16V7M2.5 12.5 4 11l1.5 1.500M19.5 8.5 21 7l1.5 1.5' },

  // Lines
  'trend-line': { d: 'M5 19 19 5', dots: '5,19 19,5' },
  ray: { d: 'M5 19 21 3', dots: '5,19 13,11' },
  'info-line': { d: 'M4 20 15 9M16 14h5v6h-5zM18.5 16.5v1.5', dots: '4,20 15,9' },
  'extended-line': { d: 'M2 22 22 2', dots: '8,16 16,8' },
  'trend-angle': { d: 'M4 19 17 6M4 19h16M12 19a8 8 0 0 0-2.4-5.6', dots: '4,19 17,6' },
  'horizontal-line': { d: 'M2 12h20', dots: '12,12' },
  'horizontal-ray': { d: 'M5 12h17', dots: '5,12' },
  'vertical-line': { d: 'M12 2v20', dots: '12,12' },
  'cross-line': { d: 'M12 2v20M2 12h20', dots: '12,12' },
  'parallel-channel': { d: 'M4 14 17 4M7 20 20 10', fill: 'M4 14 17 4 20 10 7 20z', dots: '4,14 17,4 7,20' },
  'regression-trend': { d: 'M3 14 18 3M6 21 21 10', dashed: 'M4.5 17.5 19.5 6.5' },
  'flat-top-bottom': { d: 'M4 13 20 5M4 19h16', fill: 'M4 13 20 5V19H4z', dots: '4,13 20,5 20,19' },
  'disjoint-channel': { d: 'M4 10 20 4M4 14 20 20', fill: 'M4 10 20 4V20L4 14z', dots: '4,10 20,4 20,20' },
  pitchfork: { d: 'M4 20 21 3M9 7l8 8M9 7l6-6M17 15l5-5', dots: '4,20 9,7 17,15' },
  'schiff-pitchfork': { d: 'M7 13 20 5M9 5l6 13M9 5l9-4M15 18l7-4', dashed: 'M4 21 9 5', dots: '4,21 9,5 15,18' },
  'modified-schiff-pitchfork': { d: 'M8 15 21 5M8 15v-9l8 10M8 6l6-4M16 16l6-4', dashed: 'M3 21l5-6', dots: '3,21 8,6 16,16' },
  'inside-pitchfork': { d: 'M4 20 8 6l9 9M12.5 10.5 21 8M8 6l8-3M17 15l5-2', dots: '4,20 8,6 17,15' },

  // Fibonacci and Gann
  'fib-retracement': { d: 'M3 4h18M3 20h18', soft: 'M3 9h18M3 12.5h18M3 16h18', dashed: 'M5 20 19 4', dots: '5,20 19,4' },
  'trend-based-fib-extension': { d: 'M3 20 8 11l4 6M12 3h9M12 17h9', soft: 'M12 7.5h9M12 12h9', dots: '3,20 8,11 12,17' },
  'fib-channel': { d: 'M3 11 15 3M9 21 21 13', soft: 'M5 14.3 17 6.3M7 17.7 19 9.7', dots: '3,11 15,3 9,21' },
  'fib-time-zone': { d: 'M4 3v18M7 3v18', soft: 'M11 3v18M16 3v18M22 3v18', dots: '4,12 7,12' },
  'fib-speed-resistance-fan': { d: 'M4 20V4h16M4 20 20 4', soft: 'M4 20 12 4M4 20 20 12', dots: '4,20 20,4' },
  'trend-based-fib-time': { d: 'M3 19 7 9l4 7M11 3v18', soft: 'M15 3v18M21 3v18', dots: '3,19 7,9 11,16' },
  'fib-circles': { d: 'M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19z', soft: 'M12 5.8a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', dots: '12,12' },
  'fib-spiral': { d: 'M12 12a1.8 1.8 0 0 1 3 1.4c0 2-1.8 3.2-3.8 3.2A5 5 0 0 1 6 11.5C6 7.8 9 5 12.7 5 17.5 5 21 8.8 21 13.5c0 3-1.2 5.5-3 7.5', dots: '12,12' },
  'fib-speed-resistance-arcs': { d: 'M3 8a9 9 0 0 0 18 0M12 8V3', soft: 'M6 8a6 6 0 0 0 12 0M9 8a3 3 0 0 0 6 0', dots: '12,8 12,3' },
  'fib-wedge': { d: 'M4 20 10 3M4 20 21 14M10 3A18 18 0 0 1 21 14', soft: 'M8 8.7a12 12 0 0 1 7.3 7.3M6 14.3a6 6 0 0 1 3.7 3.7', dots: '4,20 10,3 21,14' },
  pitchfan: { d: 'M4 20 9 3M4 20 21 15M4 20 18 6', soft: 'M4 20 14 4M4 20 20 10', dots: '4,20' },
  'gann-box': { d: 'M4 4h16v16H4z', soft: 'M4 9h16M4 15h16M9 4v16M15 4v16', dots: '4,20 20,4' },
  'gann-square-fixed': { d: 'M4 4h16v16H4zM4 20 20 4', soft: 'M4 12a8 8 0 0 1 8 8M4 4a16 16 0 0 1 16 16', dots: '4,20' },
  'gann-square': { d: 'M4 4h16v16H4z', soft: 'M4 20 20 4M4 20 12 4M4 20l16-8M4 4a16 16 0 0 1 16 16', dots: '4,20 20,4' },
  'gann-fan': { d: 'M4 20 20 4M4 20V3M4 20h17', soft: 'M4 20 9 4M4 20 14 4M4 20 20 9M4 20l16-5', dots: '4,20' },

  // Trades and measuring
  'long-position': { d: 'M4 3h16v18H4zM4 15h16M12 12V6M9.5 8.5 12 6l2.5 2.5', fill: 'M4 3h16v12H4z' },
  'short-position': { d: 'M4 3h16v18H4zM4 9h16M12 12v6M9.5 15.5 12 18l2.5-2.5', fill: 'M4 9h16v12H4z' },
  'position-forecast': { d: 'M4 19C6 10 11 6 19 6M16 3l3.5 3L16 9', dashed: 'M4 19h16', dots: '4,19' },
  'bar-pattern': { d: 'M5 8v11M3 16h2M5 10h2M12 4v11M10 12h2M12 6h2M19 7v11M17 9h2M19 15h2' },
  'ghost-feed': { d: 'M4 17 9 8l5 6 6-9', soft: 'M3 12h2v6H3zM8 6h2v6H8zM13 11h2v6h-2zM19 4h2v6h-2z', dots: '4,17 9,8 14,14 20,5' },
  'price-range': { d: 'M4 4h16M4 20h16M12 7v10M9.5 9.5 12 7l2.5 2.5M9.5 14.5 12 17l2.5-2.5' },
  'date-range': { d: 'M4 4v16M20 4v16M7 12h10M9.5 9.5 7 12l2.5 2.5M14.5 9.5 17 12l-2.5 2.5' },
  'date-and-price-range': { d: 'M4 4h16v16H4zM12 7v10M7 12h10M10.5 8.5 12 7l1.5 1.5M15.5 10.5 17 12l-1.5 1.5' },
  'anchored-vwap': { d: 'M4 17c4-1 4-9 8-9s4 4 9-3', soft: 'M4 3v18', dots: '4,17' },
  'fixed-range-volume-profile': { d: 'M4 3v18M20 3v18', fill: 'M4 5h5v3H4zM4 9h11v3H4zM4 13h8v3H4zM4 17h4v3H4z' },
  'anchored-volume-profile': { d: 'M5 3v18', fill: 'M5 5h6v3H5zM5 9h14v3H5zM5 13h10v3H5zM5 17h5v3H5z', dots: '5,3' },

  // Brushes and shapes
  brush: { d: 'M20 4c-4 1-8 5-10 9l2 2c4-2 7-7 8-11zM10 13c-3 0-4 2-4 4s-1 3-3 3c3 1.5 9 1 9-5' },
  highlighter: { d: 'M14 4l6 6-8 8H8l-2-2v-4zM3 21h11', fill: 'M3 19h11v3H3z' },
  arrow: { d: 'M4 20 19 5M11 5h8v8', dots: '4,20' },
  'arrow-marker': { d: 'M4 20 12 8 9 6l11-3-1 11-3-3z' },
  'arrow-mark-up': { d: 'M12 3l7 8h-4v10H9V11H5z' },
  'arrow-mark-down': { d: 'M12 21l7-8h-4V3H9v10H5z' },
  rectangle: { d: 'M4 6h16v12H4z', fill: 'M4 6h16v12H4z', dots: '4,6 20,18' },
  'rotated-rectangle': { d: 'M3 13 14 3l7 8-11 10z', fill: 'M3 13 14 3l7 8-11 10z', dots: '3,13 14,3 10,21' },
  path: { d: 'M4 19 9 8l5 7 6-10M15.5 5.5 20 5l.5 4.5', dots: '4,19 9,8 14,15' },
  circle: { d: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', fill: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', dots: '12,12 20,12' },
  ellipse: { d: 'M12 7c-5 0-9 2.2-9 5s4 5 9 5 9-2.2 9-5-4-5-9-5z', fill: 'M12 7c-5 0-9 2.2-9 5s4 5 9 5 9-2.2 9-5-4-5-9-5z', dots: '3,12 21,12' },
  polyline: { d: 'M5 9l8-5 7 7-5 8-9 1z', dots: '5,9 13,4 20,11 15,19 6,20' },
  triangle: { d: 'M12 4l9 15H3z', fill: 'M12 4l9 15H3z', dots: '12,4 21,19 3,19' },
  arc: { d: 'M3 17C5 5 19 5 21 17', fill: 'M3 17C5 5 19 5 21 17z', dots: '3,17 21,17 12,8' },
  curve: { d: 'M4 19C4 9 11 5 20 5', dots: '4,19 20,5' },
  'double-curve': { d: 'M4 19C5 4 19 20 20 5', dots: '4,19 20,5' },
  sector: { d: 'M5 20V4a16 16 0 0 1 16 16z', fill: 'M5 20V4a16 16 0 0 1 16 16z', dots: '5,20 5,4 21,20' },

  // Patterns
  'xabcd-pattern': { d: 'M3 19 8 6l4 8 4-5 5 10', fill: 'M3 19 8 6l4 8zM12 14l4-5 5 10z', dots: '3,19 8,6 12,14 16,9 21,19' },
  'cypher-pattern': { d: 'M3 19 7 9l4 5 6-11 4 13', fill: 'M3 19 7 9l4 5zM11 14l6-11 4 13z', dots: '3,19 7,9 11,14 17,3 21,16' },
  'head-and-shoulders': { d: 'M2 19l4-9 3 6 3-12 3 12 3-6 4 9', dashed: 'M4 16h16' },
  'abcd-pattern': { d: 'M4 19 9 7l5 8 6-11', dashed: 'M4 19l10-4M9 7l11-3', dots: '4,19 9,7 14,15 20,4' },
  'triangle-pattern': { d: 'M4 20 7 5l5 12 4-8 3 5', soft: 'M6 4l16 8M4 20l18-7', dots: '4,20 7,5 12,17 16,9' },
  'three-drives-pattern': { d: 'M2 20l4-7 3 4 4-8 3 4 5-9', dashed: 'M6 13 21 4', dots: '6,13 13,9 21,4' },
  'elliott-impulse': { d: 'M2 21l5-7 3 4 6-10 2 4 4-6', letters: [[6, 10, '1'], [14, 5.5, '3'], [21, 20, '5']] },
  'elliott-correction': { d: 'M3 5l6 13 5-8 7 11', letters: [[6, 22.5, 'A'], [14, 7.5, 'B'], [21, 15, 'C']] },
  'elliott-triangle': { d: 'M2 4l4 16 5-13 4 10 3-7 4 4', soft: 'M6 20l16-4M11 7l11 4', dots: '6,20 11,7 15,17 18,10 22,14' },
  'elliott-double-combo': { d: 'M2 12l6 7 6-9 7 9', letters: [[7, 11, 'W'], [14, 7, 'X'], [20, 13, 'Y']] },
  'elliott-triple-combo': { d: 'M2 11l3 8 4-7 4 8 4-8 5 9', letters: [[4, 9, 'W'], [12, 8, 'Y'], [20, 9, 'Z']] },
  'cyclic-lines': { d: 'M4 3v18M9.3 3v18M14.6 3v18M20 3v18', dots: '4,12 9.3,12' },
  'time-cycles': { d: 'M2 18a5 5 0 0 1 10 0M12 18a5 5 0 0 1 10 0M2 18h20', soft: 'M7 18a5 5 0 0 1 10 0' },
  'sine-line': { d: 'M2 12c2.5-9 5-9 7.5 0s5 9 7.5 0c1.3-4.5 2.6-6.5 5-6.5', dots: '5.8,5.3 13.2,18.7' },

  // Text and notes
  text: { d: 'M5 8V5h14v3M12 5v14M9 19h6' },
  note: { d: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8 8h8M8 12h5' },
  'price-note': { d: 'M6 18 11 11M9 3h12v8H9zM12 7h6', dashed: 'M2 18h20', dots: '6,18' },
  pin: { d: 'M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21zM12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z' },
  callout: { d: 'M8 4h13v10H12L4 20l4-8zM11 8h7M11 11h4', dots: '4,20' },
  comment: { d: 'M12 4c5 0 9 3 9 7s-4 7-9 7H4V11c0-4 3-7 8-7zM8.5 11h.01M12 11h.01M15.5 11h.01' },
  'price-label': { d: 'M9 5h12v14H9l-6-7zM12 10h6M12 14h4' },
  signpost: { d: 'M12 2v3M12 12v9M8 21h8M4 5h13l3.5 3.5L17 12H4z' },
  'flag-mark': { d: 'M6 21V4h13l-3 4.5L19 13H6', fill: 'M6 4h13l-3 4.5L19 13H6z' },
  table: { d: 'M3 5h18v14H3zM3 10h18M3 14.5h18M9 5v14M15 5v14' },
  'font-icon': { d: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 14c1.5 2.7 5.5 2.7 7 0M9 9.5h.01M15 9.5h.01' },
};

export const ToolIcon: React.FC<{ kind: PlacedTool }> = ({ kind }) => {
  const glyph = GLYPHS[kind];
  return (
    <svg viewBox="0 0 24 24" className="tool-icon" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {glyph && <>
        {glyph.fill && <path d={glyph.fill} fill="currentColor" stroke="none" opacity={0.22} />}
        {glyph.soft && <path d={glyph.soft} opacity={0.5} />}
        {glyph.dashed && <path d={glyph.dashed} strokeDasharray="1.5 2.5" opacity={0.75} />}
        <path d={glyph.d} />
        {glyph.dots?.split(' ').map(at => { const [x, y] = at.split(','); return <circle key={at} cx={x} cy={y} r={1.9} fill="currentColor" stroke="none" />; })}
        {glyph.letters?.map(([x, y, letter]) => <text key={letter} x={x} y={y} textAnchor="middle" fontSize={7.5} fontWeight={700} fill="currentColor" stroke="none">{letter}</text>)}
      </>}
    </svg>
  );
};
