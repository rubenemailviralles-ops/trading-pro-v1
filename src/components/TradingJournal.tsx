import React, { useState, useMemo } from 'react';
import { LiveTrade, TradingSystem, JournalEntry } from '../types';
import { TradeSnapshots } from './TradeSnapshots';
import { flush, readData, saveData } from '../storage';
import { 
  Calendar as CalendarIcon, 
  ChevronLeft, 
  ChevronRight, 
  ChevronDown,
  Lock, 
  Unlock, 
  Save, 
  CheckCircle, 
  FileText, 
  User, 
  Sunrise, 
  Activity, 
  BarChart2, 
  AlertCircle,
  Clock,
  ExternalLink,
  BookOpen,
  TrendingUp,
  TrendingDown,
  Sparkles,
  Smile
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';

interface TradingJournalProps {
  systems: TradingSystem[];
  liveTrades: LiveTrade[];
}

export function TradingJournal({ systems, liveTrades }: TradingJournalProps) {
  // Current calendar viewing month and year
  const [currentYear, setCurrentYear] = useState<number>(() => new Date().getFullYear());
  const [currentMonth, setCurrentMonth] = useState<number>(() => new Date().getMonth()); // 0-11
  const [activeTab, setActiveTab] = useState<'daily' | 'monthly'>('daily');

  const [isNavigateDateMinimized, setIsNavigateDateMinimized] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('isNavigateDateMinimized');
      // A PC has room for the date picker beside the editor; a phone does not
      return stored !== null ? stored === 'true' : !window.matchMedia?.('(min-width: 1024px)').matches;
    } catch {
      return true;
    }
  });

  const [isDailyLedgerMinimized, setIsDailyLedgerMinimized] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('isDailyLedgerMinimized');
      return stored !== null ? stored === 'true' : false;
    } catch {
      return false;
    }
  });

  const toggleNavigateDateMinimized = () => {
    const next = !isNavigateDateMinimized;
    setIsNavigateDateMinimized(next);
    try {
      localStorage.setItem('isNavigateDateMinimized', String(next));
    } catch (e) {
      console.error(e);
    }
  };

  const toggleDailyLedgerMinimized = () => {
    const next = !isDailyLedgerMinimized;
    setIsDailyLedgerMinimized(next);
    try {
      localStorage.setItem('isDailyLedgerMinimized', String(next));
    } catch (e) {
      console.error(e);
    }
  };
  
  // Format helpers
  const formatDateString = (year: number, month: number, day: number): string => {
    const mm = String(month + 1).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    return `${year}-${mm}-${dd}`;
  };

  const getTodayDateStr = (): string => {
    const d = new Date();
    return formatDateString(d.getFullYear(), d.getMonth(), d.getDate());
  };

  // Selected date defaults to today
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDateStr());

  // Store of all journals (keyed by date string YYYY-MM-DD)
  const [journals, setJournals] = useState<Record<string, JournalEntry>>(
    () => readData<Record<string, JournalEntry>>('trading_journals_data') ?? {}
  );
  
  // Action state feedback
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved'>('idle');

  // Sync Journals storage helper
  const saveJournalsToStorage = (updated: Record<string, JournalEntry>) => {
    setJournals(updated);
    saveData('trading_journals_data', updated);
  };

  // Check if a date is today
  const isToday = (dateStr: string): boolean => {
    return dateStr === getTodayDateStr();
  };

  // Selected journal entry
  const activeEntry = useMemo((): JournalEntry => {
    return journals[selectedDate] || {
      date: selectedDate,
      personalJournal: '',
      marketOpenThoughts: '',
      tradeExecutionThoughts: '',
      endOfDayAnalysis: ''
    };
  }, [journals, selectedDate]);

  // Update specific section of active entry
  const handleUpdateSection = (section: keyof Omit<JournalEntry, 'date' | 'updatedAt'>, value: string) => {
    if (!isToday(selectedDate)) return; // Only today is editable
    
    const entryToUpdate = journals[selectedDate] || {
      date: selectedDate,
      personalJournal: '',
      marketOpenThoughts: '',
      tradeExecutionThoughts: '',
      endOfDayAnalysis: ''
    };

    const updatedEntry = {
      ...entryToUpdate,
      [section]: value,
      updatedAt: new Date().toISOString()
    };

    const nextJournals = {
      ...journals,
      [selectedDate]: updatedEntry
    };

    saveJournalsToStorage(nextJournals);
    
    // Clear save status transition:
    if (saveStatus === 'saved') {
      setSaveStatus('idle');
    }
  };

  // Update discipline score rating
  const handleUpdateDisciplineScore = (score: number) => {
    if (!isToday(selectedDate)) return;
    
    const entryToUpdate = journals[selectedDate] || {
      date: selectedDate,
      personalJournal: '',
      marketOpenThoughts: '',
      tradeExecutionThoughts: '',
      endOfDayAnalysis: ''
    };

    const updatedEntry = {
      ...entryToUpdate,
      disciplineScore: score,
      updatedAt: new Date().toISOString()
    };

    const nextJournals = {
      ...journals,
      [selectedDate]: updatedEntry
    };

    saveJournalsToStorage(nextJournals);
    if (saveStatus === 'saved') {
      setSaveStatus('idle');
    }
  };

  // Monthly performance metrics computation
  const monthlySummary = useMemo(() => {
    const prefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
    
    // Find all journal entries for this month
    const entriesInMonth = (Object.values(journals) as JournalEntry[]).filter(entry => entry.date.startsWith(prefix));
    
    // Days with written content or score
    const loggedDays = entriesInMonth.filter(entry => {
      const hasText = !!(
        (entry.personalJournal && entry.personalJournal.trim() !== '') ||
        (entry.marketOpenThoughts && entry.marketOpenThoughts.trim() !== '') ||
        (entry.tradeExecutionThoughts && entry.tradeExecutionThoughts.trim() !== '') ||
        (entry.endOfDayAnalysis && entry.endOfDayAnalysis.trim() !== '')
      );
      const hasScore = entry.disciplineScore !== undefined;
      return hasText || hasScore;
    });

    // Average discipline score
    const scoredDays = entriesInMonth.filter(entry => entry.disciplineScore !== undefined && entry.disciplineScore > 0);
    const avgDiscipline = scoredDays.length > 0 
      ? scoredDays.reduce((acc: number, entry: JournalEntry) => acc + (entry.disciplineScore || 0), 0) / scoredDays.length
      : 0;

    // Filter live trades executed during this month
    const tradesInMonth = liveTrades.filter(trade => trade.date.startsWith(prefix));
    const totalTrades = tradesInMonth.length;
    const wins = tradesInMonth.filter(t => t.status === 'won').length;
    const losses = tradesInMonth.filter(t => t.status === 'lost').length;
    const breakevens = tradesInMonth.filter(t => t.status === 'breakeven').length;
    const totalR = tradesInMonth.reduce((acc, t) => acc + (t.rMultiple || 0), 0);
    const winRate = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;

    // Days list breakdown and aggregation
    const daysBreakdown = [];
    const chartData = [];
    let runningCumulativeR = 0;
    
    // Correlation metrics initialization
    let highDisciplineCount = 0;
    let highDisciplineTrades = 0;
    let highDisciplineWins = 0;
    let highDisciplineLosses = 0;
    let highDisciplineR = 0;

    let lowDisciplineCount = 0;
    let lowDisciplineTrades = 0;
    let lowDisciplineWins = 0;
    let lowDisciplineLosses = 0;
    let lowDisciplineR = 0;

    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = formatDateString(currentYear, currentMonth, d);
      const entry = journals[dateStr];
      const dailyTrades = liveTrades.filter(t => t.date === dateStr);
      const dailyTotalR = dailyTrades.reduce((acc, t) => acc + (t.rMultiple || 0), 0);
      runningCumulativeR += dailyTotalR;

      if (entry || dailyTrades.length > 0) {
        daysBreakdown.push({
          date: dateStr,
          dayNum: d,
          disciplineScore: entry?.disciplineScore,
          endOfDayAnalysis: entry?.endOfDayAnalysis || '',
          tradesCount: dailyTrades.length,
          wins: dailyTrades.filter(t => t.status === 'won').length,
          losses: dailyTrades.filter(t => t.status === 'lost').length,
          totalR: dailyTotalR,
          hasJournal: !!entry
        });
      }

      // Add to full monthly trend chart data
      chartData.push({
        dayStr: `${d}`, // Just day number for horizontal clean alignment
        dayNum: d,
        disciplineScore: entry?.disciplineScore && entry.disciplineScore > 0 ? entry.disciplineScore : null,
        dailyR: dailyTotalR,
        cumulativeR: Number(runningCumulativeR.toFixed(2))
      });

      // Compute discipline-performance correlations
      const hasTrades = dailyTrades.length > 0;
      const discipline = entry?.disciplineScore;
      const tCount = dailyTrades.length;
      const wCount = dailyTrades.filter(t => t.status === 'won').length;
      const lCount = dailyTrades.filter(t => t.status === 'lost').length;

      if (discipline !== undefined && discipline > 0) {
        if (discipline >= 8) {
          highDisciplineCount++;
          highDisciplineTrades += tCount;
          highDisciplineWins += wCount;
          highDisciplineLosses += lCount;
          highDisciplineR += dailyTotalR;
        } else {
          lowDisciplineCount++;
          lowDisciplineTrades += tCount;
          lowDisciplineWins += wCount;
          lowDisciplineLosses += lCount;
          lowDisciplineR += dailyTotalR;
        }
      } else if (hasTrades) {
        // Trades executed but no rating exists is sub-optimal discipline discipline check
        lowDisciplineCount++;
        lowDisciplineTrades += tCount;
        lowDisciplineWins += wCount;
        lowDisciplineLosses += lCount;
        lowDisciplineR += dailyTotalR;
      }
    }

    const highDisciplineWinRate = highDisciplineTrades > 0 ? (highDisciplineWins / highDisciplineTrades) * 105 / 105 * 100 : 0; // standard multiplier
    const finalHighDisciplineWinRate = highDisciplineTrades > 0 ? (highDisciplineWins / highDisciplineTrades) * 100 : 0;
    const finalLowDisciplineWinRate = lowDisciplineTrades > 0 ? (lowDisciplineWins / lowDisciplineTrades) * 100 : 0;

    return {
      loggedCount: loggedDays.length,
      avgDiscipline,
      totalTrades,
      wins,
      losses,
      breakevens,
      totalR,
      winRate,
      daysBreakdown,
      chartData,
      correlation: {
        high: {
          days: highDisciplineCount,
          trades: highDisciplineTrades,
          wins: highDisciplineWins,
          losses: highDisciplineLosses,
          totalR: highDisciplineR,
          winRate: finalHighDisciplineWinRate
        },
        low: {
          days: lowDisciplineCount,
          trades: lowDisciplineTrades,
          wins: lowDisciplineWins,
          losses: lowDisciplineLosses,
          totalR: lowDisciplineR,
          winRate: finalLowDisciplineWinRate
        }
      }
    };
  }, [journals, liveTrades, currentYear, currentMonth]);

  // Quick save button feedback
  const handleManualSave = async () => {
    if (!(await flush())) return; // The save banner explains the failure
    setSaveStatus('saved');
    setTimeout(() => setSaveStatus('idle'), 3000);
  };

  // Copy previous day's thoughts as reference
  const handleCopyYesterday = () => {
    if (!isToday(selectedDate)) return;
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const yesterdayStr = formatDateString(d.getFullYear(), d.getMonth(), d.getDate());
    const yesterdayEntry = journals[yesterdayStr];

    if (yesterdayEntry) {
      const entryToUpdate = journals[selectedDate] || {
        date: selectedDate,
        personalJournal: '',
        marketOpenThoughts: '',
        tradeExecutionThoughts: '',
        endOfDayAnalysis: ''
      };

      const nextJournals = {
        ...journals,
        [selectedDate]: {
          ...entryToUpdate,
          personalJournal: entryToUpdate.personalJournal || yesterdayEntry.personalJournal,
          marketOpenThoughts: entryToUpdate.marketOpenThoughts || yesterdayEntry.marketOpenThoughts,
          tradeExecutionThoughts: entryToUpdate.tradeExecutionThoughts || yesterdayEntry.tradeExecutionThoughts,
          endOfDayAnalysis: entryToUpdate.endOfDayAnalysis || yesterdayEntry.endOfDayAnalysis,
          updatedAt: new Date().toISOString()
        }
      };
      saveJournalsToStorage(nextJournals);
    }
  };

  // Filter live trades executed on the selected date
  const filteredLiveTrades = useMemo(() => {
    return liveTrades.filter(t => t.date === selectedDate);
  }, [liveTrades, selectedDate]);

  // Calculate some visual analytics of live trades for that day
  const dailyMetrics = useMemo(() => {
    const total = filteredLiveTrades.length;
    const wins = filteredLiveTrades.filter(t => t.status === 'won').length;
    const losses = filteredLiveTrades.filter(t => t.status === 'lost').length;
    const totalR = filteredLiveTrades.reduce((acc, t) => acc + (t.rMultiple || 0), 0);
    return { total, wins, losses, totalR };
  }, [filteredLiveTrades]);

  // Calendar Helpers
  const MONTHS = [
    "January", "February", "March", "April", "May", "June", 
    "July", "August", "September", "October", "November", "December"
  ];

  const DAYS_OF_WEEK = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  const daysInMonthCount = useMemo(() => {
    return new Date(currentYear, currentMonth + 1, 0).getDate();
  }, [currentYear, currentMonth]);

  const firstDayIndex = useMemo(() => {
    return new Date(currentYear, currentMonth, 1).getDay();
  }, [currentYear, currentMonth]);

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear(prev => prev - 1);
    } else {
      setCurrentMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear(prev => prev + 1);
    } else {
      setCurrentMonth(prev => prev + 1);
    }
  };

  // Jump to today in calendar
  const handleGoToToday = () => {
    const today = new Date();
    setCurrentYear(today.getFullYear());
    setCurrentMonth(today.getMonth());
    setSelectedDate(getTodayDateStr());
  };

  // Check if a calendar cell date has any journal content written
  const hasContentOnDate = (dateStr: string): boolean => {
    const entry = journals[dateStr];
    if (!entry) return false;
    return !!(
      (entry.personalJournal && entry.personalJournal.trim() !== '') ||
      (entry.marketOpenThoughts && entry.marketOpenThoughts.trim() !== '') ||
      (entry.tradeExecutionThoughts && entry.tradeExecutionThoughts.trim() !== '') ||
      (entry.endOfDayAnalysis && entry.endOfDayAnalysis.trim() !== '')
    );
  };

  // Calendar cells builder 
  const calendarCells = useMemo(() => {
    const cells: { day: number | null; dateString: string | null }[] = [];
    
    // Empty prefix cells
    for (let i = 0; i < firstDayIndex; i++) {
      cells.push({ day: null, dateString: null });
    }

    // Actual day cells
    for (let d = 1; d <= daysInMonthCount; d++) {
      const dateStr = formatDateString(currentYear, currentMonth, d);
      cells.push({ day: d, dateString: dateStr });
    }

    return cells;
  }, [currentYear, currentMonth, daysInMonthCount, firstDayIndex]);

  const isSelectedEditable = isToday(selectedDate);

  return (
    <div className="space-y-6 animate-in fade-in duration-200" id="trading-journal-page">
      
      {/* 2. Main Workstation Partitioning */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* LEFT COLUMN: Calendar Picker & Day Navigator (4 Columns on Desktop) */}
        <div className="lg:col-span-4 bg-zinc-900 border border-zinc-800 rounded-2xl p-5 flex flex-col gap-4">
          <div 
            className="flex justify-between items-center pb-2 border-b border-zinc-805 cursor-pointer select-none group/nav-date"
            onClick={toggleNavigateDateMinimized}
          >
            <div className="flex items-center gap-1.5 text-zinc-200">
              <button
                type="button"
                className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/nav-date:text-white transition-all cursor-pointer flex items-center justify-center"
                title={isNavigateDateMinimized ? "Expand Navigate Date" : "Collapse Navigate Date"}
              >
                <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isNavigateDateMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
              </button>
              <CalendarIcon className="w-4 h-4 text-emerald-400" />
              <span className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-400 group-hover/nav-date:text-zinc-200 transition-colors">
                Navigate Date
              </span>
            </div>
            
            {isNavigateDateMinimized ? (
              <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded border border-emerald-500/15 animate-in fade-in duration-200 font-bold">
                {selectedDate}
              </span>
            ) : (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleGoToToday();
                }}
                className="flex items-center gap-1 bg-zinc-950/60 border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800 px-2 py-1 rounded-lg text-[10px] font-mono text-zinc-300 hover:text-white transition-all cursor-pointer"
              >
                <Clock className="w-3 h-3 text-emerald-400" />
                <span>Today</span>
              </button>
            )}
          </div>

          {!isNavigateDateMinimized && (
            <div className="space-y-5 animate-in fade-in duration-200">
              {/* Interactive Custom Calendar Widget */}
              <div className="bg-zinc-950/60 rounded-xl border border-zinc-850 p-4 space-y-4">
                
                {/* Month / Year header navigator */}
                <div className="flex items-center justify-between">
                  <button 
                    onClick={handlePrevMonth}
                    className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer transition-all"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  
                  <span className="text-xs font-bold font-mono text-zinc-250 select-none">
                    {MONTHS[currentMonth].toUpperCase()} {currentYear}
                  </span>

                  <button 
                    onClick={handleNextMonth}
                    className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer transition-all"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Weekdays names */}
                <div className="grid grid-cols-7 gap-1 text-center font-mono text-[10px] text-zinc-550 font-bold">
                  {DAYS_OF_WEEK.map(d => (
                    <div key={d} className="py-1">{d}</div>
                  ))}
                </div>

                {/* Days cells grid */}
                <div className="grid grid-cols-7 gap-1">
                  {calendarCells.map((cell, idx) => {
                    if (!cell.day || !cell.dateString) {
                      return <div key={`empty-${idx}`} className="aspect-square" />;
                    }

                    const isCellSelected = cell.dateString === selectedDate;
                    const isCellToday = isToday(cell.dateString);
                    const isJourneled = hasContentOnDate(cell.dateString);

                    return (
                      <button
                        key={cell.dateString}
                        onClick={() => {
                          if (cell.dateString) {
                            setSelectedDate(cell.dateString);
                          }
                        }}
                        className={`aspect-square rounded-lg flex flex-col items-center justify-center relative text-xs font-mono font-semibold transition-all cursor-pointer border ${
                          isCellSelected
                            ? 'bg-emerald-500/10 border-emerald-500 text-emerald-400 shadow-sm shadow-emerald-500/5 font-black'
                            : isCellToday
                            ? 'bg-zinc-800/80 border-zinc-700 text-amber-400'
                            : 'bg-zinc-900/40 border-transparent text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 hover:border-zinc-800'
                        }`}
                      >
                        <span>{cell.day}</span>
                        
                        {/* Logged Indicator dot */}
                        {isJourneled && (
                          <span className={`w-1.5 h-1.5 rounded-full absolute bottom-1 ${
                            isCellSelected ? 'bg-emerald-400' : 'bg-emerald-500/65'
                          }`} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Date Display Card */}
              <div className="p-4 bg-zinc-950/40 rounded-xl border border-zinc-850 space-y-2.5">
                <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest block">Selected Target Day</span>
                
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-zinc-200 font-bold">{selectedDate}</span>
                  {isSelectedEditable ? (
                    <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/15 flex items-center gap-1">
                      <Unlock className="w-3 h-3 text-emerald-405" />
                      <span>Active / Editable</span>
                    </span>
                  ) : (
                    <span className="text-[10px] text-amber-400/80 font-bold bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/15 flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      <span>LOCKED / PAST DAY</span>
                    </span>
                  )}
                </div>

                {/* Instruction or indicator feedback */}
                {isSelectedEditable ? (
                  <p className="text-[10.5px] text-zinc-455 font-sans leading-relaxed">
                    This is today's active trading day log. You can capture, update and save your mindset, pre-market plan, execution friction, and final metrics freely.
                  </p>
                ) : (
                  <p className="text-[10.5px] text-rose-455/80 font-sans leading-relaxed">
                    Past journal spaces are read-only to enforce absolute professional integrity. You can review your daily performance context and trades below, but editing is locked.
                  </p>
                )}
              </div>

              {/* Core Legend */}
              <div className="text-[9.5px] font-mono text-zinc-550 space-y-1.5 pt-1">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded bg-emerald-500" />
                  <span>Green Dot: Day has a written and saved journal log</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded border border-amber-500/20 bg-amber-500/10" />
                  <span>Amber text: Calibration of Today</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded border border-emerald-500 bg-emerald-500/10" />
                  <span>Full Ring: Active Selected Target day</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Unified Workstation Container (8 Columns on Desktop) */}
        <div className="lg:col-span-8 bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden flex flex-col shadow-xl" id="unified-journal-box">
          
          {/* Header of workspace - shared across both sub-panels */}
          <div className="bg-zinc-900 border-b border-zinc-805 p-3 flex flex-wrap items-center justify-between gap-3 animate-in fade-in">
            <div className="flex bg-zinc-950 p-1 rounded-xl border border-zinc-850">
              <button
                onClick={() => setActiveTab('daily')}
                className={`flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider px-3.5 py-2 rounded-lg transition-all cursor-pointer ${
                  activeTab === 'daily'
                    ? 'bg-zinc-900 text-emerald-450 border border-zinc-800 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Daily Ledger & Proof</span>
              </button>
              
              <button
                onClick={() => setActiveTab('monthly')}
                className={`flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider px-3.5 py-2 rounded-lg transition-all cursor-pointer ${
                  activeTab === 'monthly'
                    ? 'bg-zinc-900 text-purple-400 border border-zinc-800 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <BarChart2 className="w-3.5 h-3.5" />
                <span>Monthly Summary</span>
              </button>
            </div>
            
            <div className="flex items-center gap-2">
              {activeTab === 'daily' && isSelectedEditable && (
                <button
                  onClick={handleManualSave}
                  className="bg-emerald-500 hover:bg-emerald-600 font-mono text-[10.5px] font-bold text-black border border-emerald-400/20 px-3.5 py-1.5 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow-md hover:scale-[1.02] active:scale-[0.98]"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saveStatus === 'saved' ? 'SAVED OK ✓' : 'SAVE DRAFT'}</span>
                </button>
              )}
              
              <button
                type="button"
                onClick={toggleDailyLedgerMinimized}
                className="p-1.5 bg-zinc-950 hover:bg-zinc-800 border border-zinc-850 hover:border-zinc-750 rounded-xl text-zinc-400 hover:text-white transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
                title={isDailyLedgerMinimized ? "Expand Workstation" : "Collapse Workstation"}
              >
                <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isDailyLedgerMinimized ? '-rotate-90' : ''}`} />
                <span className="text-[9.5px] font-mono font-bold uppercase tracking-wider hidden sm:inline">
                  {isDailyLedgerMinimized ? 'EXPAND' : 'COLLAPSE'}
                </span>
              </button>
            </div>
          </div>

          {isDailyLedgerMinimized ? (
            <div className="p-10 text-center space-y-3 bg-zinc-950/30 py-20 border-t border-zinc-850 animate-in fade-in duration-200 flex flex-col items-center justify-center">
              <BookOpen className="w-8 h-8 mx-auto text-zinc-500 animate-pulse" />
              <h4 className="text-zinc-300 font-mono text-xs font-bold uppercase tracking-wider">
                {activeTab === 'daily' ? 'DAILY LEDGER & PROOF IS COLLAPSED' : 'MONTHLY SUMMARY IS COLLAPSED'}
              </h4>
              <p className="text-zinc-500 font-sans text-xs max-w-sm mx-auto leading-relaxed">
                You have minimized this block. Click the <span className="text-zinc-300 font-mono font-bold">EXPAND</span> button in the header bar above to view setup questionnaires, linked proof, and execution metrics.
              </p>
            </div>
          ) : activeTab === 'daily' ? (
            /* Unified Two-Pane Workspace Grid */
            <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-zinc-800">
            
            {/* LEFT PANE: 4 Journal Questionnaire Sheets (Spans 7 Columns on Desktop inner grid) */}
            <div className="md:col-span-7 p-5 space-y-6">
              
              {/* Section 1: Personal Journal */}
              <div className="space-y-2.5">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-zinc-950 flex items-center justify-center text-zinc-450 border border-zinc-850">
                      <User className="w-4 h-4 text-zinc-400" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold font-mono text-zinc-100 uppercase tracking-tight">1. Personal Journal</h4>
                      <span className="text-[9px] text-zinc-550 font-mono block leading-none">Mindset, physical readiness, energy & clarity</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500 font-bold bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-855">{activeEntry.personalJournal.length}/1000</span>
                </div>
                
                <textarea
                  value={activeEntry.personalJournal}
                  onChange={(e) => handleUpdateSection('personalJournal', e.target.value)}
                  disabled={!isSelectedEditable}
                  placeholder={isSelectedEditable ? "Log sleep quality, emotional frictions, anxiety triggers, or focus anchors as you begin the day..." : "No log saved for this section."}
                  rows={4}
                  className={`w-full bg-zinc-950 border text-xs p-3.5 rounded-xl text-zinc-250 outline-none focus:border-zinc-700 resize-none font-sans leading-relaxed ${
                    isSelectedEditable ? 'border-zinc-850' : 'border-zinc-850/60 bg-zinc-950/20 text-zinc-400 cursor-not-allowed'
                  }`}
                />
              </div>

              {/* Section 2: Market Open Thoughts */}
              <div className="space-y-2.5">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-zinc-950 flex items-center justify-center text-zinc-450 border border-zinc-850">
                      <Sunrise className="w-4 h-4 text-emerald-400" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold font-mono text-zinc-100 uppercase tracking-tight">2. Market Open Thoughts</h4>
                      <span className="text-[9px] text-zinc-550 font-mono block leading-none">Plan of attack, high-impact news & levels</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500 font-bold bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-855">{activeEntry.marketOpenThoughts.length}/1000</span>
                </div>
                
                <textarea
                  value={activeEntry.marketOpenThoughts}
                  onChange={(e) => handleUpdateSection('marketOpenThoughts', e.target.value)}
                  disabled={!isSelectedEditable}
                  placeholder={isSelectedEditable ? "What setup triggers are on your bias horizon today? Write resistance/support target levels and news alerts..." : "No log saved for this section."}
                  rows={4}
                  className={`w-full bg-zinc-950 border text-xs p-3.5 rounded-xl text-zinc-250 outline-none focus:border-zinc-700 resize-none font-sans leading-relaxed ${
                    isSelectedEditable ? 'border-zinc-850' : 'border-zinc-850/60 bg-zinc-950/20 text-zinc-400 cursor-not-allowed'
                  }`}
                />
              </div>

              {/* Section 3: Trade Execution Thoughts */}
              <div className="space-y-2.5">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-zinc-950 flex items-center justify-center text-zinc-450 border border-zinc-850">
                      <Activity className="w-4 h-4 text-amber-500" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold font-mono text-zinc-100 uppercase tracking-tight">3. Trade Execution Thoughts</h4>
                      <span className="text-[9px] text-zinc-550 font-mono block leading-none">Emotional spikes during exposure & slippages</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500 font-bold bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-855">{activeEntry.tradeExecutionThoughts.length}/1000</span>
                </div>
                
                <textarea
                  value={activeEntry.tradeExecutionThoughts}
                  onChange={(e) => handleUpdateSection('tradeExecutionThoughts', e.target.value)}
                  disabled={!isSelectedEditable}
                  placeholder={isSelectedEditable ? "How did you manage drawdown pressure or late entries? Did you stick to position sizing criteria..." : "No log saved for this section."}
                  rows={4}
                  className={`w-full bg-zinc-950 border text-xs p-3.5 rounded-xl text-zinc-250 outline-none focus:border-zinc-700 resize-none font-sans leading-relaxed ${
                    isSelectedEditable ? 'border-zinc-850' : 'border-zinc-850/60 bg-zinc-950/20 text-zinc-400 cursor-not-allowed'
                  }`}
                />
              </div>

              {/* Section 4: End of Day Analysis */}
              <div className="space-y-2.5">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-zinc-950 flex items-center justify-center text-zinc-450 border border-zinc-850">
                      <BarChart2 className="w-4 h-4 text-purple-400" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold font-mono text-zinc-100 uppercase tracking-tight">4. End of Day Analysis</h4>
                      <span className="text-[9px] text-zinc-550 font-mono block leading-none">Rules compliance score, key lessons & tweaks</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500 font-bold bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-855">{activeEntry.endOfDayAnalysis.length}/1000</span>
                </div>

                {/* Interactive Discipline Score Rating scale */}
                <div className="bg-zinc-950/40 border border-zinc-850/80 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-zinc-400 uppercase tracking-wider text-[10px]">Discipline Score:</span>
                    <span className={`font-mono font-bold px-2.2 py-0.5 rounded text-[10px] border ${
                      activeEntry.disciplineScore 
                        ? activeEntry.disciplineScore >= 8 
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/15'
                          : activeEntry.disciplineScore >= 5
                          ? 'bg-amber-500/10 text-amber-400 border-amber-500/15'
                          : 'bg-rose-500/10 text-rose-405 border-rose-500/15'
                        : 'bg-zinc-950 text-zinc-500 border-zinc-850'
                    }`}>
                      {activeEntry.disciplineScore ? `${activeEntry.disciplineScore} / 10` : 'NOT RATED'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => (
                      <button
                        key={score}
                        disabled={!isSelectedEditable}
                        onClick={() => handleUpdateDisciplineScore(score)}
                        className={`w-7 h-7 rounded-lg text-xs font-mono font-bold flex items-center justify-center transition-all ${
                          activeEntry.disciplineScore === score
                            ? 'bg-purple-600 border border-purple-400 text-white font-black scale-105'
                            : 'bg-zinc-950 border border-zinc-850 text-zinc-400 hover:text-zinc-200'
                        } ${!isSelectedEditable ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-zinc-700'}`}
                        title={isSelectedEditable ? `Rate discipline as ${score}/10` : 'Log is read-only'}
                      >
                        {score}
                      </button>
                    ))}
                  </div>
                </div>
                
                <textarea
                  value={activeEntry.endOfDayAnalysis}
                  onChange={(e) => handleUpdateSection('endOfDayAnalysis', e.target.value)}
                  disabled={!isSelectedEditable}
                  placeholder={isSelectedEditable ? "Grade your execution discipline today (1-10). Write the prominent core lesson of this daily session..." : "No log saved for this section."}
                  rows={4}
                  className={`w-full bg-zinc-950 border text-xs p-3.5 rounded-xl text-zinc-250 outline-none focus:border-zinc-700 resize-none font-sans leading-relaxed ${
                    isSelectedEditable ? 'border-zinc-850' : 'border-zinc-850/60 bg-zinc-950/20 text-zinc-400 cursor-not-allowed'
                  }`}
                />
              </div>

            </div>

            {/* RIGHT PANE: Linked Live Trades (Spans 5 Columns on Desktop inner grid) */}
            <div className="md:col-span-5 p-5 space-y-4 bg-zinc-950/15">
              
              <div className="flex flex-col pb-2 border-b border-zinc-800">
                <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest leading-none">Linked Market Proof</span>
                <div className="flex justify-between items-center mt-1.5">
                  <h3 className="text-xs font-bold font-mono text-zinc-200 uppercase">Daily Execution Slots</h3>
                  <span className="text-[10px] font-mono font-bold bg-zinc-900 text-emerald-400 border border-zinc-800 rounded px-2 py-0.5">
                    {filteredLiveTrades.length} Trades
                  </span>
                </div>
              </div>

              {/* Brief stats overview panel of selected calendar day */}
              {filteredLiveTrades.length > 0 && (
                <div className="grid grid-cols-2 gap-2 bg-zinc-950/60 border border-zinc-850 rounded-xl p-2.5 font-mono text-[10px]">
                  <div>
                    <span className="text-zinc-550 block">WIN / LOSS</span>
                    <span className="font-bold text-zinc-200">{dailyMetrics.wins}W - {dailyMetrics.losses}L</span>
                  </div>
                  <div>
                    <span className="text-zinc-550 block">COMBINED RETURN</span>
                    <span className={`font-bold ${dailyMetrics.totalR >= 0 ? 'text-emerald-400' : 'text-rose-450'}`}>
                      {dailyMetrics.totalR >= 0 ? `+${dailyMetrics.totalR.toFixed(2)}` : dailyMetrics.totalR.toFixed(2)} R
                    </span>
                  </div>
                </div>
              )}

              {/* Trades Feed list */}
              {filteredLiveTrades.length === 0 ? (
                <div className="border border-dashed border-zinc-800 bg-zinc-950/20 rounded-xl p-6 text-center space-y-2 py-12">
                  <AlertCircle className="w-6 h-6 mx-auto text-zinc-650" />
                  <p className="text-zinc-450 font-sans text-xs font-semibold">No Live Logs Executed</p>
                  <p className="text-[10px] text-zinc-550 font-sans max-w-[180px] mx-auto leading-relaxed">
                    No forward live trades match date {selectedDate} in registry. Linked trades render automatically to proof.
                  </p>
                </div>
              ) : (
                <div className="space-y-4 max-h-[660px] overflow-y-auto pr-1">
                  {filteredLiveTrades.map((trade) => {
                    const system = systems.find(s => s.id === trade.systemId);
                    const hasNotes = trade.notes && trade.notes.trim() !== '';

                    return (
                      <div 
                        key={trade.id}
                        className="p-3 bg-zinc-900 border border-zinc-850 rounded-xl space-y-2.5 overflow-hidden shadow-sm"
                      >
                        {/* Header line */}
                        <div className="flex justify-between items-center text-xs font-mono">
                          <strong className="text-zinc-150">
                            #{trade.tradeNumber} [{trade.pair}]
                          </strong>

                          <span className={`text-[8.5px] font-mono font-bold uppercase rounded px-1.5 py-0.5 border ${
                            trade.status === 'won'
                              ? 'bg-emerald-500/10 text-emerald-450 border-emerald-500/15'
                              : trade.status === 'lost'
                              ? 'bg-rose-500/10 text-rose-405 border-rose-500/15'
                              : trade.status === 'breakeven'
                              ? 'bg-zinc-800 text-zinc-350 border-zinc-800'
                              : 'bg-amber-500/10 text-amber-450 border-amber-500/15'
                          }`}>
                            {trade.status.toUpperCase()}
                          </span>
                        </div>

                        {/* Numeric details row */}
                        <div className="grid grid-cols-3 gap-1 bg-zinc-955/60 p-2 rounded-lg font-mono text-[9px] text-zinc-400">
                          <div>
                            <span className="block text-zinc-650 text-[8px] uppercase font-bold">Entry</span>
                            <span>{trade.entryPrice}</span>
                          </div>
                          <div>
                            <span className="block text-zinc-650 text-[8px] uppercase font-bold">Direction</span>
                            <span className={trade.direction === 'long' ? 'text-emerald-400 font-medium' : 'text-rose-405 font-medium'}>
                              {trade.direction.toUpperCase()}
                            </span>
                          </div>
                          <div>
                            <span className="block text-zinc-650 text-[8px] uppercase font-bold">R-Multiple</span>
                            <span className={trade.rMultiple !== undefined && trade.rMultiple > 0 ? 'text-emerald-450 font-bold' : ''}>
                              {trade.rMultiple !== undefined ? `${trade.rMultiple}R` : 'Open'}
                            </span>
                          </div>
                        </div>

                        <TradeSnapshots trade={trade} />

                        {/* Attached Setup Chart visual trigger if uploaded */}
                        {trade.image && (
                          <div className="relative rounded overflow-hidden max-h-24 select-none border border-zinc-850 bg-black/40">
                            <img 
                              src={trade.image} 
                              alt="Setup Chart Link" 
                              className="w-full h-auto object-cover max-h-24 hover:scale-105 transition-all duration-300" 
                              referrerPolicy="no-referrer"
                            />
                          </div>
                        )}

                        {/* Extracted thought process block */}
                        <div className="space-y-1">
                          <span className="block text-[8.5px] font-mono text-zinc-550 uppercase tracking-wider font-semibold">Logged Thought Process :</span>
                          
                          {hasNotes ? (
                            <p className="text-[10px] text-zinc-350 leading-relaxed bg-black/30 p-2.5 rounded-lg border border-zinc-850/50 font-sans italic relative">
                              {trade.notes}
                            </p>
                          ) : (
                            <p className="text-[10.5px] text-zinc-550 bg-black/10 p-2 rounded border border-dashed border-zinc-850/80 font-sans italic text-center">
                              ⚠ No live thought process notes were saved during the session.
                            </p>
                          )}
                        </div>

                        {/* Associated trade system name */}
                        <div className="text-[8.5px] font-mono text-zinc-550 text-right pt-0.5 truncate">
                          System: <span className="text-zinc-400">{system?.name || 'Manual Setup'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

            </div>

          </div>
          ) : (
            /* Monthly Performance Summary View */
            <div className="p-6 space-y-6 animate-in fade-in duration-200">
              
              {/* Summary Stats Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                
                {/* Stat 1: Logged Days */}
                <div className="bg-zinc-950/40 border border-zinc-850 p-3.5 rounded-xl space-y-1.5 shadow-sm">
                  <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest block font-bold leading-none">Journal Logs</span>
                  <div className="flex items-baseline gap-1">
                    <span className="text-xl font-bold font-mono text-zinc-100">{monthlySummary.loggedCount}</span>
                    <span className="text-[10px] font-mono text-zinc-550">Days</span>
                  </div>
                  <p className="text-[9px] text-zinc-455 font-sans leading-relaxed">
                    Active logs in {MONTHS[currentMonth]} {currentYear}
                  </p>
                </div>

                {/* Stat 2: Avg Discipline */}
                <div className="bg-zinc-950/40 border border-zinc-850 p-3.5 rounded-xl space-y-1.5 shadow-sm">
                  <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest block font-bold leading-none">Avg Discipline</span>
                  <div className="flex items-baseline gap-1">
                    <span className="text-xl font-bold font-mono text-purple-400">{monthlySummary.avgDiscipline.toFixed(1)}</span>
                    <span className="text-[10px] font-mono text-zinc-550">/ 10</span>
                  </div>
                  {/* Miniature score bar */}
                  <div className="w-full bg-zinc-900 h-1.5 rounded-full overflow-hidden mt-1 bg-zinc-950 border border-zinc-850/40">
                    <div 
                      className="bg-purple-500 h-full transition-all duration-300" 
                      style={{ width: `${monthlySummary.avgDiscipline * 10}%` }} 
                    />
                  </div>
                </div>

                {/* Stat 3: Total Return */}
                <div className="bg-zinc-950/40 border border-zinc-850 p-3.5 rounded-xl space-y-1.5 shadow-sm">
                  <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest block font-bold leading-none">Net Return</span>
                  <div className="flex items-baseline gap-1">
                    <span className={`text-xl font-bold font-mono ${monthlySummary.totalR >= 0 ? 'text-emerald-400' : 'text-rose-455'}`}>
                      {monthlySummary.totalR >= 0 ? `+${monthlySummary.totalR.toFixed(2)}` : monthlySummary.totalR.toFixed(2)}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-550">R</span>
                  </div>
                  <p className="text-[9px] text-zinc-455 font-sans leading-relaxed">
                    Across {monthlySummary.totalTrades} live trade entries
                  </p>
                </div>

                {/* Stat 4: Trade Outcome */}
                <div className="bg-zinc-950/40 border border-zinc-850 p-3.5 rounded-xl space-y-1.5 shadow-sm">
                  <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest block font-bold leading-none">Win Ratio</span>
                  <div className="flex items-baseline gap-1">
                    <span className="text-xl font-bold font-mono text-emerald-400">{monthlySummary.winRate.toFixed(1)}%</span>
                  </div>
                  <div className="text-[9px] font-mono text-zinc-505 leading-none truncate">
                    {monthlySummary.wins}W - {monthlySummary.losses}L {monthlySummary.breakevens > 0 && `- ${monthlySummary.breakevens}BE`}
                  </div>
                </div>

              </div>

              {/* Long-Term Progress Visualization Charts Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                
                {/* Visual Chart 1: Discipline Trends Index */}
                <div className="bg-zinc-950/40 border border-zinc-850 p-4 rounded-xl space-y-3 shadow-md">
                  <div className="flex items-center justify-between border-b border-zinc-855 pb-2">
                    <div className="flex items-center gap-1.5">
                      <Smile className="w-4 h-4 text-purple-400" />
                      <span className="text-xs font-mono font-bold text-zinc-300 uppercase tracking-wider">Discipline Scores Index</span>
                    </div>
                    <span className="text-[10px] font-mono text-zinc-550 bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-855">1-10 Calibration</span>
                  </div>
                  <div className="h-44 w-full">
                    {monthlySummary.chartData.every(d => d.disciplineScore === null) ? (
                      <div className="h-full flex flex-col items-center justify-center font-mono text-[10px] text-zinc-600 italic space-y-1 bg-zinc-950/10 border border-dashed border-zinc-850/60 rounded-xl">
                        <span>No discipline ratings recorded this month.</span>
                        <span className="text-[9px]">Rate setups on your workspace page daily.</span>
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={monthlySummary.chartData} margin={{ top: 5, right: 5, left: -32, bottom: 0 }}>
                          <CartesianGrid stroke="#1c1917" strokeDasharray="3 3" vertical={false} />
                          <XAxis dataKey="dayNum" stroke="#52525b" fontSize={8} tickLine={false} />
                          <YAxis stroke="#52525b" fontSize={8} tickLine={false} domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} />
                          <Tooltip
                            cursor={{ fill: 'rgba(168, 85, 247, 0.04)' }}
                            content={({ active, payload }) => {
                              if (active && payload && payload.length) {
                                const data = payload[0].payload;
                                return (
                                  <div className="bg-zinc-950/95 border border-zinc-800 p-2.5 rounded-lg font-mono text-[9.5px] shadow-2xl text-left space-y-1">
                                    <p className="font-bold text-zinc-200 border-b border-zinc-850 pb-1">Day {data.dayNum}</p>
                                    <p className="text-purple-400 font-bold">Discipline Score: {data.disciplineScore !== null ? `${data.disciplineScore}/10` : 'Not Rated'}</p>
                                    {data.dailyR !== 0 && (
                                      <p className={data.dailyR >= 0 ? "text-emerald-410" : "text-rose-455"}>
                                        Result: {data.dailyR >= 0 ? '+' : ''}{data.dailyR}R
                                      </p>
                                    )}
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          <Bar dataKey="disciplineScore" fill="var(--accent-ink)" radius={[2, 2, 0, 0]} maxBarSize={12} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                {/* Visual Chart 2: Cumulative Return Curve */}
                <div className="bg-zinc-950/40 border border-zinc-850 p-4 rounded-xl space-y-3 shadow-md">
                  <div className="flex items-center justify-between border-b border-zinc-855 pb-2">
                    <div className="flex items-center gap-1.5">
                      <TrendingUp className="w-4 h-4 text-emerald-400" />
                      <span className="text-xs font-mono font-bold text-zinc-300 uppercase tracking-wider">Cumulative Return Curve</span>
                    </div>
                    <span className="text-[10px] font-mono text-zinc-550 bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-855">Yield Curve in R</span>
                  </div>
                  <div className="h-44 w-full">
                    {monthlySummary.chartData.every(d => d.dailyR === 0) ? (
                      <div className="h-full flex flex-col items-center justify-center font-mono text-[10px] text-zinc-600 italic space-y-1 bg-zinc-950/10 border border-dashed border-zinc-850/60 rounded-xl">
                        <span>No trade results registered this month.</span>
                        <span className="text-[9px]">Enter forward trades in logging tables automatically.</span>
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={monthlySummary.chartData} margin={{ top: 5, right: 10, left: -28, bottom: 0 }}>
                          <CartesianGrid stroke="#1c1917" strokeDasharray="3 3" />
                          <XAxis dataKey="dayNum" stroke="#52525b" fontSize={8} tickLine={false} />
                          <YAxis stroke="#52525b" fontSize={8} tickLine={false} tickFormatter={(val) => `${val >= 0 ? '+' : ''}${val}R`} />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (active && payload && payload.length) {
                                const data = payload[0].payload;
                                return (
                                  <div className="bg-zinc-950/95 border border-zinc-800 p-2.5 rounded-lg font-mono text-[9.5px] shadow-2xl text-left space-y-1">
                                    <p className="font-bold text-zinc-200 border-b border-zinc-850 pb-1">Day {data.dayNum}</p>
                                    <p className={data.dailyR >= 0 ? 'text-emerald-400' : 'text-rose-455'}>Daily Output: {data.dailyR >= 0 ? '+' : ''}{data.dailyR}R</p>
                                    <p className="text-zinc-150 font-bold">Cumulative Curve: {data.cumulativeR >= 0 ? '+' : ''}{data.cumulativeR}R</p>
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          <Line 
                            type="monotone" 
                            dataKey="cumulativeR" 
                            stroke="#10b981" 
                            strokeWidth={2} 
                            dot={false}
                            activeDot={{ r: 4, strokeWidth: 1.5, stroke: '#09090b', fill: '#34d399' }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

              </div>

              {/* Rules Discipline vs Performance Correlation matrix */}
              <div className="bg-zinc-950/60 border border-zinc-850 rounded-xl p-4 sm:p-5 space-y-4 shadow-md">
                <div className="flex flex-col border-b border-zinc-850 pb-2">
                  <span className="text-[9px] font-mono text-purple-400 uppercase tracking-widest font-bold">Behavioral Edge Calibration</span>
                  <div className="flex items-center justify-between mt-1">
                    <h3 className="text-xs font-bold font-mono text-zinc-200 uppercase tracking-wide flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                      <span>Quantitative Discipline & Edge Correlation</span>
                    </h3>
                    <span className="text-[10px] font-mono text-zinc-550 italic hidden sm:inline">Discipline leads directly to edge</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  
                  {/* High Discipline Case block */}
                  <div className="bg-zinc-900/60 p-4 rounded-xl border border-emerald-500/10 space-y-3.5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-16 h-16 bg-emerald-500/5 blur-xl rounded-full" />
                    
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono font-bold uppercase text-emerald-400 bg-emerald-500/10 px-2 py-0.5 border border-emerald-500/20 rounded flex items-center gap-1">
                        <Smile className="w-3.5 h-3.5 text-emerald-400" />
                        <span>High Discipline (Score 8 - 10)</span>
                      </span>
                      <span className="text-[10px] font-mono font-bold text-zinc-400 bg-zinc-950 px-2 py-0.5 rounded border border-zinc-850">
                        {monthlySummary.correlation.high.days} Calendar Days
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                      <div className="bg-zinc-950/50 p-2 rounded-lg border border-zinc-850/40">
                        <span className="text-[9px] text-zinc-550 block uppercase font-bold">Total Trades</span>
                        <span className="font-bold text-zinc-200">{monthlySummary.correlation.high.trades} Executed</span>
                      </div>
                      <div className="bg-zinc-950/50 p-2 rounded-lg border border-zinc-850/40">
                        <span className="text-[9px] text-zinc-550 block uppercase font-bold">Win rate</span>
                        <span className="font-bold text-emerald-400">{monthlySummary.correlation.high.winRate.toFixed(1)}%</span>
                      </div>
                      <div className="col-span-2 bg-zinc-950/70 p-2.5 rounded-lg border border-emerald-500/20 flex justify-between items-center">
                        <span className="text-[9px] text-zinc-400 uppercase font-bold">Total Discipline Return</span>
                        <span className={`text-[13px] font-black font-mono ${monthlySummary.correlation.high.totalR >= 0 ? 'text-emerald-400' : 'text-rose-455'}`}>
                          {monthlySummary.correlation.high.totalR >= 0 ? `+${monthlySummary.correlation.high.totalR.toFixed(2)}` : monthlySummary.correlation.high.totalR.toFixed(2)} R
                        </span>
                      </div>
                    </div>

                    <p className="text-[10px] text-zinc-400 font-sans leading-relaxed">
                      Statistically verifies whether premium emotional readiness and strict setup adherence translate to higher win rates and lower drawdown factors.
                    </p>
                  </div>

                  {/* Low / Unrated Discipline Case block */}
                  <div className="bg-zinc-900/40 p-4 rounded-xl border border-rose-500/10 space-y-3.5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-16 h-16 bg-rose-500/5 blur-xl rounded-full" />
                    
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono font-bold uppercase text-amber-500 bg-amber-500/10 px-2 py-0.5 border border-amber-500/20 rounded flex items-center gap-1">
                        <TrendingDown className="w-3.5 h-3.5 text-amber-500" />
                        <span>Friction / Unrated (Score 1 - 7)</span>
                      </span>
                      <span className="text-[10px] font-mono font-bold text-zinc-400 bg-zinc-950 px-2 py-0.5 rounded border border-zinc-850">
                        {monthlySummary.correlation.low.days} Calendar Days
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                      <div className="bg-zinc-950/50 p-2 rounded-lg border border-zinc-850/40">
                        <span className="text-[9px] text-zinc-550 block uppercase font-bold">Total Trades</span>
                        <span className="font-bold text-zinc-200">{monthlySummary.correlation.low.trades} Executed</span>
                      </div>
                      <div className="bg-zinc-950/50 p-2 rounded-lg border border-zinc-850/40">
                        <span className="text-[9px] text-zinc-550 block uppercase font-bold">Win rate</span>
                        <span className="font-bold text-rose-400">{monthlySummary.correlation.low.winRate.toFixed(1)}%</span>
                      </div>
                      <div className="col-span-2 bg-zinc-950/70 p-2.5 rounded-lg border border-rose-500/20 flex justify-between items-center">
                        <span className="text-[9px] text-zinc-400 uppercase font-bold">Total Friction Return</span>
                        <span className={`text-[13px] font-black font-mono ${monthlySummary.correlation.low.totalR >= 0 ? 'text-emerald-450' : 'text-rose-450'}`}>
                          {monthlySummary.correlation.low.totalR >= 0 ? `+${monthlySummary.correlation.low.totalR.toFixed(2)}` : monthlySummary.correlation.low.totalR.toFixed(2)} R
                        </span>
                      </div>
                    </div>

                    <p className="text-[10px] text-zinc-450 font-sans leading-relaxed">
                      Reflects performance intervals where missing logs, rule bending, fatigue, revenge trading, or suboptimal plans increase friction risk.
                    </p>
                  </div>

                </div>
              </div>

              {/* Day-by-Day Historical Breakdown */}
              <div className="space-y-3.5">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                    <h3 className="text-xs font-bold font-mono text-zinc-200 uppercase tracking-wide">
                      Monthly Execution Ledger
                    </h3>
                  </div>
                  <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-semibold">
                    Days with activity
                  </span>
                </div>

                {monthlySummary.daysBreakdown.length === 0 ? (
                  <div className="border border-dashed border-zinc-800 bg-zinc-950/20 rounded-2xl p-10 text-center space-y-3">
                    <AlertCircle className="w-8 h-8 mx-auto text-zinc-500" />
                    <h4 className="text-zinc-400 font-mono text-xs font-bold uppercase tracking-wider">No Activity Logged</h4>
                    <p className="text-zinc-450 font-sans text-xs max-w-sm mx-auto leading-relaxed">
                      You haven't logged any trades or written journal entries for {MONTHS[currentMonth]} {currentYear} yet. Choose days in the calendar on the left to start planning.
                    </p>
                  </div>
                ) : (
                  <div className="border border-zinc-800 rounded-2xl bg-zinc-950/10 overflow-hidden divide-y divide-zinc-800">
                    
                    {/* Header Columns */}
                    <div className="grid grid-cols-12 gap-2 bg-zinc-950/50 p-3.5 text-[9.5px] font-mono font-bold text-zinc-550 uppercase tracking-wider border-b border-zinc-805">
                      <div className="col-span-3">Date</div>
                      <div className="col-span-2 text-center">Discipline</div>
                      <div className="col-span-3 text-center">Market Proof</div>
                      <div className="col-span-3">End Of Day Insight</div>
                      <div className="col-span-1 text-right border-zinc-800">Review</div>
                    </div>

                    {/* Rows */}
                    <div className="max-h-[500px] overflow-y-auto divide-y divide-zinc-850/60 leading-none">
                      {monthlySummary.daysBreakdown.map((row) => {
                        // Formatting short date
                        const d = new Date(row.date);
                        const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
                        const monthName = d.toLocaleDateString('en-US', { month: 'short' });
                        
                        return (
                          <div 
                            key={row.date}
                            className="grid grid-cols-12 gap-2 p-3.5 items-center hover:bg-zinc-950/40 transition-colors"
                          >
                            {/* Date Column */}
                            <div className="col-span-3 flex flex-col">
                              <span className="text-xs font-mono text-zinc-200 font-bold">{monthName} {row.dayNum}</span>
                              <span className="text-[9px] font-mono text-zinc-550 tracking-wide uppercase font-semibold">{dayName}</span>
                            </div>

                            {/* Discipline Column */}
                            <div className="col-span-2 flex justify-center">
                              {row.disciplineScore !== undefined ? (
                                <span className={`text-[9.5px] font-mono font-bold px-2 py-0.5 rounded border ${
                                  row.disciplineScore >= 8 
                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/15'
                                    : row.disciplineScore >= 5
                                    ? 'bg-amber-500/10 text-amber-400 border-amber-500/15'
                                    : 'bg-rose-500/10 text-rose-405 border-rose-500/15'
                                }`}>
                                  {row.disciplineScore} / 10
                                </span>
                              ) : (
                                <span className="text-[9px] font-mono text-zinc-600 bg-zinc-900 border border-zinc-850 px-1.5 py-0.5 rounded">
                                  Not Rated
                                </span>
                              )}
                            </div>

                            {/* Market Proof Column */}
                            <div className="col-span-3 text-center">
                              {row.tradesCount > 0 ? (
                                <div className="flex flex-col items-center">
                                  <span className="text-xs font-mono font-extrabold text-zinc-300">
                                    {row.tradesCount} Trade{row.tradesCount > 1 ? 's' : ''}
                                  </span>
                                  <div className="flex items-center gap-1.5 text-[9px] font-semibold font-mono font-bold">
                                    <span className="text-emerald-450">{row.wins}W</span>
                                    <span className="text-zinc-650">|</span>
                                    <span className="text-rose-455">{row.losses}L</span>
                                    <span className="text-zinc-650">|</span>
                                    <span className={row.totalR >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-405 font-bold'}>
                                      {row.totalR >= 0 ? `+${row.totalR.toFixed(1)}R` : `${row.totalR.toFixed(1)}R`}
                                    </span>
                                  </div>
                                </div>
                              ) : (
                                <span className="text-[9px] font-mono text-zinc-550 font-semibold italic">
                                  No Execution logs
                                </span>
                              )}
                            </div>

                            {/* End of Day Insight Column */}
                            <div className="col-span-3">
                              {row.endOfDayAnalysis ? (
                                <p className="text-[10px] text-zinc-450 font-sans truncate leading-relaxed max-w-[160px]" title={row.endOfDayAnalysis}>
                                  {row.endOfDayAnalysis}
                                </p>
                              ) : (
                                <span className="text-[9px] text-zinc-600 font-sans italic">
                                  No daily lesson recorded.
                                </span>
                              )}
                            </div>

                            {/* Review Column (Quick Jump) */}
                            <div className="col-span-1 text-right">
                              <button
                                onClick={() => {
                                  setSelectedDate(row.date);
                                  setActiveTab('daily');
                                }}
                                className="p-1.5 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white cursor-pointer transition-colors border border-transparent hover:border-zinc-700 select-none inline-block animate-pulse"
                                title="Open this day's workspace details"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            </div>

                          </div>
                        );
                      })}
                    </div>

                  </div>
                )}

              </div>

            </div>
          )}

        </div>

      </div>

    </div>
  );
}
