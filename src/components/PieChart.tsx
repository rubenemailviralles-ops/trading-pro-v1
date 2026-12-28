import React, { useMemo, useState } from 'react';
import { BacktestTrade } from '../types';
import { motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';

interface PieChartProps {
  trades: BacktestTrade[];
  title?: string;
}

export const PieChartContent: React.FC<PieChartProps> = ({ trades, title = "Trade Outcome Breakdown" }) => {
  const [periodValue, setPeriodValue] = useState<number>(100);
  const [periodType, setPeriodType] = useState<'days' | 'trades'>('days');

  const stats = useMemo(() => {
    let wins = 0;
    let losses = 0;
    let breakeven = 0;
    
    trades.forEach(t => {
      if (t.outcome === 'win') wins++;
      else if (t.outcome === 'loss') losses++;
      else if (t.outcome === 'breakeven') breakeven++;
    });

    const total = (wins + losses + breakeven) || 1;

    return {
      wins,
      losses,
      breakeven,
      total,
      winRate: (wins / total) * 100,
      lossRate: (losses / total) * 100,
      breakevenRate: (breakeven / total) * 100
    };
  }, [trades]);

  const { wins, losses, breakeven, total, winRate, lossRate, breakevenRate } = stats;

  // Calculate dynamic period statistics
  const periodStats = useMemo(() => {
    const activeTrades = trades.filter(t => t.outcome !== '' && t.rMultiple !== undefined && t.rMultiple !== null && t.rMultiple !== '');
    const sortedTrades = [...activeTrades].sort((a, b) => b.tradeNumber - a.tradeNumber);
    
    let filteredTrades = [];
    
    if (periodType === 'trades') {
      filteredTrades = sortedTrades.slice(0, periodValue);
    } else {
      // Days filter
      // Find latest date among active trades or default to 2026-06-09
      let refDate = new Date("2026-06-09");
      let pathValid = false;
      activeTrades.forEach(t => {
        if (t.date) {
          const d = new Date(t.date);
          if (!isNaN(d.getTime())) {
            if (!pathValid || d > refDate) {
              refDate = d;
              pathValid = true;
            }
          }
        }
      });
      
      const cutoffTime = refDate.getTime() - (periodValue * 24 * 60 * 60 * 1000);
      filteredTrades = activeTrades.filter(t => {
        if (!t.date) return false;
        const d = new Date(t.date);
        return !isNaN(d.getTime()) && d.getTime() >= cutoffTime;
      });
    }

    const sumR = filteredTrades.reduce((acc, curr) => acc + (curr.rMultiple !== '' && curr.rMultiple !== undefined && curr.rMultiple !== null ? Number(curr.rMultiple) || 0 : 0), 0);
    const avgR = filteredTrades.length > 0 ? (sumR / filteredTrades.length) : 0;
    
    return {
      count: filteredTrades.length,
      avgR
    };
  }, [trades, periodValue, periodType]);

  // Let's create an SVG Pie Chart calculations.
  // With center at (100, 100) and radius 70.
  const radius = 65;
  const cx = 90;
  const cy = 90;

  // Pie chart calculation helper
  const getCoordinatesForPercent = (percent: number) => {
    const x = cx + radius * Math.cos(2 * Math.PI * percent);
    const y = cy + radius * Math.sin(2 * Math.PI * percent);
    return [x, y];
  };

  const slices = useMemo(() => {
    if (trades.length === 0) {
      return [{ path: '', fill: '#52525b', label: 'No Trades', percent: 100 }];
    }

    const data = [
      { value: wins, color: 'var(--win-color, #10b981)', label: 'Wins' },       // emerald-500
      { value: losses, color: 'var(--loss-color, #f43f5e)', label: 'Losses' },    // rose-500
      { value: breakeven, color: '#71717a', label: 'Breakeven' } // zinc-500
    ].filter(s => s.value > 0);

    const totalSlices = data.reduce((acc, s) => acc + s.value, 0);
    let accumulatedPercent = 0;

    return data.map((slice, idx) => {
      const slicePercent = slice.value / totalSlices;
      const startPercent = accumulatedPercent;
      accumulatedPercent += slicePercent;

      // Calculate SVG Arc
      const [startX, startY] = getCoordinatesForPercent(startPercent - 0.25); // subtract 0.25 to start at top (12 o'clock)
      const [endX, endY] = getCoordinatesForPercent(accumulatedPercent - 0.25);

      const largeArcFlag = slicePercent > 0.5 ? 1 : 0;

      // Special case for 100% slice
      let pathData = '';
      if (slicePercent >= 0.999) {
        pathData = `M ${cx} ${cy - radius} 
                    A ${radius} ${radius} 0 1 1 ${cx - 0.01} ${cy - radius} Z`;
      } else {
        pathData = [
          `M ${cx} ${cy}`,
          `L ${startX} ${startY}`,
          `A ${radius} ${radius} 0 ${largeArcFlag} 1 ${endX} ${endY}`,
          'Z'
        ].join(' ');
      }

      return {
        path: pathData,
        fill: slice.color,
        label: slice.label,
        count: slice.value,
        percent: slicePercent * 100
      };
    });
  }, [wins, losses, breakeven, trades.length]);

  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  return (
    <motion.div 
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      id="outcomes-pie-card" 
      className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 flex flex-col shadow-sm gap-4 w-full"
    >
      {/* Header */}
      <div 
        className="flex items-center justify-between border-b border-zinc-805/85 pb-3 cursor-pointer select-none group/title"
        onClick={() => setIsCollapsed(!isCollapsed)}
      >
        <div className="flex items-center gap-1.5 text-zinc-200">
          <button
            type="button"
            className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
            title={isCollapsed ? "Expand Breakdown" : "Collapse Breakdown"}
          >
            <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isCollapsed ? '-rotate-90 text-zinc-550' : 'text-zinc-400'}`} />
          </button>
          <span className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-400 group-hover/title:text-zinc-200 transition-colors">
            {title}
          </span>
        </div>
        
        {isCollapsed && (
          <div className="flex flex-wrap items-center gap-3 text-[10.5px] font-mono text-zinc-400">
            <span>Wins: <strong className="text-emerald-400">{wins} ({winRate.toFixed(0)}%)</strong></span>
            <span>Losses: <strong className="text-rose-400">{losses} ({lossRate.toFixed(0)}%)</strong></span>
            <span>BE: <strong className="text-zinc-400">{breakeven} ({breakevenRate.toFixed(0)}%)</strong></span>
            <span className="text-zinc-600">|</span>
            <span>Avg R: <strong className={periodStats.avgR >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{periodStats.avgR >= 0 ? '+' : ''}{periodStats.avgR.toFixed(2)}R</strong></span>
          </div>
        )}
      </div>

      {!isCollapsed && (
        <div className="flex flex-col @2xl:flex-row items-center gap-6 w-full">
          <div className="relative w-44 h-44 flex-shrink-0 mx-auto @2xl:mx-0">
            <svg viewBox="0 0 180 180" className="w-full h-full transform -rotate-12 transition-transform duration-500 hover:rotate-3">
              <circle cx={cx} cy={cy} r={radius + 4} fill="none" stroke="#27272a" strokeWidth="2" />
              {slices.map((slice, i) => (
                <path
                  key={i}
                  d={slice.path}
                  fill={slice.fill}
                  className="transition-all duration-300 hover:opacity-90 cursor-pointer"
                  style={{ transformOrigin: `${cx}px ${cy}px` }}
                />
              ))}
              {/* Inner hole for donut styled pie */}
              <circle cx={cx} cy={cy} r={radius * 0.55} className="inner-donut-hole" />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-xl font-bold font-mono text-zinc-100">{trades.length}</span>
              <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">Trades</span>
            </div>
          </div>

          <div className="flex-grow w-full">
            {/* Legendary Stats Block */}
            <div className="grid grid-cols-3 gap-2 mb-4 bg-zinc-950/65 p-2.5 rounded-lg border border-zinc-800/60">
              <div className="flex flex-col">
                <span className="text-[10px] font-mono text-emerald-400 font-semibold uppercase tracking-wider">Wins</span>
                <span className="text-lg font-bold font-mono text-zinc-100">{wins} <span className="text-xs font-normal text-zinc-500">({winRate.toFixed(0)}%)</span></span>
              </div>
              <div className="flex flex-col border-x border-zinc-800/80 px-2">
                <span className="text-[10px] font-mono text-rose-400 font-semibold uppercase tracking-wider">Losses</span>
                <span className="text-lg font-bold font-mono text-zinc-100">{losses} <span className="text-xs font-normal text-zinc-500">({lossRate.toFixed(0)}%)</span></span>
              </div>
              <div className="flex flex-col pl-1">
                <span className="text-[10px] font-mono text-zinc-405 uppercase tracking-wider">Breakeven</span>
                <span className="text-lg font-bold font-mono text-zinc-100">{breakeven} <span className="text-xs font-normal text-zinc-500">({breakevenRate.toFixed(0)}%)</span></span>
              </div>
            </div>

            {/* Dynamic Average R Period Selector */}
            <div id="average-r-box" className="p-3 bg-zinc-950/45 border border-zinc-800 rounded-lg flex flex-col gap-3">
              <div className="flex flex-col @xl:flex-row @xl:items-center justify-between gap-2 border-b border-zinc-850 pb-2">
                <div>
                  <span className="text-xs font-semibold text-zinc-300 font-sans flex items-center gap-1.5">
                    Average R-Multiple over Time
                  </span>
                  <p className="text-[10px] text-zinc-500">
                    Configure calculation range
                  </p>
                </div>
                
                {/* Range Unit Selector Toggle */}
                <div className="flex items-center bg-zinc-900 border border-zinc-800/80 p-0.5 rounded-md self-start @xl:self-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setPeriodType('days');
                      setPeriodValue(100);
                    }}
                    className={`px-2 py-0.5 text-[10px] font-mono font-medium rounded transition-all ${
                      periodType === 'days' 
                        ? 'bg-zinc-800 text-zinc-200 border border-zinc-700/30' 
                        : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    Days
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPeriodType('trades');
                      setPeriodValue(100);
                    }}
                    className={`px-2 py-0.5 text-[10px] font-mono font-medium rounded transition-all ${
                      periodType === 'trades' 
                        ? 'bg-zinc-800 text-zinc-200 border border-zinc-700/30' 
                        : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    Trades
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Direct Input */}
                <div className="flex items-center gap-1.5 bg-zinc-900 border border-zinc-805 rounded px-2 py-1 h-7">
                  <span className="text-[10px] uppercase font-mono text-zinc-500 font-bold">Range:</span>
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={periodValue}
                    onChange={(e) => {
                      const val = parseInt(e.target.value);
                      setPeriodValue(isNaN(val) || val < 1 ? 1 : val);
                    }}
                    className="w-12 bg-transparent text-xs font-mono font-bold text-zinc-100 focus:outline-none"
                  />
                  <span className="text-[10px] font-mono text-zinc-500">
                    {periodType === 'days' ? 'days' : 'trades'}
                  </span>
                </div>

                {/* Quick Presets */}
                <div className="flex items-center gap-1">
                  {periodType === 'days' ? (
                    <>
                      {[30, 60, 100, 180, 365].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setPeriodValue(v)}
                          className={`px-1.5 py-0.5 text-[9px] font-mono border rounded transition-all ${
                            periodValue === v
                              ? 'bg-zinc-800 border-zinc-700 text-zinc-200 font-bold'
                              : 'bg-zinc-900/50 border-zinc-800/80 text-zinc-500 hover:text-zinc-400'
                          }`}
                        >
                          {v}d
                        </button>
                      ))}
                    </>
                  ) : (
                    <>
                      {[10, 50, 100, 200, 500].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setPeriodValue(v)}
                          className={`px-1.5 py-0.5 text-[9px] font-mono border rounded transition-all ${
                            periodValue === v
                              ? 'bg-zinc-800 border-zinc-700 text-zinc-200 font-bold'
                              : 'bg-zinc-900/50 border-zinc-800/80 text-zinc-500 hover:text-zinc-400'
                          }`}
                        >
                          {v}t
                        </button>
                      ))}
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-baseline gap-2 bg-zinc-950/40 border border-zinc-900/50 p-2 rounded">
                <span className={`text-2xl font-black font-mono tracking-tight ${periodStats.avgR >= 0.5 ? 'text-emerald-400' : periodStats.avgR > 0 ? 'text-zinc-200' : 'text-rose-450'}`}>
                  {periodStats.avgR >= 0 ? '+' : ''}{periodStats.avgR.toFixed(2)}R
                </span>
                <span className="text-[10px] font-mono text-zinc-500">
                  Avg. R across {periodStats.count} qualified trades ({periodType === 'days' ? `last ${periodValue} days` : `last ${periodValue} trades`})
                </span>
              </div>
              
              {/* Diagnostic/Insight label */}
              <p className="text-[10px] text-zinc-400 leading-snug">
                {periodStats.avgR > 1.2 
                  ? "🎯 Highly profitable expectation. Standard reward multiple easily outpaces stop loss rate." 
                  : periodStats.avgR > 0 
                  ? "📈 Net-positive expectation. Winrate & take-profit configurations are stable." 
                  : periodStats.count === 0 
                  ? "Log backtest trades within this range to view active performance." 
                  : "⚠️ Negative performance expectation. Adjust stop levels or review entry triggers."}
              </p>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};
