import React, { useEffect, useMemo, useRef } from 'react';
import { ALL_SYSTEMS, DELETED_SYSTEM, systemResults } from '../liveSystems';
import { LiveTrade, TradingSystem } from '../types';

const signedR = (r: number) => `${r > 0 ? '+' : ''}${r.toFixed(2)}R`;
const tone = (r: number) => (r > 0 ? 'text-emerald-400' : r < 0 ? 'text-rose-400' : 'text-zinc-300');

interface SystemResultsProps {
  trades: LiveTrade[];
  systems: TradingSystem[];
  view: string;
  onView: (id: string) => void;
  tradeSystemId: string;
}

/** Each system's live results. Picking one shows only its trades on the Live page. */
export const SystemResults: React.FC<SystemResultsProps> = ({ trades, systems, view, onView, tradeSystemId }) => {
  const results = useMemo(() => systemResults(trades, systems), [trades, systems]);
  // The deleted systems' card goes away with its last trade
  const shown = results.find(r => r.id === view) ?? results[0];
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const card = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (card) strip.current!.scrollLeft = card.offsetLeft - 16;
  }, [shown.id]);

  const target = systems.find(s => s.id === tradeSystemId)?.name;
  const note = [
    shown.id === DELETED_SYSTEM ? 'Showing trades of systems you deleted.' : shown.id !== ALL_SYSTEMS && `Showing only ${shown.name}.`,
    target && `New trades go to ${shown.id === tradeSystemId ? 'this system' : target}.`,
  ].filter(Boolean).join(' ');

  return (
    <section className="system-results" aria-label="Results by system">
      <div ref={strip} className="system-cards" role="group" aria-label="Show results for">
        {results.map(r => (
          <button key={r.id} type="button" aria-pressed={r.id === shown.id} onClick={() => onView(r.id)}>
            <span className="system-name" title={r.name}>{r.name}</span>
            <strong className={r.trades > 0 ? tone(r.totalR) : 'text-zinc-500'}>{r.trades > 0 ? signedR(r.totalR) : 'No results yet'}</strong>
            <span>{r.trades > 0 ? `${r.winRate.toFixed(0)}% won, ${r.trades} closed` : '0 closed'}{r.open > 0 && `, ${r.open} open`}</span>
          </button>
        ))}
      </div>
      <p role="status">{note}</p>
    </section>
  );
};
