/**
 * Lists when US companies filed their results with the SEC, and writes a file for each first letter of their tickers:
 *   node earnings/collect.ts <folder with the previous files> <folder for the new files>
 * The first run reads every company, which takes about 15 minutes. Later ones read only those that filed something since.
 * The SEC allows programs up to 10 requests a second: https://www.sec.gov/os/accessing-edgar-data
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dayOfReport, type EarningsFile, expectNext, fileOfTicker, plainTicker, type Report } from '../src/news/earnings.ts';

const DAY = 86400;
const KEEP = 3.3 * 365 * DAY;
const REQUEST_EVERY = 140; // ms, so about 7 a second
const ARCHIVES = 'https://www.sec.gov/Archives/edgar';

/** Everything that was read, by the SEC's number of each company. */
export interface State { version: 1; readUpTo: string; reports: Record<string, Report[]> }

interface Filings { form: string[]; filingDate: string[]; reportDate: string[]; acceptanceDateTime: string[]; items: string[] }
const newYorkDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Results are item 2.02 of a form 8-K. Corrections (8-K/A) are not new results. */
export const readReports = (f: Filings): Report[] => f.form.flatMap((form, i) => {
  if (form !== '8-K' || !f.items[i]?.split(',').includes('2.02')) return [];
  const accepted = f.acceptanceDateTime[i];
  const day = f.reportDate[i] || f.filingDate[i];
  // A filing can follow the announcement by some days. Then only the day is known.
  return [newYorkDay.format(new Date(accepted)) === day ? accepted.slice(0, 16).replace('T', ' ') : day];
});
export const tidy = (reports: Report[], now: number): Report[] => {
  const byDay = new Map<number, Report>();
  for (const r of reports) {
    const day = dayOfReport(r);
    if (day * DAY < now - KEEP) continue;
    const other = byDay.get(day);
    if (!other || (r.length > 10 && (other.length === 10 || r < other))) byDay.set(day, r);
  }
  return [...byDay].sort((a, b) => a[0] - b[0]).map(([, r]) => r);
};

/** The companies that filed a form 8-K, from a daily list of all filings. */
export const readFilers = (index: string) => new Set([...index.matchAll(/^8-K .*edgar\/data\/(\d+)\//gm)].map(m => m[1]));

let nextAt = 0;
const get = async (url: string): Promise<string | null> => {
  for (let attempt = 1; ; attempt++) {
    const at = Math.max(Date.now(), nextAt);
    nextAt = at + REQUEST_EVERY;
    await new Promise(done => setTimeout(done, at - Date.now()));
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'earnings-dates/1.0' }, signal: AbortSignal.timeout(60_000) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (e) {
      if (attempt === 3) throw new Error(`${url}: ${e instanceof Error ? e.message : e}`);
      await new Promise(done => setTimeout(done, attempt * 10_000));
    }
  }
};
const getJson = async (url: string) => { const text = await get(url); return text === null ? null : JSON.parse(text); };

const reportsOf = async (cik: string, now: number): Promise<Report[]> => {
  const company = await getJson(`https://data.sec.gov/submissions/CIK${cik.padStart(10, '0')}.json`);
  if (!company) return [];
  const reports = readReports(company.filings.recent);
  // Banks file so much that the first page covers only a year
  const older = (company.filings.files as { name: string; filingTo: string }[]).filter(f => Date.parse(f.filingTo) / 1000 > now - KEEP).slice(0, 3);
  if (reports.length > 0) for (const { name } of older) reports.push(...readReports(await getJson(`https://data.sec.gov/submissions/${name}`) ?? { form: [] } as unknown as Filings));
  return tidy(reports, now);
};

/** How often the real date was among the expected days, three weeks ahead, for the newest report of each company. */
export const score = (all: Report[][]) => {
  let [asked, answered, right, width, near] = [0, 0, 0, 0, 0];
  for (const reports of all) {
    if (reports.length < 9) continue;
    const real = dayOfReport(reports[reports.length - 1]);
    const expected = expectNext(reports.slice(0, -1), (real - 21) * DAY);
    asked++;
    if (!expected) continue;
    answered++;
    width += expected.to - expected.from + 1;
    if (real >= expected.from && real <= expected.to) right++;
    if (Math.abs(real - Math.floor(expected.time / DAY)) <= 3) near++;
  }
  return { asked, answered, right: right / answered, near: near / answered, days: width / answered };
};

const main = async (before: string, after: string) => {
  const now = Math.floor(Date.now() / 1000);
  let state: State = { version: 1, readUpTo: '', reports: {} };
  try { state = JSON.parse(readFileSync(join(before, 'state.json'), 'utf8')); } catch { console.log('There are no earlier files, so every company is read.'); }

  const { fields, data } = await getJson('https://www.sec.gov/files/company_tickers_exchange.json') as { fields: string[]; data: (string | number | null)[][] };
  const column = (name: string) => fields.indexOf(name);
  const tickers = new Map<string, string[]>();
  for (const row of data) {
    const [cik, ticker, exchange] = [String(row[column('cik')]), String(row[column('ticker')]), row[column('exchange')]];
    if (!exchange || exchange === 'OTC' || !/^[A-Z]+(-[A-Z])?$/.test(ticker)) continue; // leaves out preferred shares, warrants and units
    tickers.set(cik, [...(tickers.get(cik) ?? []), plainTicker(ticker)]);
  }
  if (tickers.size < 3000) throw new Error(`The SEC listed only ${tickers.size} companies`);

  const due = new Set([...tickers.keys()].filter(cik => !state.reports[cik]));
  let readUpTo = state.readUpTo;
  const date = new Date(now * 1000);
  // The quarter before as well, for the first days of a new one
  for (const back of [1, 0]) {
    const quarter = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 3 * back, 1));
    const folder = `${ARCHIVES}/daily-index/${quarter.getUTCFullYear()}/QTR${Math.floor(quarter.getUTCMonth() / 3) + 1}`;
    const list = await getJson(`${folder}/index.json`).catch(e => { if (back === 0 && date.getUTCDate() <= 5) return null; throw e; }); // a new quarter has no folder yet
    for (const { name } of (list?.directory.item ?? []) as { name: string }[]) {
      const day = /^form\.(\d{8})\.idx$/.exec(name)?.[1];
      if (!day || day <= state.readUpTo) continue;
      if (state.readUpTo) readFilers(await get(`${folder}/${name}`) ?? '').forEach(cik => { if (tickers.has(cik)) due.add(cik); });
      if (day > readUpTo) readUpTo = day;
    }
  }

  console.log(`${tickers.size} companies, ${due.size} to read`);
  let failed = 0;
  const queue = [...due];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let cik = queue.pop(); cik; cik = queue.pop()) {
      try { state.reports[cik] = await reportsOf(cik, now); } catch (e) { if (failed++ < 5) console.log(`::warning::${e instanceof Error ? e.message : e}`); }
    }
  }));
  // The days are read again next time when something is missing
  if (failed > due.size / 20 + 5) throw new Error(`${failed} of ${due.size} companies could not be read`);
  if (failed === 0 || !state.readUpTo) state.readUpTo = readUpTo;

  const files = new Map<string, EarningsFile>();
  for (const [cik, names] of tickers) for (const ticker of names) {
    const reports = state.reports[cik];
    if (!reports?.length) continue;
    const name = fileOfTicker(ticker);
    if (!files.has(name)) files.set(name, { version: 1, checkedAt: now, companies: {} });
    files.get(name)!.companies[ticker] = reports;
  }
  mkdirSync(after, { recursive: true });
  for (const [name, file] of files) writeFileSync(join(after, name), JSON.stringify(file));
  writeFileSync(join(after, 'state.json'), JSON.stringify(state));
  const { asked, answered, right, near, days } = score(Object.values(state.reports));
  console.log(`Expected days: ${asked} companies tried, ${answered} answered, ${(right * 100).toFixed(1)}% right within ${days.toFixed(1)} days on average, ${(near * 100).toFixed(1)}% at most 3 days off`);
  for (const ticker of ['AAPL', 'NVDA', 'TSLA', 'JPM', 'GME', 'ORCL']) { const list = files.get(fileOfTicker(ticker))?.companies[ticker] ?? []; console.log(ticker, list.join(', '), JSON.stringify(expectNext(list, now))); }
};

if (import.meta.main) await main(process.argv[2], process.argv[3]);
