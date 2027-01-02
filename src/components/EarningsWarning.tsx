import React, { useMemo, useState } from 'react';
import { CalendarClock, TriangleAlert } from 'lucide-react';
import { expectNext, momentOfReport, NEW_YORK, type Session, sessionOfReport } from '../news/earnings';
import { usualMove, useEarningsMoves } from '../news/earningsMoves';
import { daysText, waitText } from '../news/news';
import { type Known, useEarnings } from '../news/useEarnings';
import { marketOf } from '../replay/live';
import { zonedText } from '../replay/timezone';
import { ReplayDialog } from './replay/IndicatorPicker';

const DAY = 86400;
const SOON_DAYS = 30; // from here on it is worth looking up how far the price usually jumps
const OLD_AFTER = 10 * DAY;
const SESSIONS: Record<Session, string> = { before: 'before the market opens', during: 'while the market is open', after: 'after the market closes' };
const percent = (part: number) => `${(Math.abs(part) * 100).toFixed(1)}%`;
const source = (ticker: string) => `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(ticker.replace('.', '-'))}&type=8-K`;

const Results: React.FC<{ pair: string; known: Known; now: number; className: string }> = ({ pair, known, now, className }) => {
  const [isOpen, setIsOpen] = useState(false);
  const today = Math.floor(now / DAY);
  const market = marketOf(pair);
  const name = market?.pair ?? pair;
  const { reports } = known;
  const next = useMemo(() => expectNext(reports, now), [reports, today]);
  const last = reports[reports.length - 1];
  const justOut = last !== undefined && last.length > 10 && now - momentOfReport(last) < DAY ? momentOfReport(last) : null;
  const isClose = next !== null && today >= next.from - 1;
  const moves = useEarningsMoves(market, reports, isOpen || (next !== null && next.from - today <= SOON_DAYS));
  const usual = moves && moves.size >= 2 ? `After its last ${moves.size} results, ${name} moved ${percent(usualMove(moves))} on average within a day.` : null;
  const when = next && `${daysText(next)}${next.session ? `, usually ${SESSIONS[next.session]}` : ''}`;
  return (
    <section aria-label="Company results" className={`news-warning ${isClose || justOut ? 'is-close' : ''} ${className}`}>
      {justOut !== null && (
        <div role="status" className="news-close">
          <TriangleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <div><strong>{name} published results {waitText(justOut - now)}</strong><span>Prices can jump past your stop.</span></div>
        </div>
      )}
      {isClose ? (
        <div role="status" className="news-close">
          <TriangleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <div>
            <strong>{name} results can come any day now</strong>
            <span>Likely {when}. Prices can jump past your stop.</span>
          </div>
        </div>
      ) : next ? <p className="news-line"><span>Next {name} results</span> <span>likely {when}</span></p>
        : <p className="news-line">There is no likely date for the next {name} results. Check the company’s own site before you trade.</p>}
      {usual && <p className="news-line">{usual}</p>}
      <button type="button" onClick={() => setIsOpen(true)} className="news-open"><CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />Earlier results</button>
      {isOpen && (
        <ReplayDialog title={`${name} results`} onClose={() => setIsOpen(false)} className="sm:max-w-lg">
          <div className="overflow-y-auto overscroll-contain p-5 space-y-5">
            {next && <p className="text-[13px] text-zinc-200">The next results are likely {when}.</p>}
            {usual && <p className="text-[13px] text-zinc-200">{usual}</p>}
            {reports.length > 0 && (
              <table className="news-list">
                <caption>Days in New York, and how far the price moved within a day</caption>
                <tbody>
                  {reports.slice(-8).reverse().map(r => {
                    const session = sessionOfReport(r);
                    const move = moves?.get(r);
                    return (
                      <tr key={r}>
                        <th scope="row">{zonedText(momentOfReport(r), NEW_YORK, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</th>
                        <td>{session ? SESSIONS[session] : ''}</td>
                        <td className="tabular-nums">{move === undefined ? '' : `${move < 0 ? '−' : '+'}${percent(move)}`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <section className="space-y-2 text-xs text-zinc-400">
              <h4 className="text-xs font-semibold text-zinc-300">Where the dates come from</h4>
              <p><a href={source(known.ticker)} target="_blank" rel="noreferrer" className="underline underline-offset-2 text-zinc-200">Filings with the SEC</a>, last checked {zonedText(known.checkedAt, 'UTC', { day: 'numeric', month: 'short', year: 'numeric' })}. They show when earlier results came out.</p>
              <p>The next date is worked out from earlier years. It is not confirmed by the company, so check its own site before you hold a trade over it.</p>
            </section>
          </div>
        </ReplayDialog>
      )}
      {now - known.checkedAt > OLD_AFTER && <p className="news-line is-gap">The dates of company results are old. Check the company’s own site before you trade.</p>}
    </section>
  );
};

/** When a company publishes its results, for just before a trade. Hidden together with the news on the charts. */
export const EarningsWarning: React.FC<{ pair: string; now: number; className?: string }> = ({ pair, now, className = '' }) => {
  const known = useEarnings([pair])(pair);
  const name = marketOf(pair)?.pair ?? pair;
  if (known === 'loading') return null;
  if (known === 'failed') return <p className={`news-line is-gap ${className}`}>The dates of {name} results could not be loaded. Check the company’s own site before you trade.</p>;
  if (known.reports.length === 0) return <p className={`news-line ${className}`}>There are no dates for {name} results. Check the company’s own site before you trade.</p>;
  return <Results key={pair} pair={pair} known={known} now={now} className={className} />;
};
