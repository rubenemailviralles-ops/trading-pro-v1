import React, { useState, useMemo, useEffect } from 'react';
import { 
  ChevronLeft, 
  ChevronRight, 
  ChevronDown,
  CalendarDays, 
  TrendingUp, 
  TrendingDown, 
  Layers, 
  Gauge,
  Sparkles,
  Info 
} from 'lucide-react';

export interface NormalizedCalendarTrade {
  id: string;
  tradeNumber: number;
  pair?: string;
  direction?: 'long' | 'short';
  outcome: 'win' | 'loss' | 'breakeven' | 'active' | '';
  rMultiple: number;
  date: string; // YYYY-MM-DD
  time?: string;
}

interface MonthlyCalendarProps {
  trades: NormalizedCalendarTrade[];
}

export function MonthlyCalendar({ trades }: MonthlyCalendarProps) {
  const [isMinimized, setIsMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isMonthlyCalendarMinimized') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('isMonthlyCalendarMinimized', String(isMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isMinimized]);
  // Extract all unique years and months from trades to find boundaries or jump to latest
  const validTrades = useMemo(() => {
    return trades.filter(t => {
      if (!t.date) return false;
      const parts = t.date.split('-');
      return parts.length === 3 && parts[0].length === 4;
    });
  }, [trades]);

  // Determine initial month and year based on the most recent trade, fallback to current local time
  const initialDate = useMemo(() => {
    if (validTrades.length > 0) {
      // Sort in descending order to find the latest trade date
      const sorted = [...validTrades].sort((a, b) => b.date.localeCompare(a.date));
      const latestDateStr = sorted[0].date;
      const [y, m] = latestDateStr.split('-');
      return {
        year: parseInt(y, 10),
        month: parseInt(m, 10) - 1 // JS months are 0-11
      };
    }
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth()
    };
  }, [validTrades]);

  const [currentYear, setCurrentYear] = useState(initialDate.year);
  const [currentMonth, setCurrentMonth] = useState(initialDate.month);
  const [selectedDayNum, setSelectedDayNum] = useState<number | null>(null);

  // Sync state if initial date changes (e.g. system changes or first import completes)
  useEffect(() => {
    setCurrentYear(initialDate.year);
    setCurrentMonth(initialDate.month);
    setSelectedDayNum(null);
  }, [initialDate]);

  const monthsList = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  // Calculations for current month view
  const daysInMonth = useMemo(() => {
    return new Date(currentYear, currentMonth + 1, 0).getDate();
  }, [currentYear, currentMonth]);

  const firstDayIndex = useMemo(() => {
    // 0 = Sunday, 1 = Monday, etc.
    return new Date(currentYear, currentMonth, 1).getDay();
  }, [currentYear, currentMonth]);

  const prevMonthDays = useMemo(() => {
    return new Date(currentYear, currentMonth, 0).getDate();
  }, [currentYear, currentMonth]);

  // Map trades for the current month/year
  const monthTradesMap = useMemo(() => {
    const map: Record<number, NormalizedCalendarTrade[]> = {};
    for (let d = 1; d <= daysInMonth; d++) {
      map[d] = [];
    }

    const targetMonthStr = String(currentMonth + 1).padStart(2, '0');
    const targetYearStr = String(currentYear);

    validTrades.forEach(t => {
      const [y, m, d] = t.date.split('-');
      if (y === targetYearStr && m === targetMonthStr) {
        const dayNum = parseInt(d, 10);
        if (dayNum >= 1 && dayNum <= daysInMonth) {
          if (!map[dayNum]) map[dayNum] = [];
          map[dayNum].push(t);
        }
      }
    });

    return map;
  }, [validTrades, currentMonth, currentYear, daysInMonth]);

  // Calculate stats for current visible month
  const monthlyStats = useMemo(() => {
    let totalR = 0;
    let winCount = 0;
    let lossCount = 0;
    let tradeCount = 0;
    let profitableDays = 0;
    let unprofitableDays = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dayTrades = monthTradesMap[d] || [];
      if (dayTrades.length === 0) continue;
      
      let dayR = 0;
      dayTrades.forEach(t => {
        totalR += t.rMultiple;
        tradeCount++;
        if (t.outcome === 'win') {
          winCount++;
        } else if (t.outcome === 'loss') {
          lossCount++;
        }
        dayR += t.rMultiple;
      });

      if (dayR > 0) profitableDays++;
      else if (dayR < 0) unprofitableDays++;
    }

    const completed = winCount + lossCount;
    const wr = completed > 0 ? (winCount / completed) * 100 : 0;

    return {
      totalR,
      tradeCount,
      winRate: wr,
      profitableDays,
      unprofitableDays
    };
  }, [monthTradesMap, daysInMonth]);

  // Adjust Month Forward/Backward
  const handlePrevMonth = () => {
    setSelectedDayNum(null);
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear(prev => prev - 1);
    } else {
      setCurrentMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = () => {
    setSelectedDayNum(null);
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear(prev => prev + 1);
    } else {
      setCurrentMonth(prev => prev + 1);
    }
  };

  const handleJumpToToday = () => {
    setSelectedDayNum(null);
    const now = new Date();
    setCurrentYear(now.getFullYear());
    setCurrentMonth(now.getMonth());
  };

  // Helper styling based on net return for a calendar day
  const getDayPerformanceClass = (dayNum: number, isSelected: boolean) => {
    const list = monthTradesMap[dayNum] || [];
    if (list.length === 0) {
      return `bg-zinc-950/20 border-zinc-850/40 text-zinc-600 hover:border-zinc-750 ${
        isSelected ? 'bg-zinc-900 border-zinc-500 ring-1 ring-zinc-500/50' : ''
      }`;
    }

    const netR = list.reduce((sum, t) => sum + t.rMultiple, 0);

    if (netR > 0) {
      if (netR >= 4) {
        return `bg-emerald-950/40 hover:bg-emerald-950/50 border-emerald-500/60 text-emerald-300 ${
          isSelected ? 'ring-2 ring-emerald-400' : ''
        }`;
      } else if (netR >= 1.5) {
        return `bg-emerald-950/20 hover:bg-emerald-950/30 border-emerald-700/50 text-emerald-400/90 ${
          isSelected ? 'ring-2 ring-emerald-500' : ''
        }`;
      } else {
        return `bg-emerald-950/10 hover:bg-emerald-950/15 border-emerald-900/40 text-emerald-500 ${
          isSelected ? 'ring-1 ring-emerald-600' : ''
        }`;
      }
    } else if (netR < 0) {
      const absR = Math.abs(netR);
      if (absR >= 4) {
        return `bg-rose-950/40 hover:bg-rose-950/50 border-rose-500/55 text-rose-300 ${
          isSelected ? 'ring-2 ring-rose-450' : ''
        }`;
      } else if (absR >= 1.5) {
        return `bg-rose-950/20 hover:bg-rose-950/30 border-rose-800/40 text-rose-400 ${
          isSelected ? 'ring-2 ring-rose-500' : ''
        }`;
      } else {
        return `bg-rose-950/10 hover:bg-rose-950/15 border-rose-950/40 text-rose-500 ${
          isSelected ? 'ring-1 ring-rose-600' : ''
        }`;
      }
    }

    // Exactly flat (0R net)
    return `bg-zinc-900/60 border-zinc-800 text-zinc-300 hover:border-zinc-700 ${
      isSelected ? 'ring-2 ring-zinc-500' : ''
    }`;
  };

  // Get days representation array
  const calendarCells = useMemo(() => {
    const cells = [];
    
    // Previous Month padding days
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      cells.push({
        dayNum: prevMonthDays - i,
        isCurrentMonth: false,
        key: `prev-${prevMonthDays - i}`
      });
    }

    // Selected Month days
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dayNum: d,
        isCurrentMonth: true,
        key: `curr-${d}`
      });
    }

    // Next Month padding days to complete a grid row multiple of 7
    const remaining = 7 - (cells.length % 7);
    if (remaining < 7) {
      for (let i = 1; i <= remaining; i++) {
        cells.push({
          dayNum: i,
          isCurrentMonth: false,
          key: `next-${i}`
        });
      }
    }

    return cells;
  }, [firstDayIndex, daysInMonth, prevMonthDays]);

  const selectedDayTrades = selectedDayNum ? (monthTradesMap[selectedDayNum] || []) : [];

  return (
    <div id="monthly-trades-calendar" className="bg-zinc-900/80 border border-zinc-800/90 rounded-xl p-5 shadow-xl space-y-5 text-left animate-in fade-in duration-300">
      
      {/* Calendar Header */}
      <div className="flex flex-col @xl:flex-row @xl:items-center justify-between gap-3 border-b border-zinc-800/60 pb-3">
        <div className="space-y-0.5">
          <div 
            className="flex items-center gap-2 cursor-pointer select-none group/title"
            onClick={() => setIsMinimized(!isMinimized)}
          >
            <button
              type="button"
              className="p-1 hover:bg-zinc-805 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center mr-0.5"
              title={isMinimized ? "Expand Calendar" : "Minimize Calendar"}
            >
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 ${isMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
            </button>
            <CalendarDays className="w-4 h-4 text-purple-400" />
            <h4 className="text-zinc-200 text-xs font-mono font-bold uppercase tracking-wider group-hover/title:text-zinc-100 transition-colors">
              Monthly Performance Calendar
            </h4>
          </div>
          <p className="text-[11px] text-zinc-550 font-sans pl-6">
            Chronological calendar tracking daily net returns, sample size, and win rate.
          </p>
        </div>

        {/* Date Selector Navigation Controls */}
        <div className="flex items-center gap-1.5 self-start @xl:self-center">
          <button
            type="button"
            onClick={handlePrevMonth}
            className="p-1 px-1.5 bg-zinc-950 border border-zinc-800 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <div className="px-3 py-1 bg-zinc-950 border border-zinc-850 rounded-lg font-mono text-[10.5px] font-bold text-zinc-100 min-w-[125px] text-center">
            {monthsList[currentMonth]} {currentYear}
          </div>
          <button
            type="button"
            onClick={handleNextMonth}
            className="p-1 px-1.5 bg-zinc-950 border border-zinc-800 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          
          <button
            type="button"
            onClick={handleJumpToToday}
            className="px-2 py-1 bg-zinc-950 hover:bg-zinc-905 border border-zinc-850 rounded-lg text-[9.5px] font-mono text-zinc-400 hover:text-zinc-255 font-bold transition-all cursor-pointer"
          >
            Today
          </button>
        </div>
      </div>

      {isMinimized ? (
        <div 
          className="py-1 text-center text-zinc-500 hover:text-zinc-350 transition-colors font-mono text-[10.5px] cursor-pointer"
          onClick={() => setIsMinimized(false)}
        >
          Calendar Data Collapsed • Click parent to expand
        </div>
      ) : (
        <>
          {/* Monthly Statistics Overview */}
      <div className="grid grid-cols-2 @xl:grid-cols-4 gap-3">
        <div className="bg-zinc-950/70 p-2.5 rounded-xl border border-zinc-850/60 font-mono">
          <span className="block text-[8px] text-zinc-500 uppercase tracking-widest font-bold mb-1">Monthly Return</span>
          <div className="flex items-center gap-1.5">
            <span className={`text-[12.5px] font-black leading-none ${
              monthlyStats.totalR >= 0 ? 'text-emerald-400' : 'text-rose-450'
            }`}>
              {monthlyStats.totalR >= 0 ? '+' : ''}{monthlyStats.totalR.toFixed(1)}R
            </span>
            <span className="text-[9px] text-zinc-500 lowercase leading-none">total</span>
          </div>
        </div>

        <div className="bg-zinc-950/70 p-2.5 rounded-xl border border-zinc-850/60 font-mono">
          <span className="block text-[8px] text-zinc-500 uppercase tracking-widest font-bold mb-1">Samples</span>
          <div className="flex items-center gap-1.5">
            <span className="text-[12.5px] font-black text-zinc-200 leading-none">
              {monthlyStats.tradeCount}
            </span>
            <span className="text-[9px] text-zinc-500 lowercase leading-none">trades</span>
          </div>
        </div>

        <div className="bg-zinc-950/70 p-2.5 rounded-xl border border-zinc-850/60 font-mono">
          <span className="block text-[8px] text-zinc-500 uppercase tracking-widest font-bold mb-1">Win Rate</span>
          <div className="flex items-center gap-1.5 items-end">
            <span className="text-[12.5px] font-black text-purple-400 leading-none">
              {monthlyStats.winRate.toFixed(0)}%
            </span>
            <span className="text-[9px] text-zinc-500 leading-none">WR</span>
          </div>
        </div>

        <div className="bg-zinc-950/70 p-2.5 rounded-xl border border-zinc-850/60 font-mono">
          <span className="block text-[8px] text-zinc-500 uppercase tracking-widest font-bold mb-1">Active Days</span>
          <div className="flex items-center gap-1">
            <span className="text-[11px] font-bold text-emerald-400 font-bold">
              {monthlyStats.profitableDays}W
            </span>
            <span className="text-[9.5px] text-zinc-550">•</span>
            <span className="text-[11px] font-bold text-rose-455 font-bold">
              {monthlyStats.unprofitableDays}L
            </span>
          </div>
        </div>
      </div>

      {/* Grid Layout of the Calendar */}
      <div className="space-y-1">
        {/* Weekday headers */}
        <div className="grid grid-cols-7 gap-1.5 text-center font-mono text-[9px] font-black tracking-wider text-zinc-500 uppercase py-1 select-none">
          <div>Sun</div>
          <div>Mon</div>
          <div>Tue</div>
          <div>Wed</div>
          <div>Thu</div>
          <div>Fri</div>
          <div>Sat</div>
        </div>

        {/* Calendar Cells Grid of Days */}
        <div className="grid grid-cols-7 gap-1.5">
          {calendarCells.map((cell) => {
            if (!cell.isCurrentMonth) {
              // Dimmed padding cell for outer month
              return (
                <div 
                  key={cell.key} 
                  className="aspect-square w-full p-1 @xl:p-1.5 border border-zinc-900/10 text-zinc-750 font-mono text-[9px] @xl:text-[10px] bg-zinc-950/10 cursor-not-allowed select-none rounded-lg flex flex-col justify-between"
                >
                  <span className="font-bold opacity-60">{cell.dayNum}</span>
                </div>
              );
            }

            const dayTrades = monthTradesMap[cell.dayNum] || [];
            const dayNetR = dayTrades.reduce((sum, t) => sum + t.rMultiple, 0);
            const isSelected = selectedDayNum === cell.dayNum;
            const styleClass = getDayPerformanceClass(cell.dayNum, isSelected);

            return (
              <button
                type="button"
                key={cell.key}
                onClick={() => {
                  if (dayTrades.length > 0) {
                    setSelectedDayNum(isSelected ? null : cell.dayNum);
                  }
                }}
                className={`aspect-square w-full p-1 @xl:p-1.5 border hover:shadow-md transition-all text-left flex flex-col justify-between rounded-lg cursor-pointer ${styleClass} group relative outline-none`}
                title={dayTrades.length > 0 ? `${dayTrades.length} trades, ${dayNetR >= 0 ? '+' : ''}${dayNetR.toFixed(1)}R net` : 'No trades'}
              >
                <div className="flex items-start justify-between w-full">
                  <span className="font-mono text-[9px] @xl:text-[11px] font-bold leading-none">{cell.dayNum}</span>
                  {dayTrades.length > 0 && (
                    <span className="text-[7px] @xl:text-[8px] px-1 bg-zinc-955/70 rounded text-zinc-400 font-bold border border-zinc-800/80 group-hover:bg-zinc-950 group-hover:border-zinc-700 transition-all font-mono leading-none py-0.5">
                      {dayTrades.length}t
                    </span>
                  )}
                </div>
                {dayTrades.length > 0 && (
                  <div className="text-right leading-none w-full select-none mt-1">
                    <span className="text-[8px] @xl:text-[11.5px] font-mono font-black tracking-tighter">
                      {dayNetR >= 0 ? '+' : ''}{dayNetR.toFixed(1)}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Legend guide */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-zinc-950/40 p-2.5 rounded-lg border border-zinc-850/60 text-[9.5px] font-mono text-zinc-500">
        <span className="font-bold uppercase tracking-wider text-[8.5px] text-zinc-550 mr-1">Intensity:</span>
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded bg-emerald-950/40 border border-emerald-500/60"></span>
          <span>Profit &ge; 4R</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded bg-emerald-950/20 border border-emerald-700/50"></span>
          <span>Profit &lt; 4R</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded bg-rose-950/40 border border-rose-500/55"></span>
          <span>Loss &le; -4R</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded bg-rose-950/10 border border-rose-950/40"></span>
          <span>Loss &gt; -4R</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded bg-zinc-950/20 border border-zinc-850/40"></span>
          <span>No Session Activity</span>
        </div>
      </div>

      {/* Selected Day Trade Details Panel */}
      {selectedDayNum !== null && (
        <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-xl space-y-3 animate-in slide-in-from-top-2 fade-in duration-250">
          <div className="flex items-center justify-between border-b border-zinc-850 pb-2">
            <div className="flex items-center gap-2">
              <span className="px-1.5 py-0.5 bg-purple-950 text-purple-300 font-mono text-[10px] font-bold border border-purple-900 rounded">
                {String(selectedDayNum).padStart(2, '0')} {monthsList[currentMonth]}
              </span>
              <div>
                <h5 className="text-[11px] font-mono font-bold text-zinc-300">
                  Daily Executions Details Panel
                </h5>
                <p className="text-[9.5px] text-zinc-500">
                  Individual parameters of trades logged for this specific day.
                </p>
              </div>
            </div>
            <button
              onClick={() => setSelectedDayNum(null)}
              className="text-zinc-500 hover:text-zinc-300 font-mono text-[10px] bg-zinc-900 hover:bg-zinc-850 px-2 py-0.5 rounded border border-zinc-800 transition-all cursor-pointer"
            >
              close
            </button>
          </div>

          <div className="grid grid-cols-1 @2xl:grid-cols-2 @4xl:grid-cols-3 gap-3 max-h-[220px] overflow-y-auto pr-1">
            {selectedDayTrades.map((t) => (
              <div key={t.id} className="p-3 bg-zinc-900 border border-zinc-850 rounded-lg flex items-center justify-between text-[11px] font-mono hover:border-zinc-700 transition-all">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-zinc-205 font-bold">Trade #{t.tradeNumber}</span>
                    <span className={`text-[8.5px] px-1.5 py-0.1 select-none font-bold rounded uppercase ${
                      t.outcome === 'win' ? 'bg-emerald-950 text-emerald-420 border border-emerald-900/50' :
                      t.outcome === 'loss' ? 'bg-rose-950 text-rose-420 border border-rose-900/40' : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
                    }`}>
                      {t.outcome}
                    </span>
                  </div>
                  <div className="text-[10px] text-zinc-550 leading-tight">
                    <span className="text-zinc-400 font-bold">{t.pair || 'Any Asset'}</span>
                    <span className="mx-1">•</span>
                    <span className="uppercase text-[9px] text-zinc-500">{t.direction}</span>
                    {t.time && (
                      <>
                        <span className="mx-1">•</span>
                        <span>{t.time}</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <span className={`text-xs font-black block ${
                    t.rMultiple >= 0 ? 'text-emerald-400' : 'text-rose-455'
                  }`}>
                    {t.rMultiple >= 0 ? '+' : ''}{t.rMultiple.toFixed(1)}R
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

        </>
      )}
    </div>
  );
}
