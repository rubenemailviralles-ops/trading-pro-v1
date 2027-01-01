import React, { useMemo } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useNow } from '../hooks/useNow';
import { ENOUGH, findSimilar, SimilarTrades } from '../similarTrades';
import type { LiveTrade } from '../types';
import { ResultBars } from './ResultBars';
import { signedR, toneOf } from './shell/Today';

type Direction = LiveTrade['direction'];
const OUTCOMES = { won: 'win', lost: 'loss', breakeven: 'breakeven', active: 'breakeven' } as const;

const Sentence: React.FC<{ pair: string; direction: Direction; found: SimilarTrades }> = ({ pair, direction, found }) => {
  const count = found.trades.length;
  const side = direction === 'long' ? 'buy' : 'sell';
  if (count === 0) return <p>You have no closed {pair} {side}s yet.</p>;
  return (
    <p>
      Your last {count === 1 ? '' : `${count} `}{pair} {side}{count === 1 ? '' : 's'} {found.session ? `in the ${found.session} session` : 'at any time of day'}:{' '}
      <b className="tabular-nums text-zinc-100">{Math.round(found.winRate)}% won</b>
      {found.knownR > 0 && <>, <b className={`tabular-nums ${toneOf(found.totalR)}`}>{signedR(found.totalR)}</b></>}.
      {found.knownR > 0 && found.knownR < count && ` ${count - found.knownR} of them had no stop, so ${count - found.knownR === 1 ? 'its' : 'their'} R is not counted.`}
      {count < ENOUGH && ' Too few to say much.'}
    </p>
  );
};

interface SimilarTradesCheckProps {
  trades: LiveTrade[];
  pair: string;
  /** Null while the user has not chosen one, which shows both */
  direction: Direction | null;
  /** When the trade opens, as HH:MM in UTC. Now when it is left out. */
  time?: string;
  className?: string;
}

/** How the user's own trades like this one went, for just before a trade. It informs and never stops one. */
export const SimilarTradesCheck: React.FC<SimilarTradesCheckProps> = ({ trades, pair, direction, time, className = '' }) => {
  const hour = useNow().toISOString().slice(0, 2);
  const at = time ?? `${hour}:00`;
  const sides = useMemo(
    () => (direction ? [direction] : ['long', 'short'] as const).map(side => ({ side, found: findSimilar(trades, pair, side, at) })),
    [trades, pair, direction, at],
  );
  const name = pair.trim();
  if (name === '') return null;
  const only = direction ? sides[0].found : null;
  const isLosing = only?.isLosing ?? false;
  return (
    <section aria-label="Your trades like this one" className={`news-warning similar-trades ${isLosing ? 'is-close' : ''} ${className}`}>
      {isLosing && (
        <div role="status" className="news-close">
          <TriangleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <div><strong>Trades like this have lost you money</strong></div>
        </div>
      )}
      {!direction && sides.every(s => s.found.trades.length === 0)
        ? <p>You have no closed {name} trades yet, so there is nothing to compare with.</p>
        : sides.map(({ side, found }) => <Sentence key={side} pair={name} direction={side} found={found} />)}
      {only && only.knownR >= 2 && (
        <ResultBars
          className="h-8" slots={10}
          bars={only.trades.filter(t => t.rMultiple !== undefined).map(t => ({ id: t.id, outcome: OUTCOMES[t.status], r: t.rMultiple!, title: `${t.date}: ${signedR(t.rMultiple!)}` }))}
        />
      )}
      {only?.mistake && <p>Most common mistake: {only.mistake.label}, {only.mistake.count} times.</p>}
    </section>
  );
};
