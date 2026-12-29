import type { NewsEvent, NewsSource } from '../src/news/types.ts';
import { momentIn } from './sources.ts';

/**
 * Dates of publishers that don't let programs read their site, copied from the pages named here. The app tells its
 * users that these are not checked again by themselves. To refresh one: open its page, correct the days, and change
 * "checkedOn" and "lastDay". Each list needs next year's days before its last day has passed.
 */
interface HandList {
  id: string;
  name: string;
  currency: string;
  covers: string;
  url: string;
  checkedOn: string;
  lastDay: string;
  timeZone: string;
  isAbout?: boolean;
  events: { title: string; at: string; days: string[] }[];
}

const LISTS: HandList[] = [
  {
    // Also in the US government's yearly list: https://www.whitehouse.gov/wp-content/uploads/2026/10/FY2027-PFEI.pdf
    id: 'bls', name: 'US Bureau of Labor Statistics', currency: 'USD', covers: 'Jobs report, CPI and PPI inflation', url: 'https://www.bls.gov/schedule/',
    checkedOn: '2026-12-29', lastDay: '2027-12-31', timeZone: 'America/New_York',
    events: [
      { title: 'Jobs report (NFP)', at: '08:30', days: ['2026-12-04', '2027-01-08', '2027-02-05', '2027-03-05', '2027-04-02', '2027-05-07', '2027-06-04', '2027-07-02', '2027-08-06', '2027-09-03', '2027-10-08', '2027-11-05', '2027-12-03'] },
      { title: 'CPI inflation', at: '08:30', days: ['2026-12-10', '2027-01-13', '2027-02-11', '2027-03-10', '2027-04-13', '2027-05-12', '2027-06-10', '2027-07-14', '2027-08-11', '2027-09-14', '2027-10-14', '2027-11-10', '2027-12-10'] },
      { title: 'PPI inflation', at: '08:30', days: ['2026-12-15', '2027-01-14', '2027-02-12', '2027-03-12', '2027-04-14', '2027-05-13', '2027-06-11', '2027-07-15', '2027-08-10', '2027-09-10', '2027-10-15', '2027-11-12', '2027-12-15'] },
    ],
  },
  {
    id: 'boc', name: 'Bank of Canada', currency: 'CAD', covers: 'Interest rate decisions',
    url: 'https://www.bankofcanada.ca/2026/07/bank-canada-publishes-2027-schedule-policy-interest-rate-announcements-other-major-publications/',
    checkedOn: '2026-12-29', lastDay: '2027-12-31', timeZone: 'America/Toronto',
    events: [{ title: 'Interest rate decision', at: '09:45', days: ['2027-01-27', '2027-03-03', '2027-04-28', '2027-06-02', '2027-07-21', '2027-09-08', '2027-10-27', '2027-12-08'] }],
  },
  {
    // The page gives days only. Announcements have come at 14:00 since 2019.
    id: 'rbnz', name: 'Reserve Bank of New Zealand', currency: 'NZD', covers: 'Interest rate decisions',
    url: 'https://www.rbnz.govt.nz/news-and-events/how-we-release-information/ocr-decision-dates-and-financial-stability-report-dates-to-feb-2028',
    checkedOn: '2026-12-29', lastDay: '2027-12-31', timeZone: 'Pacific/Auckland', isAbout: true,
    events: [{ title: 'Interest rate decision', at: '14:00', days: ['2027-02-10', '2027-03-17', '2027-05-05', '2027-06-16', '2027-08-04', '2027-09-15', '2027-10-27', '2027-12-08'] }],
  },
  {
    // The page gives days only. The statement is read out in the afternoon, usually from 15:00.
    id: 'sarb', name: 'South African Reserve Bank', currency: 'ZAR', covers: 'Interest rate decisions',
    url: 'https://www.resbank.co.za/en/home/what-we-do/monetary-policy/monetary-policy-committee',
    checkedOn: '2026-12-29', lastDay: '2027-12-31', timeZone: 'Africa/Johannesburg', isAbout: true,
    events: [{ title: 'Interest rate decision', at: '15:00', days: ['2027-01-28', '2027-03-18', '2027-05-27', '2027-07-22', '2027-09-29', '2027-11-25'] }],
  },
];

const moment = (timeZone: string, day: string, at: string) => {
  const [year, month, date] = day.split('-').map(Number);
  const [hour, minute] = at.split(':').map(Number);
  return momentIn(timeZone, year, month, date, hour, minute);
};

export const BY_HAND: NewsSource[] = LISTS.map(({ id, name, currency, covers, url, checkedOn, lastDay, timeZone, isAbout, events }) => ({
  id, name, currency, covers, url, isAutomatic: false,
  checkedAt: Date.parse(checkedOn) / 1000, until: moment(timeZone, lastDay, '12:00'),
  events: events.flatMap(({ title, at, days }) => days.map((day): NewsEvent => ({ time: moment(timeZone, day, at), currency, title, ...(isAbout ? { isAbout } : {}) })))
    .sort((a, b) => a.time - b.time),
}));
