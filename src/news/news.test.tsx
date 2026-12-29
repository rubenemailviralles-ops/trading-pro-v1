// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NewsWarning } from '../components/NewsWarning';
import { placeNews } from '../components/replay/newsMarks';
import bundled from './bundled-news.json';
import { MARKETS } from '../replay/markets';
import { currenciesOf, newest, parseNews, viewNews } from './news';
import type { NewsEvent, NewsFile } from './types';

const at = (iso: string) => Date.parse(iso) / 1000;
const file = parseNews(bundled)!;

describe('which news matters', () => {
  it('knows the currencies of a pair, however it is written', () => {
    expect(currenciesOf('EUR/USD')).toEqual(['EUR', 'USD']);
    expect(currenciesOf('gbpjpy.r')).toEqual(['GBP', 'JPY']);
    expect(['BTC/USD', 'XAUUSD', 'US30', 'NAS100', 'DOGEUSDT'].map(currenciesOf)).toEqual([['USD'], ['USD'], ['USD'], ['USD'], ['USD']]);
    expect(currenciesOf('GER40')).toEqual(['EUR']);
    expect(currenciesOf('RIVN')).toEqual([]);
    expect([currenciesOf('TSLA'), currenciesOf('AAPL.US'), currenciesOf('USO')]).toEqual([['USD'], ['USD'], ['USD']]);
    expect([currenciesOf('EWU'), currenciesOf('USD/MXN')]).toEqual([['USD', 'GBP'], ['USD', 'MXN']]);
    MARKETS.forEach(({ pair }) => expect(currenciesOf(pair), pair).not.toEqual([]));
  });

  it('has dates for every currency that the app can chart', () => {
    ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD', 'ZAR'].forEach(currency => expect(viewNews(file, [currency], at('2027-01-10T00:00Z')).gaps.filter(g => !g.text.includes('last checked'))).toEqual([]));
  });

  it('says so when dates are old, run out or are missing', () => {
    expect(viewNews(file, ['EUR'], at('2026-12-31T00:00Z')).gaps).toEqual([]);
    expect(viewNews(file, ['EUR'], at('2027-01-20T00:00Z')).gaps[0].text).toMatch('European Central Bank dates were last checked on 29 Dec 2026');
    expect(viewNews(file, ['CAD'], at('2028-01-05T00:00Z')).gaps[0].text).toMatch('Bank of Canada dates are only known up to 31 Dec 2027');
    expect(viewNews(file, currenciesOf('USD/MXN'), at('2026-12-31T00:00Z')).gaps).toEqual([{ currency: 'MXN', text: 'No news dates for MXN' }]);
    expect(viewNews(file, ['SEK'], at('2027-01-05T00:00Z')).gaps[0].text).toBe('No news dates for SEK');
  });

  it('refuses a damaged file, and keeps the newest copy of each calendar', () => {
    expect(parseNews({ version: 1, sources: [{ ...file.sources[0], events: [{ time: 'soon' }] }] })).toBeNull();
    expect(parseNews(null)).toBeNull();
    const fresh: NewsFile = { version: 1, sources: [{ ...file.sources[0], checkedAt: file.sources[0].checkedAt + 1, events: [] }] };
    expect(newest(file, fresh).sources[0].events).toEqual([]);
    expect(newest(fresh, file).sources).toHaveLength(file.sources.length);
  });
});

describe('placing news on the chart', () => {
  const event = (time: number): NewsEvent => ({ time, title: 'GDP', currency: 'USD' });
  const candles = (times: number[]) => times.map(time => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 0 }));
  it('finds the candle, groups events and reaches ahead', () => {
    const start = at('2027-01-06T00:00Z');
    const marks = placeNews([event(start - 1), event(start + 1000), event(start + 1700), event(start + 900 * 6)], candles([0, 1, 2].map(i => start + i * 900)), 900);
    expect(marks.map(m => [m.index, m.events.length])).toEqual([[1, 2], [6, 1]]);
  });
  it('leaves out the weekend for markets that rest', () => {
    const hours = Array.from({ length: 24 * 14 }, (_, i) => at('2027-01-02T00:00Z') + i * 3600).filter(t => {
      const d = new Date(t * 1000);
      return !(d.getUTCDay() === 6 || (d.getUTCDay() === 5 && d.getUTCHours() >= 22) || (d.getUTCDay() === 0 && d.getUTCHours() < 22));
    }); // ends on Friday 15 January at 21:00
    expect(placeNews([event(at('2027-01-17T23:30Z'))], candles(hours), 3600)[0].index).toBe(hours.length + 1);
  });
});

describe('the warning before a trade', () => {
  afterEach(() => { cleanup(); vi.useRealTimers(); });
  const show = (pair: string, now: string) => {
    vi.useFakeTimers({ now: Date.parse(now) });
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<NewsWarning pair={pair} />);
    return screen.queryByLabelText('News')?.textContent ?? document.body.textContent;
  };
  it('stands out within the hour, and stays a while after', () => {
    expect(show('BTC/USD', '2027-01-08T13:18:00Z')).toContain('US jobs report (NFP) in 12 min');
    cleanup();
    expect(show('BTC/USD', '2027-01-08T13:35:00Z')).toContain('US jobs report (NFP) 5 min ago');
  });
  it('never claims quiet when it cannot know', () => {
    expect(show('EUR/USD', '2026-12-30T10:00:00Z')).toContain('No listed EUR or USD news in the next 24 hours');
    cleanup();
    const old = show('EUR/USD', '2027-01-18T10:00:00Z');
    expect(old).toContain('Some EUR and USD news dates are old or missing');
    expect(old).not.toContain('No listed');
    cleanup();
    expect(show('RIVN', '2026-12-30T10:00:00Z')).toContain('There are no news dates for RIVN');
    cleanup();
    expect(show('TSLA', '2026-12-30T10:00:00Z')).toContain('Company results are not listed here');
  });
});
