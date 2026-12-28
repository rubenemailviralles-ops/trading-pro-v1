import React, { useState } from 'react';
import { BacktestTrade } from '../types';
import { ChevronDown } from 'lucide-react';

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

  // Determine a reasonable segmentation
  // Let's draw chunks of blocks. If maxCount is up to 500, we can display standard blocks.
  // Each block will represent a logged trade, or a summary.
  // Let's draw exact small slots up to the maximum count of the backtest.
  // If the user has 100 trades, show 100 slots in the bar. If they have 500, show 500 tiny segments. This is gorgeous!
  const slotsToRender = Math.max(100, Math.ceil(trades.length / 50) * 50); // Round up to nearest 50, minimum 100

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
          <h4 className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-400 group-hover/title:text-zinc-200 transition-colors">
            Sequence Performance Bar
          </h4>
          <span className="text-[10px] font-mono bg-zinc-800/80 text-zinc-400 px-2 py-0.5 rounded-full">
            {trades.length} of {slotsToRender} logged
          </span>
        </div>

        {isCollapsed && (
          <div className="flex items-center gap-3 text-[10.5px] font-mono text-zinc-400">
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
                Green = Win | Red = Loss | Grey = Breakeven | Empty = Unlogged Slots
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

          {/* The 1 Bar representation required by user */}
          <div 
            id="reusable-streak-bar" 
            className="relative w-full h-[22px] bg-zinc-950/80 rounded-md border border-zinc-800/80 p-0.5 overflow-hidden flex gap-[1px]"
          >
            {Array.from({ length: slotsToRender }).map((_, idx) => {
              const trade = chronologicalTrades[idx];
              let bgClass = 'bg-zinc-900/30';
              let tooltipTitle = `Slot #${idx + 1}: Unlogged`;

              if (trade) {
                if (trade.outcome === 'win') {
                  bgClass = 'bg-emerald-500 hover:bg-emerald-400';
                  tooltipTitle = `Trade #${trade.tradeNumber}: Win (${trade.rMultiple}R)`;
                } else if (trade.outcome === 'loss') {
                  bgClass = 'bg-rose-500 hover:bg-rose-400';
                  tooltipTitle = `Trade #${trade.tradeNumber}: Loss (${trade.rMultiple}R)`;
                } else {
                  bgClass = 'bg-zinc-500 hover:bg-zinc-400';
                  tooltipTitle = `Trade #${trade.tradeNumber}: Breakeven`;
                }
              }

              return (
                <div
                  key={idx}
                  title={tooltipTitle}
                  className={`flex-grow h-full ${bgClass} transition-colors duration-200 cursor-help first:rounded-l-[3px] last:rounded-r-[3px]`}
                />
              );
            })}
          </div>

          {/* Grid count scale labels beneath */}
          <div className="flex justify-between text-[9px] font-mono text-slate-500 mt-0.5 px-0.5">
            <span>01</span>
            <span>{Math.round(slotsToRender * 0.2)}</span>
            <span>{Math.round(slotsToRender * 0.4)}</span>
            <span>{Math.round(slotsToRender * 0.6)}</span>
            <span>{Math.round(slotsToRender * 0.8)}</span>
            <span>{slotsToRender}</span>
          </div>
        </>
      )}
    </div>
  );
};
