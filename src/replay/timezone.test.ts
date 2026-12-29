import { describe, expect, it } from 'vitest';
import { TickMarkType, UTCTimestamp } from 'lightweight-charts';
import { offsetText, zonedFormats, zonedScale, zoneOffset } from './timezone';

const at = (iso: string) => Date.parse(iso) / 1000;

describe('time zones of the chart', () => {
  it('knows the offset, also across a clock change', () => {
    expect(zoneOffset(at('2026-01-10T12:00Z'), 'Africa/Johannesburg')).toBe(7200);
    expect(zoneOffset(at('2026-03-08T06:59Z'), 'America/New_York')).toBe(-5 * 3600);
    expect(zoneOffset(at('2026-03-08T07:00Z'), 'America/New_York')).toBe(-4 * 3600);
    expect(offsetText('Asia/Kolkata')).toBe('UTC+5:30');
    expect(offsetText('UTC')).toBe('UTC');
  });

  it('writes times in the zone, and leaves daily candles on their date', () => {
    const time = at('2026-01-10T23:30Z') as UTCTimestamp;
    expect(zonedFormats('Africa/Johannesburg', () => true).timeFormatter(time)).toContain('01:30');
    expect(zonedFormats('Africa/Johannesburg', () => true).tickMarkFormatter(time, TickMarkType.DayOfMonth)).toBe('11');
    const day = at('2026-01-10T00:00Z') as UTCTimestamp;
    expect(zonedFormats('America/New_York', () => false).tickMarkFormatter(day, TickMarkType.DayOfMonth)).toBe('10');
  });

  it('starts the day at midnight in the zone', () => {
    const weights = (zone: string) => {
      const scale = zonedScale(zone, () => true);
      const points = Array.from({ length: 48 }, (_, i) => {
        const originalTime = (at('2026-01-13T12:00Z') + i * 3600) as UTCTimestamp;
        return { originalTime, time: scale.convertHorzItemToInternal(originalTime), timeWeight: 0 };
      });
      scale.fillWeightsForPoints(points as unknown as Parameters<typeof scale.fillWeightsForPoints>[0], 0);
      const top = Math.max(...points.slice(1).map(p => p.timeWeight));
      return points.slice(1).filter(p => p.timeWeight === top).map(p => new Date((p.originalTime as number) * 1000).toISOString().slice(11, 16));
    };
    expect(weights('UTC')).toEqual(['00:00', '00:00']);
    expect(weights('Africa/Johannesburg')).toEqual(['22:00', '22:00']);
    expect(weights('America/New_York')).toEqual(['05:00', '05:00']);
  });
});
