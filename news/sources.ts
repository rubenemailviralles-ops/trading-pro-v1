import type { NewsEvent } from '../src/news/types.ts';

/** Unix seconds of a wall clock time in a city, daylight saving included. */
export const momentIn = (timeZone: string, year: number, month: number, day: number, hour: number, minute: number): number => {
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  const format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  let moment = wanted;
  for (let i = 0; i < 2; i++) { // the second round settles times next to a clock change
    const p = Object.fromEntries(format.formatToParts(moment).map(x => [x.type, Number(x.value)]));
    moment += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return moment / 1000;
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthOf = (name: string): number => {
  const index = MONTHS.indexOf(name.slice(0, 3).toLowerCase());
  if (index < 0) throw new Error(`"${name}" is not a month`);
  return index + 1;
};

/** The words of a page, with "|" wherever a tag was. */
const textOf = (html: string) => html
  .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '|')
  .replace(/&nbsp;|&#160;|\u00a0/g, ' ').replace(/&ndash;|&#8211;|–/g, '-').replace(/&amp;/g, '&').replace(/&#65279;|\ufeff/g, '')
  .replace(/\s+/g, ' ').replace(/( ?\| ?)+/g, '|');

/* The "|" after a match is only looked at, never taken, as the next match begins with it. */

/** Splits a page at headings that name a year, as each table leaves the year out of its dates. */
const byYear = (text: string, heading: RegExp): [number, string][] => {
  const found = [...text.matchAll(heading)];
  return found.map((m, i) => [Number(m[1]), text.slice(m.index + m[0].length, found[i + 1]?.index)]);
};

export interface AutomaticSource {
  id: string;
  name: string;
  currency: string;
  covers: string;
  /** The page people can check for themselves */
  url: string;
  /** What is read, when that is not the same page */
  feed?: string;
  read: (body: string) => NewsEvent[];
}

const rate = (currency: string, time: number, isAbout = false): NewsEvent => ({ time, currency, title: 'Interest rate decision', ...(isAbout ? { isAbout } : {}) });

export const readFed = (html: string): NewsEvent[] => byYear(textOf(html), /\|(20\d\d) FOMC Meetings(?=\|)/g).flatMap(([year, text]) =>
  // The October 2027 meeting is about strategy and announces no decision. Votes between meetings are not scheduled news.
  [...text.matchAll(/\|([A-Z][a-z]+)(?:\/([A-Z][a-z]+))?\|(\d+)(?:-(\d+))?(\*?)( \([^)|]*\))?(?=$|\|(Monetary Policy Strategy Meeting)?)/g)]
    .filter(m => !m[6] && !m[7])
    .map(m => rate('USD', momentIn('America/New_York', year, monthOf(m[2] ?? m[1]), Number(m[4] ?? m[3]), 14, 0))));

export const readBea = (ics: string): NewsEvent[] => ics.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1).flatMap((event): NewsEvent[] => {
  const name = /^SUMMARY:(.*)$/m.exec(event)?.[1] ?? '';
  const at = /^DTSTART[^:\n]*:(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)\d\dZ/m.exec(event);
  const title = /^(GDP|Gross Domestic Product)\b.*Estimate\)/.test(name) ? 'GDP' : /^Personal Income and Outlays/.test(name) ? 'PCE inflation' : null;
  if (!title || !at) return [];
  const [year, month, day, hour, minute] = at.slice(1).map(Number);
  return [{ time: Date.UTC(year, month - 1, day, hour, minute) / 1000, currency: 'USD', title }];
});

export const readCensus = (html: string): NewsEvent[] =>
  [...textOf(html).matchAll(/\|Advance Monthly Sales for Retail and Food Services\|([A-Z][a-z]+) (\d+), (\d{4})\|(\d+):(\d\d) (AM|PM)/g)].map(m => ({
    time: momentIn('America/New_York', Number(m[3]), monthOf(m[1]), Number(m[2]), (Number(m[4]) % 12) + (m[6] === 'PM' ? 12 : 0), Number(m[5])),
    currency: 'USD', title: 'Retail sales',
  }));

/** Only the day with a press conference has a decision. */
export const readEcb = (html: string): NewsEvent[] =>
  [...textOf(html).matchAll(/\|(\d\d)\/(\d\d)\/(\d{4})\|([^|]*)/g)]
    .filter(m => /(?<!non-)monetary policy meeting/i.test(m[4]) && /press conference/i.test(m[4]))
    .map(m => rate('EUR', momentIn('Europe/Berlin', Number(m[3]), Number(m[2]), Number(m[1]), 14, 15)));

export const readBoe = (html: string): NewsEvent[] => byYear(textOf(html), /\|(20\d\d) (?:confirmed|provisional) dates(?=\|)/g).flatMap(([year, text]) =>
  [...text.matchAll(/\|[A-Z][a-z]+day (\d+) ([A-Z][a-z]+)\|[^|]*MPC Summary/g)].map(m => rate('GBP', momentIn('Europe/London', year, monthOf(m[2]), Number(m[1]), 12, 0))));

/** The bank gives no time. Its decisions have mostly come around noon. */
export const readBoj = (html: string): NewsEvent[] => byYear(textOf(html), /\|Table : (20\d\d)(?=\|)/g).flatMap(([year, text]) =>
  [...text.matchAll(/\|([A-Z][a-z]+)\.? \d+ \([^)]*\), (?:([A-Z][a-z]+)\.? )?(\d+) \([^)]*\)/g)].map(m => rate('JPY', momentIn('Asia/Tokyo', year, monthOf(m[2] ?? m[1]), Number(m[3]), 12, 0), true)));

export const readRba = (html: string): NewsEvent[] => byYear(textOf(html), /\|Board meeting schedule (20\d\d)(?=\|)/g).flatMap(([year, text]) =>
  // The other board, which does not set rates, meets for one day
  [...text.matchAll(/\|\d+(?: [A-Z][a-z]+)?-(\d+) ([A-Z][a-z]+)(?=\||$)/g)].map(m => rate('AUD', momentIn('Australia/Sydney', year, monthOf(m[2]), Number(m[1]), 14, 30))));

export const readSnb = (html: string): NewsEvent[] =>
  [...textOf(html).matchAll(/\|(\d\d)\.(\d\d)\.(\d{4})\|(\d\d):(\d\d)\|Monetary policy assessment of [^|]*\(press release\)/g)]
    .map(m => rate('CHF', momentIn('Europe/Zurich', Number(m[3]), Number(m[2]), Number(m[1]), Number(m[4]), Number(m[5]))));

export const AUTOMATIC: AutomaticSource[] = [
  { id: 'fed', name: 'US Federal Reserve', currency: 'USD', covers: 'Interest rate decisions', url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', read: readFed },
  { id: 'bea', name: 'US Bureau of Economic Analysis', currency: 'USD', covers: 'GDP and PCE inflation', url: 'https://www.bea.gov/news/schedule', feed: 'https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics', read: readBea },
  { id: 'census', name: 'US Census Bureau', currency: 'USD', covers: 'Retail sales', url: 'https://www.census.gov/economic-indicators/calendar-listview.html', read: readCensus },
  { id: 'ecb', name: 'European Central Bank', currency: 'EUR', covers: 'Interest rate decisions', url: 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html', read: readEcb },
  { id: 'boe', name: 'Bank of England', currency: 'GBP', covers: 'Interest rate decisions', url: 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates', read: readBoe },
  { id: 'boj', name: 'Bank of Japan', currency: 'JPY', covers: 'Interest rate decisions', url: 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm', read: readBoj },
  { id: 'rba', name: 'Reserve Bank of Australia', currency: 'AUD', covers: 'Interest rate decisions', url: 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html', read: readRba },
  { id: 'snb', name: 'Swiss National Bank', currency: 'CHF', covers: 'Interest rate decisions', url: 'https://www.snb.ch/en/services-events/digital-services/event-schedule', read: readSnb },
];
