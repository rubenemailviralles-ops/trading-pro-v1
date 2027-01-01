import React, { useState } from 'react';
import { BacktestTrade } from '../types';
import { ChevronDown } from 'lucide-react';
import { ResultBars } from './ResultBars';

interface StreakProgressProps {
  trades: BacktestTrade[];
  maxCount?: number;
}

export const StreakProgress: React.FC<StreakProgressProps> = ({ trades, maxCount = 100 }) => {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  // Sort trades chronologically to list sequences correctly
  const chronologicalTrades = React.useMemo(() => {
    return [...trades].sort((a, b) => a.tradeNumber - b.tradeNumber);
  }, [trades]);

  // Count distribution
  const counts = React.useMemo(() => {
    let w = 0, l = 0, b = 0;
    trades.forEach(t => {
      if (t.outcome === 'win') w++;
      else if (t.outcome === 'loss') l++;
      else if (t.outcome === 'breakeven') b++;
    });
    return { w, l, b };
  }, [trades]);

  // More bars than this would each be too thin to see, so a long history shows its latest trades
  const shownTrades = chronologicalTrades.slice(-maxCount);
  const hidden = chronologicalTrades.length - shownTrades.length;

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 shadow-sm flex flex-col gap-3 w-full">
      {/* Header */}
      <div 
        className="flex items-center justify-between border-b border-zinc-805/85 pb-3 cursor-pointer select-none group/title"
        onClick={() => setIsCollapsed(!isCollapsed)}
      >
        <div className="flex items-center gap-1.5 text-zinc-200">
          <button
            type="button"
            className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
            title={isCollapsed ? "Expand Sequence" : "Collapse Sequence"}
          >
            <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isCollapsed ? '-rotate-90 text-zinc-550' : 'text-zinc-400'}`} />
          </button>
          <h4 className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-200 group-hover/title:text-zinc-200 transition-colors">
            Trade Sequence
          </h4>
          <span className="text-[10px] font-mono bg-zinc-800/80 text-zinc-400 px-2 py-0.5 rounded-full whitespace-nowrap">
            {trades.length} trades
          </span>
        </div>

        {isCollapsed && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-mono text-zinc-400">
            <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Wins: <strong>{counts.w}</strong></span>
            <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span> Losses: <strong>{counts.l}</strong></span>
            <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-zinc-500"></span> BE: <strong>{counts.b}</strong></span>
          </div>
        )}
      </div>

      {!isCollapsed && (
        <>
          <div className="flex flex-col @xl:flex-row @xl:items-center justify-between gap-2 mb-1">
            <div>
              <p className="text-[11px] text-zinc-500 font-sans">
                Taller bars are bigger wins or losses{hidden > 0 && `. These are your last ${maxCount} trades.`}
              </p>
            </div>
            
            {/* Fast stat list */}
            <div className="flex gap-3 text-[11px] font-mono text-zinc-400">
              <div className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                <span>Wins: <strong className="text-zinc-200">{counts.w}</strong></span>
              </div>
              <div className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                <span>Losses: <strong className="text-zinc-200">{counts.l}</strong></span>
              </div>
              <div className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-zinc-500"></span>
                <span>BE: <strong className="text-zinc-200">{counts.b}</strong></span>
              </div>
            </div>
          </div>

          <ResultBars
            id="reusable-streak-bar"
            className="h-20"
            slots={maxCount}
            bars={shownTrades.map(t => ({
              id: t.id,
              outcome: t.outcome === 'win' || t.outcome === 'loss' ? t.outcome : 'breakeven',
              r: Number(t.rMultiple) || 0,
              title: `Trade #${t.tradeNumber}: ${t.rMultiple || 0}R`,
            }))}
          />

          {/* Grid count scale labels beneath */}
          <div className="flex justify-between text-[9px] font-mono text-slate-500 mt-0.5 px-0.5">
            <span>{hidden + 1}</span>
            {[0.2, 0.4, 0.6, 0.8, 1].map(part => <span key={part}>{hidden + Math.round(maxCount * part)}</span>)}
          </div>
        </>
      )}
    </div>
  );
};
