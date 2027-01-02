import React, { useMemo, useState } from 'react';
import { daysOf, ENOUGH_TRADES } from '../../guards/chances';
import { LiveTrade, TradingSystem } from '../../types';

interface ResultSet { id: string; label: string; days: number[][]; count: number }

/** The results that a simulation can draw from: what was traded live, or the test of a system. */
export const useResultSets = (trades: LiveTrade[], systems: TradingSystem[]) => {
  const sets = useMemo((): ResultSet[] => {
    const set = (id: string, label: (count: number) => string, list: Parameters<typeof daysOf>[0]) => { const days = daysOf(list); const count = days.reduce((n, d) => n + d.length, 0); return { id, label: label(count), days, count }; };
    return [
      set('live', n => `All my live trades (${n})`, trades),
      ...systems.flatMap(s => [set(`live:${s.id}`, n => `${s.name}, live trades (${n})`, trades.filter(t => t.systemId === s.id)), set(`test:${s.id}`, n => `${s.name}, tested trades (${n})`, s.backtests)]),
    ].filter(s => s.count >= ENOUGH_TRADES);
  }, [trades, systems]);
  const [id, setId] = useState<string | null>(null);
  return { sets, chosen: sets.find(s => s.id === id) ?? sets[0] as ResultSet | undefined, choose: setId };
};

export const ResultPicker: React.FC<ReturnType<typeof useResultSets>> = ({ sets, chosen, choose }) => (chosen ? (
  <label className="prop-source"><span>Based on</span>
    <select value={chosen.id} onChange={e => choose(e.target.value)} className="look-select">{sets.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
  </label>
) : <p className="text-[13px] text-zinc-400">{`This needs ${ENOUGH_TRADES} closed trades with a result in R, live or in the test of one system.`}</p>);

export const Panel: React.FC<{ title: string; note?: string; className?: string; children: React.ReactNode }> = ({ title, note, className = '', children }) => (
  <section className={`panel space-y-4 ${className}`} aria-label={title}>
    <div>
      <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
      {note && <p className="mt-0.5 text-xs text-zinc-500">{note}</p>}
    </div>
    {children}
  </section>
);

export const percentText = (part: number) => (part > 0 && part < 0.01 ? 'under 1%' : part < 1 && part > 0.99 ? 'over 99%' : `${Math.round(part * 100)}%`);
