import { ModalPortal } from './ModalPortal';
import React, { useState, useMemo, useEffect } from 'react';
import { LiveTrade, LiveTradeStatus } from '../types';
import { 
  Clock, 
  TrendingUp, 
  TrendingDown, 
  Info, 
  Sparkles, 
  X, 
  Calendar, 
  Layers, 
  ArrowRight,
  ChevronDown,
  Workflow
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';

interface LiveRMultipleHeatmapProps {
  trades: LiveTrade[];
}

interface LiveHourStat {
  hour: number;
  tradesList: LiveTrade[];
  totalR: number;
  avgR: number;
  winCount: number;
  lossCount: number;
  beCount: number;
  activeCount: number;
  winRate: number;
  avgDailyReturn: number;
}

interface LiveWindowInsight {
  startHour: number;
  endHour: number;
  tradesList: LiveTrade[];
  totalR: number;
  winRate: number;
  bestDay: string;
  bestDayR: number;
  worstDay: string;
  worstDayR: number;
}

interface LiveChartPoint {
  index: number;
  tradeNum: number;
  pair: string;
  dateString: string;
  rVal: number;
  cumulativeR: number;
  status: LiveTradeStatus;
}

export const LiveRMultipleHeatmap: React.FC<LiveRMultipleHeatmapProps> = ({ trades }) => {
  const [selectedDayFilter, setSelectedDayFilter] = useState<string>('All');
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [modalWindow, setModalWindow] = useState<LiveWindowInsight | null>(null);
  const [modalType, setModalType] = useState<'best' | 'worst' | null>(null);
  const [metric, setMetric] = useState<'total' | 'avgDaily' | 'avgTrade'>('total');
  const [isHeatmapMinimized, setIsHeatmapMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isLiveHeatmapMinimized') === 'true';
    } catch {
      return false;
    }
  });
  const [isEdgesMinimized, setIsEdgesMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isLiveEdgesMinimized') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('isLiveHeatmapMinimized', String(isHeatmapMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isHeatmapMinimized]);

  useEffect(() => {
    try {
      localStorage.setItem('isLiveEdgesMinimized', String(isEdgesMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isEdgesMinimized]);

  // Helper to determine day of the week
  const getDayOfWeek = (dateStr?: string): string => {
    if (!dateStr) return 'Unknown';
    const date = new Date(dateStr + 'T00:00:00');
    if (isNaN(date.getTime())) return 'Unknown';
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[date.getDay()];
  };

  // Filter trades based on selectedDayFilter
  const filteredTrades = useMemo(() => {
    if (selectedDayFilter === 'All') return trades;
    return trades.filter(t => getDayOfWeek(t.date) === selectedDayFilter);
  }, [trades, selectedDayFilter]);

  const normalizedTrades = useMemo(() => {
    return filteredTrades.map(t => {
      const rVal = t.rMultiple !== undefined ? t.rMultiple : 0;
      return {
        id: t.id,
        tradeNumber: t.tradeNumber,
        pair: t.pair,
        direction: t.direction,
        outcome: t.status === 'won' ? 'win' as const : t.status === 'lost' ? 'loss' as const : t.status === 'breakeven' ? 'breakeven' as const : 'active' as const,
        rMultiple: rVal,
        date: t.date || '',
        time: t.time
      };
    }).filter(t => !!t.date);
  }, [filteredTrades]);

  // Lock background scroll when modal is active
  useEffect(() => {
    if (modalWindow) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [modalWindow]);

  // Parse hour helper
  const getTradeHour = (t: LiveTrade): number | null => {
    if (!t.time || typeof t.time !== 'string') return null;
    const parts = t.time.trim().split(':');
    if (parts.length >= 1) {
      const parsed = parseInt(parts[0], 10);
      if (!isNaN(parsed) && parsed >= 0 && parsed < 24) {
        return parsed;
      }
    }
    return null;
  };

  // Generate hourly stats
  const hourlyData = useMemo(() => {
    const data: Record<number, LiveHourStat> = {};
    for (let h = 0; h < 24; h++) {
      data[h] = {
        hour: h,
        tradesList: [],
        totalR: 0,
        avgR: 0,
        winCount: 0,
        lossCount: 0,
        beCount: 0,
        activeCount: 0,
        winRate: 0,
        avgDailyReturn: 0,
      };
    }

    let unmappedCount = 0;

    filteredTrades.forEach(t => {
      const val = getTradeHour(t);
      if (val !== null) {
        const item = data[val];
        item.tradesList.push(t);
        
        // Accumulate finished or resolved R multiples
        let rVal = t.rMultiple !== undefined ? t.rMultiple : 0;
        item.totalR += rVal;

        if (t.status === 'won') {
          item.winCount++;
        } else if (t.status === 'lost') {
          item.lossCount++;
        } else if (t.status === 'breakeven') {
          item.beCount++;
        } else if (t.status === 'active') {
          item.activeCount++;
        }
      } else {
        unmappedCount++;
      }
    });

    // Calculate averages & win rates
    for (let h = 0; h < 24; h++) {
      const item = data[h];
      const completedCount = item.tradesList.filter(t => t.status !== 'active').length;
      if (completedCount > 0) {
        item.avgR = item.totalR / completedCount;
        const recordedOutcomes = item.winCount + item.lossCount;
        item.winRate = recordedOutcomes > 0 ? (item.winCount / recordedOutcomes) * 100 : 0;
        
        // Calculate average individual daily return over period
        const uniqueDates = new Set(item.tradesList.map(t => t.date).filter(Boolean));
        const datesCount = uniqueDates.size || 1;
        item.avgDailyReturn = item.totalR / datesCount;
      }
    }

    return {
      hours: Object.values(data),
      unmappedCount
    };
  }, [filteredTrades]);

  // Calculate sliding 3-hour continuous windows
  const slidingWindows = useMemo(() => {
    const windows: LiveWindowInsight[] = [];

    for (let s = 0; s < 24; s++) {
      const h0 = s;
      const h1 = (s + 1) % 24;
      const h2 = (s + 2) % 24;
      const hoursInWindow = [h0, h1, h2];

      const matchedTrades = filteredTrades.filter(t => {
        const hr = getTradeHour(t);
        return hr !== null && hoursInWindow.includes(hr);
      });

      // Sort trades chronologically to build sequential equity curve!
      const sortedTrades = [...matchedTrades].sort((a, b) => {
        const dateA = a.date || '';
        const dateB = b.date || '';
        if (dateA !== dateB) return dateA.localeCompare(dateB);
        const timeA = a.time || '00:00';
        const timeB = b.time || '00:00';
        return timeA.localeCompare(timeB);
      });

      let totalR = 0;
      let winCount = 0;
      let totalOutcomes = 0;
      const dayRecords: Record<string, number> = {};
      const dayUniqueDates: Record<string, Set<string>> = {};

      sortedTrades.forEach(t => {
        const rVal = t.rMultiple !== undefined ? t.rMultiple : 0;
        totalR += rVal;

        if (t.status === 'won') winCount++;
        if (t.status === 'won' || t.status === 'lost') totalOutcomes++;

        const dayName = getDayOfWeek(t.date);
        if (dayName !== 'Unknown') {
          dayRecords[dayName] = (dayRecords[dayName] || 0) + rVal;
          if (!dayUniqueDates[dayName]) {
            dayUniqueDates[dayName] = new Set<string>();
          }
          if (t.date) {
            dayUniqueDates[dayName].add(t.date);
          }
        }
      });

      const winRate = totalOutcomes > 0 ? (winCount / totalOutcomes) * 100 : 0;

      // Extract best and worst day in this window, based on true average individual daily return over period
      let bestDay = 'None';
      let bestDayR = -Infinity;
      let worstDay = 'None';
      let worstDayR = Infinity;

      Object.entries(dayRecords).forEach(([day, r]) => {
        const uniqueCount = dayUniqueDates[day]?.size || 1;
        const avgDailyR = r / uniqueCount;
        if (avgDailyR > bestDayR) {
          bestDay = day;
          bestDayR = avgDailyR;
        }
        if (avgDailyR < worstDayR) {
          worstDay = day;
          worstDayR = avgDailyR;
        }
      });

      // Adjust fallback values
      if (bestDayR === -Infinity) bestDayR = 0;
      if (worstDayR === Infinity) worstDayR = 0;

      windows.push({
        startHour: s,
        endHour: (s + 3) % 24,
        tradesList: sortedTrades,
        totalR,
        winRate,
        bestDay,
        bestDayR,
        worstDay,
        worstDayR
      });
    }

    return windows;
  }, [filteredTrades]);

  // Extract optimal & sub-optimal window nodes
  const dualInsights = useMemo(() => {
    const activeWindows = slidingWindows.filter(w => w.tradesList.length > 0);
    if (activeWindows.length === 0) return null;

    const profitableWindows = [...activeWindows]
      .filter(w => w.totalR > 0)
      .sort((a, b) => b.totalR - a.totalR);

    const unprofitableWindows = [...activeWindows]
      .filter(w => w.totalR < 0)
      .sort((a, b) => a.totalR - b.totalR);

    return {
      best: profitableWindows[0] || null,
      worst: unprofitableWindows[0] || null,
      mappedCount: filteredTrades.length - hourlyData.unmappedCount
    };
  }, [slidingWindows, filteredTrades.length, hourlyData.unmappedCount]);

  // Chart data formatting helper for active modal window
  const chartPoints = useMemo<LiveChartPoint[]>(() => {
    if (!modalWindow) return [];
    let cumulative = 0;
    return modalWindow.tradesList.map((t, idx) => {
      const rVal = t.rMultiple !== undefined ? t.rMultiple : 0;
      cumulative += rVal;
      return {
        index: idx + 1,
        tradeNum: t.tradeNumber,
        pair: t.pair || 'Any Pair',
        dateString: `${t.date || 'No Date'} ${t.time || ''}`,
        rVal,
        cumulativeR: Number(cumulative.toFixed(2)),
        status: t.status || 'breakeven'
      };
    });
  }, [modalWindow]);

  // Cell background color generator
  const getCellClassName = (stat: LiveHourStat, isSelected: boolean) => {
    const totalTrades = stat.tradesList.length;
    if (totalTrades === 0) {
      return `bg-zinc-950/20 border-zinc-855 text-zinc-650 hover:border-zinc-700 ${isSelected ? 'ring-1 ring-zinc-500' : ''}`;
    }

    const value = metric === 'total' 
      ? stat.totalR 
      : metric === 'avgDaily' 
        ? stat.avgDailyReturn 
        : stat.avgR;

    // Averages (avgDaily/avgR) are smaller numbers than cumulative R, so scale thresholds
    const isAvgMode = metric !== 'total';
    const scaleFactor = isAvgMode ? 4 : 1;
    const scaledVal = value * scaleFactor;

    if (scaledVal > 0) {
      if (scaledVal >= 5) {
        return `bg-emerald-950/45 hover:bg-emerald-900/40 border-emerald-500/50 text-emerald-300 ${isSelected ? 'ring-2 ring-emerald-400' : ''}`;
      } else if (scaledVal >= 2) {
        return `bg-emerald-950/30 hover:bg-emerald-950/35 border-emerald-700/40 text-emerald-400 ${isSelected ? 'ring-2 ring-emerald-500' : ''}`;
      } else {
        return `bg-emerald-950/15 hover:bg-emerald-950/20 border-emerald-900/30 text-emerald-500 ${isSelected ? 'ring-1 ring-emerald-650' : ''}`;
      }
    } else if (scaledVal < 0) {
      const absVal = Math.abs(scaledVal);
      if (absVal >= 5) {
        return `bg-rose-950/45 hover:bg-rose-950/50 border-rose-500/50 text-rose-300 ${isSelected ? 'ring-2 ring-rose-400' : ''}`;
      } else if (absVal >= 2) {
        return `bg-rose-950/25 hover:bg-rose-950/30 border-rose-700/40 text-rose-400 ${isSelected ? 'ring-2 ring-rose-500' : ''}`;
      } else {
        return `bg-rose-950/10 hover:bg-rose-950/15 border-rose-900/30 text-rose-500 ${isSelected ? 'ring-1 ring-rose-650' : ''}`;
      }
    } else {
      // Breakevens or purely active positions
      if (stat.activeCount > 0 && stat.tradesList.length === stat.activeCount) {
        return `bg-amber-950/10 border-amber-900/30 text-amber-500 hover:border-amber-700 ${isSelected ? 'ring-1 ring-amber-400' : ''}`;
      }
      return `bg-zinc-850/35 hover:bg-zinc-800 border-zinc-750 text-zinc-300 ${isSelected ? 'ring-1 ring-zinc-400' : ''}`;
    }
  };

  const getSessionNameForHour = (hour: number) => {
    if (hour >= 8 && hour <= 15) return 'London';
    if (hour >= 16 && hour <= 21) return 'New York';
    return 'Asian';
  };

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload as LiveChartPoint;
      return (
        <div className="bg-zinc-950 border border-zinc-800 p-3.5 rounded-xl shadow-2xl font-mono text-[11px] text-left space-y-1.5 min-w-[190px]">
          <div className="flex items-center gap-1.5 border-b border-zinc-850 pb-1.5 mb-1.5 justify-between">
            <span className="font-bold text-zinc-200">Trade #{data.tradeNum}</span>
            <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase ${
              data.status === 'won' ? 'bg-emerald-950 text-emerald-400 border border-emerald-900/50' :
              data.status === 'lost' ? 'bg-rose-950/80 text-rose-400 border border-rose-900/40' :
              data.status === 'active' ? 'bg-amber-955/80 text-amber-400 border border-amber-900/45 animate-pulse' : 'bg-zinc-900 text-zinc-405 border border-zinc-800'
            }`}>
              {data.status}
            </span>
          </div>
          <div className="text-zinc-400 flex justify-between">
            <span>Pair:</span>
            <span className="text-zinc-150 font-bold">{data.pair}</span>
          </div>
          <div className="text-zinc-400 flex justify-between">
            <span>Timestamp:</span>
            <span className="text-zinc-150 font-bold">{data.dateString}</span>
          </div>
          <div className="text-zinc-400 flex justify-between border-t border-zinc-900/80 pt-1.5 mt-1.5">
            <span>Net Outcome:</span>
            <span className={`font-black ${data.rVal >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {data.rVal >= 0 ? '+' : ''}{data.rVal.toFixed(2)} R
            </span>
          </div>
          <div className="text-zinc-400 flex justify-between">
            <span>Running Total:</span>
            <span className={`font-black ${data.cumulativeR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {data.cumulativeR >= 0 ? '+' : ''}{data.cumulativeR.toFixed(2)} R
            </span>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div id="live-rmultiple-heatmap-container" className="bg-zinc-900/55 border border-zinc-800/80 p-5 rounded-2xl space-y-5 shadow-sm text-left">
      {/* Header section */}
      <div className="flex flex-col @xl:flex-row @xl:items-center justify-between gap-3 border-b border-zinc-800/60 pb-4">
        <div className="space-y-1">
          <span className="block text-[10px] uppercase font-black text-purple-450 tracking-widest font-mono select-none leading-none pl-6">
            Distribution clustering
          </span>
          <div 
            className="flex items-center gap-2 cursor-pointer select-none group/title"
            onClick={() => setIsHeatmapMinimized(!isHeatmapMinimized)}
          >
            <button
              type="button"
              className="p-1 hover:bg-zinc-805 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
              title={isHeatmapMinimized ? "Expand Heatmap" : "Minimize Heatmap"}
            >
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 ${isHeatmapMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
            </button>
            <Clock className="w-4 h-4 text-purple-400" />
            <h4 className="text-zinc-200 text-xs font-mono font-bold uppercase tracking-wider group-hover/title:text-zinc-100 transition-colors">
              R-Multiple Hourly Heatmap Clustering (Live Trades)
            </h4>
          </div>
          <p className="text-[11px] text-zinc-500 font-sans leading-relaxed pl-6">
            Identifies execution clusters and hourly profitability anomalies across NY, London, and Asian sessions.
          </p>
        </div>

        {/* Dynamic metadata metrics */}
        {!isHeatmapMinimized && (
          <div className="flex gap-2 items-center flex-wrap select-none animate-in fade-in duration-105">
            {/* Day of Week Selector */}
            <div className="flex items-center bg-zinc-950 p-1 rounded-lg border border-zinc-800 mr-1 flex-wrap gap-0.5">
              <span className="text-zinc-500 font-mono text-[8px] px-1 font-bold uppercase">Day:</span>
              {['All', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(d => {
                const abbreviate = d === 'All' ? 'All' : d.substring(0, 3);
                const isSelected = selectedDayFilter === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelectedDayFilter(d)}
                    className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold transition-all cursor-pointer ${
                      isSelected ? 'bg-purple-550/25 text-purple-300 border border-purple-550/30' : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
                    }`}
                    title={d === 'All' ? 'Select All Days' : `Show only ${d}s`}
                  >
                    {abbreviate}
                  </button>
                );
              })}
            </div>

          {/* Segmented Control for metric selection */}
          <div className="flex items-center bg-zinc-950 p-1 rounded-lg border border-zinc-800 mr-1.5">
            <button
              type="button"
              onClick={() => setMetric('total')}
              className={`px-2 py-1 rounded text-[9.5px] font-mono transition-all font-bold cursor-pointer ${
                metric === 'total' ? 'bg-zinc-800 text-zinc-100 shadow' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Total R
            </button>
            <button
              type="button"
              onClick={() => setMetric('avgDaily')}
              className={`px-2 py-1 rounded text-[9.5px] font-mono transition-all font-bold cursor-pointer ${
                metric === 'avgDaily' ? 'bg-zinc-800 text-zinc-100 shadow text-emerald-400' : 'text-zinc-500 hover:text-zinc-300'
              }`}
              title="Average individual daily return over period"
            >
              Daily R/d
            </button>
            <button
              type="button"
              onClick={() => setMetric('avgTrade')}
              className={`px-2 py-1 rounded text-[9.5px] font-mono transition-all font-bold cursor-pointer ${
                metric === 'avgTrade' ? 'bg-zinc-800 text-zinc-100 shadow' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Trade R/t
            </button>
          </div>

          <span className="px-2 py-1.5 bg-zinc-950/80 border border-zinc-850 rounded text-zinc-450 font-bold font-mono">
            {dualInsights?.mappedCount || 0} mapped
          </span>
          {hourlyData.unmappedCount > 0 && (
            <span className="px-2 py-1.5 bg-zinc-950/80 border border-zinc-850 rounded text-zinc-500 font-mono">
              ⚠️ {hourlyData.unmappedCount} missing timestamp
            </span>
          )}
        </div>
        )}
      </div>

      {isHeatmapMinimized ? (
        <div 
          className="py-1 text-center text-zinc-550 hover:text-zinc-350 transition-colors font-mono text-[10.5px] cursor-pointer"
          onClick={() => setIsHeatmapMinimized(false)}
        >
          Heatmap Data Collapsed • Click parent to expand
        </div>
      ) : (
        <>
          {/* Grid Timeline */}
          <div className="space-y-2.5">
        <span className="block text-[10px] font-mono text-zinc-405 uppercase tracking-wider">
          24-Hour Timeline Distribution (System Local Time)
        </span>
        
        <div className="grid grid-cols-4 @xl:grid-cols-6 @2xl:grid-cols-8 @4xl:grid-cols-12 gap-2">
          {hourlyData.hours.map((stat) => {
            const isSelected = selectedHour === stat.hour;
            const tradeCount = stat.tradesList.length;
            const hourStr = String(stat.hour).padStart(2, '0') + ':00';
            const cellStyle = getCellClassName(stat, isSelected);

            return (
              <button
                key={stat.hour}
                type="button"
                onClick={() => setSelectedHour(isSelected ? null : stat.hour)}
                className={`p-2.5 rounded-lg border text-left flex flex-col justify-between min-h-[72px] transition-all cursor-pointer relative ${cellStyle}`}
              >
                <div className="flex justify-between items-center w-full">
                  <span className="text-[10px] font-mono font-bold leading-none">{hourStr}</span>
                  {tradeCount > 0 && (
                    <span className="text-[8.5px] font-mono opacity-80 bg-black/25 px-1 py-0.2 rounded font-semibold">
                      {tradeCount}T
                    </span>
                  )}
                </div>

                <div className="mt-2 text-right">
                  {tradeCount > 0 ? (
                    <div className="leading-tight">
                      <span className="block text-[10.5px] font-mono font-black">
                        {metric === 'total' ? (
                          `${stat.totalR >= 0 ? '+' : ''}${stat.totalR.toFixed(1)}R`
                        ) : metric === 'avgDaily' ? (
                          `${stat.avgDailyReturn >= 0 ? '+' : ''}${stat.avgDailyReturn.toFixed(1)}R/d`
                        ) : (
                          `${stat.avgR >= 0 ? '+' : ''}${stat.avgR.toFixed(1)}R/t`
                        )}
                      </span>
                      <span className="block text-[8px] opacity-70 leading-none font-sans">
                        {stat.winRate.toFixed(0)}% WR
                      </span>
                    </div>
                  ) : (
                    <span className="text-[8.5px] font-mono opacity-40 italic block leading-none">
                      Empty
                    </span>
                  )}
                </div>

                {/* Micro session indicator dot */}
                <span className={`absolute bottom-1.5 left-2 w-1.5 h-1.5 rounded-full ${
                  stat.hour >= 8 && stat.hour <= 15 
                    ? 'bg-amber-400/40' 
                    : stat.hour >= 16 && stat.hour <= 21 
                    ? 'bg-indigo-400/40' 
                    : 'bg-blue-400/40'
                }`} />
              </button>
            );
          })}
        </div>
      </div>

  {/* Legend & Trading Session Guides */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-zinc-950/40 p-3 rounded-lg border border-zinc-850 text-left">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest block font-bold leading-none">Legend:</span>
          <div className="flex items-center gap-1.5 text-[9.5px] text-zinc-400 font-mono">
            <span className="w-2.5 h-2.5 rounded bg-emerald-950/40 border border-emerald-500/50"></span>
            <span>Highly Profitable (&ge;2R)</span>
          </div>
          <div className="flex items-center gap-1.5 text-[9.5px] text-zinc-400 font-mono">
            <span className="w-2.5 h-2.5 rounded bg-rose-950/40 border border-rose-500/50"></span>
            <span>Unprofitable (&le;-2R)</span>
          </div>
          <div className="flex items-center gap-1.5 text-[9.5px] text-zinc-400 font-mono">
            <span className="w-2.5 h-2.5 rounded bg-amber-950/10 border border-amber-900/30"></span>
            <span>Running Active Setups</span>
          </div>
          <div className="flex items-center gap-1.5 text-[9.5px] text-zinc-400 font-mono">
            <span className="w-2.5 h-2.5 rounded bg-zinc-950/20 border border-zinc-850/40"></span>
            <span>No Trades</span>
          </div>
        </div>

        <div className="flex items-center gap-3 text-[9px] font-mono">
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500/40"></span>
            <span className="text-zinc-500">Asian</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500/40"></span>
            <span className="text-zinc-500">London</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500/40"></span>
            <span className="text-zinc-500">NY</span>
          </div>
        </div>
      </div>

        </>
      )}

      {/* Hour Details Panel if selected */}
      {selectedHour !== null && (() => {
        const stat = hourlyData.hours[selectedHour];
        const hourStr = String(selectedHour).padStart(2, '0') + ':00';
        const sessionName = getSessionNameForHour(selectedHour);
        return (
          <div className="bg-zinc-950/50 border border-zinc-800 rounded-lg p-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200 text-left">
            <div className="flex items-center justify-between border-b border-zinc-850 pb-2">
              <div className="flex items-center gap-2">
                <span className="p-1 rounded bg-zinc-900 border border-zinc-800 text-purple-450 font-mono text-[10.5px] font-bold">
                  {hourStr}
                </span>
                <div>
                  <h5 className="text-[12px] font-mono font-bold text-zinc-200">
                    Live Trade Log Cluster - {sessionName} Session
                  </h5>
                  <p className="text-[10px] text-zinc-500 font-sans">
                    Performance stats and individual trade logs mapped inside this hour unit.
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span className="block text-[10px] font-mono text-zinc-400 font-bold">Win Rate: {stat.winRate.toFixed(1)}%</span>
                <span className="block text-[9px] text-zinc-500 font-sans">Total: {stat.tradesList.length} trades</span>
              </div>
            </div>

            {stat.tradesList.length === 0 ? (
              <div className="py-4 text-center text-zinc-550 font-mono text-[11px] leading-relaxed">
                No live trades recorded for {hourStr}. Add active/resolved trades with timestamp parameters to generate cluster mapping.
              </div>
            ) : (
              <div className="grid grid-cols-1 @2xl:grid-cols-2 @4xl:grid-cols-3 gap-3 max-h-[180px] overflow-y-auto pr-1">
                {stat.tradesList.map((t) => {
                  const rVal = t.rMultiple !== undefined ? t.rMultiple : 0;
                  return (
                    <div key={t.id} className="p-2.5 bg-zinc-900 border border-zinc-800/80 rounded-lg flex items-center justify-between text-[11px] font-mono">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <strong className="text-zinc-150">Trade #{t.tradeNumber}</strong>
                          <span className="text-[8px] px-1 bg-zinc-950 text-zinc-400 rounded border border-zinc-850 uppercase font-bold">
                            {t.direction}
                          </span>
                        </div>
                        <span className="block text-[10px] text-zinc-500 font-sans leading-none">
                          {t.pair} • {t.date} {t.time || ''}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className={`block text-xs font-black leading-none ${
                          t.status === 'won' ? 'text-emerald-400' : t.status === 'lost' ? 'text-rose-455' : t.status === 'active' ? 'text-amber-400 animate-pulse' : 'text-zinc-500'
                        }`}>
                          {rVal >= 0 ? '+' : ''}{rVal.toFixed(1)}R
                        </span>
                        <span className="block text-[8px] uppercase tracking-wide opacity-50 mt-0.5 font-bold">
                          {t.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* Advanced Double Window Insights Panel with Interactive Header Wrapper */}
      {dualInsights && (
        <div id="live-operational-edges-panel" className="p-5 bg-zinc-950/40 border border-zinc-850 rounded-xl text-left space-y-4 mt-6">
          <div 
            className="flex items-center justify-between cursor-pointer select-none group/title"
            onClick={() => setIsEdgesMinimized(!isEdgesMinimized)}
          >
            <span className="text-[9.5px] font-bold font-mono text-zinc-400 uppercase tracking-widest flex items-center gap-1.5 focus:outline-none">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
              <div className="flex items-center gap-1">
                <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-400 group-hover/title:text-white ${isEdgesMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
                <span>Operational Edges & Optimal Continuous Windows (Interactive)</span>
              </div>
            </span>
            {isEdgesMinimized && (
              <span className="text-[9px] font-mono text-zinc-500 bg-zinc-900 border border-zinc-805 px-1.5 py-0.5 rounded animate-in fade-in">
                Click to expand
              </span>
            )}
          </div>

          {!isEdgesMinimized && (
            <div className="grid grid-cols-1 @2xl:grid-cols-2 gap-4 animate-in fade-in duration-200">
              {/* Best continuous 3hr window block */}
              {dualInsights.best && (
                <div className="bg-zinc-900/40 border border-zinc-850/60 rounded-xl p-4 text-left space-y-3 flex flex-col justify-between hover:border-emerald-900/30 transition-all">
                  <div className="space-y-3">
                    <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-mono font-bold uppercase tracking-wide">
                      <Sparkles className="w-4 h-4 text-emerald-400" />
                      <span>Peak Performance Node (Live)</span>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] font-mono text-zinc-400 flex justify-between">
                        <span>Optimal Hour Span:</span>
                        <span className="text-emerald-300 font-bold">
                          {String(dualInsights.best.startHour).padStart(2, '0')}:00 - {String(dualInsights.best.endHour).padStart(2, '0')}:00
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400 flex justify-between">
                        <span>Accrued Profit:</span>
                        <span className="text-emerald-400 font-black">+{dualInsights.best.totalR.toFixed(2)} R</span>
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400 flex justify-between">
                        <span>Win Rate inside Span:</span>
                        <span className="text-zinc-200 font-semibold">{dualInsights.best.winRate.toFixed(1)}%</span>
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400 flex justify-between">
                        <span>Span Sample Size:</span>
                        <span className="text-zinc-300 font-medium">{dualInsights.best.tradesList.length} trades</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-zinc-900 flex justify-between items-center mt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setModalWindow(dualInsights.best);
                        setModalType('best');
                      }}
                      className="text-[9px] font-mono text-emerald-400 hover:text-emerald-300 font-bold uppercase tracking-wider flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <span>Analyze Window Equity</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}

              {/* Worst continuous 3hr window block */}
              {dualInsights.worst && (
                <div className="bg-zinc-900/40 border border-zinc-850/60 rounded-xl p-4 text-left space-y-3 flex flex-col justify-between hover:border-rose-900/30 transition-all">
                  <div className="space-y-3">
                    <div className="flex items-center gap-1.5 text-rose-455 text-xs font-mono font-bold uppercase tracking-wide">
                      <TrendingDown className="w-4 h-4 text-rose-400" />
                      <span>Cease-Fire Danger Span (Live)</span>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] font-mono text-zinc-400 flex justify-between">
                        <span>Drawdown Hour Span:</span>
                        <span className="text-rose-400 font-bold">
                          {String(dualInsights.worst.startHour).padStart(2, '0')}:00 - {String(dualInsights.worst.endHour).padStart(2, '0')}:00
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400 flex justify-between">
                        <span>Accrued Loss:</span>
                        <span className="text-rose-450 font-black">{dualInsights.worst.totalR.toFixed(2)} R</span>
                      </div>
                      <div className="text-[10px] font-mono text-zinc-405 flex justify-between">
                        <span>Win Rate inside Span:</span>
                        <span className="text-zinc-200 font-semibold">{dualInsights.worst.winRate.toFixed(1)}%</span>
                      </div>
                      <div className="text-[10px] font-mono text-zinc-404 flex justify-between">
                        <span>Span Sample Size:</span>
                        <span className="text-zinc-300 font-medium">{dualInsights.worst.tradesList.length} trades</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-zinc-900 flex justify-between items-center mt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setModalWindow(dualInsights.worst);
                        setModalType('worst');
                      }}
                      className="text-[9px] font-mono text-rose-400 hover:text-rose-350 font-bold uppercase tracking-wider flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <span>Analyze Window Equity</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Recharts Modal popup for continuous sliding curves */}
      {modalWindow && (
        <ModalPortal><div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 text-left font-mono">
          <div className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl animate-in scale-in duration-150">
            {/* Modal Header */}
            <div className={`p-4 flex items-center justify-between border-b ${
              modalType === 'best' 
                ? 'border-emerald-500/20 bg-emerald-950/15' 
                : 'border-rose-500/20 bg-rose-950/15'
            }`}>
              <div className="flex items-center gap-2">
                <Layers className={`w-4 h-4 ${modalType === 'best' ? 'text-emerald-400' : 'text-rose-400'}`} />
                <div>
                  <h4 className="text-xs font-mono font-bold text-zinc-200 uppercase tracking-wider">
                    Span Equity Distribution Model
                  </h4>
                  <span className="text-[10px] text-zinc-450">
                    {String(modalWindow.startHour).padStart(2, '0')}:00 - {String(modalWindow.endHour).padStart(2, '0')}:00 Continuous Range
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalWindow(null);
                  setModalType(null);
                }}
                className="p-1.5 text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal content details */}
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[10px] text-zinc-400 font-mono">
                <div className="bg-zinc-900/60 p-2.5 rounded-lg border border-zinc-850">
                  <span className="block text-[8px] uppercase tracking-wider text-zinc-500 mb-0.5">Continuous Value</span>
                  <strong className={`text-xs ${modalWindow.totalR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {modalWindow.totalR >= 0 ? '+' : ''}{modalWindow.totalR.toFixed(2)} R
                  </strong>
                </div>
                <div className="bg-zinc-900/60 p-2.5 rounded-lg border border-zinc-850">
                  <span className="block text-[8px] uppercase tracking-wider text-zinc-500 mb-0.5">Sample Density</span>
                  <strong className="text-xs text-zinc-200">
                    {modalWindow.tradesList.length} Trades
                  </strong>
                </div>
                <div className="bg-zinc-900/60 p-2.5 rounded-lg border border-zinc-850">
                  <span className="block text-[8px] uppercase tracking-wider text-zinc-500 mb-0.5">Win Rate</span>
                  <strong className="text-xs text-zinc-200">
                    {modalWindow.winRate.toFixed(1)}%
                  </strong>
                </div>
                <div className="bg-zinc-900/60 p-2.5 rounded-lg border border-zinc-850 overflow-hidden">
                  <span className="block text-[8px] uppercase tracking-wider text-zinc-500 mb-0.5 text-ellipsis whitespace-nowrap">
                    {modalType === 'best' ? 'Best Day (Avg)' : 'Worst Day (Avg)'}
                  </span>
                  <strong className={`text-[11px] font-bold ${modalType === 'best' ? 'text-emerald-410' : 'text-rose-410'} block truncate`}>
                    {modalType === 'best' 
                      ? `${modalWindow.bestDay} (${modalWindow.bestDayR >= 0 ? '+' : ''}${modalWindow.bestDayR.toFixed(1)}R/d)` 
                      : `${modalWindow.worstDay} (${modalWindow.worstDayR.toFixed(1)}R/d)`
                    }
                  </strong>
                </div>
              </div>

              {/* Chart */}
              <div className="h-44 bg-zinc-900/35 border border-zinc-850 rounded-xl p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartPoints} margin={{ top: 5, right: 10, left: -25, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" opacity={0.4} />
                    <XAxis 
                      dataKey="index" 
                      stroke="#52525b" 
                      fontSize={9} 
                      fontFamily="JetBrains Mono"
                      tickLine={false}
                    />
                    <YAxis 
                      stroke="#52525b" 
                      fontSize={9} 
                      fontFamily="JetBrains Mono"
                      tickLine={false}
                    />
                    <Tooltip content={<CustomTooltip />} cursor={{ stroke: '#52525b', strokeWidth: 1 }} />
                    <Line 
                      type="monotone" 
                      dataKey="cumulativeR" 
                      stroke={modalType === 'best' ? '#10b981' : '#f43f5e'} 
                      strokeWidth={2.5} 
                      dot={{ r: 3, strokeWidth: 1 }}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {/* Day metrics analysis */}
              <div className="grid grid-cols-2 gap-3 text-[10.5px]">
                {modalWindow.bestDay !== 'None' && (
                  <div className="bg-emerald-950/10 border border-emerald-500/10 p-2.5 rounded-lg text-left">
                    <span className="block text-[8px] uppercase tracking-wider text-emerald-500/70 font-bold">Strongest Session day</span>
                    <div className="flex justify-between items-center mt-1">
                      <span className="text-zinc-250 font-bold">{modalWindow.bestDay}</span>
                      <span className="text-emerald-400 font-mono font-black">+{modalWindow.bestDayR.toFixed(1)}R</span>
                    </div>
                  </div>
                )}
                {modalWindow.worstDay !== 'None' && (
                  <div className="bg-rose-950/10 border border-rose-500/10 p-2.5 rounded-lg text-left">
                    <span className="block text-[8px] uppercase tracking-wider text-rose-500/70 font-bold">Weakest Session Day</span>
                    <div className="flex justify-between items-center mt-1">
                      <span className="text-zinc-250 font-bold">{modalWindow.worstDay}</span>
                      <span className="text-rose-450 font-mono font-black">{modalWindow.worstDayR.toFixed(1)}R</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div></ModalPortal>
      )}
    </div>
  );
};
