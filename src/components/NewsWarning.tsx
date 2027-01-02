import React, { useMemo, useState } from 'react';
import { CalendarClock, TriangleAlert } from 'lucide-react';
import { useNow } from '../hooks/useNow';
import { currenciesOf, eventsFor, isShare, nameOf, problemOf, SOON, viewNews, waitText } from '../news/news';
import { NewsEvent } from '../news/types';
import { useNews } from '../news/useNews';
import { useChartLook } from '../replay/chartLook';
import { EarningsWarning } from './EarningsWarning';
import { offsetText, zonedText } from '../replay/timezone';
import { ReplayDialog } from './replay/IndicatorPicker';
import { localeOr } from '../i18n';

const LIST_DAYS = 45;

/** When it comes out, on the clock of the charts. */
export const clockOf = ({ time, isAbout }: NewsEvent, timezone: string) => `${isAbout ? 'around ' : ''}${zonedText(time, timezone, { hour: '2-digit', minute: '2-digit' })}`;

const NewsDialog: React.FC<{ currencies: string[]; timezone: string; now: number; onClose: () => void }> = ({ currencies, timezone, now, onClose }) => {
  const news = useNews();
  const events = eventsFor(news, currencies).filter(e => e.time > now && e.time < now + LIST_DAYS * 86400);
  const sources = news.sources.filter(s => currencies.includes(s.currency));
  const dayOf = (moment: number) => zonedText(moment, timezone, { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <ReplayDialog title={`News for ${new Intl.ListFormat(localeOr('en-GB')).format(currencies)}`} onClose={onClose} className="sm:max-w-lg">
      <div className="overflow-y-auto overscroll-contain p-5 space-y-5">
        <table className="news-list">
          <caption>Next {LIST_DAYS} days, times in {offsetText(timezone, now)}</caption>
          <tbody>
            {events.map((e, i) => (
              <tr key={`${e.time}${e.currency}${e.title}`}>
                <th scope="row">{i > 0 && dayOf(events[i - 1].time) === dayOf(e.time) ? <span className="sr-only">{dayOf(e.time)}</span> : dayOf(e.time)}</th>
                <td className="tabular-nums">{clockOf(e, timezone)}</td>
                <td>{nameOf(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {events.length === 0 && <p className="text-[13px] text-zinc-400">No dates are listed in this time.</p>}
        <section className="space-y-2">
          <h4 className="text-xs font-semibold text-zinc-300">Where the dates come from</h4>
          <ul className="space-y-2 text-xs text-zinc-400">
            {sources.map(s => {
              const problem = problemOf(s, now);
              const day = zonedText(s.checkedAt, s.isAutomatic ? timezone : 'UTC', { day: 'numeric', month: 'short', year: 'numeric' });
              return (
                <li key={s.id}>
                  <a href={s.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 text-zinc-200">{s.name}</a>: {s.covers}.{' '}
                  {problem ? <span className="text-amber-400">{problem}.</span> : s.isAutomatic ? `Checked ${day}.` : `Copied on ${day}. Later changes don’t show here.`}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-zinc-500">Only these events are listed. Speeches, surprise announcements and other news can move prices too.</p>
        </section>
      </div>
    </ReplayDialog>
  );
};

/** What big news is close for a market, for just before a trade. It informs and never stops one. */
export const NewsWarning: React.FC<{ pair: string; className?: string }> = ({ pair, className = '' }) => {
  const news = useNews();
  const { timezone, hasNews } = useChartLook();
  const now = Math.floor(useNow().getTime() / 1000);
  const currencies = useMemo(() => currenciesOf(pair), [pair]);
  const [isOpen, setIsOpen] = useState(false);
  if (pair.trim() === '') return null;
  if (currencies.length === 0) return <p className={`news-line ${className}`}>There are no news dates for {pair.trim()}. Check a news calendar before you trade.</p>;

  const { events, gaps } = viewNews(news, currencies, now);
  const close = events.filter(e => e.time - now <= SOON);
  const later = events.filter(e => e.time - now > SOON);
  const when = (e: NewsEvent) => (e.isAbout ? clockOf(e, timezone) : waitText(e.time - now));
  return (
    <>
    {hasNews && isShare(pair) && <EarningsWarning pair={pair} now={now} className={className} />}
    <section aria-label="News" className={`news-warning ${close.length > 0 ? 'is-close' : ''} ${className}`}>
      {close.length > 0 && (
        <div role="status" className="news-close">
          <TriangleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <div>
            {close.map(e => <strong key={`${e.currency}${e.title}`}>{nameOf(e)} {when(e)}</strong>)}
            <span>Prices can jump past your stop.</span>
          </div>
        </div>
      )}
      {later.slice(0, 3).map(e => <p key={`${e.time}${e.currency}${e.title}`} className="news-line"><span>{nameOf(e)}</span> <span className="tabular-nums">{waitText(e.time - now)}, {clockOf(e, timezone)}</span></p>)}
      {gaps.length > 0 && (
        <p className="news-line is-gap">
          {gaps.length === 1 ? gaps[0].text : `Some ${[...new Set(gaps.map(g => g.currency))].join(' and ')} news dates are old or missing`}. Check a news calendar before you trade.
        </p>
      )}
      {events.length === 0 && gaps.length === 0 && <p className="news-line">No listed {currencies.join(' or ')} news in the next 24 hours.</p>}
      <button type="button" onClick={() => setIsOpen(true)} className="news-open"><CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />Coming news</button>
      {isOpen && <NewsDialog currencies={currencies} timezone={timezone} now={now} onClose={() => setIsOpen(false)} />}
    </section>
    </>
  );
};
