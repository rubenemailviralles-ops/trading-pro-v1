import { bare } from '../types';
import type { LabelData } from 'oakscriptjs';
import type { Drawn } from '../types';
import type { Engine } from './engine';

export const isTrue = (v: any): boolean => v === true || (typeof v === 'number' && v === v && v !== 0);
export const isNa = (v: any): boolean => v === undefined || v === null || v !== v;

/** A label, line, box or other drawing of the script, which it can still change. */
export class Draw {
  isGone = false;
  constructor(readonly kind: string, readonly fields: Map<string, any>) {}
}

// --- Colours -------------------------------------------------------------------

export const COLORS: Record<string, string> = {
  aqua: '#00BCD4', black: '#363A45', blue: '#2196F3', fuchsia: '#E040FB', gray: '#787B86', green: '#4CAF50', lime: '#00E676', maroon: '#880E4F', navy: '#311B92',
  olive: '#808000', orange: '#FF9800', purple: '#9C27B0', red: '#F23645', silver: '#B2B5BE', teal: '#089981', white: '#FFFFFF', yellow: '#FDD835',
};
const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
/** Red, green and blue, and how much can be seen through it in percent */
export const partsOf = (color: any): [number, number, number, number] => {
  const m = /^#(..)(..)(..)(..)?$/.exec(String(color));
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), m[4] ? 100 - (parseInt(m[4], 16) / 255) * 100 : 0] : [NaN, NaN, NaN, NaN];
};
export const rgb = (r: number, g: number, b: number, transparency = 0): any => (r !== r || g !== g || b !== b ? NaN : `#${hex(r)}${hex(g)}${hex(b)}${transparency > 0 ? hex(255 * (1 - transparency / 100)) : ''}`);
export const faded = (color: any, transparency: number): any => { const [r, g, b] = partsOf(color); return rgb(r, g, b, isNa(transparency) ? 0 : transparency); };
export const colorOrNull = (color: any): string | null => (typeof color === 'string' && color.startsWith('#') ? (/^#......00$/.test(color) ? null : color) : null);

// --- Text ----------------------------------------------------------------------

const grouped = (text: string) => text.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const formatNumber = (n: number, format: string, tick: number): string => {
  if (n !== n) return 'NaN';
  if (format === 'format.mintick') return n.toFixed(Math.max(0, Math.round(-Math.log10(tick))));
  if (format === 'format.percent') return `${n.toFixed(2)}%`;
  if (format === 'format.volume') return Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(n);
  const m = /[#0][#0,]*(?:\.([#0]+))?/.exec(format);
  if (!m) return String(Number(n.toFixed(10)));
  const digits = m[1] ?? '';
  const least = (digits.match(/0/g) ?? []).length;
  const isPercent = format.includes('%');
  let text = (isPercent ? n * 100 : n).toFixed(digits.length);
  while (digits.length > least && text.includes('.') && (text.endsWith('0') || text.endsWith('.')) && text.split('.')[1].length > least) text = text.slice(0, -1);
  if (text.endsWith('.')) text = text.slice(0, -1);
  if (m[0].includes(',')) { const [whole, rest] = text.split('.'); text = grouped(whole) + (rest ? `.${rest}` : ''); }
  return format.slice(0, m.index) + text + format.slice(m.index + m[0].length);
};
export const textOf = (v: any, format: string | undefined, e: Engine): string => {
  if (typeof v === 'number') return format ? formatNumber(v, format, e.tick) : v !== v ? 'NaN' : String(Number(v.toFixed(10)));
  if (Array.isArray(v)) return `[${v.map(x => textOf(x, format, e)).join(', ')}]`;
  if (isNa(v)) return 'NaN';
  if (typeof v === 'string' && v.includes('.')) { const [name, field] = v.split('.'); return e.enums.get(name)?.get(field) ?? v; }
  return String(v);
};

// --- Time ----------------------------------------------------------------------

const zones = new Map<string, (ms: number) => number>();
/** How far a place's clock is ahead of UTC, in milliseconds. */
export const offsetAt = (zone: string, ms: number): number => {
  let read = zones.get(zone);
  if (!read) {
    const m = /^(?:UTC|GMT)?\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(zone.trim());
    if (m) { const fixed = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) * 60_000; read = () => fixed; }
    else if (!zone || /^(utc|gmt|etc\/utc|exchange)$/i.test(zone)) read = () => 0;
    else {
      let format: Intl.DateTimeFormat;
      try { format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }); } catch { zones.set(zone, () => 0); return 0; }
      const hours = new Map<number, number>();
      read = at => {
        const hour = Math.floor(at / 3_600_000);
        let offset = hours.get(hour);
        if (offset === undefined) {
          const part = Object.fromEntries(format.formatToParts(hour * 3_600_000).map(x => [x.type, Number(x.value)]));
          offset = Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute) - hour * 3_600_000;
          hours.set(hour, offset);
        }
        return offset;
      };
    }
    zones.set(zone, read);
  }
  return read(ms);
};
export const clockAt = (zone: string, ms: number) => new Date(ms + offsetAt(zone, ms));
export const momentIn = (zone: string, y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number => { const wall = Date.UTC(y, mo - 1, d, h, mi, s); return wall - offsetAt(zone, wall - offsetAt(zone, wall)); };

/** Whether a moment is in hours such as "0930-1600:23456". */
export const isInSession = (session: string, ms: number, zone: string): boolean => {
  const clock = clockAt(zone, ms);
  const minute = clock.getUTCHours() * 60 + clock.getUTCMinutes();
  return session.split(',').some(part => {
    const m = /^(\d{2})(\d{2})-(\d{2})(\d{2})(?::(\d+))?$/.exec(part.trim());
    if (!m) return part.trim() === '24x7' || part.trim() === '';
    const [from, to] = [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])];
    const isOver = to <= from;
    const day = clock.getUTCDay() + 1;
    const days = m[5] ?? '1234567';
    if (isOver) return (minute >= from && days.includes(String(day))) || (minute < to && days.includes(String(day === 1 ? 7 : day - 1)));
    return minute >= from && minute < to && days.includes(String(day));
  });
};

// --- What the script drew ------------------------------------------------------

export const drawnOf = (e: Engine): Drawn => {
  const { time } = e.p;
  const last = time.length - 1;
  const timeAt = (x: number, isTime: boolean) => {
    if (isTime) return Math.floor(x / 1000);
    const i = Math.round(x);
    return i < 0 ? time[0] : i <= last ? time[i] : time[last] + (i - last) * e.seconds;
  };
  const isTime = (f: Map<string, any>) => f.get('xloc') === 'xloc.bar_time';
  const word = (v: any) => (typeof v === 'string' ? v.replace(/^.*\.(?:style_|align_|format_|family_)?/, '') : undefined);
  const size = (v: any) => (typeof v === 'number' && v === v ? v : word(v)) as any;
  const common = (f: Map<string, any>) => ({ xloc: 'bar_time' as const, ...(f.get('force_overlay') === true ? { forceOverlay: true } : {}) });
  const kept = (kind: string) => e.draws.filter(d => d.kind === kind && !d.isGone).slice(-(e.most[kind] ?? 50));
  const color = (v: any, fallback?: string) => (v === undefined ? fallback : colorOrNull(v) ?? 'transparent');
  const line = ({ fields: f }: Draw) => ({
    ...common(f), time1: timeAt(f.get('x1'), isTime(f)), price1: f.get('y1'), time2: timeAt(f.get('x2'), isTime(f)), price2: f.get('y2'), color: color(f.get('color'), COLORS.blue), width: f.get('width') ?? 1,
    style: (word(f.get('style')) ?? 'solid') as any, extend: (word(f.get('extend')) ?? 'none') as any,
  });
  const isWhole = (...n: any[]) => n.every(v => Number.isFinite(v));
  return {
    markers: e.bars.marks.length > 0 ? e.bars.marks : undefined,
    bgColors: e.bars.bg.length > 0 ? e.bars.bg : undefined,
    barColors: e.bars.own.length > 0 ? e.bars.own : undefined,
    plotCandles: Object.keys(e.bars.candles).length > 0 ? e.bars.candles : undefined,
    labels: kept('label').flatMap(({ fields: f }): LabelData[] => {
      const y = f.get('y');
      const yloc = word(f.get('yloc')) as any;
      const made = { ...common(f), time: timeAt(f.get('x'), isTime(f)), price: Number.isFinite(y) ? y : 0, yloc, text: isNa(f.get('text')) ? '' : String(f.get('text')), color: color(f.get('color'), COLORS.blue), textColor: color(f.get('textcolor'), '#FFFFFF'), style: word(f.get('style')) as any, size: size(f.get('size')), textAlign: word(f.get('textalign')) as any, tooltip: isNa(f.get('tooltip')) ? undefined : String(f.get('tooltip')) };
      return isWhole(made.time) && (Number.isFinite(y) || /bar$/.test(yloc ?? '')) ? [made] : [];
    }),
    lines: kept('line').map(line).filter(l => isWhole(l.time1, l.time2, l.price1, l.price2)),
    boxes: kept('box').map(({ fields: f }) => ({
      ...common(f), time1: timeAt(f.get('left'), isTime(f)), price1: f.get('top'), time2: timeAt(f.get('right'), isTime(f)), price2: f.get('bottom'), bgColor: color(f.get('bgcolor'), COLORS.blue), borderColor: color(f.get('border_color'), COLORS.blue), borderWidth: f.get('border_width') ?? 1,
      borderStyle: (word(f.get('border_style')) ?? 'solid') as any, extend: (word(f.get('extend')) ?? 'none') as any, text: isNa(f.get('text')) ? undefined : String(f.get('text')), textColor: color(f.get('text_color'), COLORS.black), textSize: size(f.get('text_size')),
      textHAlign: word(f.get('text_halign')) as any, textVAlign: word(f.get('text_valign')) as any,
    })).filter(b => isWhole(b.time1, b.time2, b.price1, b.price2)),
    linefills: kept('linefill').flatMap(({ fields: f }) => {
      const [a, b] = [f.get('line1'), f.get('line2')];
      return a instanceof Draw && b instanceof Draw && !a.isGone && !b.isGone ? [{ line1: line(a), line2: line(b), color: color(f.get('color')) }].filter(l => isWhole(l.line1.price1, l.line1.price2, l.line2.price1, l.line2.price2)) : [];
    }),
    polylines: kept('polyline').map(({ fields: f }) => ({
      ...common(f), points: (f.get('points') as any[] ?? []).map(q => ({ time: timeAt(isTime(f) ? q.fields.get('time') : q.fields.get('index'), isTime(f)), price: q.fields.get('price') })).filter(q => isWhole(q.time, q.price)),
      curved: f.get('curved') === true, closed: f.get('closed') === true, lineColor: color(f.get('line_color'), COLORS.blue), fillColor: color(f.get('fill_color')), lineWidth: f.get('line_width') ?? 1, lineStyle: (word(f.get('line_style')) ?? 'solid') as any,
    })).filter(l => l.points.length > 1),
  };
};
bare(COLORS);
