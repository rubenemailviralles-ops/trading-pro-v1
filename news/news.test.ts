import { describe, expect, it } from 'vitest';
import { momentIn, readBea, readBoe, readBoj, readCensus, readEcb, readFed, readRba, readSnb } from './sources';
import { checkEvents, collect } from './collect';
import { BY_HAND } from './byHand';
import type { NewsEvent, NewsFile } from '../src/news/types';

const iso = (events: NewsEvent[]) => events.map(e => new Date(e.time * 1000).toISOString().slice(0, 16));

describe('reading the calendars', () => {
  it('follows daylight saving in each city', () => {
    expect(momentIn('America/New_York', 2027, 1, 27, 14, 0)).toBe(Date.UTC(2027, 0, 27, 19) / 1000);
    expect(momentIn('America/New_York', 2027, 3, 17, 14, 0)).toBe(Date.UTC(2027, 2, 17, 18) / 1000);
    expect(momentIn('Pacific/Auckland', 2027, 2, 10, 14, 0)).toBe(Date.UTC(2027, 1, 10, 1) / 1000);
  });

  it('reads the Fed, without the strategy meeting or votes between meetings', () => {
    const row = (month: string, date: string, note = '') => `<div class="fomc-meeting__month"><strong>${month}</strong></div>\n<div class="fomc-meeting__date">${date}</div><div> </div><div>${note && `<p>${note}</p>`}</div>`;
    expect(iso(readFed(`<h4><a>2027 FOMC Meetings</a></h4>${row('January', '26-27')}${row('March', '16-17*')}${row('October', '26-27', 'Monetary Policy Strategy Meeting')}${row('November', '16-17*')}
      <h4><a>2024 FOMC Meetings</a></h4>${row('Apr/May', '30-1')}${row('August', '22 (notation vote)')}`)))
      .toEqual(['2027-01-27T19:00', '2027-03-17T18:00', '2027-11-17T19:00', '2024-05-01T18:00']);
  });

  it('reads GDP and PCE, but no regional figures', () => {
    const event = (name: string, start: string) => `BEGIN:VEVENT\r\nSUMMARY:${name}\r\nDTSTART${start}\r\nEND:VEVENT\r\n`;
    const events = readBea(`BEGIN:VCALENDAR\r\n${event('GDP (Third Estimate)\\, Industries\\, State GDP\\\r\n , and State Personal Income\\, 1st Quarter 2027', ':20270625T123000Z')}${event('Gross Domestic Product\\, 4th Quarter and Year 2024 (Advance Estima\r\n te)', ';VALUE=DATE-TIME:20250130T133000Z')}${event('Personal Income and Outlays\\, May 2027', ':20270625T123000Z')}${event('GDP by County and Personal Income by County\\, 2026', ':20271201T133000Z')}`);
    expect(events.map(e => e.title)).toEqual(['GDP', 'GDP', 'PCE inflation']);
    expect(iso(events)).toEqual(['2027-06-25T12:30', '2025-01-30T13:30', '2027-06-25T12:30']);
  });

  it('reads US retail sales', () => {
    const row = (name: string, day: string) => `<tr><td><a href="/x">${name}</a></td>\n<td>${day}</td><td>8:30 AM</td><td>December 2026</td></tr>`;
    expect(iso(readCensus(row('Advance Monthly Sales for Retail and Food Services', 'January 15, 2027') + row('New Residential Construction', 'January 20, 2027')))).toEqual(['2027-01-15T13:30']);
  });

  it('reads the ECB, only on days with a decision', () => {
    const row = (day: string, text: string) => `<dt>\n${day}\n</dt>\n<dd>\nGoverning Council of the ECB: ${text}<br>\n</dd>`;
    expect(iso(readEcb(row('03/02/2027', 'monetary policy meeting in Frankfurt (Day 1)') + row('04/02/2027', 'monetary policy meeting in Frankfurt (Day 2), followed by press conference') + row('24/02/2027', 'non-monetary policy meeting (virtual)')))).toEqual(['2027-02-04T13:15']);
  });

  it('reads the Bank of England, first row included', () => {
    const row = (day: string) => `<tr><td>${day}&nbsp;</td><td><span><a>MPC Summary and minutes</a></span></td></tr>`;
    expect(iso(readBoe(`<h2>2027 confirmed dates</h2><table>${row('Thursday&nbsp;4 February')}${row('Thursday 17 June')}</table><h2>2028 provisional dates</h2><table>${row('Thursday 3 February')}</table>`)))
      .toEqual(['2027-02-04T12:00', '2027-06-17T11:00', '2028-02-03T12:00']);
  });

  it('reads the Bank of Japan, and says that the time is not fixed', () => {
    const events = readBoj('<caption>Table : 2027</caption><tr><td>Jan. 21 (Thurs.), 22 (Fri.)</td><td>Jan. 22 (Fri.)</td><td>Feb. 1 (Mon.)</td></tr><tr><td>July 31\n(Thurs.), Aug. 1 (Fri.)</td><td>-</td></tr>');
    expect(iso(events)).toEqual(['2027-01-22T03:00', '2027-08-01T03:00']);
    expect(events.every(e => e.isAbout)).toBe(true);
  });

  it('reads the Reserve Bank of Australia, last row included', () => {
    const table = (year: number, rows: string) => `<table><caption>\n Board meeting schedule ${year}\n</caption>${rows}</table>`;
    const row = (dates: string, other: string) => `<tr><th>Month</th><td>${dates}</td><td>${other}</td></tr>`;
    expect(iso(readRba(table(2027, row('8&ndash;9 February', '24 February') + row('13&ndash;14 December', '')) + table(2028, row('31 July&ndash;1 August', '30 August')))))
      .toEqual(['2027-02-09T03:30', '2027-12-14T03:30', '2028-08-01T04:30']);
  });

  it('reads the Swiss National Bank once per decision', () => {
    const row = (time: string, what: string) => `<span>18.03.2027</span>\n<span>${time}</span><div><h3>Monetary policy assessment of 18 March 2027 (${what})</h3><span>&#65279;<svg></svg></span></div>`;
    expect(iso(readSnb(row('09:30', 'press release') + row('10:00', 'introductory remarks, news conference')))).toEqual(['2027-03-18T08:30']);
  });

  it('has usable dates in the lists made by hand', () => {
    BY_HAND.forEach(({ events, until }) => {
      events.forEach(e => expect([0, 6]).not.toContain(new Date(e.time * 1000).getUTCDay()));
      expect(until).toBeGreaterThan(events[events.length - 1].time);
    });
  });
});

describe('keeping the file safe', () => {
  const now = Date.UTC(2027, 0, 1) / 1000;
  const event = (day: number): NewsEvent => ({ time: now + day * 86400, title: 'Interest rate decision', currency: 'USD' });
  const before: NewsFile = { version: 1, sources: [{ id: 'fed', name: 'Fed', currency: 'USD', covers: 'x', url: 'https://x', isAutomatic: true, checkedAt: now - 500_000, until: event(200).time, events: [10, 50, 100, 200].map(event) }] };

  it('refuses a page that lost most of its dates', () => {
    expect(() => checkEvents([event(10)], before.sources[0], now)).toThrow('found 1 coming dates, but there were 4');
    expect(() => checkEvents([event(-3)], undefined, now)).toThrow('no coming dates');
    expect(checkEvents([event(50), event(10), event(10), event(-90)], before.sources[0], now).map(e => e.time)).toEqual([event(10).time, event(50).time]);
  });

  it('keeps the old dates, with their old age, when a page cannot be read', async () => {
    const lines: string[] = [];
    const file = await collect(before, now, async () => { throw new Error('HTTP 403'); }, line => lines.push(line));
    expect(file.sources[0]).toEqual(before.sources[0]);
    expect(file.sources.slice(1).map(s => s.id)).toEqual(BY_HAND.map(s => s.id));
    expect(lines[0]).toContain('HTTP 403');
  });
});
