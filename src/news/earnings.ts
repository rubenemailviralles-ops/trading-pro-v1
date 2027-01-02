import { momentIn } from './momentIn.ts';

/**
 * When companies publish their results. US companies file them with the SEC at once, so the past dates are exact.
 * Coming dates are worked out from them, as most companies keep to the same weeks every year.
 */

/** A past report: "2026-10-29 20:30" in UTC, or only the day in New York when the filing came on a later one. */
export type Report = string;
export type Session = 'before' | 'during' | 'after';

export interface EarningsFile {
  version: 1;
  /** When the filings were last read, in unix seconds */
  checkedAt: number;
  /** Oldest first, by ticker */
  companies: Record<string, Report[]>;
}

export interface Expected {
  /** Unix seconds of the likeliest moment */
  time: number;
  /** The days it has come on in earlier years, as days since 1970. A Monday stays a Monday. */
  from: number;
  to: number;
  /** The usual part of the day, when there is one */
  session: Session | null;
}

const DAY = 86400;
const YEAR = 364; // whole weeks, so that the day of the week stays the same
const QUARTER = 91;
export const NEW_YORK = 'America/New_York';
const clock = new Intl.DateTimeFormat('en-US', { timeZone: NEW_YORK, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });

interface Past {
  /** Days since 1970, in New York */
  day: number;
  /** Minutes after midnight in New York */
  minute: number | null;
}
const read = (report: Report): Past => {
  if (report.length === 10) return { day: Date.parse(report) / 1000 / DAY, minute: null };
  const p = Object.fromEntries(clock.formatToParts(Date.parse(`${report.replace(' ', 'T')}Z`)).map(x => [x.type, Number(x.value)]));
  return { day: Date.UTC(p.year, p.month - 1, p.day) / 1000 / DAY, minute: p.hour * 60 + p.minute };
};
export const dayOfReport = (report: Report) => read(report).day;

const sessionOf = (minute: number): Session => (minute < 570 ? 'before' : minute < 960 ? 'during' : 'after');
const atClock = (day: number, minute: number) => {
  const d = new Date(day * DAY * 1000);
  return momentIn(NEW_YORK, d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), Math.floor(minute / 60), minute % 60);
};
export const sessionOfReport = (report: Report): Session | null => { const { minute } = read(report); return minute === null ? null : sessionOf(minute); };
/** Without a known time, the close of that day. */
export const momentOfReport = (report: Report): number => (report.length === 10 ? atClock(read(report).day, 960) : Date.parse(`${report.replace(' ', 'T')}Z`) / 1000);

const PAD = 3; // wide enough for about 4 in 5 companies, which earnings/collect.ts measures
/** When the next results are likely, or null when the past says too little. */
export const expectNext = (reports: Report[], now: number): Expected | null => {
  const past = reports.map(read).filter(p => p.day <= now / DAY).sort((a, b) => a.day - b.day);
  if (past.length < 2) return null;
  const today = Math.floor(now / DAY);
  const near = (day: number, reach: number) => past.reduce<number | null>((best, p) => (Math.abs(p.day - day) <= reach && (best === null || Math.abs(p.day - day) < Math.abs(best - day)) ? p.day : best), null);
  const last = past[past.length - 1].day;
  const isOpen = (day: number) => day > today - 10 && last < day - 14;
  const slots = past.map(p => p.day + YEAR).filter(isOpen);
  let days: number[];
  // A company with less than a year behind it has no earlier year for its next quarter
  if (slots.length > 0 && last - past[0].day >= 250) {
    // A warning some weeks before the results is filed the same way. The one that came every year is the real one.
    const close = slots.filter(day => day - slots[0] <= 35);
    const likely = close.filter(day => near(day - 2 * YEAR, 10) !== null);
    const slot = (likely.length > 0 ? likely : close).pop()!;
    days = [slot, ...[2, 3].flatMap(years => { const found = near(slot - years * YEAR, 21); return found === null ? [] : [found + years * YEAR]; })];
    if (days.length === 1) days.push(slot - 5, slot + 5);
  } else {
    if (today - past[0].day > YEAR || !isOpen(last + QUARTER)) return null; // it stopped reporting this way
    days = [last + QUARTER, last + QUARTER - 12, last + QUARTER + 12];
  }
  const [from, to] = [Math.min(...days) - PAD, Math.max(...days) + PAD];
  if (today > to + 7) return null;
  const minutes = past.slice(-5).flatMap(p => (p.minute === null ? [] : [p.minute]));
  const sessions = minutes.map(sessionOf);
  const session = (['before', 'after', 'during'] as const).find(s => sessions.filter(x => x === s).length > past.slice(-5).length / 2) ?? null;
  const usual = session && minutes.filter(m => sessionOf(m) === session).sort((a, b) => a - b);
  // Results come on working days
  let day = Math.max(days[0], Math.min(today, to));
  while ([0, 6].includes(new Date(day * DAY * 1000).getUTCDay())) day++;
  return { time: atClock(day, usual ? usual[Math.floor(usual.length / 2)] : 960), from, to, session };
};

export const plainTicker = (ticker: string) => ticker.toUpperCase().replace(/[^A-Z0-9]+/g, '.');
/** The name of the file that has a company. */
export const fileOfTicker = (ticker: string) => `${/^[A-Z]/.test(ticker) ? ticker[0] : 'other'}.json`;

export const parseEarnings = (value: any): EarningsFile | null =>
  value?.version === 1 && Number.isFinite(value.checkedAt) && value.companies && typeof value.companies === 'object'
  && Object.values(value.companies).every(list => Array.isArray(list) && list.every(r => typeof r === 'string' && /^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(r))) ? value : null;
