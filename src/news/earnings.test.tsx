// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFilers, readReports, tidy } from '../../earnings/collect';
import { DEFAULT_LOOK, saveLook } from '../replay/chartLook';
import { expectNext, momentOfReport, sessionOfReport } from './earnings';
import { moveByDay, moveByHour } from './earningsMoves';
import { daysText } from './news';

const at = (iso: string) => Date.parse(iso) / 1000;
const APPLE = ['2024-02-01 21:30', '2024-05-02 20:30', '2024-08-01 20:30', '2024-10-31 20:30', '2025-01-30 21:30', '2025-05-01 20:30', '2025-07-31 20:30', '2025-10-30 20:30', '2026-01-29 21:30', '2026-04-30 20:30', '2026-07-30 20:30', '2026-11-02 21:30'];
const next = (reports: string[], now: string) => { const e = expectNext(reports, at(now)); return e && { days: daysText(e), session: e.session, at: new Date(e.time * 1000).toISOString().slice(0, 16) }; };

describe('the next results', () => {
  it('come in the weeks of earlier years', () => {
    expect(next(APPLE, '2027-01-02T12:00Z')).toEqual({ days: '25 Jan to 31 Jan', session: 'after', at: '2027-01-28T21:30' });
  });
  it('stay possible while they are late, and then give up', () => {
    expect(next(APPLE, '2027-01-30T12:00Z')?.days).toBe('25 Jan to 31 Jan');
    expect(next(APPLE, '2027-02-20T12:00Z')?.days).toBe('26 Apr to 2 May');
  });
  it('are not mixed up with a warning that came only once', () => {
    expect(next([...APPLE.slice(0, 8), '2026-01-06 13:00', ...APPLE.slice(8)], '2027-01-02T12:00Z')?.days).toBe('25 Jan to 31 Jan');
  });
  it('are guessed widely for a new company, and not at all for one that stopped', () => {
    expect(next(['2026-08-05 12:00', '2026-11-04 12:00'], '2027-01-02T12:00Z')?.days).toBe('19 Jan to 18 Feb');
    expect(next(['2026-11-04 12:00'], '2027-01-02T12:00Z')).toBeNull();
    expect(next(APPLE.slice(0, 5), '2027-01-02T12:00Z')).toBeNull();
  });
});

describe('reading filings', () => {
  it('takes results only, and the day alone when they were filed later', () => {
    const filings = {
      form: ['8-K', '8-K', '8-K/A', '10-Q', '8-K'], items: ['2.02,9.01', '5.02', '2.02', '', '2.02'], filingDate: ['2026-11-02', '', '', '', '2026-07-22'],
      reportDate: ['2026-11-02', '', '', '', '2026-07-20'], acceptanceDateTime: ['2026-11-02T21:30:12.000Z', '', '', '', '2026-07-22T12:00:00.000Z'],
    };
    expect(readReports(filings)).toEqual(['2026-11-02 21:30', '2026-07-20']);
    expect(tidy(['2026-11-02 22:00', '2026-11-02 21:30', '2026-11-02', '2019-01-01'], at('2027-01-01T00:00Z'))).toEqual(['2026-11-02 21:30']);
  });
  it('finds who filed', () => {
    expect([...readFilers('8-K              Apple Inc.     320193      20261102    edgar/data/320193/0000320193-26-000001.txt\n8-K/A   X  5  20261102  edgar/data/5/1.txt\n10-Q   Y  6  20261102  edgar/data/6/1.txt')]).toEqual(['320193']);
  });
});

it('measures the jump from the last price before to the first after', () => {
  const day = (iso: string, close: number) => ({ time: at(`${iso}T00:00Z`), open: close, high: close, low: close, close, volume: 0 });
  const days = [day('2026-10-29', 90), day('2026-10-30', 100), day('2026-11-02', 110), day('2026-11-03', 121)];
  expect(moveByDay(days, '2026-11-02 21:30')).toBeCloseTo(0.1); // after the close
  expect(moveByDay(days, '2026-11-02 12:00')).toBeCloseTo(0.1);
  expect(moveByDay(days, '2026-10-30 20:30')).toBeCloseTo(0.1); // over a weekend
  expect(moveByDay(days, '2026-11-03 21:30')).toBeNull();
  expect(moveByDay(days, '2026-11-02')).toBeNull();
  const moment = momentOfReport('2026-11-02 21:30');
  const hours = Array.from({ length: 30 }, (_, i) => ({ ...days[0], time: at('2026-11-02T18:00Z') + i * 3600, close: i < 3 ? 100 : i < 6 ? 95 : 92 }));
  expect(moveByHour(hours, moment)).toBeCloseTo(-0.08);
  expect(moveByHour(hours.slice(0, 10), moment)).toBeNull();
  expect(sessionOfReport('2026-07-30 20:30')).toBe('after');
});

describe('the warning before a trade', () => {
  afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); saveLook(DEFAULT_LOOK); vi.resetModules(); });
  const show = async (pair: string, now: string, answer: () => Promise<unknown>) => {
    vi.useFakeTimers({ now: Date.parse(now), toFake: ['Date'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', (url: string) => (String(url).includes('/earnings-dates/') ? answer() : Promise.reject(new Error('offline'))));
    const { NewsWarning } = await import('../components/NewsWarning');
    render(<NewsWarning pair={pair} />);
  };
  const file = (now: string) => () => Promise.resolve(new Response(JSON.stringify({ version: 1, checkedAt: at(now), companies: { AAPL: APPLE } })));

  it('says when results are likely, and stands out when they can come any day', async () => {
    await show('AAPL', '2027-01-02T12:00:00Z', file('2027-01-02T12:00Z'));
    expect((await screen.findByLabelText('Company results')).textContent).toContain('Next AAPL results likely 25 Jan to 31 Jan, usually after the market closes');
    cleanup(); vi.resetModules();
    await show('AAPL', '2027-01-26T12:00:00Z', file('2027-01-26T12:00Z'));
    expect((await screen.findByLabelText('Company results')).textContent).toContain('AAPL results can come any day now');
  });
  it('never stays silent when it cannot know', async () => {
    await show('AAPL', '2027-01-02T12:00:00Z', () => Promise.reject(new Error('offline')));
    expect(await screen.findByText(/dates of AAPL results could not be loaded/)).toBeTruthy();
    cleanup(); vi.resetModules();
    await show('AMD', '2027-01-02T12:00:00Z', file('2027-01-02T12:00Z'));
    expect(await screen.findByText(/no dates for AMD results/)).toBeTruthy();
  });
  it('is hidden when news is off, and for markets without a company', async () => {
    const asked = vi.fn(file('2027-01-02T12:00Z'));
    await show('BTC/USD', '2027-01-02T12:00:00Z', asked);
    cleanup(); vi.resetModules();
    localStorage.setItem('chart_look', JSON.stringify({ ...DEFAULT_LOOK, hasNews: false }));
    await show('AAPL', '2027-01-26T12:00:00Z', asked);
    await new Promise(done => setTimeout(done, 50));
    expect(screen.queryByLabelText('Company results')).toBeNull();
    expect(screen.getByLabelText('News')).toBeTruthy(); // big economic events stay
    expect(asked).not.toHaveBeenCalled();
  });
});
