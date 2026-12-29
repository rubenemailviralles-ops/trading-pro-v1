import React from 'react';
import { useNow } from '../../hooks/useNow';
import { describeMarkets, MARKETS, marketStatus, viewerClock } from '../../marketClock';

const DAY = 24 * 60;

/** Today from midnight to midnight on the user's clock, with each forex session and the time now. */
const SessionTimeline: React.FC<{ now: Date }> = ({ now }) => {
  const { minutes } = viewerClock(now);

  return (
    <div className="timeline" role="img" aria-label={describeMarkets(now)}>
      {[6, 12, 18].map(hour => (
        <span key={hour} className="timeline-hour" style={{ left: `${(hour / 24) * 100}%` }} />
      ))}
      {MARKETS.map(market => {
        const { isOpen, startsAt } = marketStatus(now, market);
        const endsAt = startsAt + (market.closes - market.opens) * 60;
        // A session that runs past midnight is drawn at both ends of the day
        const parts = endsAt > DAY ? [[startsAt, DAY], [0, endsAt - DAY]] : [[startsAt, endsAt]];
        const longest = parts.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
        return parts.map(part => (
          <span
            key={`${market.city}-${part[0]}`}
            className={`timeline-session ${isOpen ? 'is-open' : ''}`}
            style={{
              left: `${(part[0] / DAY) * 100}%`,
              width: `${((part[1] - part[0]) / DAY) * 100}%`,
              top: market.city === 'London' ? '50%' : 0,
            }}
          >
            {part === longest && market.city}
          </span>
        ));
      })}
      <span className="timeline-now" style={{ left: `${(minutes / DAY) * 100}%` }} />
    </div>
  );
};

/** Slim bar above every section on PCs and sideways tablets. */
export const TopBar: React.FC<{ title: string }> = ({ title }) => {
  const now = useNow();

  return (
    <header className="top-bar">
      <h2 className="text-[15px] font-semibold text-zinc-100 whitespace-nowrap">{title}</h2>
      <SessionTimeline now={now} />
      <p className="flex items-baseline gap-3 text-xs text-zinc-400 whitespace-nowrap">
        {describeMarkets(now)}
        <span className="figure text-sm font-medium text-zinc-100">{viewerClock(now).text}</span>
      </p>
    </header>
  );
};
