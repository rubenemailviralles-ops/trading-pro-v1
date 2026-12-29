import React from 'react';

export interface ResultBar {
  id: string;
  outcome: 'win' | 'loss' | 'breakeven';
  r: number;
  title: string;
}

interface ResultBarsProps {
  id?: string;
  bars: ResultBar[];
  /** Keeps room for this many trades, so a short history does not stretch */
  slots?: number;
  className?: string;
}

/** One bar per trade: wins rise from the middle line and losses fall, as far as their R. */
export const ResultBars: React.FC<ResultBarsProps> = ({ id, bars, slots = bars.length, className = '' }) => {
  const largest = Math.max(1, ...bars.map(b => Math.abs(b.r)));
  return (
    <div id={id} className={`result-bars ${className}`} style={{ gridTemplateColumns: `repeat(${Math.max(slots, bars.length)}, minmax(0, 1fr))` }}>
      {bars.map(({ id: key, outcome, r, title }) => (
        <span key={key} title={title} className={`is-${outcome}`}>
          <i style={{ height: outcome === 'breakeven' ? 2 : `${Math.max(8, (Math.abs(r) / largest) * 50)}%` }} />
        </span>
      ))}
    </div>
  );
};
