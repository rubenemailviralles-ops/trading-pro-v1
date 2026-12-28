import React, { useMemo, useState } from 'react';
import { LiveTrade, TradingSystem } from '../types';
import { breakdown, BreakdownKey } from '../analytics';

const VIEWS: { key: BreakdownKey; label: string }[] = [
  { key: 'pair', label: 'Pair' },
  { key: 'system', label: 'System' },
  { key: 'session', label: 'Session' },
  { key: 'weekday', label: 'Weekday' },
  { key: 'direction', label: 'Direction' },
  { key: 'tag', label: 'Tag' },
  { key: 'mistake', label: 'Mistake' },
  { key: 'plan', label: 'Rules followed' },
];

const signed = (r: number) => `${r > 0 ? '+' : ''}${r.toFixed(2)}`;
const tone = (r: number) => (r > 0 ? 'text-emerald-400' : r < 0 ? 'text-rose-400' : 'text-zinc-300');

interface PerformanceBreakdownProps {
  trades: LiveTrade[];
  systems: TradingSystem[];
}

/** Shows where live results come from, one grouping at a time. */
export const PerformanceBreakdown: React.FC<PerformanceBreakdownProps> = ({ trades, systems }) => {
  const [view, setView] = useState<BreakdownKey>('pair');
  const rows = useMemo(() => breakdown(trades, view, systems), [trades, view, systems]);
  const largest = Math.max(...rows.map(r => Math.abs(r.totalR)), 0.01);

  return (
    <div className="space-y-3 text-left">
      <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-200">What makes and loses money</h4>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Group results by">
        {VIEWS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => setView(key)}
            className={`px-2.5 py-1 rounded-md text-xs cursor-pointer transition-colors ${
              view === key ? 'bg-zinc-800 text-white font-medium' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-zinc-500">Close a live trade to see which pairs, sessions and habits pay.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="text-zinc-500 border-b border-zinc-800">
                <th className="py-2 pr-3 font-medium text-left">{VIEWS.find(v => v.key === view)?.label}</th>
                <th className="py-2 px-2 font-medium text-right">Trades</th>
                <th className="py-2 px-2 font-medium text-right">Win rate</th>
                <th className="py-2 px-2 font-medium text-right">Avg R</th>
                <th className="py-2 px-2 font-medium text-right">Profit factor</th>
                <th className="py-2 pl-2 font-medium text-right">Net R</th>
                <th className="hidden @xl:table-cell w-1/4" aria-hidden="true" />
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.label} className="border-b border-zinc-850 last:border-0">
                  <td className="py-2 pr-3 text-zinc-200 font-medium">{row.label}</td>
                  <td className="py-2 px-2 text-right text-zinc-400">{row.trades}</td>
                  <td className="py-2 px-2 text-right text-zinc-300">{row.winRate.toFixed(0)}%</td>
                  <td className={`py-2 px-2 text-right ${tone(row.avgR)}`}>{signed(row.avgR)}</td>
                  <td className="py-2 px-2 text-right text-zinc-300">{row.profitFactor === null ? 'No losses' : row.profitFactor.toFixed(2)}</td>
                  <td className={`py-2 pl-2 text-right font-semibold ${tone(row.totalR)}`}>{signed(row.totalR)}</td>
                  <td className="hidden @xl:table-cell pl-4" aria-hidden="true">
                    <div className={`h-1.5 rounded-full ${row.totalR >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} style={{ width: `${(Math.abs(row.totalR) / largest) * 100}%` }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
