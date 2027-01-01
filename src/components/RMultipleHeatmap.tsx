import { ModalPortal } from './ModalPortal';
import React, { useState, useMemo } from 'react';
import { BacktestTrade } from '../types';
import { 
  Clock, 
  TrendingUp, 
  TrendingDown, 
  Info, 
  Sparkles, 
  X, 
  ArrowRight,
  ChevronDown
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

interface HourStat {
  hour: number;
  tradesList: BacktestTrade[];
  totalR: number;
  avgR: number;
  winCount: number;
  lossCount: number;
  beCount: number;
  winRate: number;
  avgDailyReturn: number;
}

interface DayPerformance {
  day: string;
  avgDailyR: number;
  winRate: number;
  totalTrades: number;
}

interface WindowInsight {
  startHour: number;
  endHour: number;
  tradesList: BacktestTrade[];
  totalR: number;
  winRate: number;
  bestDay: string;
  bestDayR: number;
  worstDay: string;
  worstDayR: number;
  bestDays: DayPerformance[];
  worstDays: DayPerformance[];
}

interface ChartPoint {
  index: number;
  tradeNum: number;
  pair: string;
  dateString: string;
  rVal: number;
  cumulativeR: number;
  outcome: string;
}

export interface HourlyHeatmapGridProps {
  trades: BacktestTrade[];
  isHeatmapMinimized: boolean;
  setIsHeatmapMinimized: (val: boolean) => void;
}

export const HourlyHeatmapGrid: React.FC<HourlyHeatmapGridProps> = ({
  trades,
  isHeatmapMinimized,
  setIsHeatmapMinimized
}) => {
  const [selectedDayFilter, setSelectedDayFilter] = useState<string>('All');
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [metric, setMetric] = useState<'total' | 'avgDaily' | 'avgTrade'>('total');

  const getDayOfWeek = (dateStr?: string): string => {
    if (!dateStr) return 'Unknown';
    const date = new Date(dateStr + 'T00:00:00');
    if (isNaN(date.getTime())) return 'Unknown';
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[date.getDay()];
  };

  const filteredTrades = useMemo(() => {
    if (selectedDayFilter === 'All') return trades;
    return trades.filter(t => getDayOfWeek(t.date) === selectedDayFilter);
  }, [trades, selectedDayFilter]);

  const getTradeHour = (t: BacktestTrade): number | null => {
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

  const hourlyData = useMemo(() => {
    const data: Record<number, HourStat> = {};
    for (let h = 0; h < 24; h++) {
      data[h] = {
        hour: h,
        tradesList: [],
        totalR: 0,
        avgR: 0,
        winCount: 0,
        lossCount: 0,
        beCount: 0,
        winRate: 0,
        avgDailyReturn: 0,
      };
    }

    let unmappedCount = 0;

    filteredTrades.forEach(t => {
      const hour = getTradeHour(t);
      if (hour !== null) {
        let rVal = 0;
        if (t.rMultiple !== undefined && t.rMultiple !== '') {
          rVal = typeof t.rMultiple === 'number' ? t.rMultiple : parseFloat(t.rMultiple);
          if (isNaN(rVal)) rVal = 0;
        }

        const normTrade = {
          ...t,
          tradeNumber: t.tradeNumber || 1,
          id: t.id || Math.random().toString(),
          pair: t.pair || t.asset || 'N/A',
          direction: t.direction as 'long' | 'short',
          outcome: t.outcome as 'win' | 'loss' | 'breakeven' | 'active' | '',
          rMultiple: rVal,
          date: t.date || ''
        };

        data[hour].tradesList.push(normTrade as any);
        data[hour].totalR += rVal;
        
        if (t.outcome === 'win') {
          data[hour].winCount++;
        } else if (t.outcome === 'loss') {
          data[hour].lossCount++;
        } else if (t.outcome === 'breakeven') {
          data[hour].beCount++;
        }
      } else {
        unmappedCount++;
      }
    });

    const uniqueDatesSet = new Set(filteredTrades.map(t => t.date).filter(Boolean));
    const uniqueDatesCount = Math.max(1, uniqueDatesSet.size);

    const activeHoursList: HourStat[] = [];
    for (let h = 0; h < 24; h++) {
      const item = data[h];
      const totalOutcomes = item.winCount + item.lossCount;
      item.winRate = totalOutcomes > 0 ? (item.winCount / totalOutcomes) * 100 : 0;
      item.avgR = item.tradesList.length > 0 ? item.totalR / item.tradesList.length : 0;
      item.avgDailyReturn = item.totalR / uniqueDatesCount;
      activeHoursList.push(item);
    }

    return {
      hours: activeHoursList,
      unmappedCount,
      uniqueDatesCount
    };
  }, [filteredTrades]);

  const dualInsights = useMemo(() => {
    return {
      mappedCount: filteredTrades.length - hourlyData.unmappedCount
    };
  }, [filteredTrades, hourlyData.unmappedCount]);

  const getSessionNameForHour = (hour: number): string => {
    if (hour >= 8 && hour <= 15) return 'London';
    if (hour >= 16 && hour <= 21) return 'NY (New York)';
    return 'Asian';
  };

  const getCellClassName = (stat: HourStat, isSelected: boolean) => {
    const count = stat.tradesList.length;
    if (count === 0) {
      return isSelected 
        ? 'bg-zinc-950 border-zinc-700 text-zinc-500 scale-[1.02]' 
        : 'bg-zinc-955/20 border-zinc-900 text-zinc-600 hover:border-zinc-800';
    }

    const val = metric === 'total' 
      ? stat.totalR 
      : metric === 'avgDaily' 
      ? stat.avgDailyReturn 
      : stat.avgR;

    if (val >= 2.0) {
      return isSelected
        ? 'bg-emerald-950/60 border-emerald-400 text-emerald-200 ring-2 ring-emerald-500/50 scale-[1.035] shadow-md shadow-emerald-900/10'
        : 'bg-emerald-950/20 border-emerald-900/40 text-emerald-300 hover:border-emerald-605/50 hover:bg-emerald-950/30';
    } else if (val >= 0.5) {
      return isSelected
        ? 'bg-emerald-950/40 border-emerald-550 text-emerald-250 ring-2 ring-emerald-500/30 scale-[1.02] shadow-md'
        : 'bg-emerald-950/10 border-emerald-950 text-emerald-400/90 hover:border-emerald-800/30 hover:bg-emerald-950/20';
    } else if (val <= -2.0) {
      return isSelected
        ? 'bg-rose-955/65 border-rose-455 text-rose-150 ring-2 ring-rose-500/50 scale-[1.035] shadow-md shadow-rose-900/10'
        : 'bg-rose-955/15 border-rose-900/40 text-rose-350 hover:border-rose-605/50 hover:bg-rose-955/30';
    } else if (val <= -0.5) {
      return isSelected
        ? 'bg-rose-955/40 border-rose-550 text-rose-250 ring-2 ring-rose-500/30 scale-[1.02] shadow-md'
        : 'bg-rose-955/10 border-rose-950 text-rose-400/90 hover:border-rose-800/30 hover:bg-rose-955/20';
    } else {
      return isSelected
        ? 'bg-zinc-850 border-zinc-550 text-zinc-200 scale-[1.015] shadow'
        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-850/50';
    }
  };

  return (
    <div id="rmultiple-heatmap-block" className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 shadow-lg space-y-6 relative text-left">
      <div className="flex flex-col @5xl:flex-row @5xl:items-center justify-between gap-3 border-b border-zinc-800/60 pb-3">
        <div>
          <div 
            className="flex items-center gap-2 cursor-pointer select-none group/title"
            onClick={() => setIsHeatmapMinimized(!isHeatmapMinimized)}
          >
            <button
              type="button"
              className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center mr-0.5"
              title={isHeatmapMinimized ? "Expand Heatmap" : "Minimize Heatmap"}
            >
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 ${isHeatmapMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
            </button>
            <Clock className="w-4 h-4 text-emerald-400" />
            <h4 className="text-zinc-200 text-xs font-mono font-bold uppercase tracking-wider group-hover/title:text-zinc-100 transition-colors">
              Results by hour
            </h4>
          </div>
          <p className="text-[11px] text-zinc-550 font-sans pl-6">
            Analyzes optimal trading windows by clustering backtest trade performance by executable hours.
          </p>
        </div>
        {!isHeatmapMinimized && (
          <div className="flex items-center gap-2 shrink-0 flex-wrap animate-in fade-in">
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
                      isSelected ? 'bg-emerald-500/25 text-emerald-350 border border-emerald-500/30' : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
                    }`}
                    title={d === 'All' ? 'Select All Days' : `Show only ${d}s`}
                  >
                    {abbreviate}
                  </button>
                );
              })}
            </div>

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
                  metric === 'avgDaily' ? 'bg-zinc-805 text-zinc-100 shadow text-emerald-400' : 'text-zinc-500 hover:text-zinc-300'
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

            <div className="text-[10px] font-mono text-zinc-450 bg-zinc-955 px-2.5 py-1.5 rounded-lg border border-zinc-800 flex items-center gap-1.5 shrink-0 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
              <span>Mapped: {dualInsights ? dualInsights.mappedCount : 0} Trades</span>
              {hourlyData.unmappedCount > 0 && (
                <span className="text-zinc-505">({hourlyData.unmappedCount} unmapped)</span>
              )}
            </div>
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
          <div>
            <span className="block text-[9px] uppercase font-mono text-zinc-500 mb-3 font-bold tracking-wider">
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
                        <span className="text-[8.5px] font-mono opacity-80 bg-black/25 px-1 py-0.2 rounded font-semibold animate-pulse">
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

          <div className="flex flex-wrap items-center justify-between gap-4 bg-zinc-955/40 p-3 rounded-lg border border-zinc-850 text-left">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest block font-bold leading-none">Legend:</span>
              <div className="flex items-center gap-1.5 text-[9.5px] text-zinc-400 font-mono">
                <span className="w-2.5 h-2.5 rounded bg-emerald-950/40 border border-emerald-555/50"></span>
                <span>Highly Profitable (&ge;2R)</span>
              </div>
              <div className="flex items-center gap-1.5 text-[9.5px] text-zinc-400 font-mono">
                <span className="w-2.5 h-2.5 rounded bg-rose-955/40 border border-rose-555/50"></span>
                <span>Unprofitable (&le;-2R)</span>
              </div>
              <div className="flex items-center gap-1.5 text-[9.5px] text-zinc-400 font-mono">
                <span className="w-2.5 h-2.5 rounded bg-zinc-955/20 border border-zinc-850/40"></span>
                <span>No Trades</span>
              </div>
            </div>

            <div className="flex items-center gap-3 text-[9px] font-mono">
              <div className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-400"></span>
                <span className="text-zinc-550">Asian</span>
              </div>
              <div className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                <span className="text-zinc-550">London</span>
              </div>
              <div className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-400"></span>
                <span className="text-zinc-555">NY</span>
              </div>
            </div>
          </div>
        </>
      )}

      {selectedHour !== null && (() => {
        const stat = hourlyData.hours[selectedHour];
        const hourStr = String(selectedHour).padStart(2, '0') + ':00';
        const sessionName = getSessionNameForHour(selectedHour);
        return (
          <div className="bg-zinc-955/50 border border-zinc-800 rounded-lg p-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200 text-left">
            <div className="flex items-center justify-between border-b border-zinc-850 pb-2">
              <div className="flex items-center gap-2">
                <span className="p-1 rounded bg-zinc-900 border border-zinc-800 text-emerald-450 font-mono text-[10.5px] font-bold">
                  {hourStr}
                </span>
                <div>
                  <h5 className="text-[12px] font-mono font-bold text-zinc-200">
                    Trade Log Cluster - {sessionName} Session
                  </h5>
                  <p className="text-[10px] text-zinc-505 font-sans">
                    View performance and specific trades mapped inside this specific hour block.
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span className="block text-[10px] font-mono text-zinc-400 font-bold">Win Rate: {stat.winRate.toFixed(1)}%</span>
                <span className="block text-[9px] text-zinc-505 font-sans">Total: {stat.tradesList.length} trades</span>
              </div>
            </div>

            {stat.tradesList.length === 0 ? (
              <div className="py-4 text-center text-zinc-555 font-mono text-[11px] leading-relaxed">
                No trades recorded for {hourStr}. Add chronological trade executions with timestamp parameters to generate cluster mapping.
              </div>
            ) : (
              <div className="grid grid-cols-1 @2xl:grid-cols-2 @4xl:grid-cols-3 gap-3 max-h-[180px] overflow-y-auto pr-1">
                {stat.tradesList.map((t: any) => {
                  let rVal = t.rMultiple;
                  return (
                    <div key={t.id} className="p-2.5 bg-zinc-900 border border-zinc-800/80 rounded-lg flex items-center justify-between text-[11px] font-mono">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <strong className="text-zinc-150">Trade #{t.tradeNumber}</strong>
                          <span className="text-[9px] px-1 bg-zinc-950 text-zinc-400 rounded border border-zinc-850 uppercase">
                            {t.direction}
                          </span>
                        </div>
                        <span className="block text-[10px] text-zinc-505 font-sans leading-none">
                          {t.pair || 'Any Pair'} • {t.date || 'No Date'} {t.time}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className={`block text-xs font-black leading-none ${
                          t.outcome === 'win' ? 'text-emerald-400' : t.outcome === 'loss' ? 'text-rose-455' : 'text-zinc-505'
                        }`}>
                          {rVal >= 0 ? '+' : ''}{rVal.toFixed(1)}R
                        </span>
                        <span className="block text-[8px] uppercase tracking-wide opacity-50 mt-0.5 animate-pulse">
                          {t.outcome || 'No outcome'}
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
    </div>
  );
};

export interface OperationalEdgesProps {
  trades: BacktestTrade[];
  isEdgesMinimized: boolean;
  setIsEdgesMinimized: (val: boolean) => void;
}

export const OperationalEdges: React.FC<OperationalEdgesProps> = ({
  trades,
  isEdgesMinimized,
  setIsEdgesMinimized
}) => {
  const [bestRank, setBestRank] = useState<number>(1);
  const [worstRank, setWorstRank] = useState<number>(1);
  const [modalWindow, setModalWindow] = useState<WindowInsight | null>(null);
  const [modalType, setModalType] = useState<'best' | 'worst' | null>(null);
  const [modalViewMode, setModalViewMode] = useState<'all' | 'day'>('all');

  const getDayOfWeek = (dateStr?: string): string => {
    if (!dateStr) return 'Unknown';
    const date = new Date(dateStr + 'T00:00:00');
    if (isNaN(date.getTime())) return 'Unknown';
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[date.getDay()];
  };

  const getTradeHour = (t: BacktestTrade): number | null => {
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

  const normalizedTrades = useMemo(() => {
    return trades.map(t => {
      let rVal = 0;
      if (t.rMultiple !== undefined && t.rMultiple !== '') {
        rVal = typeof t.rMultiple === 'number' ? t.rMultiple : parseFloat(t.rMultiple);
      }
      return {
        id: t.id,
        tradeNumber: t.tradeNumber || 1,
        pair: t.pair || t.asset || 'N/A',
        direction: t.direction,
        outcome: t.outcome,
        rMultiple: isNaN(rVal) ? 0 : rVal,
        date: t.date || '',
        time: t.time
      };
    }).filter(t => !!t.date);
  }, [trades]);

  const hourlyData = useMemo(() => {
    const data: Record<number, HourStat> = {};
    for (let h = 0; h < 24; h++) {
      data[h] = {
        hour: h,
        tradesList: [],
        totalR: 0,
        avgR: 0,
        winCount: 0,
        lossCount: 0,
        beCount: 0,
        winRate: 0,
        avgDailyReturn: 0,
      };
    }

    normalizedTrades.forEach(t => {
      const hour = getTradeHour(t);
      if (hour !== null) {
        data[hour].tradesList.push(t as any);
        data[hour].totalR += t.rMultiple;
        
        if (t.outcome === 'win') {
          data[hour].winCount++;
        } else if (t.outcome === 'loss') {
          data[hour].lossCount++;
        } else if (t.outcome === 'breakeven') {
          data[hour].beCount++;
        }
      }
    });

    const uniqueDatesCount = Math.max(1, new Set(normalizedTrades.map(t => t.date)).size);

    const list: HourStat[] = [];
    for (let h = 0; h < 24; h++) {
      const item = data[h];
      const outcomes = item.winCount + item.lossCount;
      item.winRate = outcomes > 0 ? (item.winCount / outcomes) * 105 : 0;
      item.avgR = item.tradesList.length > 0 ? item.totalR / item.tradesList.length : 0;
      item.avgDailyReturn = item.totalR / uniqueDatesCount;
      list.push(item);
    }

    return {
      hours: list,
      uniqueDatesCount
    };
  }, [normalizedTrades]);

  const slidingWindows = useMemo(() => {
    const windowsList: WindowInsight[] = [];
    
    for (let start = 0; start < 24; start++) {
      const end = (start + 3) % 24;
      
      const windowTrades: any[] = [];
      for (let offset = 0; offset < 3; offset++) {
        const currHour = (start + offset) % 24;
        windowTrades.push(...hourlyData.hours[currHour].tradesList);
      }

      let winCount = 0;
      let totalRSum = 0;
      let outcomeTrades = 0;
      const daysPerfMap: Record<string, { totalR: number; count: number }> = {};

      windowTrades.forEach(t => {
        totalRSum += t.rMultiple;
        if (t.outcome === 'win') winCount++;
        if (t.outcome === 'win' || t.outcome === 'loss') outcomeTrades++;
        
        const d = getDayOfWeek(t.date);
        if (!daysPerfMap[d]) {
          daysPerfMap[d] = { totalR: 0, count: 0 };
        }
        daysPerfMap[d].totalR += t.rMultiple;
        daysPerfMap[d].count++;
      });

      const bestDays: DayPerformance[] = [];
      const worstDays: DayPerformance[] = [];

      Object.entries(daysPerfMap).forEach(([dayName, data]) => {
        const payload = {
          day: dayName,
          avgDailyR: data.totalR / Math.max(1, hourlyData.uniqueDatesCount),
          winRate: data.count > 0 ? (windowTrades.filter(tr => getDayOfWeek(tr.date) === dayName && tr.outcome === 'win').length / Math.max(1, windowTrades.filter(tr => getDayOfWeek(tr.date) === dayName && (tr.outcome === 'win' || tr.outcome === 'loss')).length)) * 100 : 0,
          totalTrades: data.count
        };
        bestDays.push(payload);
        worstDays.push(payload);
      });

      bestDays.sort((a, b) => b.avgDailyR - a.avgDailyR);
      worstDays.sort((a, b) => a.avgDailyR - b.avgDailyR);

      windowsList.push({
        startHour: start,
        endHour: end,
        tradesList: windowTrades,
        totalR: totalRSum,
        winRate: outcomeTrades > 0 ? (winCount / outcomeTrades) * 100 : 0,
        bestDay: bestDays[0]?.day || 'Unknown',
        bestDayR: bestDays[0]?.avgDailyR || 0,
        worstDay: worstDays[0]?.day || 'Unknown',
        worstDayR: worstDays[0]?.avgDailyR || 0,
        bestDays,
        worstDays
      });
    }

    return windowsList;
  }, [hourlyData, normalizedTrades]);

  const dualInsights = useMemo(() => {
    const activeWindows = slidingWindows.filter(w => w.tradesList.length > 0);
    
    if (activeWindows.length === 0) {
      return {
        profitableWindows: [],
        unprofitableWindows: [],
        best: null,
        worst: null,
        bestRank,
        worstRank,
        mappedCount: 0
      };
    }

    const profitableWindows = [...activeWindows].sort((a, b) => b.totalR - a.totalR);
    let unprofitableWindows = [...activeWindows]
      .filter(w => w.totalR < 0)
      .sort((a, b) => a.totalR - b.totalR);

    if (unprofitableWindows.length === 0) {
      unprofitableWindows = [...activeWindows].sort((a, b) => a.totalR - b.totalR);
    }

    return {
      profitableWindows,
      unprofitableWindows,
      best: profitableWindows[0] || null,
      worst: unprofitableWindows[0] || null,
      bestRank,
      worstRank,
      mappedCount: normalizedTrades.length
    };
  }, [slidingWindows, normalizedTrades.length, bestRank, worstRank]);

  const modalData = useMemo(() => {
    if (!modalWindow || !modalType) return null;

    const rank = modalType === 'best' ? bestRank : worstRank;
    const daysList = modalType === 'best' ? modalWindow.bestDays : modalWindow.worstDays;
    const selectedDayPerf = daysList && daysList[rank - 1];

    if (modalViewMode === 'all' || !selectedDayPerf) {
      let cumulative = 0;
      const pts = modalWindow.tradesList.map((t, idx) => {
        let rVal = typeof t.rMultiple === 'number' ? t.rMultiple : 0;
        cumulative += rVal;
        return {
          index: idx + 1,
          tradeNum: t.tradeNumber,
          pair: t.pair || 'Any Pair',
          dateString: `${t.date || 'No Date'} ${t.time || ''}`,
          rVal,
          cumulativeR: Number(cumulative.toFixed(2)),
          outcome: t.outcome || 'breakeven'
        };
      });

      return {
        title: `Window Equity Progression: ${String(modalWindow.startHour).padStart(2, '0')}:00 to ${String(modalWindow.endHour).padStart(2, '0')}:00 local time`,
        subtext: `Chronological cumulative R progression mapping all ${modalWindow.tradesList.length} recorded trades executed specifically during this 3-hour period.`,
        totalTrades: modalWindow.tradesList.length,
        winRate: modalWindow.winRate,
        netYield: modalWindow.totalR,
        dayLabel: modalType === 'best' ? 'Best Day (Avg)' : 'Worst Day (Avg)',
        dayValue: modalType === 'best'
          ? `${modalWindow.bestDay} (${modalWindow.bestDayR >= 0 ? '+' : ''}${modalWindow.bestDayR.toFixed(1)}R/d)`
          : `${modalWindow.worstDay} (${modalWindow.worstDayR.toFixed(1)}R/d)`,
        chartPoints: pts,
        dayName: 'All Days',
        isDaySpecific: false
      };
    }

    const filtered = normalizedTrades.filter(t => getDayOfWeek(t.date) === selectedDayPerf.day)
      .sort((a, b) => {
        const dateA = a.date || '';
        const dateB = b.date || '';
        if (dateA !== dateB) return dateA.localeCompare(dateB);
        const timeA = a.time || '00:00';
        const timeB = b.time || '00:00';
        return timeA.localeCompare(timeB);
      });

    let winCount = 0;
    let totalOutcomes = 0;
    let cumulative = 0;

    const pts = filtered.map((t, idx) => {
      let rVal = typeof t.rMultiple === 'number' ? t.rMultiple : 0;
      cumulative += rVal;

      if (t.outcome === 'win') winCount++;
      if (t.outcome === 'win' || t.outcome === 'loss') totalOutcomes++;

      return {
        index: idx + 1,
        tradeNum: t.tradeNumber,
        pair: t.pair || 'Any Pair',
        dateString: `${t.date || 'No Date'} ${t.time || ''}`,
        rVal,
        cumulativeR: Number(cumulative.toFixed(2)),
        outcome: t.outcome || 'breakeven'
      };
    });

    return {
      title: `${selectedDayPerf.day} Session Overlay - Sliding Limit`,
      subtext: `Consolidated calendar path displaying chronological progression filter specifically under ${selectedDayPerf.day}s.`,
      totalTrades: selectedDayPerf.totalTrades,
      winRate: selectedDayPerf.winRate,
      netYield: selectedDayPerf.avgDailyR * hourlyData.uniqueDatesCount,
      dayLabel: 'Single Session Yield',
      dayValue: `${selectedDayPerf.avgDailyR >= 0 ? '+' : ''}${selectedDayPerf.avgDailyR.toFixed(1)} R/d`,
      chartPoints: pts,
      dayName: selectedDayPerf.day,
      isDaySpecific: true
    };
  }, [modalWindow, modalType, bestRank, worstRank, modalViewMode, normalizedTrades, hourlyData.uniqueDatesCount]);

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload as ChartPoint;
      return (
        <div className="bg-zinc-950 border border-zinc-800 p-2.5 rounded-xl text-left space-y-1 font-mono text-[10.5px] shadow-xl text-zinc-300">
          <div className="flex justify-between items-center gap-2 border-b border-zinc-850 pb-1">
            <strong>Trade #{data.tradeNum}</strong>
            <span className={`px-1 rounded uppercase text-[8.5px] font-bold ${
              data.outcome === 'win' ? 'bg-emerald-950/80 text-emerald-420 border border-emerald-900/50' : data.outcome === 'loss' ? 'bg-rose-955/80 text-rose-420 border border-rose-900/50' : 'bg-zinc-900 text-zinc-400'
            }`}>
              {data.outcome}
            </span>
          </div>
          <div>Pair: <span className="text-zinc-100 font-bold">{data.pair}</span></div>
          <div>Date: <span className="text-zinc-450">{data.dateString}</span></div>
          <div className="pt-0.5 border-t border-zinc-850/60 mt-1 flex justify-between">
            <span>Result:</span>
            <span className={data.rVal >= 0 ? 'text-emerald-400 font-extrabold' : 'text-rose-450 font-extrabold'}>
              {data.rVal >= 0 ? '+' : ''}{data.rVal.toFixed(1)} R
            </span>
          </div>
          <div className="flex justify-between font-bold text-zinc-100">
            <span>Accrued path:</span>
            <span>{data.cumulativeR.toFixed(1)} R</span>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div id="backtest-operational-edges-panel" className="p-5 bg-zinc-900 border border-zinc-800 rounded-xl text-left space-y-4 w-full">
      <div 
        className="flex items-center justify-between cursor-pointer select-none group/title"
        onClick={() => setIsEdgesMinimized(!isEdgesMinimized)}
      >
        <span className="text-[9.5px] font-bold font-mono text-zinc-400 uppercase tracking-widest flex items-center gap-1.5 focus:outline-none">
          <Sparkles className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
          <div className="flex items-center gap-1">
            <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-400 group-hover/title:text-white ${isEdgesMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
            <span>Best and worst hours</span>
          </div>
        </span>
        {isEdgesMinimized && (
          <span className="text-[9px] font-mono text-zinc-500 bg-zinc-900 border border-zinc-805 px-1.5 py-0.5 rounded animate-in fade-in">
            Click to expand
          </span>
        )}
      </div>

      {!isEdgesMinimized && (
        <div className="grid grid-cols-1 @4xl:grid-cols-2 gap-6 pt-1">
          {dualInsights.best ? (
            <div id="optimal-window-insight" className="space-y-4 bg-zinc-900/40 border border-zinc-850/60 p-4 rounded-xl flex flex-col justify-between hover:border-emerald-950/30 transition-all">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-zinc-800/85 pb-2">
                  <div className="flex items-center gap-2 text-emerald-400 font-mono text-[11.5px] font-bold">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    <span>Best Trading Window</span>
                  </div>
                  <span className="px-2 py-0.5 bg-emerald-915 text-emerald-450 font-mono text-[9px] rounded-md font-black border border-emerald-900/50">
                    +{dualInsights.best.totalR.toFixed(1)}R Cumulative
                  </span>
                </div>

                <div className="flex flex-col gap-2 bg-zinc-950/40 p-3 rounded-xl border border-zinc-900/60 w-full font-mono">
                  <div className="flex justify-between items-center @xl:px-1">
                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-bold">Select Day Rank:</span>
                    <span className="text-[9px] text-emerald-400 font-bold uppercase tracking-wide">Interactive Controls</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[1, 2, 3].map((r) => {
                      const dayPerf = dualInsights.best?.bestDays[r - 1];
                      const isDisabled = !dayPerf;
                      const isSelected = bestRank === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setBestRank(r)}
                          className={`min-h-[44px] px-2 py-1.5 rounded-lg text-center transition-all duration-150 active:scale-95 touch-manipulation cursor-pointer flex flex-col items-center justify-center border font-bold ${
                            isSelected
                              ? 'bg-emerald-500 text-black border-emerald-400 font-black shadow-md'
                              : isDisabled
                              ? 'opacity-20 cursor-not-allowed bg-zinc-900 border-zinc-850 text-zinc-650'
                              : 'bg-zinc-950 hover:bg-zinc-850 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                          }`}
                          disabled={isDisabled}
                        >
                          <span className="text-[8px] uppercase block tracking-wider leading-none">Rank {r}</span>
                          <span className="text-[10px] block mt-0.5 whitespace-nowrap overflow-hidden text-ellipsis w-full">
                            {dayPerf ? dayPerf.day.substring(0, 3) : 'N/A'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {(() => {
                  const dayPerf = dualInsights.best?.bestDays[bestRank - 1];
                  return (
                    <div className="p-3 bg-zinc-950/40 border border-zinc-910/30 rounded-xl space-y-2 text-[11px] min-h-[110px] flex flex-col justify-between">
                      <div className="flex justify-between items-center text-xs font-mono border-b border-zinc-850/40 pb-1.5">
                        <span className="text-zinc-400 font-bold tracking-tight">Window Focus Grid</span>
                        <strong className="text-emerald-400/90 bg-emerald-950/30 px-2 py-0.5 border border-emerald-900/20 rounded font-black">
                          {String(dualInsights.best?.startHour).padStart(2, '0')}:00 - {String(dualInsights.best?.endHour).padStart(2, '0')}:00
                        </strong>
                      </div>
                      <div className="font-sans leading-relaxed text-zinc-350 flex-grow font-medium py-1.5">
                        {dayPerf ? (
                          <span>
                            Executing setups on <strong>{dayPerf.day}s</strong> inside this window renders an average yield of <strong className="text-emerald-400 font-mono">+{dayPerf.avgDailyR.toFixed(1)} R per day</strong> across <strong className="text-zinc-150 font-mono">{dayPerf.totalTrades} sessions</strong> with a <strong className="text-emerald-400 font-mono">{dayPerf.winRate.toFixed(0)}%</strong> win accuracy.
                          </span>
                        ) : (
                          <span className="italic text-zinc-500">No comparative day rankings calculated for this timeline segment.</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setModalWindow(dualInsights.best);
                          setModalType('best');
                        }}
                        className="w-full flex items-center justify-center gap-1.5 py-2 hover:bg-zinc-800 border border-zinc-850 rounded-xl font-mono text-[9.5px] font-bold text-emerald-420 hover:text-emerald-350 transition-all uppercase cursor-pointer"
                      >
                        <span>Expose Window Equity</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>
          ) : (
            <div className="py-12 border border-dashed border-zinc-805/85 rounded-xl bg-zinc-950/10 text-center flex flex-col justify-center items-center font-mono text-[10.5px] text-zinc-500">
              <Info className="w-5 h-5 mb-1.5 text-zinc-600 animate-pulse" />
              <span>Insufficient chronological backtest trades to project optimal edges.</span>
            </div>
          )}

          {dualInsights.worst ? (
            <div id="suboptimal-window-insight" className="space-y-4 bg-zinc-900/40 border border-zinc-855/60 p-4 rounded-xl flex flex-col justify-between hover:border-rose-955/35 transition-all">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-zinc-800/85 pb-2">
                  <div className="flex items-center gap-2 text-rose-450 font-mono text-[11.5px] font-bold">
                    <TrendingDown className="w-4 h-4 text-rose-455" />
                    <span>Sub-Optimal Window (Risk Caveat)</span>
                  </div>
                  <span className="px-2 py-0.5 bg-rose-955 text-rose-400 font-mono text-[9px] rounded-md font-black border border-rose-900/50">
                    {dualInsights.worst.totalR.toFixed(1)}R Cumulative
                  </span>
                </div>

                <div className="flex flex-col gap-2 bg-zinc-950/40 p-3 rounded-xl border border-zinc-900/60 w-full font-mono">
                  <div className="flex justify-between items-center @xl:px-1">
                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-bold">Select Day Rank:</span>
                    <span className="text-[9px] text-rose-455 font-bold uppercase tracking-wide font-black">Caveat Points</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[1, 2, 3].map((r) => {
                      const dayPerf = dualInsights.worst?.worstDays[r - 1];
                      const isDisabled = !dayPerf;
                      const isSelected = worstRank === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setWorstRank(r)}
                          className={`min-h-[44px] px-2 py-1.5 rounded-lg text-center transition-all duration-150 active:scale-95 touch-manipulation cursor-pointer flex flex-col items-center justify-center border font-bold ${
                            isSelected
                              ? 'bg-rose-500 text-black border-rose-400 font-black shadow-md animate-pulse'
                              : isDisabled
                              ? 'opacity-20 cursor-not-allowed bg-zinc-900 border-zinc-850 text-zinc-650'
                              : 'bg-zinc-950 hover:bg-zinc-850 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                          }`}
                          disabled={isDisabled}
                        >
                          <span className="text-[8px] uppercase block tracking-wider leading-none">Rank {r}</span>
                          <span className="text-[10px] block mt-0.5 whitespace-nowrap overflow-hidden text-ellipsis w-full">
                            {dayPerf ? dayPerf.day.substring(0, 3) : 'N/A'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {(() => {
                  const dayPerf = dualInsights.worst?.worstDays[worstRank - 1];
                  return (
                    <div className="p-3 bg-zinc-950/40 border border-zinc-910/30 rounded-xl space-y-2 text-[11px] min-h-[110px] flex flex-col justify-between">
                      <div className="flex justify-between items-center text-xs font-mono border-b border-zinc-850/40 pb-1.5">
                        <span className="text-zinc-400 font-bold tracking-tight">Window Focus Grid</span>
                        <strong className="text-rose-450 bg-rose-955/30 px-2 py-0.5 border border-rose-900/25 rounded font-black">
                          {String(dualInsights.worst?.startHour).padStart(2, '0')}:00 - {String(dualInsights.worst?.endHour).padStart(2, '0')}:00
                        </strong>
                      </div>
                      <div className="font-sans leading-relaxed text-zinc-350 flex-grow font-medium py-1.5">
                        {dayPerf ? (
                          <span>
                            Trading on <strong>{dayPerf.day}s</strong> within this timeline realizes a negative yield of <strong className="text-rose-400 font-mono">{dayPerf.avgDailyR.toFixed(1)} R/d</strong> across <strong className="text-zinc-150 font-mono">{dayPerf.totalTrades} input sessions</strong>. Accuracy is severely dragged to <strong className="text-rose-400 font-mono">{dayPerf.winRate.toFixed(0)}%</strong>.
                          </span>
                        ) : (
                          <span className="italic text-zinc-505">No comparative risk metrics calculated inside this segment.</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setModalWindow(dualInsights.worst);
                          setModalType('worst');
                        }}
                        className="w-full flex items-center justify-center gap-1.5 py-2 hover:bg-zinc-800 border border-zinc-850 rounded-xl font-mono text-[9.5px] font-bold text-rose-400 hover:text-rose-350 transition-all uppercase cursor-pointer"
                      >
                        <span>Expose Friction Equity</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {modalWindow && modalType && modalData && (
        <ModalPortal><div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-300">
          <div className="w-full max-w-lg bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4 shadow-2xl relative text-left">
            <button
              type="button"
              onClick={() => {
                setModalWindow(null);
                setModalType(null);
              }}
              className="absolute top-4 right-4 p-2 bg-zinc-950 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer border border-zinc-850"
              title="Close equity curve drill-down modal"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="space-y-1 pr-6 border-b border-zinc-850 pb-3">
              <span className={`text-[8.5px] font-mono tracking-widest font-black uppercase px-2 py-0.5 rounded border ${
                modalType === 'best' 
                  ? 'bg-emerald-950/80 text-emerald-420 border-emerald-900/50' 
                  : 'bg-rose-955/80 text-rose-420 border-rose-900/50'
              }`}>
                {modalType === 'best' ? 'Optimal Performance' : 'Friction Warning'}
              </span>
              <h4 className="text-sm font-mono font-bold text-zinc-100 mt-1">{modalData.title}</h4>
              <p className="text-[10px] text-zinc-450 leading-normal font-sans pr-2">{modalData.subtext}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-center">
              <div className="bg-zinc-955/50 border border-zinc-850 p-2 rounded-xl">
                <span className="block text-[8px] uppercase text-zinc-550 leading-none">Total Trades</span>
                <span className="block text-[12.5px] font-bold text-zinc-100 mt-1">{modalData.totalTrades}</span>
              </div>
              <div className="bg-zinc-955/50 border border-zinc-850 p-2 rounded-xl">
                <span className="block text-[8px] uppercase text-zinc-550 leading-none">Win rate</span>
                <span className="block text-[12.5px] font-bold text-zinc-100 mt-1">{modalData.winRate.toFixed(0)}%</span>
              </div>
              <div className="bg-zinc-955/50 border border-zinc-850 p-2 rounded-xl">
                <span className="block text-[8px] uppercase text-zinc-550 leading-none">Accrued R</span>
                <span className={`block text-[12.5px] font-extrabold mt-1 ${modalData.netYield >= 0 ? 'text-emerald-440' : 'text-rose-455'}`}>
                  {modalData.netYield >= 0 ? '+' : ''}{modalData.netYield.toFixed(1)}R
                </span>
              </div>
              <div className="bg-zinc-955/50 border border-zinc-850 p-2 rounded-xl">
                <span className="block text-[8px] uppercase text-zinc-550 leading-none">{modalData.dayLabel}</span>
                <span className={`block text-[12.5px] font-bold mt-1 ${modalType === 'best' ? 'text-emerald-410' : 'text-rose-455'}`}>
                  {modalData.dayValue}
                </span>
              </div>
            </div>

            <div className="flex bg-zinc-950 p-1 border border-zinc-800 rounded-xl space-x-1" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => setModalViewMode('all')}
                className={`flex-1 py-1.5 font-mono text-[9.5px] font-semibold uppercase rounded-lg transition-all cursor-pointer ${
                  modalViewMode === 'all' ? 'bg-zinc-850 text-zinc-100 font-bold shadow' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                All days cumulative
              </button>
              <button
                disabled={modalData.isDaySpecific && !modalData.dayName}
                onClick={() => setModalViewMode('day')}
                className={`flex-1 py-1.5 font-mono text-[9.5px] font-semibold uppercase rounded-lg transition-all cursor-pointer ${
                  modalViewMode === 'day' ? 'bg-zinc-850 text-zinc-100 font-bold shadow' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                Day-specific overlay
              </button>
            </div>

            <div className="h-44 w-full bg-zinc-955/55 border border-zinc-850 rounded-xl p-2 relative shadow-inner">
              {modalData.chartPoints.length === 0 ? (
                <div className="h-full flex items-center justify-center text-[10px] font-mono text-zinc-550">
                  Select window rankings to plot timeline progression.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={modalData.chartPoints}
                    margin={{ top: 10, right: 10, left: -25, bottom: 2 }}
                  >
                    <CartesianGrid stroke="#1c1917" strokeDasharray="3 3" />
                    <XAxis 
                      dataKey="index" 
                      stroke="#52525b" 
                      fontSize={8} 
                      tickLine={false}
                    />
                    <YAxis 
                      stroke="#52525b" 
                      fontSize={8} 
                      tickLine={false}
                      tickFormatter={(val) => `${val >= 0 ? '+' : ''}${val}R`}
                    />
                    <Tooltip content={<CustomTooltip />} cursor={{ stroke: '#27272a', strokeWidth: 1 }} />
                    <Line
                      type="monotone"
                      dataKey="cumulativeR"
                      stroke={modalType === 'best' ? '#10b981' : '#f43f5e'}
                      strokeWidth={2}
                      dot={{ r: 2, strokeWidth: 1, stroke: modalType === 'best' ? '#10b981' : '#f43f5e', fill: '#0a0a0a' }}
                      activeDot={{ r: 4.5, strokeWidth: 1.5, stroke: '#09090b', fill: modalType === 'best' ? '#34d399' : '#fb7185' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>

            <div className="bg-zinc-955/30 border border-zinc-850 p-2.5 rounded-xl flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-zinc-100/60 shrink-0 mt-0.5" />
              <div className="text-[10px] leading-relaxed text-zinc-400">
                {modalType === 'best' ? (
                  <span>
                    <strong>Statistical Edge:</strong> This equity progression represents a consistent upward path. Executing setups between <strong>{String(modalWindow.startHour).padStart(2, '0')}:00</strong> and <strong>{String(modalWindow.endHour).padStart(2, '0')}:00</strong> on <strong>{modalData.dayName || modalWindow.bestDay}</strong> filters noise and increases accuracy.
                  </span>
                ) : (
                  <span>
                    <strong>Risk Mitigation:</strong> This line demonstrates the friction and performance draw realized in this sub-optimal zone. Consider suspending setups or applying strict exit multipliers when active during the <strong>{String(modalWindow.startHour).padStart(2, '0')}:00 - {String(modalWindow.endHour).padStart(2, '0')}:00</strong> period, especially on <strong>{modalData.dayName || modalWindow.worstDay}</strong>.
                  </span>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => {
                  setModalWindow(null);
                  setModalType(null);
                }}
                className="px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-750 text-zinc-205 hover:text-white font-mono text-[9.5px] rounded-lg transition-colors cursor-pointer border border-zinc-700/65"
              >
                Close View
              </button>
            </div>

          </div>
        </div></ModalPortal>
      )}
    </div>
  );
};

