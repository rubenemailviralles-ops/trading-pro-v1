import React from 'react';
import { useNow } from '../../hooks/useNow';
import { MARKETS, marketStatus } from '../../marketClock';

export const MarketSessions: React.FC = () => {
  const now = useNow();

  return (
    <ul className="space-y-1.5" aria-label="Market sessions">
      {MARKETS.map(market => {
        const { isOpen, text } = marketStatus(now, market);
        return (
          <li key={market.city} className="flex items-center gap-2 text-xs">
            <span className={`w-1.5 h-1.5 rounded-full ${isOpen ? 'bg-purple-400' : 'bg-zinc-700'}`} />
            <span className={isOpen ? 'text-zinc-200' : 'text-zinc-500'}>{market.city}</span>
            <span className="ml-auto text-zinc-500 tabular-nums">{text}</span>
            <span className={`w-11 text-right ${isOpen ? 'text-purple-400' : 'text-zinc-500'}`}>{isOpen ? 'Open' : 'Closed'}</span>
          </li>
        );
      })}
    </ul>
  );
};
