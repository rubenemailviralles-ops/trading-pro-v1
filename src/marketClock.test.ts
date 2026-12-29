import { describe, expect, it } from 'vitest';
import { describeMarkets, formatWait, marketStatus, MARKETS } from './marketClock';

const [tokyo, london, newYork] = MARKETS;

describe('market sessions', () => {
  it('opens and closes on each city\'s own clock', () => {
    const now = new Date('2026-12-29T12:30:00Z');
    expect(marketStatus(now, london)).toMatchObject({ isOpen: true, minutesToChange: 270, text: '12:30' });
    expect(marketStatus(now, newYork)).toMatchObject({ isOpen: false, minutesToChange: 30, text: '07:30' });
    expect(marketStatus(now, tokyo)).toMatchObject({ isOpen: false, minutesToChange: 150 + 9 * 60, text: '21:30' });
  });

  it('follows daylight saving', () => {
    expect(marketStatus(new Date('2026-07-01T07:30:00Z'), london).isOpen).toBe(true);
    expect(marketStatus(new Date('2026-12-30T07:30:00Z'), london).isOpen).toBe(false);
  });

  it('skips the weekend', () => {
    const fridayEvening = new Date('2026-12-18T18:00:00Z');
    expect(marketStatus(fridayEvening, london).minutesToChange).toBe((2 * 24 + 14) * 60);
    const saturday = new Date('2026-12-19T12:00:00Z');
    expect(marketStatus(saturday, london)).toMatchObject({ isOpen: false, minutesToChange: (24 + 20) * 60 });
    expect(describeMarkets(saturday)).toBe('Tokyo opens in 1d 12h');
  });

  it('places a session on the viewer\'s clock, also across midnight', () => {
    const now = new Date('2026-12-29T12:30:00Z');
    expect(marketStatus(now, london, 'Africa/Johannesburg').startsAt).toBe(10 * 60);
    expect(marketStatus(now, tokyo, 'America/New_York').startsAt).toBe(19 * 60);
  });

  it('writes waits in the largest useful units', () => {
    expect([5, 60, 135, 1500].map(formatWait)).toEqual(['5m', '1h 0m', '2h 15m', '1d 1h']);
  });
});
