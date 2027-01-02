import React, { useMemo } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useNow } from '../hooks/useNow';
import { ENOUGH, findSimilar, SimilarTrades } from '../similarTrades';
import type { LiveTrade } from '../types';
import { ResultBars } from './ResultBars';
import { signedR, toneOf } from './shell/Today';

type Direction = LiveTrade['direction'];
const OUTCOMES = { won: 'win', lost: 'loss', breakeven: 'breakeven', active: 'breakeven' } as const;

/** Whole sentences, so that each can be translated. */
const openingOf = (pair: string, isBuy: boolean, { session, trades: { length: count } }: SimilarTrades) => {
  if (count === 1) {
    if (session) return isBuy ? `Your last ${pair} buy trade in the ${session} session:` : `Your last ${pair} sell trade in the ${session} session:`;
    return isBuy ? `Your last ${pair} buy trade at any time of day:` : `Your last ${pair} sell trade at any time of day:`;
  }
  if (session) return isBuy ? `Your last ${count} ${pair} buy trades in the ${session} session:` : `Your last ${count} ${pair} sell trades in the ${session} session:`;
  return isBuy ? `Your last ${count} ${pair} buy trades at any time of day:` : `Your last ${count} ${pair} sell trades at any time of day:`;
};

const Sentence: React.FC<{ pair: string; direction: Direction; found: SimilarTrades }> = ({ pair, direction, found }) => {
  const count = found.trades.length;
  const isBuy = direction === 'long';
  const noR = count - found.knownR;
  if (count === 0) return <p>{isBuy ? `You have no closed ${pair} buy trades yet.` : `You have no closed ${pair} sell trades yet.`}</p>;
  return (
    <p>
      <span>{openingOf(pair, isBuy, found)}</span>{' '}
      <b className="tabular-nums text-zinc-100">{Math.round(found.winRate)}% were winners</b>
      {found.knownR > 0 && <>, <b className={`tabular-nums ${toneOf(found.totalR)}`}>{signedR(found.totalR)}</b></>}.
      {found.knownR > 0 && noR > 0 && <>{' '}<span>{noR === 1 ? '1 of them had no stop, so its R is not counted.' : `${noR} of them had no stop, so their R is not counted.`}</span></>}
      {count < ENOUGH && <>{' '}<span>Too few to say much.</span></>}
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
          <div><strong>Trades like this lost you money</strong></div>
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
      {only?.mistake && <p><span>Most common mistake:</span> <span translate="no">{only.mistake.label}</span>, <span>{`${only.mistake.count} times`}</span>.</p>}
    </section>
  );
};
