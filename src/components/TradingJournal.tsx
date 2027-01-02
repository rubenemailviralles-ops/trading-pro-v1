import React, { useEffect, useState, useMemo } from 'react';
import { dayOf, sideOf, statusOf } from '../words';
import { LiveTrade, TradingSystem, JournalEntry } from '../types';
import { TradeSnapshots } from './TradeSnapshots';
import { flush, onOtherTab, readData, saveData } from '../storage';
import { mergeChanges } from '../merge';
import { checkJournals } from '../checkData';
import { 
  Calendar as CalendarIcon, 
  ChevronLeft, 
  ChevronRight, 
  ChevronDown,
  Lock, 
  Unlock, 
  Save, 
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
import { localeOr } from '../i18n';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip} from 'recharts';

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
    () => checkJournals(readData('trading_journals_data'))
  );
  
  useEffect(() => onOtherTab<Record<string, JournalEntry>>('trading_journals_data', (before, after) => {
    setJournals(current => mergeChanges(before, current, after));
  }), []);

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
    <div className="journal-page" id="trading-journal-page">
      
      {/* 2. Main Workstation Partitioning */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* LEFT COLUMN: Calendar Picker & Day Navigator (4 Columns on Desktop) */}
        <div className="lg:col-span-4 xl:col-span-3 panel"><div className="flex flex-col gap-3">
          <div 
            className="flex justify-between items-center pb-2 border-b border-zinc-805 cursor-pointer select-none group/nav-date"
            onClick={toggleNavigateDateMinimized}
          >
            <div className="flex items-center gap-1.5 text-zinc-200">
              <button
                type="button"
                className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/nav-date:text-white transition-all cursor-pointer flex items-center justify-center"
                title={isNavigateDateMinimized ? "Show the calendar" : "Hide the calendar"}
              >
                <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isNavigateDateMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
              </button>
              <span className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-400 group-hover/nav-date:text-zinc-200 transition-colors">
                Pick a day
              </span>
            </div>
            
            {isNavigateDateMinimized ? (
              <span className="text-[13px] font-medium text-zinc-100">
                {dayOf(selectedDate)}
              </span>
            ) : (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleGoToToday();
                }}
                className="flex items-center gap-1 bg-zinc-950/60 border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800 px-2 py-1 rounded-lg text-[10px] font-mono text-zinc-300 hover:text-white transition-all cursor-pointer"
              >
                <span>Today</span>
              </button>
            )}
          </div>

          {!isNavigateDateMinimized && (
            <div className="space-y-5 animate-in fade-in duration-200">
              {/* Interactive Custom Calendar Widget */}
              <div className="space-y-3">
                
                {/* Month / Year header navigator */}
                <div className="flex items-center justify-between">
                  <button 
                    onClick={handlePrevMonth}
                    aria-label="Month before"
                    className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer transition-all"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  
                  <span className="text-xs font-bold font-mono text-zinc-250 select-none">
                    {MONTHS[currentMonth]} {currentYear}
                  </span>

                  <button 
                    onClick={handleNextMonth}
                    aria-label="Month after"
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
                        aria-pressed={isCellSelected}
                        className={`journal-day ${isCellToday ? 'is-today' : ''} ${isJourneled ? 'is-written' : ''}`}
                      >
                        <span>{cell.day}</span>
                        
                      </button>
                    );
                  })}
                </div>
              </div>

              <p className="text-xs text-zinc-500">{isSelectedEditable ? 'Days with a dot have an entry.' : 'Past days can be read, but not changed.'}</p>
            </div>
          )}
        </div></div>

        {/* RIGHT COLUMN: Unified Workstation Container (8 Columns on Desktop) */}
        <div className="lg:col-span-8 xl:col-span-9 journal-box" id="unified-journal-box">
          
          {/* Header of workspace - shared across both sub-panels */}
          <div className="journal-bar">
            <div className="replay-segment" role="group" aria-label="Show">
              <button type="button" aria-pressed={activeTab === 'daily'} onClick={() => setActiveTab('daily')}>Day</button>
              <button type="button" aria-pressed={activeTab === 'monthly'} onClick={() => setActiveTab('monthly')}>Month</button>
            </div>

            <div className="flex items-center gap-2">
              {activeTab === 'daily' && isSelectedEditable && (
                <button
                  onClick={handleManualSave}
                  className="replay-button is-strong"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saveStatus === 'saved' ? 'Saved ✓' : 'Save'}</span>
                </button>
              )}
              
              <button
                type="button"
                onClick={toggleDailyLedgerMinimized}
                className="replay-icon"
                title={isDailyLedgerMinimized ? "Show" : "Hide"}
              >
                <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isDailyLedgerMinimized ? '-rotate-90' : ''}`} />
              </button>
            </div>
          </div>

          {isDailyLedgerMinimized ? (
            <div className="p-10 text-center space-y-3 bg-zinc-950/30 py-20 border-t border-zinc-850 animate-in fade-in duration-200 flex flex-col items-center justify-center">
              <BookOpen className="w-8 h-8 mx-auto text-zinc-500 animate-pulse" />
              <h4 className="text-zinc-300 font-mono text-xs font-bold uppercase tracking-wider">
                {activeTab === 'daily' ? 'Day is hidden' : 'Monthly summary is hidden'}
              </h4>
              <p className="text-zinc-500 font-sans text-xs max-w-sm mx-auto leading-relaxed">
                Press the arrow above to show it again.
              </p>
            </div>
          ) : activeTab === 'daily' ? (
            /* Unified Two-Pane Workspace Grid */
            <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-zinc-800">
            
            {/* LEFT PANE: 4 Journal Questionnaire Sheets (Spans 7 Columns on Desktop inner grid) */}
            <div className="md:col-span-7 p-5 space-y-6">
              
              {/* Section 1: Personal Journal */}
              <div className="space-y-2.5">
                <div className="journal-question">
                  <label htmlFor="journal-personalJournal"><b>How do you feel?</b> Sleep, energy and mood</label>
                  {activeEntry.personalJournal.length > 800 && <span>{activeEntry.personalJournal.length}/1000</span>}
                </div>

                <textarea
                  id="journal-personalJournal"
                  value={activeEntry.personalJournal}
                  onChange={(e) => handleUpdateSection('personalJournal', e.target.value)}
                  disabled={!isSelectedEditable}
                  placeholder={isSelectedEditable ? "Slept well? Calm, tired or in a hurry?" : "Nothing was written here."}
                  rows={4}
                  className={`w-full bg-zinc-950 border text-xs p-3.5 rounded-xl text-zinc-250 outline-none focus:border-zinc-700 resize-none font-sans leading-relaxed ${
                    isSelectedEditable ? 'border-zinc-850' : 'border-zinc-850/60 bg-zinc-950/20 text-zinc-400 cursor-not-allowed'
                  }`}
                />
              </div>

              {/* Section 2: Market Open Thoughts */}
              <div className="space-y-2.5">
                <div className="journal-question">
                  <label htmlFor="journal-marketOpenThoughts"><b>What is the plan?</b> Setups, levels and news to watch</label>
                  {activeEntry.marketOpenThoughts.length > 800 && <span>{activeEntry.marketOpenThoughts.length}/1000</span>}
                </div>

                <textarea
                  id="journal-marketOpenThoughts"
                  value={activeEntry.marketOpenThoughts}
                  onChange={(e) => handleUpdateSection('marketOpenThoughts', e.target.value)}
                  disabled={!isSelectedEditable}
                  placeholder={isSelectedEditable ? "Which setup are you waiting for, and where?" : "Nothing was written here."}
                  rows={4}
                  className={`w-full bg-zinc-950 border text-xs p-3.5 rounded-xl text-zinc-250 outline-none focus:border-zinc-700 resize-none font-sans leading-relaxed ${
                    isSelectedEditable ? 'border-zinc-850' : 'border-zinc-850/60 bg-zinc-950/20 text-zinc-400 cursor-not-allowed'
                  }`}
                />
              </div>

              {/* Section 3: Trade Execution Thoughts */}
              <div className="space-y-2.5">
                <div className="journal-question">
                  <label htmlFor="journal-tradeExecutionThoughts"><b>How did the trades go?</b> Entries, exits and what you felt</label>
                  {activeEntry.tradeExecutionThoughts.length > 800 && <span>{activeEntry.tradeExecutionThoughts.length}/1000</span>}
                </div>

                <textarea
                  id="journal-tradeExecutionThoughts"
                  value={activeEntry.tradeExecutionThoughts}
                  onChange={(e) => handleUpdateSection('tradeExecutionThoughts', e.target.value)}
                  disabled={!isSelectedEditable}
                  placeholder={isSelectedEditable ? "Did you follow the plan? Where did you not?" : "Nothing was written here."}
                  rows={4}
                  className={`w-full bg-zinc-950 border text-xs p-3.5 rounded-xl text-zinc-250 outline-none focus:border-zinc-700 resize-none font-sans leading-relaxed ${
                    isSelectedEditable ? 'border-zinc-850' : 'border-zinc-850/60 bg-zinc-950/20 text-zinc-400 cursor-not-allowed'
                  }`}
                />
              </div>

              {/* Section 4: End of Day Analysis */}
              <div className="space-y-2.5">
                <div className="journal-question">
                  <label htmlFor="journal-endOfDayAnalysis"><b>What did you learn?</b> One thing to keep, one thing to change</label>
                  {activeEntry.endOfDayAnalysis.length > 800 && <span>{activeEntry.endOfDayAnalysis.length}/1000</span>}
                </div>

                {/* Interactive Discipline Score Rating scale */}
                <div className="bg-zinc-950/40 border border-zinc-850/80 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-zinc-400 uppercase tracking-wider text-[10px]">How well did you keep to your rules?</span>
                    <span className={`font-mono font-bold px-2.2 py-0.5 rounded text-[10px] border ${
                      activeEntry.disciplineScore 
                        ? activeEntry.disciplineScore >= 8 
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/15'
                          : activeEntry.disciplineScore >= 5
                          ? 'bg-amber-500/10 text-amber-400 border-amber-500/15'
                          : 'bg-rose-500/10 text-rose-405 border-rose-500/15'
                        : 'bg-zinc-950 text-zinc-500 border-zinc-850'
                    }`}>
                      {activeEntry.disciplineScore ? `${activeEntry.disciplineScore} / 10` : 'Not rated'}
                    </span>
                  </div>

                  <div className="journal-scores">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => (
                      <button
                        key={score}
                        disabled={!isSelectedEditable}
                        onClick={() => handleUpdateDisciplineScore(score)}
                        aria-pressed={activeEntry.disciplineScore === score}
                        title={isSelectedEditable ? `${score} out of 10` : 'Past days cannot be changed'}
                      >
                        {score}
                      </button>
                    ))}
                  </div>
                </div>
                
                <textarea
                  id="journal-endOfDayAnalysis"
                  value={activeEntry.endOfDayAnalysis}
                  onChange={(e) => handleUpdateSection('endOfDayAnalysis', e.target.value)}
                  disabled={!isSelectedEditable}
                  placeholder={isSelectedEditable ? "What will you do differently tomorrow?" : "Nothing was written here."}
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
                <div className="flex justify-between items-center mt-1.5">
                  <h3 className="text-xs font-bold font-mono text-zinc-200 uppercase">Trades this day</h3>
                  <span className="text-xs text-zinc-400">
                    {filteredLiveTrades.length}
                  </span>
                </div>
              </div>

              {/* Brief stats overview panel of selected calendar day */}
              {filteredLiveTrades.length > 0 && (
                <div className="grid grid-cols-2 gap-2 bg-zinc-950/60 border border-zinc-850 rounded-xl p-2.5 font-mono text-[10px]">
                  <div>
                    <span className="text-zinc-550 block">Won and lost</span>
                    <span className="font-bold text-zinc-200">{dailyMetrics.wins}W - {dailyMetrics.losses}L</span>
                  </div>
                  <div>
                    <span className="text-zinc-550 block">Result</span>
                    <span className={`font-bold ${dailyMetrics.totalR >= 0 ? 'text-emerald-400' : 'text-rose-450'}`}>
                      {dailyMetrics.totalR >= 0 ? `+${dailyMetrics.totalR.toFixed(2)}` : dailyMetrics.totalR.toFixed(2)} R
                    </span>
                  </div>
                </div>
              )}

              {/* Trades Feed list */}
              {filteredLiveTrades.length === 0 ? (
                <div className="border border-dashed border-zinc-800 bg-zinc-950/20 rounded-xl p-6 text-center space-y-2 py-12">
                  <p className="text-zinc-300 text-[13px] font-medium">No trades this day</p>
                  <p className="text-[10px] text-zinc-550 font-sans max-w-[180px] mx-auto leading-relaxed">
                    Live trades you take on this day show here.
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
                            {trade.pair}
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
                            {statusOf(trade.status)}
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
                              {sideOf(trade.direction)}
                            </span>
                          </div>
                          <div>
                            <span className="block text-zinc-650 text-[8px] uppercase font-bold">Result</span>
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
                          <span className="block text-[8.5px] font-mono text-zinc-550 uppercase tracking-wider font-semibold">Notes</span>
                          
                          {hasNotes ? (
                            <p translate="no" className="text-[10px] text-zinc-350 leading-relaxed bg-black/30 p-2.5 rounded-lg border border-zinc-850/50 font-sans italic relative">
                              {trade.notes}
                            </p>
                          ) : (
                            <p className="text-[10.5px] text-zinc-550 bg-black/10 p-2 rounded border border-dashed border-zinc-850/80 font-sans italic text-center">
                              No notes
                            </p>
                          )}
                        </div>

                        {/* Associated trade system name */}
                        <div className="text-[8.5px] font-mono text-zinc-550 text-right pt-0.5 truncate">
                          System: <span className="text-zinc-400">{system?.name || 'Deleted system'}</span>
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
                                    <p className="text-purple-400 font-bold">Discipline: {data.disciplineScore !== null ? `${data.disciplineScore}/10` : 'Not rated'}</p>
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

                {/* Visual Chart 2: Result over the month */}
                <div className="bg-zinc-950/40 border border-zinc-850 p-4 rounded-xl space-y-3 shadow-md">
                  <div className="flex items-center justify-between border-b border-zinc-855 pb-2">
                    <div className="flex items-center gap-1.5">
                      <TrendingUp className="w-4 h-4 text-emerald-400" />
                      <span className="text-xs font-mono font-bold text-zinc-300 uppercase tracking-wider">Result over the month</span>
                    </div>
                    <span className="text-[10px] font-mono text-zinc-550 bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-855">In R</span>
                  </div>
                  <div className="h-44 w-full">
                    {monthlySummary.chartData.every(d => d.dailyR === 0) ? (
                      <div className="h-full flex flex-col items-center justify-center font-mono text-[10px] text-zinc-600 italic space-y-1 bg-zinc-950/10 border border-dashed border-zinc-850/60 rounded-xl">
                        <span>No results this month</span>
                        <span className="text-[9px]">Close a live trade to see it here.</span>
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
                                    <p className={data.dailyR >= 0 ? 'text-emerald-400' : 'text-rose-455'}>That day: {data.dailyR >= 0 ? '+' : ''}{data.dailyR}R</p>
                                    <p className="text-zinc-150 font-bold">Month so far: {data.cumulativeR >= 0 ? '+' : ''}{data.cumulativeR}R</p>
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
                  <span className="text-[9px] font-mono text-purple-400 uppercase tracking-widest font-bold">Discipline</span>
                  <div className="flex items-center justify-between mt-1">
                    <h3 className="text-xs font-bold font-mono text-zinc-200 uppercase tracking-wide flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                      <span>Does discipline pay?</span>
                    </h3>
                    <span className="text-[10px] font-mono text-zinc-550 italic hidden sm:inline"></span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  
                  {/* High Discipline Case block */}
                  <div className="bg-zinc-900/60 p-4 rounded-xl border border-emerald-500/10 space-y-3.5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-16 h-16 bg-emerald-500/5 blur-xl rounded-full" />
                    
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono font-bold uppercase text-emerald-400 bg-emerald-500/10 px-2 py-0.5 border border-emerald-500/20 rounded flex items-center gap-1">
                        <Smile className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Kept to the rules (8 to 10)</span>
                      </span>
                      <span className="text-[10px] font-mono font-bold text-zinc-400 bg-zinc-950 px-2 py-0.5 rounded border border-zinc-850">
                        {monthlySummary.correlation.high.days} days
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                      <div className="bg-zinc-950/50 p-2 rounded-lg border border-zinc-850/40">
                        <span className="text-[9px] text-zinc-550 block uppercase font-bold">Trades</span>
                        <span className="font-bold text-zinc-200">{monthlySummary.correlation.high.trades}</span>
                      </div>
                      <div className="bg-zinc-950/50 p-2 rounded-lg border border-zinc-850/40">
                        <span className="text-[9px] text-zinc-550 block uppercase font-bold">Win rate</span>
                        <span className="font-bold text-emerald-400">{monthlySummary.correlation.high.winRate.toFixed(1)}%</span>
                      </div>
                      <div className="col-span-2 bg-zinc-950/70 p-2.5 rounded-lg border border-emerald-500/20 flex justify-between items-center">
                        <span className="text-[9px] text-zinc-400 uppercase font-bold">Result</span>
                        <span className={`text-[13px] font-black font-mono ${monthlySummary.correlation.high.totalR >= 0 ? 'text-emerald-400' : 'text-rose-455'}`}>
                          {monthlySummary.correlation.high.totalR >= 0 ? `+${monthlySummary.correlation.high.totalR.toFixed(2)}` : monthlySummary.correlation.high.totalR.toFixed(2)} R
                        </span>
                      </div>
                    </div>

                    <p className="text-[10px] text-zinc-400 font-sans leading-relaxed">
                      Your results on days you rated 8 or higher.
                    </p>
                  </div>

                  {/* Low / Unrated Discipline Case block */}
                  <div className="bg-zinc-900/40 p-4 rounded-xl border border-rose-500/10 space-y-3.5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-16 h-16 bg-rose-500/5 blur-xl rounded-full" />
                    
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono font-bold uppercase text-amber-500 bg-amber-500/10 px-2 py-0.5 border border-amber-500/20 rounded flex items-center gap-1">
                        <TrendingDown className="w-3.5 h-3.5 text-amber-500" />
                        <span>Less strict or not rated (1 to 7)</span>
                      </span>
                      <span className="text-[10px] font-mono font-bold text-zinc-400 bg-zinc-950 px-2 py-0.5 rounded border border-zinc-850">
                        {monthlySummary.correlation.low.days} days
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                      <div className="bg-zinc-950/50 p-2 rounded-lg border border-zinc-850/40">
                        <span className="text-[9px] text-zinc-550 block uppercase font-bold">Trades</span>
                        <span className="font-bold text-zinc-200">{monthlySummary.correlation.low.trades}</span>
                      </div>
                      <div className="bg-zinc-950/50 p-2 rounded-lg border border-zinc-850/40">
                        <span className="text-[9px] text-zinc-550 block uppercase font-bold">Win rate</span>
                        <span className="font-bold text-rose-400">{monthlySummary.correlation.low.winRate.toFixed(1)}%</span>
                      </div>
                      <div className="col-span-2 bg-zinc-950/70 p-2.5 rounded-lg border border-rose-500/20 flex justify-between items-center">
                        <span className="text-[9px] text-zinc-400 uppercase font-bold">Result</span>
                        <span className={`text-[13px] font-black font-mono ${monthlySummary.correlation.low.totalR >= 0 ? 'text-emerald-450' : 'text-rose-450'}`}>
                          {monthlySummary.correlation.low.totalR >= 0 ? `+${monthlySummary.correlation.low.totalR.toFixed(2)}` : monthlySummary.correlation.low.totalR.toFixed(2)} R
                        </span>
                      </div>
                    </div>

                    <p className="text-[10px] text-zinc-450 font-sans leading-relaxed">
                      Your results on all other days.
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
                      Day by day
                    </h3>
                  </div>
                  <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-semibold">
                    Days with activity
                  </span>
                </div>

                {monthlySummary.daysBreakdown.length === 0 ? (
                  <div className="border border-dashed border-zinc-800 bg-zinc-950/20 rounded-2xl p-10 text-center space-y-3">
                    <AlertCircle className="w-8 h-8 mx-auto text-zinc-500" />
                    <h4 className="text-zinc-400 font-mono text-xs font-bold uppercase tracking-wider">Nothing this month</h4>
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
                      <div className="col-span-3 text-center">Trades</div>
                      <div className="col-span-3">Lesson</div>
                      <div className="col-span-1 text-right border-zinc-800">Review</div>
                    </div>

                    {/* Rows */}
                    <div className="max-h-[500px] overflow-y-auto divide-y divide-zinc-850/60 leading-none">
                      {monthlySummary.daysBreakdown.map((row) => {
                        // Formatting short date
                        const d = new Date(row.date);
                        const dayName = d.toLocaleDateString(localeOr('en-US'), { weekday: 'short' });
                        const monthName = d.toLocaleDateString(localeOr('en-US'), { month: 'short' });
                        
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
                                  Not rated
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
                                  No trades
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
                                  No lesson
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
