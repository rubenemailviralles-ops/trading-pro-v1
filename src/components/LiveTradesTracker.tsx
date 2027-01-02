import React, { useState } from 'react';
import { Again, BacktestTrade, LiveTrade, TradingSystem, LiveTradeStatus } from '../types';
import { useQuickTags } from '../hooks/useQuickTags';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { readNumber, readRecord, saveSetting } from '../storage';
import { Plus, Play, TrendingUp, TrendingDown, Clock, HelpCircle, Archive, Trash2, Camera, ChevronDown, FileText, Calendar, ChevronLeft, ChevronRight, Sliders, ShieldAlert, X, Download } from 'lucide-react';
import { computeOutcomeAndR } from '../outcome';
import { ModalPortal } from './ModalPortal';
import { nextTradeNumber, sortChronologically } from '../analytics';
import { PerformanceBreakdown } from './PerformanceBreakdown';
import { PositionSizer } from './PositionSizer';
import { NewsWarning } from './NewsWarning';
import { LockNote } from './guards/TicketGuards';
import { RiskGuards } from '../guards/useRiskGuards';
import { SimilarTradesCheck } from './SimilarTradesCheck';
import { SetupChecklist } from './SetupChecklist';
import { SystemSelect } from './SystemSelect';
import { AgainButton, LossesButton } from './TradeAgain';
import { TradeReview } from './TradeReview';
import { isLoss } from '../tradeAgain';
import { TradeSnapshots } from './TradeSnapshots';
import { PieChartContent } from './PieChart';
import { StreakProgress } from './StreakProgress';
import { LiveRMultipleHeatmap } from './LiveRMultipleHeatmap';
import { DataFiltersSection, SystemDetailsSection } from './StatsCard';
import { getSessionForTime } from '../sessions';
import { MonthlyCalendar } from './MonthlyCalendar';
import { CumulativeCurveProgression } from './EquityAndMonteCarloSuite';
import { localeOr } from '../i18n';

interface LiveTradesTrackerProps {
  systems: TradingSystem[];
  liveTrades: LiveTrade[];
  onAddLiveTrade: (trade: LiveTrade) => void;
  onUpdateLiveTrade: (trade: LiveTrade) => void;
  onDeleteLiveTrade: (tradeId: string) => void;
  yellowLimit?: number | '';
  setYellowLimit?: React.Dispatch<React.SetStateAction<number | ''>> | ((val: number | '') => void);
  redLimit?: number | '';
  setRedLimit?: React.Dispatch<React.SetStateAction<number | ''>> | ((val: number | '') => void);
  riskPerTrade?: number | '';
  setRiskPerTrade?: React.Dispatch<React.SetStateAction<number | ''>> | ((val: number | '') => void);
  guards?: RiskGuards;
  onlyBlockId?: string;
  onUpdateSystemRules?: (systemId: string, rules: string[]) => void;
  /** The system that new trades go to */
  tradeSystemId?: string;
  onTradeSystemChange?: (systemId: string) => void;
  onFormClose?: () => void;
  /** Shown above the form for a new trade */
  chart?: React.ReactNode;
  /** The market on that chart, which the form follows until another one is typed */
  chartPair?: string;
  onOpenImport?: () => void;
  importLabel?: string;
  selectedSession?: string;
  setSelectedSession?: (val: string) => void;
  selectedTags?: string[];
  setSelectedTags?: (val: string[] | ((prev: string[]) => string[])) => void;
  timezoneMode?: 'UTC' | 'Local';
  setTimezoneMode?: (val: 'UTC' | 'Local') => void;
}

// Rows are full of inputs, so long journals are shown in steps to keep typing fast
const ROWS_PER_STEP = 25;

const LiveTradesTrackerView: React.FC<LiveTradesTrackerProps> = ({ 
  systems, 
  liveTrades, 
  onAddLiveTrade, 
  onUpdateLiveTrade,
  onDeleteLiveTrade,
  yellowLimit: propYellowLimit,
  setYellowLimit: propSetYellowLimit,
  redLimit: propRedLimit,
  setRedLimit: propSetRedLimit,
  riskPerTrade: propRiskPerTrade,
  setRiskPerTrade: propSetRiskPerTrade,
  guards,
  onlyBlockId,
  onUpdateSystemRules,
  tradeSystemId,
  onTradeSystemChange,
  onFormClose,
  chart,
  chartPair,
  onOpenImport,
  importLabel = 'Import trades',
  selectedSession,
  setSelectedSession,
  selectedTags,
  setSelectedTags,
  timezoneMode,
  setTimezoneMode
}) => {
  // Shared performance filters local fallbacks
  const [localSession, setLocalSession] = useState<string>('all');
  const [localTags, setLocalTags] = useState<string[]>([]);
  const [localTimezone, setLocalTimezone] = useState<'UTC' | 'Local'>('UTC');

  const activeSession = selectedSession !== undefined ? selectedSession : localSession;
  const setActiveSession = setSelectedSession !== undefined ? setSelectedSession : setLocalSession;
  
  const activeTags = selectedTags !== undefined ? selectedTags : localTags;
  const setActiveTags = setSelectedTags !== undefined ? setSelectedTags : setLocalTags;

  const activeTimezone = timezoneMode !== undefined ? timezoneMode : localTimezone;
  const setActiveTimezone = setTimezoneMode !== undefined ? setTimezoneMode : setLocalTimezone;

  // Apply session and tag filters to live trades
  const filteredLiveTrades = React.useMemo(() => {
    return liveTrades.filter(t => {
      // 1. Session filter
      let tradeSession = 'Unknown';
      if (t.time) {
        tradeSession = getSessionForTime(t.time, t.date, activeTimezone);
      }
      const matchesSession = activeSession === 'all' || tradeSession === activeSession;
      
      // 2. Tags filter
      const matchesTags = activeTags.length === 0 || activeTags.every(tag => t.tags && t.tags.includes(tag));
      
      return matchesSession && matchesTags;
    });
  }, [liveTrades, activeSession, activeTags, activeTimezone]);
  const [showForm, setShowForm] = useState(onlyBlockId === 'new-trade-form');
  // Only one of the two trade views is built, because each row holds a dozen inputs
  const showsTable = useMediaQuery('(min-width: 768px)');
  const [checkedRules, setCheckedRules] = useState<string[]>([]);
  const [isCurveMinimized, setIsCurveMinimized] = useState(false);
  const [tradeSearch, setTradeSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | LiveTradeStatus>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'best' | 'worst'>('newest');
  const [visibleRows, setVisibleRows] = useState(ROWS_PER_STEP);
  const [formError, setFormError] = useState<string | null>(null);
  const [idxDeletingLiveId, setIdxDeletingLiveId] = useState<string | null>(null);
  
  const { quickTags } = useQuickTags();
  
  // New Live Trade Form State
  const [localSystemId, setLocalSystemId] = useState(systems[0]?.id || '');
  const systemId = tradeSystemId ?? localSystemId;
  const setSystemId = onTradeSystemChange ?? setLocalSystemId;
  const [pair, setPair] = useState('EUR/USD');
  React.useEffect(() => { if (chartPair) setPair(chartPair); }, [chartPair]);
  const [direction, setDirection] = useState<'long' | 'short'>('long');
  const [entryPrice, setEntryPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  /** Where the stop was at first, for a trade whose stop is already in profit */
  const [firstStop, setFirstStop] = useState('');
  const [isDirectionPicked, setIsDirectionPicked] = useState(false);
  const [notes, setNotes] = useState('');
  const [liveImage, setLiveImage] = useState('');
  const [tradeDate, setTradeDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [tradeTime, setTradeTime] = useState(() => new Date().toISOString().slice(11, 16));
  const [formTags, setFormTags] = useState('');

  // Tagging system states for completed trades table rows
  const [rowTagInputs, setRowTagInputs] = useState<Record<string, string>>({});

  const addTagToLiveTrade = (tradeId: string, tagString: string) => {
    const trimmed = tagString.trim();
    if (!trimmed) return;

    // Split by comma in case of multiple inputs in one go
    const newTags = trimmed.split(',').map(s => s.trim()).filter(s => s.length > 0);
    if (newTags.length === 0) return;

    const targetTrade = liveTrades.find(t => t.id === tradeId);
    if (!targetTrade) return;

    const currentTags = targetTrade.tags || [];
    const combined = Array.from(new Set([...currentTags, ...newTags]));
    
    onUpdateLiveTrade({
      ...targetTrade,
      tags: combined
    });
  };

  const removeTagFromLiveTrade = (tradeId: string, tagToRemove: string) => {
    const targetTrade = liveTrades.find(t => t.id === tradeId);
    if (!targetTrade) return;

    onUpdateLiveTrade({
      ...targetTrade,
      tags: (targetTrade.tags || []).filter(t => t !== tagToRemove)
    });
  };

  // Selected trade to close/edit exit price
  const [editingExitId, setEditingExitId] = useState<string | null>(null);
  const [exitPrice, setExitPrice] = useState('');
  const [exitStatus, setExitStatus] = useState<LiveTradeStatus>('won');
  const [exitDuration, setExitDuration] = useState('');

  // Track which closed trades have notes visible and editable
  const [expandedNotesIds, setExpandedNotesIds] = useState<Record<string, boolean>>({});

  // Active trade notes inline editing
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  
  // Calendar states
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [currentCalendarMonth, setCurrentCalendarMonth] = useState<Date>(() => new Date());

  // Daily Balance & Drawdown Monitor States
  const [dailyBalances, setDailyBalances] = useState<Record<string, number | ''>>(() => readRecord('live_daily_balances'));

  const [dailyDrawdowns, setDailyDrawdowns] = useState<Record<string, number | ''>>(() => readRecord('live_daily_drawdowns'));

  const [dailyDrawdownLimits] = useState<Record<string, number>>(() => readRecord('live_daily_drawdown_limits'));

  const [showBalanceEditor, setShowBalanceEditor] = useState(false);

  // Custom warning thresholds and risk ratio values
  const [localYellowLimit, setLocalYellowLimit] = useState<number | ''>(() => readNumber('live_yellow_limit', 2.0));

  const [localRedLimit, setLocalRedLimit] = useState<number | ''>(() => readNumber('live_red_limit', 5.0));

  const [localRiskPerTrade, setLocalRiskPerTrade] = useState<number | ''>(() => readNumber('live_risk_per_trade', 1.0));

  const yellowLimit = propYellowLimit !== undefined ? propYellowLimit : localYellowLimit;
  const setYellowLimit = propSetYellowLimit !== undefined ? propSetYellowLimit : setLocalYellowLimit;
  const redLimit = propRedLimit !== undefined ? propRedLimit : localRedLimit;
  const setRedLimit = propSetRedLimit !== undefined ? propSetRedLimit : setLocalRedLimit;
  const riskPerTrade = propRiskPerTrade !== undefined ? propRiskPerTrade : localRiskPerTrade;
  const setRiskPerTrade = propSetRiskPerTrade !== undefined ? propSetRiskPerTrade : setLocalRiskPerTrade;

  const [isCalendarMinimized, setIsCalendarMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isCalendarMinimized') === 'true';
    } catch {
      return false;
    }
  });
  const [isJournalMinimized, setIsJournalMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isJournalMinimized') === 'true';
    } catch {
      return false;
    }
  });
  const [isActivePositionsMinimized, setIsActivePositionsMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isActivePositionsMinimized') === 'true';
    } catch {
      return false;
    }
  });
  const [isLiveJournalMinimized, setIsLiveJournalMinimized] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('isLiveJournalMinimized');
      return stored !== null ? stored === 'true' : false;
    } catch {
      return false;
    }
  });

  React.useEffect(() => {
    try {
      localStorage.setItem('isCalendarMinimized', String(isCalendarMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isCalendarMinimized]);

  React.useEffect(() => {
    try {
      localStorage.setItem('isJournalMinimized', String(isJournalMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isJournalMinimized]);

  React.useEffect(() => {
    try {
      localStorage.setItem('isActivePositionsMinimized', String(isActivePositionsMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isActivePositionsMinimized]);

  React.useEffect(() => {
    try {
      localStorage.setItem('isLiveJournalMinimized', String(isLiveJournalMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isLiveJournalMinimized]);

  // Quick helper to format date title
  const formatCalendarMonthYear = (date: Date) => {
    return date.toLocaleDateString(localeOr('en-US'), { month: 'long', year: 'numeric' }).toUpperCase();
  };

  // Generate calendar cells
  const calendarCells = React.useMemo(() => {
    const year = currentCalendarMonth.getFullYear();
    const month = currentCalendarMonth.getMonth(); // 0-indexed

    const firstDay = new Date(year, month, 1);
    const startDayOfWeek = firstDay.getDay(); // 0 is Sunday, 6 is Saturday

    const daysInCurrMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const cells: Array<{ dateStr: string; dayNum: number; isCurrentMonth: boolean; isToday: boolean }> = [];
    const todayStr = new Date().toISOString().split('T')[0];

    // Previous month filler cells
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const prevDay = daysInPrevMonth - i;
      const prevDate = new Date(year, month - 1, prevDay);
      const mStr = String(prevDate.getMonth() + 1).padStart(2, '0');
      const dStr = String(prevDate.getDate()).padStart(2, '0');
      const yStr = prevDate.getFullYear();
      const dateStr = `${yStr}-${mStr}-${dStr}`;
      cells.push({
        dateStr,
        dayNum: prevDay,
        isCurrentMonth: false,
        isToday: dateStr === todayStr
      });
    }

    // Current month cells
    for (let i = 1; i <= daysInCurrMonth; i++) {
      const mStr = String(month + 1).padStart(2, '0');
      const dStr = String(i).padStart(2, '0');
      const dateStr = `${year}-${mStr}-${dStr}`;
      cells.push({
        dateStr,
        dayNum: i,
        isCurrentMonth: true,
        isToday: dateStr === todayStr
      });
    }

    // Next month overflow cells (fill to multiple of 7, typical 42 cells maximum)
    const totalCurrentCount = cells.length;
    const remaining = totalCurrentCount % 7 === 0 ? 0 : 7 - (totalCurrentCount % 7);
    const nextMonth = new Date(year, month + 1, 1);
    for (let i = 1; i <= remaining; i++) {
      const mStr = String(nextMonth.getMonth() + 1).padStart(2, '0');
      const dStr = String(i).padStart(2, '0');
      const yStr = nextMonth.getFullYear();
      const dateStr = `${yStr}-${mStr}-${dStr}`;
      cells.push({
        dateStr,
        dayNum: i,
        isCurrentMonth: false,
        isToday: dateStr === todayStr
      });
    }

    return cells;
  }, [currentCalendarMonth]);

  // Calendar monthly stats
  const monthlyStats = React.useMemo(() => {
    const yearStr = String(currentCalendarMonth.getFullYear());
    const monthStr = String(currentCalendarMonth.getMonth() + 1).padStart(2, '0');
    const prefix = `${yearStr}-${monthStr}`; // matches "YYYY-MM"
    
    const monthTrades = liveTrades.filter(t => t.date && t.date.startsWith(prefix));
    const completed = monthTrades.filter(t => t.status !== 'active');
    const totalR = completed.reduce((sum, t) => sum + (t.rMultiple || 0), 0);
    const wins = completed.filter(t => t.status === 'won').length;
    const winRate = completed.length > 0 ? (wins / completed.length) * 100 : 0;
    
    return {
      totalCount: monthTrades.length,
      completedCount: completed.length,
      totalR,
      winRate
    };
  }, [liveTrades, currentCalendarMonth]);

  const toggleNotes = (id: string) => {
    setExpandedNotesIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Automatically classify direction based on entryPrice & stopLoss
  React.useEffect(() => {
    const ep = parseFloat(entryPrice);
    const sl = parseFloat(stopLoss);
    if (isDirectionPicked || isNaN(ep)) return;
    // The stop can have been moved into profit, which the take profit never is at a loss
    const tp = parseFloat(takeProfit);
    if (!isNaN(tp) && tp !== ep && tp > 0) setDirection(tp > ep ? 'long' : 'short');
    else if (!isNaN(sl) && sl !== ep) setDirection(sl > ep ? 'short' : 'long');
  }, [entryPrice, stopLoss, takeProfit, isDirectionPicked]);
  const isStopInProfit = direction === 'long' ? parseFloat(stopLoss) >= parseFloat(entryPrice) : parseFloat(stopLoss) <= parseFloat(entryPrice);

  React.useEffect(() => {
    saveSetting('live_daily_balances', JSON.stringify(dailyBalances));
  }, [dailyBalances]);

  React.useEffect(() => {
    saveSetting('live_daily_drawdowns', JSON.stringify(dailyDrawdowns));
  }, [dailyDrawdowns]);

  React.useEffect(() => {
    saveSetting('live_daily_drawdown_limits', JSON.stringify(dailyDrawdownLimits));
  }, [dailyDrawdownLimits]);

  React.useEffect(() => {
    if (yellowLimit !== '' && !isNaN(yellowLimit)) {
      saveSetting('live_yellow_limit', yellowLimit.toString());
    }
  }, [yellowLimit]);

  React.useEffect(() => {
    if (redLimit !== '' && !isNaN(redLimit)) {
      saveSetting('live_red_limit', redLimit.toString());
    }
  }, [redLimit]);

  React.useEffect(() => {
    if (riskPerTrade !== '' && !isNaN(riskPerTrade)) {
      saveSetting('live_risk_per_trade', riskPerTrade.toString());
    }
  }, [riskPerTrade]);

  // Handle Base64 file loaders safely without alert dialogs
  const handleLiveFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        setFormError("File size should not exceed 2MB limit.");
        setTimeout(() => setFormError(null), 4050);
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        setLiveImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  React.useEffect(() => {
    if (onlyBlockId === 'new-trade-form' && !showForm) onFormClose?.();
  }, [onlyBlockId, showForm]);

  React.useEffect(() => {
    if (!showForm) return;
    const closeOnEscape = (e: KeyboardEvent) => {
      // On the chart, Escape first ends a drawing, closes a window over it or leaves the full screen
      if (e.key === 'Escape' && !document.querySelector('.replay-dialog, .live-chart.is-focused, .draw-hint, .draw-selected, .draw-menu, .draw-text')) setShowForm(false);
    };
    // Captured, so it looks before the chart has dealt with the key
    window.addEventListener('keydown', closeOnEscape, true);
    return () => window.removeEventListener('keydown', closeOnEscape, true);
  }, [showForm]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const activeSystemId = systemId || (systems[0] ? systems[0].id : '');
    if (!activeSystemId) {
      setFormError('Please define/select a Trading System first!');
      setTimeout(() => setFormError(null), 4050);
      return;
    }
    
    const parsedEntry = parseFloat(entryPrice);
    const parsedSL = parseFloat(stopLoss);
    const parsedTP = takeProfit.trim() !== '' ? parseFloat(takeProfit) : undefined;

    if (isNaN(parsedEntry) || isNaN(parsedSL) || (takeProfit.trim() !== '' && isNaN(parsedTP!))) {
      setFormError('Entry and Stop Loss must be valid numbers (Take Profit is optional).');
      setTimeout(() => setFormError(null), 4050);
      return;
    }

    const parsedFirst = isStopInProfit ? parseFloat(firstStop) : parsedSL;
    const problem = !(direction === 'long' ? parsedFirst < parsedEntry : parsedFirst > parsedEntry)
      ? `Your stop is already ${parsedSL === parsedEntry ? 'at your entry' : 'in profit'}. Fill in where it was at first, ${direction === 'long' ? 'below' : 'above'} the entry, so the result can be measured. If this was a ${direction === 'long' ? 'short' : 'long'} trade, change the direction.`
      : parsedTP !== undefined && (direction === 'long' ? parsedTP <= parsedEntry : parsedTP >= parsedEntry)
        ? `The take profit of a ${direction} trade must be ${direction === 'long' ? 'above' : 'below'} the entry.` : null;
    if (problem) {
      setFormError(problem);
      setTimeout(() => setFormError(null), 4050);
      return;
    }

    const parsedTags = formTags.trim() !== '' 
      ? formTags.split(',').map(s => s.trim()).filter(s => s.length > 0) 
      : [];

    const newTrade: LiveTrade = {
      id: `live-${Math.random().toString(36).substr(2, 9)}`,
      systemId: activeSystemId,
      tradeNumber: nextTradeNumber(liveTrades, activeSystemId),
      pair: pair.trim().toUpperCase() || 'EUR/USD',
      direction,
      entryPrice: parsedEntry,
      stopLoss: parsedFirst,
      takeProfit: parsedTP,
      status: 'active',
      notes: notes.trim(),
      image: liveImage,
      date: tradeDate,
      time: tradeTime,
      tags: parsedTags,
      // The stop is there from now on. Before, it may not have been
      ...(isStopInProfit ? { chart: { stop: parsedSL, since: Math.floor(Date.now() / 1000) } } : {}),
    };
    const rules = systems.find(s => s.id === activeSystemId)?.rules ?? [];
    if (rules.length > 0) {
      newTrade.rulesFollowed = rules.filter(rule => checkedRules.includes(rule));
      newTrade.rulesBroken = rules.filter(rule => !checkedRules.includes(rule));
    }

    onAddLiveTrade(newTrade);
    setEntryPrice('');
    setStopLoss('');
    setTakeProfit('');
    setFirstStop('');
    setIsDirectionPicked(false);
    setNotes('');
    setLiveImage('');
    setFormTags('');
    setCheckedRules([]);
    setTradeDate(new Date().toISOString().split('T')[0]);
    setTradeTime(new Date().toISOString().slice(11, 16));
    setShowForm(false);
  };

  const handleResolveTradeSubmit = (trade: LiveTrade) => {
    const parsedExit = parseFloat(exitPrice);
    if (isNaN(parsedExit)) {
      setFormError('Please enter a valid exit price.');
      setTimeout(() => setFormError(null), 4050);
      return;
    }

    const { status: finalStatus, rMultiple } = computeOutcomeAndR(trade, parsedExit, exitStatus);

    const parsedDuration = exitDuration.trim() !== '' ? parseInt(exitDuration, 10) : undefined;

    const resolvedTrade: LiveTrade = {
      ...trade,
      exitPrice: parsedExit,
      status: finalStatus,
      rMultiple,
      duration: parsedDuration !== undefined && !isNaN(parsedDuration) ? parsedDuration : undefined,
    };

    onUpdateLiveTrade(resolvedTrade);
    setEditingExitId(null);
    setExitPrice('');
    setExitDuration('');
  };

  // Split trades for active rendering and forwarding log rows
  const activeTrades = React.useMemo(() => filteredLiveTrades.filter(t => t.status === 'active'), [filteredLiveTrades]);
  const completedTrades = React.useMemo(() => filteredLiveTrades.filter(t => t.status !== 'active'), [filteredLiveTrades]);
  const losses = React.useMemo(() => completedTrades.filter(isLoss), [completedTrades]);
  const saveAgain = (id: string, again: Again) => {
    const trade = liveTrades.find(t => t.id === id);
    if (trade) onUpdateLiveTrade({ ...trade, again });
  };
  const matchingTrades = React.useMemo(() => {
    const query = tradeSearch.trim().toLowerCase();
    const matches = completedTrades.filter(t =>
      (outcomeFilter === 'all' || t.status === outcomeFilter) &&
      (query === '' || [t.pair, t.notes, t.date, ...(t.tags ?? []), ...(t.mistakes ?? [])].some(text => text?.toLowerCase().includes(query)))
    );
    if (sortBy === 'best') return matches.sort((a, b) => (b.rMultiple ?? 0) - (a.rMultiple ?? 0));
    if (sortBy === 'worst') return matches.sort((a, b) => (a.rMultiple ?? 0) - (b.rMultiple ?? 0));
    const oldestFirst = sortChronologically(matches);
    return sortBy === 'oldest' ? oldestFirst : oldestFirst.reverse();
  }, [completedTrades, tradeSearch, outcomeFilter, sortBy]);

  // Map live trades to BacktestTrade shape for reusable PieChartContent
  const mappedBacktestTrades = React.useMemo(() => {
    return filteredLiveTrades
      .filter(t => t.status !== 'active')
      .map(t => ({
        id: t.id,
        tradeNumber: t.tradeNumber,
        pair: t.pair,
        direction: t.direction,
        entryPrice: t.entryPrice,
        stopLoss: t.stopLoss,
        exitPrice: t.exitPrice ?? '',
        outcome: t.status === 'won' 
          ? 'win' as const 
          : t.status === 'lost' 
          ? 'loss' as const 
          : 'breakeven' as const,
        rMultiple: t.rMultiple ?? '',
        notes: t.notes,
        date: t.date,
        time: t.time,
        tags: t.tags,
        duration: t.duration
      }));
  }, [filteredLiveTrades]);

  // Numbered by date, because each system counts its own trades from 1
  const chronologicalTrades = React.useMemo(() => {
    const byId = new Map<string, BacktestTrade>(mappedBacktestTrades.map(t => [t.id, t]));
    return sortChronologically(filteredLiveTrades)
      .map(t => byId.get(t.id))
      .filter((t): t is BacktestTrade => t !== undefined)
      .map((t, index) => ({ ...t, tradeNumber: index + 1 }));
  }, [filteredLiveTrades, mappedBacktestTrades]);

  if (onlyBlockId) {
    if (onlyBlockId === 'monthly-calendar-live') {
      const calendarTrades = mappedBacktestTrades.map(t => ({
        ...t,
        rMultiple: Number(t.rMultiple) || 0
      }));
      return <MonthlyCalendar trades={calendarTrades} />;
    }
    if (onlyBlockId === 'live-streak') {
      return <StreakProgress trades={chronologicalTrades} />;
    }
    if (onlyBlockId === 'live-metrics') {
      return (
        <DataFiltersSection
          trades={mappedBacktestTrades}
          selectedSession={activeSession}
          setSelectedSession={setActiveSession}
          selectedTags={activeTags}
          setSelectedTags={setActiveTags}
          timezoneMode={activeTimezone}
          setTimezoneMode={setActiveTimezone}
        />
      );
    }
    if (onlyBlockId === 'live-system-details') {
      return (
        <SystemDetailsSection
          trades={chronologicalTrades}
          selectedSession={activeSession}
          selectedTags={activeTags}
          timezoneMode={activeTimezone}
        />
      );
    }
    if (onlyBlockId === 'live-equity-curve') {
      return (
        <CumulativeCurveProgression
          trades={chronologicalTrades}
          startingBalance={10000}
          riskPct={riskPerTrade}
          riskType="compounding"
          metricType="rMultiple"
          isEquityMinimized={isCurveMinimized}
          setIsEquityMinimized={setIsCurveMinimized}
        />
      );
    }
    if (onlyBlockId === 'live-breakdown') {
      return <PerformanceBreakdown trades={filteredLiveTrades} systems={systems} />;
    }
    if (onlyBlockId === 'live-pie') {
      return <PieChartContent key={`pie-live-${liveTrades.length}`} trades={mappedBacktestTrades} title="Wins and losses" />;
    }
    if (onlyBlockId === 'live-heatmap') {
      return <LiveRMultipleHeatmap trades={liveTrades} />;
    }

    const formSystem = systems.find(s => s.id === systemId) ?? systems[0];
    const newTradeForm = showForm && (
            <ModalPortal><div id="add-live-trade-modal" className={chart ? 'new-trade-window fixed inset-0' : 'fixed inset-0 bg-zinc-950/80 backdrop-blur-md flex items-center justify-center p-4 z-50 overflow-y-auto animate-in fade-in duration-200'}>
              <div className={chart ? 'new-trade-sheet' : 'bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl my-8'}>
                <div className={`bg-zinc-950 border-b border-zinc-800 flex justify-between items-center ${chart ? 'new-trade-header' : 'px-6 py-4'}`}>
                  <div className="flex items-center gap-2 text-emerald-400">
                    <Play className="w-4 h-4 text-emerald-450 animate-pulse" />
                    <h3 className="text-zinc-150 font-bold font-sans tracking-tight text-zinc-200">New live trade</h3>
                  </div>
                  <button 
                    type="button" 
                    aria-label="Close"
                    onClick={() => setShowForm(false)} 
                    className="text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {chart && (
                  <>
                    <div className="new-trade-chart panel">{chart}</div>
                    <h4 className="new-trade-typed">Or type the trade in</h4>
                  </>
                )}
                <form onSubmit={handleCreate} className={`p-6 space-y-4 text-left ${chart ? 'pt-3' : 'max-h-[80vh] overflow-y-auto'}`}>
                  {guards && <LockNote lock={guards.lock} />}
                  {formError && (
                    <p role="alert" className="p-3 border border-rose-500 text-rose-400 rounded-lg text-xs">{formError}</p>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-left">
                    <div>
                      <label className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">Select System</label>
                      <select
                        value={systemId}
                        onChange={(e) => setSystemId(e.target.value)}
                        className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2.5 outline-none focus:border-zinc-505"
                      >
                        <option value="">-- Choose System --</option>
                        {systems.map(s => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">Currency Pair / Asset</label>
                      <input
                        type="text"
                        value={pair}
                        onChange={(e) => setPair(e.target.value)}
                        placeholder="e.g. BTC/USD, GBP/USD"
                        className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none focus:border-zinc-505"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">Direction</label>
                      <div className="flex gap-1 bg-zinc-950 p-1 rounded border border-zinc-800">
                        <button
                          type="button"
                          onClick={() => { setDirection('long'); setIsDirectionPicked(true); }}
                          className={`flex-1 py-1 text-center font-mono text-xs rounded transition-all cursor-pointer ${
                            direction === 'long' 
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-900/45 font-bold' 
                              : 'text-zinc-500 hover:text-zinc-400'
                          }`}
                        >
                          LONG
                        </button>
                        <button
                          type="button"
                          onClick={() => { setDirection('short'); setIsDirectionPicked(true); }}
                          className={`flex-1 py-1 text-center font-mono text-xs rounded transition-all cursor-pointer ${
                            direction === 'short' 
                              ? 'bg-rose-500/10 text-rose-455 border border-rose-955 font-bold' 
                              : 'text-zinc-500 hover:text-zinc-400'
                          }`}
                        >
                          SHORT
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">Entry Price</label>
                      <input
                        type="number"
                        step="any"
                        value={entryPrice}
                        onChange={(e) => setEntryPrice(e.target.value)}
                        placeholder="0.0"
                        className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none focus:border-zinc-505"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">Stop Loss</label>
                      <input
                        type="number"
                        step="any"
                        value={stopLoss}
                        onChange={(e) => setStopLoss(e.target.value)}
                        placeholder="0.0"
                        className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none focus:border-zinc-505"
                      />
                    </div>

                    {isStopInProfit && (
                      <div>
                        <label htmlFor="first-stop" className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">First stop, before you moved it</label>
                        <input
                          id="first-stop"
                          type="number"
                          step="any"
                          value={firstStop}
                          onChange={(e) => setFirstStop(e.target.value)}
                          placeholder="0.0"
                          className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none focus:border-zinc-505"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">Take Profit</label>
                      <input
                        type="number"
                        step="any"
                        value={takeProfit}
                        onChange={(e) => setTakeProfit(e.target.value)}
                        placeholder="0.0"
                        className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none focus:border-zinc-505"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">Date</label>
                      <input
                        type="date"
                        value={tradeDate}
                        onChange={(e) => setTradeDate(e.target.value)}
                        className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none focus:border-zinc-505 font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">Time (UTC)</label>
                      <input
                        type="text"
                        value={tradeTime}
                        onChange={(e) => setTradeTime(e.target.value)}
                        placeholder="HH:MM"
                        className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none focus:border-zinc-505 font-mono"
                      />
                    </div>

                    <PositionSizer pair={pair} entryPrice={entryPrice} stopLoss={isStopInProfit ? firstStop : stopLoss} takeProfit={takeProfit} riskPerTrade={riskPerTrade} />
                    <NewsWarning pair={pair} className="md:col-span-3" />
                    <SimilarTradesCheck trades={liveTrades} pair={pair} direction={direction} time={tradeTime} className="md:col-span-3" />

                    {formSystem && onUpdateSystemRules && (
                      <SetupChecklist
                        key={formSystem.id}
                        systemName={formSystem.name}
                        rules={formSystem.rules ?? []}
                        checked={checkedRules}
                        onCheckedChange={setCheckedRules}
                        onRulesChange={(rules) => onUpdateSystemRules(formSystem.id, rules)}
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">Trading Log / Setup Notes</label>
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Identify confirmation patterns, psychological states, slippage issues..."
                      rows={4}
                      className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-3 focus:outline-none focus:border-zinc-505"
                    />
                  </div>

                  {/* Attachment Section */}
                  <div className="bg-zinc-950/45 p-3 rounded-xl border border-zinc-850 space-y-2">
                    <label className="block text-[11px] font-semibold font-mono text-zinc-300 uppercase tracking-wider">
                      Attach Live Trade Screenshot Setup
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <span className="block text-[10px] text-zinc-500 font-mono mb-1">Paste Image Link URL</span>
                        <input
                          type="text"
                          value={liveImage}
                          onChange={(e) => setLiveImage(e.target.value)}
                          placeholder="Paste URL e.g. https://tradingview.com/screenshot"
                          className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none"
                        />
                      </div>
                      <div>
                        <span className="block text-[10px] text-zinc-500 font-mono mb-1">OR Upload File directly</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleLiveFileChange}
                          className="text-xs text-zinc-400 block w-full file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[10px] file:font-semibold file:bg-zinc-800 file:text-zinc-200 hover:file:bg-zinc-700 cursor-pointer"
                        />
                      </div>
                    </div>

                    {liveImage && (
                      <div className="mt-2.5 flex items-center gap-3 bg-zinc-950/80 p-2 rounded border border-zinc-800">
                        <img src={liveImage} className="w-12 h-12 object-cover rounded" alt="Setup preview" referrerPolicy="no-referrer" />
                        <div className="text-left">
                          <span className="block text-[10px] text-zinc-400 font-mono">Attachment Loaded Successfully</span>
                          <button 
                            type="button" 
                            onClick={() => setLiveImage('')}
                            className="text-[9px] text-rose-400 font-bold uppercase font-mono hover:underline cursor-pointer"
                          >
                            Clear Image
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Tags suggest section */}
                  <div>
                    <label className="block text-[11px] font-mono text-zinc-400 uppercase mb-1">Tags (Comma-separated)</label>
                    <input
                      type="text"
                      value={formTags}
                      onChange={(e) => setFormTags(e.target.value)}
                      placeholder="e.g. Breakout, London Session, High Volatility"
                      className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none focus:border-zinc-505"
                    />
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {quickTags.map(tag => {
                        const current = formTags.split(',').map(s => s.trim()).filter(Boolean);
                        const has = current.includes(tag);
                        return (
                          <button
                            type="button"
                            key={tag}
                            onClick={() => {
                              if (has) {
                                setFormTags(current.filter(s => s !== tag).join(', '));
                              } else {
                                setFormTags([...current, tag].join(', '));
                              }
                            }}
                            className={`text-[9px] font-mono px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                              has ? 'bg-emerald-950/30 text-emerald-400 border-emerald-900' : 'bg-zinc-900 text-zinc-500 border-zinc-800'
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Submit / Action buttons */}
                  <div className="flex justify-end gap-3 pt-4 border-t border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setShowForm(false)}
                      className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-350 font-mono text-xs rounded transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-emerald-500 hover:bg-emerald-600 text-zinc-950 font-bold font-mono text-xs rounded shadow transition-all active:scale-95 cursor-pointer"
                    >
                      Log trade
                    </button>
                  </div>
                </form>
              </div>
            </div></ModalPortal>
    );
    if (onlyBlockId === 'new-trade-form') return <>{newTradeForm}</>;

    if (onlyBlockId === 'journal-live-journal') {
      return (
        <div className="space-y-4 text-left">
          {formError && (
            <div className="p-3 bg-rose-955/40 border border-rose-900/65 text-rose-400 rounded-xl text-xs font-mono">
              {formError}
            </div>
          )}

          <div className="bg-zinc-950/40 p-4 rounded-lg border border-zinc-805 flex flex-col gap-3">
            {/* Collapsible Header */}
            <div 
              className="flex items-center justify-between cursor-pointer select-none group/live-j"
              onClick={() => setIsLiveJournalMinimized(!isLiveJournalMinimized)}
            >
              <div className="flex items-center gap-1.5 text-zinc-200">
                <button
                  type="button"
                  className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/live-j:text-white transition-all cursor-pointer flex items-center justify-center"
                  title={isLiveJournalMinimized ? "Expand Live Journal" : "Collapse Live Journal"}
                >
                  <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isLiveJournalMinimized ? '-rotate-90 text-zinc-550' : 'text-zinc-400'}`} />
                </button>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <h3 className="text-zinc-200 text-xs font-mono font-bold uppercase tracking-wider group-hover/live-j:text-zinc-100 transition-colors">
                  Live Journal
                </h3>
              </div>

              {isLiveJournalMinimized && (
                <span className="text-[10px] font-mono text-zinc-500">
                  Click to expand live setup and active logging controls
                </span>
              )}
            </div>

            {!isLiveJournalMinimized && (
              <div className="flex flex-col @xl:flex-row @xl:items-center justify-between gap-3 pt-3 border-t border-zinc-850/60 animate-in fade-in duration-200">
                <div className="px-1">
                  <p className="text-[11px] text-zinc-500">Log your live trades here, or bring them in from a file.</p>
                </div>
                <div className="flex flex-col gap-2 shrink-0">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowForm(!showForm);
                      setFormError(null);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 bg-zinc-100 hover:bg-zinc-200 text-zinc-950 font-bold font-mono text-xs rounded-lg shadow-md transition-all active:scale-95 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Log a trade</span>
                  </button>
                  {onOpenImport && (
                    <button
                      type="button"
                      onClick={onOpenImport}
                      className="flex items-center gap-1.5 px-4 py-2 border border-zinc-700 text-zinc-200 hover:text-white text-xs font-bold rounded-lg cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{importLabel}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Risk limits inline config section */}
          {!isLiveJournalMinimized && (
            <details className="fold">
              <summary>
                <Sliders className="w-4 h-4 text-purple-400" />
                <span>Risk limits: {riskPerTrade || 0}% a trade, stop at {redLimit || 0}% a day</span>
                <ChevronDown className="w-4 h-4" />
              </summary>
              <div className="grid grid-cols-1 @xl:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-mono text-zinc-500 uppercase mb-1">Warn me at a loss of (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={yellowLimit}
                    onChange={(e) => setYellowLimit(e.target.value === '' ? '' : parseFloat(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded p-2 text-xs font-mono text-zinc-300 focus:outline-none focus:border-zinc-700"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-zinc-500 uppercase mb-1">Stop me at a loss of (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={redLimit}
                    onChange={(e) => setRedLimit(e.target.value === '' ? '' : parseFloat(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded p-2 text-xs font-mono text-zinc-300 focus:outline-none focus:border-zinc-700"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-zinc-500 uppercase mb-1">Risk per trade (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={riskPerTrade}
                    onChange={(e) => setRiskPerTrade(e.target.value === '' ? '' : parseFloat(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded p-2 text-xs font-mono text-zinc-300 focus:outline-none focus:border-zinc-700"
                  />
                </div>
              </div>
            </details>
          )}

          {newTradeForm}
        </div>
      );
    }

    if (onlyBlockId === 'active-positions') {
      return (
        <div id="active-positions-block" className="space-y-3 animate-in fade-in duration-200 text-left">
          <div 
            className="flex items-center justify-between border-b border-zinc-805 pb-2 cursor-pointer select-none group/actpos"
            onClick={() => setIsActivePositionsMinimized(!isActivePositionsMinimized)}
          >
            <h4 className="text-zinc-200 text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 focus:outline-none">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
              <div className="flex items-center gap-1">
                <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-400 group-hover/actpos:text-white ${isActivePositionsMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
                <span>Open trades ({activeTrades.length})</span>
              </div>
            </h4>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-zinc-500 font-mono">Still running</span>
              {isActivePositionsMinimized && (
                <span className="text-[9px] font-mono text-zinc-500 bg-zinc-900 border border-zinc-805 px-1.5 py-0.5 rounded animate-in fade-in">
                  Click to expand
                </span>
              )}
            </div>
          </div>

          {!isActivePositionsMinimized && (
            <>
              {activeTrades.length === 0 ? (
                <div className="border border-dashed border-zinc-850 bg-zinc-950/25 rounded-xl p-8 text-center flex flex-col items-center justify-center">
                  <Clock className="w-5 h-5 text-zinc-605 mb-1.5" />
                  <span className="text-zinc-400 font-medium text-xs font-sans">No open trades</span>
                  <p className="text-[10px] text-zinc-500 mt-1 max-w-xs font-sans text-center">
                    There are no current running trades. Add one from the live chart, or press "Log a trade".
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 @2xl:grid-cols-2 gap-4">
                  {activeTrades.map((trade) => {
                    const isEditingExit = editingExitId === trade.id;

                    return (
                      <div 
                        key={trade.id} 
                        className="bg-zinc-905 border border-zinc-800/80 hover:border-amber-500/30 rounded-xl overflow-hidden shadow-sm transition-all duration-200 flex flex-col justify-between"
                      >
                        <div className="space-y-3">
                          {/* Master summary bar */}
                          <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-900/40">
                            <div className="flex items-center gap-3">
                              <span className={`p-2 rounded-lg ${
                                trade.direction === 'long' 
                                  ? 'bg-emerald-500/10 text-emerald-400' 
                                  : 'bg-rose-500/10 text-rose-455'
                              }`}>
                                {trade.direction === 'long' ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                              </span>
                              
                              <div>
                                <div className="flex items-center gap-2">
                                  <strong className="text-zinc-100 text-sm font-mono font-bold">{trade.pair}</strong>
                                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-zinc-955 border border-zinc-800 text-zinc-400 uppercase font-bold">
                                    {trade.direction.toUpperCase()}
                                  </span>
                                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-bold uppercase border bg-amber-500/10 text-amber-400 border-amber-500/20">
                                    {trade.status}
                                  </span>
                                </div>
                                <div className="mt-1"><SystemSelect trade={trade} systems={systems} onUpdate={onUpdateLiveTrade} /></div>
                              </div>
                            </div>

                            {/* Resolve and Options area */}
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => {
                                  setEditingExitId(trade.id);
                                  setExitPrice(String(trade.takeProfit ?? trade.chart?.trailedTo ?? (trade.chart?.stop !== trade.stopLoss ? trade.chart?.stop : undefined) ?? ''));
                                  setExitStatus('won');
                                }}
                                className="px-3.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-805 hover:bg-zinc-700 text-zinc-100 font-mono text-[11px] font-semibold transition-all cursor-pointer shadow"
                              >
                                Close trade
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNoteId(prev => prev === trade.id ? null : trade.id);
                                }}
                                className={`px-3 py-1.5 rounded-lg border font-mono text-[11px] font-semibold transition-all cursor-pointer shadow flex items-center gap-1 ${
                                  editingNoteId === trade.id
                                    ? 'bg-amber-600/20 border-amber-500/50 text-amber-300'
                                    : 'bg-zinc-900 border-zinc-805 hover:bg-zinc-850 text-zinc-300'
                                }`}
                              >
                                <FileText className="w-3 h-3" />
                                <span>Note</span>
                              </button>

                              {idxDeletingLiveId === trade.id ? (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteLiveTrade(trade.id);
                                  }}
                                  className="text-[9px] font-mono font-black uppercase px-2.5 py-1 bg-rose-600 text-white rounded hover:bg-rose-500 transition-all cursor-pointer animate-pulse"
                                >
                                  Sure?
                                </button>
                              ) : (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIdxDeletingLiveId(trade.id);
                                    setTimeout(() => setIdxDeletingLiveId(curr => curr === trade.id ? null : curr), 4050);
                                  }}
                                  className="text-zinc-500 hover:text-rose-450 p-1.5 hover:bg-rose-500/5 rounded transition-all cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Core calculations: EP, SL, TP */}
                          <div className="grid grid-cols-3 gap-4 text-xs font-mono px-5 py-3 bg-zinc-950/20 border-b border-zinc-900/20">
                            <div>
                              <span className="block text-[9px] text-zinc-500 uppercase">Entry Price</span>
                              <span className="text-zinc-300 font-bold text-sm">{trade.entryPrice}</span>
                            </div>
                            <div>
                              <span className="block text-[9px] text-rose-400 uppercase">Stop Loss</span>
                              <span className="text-rose-400 font-bold text-sm">{trade.chart?.trailedTo ?? trade.chart?.stop ?? trade.stopLoss ?? 'None'}</span>
                            </div>
                            <div>
                              <span className="block text-[9px] text-emerald-400 uppercase">Take Profit</span>
                              <span className="text-emerald-300 font-bold text-sm">{trade.takeProfit !== undefined ? trade.takeProfit : 'None'}</span>
                            </div>
                          </div>

                          {/* Live Execution Risk Indicator */}
                          <div className="px-5 py-2 bg-zinc-950/25 border-b border-zinc-900/10 flex justify-between items-center text-[10px] font-mono">
                            <span className="text-zinc-500 uppercase">Risk</span>
                            <span className="text-zinc-300 font-bold flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                              <span>{riskPerTrade}% Risk</span>
                            </span>
                          </div>

                          {/* Optional closing modal inline */}
                          {isEditingExit && (
                            <div className="px-5 py-4 border-b border-zinc-805 bg-zinc-950/55 flex flex-col @2xl:flex-row @2xl:items-end justify-between gap-4 animate-in fade-in duration-100">
                              <div className="grid grid-cols-1 @2xl:grid-cols-4 gap-3 flex-grow">
                                <div>
                                  <label className="block text-[10px] uppercase text-zinc-400 font-mono mb-1">Exit Price Achieved</label>
                                  <input
                                    type="number"
                                    step="0.0001"
                                    value={exitPrice}
                                    onChange={(e) => setExitPrice(e.target.value)}
                                    className="w-full bg-zinc-900 border border-zinc-800 text-zinc-100 text-xs font-mono font-bold rounded p-2 focus:outline-none focus:border-zinc-650"
                                  />
                                </div>
                                
                                <div>
                                  <label className="block text-[10px] uppercase text-zinc-400 font-mono mb-1">Resolution Outcome</label>
                                  <select
                                    value={exitStatus}
                                    onChange={(e) => setExitStatus(e.target.value as LiveTradeStatus)}
                                    className="w-full bg-zinc-905 border border-zinc-800 text-zinc-200 text-xs font-mono rounded p-2 focus:outline-none"
                                  >
                                    <option value="won">WON (Full/Partial Profit)</option>
                                    <option value="lost">LOST (Full/Partial Loss)</option>
                                    <option value="breakeven">BREAKEVEN (0.0R exit)</option>
                                  </select>
                                </div>

                                <div>
                                  <label className="block text-[10px] uppercase text-zinc-400 font-mono mb-1">Duration (minutes)</label>
                                  <input
                                    type="number"
                                    placeholder="e.g. 45"
                                    value={exitDuration}
                                    onChange={(e) => setExitDuration(e.target.value)}
                                    className="w-full bg-zinc-900 border border-zinc-800 text-zinc-100 text-xs font-mono rounded p-2 focus:outline-none focus:border-zinc-650"
                                  />
                                </div>

                                <div className="flex items-end gap-1.5 pb-0.5">
                                  <button
                                    onClick={() => handleResolveTradeSubmit(trade)}
                                    className="flex-grow py-2 bg-emerald-600 hover:bg-emerald-500 text-zinc-100 font-semibold font-mono text-xs rounded transition-all cursor-pointer h-9 shrink-0"
                                  >
                                    Save Resolution
                                  </button>
                                  <button
                                    onClick={() => {
                                      setEditingExitId(null);
                                      setExitDuration('');
                                    }}
                                    className="py-2 px-3 border border-zinc-800 hover:bg-zinc-800 text-zinc-400 text-xs rounded transition-all font-mono cursor-pointer h-9 shrink-0 flex items-center justify-center"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}

                          <TradeSnapshots trade={trade} onUpdate={onUpdateLiveTrade} className="px-5 py-3" />

                          {/* Place to display active live trade picture layout */}
                          {trade.image && (
                            <div className="px-5 pb-4 pt-1">
                              <span className="block text-[9px] text-zinc-500 uppercase font-mono mb-1.5 flex items-center gap-1">
                                <Camera className="w-3.5 h-3.5 text-amber-400" />
                                <span>Live Trade Execution Diagnostic Attachment</span>
                              </span>
                              <div className="relative max-h-48 overflow-hidden rounded-xl border border-zinc-850 bg-black/30 max-w-full">
                                <img 
                                  src={trade.image} 
                                  alt="Live Trade Chart Setup" 
                                  className="w-full h-auto object-contain max-h-48" 
                                  referrerPolicy="no-referrer"
                                />
                              </div>
                            </div>
                          )}

                          {trade.broker?.live && (
                            <p className="px-5 py-2.5 text-xs text-zinc-400">
                              Open on {trade.broker.name}{trade.broker.live.account === 'demo' ? ' demo' : ''}, size {trade.broker.volume}. Close it on the live chart, as closing it here leaves it open at your broker.
                            </p>
                          )}

                          {/* Active Setup Note Display */}
                          {trade.notes && (
                            <div className="px-5 py-2.5 bg-zinc-950/20">
                              <p className="text-[11px] text-zinc-400 font-mono">
                                <span className="text-zinc-550 font-semibold uppercase mr-1.5">Notes:</span> 
                                <span translate="no">{trade.notes}</span>
                              </p>
                            </div>
                          )}

                          {/* Inline Active Trade Note Workspace */}
                          {editingNoteId === trade.id && (
                            <div className="px-5 py-3 border-t border-zinc-805 bg-zinc-950/40 space-y-2 animate-in fade-in duration-100">
                              <div className="flex justify-between items-center">
                                <label className="text-[10px] uppercase text-amber-400 font-mono font-bold flex items-center gap-1.5">
                                  <span>📝 Active Note Editor</span>
                                </label>
                                <button 
                                  type="button"
                                  onClick={() => setEditingNoteId(null)}
                                  className="text-[10px] font-mono text-zinc-500 hover:text-zinc-300"
                                >
                                  Hide
                                </button>
                              </div>
                              <textarea
                                value={trade.notes || ''}
                                onChange={(e) => onUpdateLiveTrade({ ...trade, notes: e.target.value })}
                                placeholder="Add or update notes on this live running setup before resolving..."
                                rows={3}
                                className="w-full bg-zinc-955 border border-zinc-800 rounded-lg text-xs p-2.5 text-zinc-100 outline-none focus:border-zinc-700 resize-none font-sans"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      );
    }

    if (onlyBlockId === 'fwd-journal') {
      return (
        <div id="completed-forward-journal-block" className="space-y-4 text-left animate-in fade-in duration-200">
          <div 
            className="flex flex-col @xl:flex-row @xl:items-center justify-between gap-1.5 pb-2 border-b border-zinc-800/60 cursor-pointer select-none group/fwd"
            onClick={() => setIsJournalMinimized(!isJournalMinimized)}
          >
            <div>
              <h4 className="text-zinc-200 text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-2 focus:outline-none">
                <Archive className="w-4 h-4 text-emerald-400" />
                <div className="flex items-center gap-1">
                  <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-400 group-hover/fwd:text-white ${isJournalMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
                  <span>Closed trades</span>
                </div>
              </h4>
              <p className="text-[11px] text-zinc-500 font-sans">
                Your finished live trades. {isJournalMinimized ? 'Click to expand.' : 'Click to collapse.'}
              </p>
            </div>
            <div className="flex items-center gap-2 self-start @xl:self-auto">
              <span className="text-[10px] font-mono font-bold px-2.5 py-1 bg-zinc-950 border border-zinc-800 text-zinc-400 rounded-lg">
                {completedTrades.length} closed
              </span>
            </div>
          </div>

          {!isJournalMinimized && (
            <>
              {completedTrades.length === 0 ? (
                <div className="border border-dashed border-zinc-850 bg-zinc-950/15 rounded-xl p-10 text-center flex flex-col items-center">
                  <HelpCircle className="w-6 h-6 text-zinc-700 mb-1.5" />
                  <span className="text-zinc-450 font-medium text-xs font-sans">No closed trades yet</span>
                  <p className="text-[11px] text-zinc-550 mt-0.5 max-w-xs font-sans text-center">
                    Trades appear here once you close them.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="search"
                      value={tradeSearch}
                      onChange={(e) => setTradeSearch(e.target.value)}
                      aria-label="Search closed trades"
                      placeholder="Search pair, notes, tags, mistakes"
                      className="flex-1 min-w-[180px] max-w-sm bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200"
                    />
                    <select value={outcomeFilter} onChange={(e) => setOutcomeFilter(e.target.value as 'all' | LiveTradeStatus)} aria-label="Filter by outcome" className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200">
                      <option value="all">All outcomes</option>
                      <option value="won">Wins</option>
                      <option value="lost">Losses</option>
                      <option value="breakeven">Breakeven</option>
                    </select>
                    <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} aria-label="Sort trades" className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200">
                      <option value="newest">Newest first</option>
                      <option value="oldest">Oldest first</option>
                      <option value="best">Best R first</option>
                      <option value="worst">Worst R first</option>
                    </select>
                  </div>
                  <LossesButton losses={losses} onAnswer={saveAgain} />
                  <datalist id="quick-tag-options">
                    {quickTags.map(tag => <option key={tag} value={tag} />)}
                  </datalist>
                  {matchingTrades.length === 0 && (
                    <p className="py-6 text-center text-xs text-zinc-500">No closed trades match. Clear the search or choose All outcomes.</p>
                  )}
                  {/* Desktop Table View */}
                  {showsTable && (<div className="overflow-auto max-h-[640px] rounded-xl border border-zinc-805 bg-zinc-955/40">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 z-10">
                        <tr className="bg-zinc-950 border-b border-zinc-800 text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
                          <th className="py-1 px-2 text-center w-12">#</th>
                          <th className="py-1 px-2 w-28">Pair / Asset</th>
                          <th className="py-1 px-2 text-center w-24">Direction</th>
                          <th className="py-1 px-2">Entry Price</th>
                          <th className="py-1 px-2">Stop Loss</th>
                          <th className="py-1 px-2">Take Profit</th>
                          <th className="py-1 px-2 w-28">Exit Price</th>
                          <th className="py-1 px-2 w-32">Outcome</th>
                          <th className="py-1 px-2 w-28 text-center">Result (R)</th>
                          <th className="py-1 px-2 w-48">Opened (UTC)</th>
                          <th className="py-1 px-2 w-64">Tags</th>
                          <th className="py-1 px-2 text-center w-28 sticky right-0 bg-zinc-950">Review</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-900 font-mono text-xs">
                        {matchingTrades.slice(0, visibleRows).map((trade) => {
                          const isNotesExpanded = !!expandedNotesIds[trade.id];
                          return (
                            <React.Fragment key={trade.id}>
                              <tr className="hover:bg-zinc-900/35 transition-colors border-b border-zinc-900">
                                <td className="py-1 px-2 text-center text-zinc-500 font-semibold">
                                  #{trade.tradeNumber}
                                </td>
                                <td className="py-1 px-2">
                                  <input
                                    type="text"
                                    value={trade.pair || ''}
                                    onChange={(e) => onUpdateLiveTrade({ ...trade, pair: e.target.value.toUpperCase() })}
                                    className="text-xs font-mono font-bold w-full bg-transparent border-0 text-zinc-100 hover:bg-zinc-805 rounded px-1.5 py-0.5 focus:outline-none focus:bg-zinc-900 uppercase min-w-[86px]"
                                  />
                                </td>
                                <td className="py-1 px-2 text-center">
                                  <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full select-none ${
                                    trade.direction === 'long' 
                                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-950' 
                                      : 'bg-rose-500/10 text-rose-455 border border-rose-955'
                                  }`}>
                                    {trade.direction.toUpperCase()}
                                  </span>
                                </td>
                                <td className="py-1 px-2 text-zinc-350">
                                  {trade.entryPrice}
                                </td>
                                <td className="py-1 px-2 text-rose-450/80">
                                  {trade.stopLoss ?? 'None'}
                                </td>
                                <td className="py-1 px-2 text-emerald-400/80">
                                  {trade.takeProfit !== undefined ? trade.takeProfit : 'None'}
                                </td>
                                <td className="py-1 px-2">
                                  <input
                                    type="number"
                                    step="any"
                                    value={trade.exitPrice ?? ''}
                                    onChange={(e) => {
                                      const exitVal = parseFloat(e.target.value);
                                      if (!isNaN(exitVal)) {
                                        const { status, rMultiple } = computeOutcomeAndR(trade, exitVal);
                                        onUpdateLiveTrade({ ...trade, exitPrice: exitVal, rMultiple, status });
                                      } else {
                                        onUpdateLiveTrade({ ...trade, exitPrice: undefined, rMultiple: undefined });
                                      }
                                    }}
                                    className="text-xs font-mono w-full bg-transparent border-0 text-zinc-100 hover:bg-zinc-805 rounded px-1.5 py-0.5 focus:outline-none focus:bg-zinc-900 min-w-[92px]"
                                  />
                                </td>
                                <td className="py-1 px-2">
                                  <select
                                    value={trade.status}
                                    onChange={(e) => {
                                      let newStatus = e.target.value as LiveTradeStatus;
                                      if (trade.exitPrice !== undefined && !isNaN(trade.exitPrice)) {
                                        const { status: calculatedStatus } = computeOutcomeAndR(trade, trade.exitPrice, newStatus);
                                        newStatus = calculatedStatus;
                                      }
                                      onUpdateLiveTrade({ ...trade, status: newStatus });
                                    }}
                                    className={`text-xs font-mono font-semibold px-2 py-0.5 rounded-md w-full min-w-[84px] bg-zinc-950 border ${
                                      trade.status === 'won' 
                                        ? 'border-emerald-950 text-emerald-400' 
                                        : trade.status === 'lost' 
                                        ? 'border-rose-955 text-rose-450 font-bold' 
                                        : 'border-zinc-800 text-zinc-400'
                                    }`}
                                  >
                                    <option value="won">Won</option>
                                    <option value="lost">Lost</option>
                                    <option value="breakeven">Breakeven</option>
                                  </select>
                                </td>
                                <td className="py-1 px-2 text-center">
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={trade.rMultiple ?? ''}
                                    onChange={(e) => {
                                      const valStr = e.target.value;
                                      const val = valStr === '' ? undefined : parseFloat(valStr);
                                      let newStatus = trade.status;
                                      if (val !== undefined && !isNaN(val)) {
                                        if (val < 0) {
                                          newStatus = 'lost';
                                        } else if (val === 0) {
                                          newStatus = 'breakeven';
                                        } else if (newStatus === 'lost') {
                                          newStatus = 'won';
                                        }
                                      }
                                      onUpdateLiveTrade({ ...trade, rMultiple: val, status: newStatus });
                                    }}
                                    className={`text-xs font-mono font-bold w-16 text-center bg-zinc-950 border text-zinc-100 rounded px-1 py-0.5 focus:outline-none ${
                                      trade.rMultiple === undefined
                                        ? 'border-zinc-800 text-zinc-400'
                                        : trade.rMultiple >= 0 
                                        ? 'border-emerald-950/65 bg-emerald-950/5 text-emerald-400' 
                                        : 'border-rose-955/65 bg-rose-950/5 text-rose-455'
                                    }`}
                                  />
                                </td>
                                <td className="py-1 px-2">
                                  <div className="flex items-center gap-1 min-w-[170px]">
                                    <input
                                      type="date"
                                      value={trade.date || ''}
                                      onChange={(e) => onUpdateLiveTrade({ ...trade, date: e.target.value })}
                                      className="text-xs font-mono text-zinc-300 bg-zinc-950 border border-zinc-850 hover:border-zinc-750 rounded px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-zinc-700 w-[116px]"
                                    />
                                    <input
                                      type="time"
                                      value={trade.time || ''}
                                      onChange={(e) => onUpdateLiveTrade({ ...trade, time: e.target.value })}
                                      className="text-xs font-mono text-zinc-300 bg-zinc-950 border border-zinc-850 hover:border-zinc-750 rounded px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-zinc-700 w-[92px]"
                                    />
                                  </div>
                                </td>
                                <td className="py-1 px-2">
                                  <div className="flex items-center gap-1">
                                    {trade.tags && trade.tags.length > 0 && (
                                      <div className="flex flex-wrap gap-1 ">
                                        {trade.tags.map(t => (
                                          <span 
                                            key={t}
                                            className="inline-flex items-center gap-0.5 whitespace-nowrap text-[9px] font-mono font-bold bg-zinc-900 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-800"
                                          >
                                            <span>{t}</span>
                                            <button
                                              type="button"
                                              onClick={() => removeTagFromLiveTrade(trade.id, t)}
                                              className="text-zinc-550 hover:text-rose-455 font-extrabold cursor-pointer ml-0.5 text-[8px]"
                                            >
                                              ×
                                            </button>
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                    <div className="flex items-center gap-1.5 w-20">
                                      <input
                                        type="text"
                                        placeholder="Add tag"
                                        list="quick-tag-options"
                                        value={rowTagInputs[trade.id] || ''}
                                        onChange={(e) => setRowTagInputs(prev => ({ ...prev, [trade.id]: e.target.value }))}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            addTagToLiveTrade(trade.id, rowTagInputs[trade.id] || '');
                                            setRowTagInputs(prev => ({ ...prev, [trade.id]: '' }));
                                          }
                                        }}
                                        className="text-[10px] font-mono w-full bg-zinc-950 border border-zinc-850 hover:border-zinc-750/80 rounded px-1.5 py-0.5 text-zinc-105 placeholder:text-zinc-650 focus:outline-none"
                                      />
                                    </div>
                                  </div>
                                </td>
                                <td className="py-1 px-2 text-center sticky right-0 bg-zinc-950">
                                  <div className="flex items-center justify-center gap-1.5">
                                    {isLoss(trade) && <AgainButton trade={trade} onAnswer={saveAgain} />}
                                    <button
                                      type="button"
                                      onClick={() => toggleNotes(trade.id)}
                                      title={trade.mistakes?.length ? `Review: ${trade.mistakes.join(', ')}` : 'Review trade'}
                                      className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                                        isNotesExpanded
                                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-905/30'
                                          : trade.mistakes?.length
                                          ? 'text-amber-400 hover:bg-zinc-800/60'
                                          : 'text-zinc-450 hover:text-zinc-200 hover:bg-zinc-800/60'
                                      }`}
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                    </button>
                                    {idxDeletingLiveId === trade.id ? (
                                      <button
                                        type="button"
                                        onClick={() => onDeleteLiveTrade(trade.id)}
                                        className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 bg-rose-600 text-white rounded cursor-pointer animate-pulse"
                                      >
                                        Sure?
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setIdxDeletingLiveId(trade.id);
                                          setTimeout(() => setIdxDeletingLiveId(curr => curr === trade.id ? null : curr), 3505);
                                        }}
                                        className="text-zinc-505 hover:text-rose-455 p-1.5 rounded-md hover:bg-rose-500/5 transition-all cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>

                              {isNotesExpanded && (
                                <tr className="bg-zinc-950/50 border-b border-zinc-900/80">
                                  <td colSpan={12} className="p-4">
                                    <TradeReview trade={trade} systems={systems} onUpdate={onUpdateLiveTrade} />
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>)}

                  {/* Mobile Stacked Table Cards */}
                  {!showsTable && (<div className="space-y-3">
                    {matchingTrades.slice(0, visibleRows).map((trade) => {
                      const isNotesExpanded = !!expandedNotesIds[trade.id];
                      return (
                        <div 
                          key={trade.id} 
                          className={`p-3.5 rounded-xl border bg-zinc-950/70 space-y-3 transition-all ${
                            isNotesExpanded ? 'border-zinc-700 bg-zinc-905' : 'border-zinc-850'
                          }`}
                        >
                          <div className="flex justify-between items-center border-b border-zinc-850 pb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono font-bold text-zinc-400">#{trade.tradeNumber}</span>
                              <input
                                type="text"
                                value={trade.pair || ''}
                                onChange={(e) => onUpdateLiveTrade({ ...trade, pair: e.target.value.toUpperCase() })}
                                className="text-xs font-mono font-bold w-28 bg-zinc-900 border border-zinc-800 rounded text-zinc-100 uppercase focus:outline-none text-center px-1 py-0.5"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`text-xs font-mono font-bold ${trade.status === 'won' ? 'text-emerald-400' : trade.status === 'lost' ? 'text-rose-400' : 'text-zinc-400'}`}>
                                {trade.rMultiple === undefined ? 'No R' : `${trade.rMultiple > 0 ? '+' : ''}${trade.rMultiple.toFixed(2)}R`}
                              </span>
                              {isLoss(trade) && <AgainButton trade={trade} onAnswer={saveAgain} />}
                              <button
                                type="button"
                                aria-label={`Review trade ${trade.tradeNumber}`}
                                onClick={() => toggleNotes(trade.id)}
                                className={`p-1 hover:bg-zinc-800 rounded ${isNotesExpanded ? 'text-emerald-400' : 'text-zinc-550'}`}
                              >
                                <FileText className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteLiveTrade(trade.id)}
                                className="text-zinc-550 hover:text-rose-455 p-1"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                          <p className="text-xs text-zinc-500">{trade.date} {trade.time}, {trade.direction === 'long' ? 'Long' : 'Short'}</p>
                          {isNotesExpanded && <TradeReview trade={trade} systems={systems} onUpdate={onUpdateLiveTrade} />}
                        </div>
                      );
                    })}
                  </div>)}
                  {matchingTrades.length > visibleRows && (
                    <button
                      type="button"
                      onClick={() => setVisibleRows(count => count + ROWS_PER_STEP * 4)}
                      className="w-full py-2 rounded-lg border border-zinc-800 text-xs text-zinc-300 hover:text-white cursor-pointer"
                    >
                      Show more ({matchingTrades.length - visibleRows} hidden)
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      );
    }

    if (onlyBlockId === 'live-calendar') {
      return (
        <div id="live-calendar-ledger-block" className="space-y-6 text-left animate-in fade-in duration-200">
          <div 
            className="flex flex-col @xl:flex-row @xl:items-center justify-between gap-3 border-b border-zinc-855/80 pb-3 cursor-pointer select-none"
            onClick={() => setIsCalendarMinimized(!isCalendarMinimized)}
          >
            <div>
              <h4 className="text-zinc-200 text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-2 focus:outline-none">
                <Calendar className="w-4 h-4 text-emerald-400" />
                <div className="flex items-center gap-1">
                  <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-400 group-hover/cal:text-white ${isCalendarMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
                  <span>Daily calendar</span>
                </div>
              </h4>
              <p className="text-[11px] text-zinc-550 font-sans">
                Pick a day to see its trades.
              </p>
            </div>
            
            {!isCalendarMinimized && (
              <div className="flex items-center gap-2 self-start @xl:self-auto">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const today = new Date();
                    setCurrentCalendarMonth(today);
                    setSelectedCalendarDate(today.toISOString().split('T')[0]);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-455 hover:text-zinc-200 hover:bg-zinc-850 font-mono text-[10px] font-bold uppercase transition-all cursor-pointer"
                >
                  Today
                </button>
                
                <div 
                  className="flex items-center bg-zinc-950 p-1 rounded-lg border border-zinc-800"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
                    }}
                    className="p-1 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 rounded transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-mono font-bold text-zinc-300 px-3 min-w-[125px] text-center">
                    {formatCalendarMonthYear(currentCalendarMonth)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
                    }}
                    className="p-1 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 rounded transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {!isCalendarMinimized && (
            <div className="space-y-4">
              {/* Calendar stats strip */}
              <div className="grid grid-cols-3 gap-3 @2xl:max-w-xl">
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-850 text-left">
                  <span className="block text-[9px] uppercase font-mono text-zinc-500">Trades this month</span>
                  <span className="text-xs font-mono font-bold text-zinc-300">{monthlyStats.totalCount} Trades</span>
                </div>
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-850 text-left">
                  <span className="block text-[9px] uppercase font-mono text-zinc-500">Month result</span>
                  <span className={`text-xs font-mono font-black ${monthlyStats.totalR >= 0 ? 'text-emerald-400' : 'text-rose-455'}`}>
                    {monthlyStats.totalR >= 0 ? '+' : ''}{monthlyStats.totalR.toFixed(2)} R
                  </span>
                </div>
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-850 text-left">
                  <span className="block text-[9px] uppercase font-mono text-zinc-500">Win rate</span>
                  <span className="text-xs font-mono font-bold text-zinc-300">{monthlyStats.winRate.toFixed(1)}%</span>
                </div>
              </div>

              {/* Grid Wrapper */}
              <div className="grid grid-cols-1 @4xl:grid-cols-12 gap-5">
                {/* Calendar Grid */}
                <div className="@4xl:col-span-8 bg-zinc-950/20 border border-zinc-855 p-4 rounded-xl">
                  <div className="grid grid-cols-7 text-center border-b border-zinc-850/60 pb-2 mb-2">
                    {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map(day => (
                      <span key={day} className="text-[10px] font-mono font-bold text-zinc-500 tracking-wider">{day}</span>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1.5 @2xl:gap-2">
                    {calendarCells.map((cell) => {
                      const isSelected = selectedCalendarDate === cell.dateStr;
                      const cellTrades = liveTrades.filter(t => t.date === cell.dateStr);
                      const dailyTotalR = cellTrades.reduce((sum, t) => sum + (t.status !== 'active' ? (t.rMultiple || 0) : 0), 0);
                      const hasActiveTrades = cellTrades.some(t => t.status === 'active');
                      
                      let cellStyle = 'bg-zinc-900/60 border-zinc-850 text-zinc-400 hover:border-zinc-700';
                      if (!cell.isCurrentMonth) {
                        cellStyle = 'bg-zinc-950/10 text-zinc-650 border-zinc-905/10 hover:border-zinc-800';
                      }
                      
                      if (cellTrades.length > 0) {
                        if (dailyTotalR > 0) {
                          cellStyle = `bg-emerald-950/15 hover:bg-emerald-950/25 ${isSelected ? 'border-emerald-400 text-emerald-300' : 'border-emerald-900/40 text-emerald-400 bg-emerald-950/5'}`;
                        } else if (dailyTotalR < 0) {
                          cellStyle = `bg-rose-950/15 hover:bg-rose-950/25 ${isSelected ? 'border-rose-455 text-rose-300' : 'border-rose-900/40 text-rose-400 bg-rose-950/5'}`;
                        } else {
                          cellStyle = `bg-zinc-850/45 hover:bg-zinc-800 ${isSelected ? 'border-zinc-400 text-zinc-150' : 'border-zinc-750 text-zinc-300'}`;
                        }
                      } else if (isSelected) {
                        cellStyle = 'bg-zinc-900 border-zinc-400 text-zinc-100 shadow-sm';
                      } else if (cell.isToday) {
                        cellStyle = 'bg-zinc-900 border-dashed border-zinc-550 hover:border-zinc-400 text-zinc-100 font-bold';
                      }
                      
                      return (
                        <button
                          key={cell.dateStr}
                          type="button"
                          onClick={() => setSelectedCalendarDate(cell.dateStr)}
                          className={`min-h-[56px] @2xl:min-h-[68px] flex flex-col justify-between p-1.5 border rounded-lg transition-all text-left cursor-pointer hover:scale-[1.01] active:scale-[0.99] ${cellStyle}`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className={`text-[11px] font-mono leading-none ${cell.isToday ? 'bg-zinc-100 text-zinc-950 px-1 py-0.5 rounded font-black' : ''}`}>
                              {cell.dayNum}
                            </span>
                          </div>
                          {cellTrades.length > 0 && (
                            <div className="space-y-0.5 mt-1 text-right w-full leading-none">
                              <span className="block text-[8px] font-mono opacity-65 uppercase leading-none truncate select-none">
                                {cellTrades.length}T
                              </span>
                              <span className={`block text-[9px] font-mono font-bold leading-none ${
                                dailyTotalR > 0 
                                  ? 'text-emerald-400 font-black' 
                                  : dailyTotalR < 0 
                                  ? 'text-rose-400 font-black' 
                                  : 'text-zinc-500'
                              }`}>
                                {dailyTotalR > 0 ? '+' : ''}{dailyTotalR.toFixed(1)}R
                                {hasActiveTrades && <span className="text-amber-400 ml-0.5 text-[8px] animate-pulse">●</span>}
                              </span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Day Trades Ledger */}
                <div className="@4xl:col-span-4 flex flex-col justify-between bg-zinc-950/40 rounded-xl p-4 border border-zinc-850">
                  <div className="space-y-4">
                    <div className="border-b border-zinc-850 pb-2">
                      <span className="block text-[9px] font-mono font-bold text-zinc-500 uppercase tracking-wider">This day</span>
                      <h5 className="text-[12px] font-mono font-bold text-zinc-150 uppercase tracking-tight mt-0.5 flex items-center justify-between">
                        <span>{new Date(selectedCalendarDate + 'T00:00:00').toLocaleDateString(localeOr('en-US'), { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                        {(() => {
                          const cellTrades = liveTrades.filter(t => t.date === selectedCalendarDate);
                          const dayR = cellTrades.reduce((sum, t) => sum + (t.status !== 'active' ? (t.rMultiple || 0) : 0), 0);
                          return cellTrades.length > 0 ? (
                            <span className={`text-[10px] px-2 py-0.5 rounded font-black ${
                              dayR > 0 ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-950/40' : dayR < 0 ? 'bg-rose-500/15 text-rose-455 border border-rose-955/40' : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                            }`}>
                              {dayR >= 0 ? '+' : ''}{dayR.toFixed(2)} R
                            </span>
                          ) : null;
                        })()}
                      </h5>
                    </div>

                    {/* Risk drawdown guard details */}
                    {(() => {
                      const rawBal = dailyBalances[selectedCalendarDate];
                      const initialBalance = (rawBal !== '' && rawBal !== undefined && rawBal !== null) ? rawBal : 50000;
                      const rawDD = dailyDrawdowns[selectedCalendarDate];
                      const maxDrawdown = (rawDD !== '' && rawDD !== undefined && rawDD !== null) ? rawDD : 0;
                      const drawdownLimitPct = dailyDrawdownLimits[selectedCalendarDate] ?? 5;
                      const drawdownLimitVal = (initialBalance * drawdownLimitPct) / 100;
                      const drawdownPct = initialBalance > 0 ? (maxDrawdown / initialBalance) * 100 : 0;
                      const isRedDrawdown = drawdownPct >= redLimit;
                      const isYellowDrawdown = drawdownPct >= yellowLimit && drawdownPct < redLimit;

                      return (
                        <div className="bg-zinc-900/60 p-3.5 rounded-xl border border-zinc-850 space-y-3 shadow-sm">
                          <div className="flex justify-between items-center">
                            <div className="flex items-center gap-1.5">
                              <ShieldAlert className={`w-4 h-4 ${isRedDrawdown ? 'text-rose-500 animate-bounce' : isYellowDrawdown ? 'text-amber-400 animate-pulse' : 'text-purple-400'}`} />
                              <span className="text-[10px] font-mono font-bold text-zinc-300 uppercase tracking-wider">
                                Drawdown
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowBalanceEditor(!showBalanceEditor)}
                              className={`text-[10px] font-mono px-2 py-0.5 rounded transition-colors flex items-center gap-1 cursor-pointer ${
                                showBalanceEditor 
                                  ? 'bg-purple-500/10 text-purple-300 border border-purple-905' 
                                  : 'bg-zinc-950 hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-850'
                              }`}
                            >
                              <Sliders className="w-3 h-3" />
                              <span>{showBalanceEditor ? 'Close' : 'Adjust'}</span>
                            </button>
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex justify-between text-[10px] font-mono text-zinc-400">
                              <span className="text-left">
                                <span className="text-zinc-500">Drawdown: </span>
                                <span className={`font-bold ${maxDrawdown > 0 ? (isRedDrawdown ? 'text-rose-400' : isYellowDrawdown ? 'text-amber-400' : 'text-zinc-200') : 'text-zinc-550'}`}>
                                  ${maxDrawdown.toLocaleString()}
                                </span>
                              </span>
                              <span className="text-right text-zinc-500">
                                Limit: <span className="text-zinc-350 font-bold">${drawdownLimitVal.toLocaleString()}</span>
                              </span>
                            </div>
                            <div className="h-2 w-full bg-zinc-950 rounded-full border border-zinc-850/60 relative overflow-hidden">
                              <div
                                style={{ width: `${Math.min(100, (maxDrawdown / (drawdownLimitVal || 1)) * 100)}%` }}
                                className={`h-full rounded-full transition-all duration-300 ${
                                  isRedDrawdown ? 'bg-rose-500' : isYellowDrawdown ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
                                }`}
                              />
                            </div>
                          </div>

                          {showBalanceEditor && (
                            <div className="pt-2 border-t border-zinc-850/60 space-y-2.5 animate-in slide-in-from-top-1.5">
                              <div>
                                <label className="block text-[9px] uppercase text-zinc-500 font-mono mb-1">Active Account Balance ($)</label>
                                <input
                                  type="number"
                                  value={rawBal ?? ''}
                                  onChange={(e) => {
                                    const val = e.target.value === '' ? '' : parseFloat(e.target.value);
                                    setDailyBalances(prev => ({ ...prev, [selectedCalendarDate]: val }));
                                  }}
                                  className="w-full bg-zinc-950 border border-zinc-800 text-zinc-100 text-[11px] font-mono rounded p-1.5 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[9px] uppercase text-zinc-500 font-mono mb-1">Peak-to-Valley Drawdown ($)</label>
                                <input
                                  type="number"
                                  value={rawDD ?? ''}
                                  onChange={(e) => {
                                    const val = e.target.value === '' ? '' : parseFloat(e.target.value);
                                    setDailyDrawdowns(prev => ({ ...prev, [selectedCalendarDate]: val }));
                                  }}
                                  className="w-full bg-zinc-950 border border-zinc-800 text-zinc-100 text-[11px] font-mono rounded p-1.5 focus:outline-none"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

  return null;
}
};

export const LiveTradesTracker = React.memo(LiveTradesTrackerView);
