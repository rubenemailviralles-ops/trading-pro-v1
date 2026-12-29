/**
 * Reads the publishers' calendars and writes the file that the app downloads:
 *   node news/collect.ts <previous file> <new file>
 * A calendar that can't be read keeps its earlier dates and its earlier "checkedAt", so the app can tell that they are old.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import type { NewsEvent, NewsFile, NewsSource } from '../src/news/types.ts';
import { BY_HAND } from './byHand.ts';
import { AUTOMATIC, type AutomaticSource } from './sources.ts';

const DAY = 86400;
const KEEP_PAST = 60 * DAY; // so that recent candles show what moved them
const TELL_AFTER = 3 * DAY;

/** The dates of one calendar, or an error when they can't be right. */
export const checkEvents = (events: NewsEvent[], before: NewsSource | undefined, now: number): NewsEvent[] => {
  const seen = new Set<string>();
  const kept = events.filter(e => {
    const key = `${e.time}${e.title}`;
    if (!Number.isFinite(e.time) || seen.has(key) || e.time < now - KEEP_PAST) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => a.time - b.time);
  const ahead = kept.filter(e => e.time > now).length;
  const aheadBefore = before?.events.filter(e => e.time > now).length ?? 0;
  if (ahead === 0) throw new Error('found no coming dates');
  // A page that was redesigned can still give a few dates. Losing most of them at once is not believable.
  if (ahead < aheadBefore / 2) throw new Error(`found ${ahead} coming dates, but there were ${aheadBefore}`);
  return kept;
};

export const collect = async (before: NewsFile, now: number, read: (source: AutomaticSource) => Promise<string>, say: (line: string) => void): Promise<NewsFile> => {
  const automatic = await Promise.all(AUTOMATIC.map(async (source): Promise<NewsSource | null> => {
    const old = before.sources.find(s => s.id === source.id);
    try {
      const events = checkEvents(source.read(await read(source)), old, now);
      say(`${source.id}: ${events.length} dates`);
      const { id, name, currency, covers, url } = source;
      // Nothing is known past the last date that is published
      return { id, name, currency, covers, url, isAutomatic: true, checkedAt: now, until: events[events.length - 1].time, events };
    } catch (e) {
      say(`::warning::${source.name} could not be read: ${e instanceof Error ? e.message : e}`);
      return old ?? null;
    }
  }));
  return { version: 1, sources: [...automatic.filter(s => s !== null), ...BY_HAND] };
};

const download = async ({ url, feed }: AutomaticSource): Promise<string> => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(feed ?? url, { headers: { 'User-Agent': 'news-dates/1.0' }, signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise(done => setTimeout(done, attempt * 5000));
    }
  }
};

if (import.meta.main) {
  const [previous, target] = process.argv.slice(2);
  const now = Math.floor(Date.now() / 1000);
  let before: NewsFile = { version: 1, sources: [] };
  try {
    before = JSON.parse(readFileSync(previous, 'utf8'));
  } catch {
    console.log('There is no earlier file.');
  }
  const file = await collect(before, now, download, console.log);
  writeFileSync(target, `${JSON.stringify(file)}\n`);
  // Fails the run, which tells the owner, once a calendar has been out of reach for days or a list by hand runs out
  const late = [
    ...AUTOMATIC.filter(({ id }) => !file.sources.some(s => s.id === id && now - s.checkedAt < TELL_AFTER)).map(s => `${s.name} has not been read for days. Its page may have changed: see news/sources.ts`),
    ...file.sources.filter(s => !s.isAutomatic && s.until - now < 14 * DAY).map(s => `${s.name} needs new dates in news/byHand.ts`),
  ];
  late.forEach(line => console.log(`::error::${line}`));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `late=${late.length > 0}\n`);
}
