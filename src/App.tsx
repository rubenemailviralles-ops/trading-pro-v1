import React, { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { dayOf } from './words';
import { TradingSystem, LiveTrade, BacktestTrade, BlockLayoutItem, BlockZone, JournalEntry } from './types';
import { INITIAL_SYSTEMS } from './data';
import { useQuickTags } from './hooks/useQuickTags';
import { PieChartContent } from './components/PieChart';
import { StreakProgress } from './components/StreakProgress';
import { TradeLogTable } from './components/TradeLogTable';
import { AddSystemModal } from './components/AddSystemModal';
import { 
  SessionPaceInfo, 
  TradeMaturationHorizon,
  DataFiltersSection,
  SystemDetailsSection
} from './components/StatsCard';
import { MonthlyCalendar } from './components/MonthlyCalendar';
import { ChartCandlestick, 
  BookOpen, 
  FileSpreadsheet,
  Plus, 
  Trash2, 
  GitCompare, 
  BarChart2, 
  Notebook, 
  ChevronDown, 
  Settings,
  Sprout,
  FlaskConical,
  Zap,
  CalendarCheck,
  Sun,
  Moon,
  Sunrise,
  Database,
  Rewind,
  Download,
  Upload,
  Sparkles,
  Eye,
  EyeOff,
  ChevronUp,
  GripVertical,
  Wallet
} from 'lucide-react';
import { LANGUAGES, localeOr, tr, useLanguage } from './i18n';
import { LanguagePicker } from './components/LanguagePicker';
import { ChartNewsSetting } from './components/ChartNewsSetting';
import { MorningSetting } from './components/MorningSetting';
import { FOCUS_SETTING, MORNING_SETTING, opensFirst, readFocus, readMorningSwitch, rememberSeen, saveMorningSwitch } from './morning/settings';
import { keepSnapshots, readSnapshotSwitch, saveSnapshotSwitch } from './snapshots';
import { useSnapshots } from './useSnapshots';
import { readBrokerSwitch, rememberDeleted, saveBrokerSwitch, useBrokerSync } from './brokerSync';
import { replaceTrade, tradesOfSystem, useLiveSystem } from './liveSystems';
import { asLiveTrade } from './tradeAgain';
import { SystemResults } from './components/SystemResults';
import { useLossLimit } from './lossLimit';
import { GUARDS_KEY } from './guards/settings';
import { useRiskGuards } from './guards/useRiskGuards';
import { useHurryNotice } from './guards/useHurryNotice';
import { GuardSettings, GuardTab } from './components/guards/GuardSettings';
import { PropRoom } from './components/guards/PropRoom';
import { useBrokerTrading } from './useBrokerTrading';
import { useCloseOrders } from './useCloseOrders';
import { REVIEWS_KEY } from './reviewStore';
import { QUESTIONS_KEY } from './questionStore';
import { flush, onOtherTab, readData, readNumber, saveData, saveSetting } from './storage';
import { mergeChanges } from './merge';
import { checkJournals, checkLiveTrades, checkSystems } from './checkData';
import { CrashGuard } from './components/CrashGuard';
import { onOpenMarket, rememberMarket, takeStartMarket } from './alerts/openMarket';
import { AlertGate } from './components/AlertGate';
import { addNote, liveNotesNeeded, NotesNeeded, showNote } from './components/NotesNeeded';
import { NewMarkets } from './components/NewMarkets';
import { Toasts } from './components/Toasts';
import { signedR } from './components/shell/Today';
import { levelName } from './replay/engine';
import { closeToast, notifySystem, showToast } from './toasts';
import { ExitNotice, keepExit, reopen, useTradeExits } from './useTradeExits';
import { ClearLiveTrades, isOpenAtBroker } from './components/ClearLiveTrades';
import { SaveStatusBanner } from './components/SaveStatusBanner';
import { DesktopSidebar } from './components/shell/DesktopSidebar';
import { TopBar } from './components/shell/TopBar';
import { MobileHeader, MobileNav } from './components/shell/MobileShell';
import { HomeScreenTip } from './components/HomeScreenTip';
import { StagedPanel } from './components/StagedPanel';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useWelcome } from './useWelcome';
import { hasJournal, hasSamples, isSampleTrade, WELCOME_KEY } from './welcome';
import { Welcome } from './components/Welcome';
import { FirstSteps } from './components/FirstSteps';
import { SampleBadge, SampleNote } from './components/SampleNote';

// Parts of the app that are not on the first screen are downloaded when they are first shown
const liveTracker = () => import('./components/LiveTradesTracker');
const comparison = () => import('./components/SystemComparison');
const equitySuite = () => import('./components/EquityAndMonteCarloSuite');
const heatmaps = () => import('./components/RMultipleHeatmap');
const LiveTradesTracker = lazy(() => liveTracker().then(m => ({ default: m.LiveTradesTracker })));
const SystemComparisonSelector = lazy(() => comparison().then(m => ({ default: m.SystemComparisonSelector })));
const SystemPerformanceMatrix = lazy(() => comparison().then(m => ({ default: m.SystemPerformanceMatrix })));
const CumulativeEquityOverlay = lazy(() => comparison().then(m => ({ default: m.CumulativeEquityOverlay })));
const MonteCarloRuinEngine = lazy(() => comparison().then(m => ({ default: m.MonteCarloRuinEngine })));
const MonteCarloPathsChart = lazy(() => comparison().then(m => ({ default: m.MonteCarloPathsChart })));
const EquityProgressionOverlay = lazy(() => equitySuite().then(m => ({ default: m.EquityProgressionOverlay })));
const CumulativeCurveProgression = lazy(() => equitySuite().then(m => ({ default: m.CumulativeCurveProgression })));
const HourlyHeatmapGrid = lazy(() => heatmaps().then(m => ({ default: m.HourlyHeatmapGrid })));
const OperationalEdges = lazy(() => heatmaps().then(m => ({ default: m.OperationalEdges })));
const BrokerImportModal = lazy(() => import('./components/BrokerImportModal').then(m => ({ default: m.BrokerImportModal })));
const ImportSpreadsheetModal = lazy(() => import('./components/ImportSpreadsheetModal').then(m => ({ default: m.ImportSpreadsheetModal })));
const notesCenter = () => import('./components/TradingNotesCenter');
const TradingNotesCenter = lazy(() => notesCenter().then(m => ({ default: m.TradingNotesCenter })));
const liveChart = () => import('./components/replay/LiveChart');
const WhatIf = lazy(() => import('./components/WhatIf').then(m => ({ default: m.WhatIf })));
const LiveChart = lazy(() => liveChart().then(m => ({ default: m.LiveChart })));
const ChartLookDialog = lazy(() => import('./components/replay/ChartLookDialog').then(m => ({ default: m.ChartLookDialog })));
const RiskGuardsDialog = lazy(() => import('./components/guards/RiskGuardsDialog').then(m => ({ default: m.RiskGuardsDialog })));
const SnapshotCamera = lazy(() => import('./components/replay/SnapshotCamera').then(m => ({ default: m.SnapshotCamera })));
const LiveAgainstTest = lazy(() => import('./components/LiveAgainstTest').then(m => ({ default: m.LiveAgainstTest })));
const StrategyTester = lazy(() => import('./components/replay/StrategyTester').then(m => ({ default: m.StrategyTester })));
const ChartReplay = lazy(() => import('./components/replay/ChartReplay').then(m => ({ default: m.ChartReplay })));
const journal = () => import('./components/TradingJournal');
const TradingJournal = lazy(() => journal().then(m => ({ default: m.TradingJournal })));
const MorningPage = lazy(() => import('./components/MorningPage').then(m => ({ default: m.MorningPage })));
const reviewPage = () => import('./components/ReviewPage');
const ReviewPage = lazy(() => reviewPage().then(m => ({ default: m.ReviewPage })));
const AccountPage = lazy(() => import('./components/AccountPage').then(m => ({ default: m.AccountPage })));

/** Downloads the other tabs while the app is idle, so they open at once. Skipped when the user saves data. */
const downloadTabs = async () => {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  for (const load of [liveChart, liveTracker, notesCenter, journal, reviewPage]) {
    try {
      await load();
    } catch {
      return; // Offline: each tab tries again when it is opened
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
};

// Means "no custom outline", so the panel uses the theme's own border
const NEUTRAL_OUTLINE = '#27272a';

const DEFAULT_BLOCKS: BlockLayoutItem[] = [
  // Backtesting blocks
  { id: 'systems-sidebar', name: 'Trading systems', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 0, tab: 'backtesting', zone: 'side' },
  { id: 'workspace-header', name: 'System name', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 1, tab: 'backtesting', zone: 'top' },
  { id: 'backtest-selector', name: 'Results, compare, replay and test', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 2, tab: 'backtesting', zone: 'top' },
  { id: 'streak', name: 'Win and loss streaks', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 3, tab: 'backtesting', zone: 'side' },
  { id: 'metrics', name: 'Filters', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 4, tab: 'backtesting', zone: 'side' },
  { id: 'system-details', name: 'System Details', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 5, tab: 'backtesting', zone: 'top' },
  { id: 'trade-maturation', name: 'How long trades last', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 6, tab: 'backtesting', zone: 'lower' },
  { id: 'session-pace', name: 'Trades by session', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 7, tab: 'backtesting', zone: 'lower' },
  { id: 'pie', name: 'Wins and losses', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 8, tab: 'backtesting', zone: 'side' },
  { id: 'equity-overlay', name: 'Balance and risk', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 9, tab: 'backtesting', zone: 'main' },
  { id: 'cumulative-progression', name: 'Equity curve', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 10, tab: 'backtesting', zone: 'main' },
  { id: 'what-if', name: 'What if', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 10.5, tab: 'backtesting', zone: 'main' },
  { id: 'hourly-heatmap', name: 'Results by hour', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 11, tab: 'backtesting', zone: 'main' },
  { id: 'operational-edges', name: 'Best and worst hours', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 12, tab: 'backtesting', zone: 'lower' },
  { id: 'monthly-calendar', name: 'Monthly calendar', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 13, tab: 'backtesting', zone: 'main' },
  { id: 'trade-log', name: 'Backtest trades', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 14, tab: 'backtesting', zone: 'wide' },
  { id: 'comp-ledger', name: 'Systems to compare', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 15, tab: 'backtesting', zone: 'side' },
  { id: 'comp-matrix', name: 'Compare numbers', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 16, tab: 'backtesting', zone: 'main' },
  { id: 'comp-equity', name: 'Compare equity curves', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 17, tab: 'backtesting', zone: 'main' },
  { id: 'comp-mc-ruin', name: 'Chance of a big loss', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 18, tab: 'backtesting', zone: 'main' },
  { id: 'comp-mc-paths', name: 'Possible futures', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 19, tab: 'backtesting', zone: 'main' },

  // Live blocks
  { id: 'live-chart', name: 'Live Chart', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 0, tab: 'live', zone: 'top', placement: 2 },
  { id: 'journal-live-journal', name: 'Add trades', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 1, tab: 'live', zone: 'side' },
  { id: 'live-equity-curve', name: 'Live equity curve', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 2, tab: 'live', zone: 'main' },
  { id: 'live-against-test', name: 'Live against test', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 2.5, tab: 'live', zone: 'main' },
  { id: 'active-positions', name: 'Open trades', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 3, tab: 'live', zone: 'main' },
  { id: 'fwd-journal', name: 'Closed trades', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 4, tab: 'live', zone: 'wide' },
  { id: 'live-breakdown', name: 'Results by Pair, Session and Mistake', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 5, tab: 'live', zone: 'main' },
  { id: 'live-what-if', name: 'What if', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 5.5, tab: 'live', zone: 'main' },
  { id: 'live-streak', name: 'Win and loss streaks', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 6, tab: 'live', zone: 'side' },
  { id: 'live-system-details', name: 'System Details', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 7, tab: 'live', zone: 'top' },
  { id: 'live-metrics', name: 'Filters', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 8, tab: 'live', zone: 'side' },
  { id: 'live-pie', name: 'Wins and losses', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 9, tab: 'live', zone: 'side' },
  { id: 'live-heatmap', name: 'Results by hour', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 10, tab: 'live', zone: 'main' },
  { id: 'live-calendar', name: 'Daily calendar', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 11, tab: 'live', zone: 'lower' },
  { id: 'monthly-calendar-live', name: 'Monthly calendar', visible: true, color: NEUTRAL_OUTLINE, neon: false, order: 12, tab: 'live', zone: 'lower' },
];

// Outline colors that layouts saved before zones existed got by default
const LEGACY_COLORS: Record<string, string> = {
  'systems-sidebar': '#3b82f6',
  'streak': '#10b981',
  'metrics': '#3b82f6',
  'system-details': '#8b5cf6',
  'trade-maturation': '#8b5cf6',
  'session-pace': '#06b6d4',
  'pie': '#f59e0b',
  'equity-overlay': '#10b981',
  'cumulative-progression': '#ec4899',
  'hourly-heatmap': '#ec4899',
  'operational-edges': '#8b5cf6',
  'monthly-calendar': '#14b8a6',
  'trade-log': '#14b8a6',
  'comp-ledger': '#a855f7',
  'comp-matrix': '#3b82f6',
  'comp-equity': '#10b981',
  'comp-mc-ruin': '#8b5cf6',
  'comp-mc-paths': '#ec4899',
  'journal-live-journal': '#10b981',
  'active-positions': '#f59e0b',
  'fwd-journal': '#3b82f6',
  'live-streak': '#14b8a6',
  'live-system-details': '#8b5cf6',
  'live-metrics': '#06b6d4',
  'live-pie': '#f59e0b',
  'live-heatmap': '#059669',
  'live-calendar': '#06b6d4',
  'monthly-calendar-live': '#14b8a6'
};

/** Brings a layout saved by an older version up to date, keeping the user's own choices. */
const upgradeBlock = (saved: BlockLayoutItem): BlockLayoutItem => saved.zone ? saved : {
  ...saved,
  zone: DEFAULT_BLOCKS.find(d => d.id === saved.id)?.zone ?? 'main',
  color: saved.color === LEGACY_COLORS[saved.id] ? NEUTRAL_OUTLINE : saved.color,
};

/** Moves a panel to a new default place once. After that it stays wherever the user puts it. */
const placeOnce = (saved: BlockLayoutItem): BlockLayoutItem => {
  const def = DEFAULT_BLOCKS.find(d => d.id === saved.id);
  if (!def?.placement || saved.placement === def.placement) return saved;
  return { ...saved, zone: def.zone, order: def.order - 0.5, placement: def.placement };
};

/** Gives each tab's panels whole-number positions, which CSS `order` requires. */
const numberBlocks = (blocks: BlockLayoutItem[]): BlockLayoutItem[] => {
  const sorted = [...blocks].sort((a, b) => a.order - b.order);
  return blocks.map(block => ({
    ...block,
    order: sorted.filter(b => b.tab === block.tab).indexOf(block),
  }));
};

const ZONES: { zone: BlockZone; label: string; className: string }[] = [
  { zone: 'top', label: 'Top strip', className: 'zone-top' },
  { zone: 'main', label: 'Main column', className: 'zone-main' },
  { zone: 'side', label: 'Side column', className: 'zone-side' },
  { zone: 'wide', label: 'Full width', className: 'zone-wide' },
  { zone: 'lower', label: 'Lower pair', className: 'zone-lower' },
];

const MOBILE_LABELS = { morning: 'Morning', backtesting: 'Backtest', live: 'Live', notes: 'Notes', journal: 'Journal', review: 'Review', account: 'Account' };

// Phones show one group of panels at a time, because all of them make a very long page
const PHONE_GROUPS = [
  { id: 'trades', label: 'Trades', blocks: ['systems-sidebar', 'trade-log'] },
  { id: 'results', label: 'Results', blocks: ['streak', 'metrics', 'system-details', 'pie', 'equity-overlay', 'cumulative-progression', 'what-if'] },
  { id: 'timing', label: 'Timing', blocks: ['trade-maturation', 'session-pace', 'hourly-heatmap', 'operational-edges', 'monthly-calendar'] },
];

// The live page is shown in parts on every screen. PCs and tablets can also show everything at once.
const LIVE_VIEWS = [
  { id: 'trade', label: 'Trade', blocks: ['live-chart', 'active-positions'] },
  { id: 'history', label: 'History', blocks: ['journal-live-journal', 'fwd-journal'] },
  { id: 'results', label: 'Results', blocks: ['live-equity-curve', 'live-against-test', 'live-breakdown', 'live-what-if', 'live-streak', 'live-system-details', 'live-metrics', 'live-pie'] },
  { id: 'timing', label: 'Timing', blocks: ['live-heatmap', 'live-calendar', 'monthly-calendar-live'] },
  { id: 'all', label: 'Everything', blocks: [] },
];
const LIVE_VIEW_KEY = 'live_view';
const loadLiveView = () => LIVE_VIEWS.find(v => v.id === localStorage.getItem(LIVE_VIEW_KEY))?.id ?? 'trade';

// Tablets and PCs open the results on a short overview. The other views show one group each, or everything.
const RESULT_VIEWS = [
  { id: 'overview', label: 'Overview' },
  { id: 'trades', label: 'Trades' },
  { id: 'results', label: 'Details' },
  { id: 'timing', label: 'Timing' },
  { id: 'all', label: 'Everything' },
];
const RESULT_VIEW_KEY = 'backtest_result_view';
const OVERVIEW_BLOCKS = ['system-details', 'cumulative-progression'];
// The views are for the system picked here, so these stay in all of them
const ALWAYS_SHOWN_BLOCKS = ['workspace-header', 'backtest-selector', 'systems-sidebar'];

const loadResultView = () => {
  const saved = localStorage.getItem(RESULT_VIEW_KEY);
  return RESULT_VIEWS.some(v => v.id === saved) ? saved! : 'overview';
};

const SETTINGS_GROUPS = [
  { id: 'look', label: 'Look' }, { id: 'charts', label: 'Charts' }, { id: 'trading', label: 'Trading' }, { id: 'broker', label: 'Broker' }, { id: 'data', label: 'Data' },
];

const NO_TRADES: BacktestTrade[] = [];

const COMPARISON_BLOCKS = ['comp-ledger', 'comp-matrix', 'comp-equity', 'comp-mc-ruin', 'comp-mc-paths'];

// These panels are edited by hand, so they must show each keystroke at once.
// The rest are analytics and may lag a moment behind while the user types.
const BacktestWhatIf: React.FC<{ trades: BacktestTrade[] }> = ({ trades }) => {
  const asLive = useMemo(() => trades.map(t => asLiveTrade(t)), [trades]);
  return <WhatIf trades={asLive} isOldestFirst />;
};

const EDITABLE_LIVE_BLOCKS = ['journal-live-journal', 'active-positions', 'fwd-journal'];

// The highlight colour of buttons, tabs and gauges. Wins and losses have their own colours.
const ACCENTS = [
  { name: 'Ice', color: '#5cc3ff' },
  { name: 'Violet', color: '#a78bfa' },
  { name: 'Gold', color: '#e9bd5b' },
];

// User-entered data kept only in localStorage, copied as-is into JSON backups
const BACKUP_LOCAL_DATA_KEYS = [
  'live_daily_balances',
  'live_daily_drawdowns',
  'live_daily_drawdown_limits',
  'live_yellow_limit',
  'live_red_limit',
  'live_risk_per_trade',
  GUARDS_KEY,
  'account_balance',
  'predefined_custom_tags',
  'app_block_layouts',
  'replay_indicators',
  'replay_indicators_2',
  'replay_indicators_3',
  'replay_indicators_4',
  'live_indicators_2',
  'live_indicators_3',
  'live_indicators_4',
  'chart_compare',
  'replay_own_indicators',
  'replay_favourites',
  'replay_exit_plans',
  'strategy_tests',
  'strategy_examples',
  'live_chart',
  'chart_look',
  'saved_charts',
  'drawing_prefs',
  'price_alerts',
  'drawing_styles',
  REVIEWS_KEY,
  QUESTIONS_KEY,
  FOCUS_SETTING,
  MORNING_SETTING
];

// The sample systems use fixed losses, which older saves may not have. Sample trades have no prices,
// so trades with an entry price are the user's own and keep their result.
const SAMPLE_LOSS_R: Record<string, number> = {
  'London Alpha Breakout Pro': -1.0,
  'H4 Trend Breakout System': -1.0,
  'M15 Double Bottom Reversal': -0.9,
  'NY Liquid Order Flow Sweep': -0.9,
};

/** Reads saved systems before the first render, so the dashboard is only drawn once. */
const loadSystems = (): TradingSystem[] => {
  const stored = checkSystems(readData('trading_systems_data'));
  // Samples are only for an empty store: saved systems are kept even when they have no backtests yet
  if (stored.length === 0) return INITIAL_SYSTEMS;
  try {
    return stored.map(system => {
      const lossR = SAMPLE_LOSS_R[system.name];
      if (lossR === undefined) return system;
      return {
        ...system,
        backtests: (system.backtests || []).map(trade => trade.outcome === 'loss' && !trade.entryPrice ? { ...trade, rMultiple: lossR } : trade)
      };
    });
  } catch (e) {
    console.error("Hydration failed, seeding defaults...", e);
    return INITIAL_SYSTEMS;
  }
};

export default function App() {
  const { quickTags, addQuickTag, removeQuickTag, resetToDefault } = useQuickTags();
  const hasAccountRef = useRef(false);
  const [backtestSubTab, setBacktestSubTab] = useState<'individual' | 'comparison' | 'replay' | 'strategy'>('individual');
  
  // App state
  const [systems, setSystems] = useState<TradingSystem[]>(loadSystems);
  const [selectedSystemId, setSelectedSystemId] = useState<string>(() => systems[0].id);
  const [liveTrades, setLiveTrades] = useState<LiveTrade[]>(() => checkLiveTrades(readData('live_trades_data')));
  const [hasMorning, setHasMorning] = useState(readMorningSwitch);
  const [activeTab, setActiveTab] = useState<'morning' | 'backtesting' | 'live' | 'notes' | 'journal' | 'review' | 'account'>(() =>
    opensFirst(liveTrades.length > 0 || (localStorage.getItem('price_alerts') ?? '[]') !== '[]' || Object.keys(readFocus()).length > 0) ? 'morning' : 'backtesting');
  useEffect(() => { if (activeTab === 'morning') rememberSeen(); }, [activeTab]);
  const switchMorning = (isOn: boolean) => {
    setHasMorning(isOn);
    saveMorningSwitch(isOn);
    if (!isOn) setActiveTab(tab => (tab === 'morning' ? 'live' : tab));
  };
  
  // Modals / Editors state
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportSidebarModal, setShowImportSidebarModal] = useState(false);
  const [isSystemsMinimized, setIsSystemsMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isSystemsMinimized') === 'true';
    } catch {
      return false;
    }
  });

  // Modular block state parameters
  const [startingBalance, setStartingBalance] = useState<number | ''>(10000);
  const [riskPct, setRiskPct] = useState<number | ''>(1.0);
  const [riskType, setRiskType] = useState<'compounding' | 'fixed'>('compounding');
  const [metricType, setMetricType] = useState<'balance' | 'rMultiple'>('balance');
  const [isParamsMinimized, setIsParamsMinimized] = useState<boolean>(false);
  const [isEquityMinimized, setIsEquityMinimized] = useState<boolean>(false);
  
  const [isSessionPaceMinimized, setIsSessionPaceMinimized] = useState<boolean>(false);
  const [isMaturationMinimized, setIsMaturationMinimized] = useState<boolean>(false);
  const [isHeatmapMinimized, setIsHeatmapMinimized] = useState<boolean>(false);
  const [isEdgesMinimized, setIsEdgesMinimized] = useState<boolean>(false);

  // Systems Comparison Shared & Collapsible States
  const [selectedSystemIds, setSelectedSystemIds] = useState<string[]>([]);
  const [mcStartingBalance, setMcStartingBalance] = useState<number | ''>(10000);
  const [mcRiskPct, setMcRiskPct] = useState<number | ''>(1.0);
  const [mcTradesCount, setMcTradesCount] = useState<number>(100);
  const [mcTargetGrowth, setMcTargetGrowth] = useState<number | ''>(20.0);
  const [mcRuinPct, setMcRuinPct] = useState<number | ''>(15.0);
  const [mcRiskType, setMcRiskType] = useState<'fixed' | 'compounding'>('compounding');
  const [mcTrigger, setMcTrigger] = useState<number>(0);

  const [isCompLedgerMinimized, setIsCompLedgerMinimized] = useState<boolean>(false);
  const [isCompMatrixMinimized, setIsCompMatrixMinimized] = useState<boolean>(false);
  const [isCompEquityMinimized, setIsCompEquityMinimized] = useState<boolean>(false);
  const [isCompMCRuinMinimized, setIsCompMCRuinMinimized] = useState<boolean>(false);
  const [isCompMCPathsMinimized, setIsCompMCPathsMinimized] = useState<boolean>(false);

  // Shared performance filters states
  const [selectedSession, setSelectedSession] = useState<string>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [timezoneMode, setTimezoneMode] = useState<'UTC' | 'Local'>('UTC');

  // Shared live performance filters states
  const [selectedLiveSession, setSelectedLiveSession] = useState<string>('all');
  const [selectedLiveTags, setSelectedLiveTags] = useState<string[]>([]);
  const [liveTimezoneMode, setLiveTimezoneMode] = useState<'UTC' | 'Local'>('UTC');

  useEffect(() => {
    try {
      localStorage.setItem('isSystemsMinimized', String(isSystemsMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isSystemsMinimized]);

  // Block layouts customizing states
  const [blockConfigs, setBlockConfigs] = useState<BlockLayoutItem[]>(() => {
    try {
      const saved = localStorage.getItem('app_block_layouts');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed) && parsed.length > 0) {
          // Merge saved with DEFAULT_BLOCKS to support seamless upgrades
          // Remove legacy blocks if they exist to prevent confusion
          let merged = parsed.filter((p: any) => typeof p?.id === 'string' && p.id !== 'equity' && p.id !== 'heatmap' && p.id !== 'live-summary-cards' && p.id !== 'live-equity');
          let updated = parsed.length !== merged.length;

          // Force update metrics name if it is legacy "System Details"
          merged = merged.map(upgradeBlock).map((p: any) => {
            if (p.id === 'metrics' && p.name === 'System Details') {
              p.name = 'Filters';
              updated = true;
            }
            return p;
          });
          
          DEFAULT_BLOCKS.forEach(def => {
            if (!merged.some((p: any) => p.id === def.id)) {
              // Goes just before the panel that now follows it, wherever the user has put that one
              const next = DEFAULT_BLOCKS.filter(d => d.tab === def.tab && d.zone === def.zone && d.order > def.order)
                .map(d => merged.find((p: any) => p.id === d.id)).find(Boolean);
              merged.push({ ...def, zone: next?.zone ?? def.zone, order: (next?.order ?? def.order) - 0.5, placement: undefined });
              updated = true;
            }
          });
          // Names come from this version of the app, not from the saved layout
          merged = numberBlocks(merged.map(placeOnce)).map(b => ({ ...b, name: DEFAULT_BLOCKS.find(d => d.id === b.id)?.name ?? b.name }));
          if (updated) {
            localStorage.setItem('app_block_layouts', JSON.stringify(merged));
          }
          return merged;
        }
      }
    } catch (e) {
      console.error(e);
    }
    return numberBlocks(DEFAULT_BLOCKS);
  });

  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const isPhone = useMediaQuery('(max-width: 639px)');
  const [phoneGroup, setPhoneGroup] = useState(PHONE_GROUPS[0].id);
  const [resultView, setResultView] = useState(loadResultView);
  const [savedLiveView, setSavedLiveView] = useState(loadLiveView);
  const liveView = isPhone && savedLiveView === 'all' ? 'trade' : savedLiveView;
  const setLiveView = (id: string) => {
    setSavedLiveView(id);
    saveSetting(LIVE_VIEW_KEY, id);
  };
  const [showNewTrade, setShowNewTrade] = useState(false);

  // A price alert opens its market on the live chart
  useEffect(() => {
    const show = (marketId: string) => {
      rememberMarket(marketId);
      setLiveView('trade');
      setActiveTab('live');
      setTimeout(() => document.getElementById('block-live-chart')?.scrollIntoView({ block: 'start' }), 100);
    };
    const first = takeStartMarket();
    if (first) show(first);
    return onOpenMarket(show);
  }, []);
  const [chartPair, setChartPair] = useState<string>();
  const tradesBefore = useRef(0);
  const openNewTrade = () => {
    tradesBefore.current = liveTrades.length;
    setShowNewTrade(true);
  };
  const [showBrokerImport, setShowBrokerImport] = useState<false | 'import' | 'trade'>(false);
  // Only the grip starts a drag, so text inside panels can still be selected
  const [grabbedBlockId, setGrabbedBlockId] = useState<string | null>(null);

  const [showLayoutModal, setShowLayoutModal] = useState(false);
  const [showChartLook, setShowChartLook] = useState(false);
  const welcome = useWelcome(systems, liveTrades, (next, selectId) => {
    setSystems(next);
    setSelectedSystemId(id => selectId ?? (next.some(s => s.id === id) ? id : next[0].id));
    setSelectedSystemIds(ids => ids.filter(id => next.some(s => s.id === id)));
  });

  const [layoutMode, setLayoutMode] = useState<'backtesting' | 'live'>('backtesting');
  const [draggedMainId, setDraggedMainId] = useState<string | null>(null);
  const [draggedModalId, setDraggedModalId] = useState<string | null>(null);
  const [dragOverMainId, setDragOverMainId] = useState<string | null>(null);
  const [dragOverModalId, setDragOverModalId] = useState<string | null>(null);

  const [draggedSystemId, setDraggedSystemId] = useState<string | null>(null);
  const [dragOverSystemId, setDragOverSystemId] = useState<string | null>(null);

  const reorderSystems = (draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    setSystems(prev => {
      const fromIndex = prev.findIndex(s => s.id === draggedId);
      const toIndex = prev.findIndex(s => s.id === targetId);
      if (fromIndex === -1 || toIndex === -1) return prev;
      const updated = [...prev];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      return updated;
    });
  };

  useEffect(() => {
    saveSetting('app_block_layouts', JSON.stringify(blockConfigs));
  }, [blockConfigs]);

  const updateBlockConfig = (id: string, updates: Partial<BlockLayoutItem>) => {
    setBlockConfigs(prev => prev.map(block => {
      if (block.id === id) {
        return { ...block, ...updates };
      }
      return block;
    }));
  };

  const reorderBlocks = useCallback((draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    setBlockConfigs(prev => {
      const draggedBlock = prev.find(b => b.id === draggedId);
      const targetBlock = prev.find(b => b.id === targetId);
      if (!draggedBlock || !targetBlock || draggedBlock.tab !== targetBlock.tab) return prev;

      const tabName = draggedBlock.tab;
      const blocksOfTab = prev.filter(b => b.tab === tabName);
      const sorted = [...blocksOfTab].sort((a, b) => a.order - b.order);

      const draggedIdx = sorted.findIndex(b => b.id === draggedId);
      const targetIdx = sorted.findIndex(b => b.id === targetId);
      if (draggedIdx === -1 || targetIdx === -1) return prev;

      const newSorted = [...sorted];
      const [removed] = newSorted.splice(draggedIdx, 1);
      newSorted.splice(targetIdx, 0, removed);

      const updatedTabBlocks = newSorted.map((b, idx) => ({
        ...b,
        order: idx
      }));

      const finalBlocks = prev.map(block => {
        const matchingSorted = updatedTabBlocks.find(s => s.id === block.id);
        if (matchingSorted) {
          return {
            ...block,
            order: matchingSorted.order,
            zone: block.id === draggedId ? targetBlock.zone : block.zone
          };
        }
        return block;
      });

      return finalBlocks;
    });
  }, []);

  const moveBlock = (id: string, direction: 'up' | 'down') => {
    const targetBlock = blockConfigs.find(x => x.id === id);
    if (!targetBlock) return;
    const tabName = targetBlock.tab;
    const blocksOfTab = blockConfigs.filter(b => b.tab === tabName);
    const sorted = [...blocksOfTab].sort((a, b) => a.order - b.order);
    const index = sorted.findIndex(b => b.id === id);
    if (index === -1) return;

    if (direction === 'up' && index > 0) {
      const other = sorted[index - 1];
      const tempOrder = other.order;
      other.order = sorted[index].order;
      sorted[index].order = tempOrder;
    } else if (direction === 'down' && index < sorted.length - 1) {
      const other = sorted[index + 1];
      const tempOrder = other.order;
      other.order = sorted[index].order;
      sorted[index].order = tempOrder;
    }

    // Now rebuild order values to avoid collisions
    const updatedBlocks = blockConfigs.map(block => {
      const matchingSorted = sorted.find(s => s.id === block.id);
      if (matchingSorted) {
        return { ...block, order: sorted.indexOf(matchingSorted) };
      }
      return block;
    });

    setBlockConfigs(updatedBlocks);
  };

  const resetBlockConfigs = () => {
    setBlockConfigs(numberBlocks(DEFAULT_BLOCKS));
  };

  const getBlockStyle = (block: BlockLayoutItem): React.CSSProperties => ({
    order: block.order,
    borderColor: block.color && block.color !== NEUTRAL_OUTLINE ? block.color : undefined,
    boxShadow: block.neon && block.color ? `0 0 10px ${block.color}40, inset 0 0 3px ${block.color}15` : undefined,
  });


  // Sandbox-secure non-blocking UI states (replaces alert and window.confirm)
  const [deletingSystemId, setDeletingSystemId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Settings State matching requirements: language, theme (day/night), win/loss colors
  const [theme, setTheme] = useState<'dark' | 'light'>(() => localStorage.getItem('setting_theme') === 'light' ? 'light' : 'dark');
  const lang = useLanguage();
  const [winColor, setWinColor] = useState<string>(() => localStorage.getItem('setting_winColor') || '#10b981');
  const [lossColor, setLossColor] = useState<string>(() => localStorage.getItem('setting_lossColor') || '#f43f5e');
  const [accentColor, setAccentColor] = useState<string>(() => localStorage.getItem('setting_accentColor') || ACCENTS[0].color);
  const [yellowLimit, setYellowLimit] = useState<number | ''>(() => readNumber('live_yellow_limit', 2.0));
  const [redLimit, setRedLimit] = useState<number | ''>(() => readNumber('live_red_limit', 5.0));
  const [riskPerTrade, setRiskPerTrade] = useState<number | ''>(() => readNumber('live_risk_per_trade', 1.0));
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Save state changes automatically
  useEffect(() => {
    if (systems.length > 0) {
      saveData('trading_systems_data', systems);
    }
  }, [systems]);

  useEffect(() => {
    saveData('live_trades_data', liveTrades);
  }, [liveTrades]);

  // The same app can be open in another tab
  useEffect(() => {
    const join = <T,>(before: T, after: T) => (current: T) => mergeChanges(before, current, after);
    const stops = [
      onOtherTab<TradingSystem[]>('trading_systems_data', (before, after) => setSystems(join(before, after))),
      onOtherTab<LiveTrade[]>('live_trades_data', (before, after) => setLiveTrades(join(before, after))),
    ];
    return () => stops.forEach(stop => stop());
  }, []);

  useEffect(() => {
    const timer = setTimeout(downloadTabs, 2500);
    return () => clearTimeout(timer);
  }, []);

  // Sync settings of win/loss colors dynamically to root style + LocalStorage
  useEffect(() => {
    document.documentElement.style.setProperty('--win-color', winColor);
    saveSetting('setting_winColor', winColor);
  }, [winColor]);

  useEffect(() => {
    document.documentElement.style.setProperty('--loss-color', lossColor);
    saveSetting('setting_lossColor', lossColor);
  }, [lossColor]);

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accentColor);
    saveSetting('setting_accentColor', accentColor);
  }, [accentColor]);

  useEffect(() => {
    saveSetting('setting_theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#ffffff' : '#0a0d13'); // the bar above the page on phones
  }, [theme]);

  useEffect(() => {
    if (yellowLimit !== '' && !isNaN(yellowLimit)) {
      saveSetting('live_yellow_limit', yellowLimit.toString());
    }
  }, [yellowLimit]);

  useEffect(() => {
    if (redLimit !== '' && !isNaN(redLimit)) {
      saveSetting('live_red_limit', redLimit.toString());
    }
  }, [redLimit]);

  useEffect(() => {
    if (riskPerTrade !== '' && !isNaN(riskPerTrade)) {
      saveSetting('live_risk_per_trade', riskPerTrade.toString());
    }
  }, [riskPerTrade]);

  useEffect(() => {
    if (systems.length > 0 && selectedSystemIds.length === 0) {
      const ids: string[] = [];
      if (systems[0]) ids.push(systems[0].id);
      if (systems[1] && systems[1].id !== systems[0]?.id) ids.push(systems[1].id);
      setSelectedSystemIds(ids);
    }
  }, [systems, selectedSystemIds]);

  // Find active active system
  const activeSystem = systems.find(s => s.id === selectedSystemId) || systems[0];

  // Export Data as JSON Backup
  const exportToJSON = () => {
    const journals = readData<Record<string, JournalEntry>>('trading_journals_data') ?? {};

    const localData: Record<string, string> = {};
    BACKUP_LOCAL_DATA_KEYS.forEach(key => {
      const value = localStorage.getItem(key);
      if (value !== null) localData[key] = value;
    });

    const exportData = {
      version: "1.0.0",
      exportDate: new Date().toISOString(),
      systems,
      liveTrades,
      journals,
      settings: {
        theme,
        lang,
        winColor,
        lossColor,
        accentColor
      },
      localData
    };

    const jsonString = JSON.stringify(exportData, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `trading_vault_backup_${new Date().toISOString().split('T')[0]}.json`);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Restore entire raw JSON database backup
  const importJSON = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target?.result as string);
        const restored = {
          systems: checkSystems(data.systems),
          liveTrades: checkLiveTrades(data.liveTrades),
          journals: checkJournals(data.journals),
        };
        if (restored.systems.length === 0 && !Array.isArray(data.liveTrades) && Object.keys(restored.journals).length === 0) {
          alert(tr("This is not a backup of this app, so nothing was changed."));
          return;
        }
        if (restored.systems.length > 0) {
          setSystems(restored.systems);
          saveData('trading_systems_data', restored.systems);
        }
        if (Array.isArray(data.liveTrades)) {
          setLiveTrades(restored.liveTrades);
          saveData('live_trades_data', restored.liveTrades);
        }
        if (data.journals) {
          saveData('trading_journals_data', restored.journals);
        }
        if (data.settings) {
          (['theme', 'lang', 'winColor', 'lossColor', 'accentColor'] as const).forEach(name => {
            const value = data.settings[name];
            if (typeof value === 'string') saveSetting(`setting_${name}`, value);
          });
        }
        // Backups made before this section existed leave these values untouched
        if (data.localData) {
          BACKUP_LOCAL_DATA_KEYS.forEach(key => {
            const value = data.localData[key];
            if (typeof value === 'string') saveSetting(key, value);
          });
        }
      } catch (err) {
        alert(tr("Failed to restore backup: Invalid JSON backup file."));
        return;
      }
      saveSetting(WELCOME_KEY, 'import');
      if (await flush()) {
        alert(tr("Backup restored successfully!"));
        window.location.reload();
      } else {
        alert(tr("The backup is open in this tab, but it could not be saved to this browser. Keep the backup file."));
      }
    };
    reader.readAsText(file);
  };

  // Export Data as Unified CSV
  const exportToCSV = () => {
    const headers = [
      'Type',
      'Trading System',
      'Trade Number',
      'Pair',
      'Direction',
      'Outcome Status',
      'R Multiple',
      'Entry Price',
      'Stop Loss',
      'Exit Price',
      'Date',
      'Time',
      'Notes'
    ];

    const rows: string[][] = [];

    // Live trades
    liveTrades.forEach(trade => {
      const systemName = systems.find(s => s.id === trade.systemId)?.name || 'Unknown System';
      rows.push([
        'Live',
        systemName,
        trade.tradeNumber.toString(),
        trade.pair || '',
        trade.direction || '',
        trade.status || '',
        trade.rMultiple !== undefined ? trade.rMultiple.toString() : '',
        trade.entryPrice ? trade.entryPrice.toString() : '',
        trade.stopLoss ? trade.stopLoss.toString() : '',
        trade.exitPrice ? trade.exitPrice.toString() : '',
        trade.date || '',
        trade.time || '',
        trade.notes || ''
      ]);
    });

    // Backtest trades
    systems.forEach(system => {
      (system.backtests || []).forEach(trade => {
        rows.push([
          'Backtest',
          system.name,
          trade.tradeNumber.toString(),
          trade.pair || '',
          trade.direction || '',
          trade.outcome || '',
          trade.rMultiple !== undefined && trade.rMultiple !== '' ? trade.rMultiple.toString() : '',
          trade.entryPrice !== undefined && trade.entryPrice !== '' ? trade.entryPrice.toString() : '',
          trade.stopLoss !== undefined && trade.stopLoss !== '' ? trade.stopLoss.toString() : '',
          trade.exitPrice !== undefined && trade.exitPrice !== '' ? trade.exitPrice.toString() : '',
          trade.date || '',
          trade.time || '',
          trade.notes || ''
        ]);
      });
    });

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(val => {
        if (/[",\n\r]/.test(val)) {
          return `"${val.replace(/"/g, '""')}"`;
        }
        return val;
      }).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `trading_history_export_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // System actions
  const handleAddSystem = (newSystem: TradingSystem) => {
    const updated = [...systems, newSystem];
    setSystems(updated);
    setSelectedSystemId(newSystem.id);
    setShowAddModal(false);
    setShowImportSidebarModal(false);
  };

  const handleRemoveSystem = (id: string) => {
    if (systems.length <= 1) {
      setErrorMessage("At least one trading system is required to maintain application state.");
      setTimeout(() => setErrorMessage(null), 5000);
      return;
    }
    const remaining = systems.filter(s => s.id !== id);
    setSystems(remaining);
    setSelectedSystemIds(ids => ids.filter(selected => selected !== id)); // or it keeps one of the four places in Compare
    setSelectedSystemId(remaining[0] ? remaining[0].id : '');
    setDeletingSystemId(null);
  };

  const handleUpdateBacktests = (updatedTrades: BacktestTrade[]) => {
    if (!activeSystem) return;
    const updated = systems.map(s => {
      if (s.id === activeSystem.id) {
        return { ...s, backtests: updatedTrades };
      }
      return s;
    });
    setSystems(updated);
  };

  const handleLogReplayTrade = useCallback((systemId: string, trade: BacktestTrade) => {
    setSystems(prev => prev.map(s => s.id === systemId
      ? { ...s, backtests: [...(s.backtests ?? []), { ...trade, tradeNumber: (s.backtests?.length ?? 0) + 1 }] }
      : s));
    if (!trade.closedBy) return;
    showToast({
      id: `trade-${trade.id}`, title: `${trade.pair} hit your ${levelName(trade.closedBy, Number(trade.rMultiple))}`, text: `Closed at ${trade.exitPrice}, ${signedR(Number(trade.rMultiple))}. Add a note about this trade.`,
      button: 'Add note', onPress: () => showNote(trade.id),
    });
  }, []);

  const handleUpdateReplayTrade = useCallback((systemId: string, tradeId: string, change: (trade: BacktestTrade) => BacktestTrade) => {
    setSystems(prev => prev.map(s => s.id === systemId ? { ...s, backtests: s.backtests.map(t => t.id === tradeId ? change(t) : t) } : s));
  }, []);

  const handleRemoveReplayTrade = useCallback((systemId: string, tradeId: string) => {
    setSystems(prev => prev.map(s => s.id === systemId
      ? { ...s, backtests: s.backtests.filter(t => t.id !== tradeId).map((t, i) => ({ ...t, tradeNumber: i + 1 })) }
      : s));
  }, []);

  const liveTradesRef = useRef(liveTrades);
  liveTradesRef.current = liveTrades;
  const [hasBrokers, setHasBrokers] = useState(readBrokerSwitch);
  const switchBrokers = (isOn: boolean) => {
    setHasBrokers(isOn);
    saveBrokerSwitch(isOn);
  };
  const today = useLossLimit(liveTrades, redLimit, riskPerTrade);
  const guards = useRiskGuards(liveTrades, systems, today, Number(riskPerTrade) || 1);
  const [guardTab, setGuardTab] = useState<GuardTab | null>(null);
  const openCount = liveTrades.filter(t => t.status === 'active').length;
  const trading = useBrokerTrading(liveTrades, setLiveTrades, hasBrokers, guards.lock?.reason ?? null, ({ trade, account, riskPercent, equity }) =>
    guards.check({ systemId: trade.systemId, to: account, riskPercent, equity, accountId: trade.propAccount ?? null })?.reason ?? null);
  useHurryNotice(liveTrades);
  const [importedNote, setImportedNote] = useState<string | null>(null);
  useEffect(() => {
    if (!importedNote) return;
    const timer = setTimeout(() => setImportedNote(null), 8000);
    return () => clearTimeout(timer);
  }, [importedNote]);
  const tellImported = (count: number, source: string) => setImportedNote(`${count} ${count === 1 ? 'trade' : 'trades'} imported from ${source}.`);
  const brokerSync = useBrokerSync({ liveTrades, onChange: setLiveTrades, systems, isOn: hasBrokers, tradeKeys: trading.keys, onImported: tellImported });
  // The account page is there while a broker is connected
  const hasAccount = hasBrokers && Object.keys(brokerSync.keys).length > 0;
  hasAccountRef.current = hasAccount;
  useEffect(() => { if (!hasAccount) setActiveTab(tab => (tab === 'account' ? 'live' : tab)); }, [hasAccount]);

  const [takesSnapshots, setTakesSnapshots] = useState(readSnapshotSwitch);
  const switchSnapshots = (isOn: boolean) => {
    setTakesSnapshots(isOn);
    saveSnapshotSwitch(isOn);
  };
  const snapshots = useSnapshots(liveTrades, setLiveTrades, takesSnapshots);

  // Live trades actions
  const guardsRef = useRef(guards);
  guardsRef.current = guards;
  const handleAddLiveTrade = useCallback((newTrade: LiveTrade) => {
    setLiveTrades(prev => [guardsRef.current.stamp(newTrade), ...prev]);
  }, []);

  const closeOrders = useCloseOrders(hasBrokers ? trading : null, liveTrades, handleAddLiveTrade);

  const handleUpdateLiveTrade = useCallback((updatedTrade: LiveTrade) => {
    setLiveTrades(prev => {
      const current = prev.find(lt => lt.id === updatedTrade.id);
      return current ? replaceTrade(prev, keepSnapshots(keepExit(updatedTrade, current), current)) : prev;
    });
  }, []);

  const handleDeleteLiveTrade = useCallback((tradeId: string) => {
    rememberDeleted(liveTradesRef.current.filter(t => t.id === tradeId));
    setLiveTrades(prev => prev.filter(t => t.id !== tradeId));
  }, []);

  const tellTradeClosed = useCallback((notice: ExitNotice) => {
    const toast = {
      ...notice, button: 'Add note',
      onPress: () => {
        setShowNewTrade(false);
        setLiveView('trade');
        setActiveTab('live');
        showNote(notice.tradeId);
      },
    };
    showToast(toast);
    if (document.visibilityState !== 'visible' || !document.hasFocus()) notifySystem(toast);
  }, []);
  useTradeExits(liveTrades, setLiveTrades, tellTradeClosed);

  const finishNote = (id: string, change: (trade: LiveTrade) => LiveTrade) => {
    setLiveTrades(prev => prev.map(t => t.id === id ? keepSnapshots(change(t), t) : t));
    closeToast(`trade-${id}`);
  };
  const renderNotesNeeded = () => (
    <NotesNeeded
      trades={liveNotesNeeded(liveTrades)}
      onSave={(id, note) => finishNote(id, t => ({ ...t, notes: addNote(t.notes, note), needsNote: undefined }))}
      onSkip={id => finishNote(id, t => ({ ...t, needsNote: undefined }))}
      onReopen={id => finishNote(id, reopen)}
    />
  );
  const clearLiveTrades = () => {
    rememberDeleted(liveTrades.filter(t => !isOpenAtBroker(t)));
    setLiveTrades(prev => prev.filter(isOpenAtBroker));
    liveTrades.forEach(t => closeToast(`trade-${t.id}`));
  };

  const handleUpdateSystemRules = useCallback((systemId: string, rules: string[]) => {
    setSystems(prev => prev.map(s => s.id === systemId ? { ...s, rules } : s));
  }, []);

  const openBrokerImport = useCallback(() => setShowBrokerImport('import'), []);
  const openBrokerTrading = useCallback(() => setShowBrokerImport('trade'), []);

  // Charts and statistics follow the trades a moment later, so typing stays responsive
  const deferredLiveTrades = useDeferredValue(liveTrades);
  const deferredSystems = useDeferredValue(systems);
  // More than the samples that everyone starts with
  const hasOwnTrades = liveTrades.length > 0 || hasJournal() || welcome.ownSystems.some(s => s.backtests?.length > 0);

  // The Live page can show one system's trades
  const liveSystem = useLiveSystem(systems);
  const shownLiveTrades = useMemo(() => tradesOfSystem(liveTrades, liveSystem.view, systems), [liveTrades, liveSystem.view, systems]);
  const deferredShownLiveTrades = useDeferredValue(shownLiveTrades);

  const openNewTradeRef = useRef(openNewTrade);
  openNewTradeRef.current = openNewTrade;

  const hasMorningRef = useRef(hasMorning);
  hasMorningRef.current = hasMorning;

  // Shortcuts: 1-5 switch section, 0 opens the morning page, N logs a live trade
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isTyping = target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (isTyping || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('#application-container .fixed.inset-0')) return;
      const tab = e.key === '0' ? (hasMorningRef.current ? 'morning' as const : undefined) : (['backtesting', 'live', 'notes', 'journal', 'review', ...(hasAccountRef.current ? ['account' as const] : [])] as const)[Number(e.key) - 1];
      if (tab) {
        setActiveTab(tab);
        window.scrollTo(0, 0);
      }
      else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openNewTradeRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const renderBlockContent = (blockId: string) => {
    // 1. systems-sidebar
    if (blockId === 'systems-sidebar') {
      return (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4 text-left w-full h-full">
          <div className="flex flex-wrap gap-y-2 justify-between items-center pb-3 border-b border-zinc-805">
            <div 
              className="flex items-center gap-1.5 text-zinc-200 cursor-pointer select-none group/title"
              onClick={() => setIsSystemsMinimized(!isSystemsMinimized)}
            >
              <button
                type="button"
                className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
                title={isSystemsMinimized ? "Expand Trading Systems" : "Minimize Trading Systems"}
              >
                <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isSystemsMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
              </button>
              <BookOpen className="w-4 h-4 text-zinc-400 group-hover/title:text-emerald-400 transition-colors" />
              <span className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-400 group-hover/title:text-zinc-200 transition-colors">Trading systems</span>
            </div>
            
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => setShowAddModal(true)}
                className="flex items-center gap-1 bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 font-mono text-[10px] sm:text-[11px] tracking-wide px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg transition-all cursor-pointer"
                title="Add a trading system"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New system</span>
              </button>

              <button
                onClick={() => setShowImportSidebarModal(true)}
                className="flex items-center gap-1 bg-purple-950/40 hover:bg-purple-900 border border-purple-850 hover:border-purple-700 text-purple-300 font-mono text-[10px] sm:text-[11px] tracking-wide px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg transition-all cursor-pointer"
                title="Import or Export spreadsheets and backups"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-purple-400" />
                <span>Import/Export</span>
              </button>
            </div>
          </div>

          {!isSystemsMinimized ? (
            <>
              {errorMessage && (
                <div className="p-3 bg-rose-955 border border-rose-900/60 text-rose-400 rounded-xl text-xs font-mono">
                  {errorMessage}
                </div>
              )}

              {systems.length === 0 ? (
                <div className="py-8 text-center text-zinc-500 font-sans text-xs">
                  No systems available. Create one to get started.
                </div>
              ) : (
                <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                  {systems.map((system) => {
                    const isSelected = system.id === selectedSystemId;
                    const backtestCount = system.backtests?.length || 0;
                    
                    return (
                      <div
                        key={system.id}
                        onClick={() => setSelectedSystemId(system.id)}
                        draggable={true}
                        onDragStart={(e) => {
                          setDraggedSystemId(system.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (draggedSystemId && draggedSystemId !== system.id) {
                            setDragOverSystemId(system.id);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverSystemId === system.id) {
                            setDragOverSystemId(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (draggedSystemId && draggedSystemId !== system.id) {
                            reorderSystems(draggedSystemId, system.id);
                          }
                          setDraggedSystemId(null);
                          setDragOverSystemId(null);
                        }}
                        onDragEnd={() => {
                          setDraggedSystemId(null);
                          setDragOverSystemId(null);
                        }}
                        className={`group p-3 rounded-xl border transition-all cursor-grab active:cursor-grabbing flex justify-between items-center ${
                          isSelected
                            ? 'bg-zinc-800/80 border-zinc-600 shadow-sm'
                            : 'bg-zinc-950/30 border-zinc-850 hover:border-zinc-700'
                        } ${
                          draggedSystemId === system.id ? 'opacity-30 border-dashed border-emerald-500 bg-zinc-900/50' : ''
                        } ${
                          dragOverSystemId === system.id ? 'border-emerald-500 ring-2 ring-emerald-500 scale-[1.015] bg-zinc-900' : ''
                        }`}
                      >
                        <div className="space-y-1 pr-2 truncate text-left">
                          <h4 className={`text-xs font-bold font-mono tracking-tight group-hover:text-white ${
                            isSelected ? 'text-zinc-100' : 'text-zinc-400'
                          }`}>
                            {system.name}
                          </h4>
                          <p className="text-[11px] text-zinc-500 font-sans truncate">{hasSamples(system) && <SampleBadge />}{system.description}</p>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className={`text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                            isSelected ? 'bg-zinc-700 text-zinc-200' : 'bg-zinc-905 text-zinc-500'
                          }`}>
                            {backtestCount} Trades
                          </span>
                          
                          {deletingSystemId === system.id ? (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveSystem(system.id);
                              }}
                              className="text-[9px] font-mono font-black uppercase px-2 py-1 bg-rose-600 text-white rounded hover:bg-rose-500 transition-all cursor-pointer animate-pulse"
                            >
                              Sure?
                            </button>
                          ) : (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeletingSystemId(system.id);
                                setTimeout(() => setDeletingSystemId(curr => curr === system.id ? null : curr), 4000);
                              }}
                              aria-label={`Delete ${system.name}`}
                              className="text-zinc-650 hover:text-rose-400 p-1.5 rounded hover:bg-zinc-800/40 transition-all cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="p-3.5 bg-zinc-950/60 rounded-xl border border-zinc-800/80 space-y-2 mt-4 text-left">
                <span className="text-[9px] font-bold font-mono text-zinc-400 uppercase tracking-widest">Good to know</span>
                <p className="text-[11px] text-zinc-400 leading-relaxed font-sans">
                  Test at least 100 trades with the same rules before you trust the result.
                </p>
              </div>
            </>
          ) : (
            <div 
              className="py-2 text-center text-zinc-500 hover:text-zinc-350 transition-colors font-mono text-[10.5px] cursor-pointer"
              onClick={() => setIsSystemsMinimized(false)}
            >
              Show systems
            </div>
          )}
        </div>
      );
    }

    // 2. workspace-header
    if (blockId === 'workspace-header') {
      if (!activeSystem) return null;
      return (
        <div className="bg-zinc-900 border border-zinc-805 rounded-xl p-4 flex items-center justify-between gap-6 text-left">
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <h3 className="text-xs font-mono font-bold tracking-tight text-zinc-100 uppercase">
              {activeSystem.name}
            </h3>
            {hasSamples(activeSystem) && <SampleBadge />}
          </div>
          <span className="text-[10px] font-mono text-zinc-505">Added {dayOf(activeSystem.createdAt)}</span>
        </div>
      );
    }

    // 3. backtest-selector
    if (blockId === 'backtest-selector') {
      if (systems.length === 0) return null;
      const views = [
        { id: 'individual' as const, label: 'Results', icon: <BarChart2 className="w-4 h-4" /> },
        { id: 'comparison' as const, label: 'Compare', icon: <GitCompare className="w-4 h-4" /> },
        { id: 'replay' as const, label: 'Chart replay', icon: <Rewind className="w-4 h-4" /> },
        { id: 'strategy' as const, label: 'Strategy test', icon: <FlaskConical className="w-4 h-4" /> },
      ];
      return (
        <div className="replay-segment" role="group" aria-label="Backtesting view">
          {views.map(({ id, label, icon }) => (
            <button key={id} type="button" aria-pressed={backtestSubTab === id} onClick={() => setBacktestSubTab(id)}>
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
      );
    }

    const isComparisonBlock = ['comp-ledger', 'comp-matrix', 'comp-equity', 'comp-mc-ruin', 'comp-mc-paths'].includes(blockId);

    if (backtestSubTab === 'comparison') {
      if (!isComparisonBlock && blockId !== 'systems-sidebar' && blockId !== 'backtest-selector') {
        return null;
      }
    } else {
      if (isComparisonBlock) {
        return null;
      }
    }

    if (blockId === 'comp-ledger') {
      return (
        <SystemComparisonSelector
          systems={systems}
          selectedSystemIds={selectedSystemIds}
          setSelectedSystemIds={setSelectedSystemIds}
          isCollapsed={isCompLedgerMinimized}
          setIsCollapsed={setIsCompLedgerMinimized}
        />
      );
    }

    if (blockId === 'comp-matrix') {
      return (
        <SystemPerformanceMatrix
          systems={systems}
          selectedSystemIds={selectedSystemIds}
          isCollapsed={isCompMatrixMinimized}
          setIsCollapsed={setIsCompMatrixMinimized}
        />
      );
    }

    if (blockId === 'comp-equity') {
      return (
        <CumulativeEquityOverlay
          systems={systems}
          selectedSystemIds={selectedSystemIds}
          isCollapsed={isCompEquityMinimized}
          setIsCollapsed={setIsCompEquityMinimized}
        />
      );
    }

    if (blockId === 'comp-mc-ruin') {
      return (
        <MonteCarloRuinEngine
          systems={systems}
          selectedSystemIds={selectedSystemIds}
          mcStartingBalance={mcStartingBalance}
          setMcStartingBalance={setMcStartingBalance}
          mcRiskPct={mcRiskPct}
          setMcRiskPct={setMcRiskPct}
          mcTradesCount={mcTradesCount}
          setMcTradesCount={setMcTradesCount}
          mcTargetGrowth={mcTargetGrowth}
          setMcTargetGrowth={setMcTargetGrowth}
          mcRuinPct={mcRuinPct}
          setMcRuinPct={setMcRuinPct}
          mcRiskType={mcRiskType}
          setMcRiskType={setMcRiskType}
          mcTrigger={mcTrigger}
          setMcTrigger={setMcTrigger}
          isCollapsed={isCompMCRuinMinimized}
          setIsCollapsed={setIsCompMCRuinMinimized}
        />
      );
    }

    if (blockId === 'comp-mc-paths') {
      return (
        <MonteCarloPathsChart
          systems={systems}
          selectedSystemIds={selectedSystemIds}
          mcStartingBalance={mcStartingBalance}
          mcRiskPct={mcRiskPct}
          mcTradesCount={mcTradesCount}
          mcTargetGrowth={mcTargetGrowth}
          mcRuinPct={mcRuinPct}
          mcRiskType={mcRiskType}
          mcTrigger={mcTrigger}
          isCollapsed={isCompMCPathsMinimized}
          setIsCollapsed={setIsCompMCPathsMinimized}
        />
      );
    }

    if (!activeSystem) return null;
    const trades = (deferredSystems.find(s => s.id === activeSystem.id) ?? activeSystem).backtests ?? NO_TRADES;

    // 4. streak
    if (blockId === 'streak') {
      return <StreakProgress trades={trades} />;
    }

    // 5. metrics (Filters Filters)
    if (blockId === 'metrics') {
      return (
        <DataFiltersSection
          key={`filters-${activeSystem.id}`}
          trades={trades}
          selectedSession={selectedSession}
          setSelectedSession={setSelectedSession}
          selectedTags={selectedTags}
          setSelectedTags={setSelectedTags}
          timezoneMode={timezoneMode}
          setTimezoneMode={setTimezoneMode}
        />
      );
    }

    // 5b. system-details (Core Statistics & Streaks)
    if (blockId === 'system-details') {
      return (
        <SystemDetailsSection
          key={`details-${activeSystem.id}`}
          trades={trades}
          selectedSession={selectedSession}
          selectedTags={selectedTags}
          timezoneMode={timezoneMode}
        />
      );
    }

    // 6. trade-maturation
    if (blockId === 'trade-maturation') {
      return (
        <TradeMaturationHorizon 
          trades={trades} 
          isMaturationMinimized={isMaturationMinimized} 
          setIsMaturationMinimized={setIsMaturationMinimized} 
        />
      );
    }

    // 7. session-pace
    if (blockId === 'session-pace') {
      return (
        <SessionPaceInfo 
          trades={trades} 
          isSessionPaceMinimized={isSessionPaceMinimized} 
          setIsSessionPaceMinimized={setIsSessionPaceMinimized} 
        />
      );
    }

    // 8. pie
    if (blockId === 'pie') {
      return <PieChartContent key={`pie-${activeSystem.id}-${activeTab}-${backtestSubTab}`} trades={trades} title={`${activeSystem.name} Outcome Breakdown`} />;
    }

    // 9. equity-overlay
    if (blockId === 'equity-overlay') {
      return (
        <EquityProgressionOverlay 
          trades={trades} 
          title={activeSystem.name} 
          startingBalance={startingBalance} 
          setStartingBalance={setStartingBalance} 
          riskPct={riskPct} 
          setRiskPct={setRiskPct} 
          riskType={riskType} 
          setRiskType={setRiskType} 
          metricType={metricType} 
          setMetricType={setMetricType} 
          isParamsMinimized={isParamsMinimized} 
          setIsParamsMinimized={setIsParamsMinimized} 
        />
      );
    }

    // 10. cumulative-progression
    if (blockId === 'cumulative-progression') {
      return (
        <CumulativeCurveProgression 
          trades={trades} 
          startingBalance={startingBalance} 
          riskPct={riskPct} 
          riskType={riskType} 
          metricType={metricType} 
          isEquityMinimized={isEquityMinimized} 
          setIsEquityMinimized={setIsEquityMinimized} 
        />
      );
    }

    if (blockId === 'what-if') return <BacktestWhatIf key={activeSystem.id} trades={trades} />;

    // 11. hourly-heatmap
    if (blockId === 'hourly-heatmap') {
      return (
        <HourlyHeatmapGrid 
          trades={trades} 
          isHeatmapMinimized={isHeatmapMinimized} 
          setIsHeatmapMinimized={setIsHeatmapMinimized} 
        />
      );
    }

    // 12. operational-edges
    if (blockId === 'operational-edges') {
      return (
        <OperationalEdges 
          trades={trades} 
          isEdgesMinimized={isEdgesMinimized} 
          setIsEdgesMinimized={setIsEdgesMinimized} 
        />
      );
    }

    // 13. monthly-calendar
    if (blockId === 'monthly-calendar') {
      return <MonthlyCalendar trades={trades} />;
    }

    // 14. trade-log
    if (blockId === 'trade-log') {
      return (
        <TradeLogTable 
          trades={activeSystem.backtests ?? NO_TRADES} 
          onUpdateTrades={handleUpdateBacktests} 
        />
      );
    }

    return null;
  };

  const renderLiveChart = () => (
    <CrashGuard name="This page" resetKey={`${activeTab} ${backtestSubTab}`}><Suspense fallback={<p className="grid place-items-center h-96 text-sm text-zinc-500">Loading…</p>}>
      <LiveChart
        systems={systems}
        liveTrades={liveTrades}
        isLight={theme === 'light'}
        winColor={winColor}
        lossColor={lossColor}
        onAddLiveTrade={handleAddLiveTrade}
        onUpdateLiveTrade={handleUpdateLiveTrade}
        onDeleteLiveTrade={handleDeleteLiveTrade}
        onUpdateSystemRules={handleUpdateSystemRules}
        trading={hasBrokers ? trading : null}
        closeOrders={closeOrders}
        guards={guards}
        onOpenBrokers={openBrokerTrading}
        onMarketChange={setChartPair}
        systemId={liveSystem.tradeSystemId}
        onSystemChange={liveSystem.setTradeSystemId}
      />
    </Suspense></CrashGuard>
  );

  const renderLiveBlockContent = (blockId: string) => {
    if (blockId === 'live-chart') {
      // The new trade window has the same chart. Two at once would save over each other's drawings and trades.
      return <>{showNewTrade ? <div className="h-96" /> : renderLiveChart()}<div>{renderNotesNeeded()}</div></>;
    }
    if (blockId === 'live-what-if') return <WhatIf trades={deferredShownLiveTrades} />;
    if (blockId === 'live-against-test') return <LiveAgainstTest systems={deferredSystems} trades={deferredLiveTrades} view={liveSystem.view} onView={liveSystem.setView} />;
    const isEditable = EDITABLE_LIVE_BLOCKS.includes(blockId);
    return (
      <LiveTradesTracker 
        systems={isEditable ? systems : deferredSystems} 
        // The journal panel numbers new trades, so it needs all of them
        liveTrades={blockId === 'journal-live-journal' ? liveTrades : isEditable ? shownLiveTrades : deferredShownLiveTrades} 
        tradeSystemId={liveSystem.tradeSystemId}
        onTradeSystemChange={liveSystem.setTradeSystemId}
        onAddLiveTrade={handleAddLiveTrade} 
        onUpdateLiveTrade={handleUpdateLiveTrade}
        onDeleteLiveTrade={handleDeleteLiveTrade}
        onUpdateSystemRules={handleUpdateSystemRules}
        onOpenImport={openBrokerImport}
        importLabel={hasBrokers ? 'Import from broker' : 'Import trades'}
        yellowLimit={yellowLimit}
        setYellowLimit={setYellowLimit}
        redLimit={redLimit}
        setRedLimit={setRedLimit}
        riskPerTrade={riskPerTrade}
        setRiskPerTrade={setRiskPerTrade}
        guards={guards}
        onlyBlockId={blockId}
        selectedSession={selectedLiveSession}
        setSelectedSession={setSelectedLiveSession}
        selectedTags={selectedLiveTags}
        setSelectedTags={setSelectedLiveTags}
        timezoneMode={liveTimezoneMode}
        setTimezoneMode={setLiveTimezoneMode}
      />
    );
  };

  const isBlockShown = (block: BlockLayoutItem) => {
    if (!block.visible || block.tab !== activeTab) return false;
    if (block.tab === 'backtesting' && ['replay', 'strategy'].includes(backtestSubTab)) return block.id === 'backtest-selector';
    if (block.tab === 'live' || block.id === 'systems-sidebar' || block.id === 'backtest-selector') return true;
    if (COMPARISON_BLOCKS.includes(block.id)) return backtestSubTab === 'comparison';
    return backtestSubTab === 'individual' && systems.length > 0;
  };

  const renderPanel = (block: BlockLayoutItem, rank: number) => (
    <div
      key={block.id}
      id={`block-${block.id}`}
      style={getBlockStyle(block)}
      className={`panel @container group/block ${
        draggedMainId === block.id ? 'opacity-30 border-dashed' : ''
      } ${
        dragOverMainId === block.id ? 'ring-2 ring-emerald-500' : ''
      }`}
      draggable={grabbedBlockId === block.id}
      onDragStart={(e) => {
        setDraggedMainId(block.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (draggedMainId && draggedMainId !== block.id && dragOverMainId !== block.id) {
          setDragOverMainId(block.id);
        }
      }}
      onDragLeave={() => setDragOverMainId(current => current === block.id ? null : current)}
      onDrop={(e) => {
        e.preventDefault();
        if (draggedMainId) reorderBlocks(draggedMainId, block.id);
      }}
      onDragEnd={() => {
        setDraggedMainId(null);
        setDragOverMainId(null);
        setGrabbedBlockId(null);
      }}
    >
      <div
        className="panel-grip"
        title="Drag to move this panel"
        onMouseDown={() => setGrabbedBlockId(block.id)}
        onMouseUp={() => setGrabbedBlockId(null)}
      >
        <GripVertical className="w-3.5 h-3.5 rotate-90" />
      </div>
      <StagedPanel id={block.id} rank={rank}>{block.tab === 'live' ? renderLiveBlockContent(block.id) : renderBlockContent(block.id)}</StagedPanel>
    </div>
  );

  const isInResultView = (id: string) => {
    if (resultView === 'all' || ALWAYS_SHOWN_BLOCKS.includes(id)) return true;
    if (resultView !== 'overview') return PHONE_GROUPS.find(g => g.id === resultView)!.blocks.includes(id);
    // A filter that is on changes the overview's numbers, so it must be in sight
    return OVERVIEW_BLOCKS.includes(id) || (id === 'metrics' && (selectedSession !== 'all' || selectedTags.length > 0));
  };

  const isInLiveView = (id: string) => liveView === 'all' || LIVE_VIEWS.find(v => v.id === liveView)!.blocks.includes(id)
    // A filter that is on also hides trades here, so it must be in sight
    || (id === 'live-metrics' && (selectedLiveSession !== 'all' || selectedLiveTags.length > 0));

  const renderFirstSteps = () => {
    const open = (tab: typeof activeTab) => {
      setActiveTab(tab);
      window.scrollTo(0, 0);
    };
    return (
      <FirstSteps
        onClose={() => welcome.showFirstSteps(false)}
        steps={[
          { title: 'Set up your own system', text: 'Give one way you trade a name, and its results add up.', isDone: welcome.ownSystems.length > 0, onPress: () => setShowAddModal(true) },
          {
            title: 'Take a practice trade', text: 'Go back in time and trade a real chart, candle by candle.',
            isDone: systems.some(s => s.backtests?.some(t => t.outcome && !isSampleTrade(t))),
            onPress: () => { setBacktestSubTab('replay'); open('backtesting'); },
          },
          welcome.start === 'import'
            ? { title: 'Bring in your trades', text: 'Choose your history file and check every trade first.', isDone: liveTrades.length > 0, onPress: () => setShowBrokerImport(true) }
            : { title: 'Log a live trade', text: 'Your pair, entry and stop. The app works out the R.', isDone: liveTrades.length > 0, onPress: openNewTrade },
          { title: 'Write one line in your journal', text: 'How did today feel? One sentence is enough.', isDone: hasJournal(), onPress: () => open('journal') },
        ]}
      />
    );
  };

  // The results on screen that are made up
  const showsSamples = activeTab === 'backtesting' && (
    backtestSubTab === 'individual' ? hasSamples(activeSystem)
      : backtestSubTab === 'comparison' && systems.some(s => selectedSystemIds.includes(s.id) && hasSamples(s)));

  const renderDashboard = () => {
    const usesGroups = isPhone && activeTab === 'backtesting' && backtestSubTab === 'individual';
    const isInAnotherGroup = (id: string) => PHONE_GROUPS.some(g => g.id !== phoneGroup && g.blocks.includes(id));
    const usesViews = !isPhone && activeTab === 'backtesting' && backtestSubTab === 'individual' && systems.length > 0;
    const shown = blockConfigs
      .filter(block => isBlockShown(block) && !(usesGroups && isInAnotherGroup(block.id)) && (!usesViews || isInResultView(block.id)) && (activeTab !== 'live' || isInLiveView(block.id)))
      .sort((a, b) => a.order - b.order);
    // The top strip is drawn first, then the columns side by side
    const ranks = ZONES.flatMap(({ zone }, column) => shown.filter(b => b.zone === zone).map((block, row) => ({ block, row: zone === 'top' ? row : isPhone ? 100 + block.order : 100 * (column > 2 ? 2 : 1) + row })))
      .sort((a, b) => a.row - b.row).map(({ block }) => block);
    // The live chart stays on top, with the systems right under it
    const chartFirst = shown.find(b => b.zone === 'top')?.id === 'live-chart';
    const systemResults = activeTab === 'live' && systems.length > 0 && (
      <SystemResults trades={liveTrades} systems={systems} view={liveSystem.view} onView={liveSystem.setView} tradeSystemId={liveSystem.tradeSystemId} />
    );
    // Under the Results, Compare, Replay and Test buttons, unless the user moved or hid those
    const selector = shown.find(b => b.id === 'backtest-selector' && b.zone === 'top');
    const viewButtons = usesViews && (
      <div className="result-views" role="group" aria-label="Show" style={{ order: selector?.order }}>
        {RESULT_VIEWS.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={resultView === id} onClick={() => { setResultView(id); saveSetting(RESULT_VIEW_KEY, id); }}>{label}</button>
        ))}
      </div>
    );
    return (<>
      {activeTab === 'live' && (
        <div className={isPhone ? 'phone-groups' : 'result-views'} role="group" aria-label="Show">
          {LIVE_VIEWS.filter(v => !isPhone || v.id !== 'all').map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={liveView === id} onClick={() => setLiveView(id)}>{label}</button>
          ))}
        </div>
      )}
      {!selector && viewButtons}
      {usesGroups && (
        <div className="phone-groups" role="group" aria-label="Show">
          {PHONE_GROUPS.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={phoneGroup === id} onClick={() => setPhoneGroup(id)}>{label}</button>
          ))}
        </div>
      )}
      {activeTab === 'live' && !shown.some(b => b.id === 'live-chart') && liveTrades.some(t => t.needsNote) && <div className="panel mb-4">{renderNotesNeeded()}</div>}
      {!chartFirst && systemResults}
      <div id={`${activeTab}-grid`} key={activeTab} className="dashboard" data-view={usesViews ? resultView : activeTab === 'live' ? liveView : undefined}>
        {ZONES.map(({ zone, className }) => {
          const panels = shown.filter(b => b.zone === zone);
          return panels.length > 0 && (
            <div key={zone} className={className}>
              {panels.map(block => renderPanel(block, ranks.indexOf(block)))}
              {zone === 'top' && selector && viewButtons}
              {zone === 'top' && chartFirst && systemResults && <div className="under-chart" style={{ order: panels[0].order }}>{systemResults}</div>}
            </div>
          );
        })}
      </div>
      {activeTab === 'backtesting' && backtestSubTab === 'replay' && systems.length > 0 && (
        <CrashGuard name="This page" resetKey={`${activeTab} ${backtestSubTab}`}><Suspense fallback={<p className="p-8 text-center text-sm text-zinc-500">Loading…</p>}>
          <ChartReplay
            systems={systems}
            activeSystemId={activeSystem.id}
            isLight={theme === 'light'}
            winColor={winColor}
            lossColor={lossColor}
            onLogTrade={handleLogReplayTrade}
            onUpdateTrade={handleUpdateReplayTrade}
            onRemoveTrade={handleRemoveReplayTrade}
          />
        </Suspense></CrashGuard>
      )}
      {activeTab === 'backtesting' && backtestSubTab === 'strategy' && (
        <CrashGuard name="This page" resetKey={`${activeTab} ${backtestSubTab}`}><Suspense fallback={<p className="p-8 text-center text-sm text-zinc-500">Loading…</p>}>
          <StrategyTester
            isLight={theme === 'light'}
            winColor={winColor}
            lossColor={lossColor}
            onSaveSystem={system => { handleAddSystem(system); setBacktestSubTab('individual'); }}
          />
        </Suspense></CrashGuard>
      )}
    </>);
  };

  const navItems = [
    { tab: 'backtesting' as const, label: 'Backtesting', icon: <BarChart2 className="w-4 h-4 shrink-0" /> },
    { tab: 'live' as const, label: 'Live trades', icon: <Zap className="w-4 h-4 shrink-0" /> },
    { tab: 'notes' as const, label: 'Trade notes', icon: <Notebook className="w-4 h-4 shrink-0" /> },
    { tab: 'journal' as const, label: 'Daily journal', icon: <BookOpen className="w-4 h-4 shrink-0" /> },
    { tab: 'review' as const, label: 'Review', icon: <CalendarCheck className="w-4 h-4 shrink-0" /> },
    ...(hasAccount ? [{ tab: 'account' as const, label: 'Account', icon: <Wallet className="w-4 h-4 shrink-0" /> }] : []),
  ];

  const openTab = (tab: typeof activeTab) => {
    setActiveTab(tab);
    window.scrollTo(0, 0);
  };
  const sidebarItems = [
    ...(hasMorning ? [{ tab: 'morning' as const, label: 'Morning page', icon: <Sunrise className="w-4 h-4 shrink-0" />, shortcut: 0, group: 'Trade' }] : []),
    ...navItems.map((item, i) => ({ ...item, shortcut: i + 1, group: ['backtesting', 'live'].includes(item.tab) ? 'Trade' : 'Learn' })),
  ];

  return (
    <div 
      id="application-container" 
      className={`app-shell min-h-screen text-zinc-100 flex flex-col lg:flex-row antialiased selection:bg-zinc-800 selection:text-white ${theme === 'light' ? 'theme-light' : ''}`}
    >
      {isDesktop && (
        <DesktopSidebar
          title="PRO TRADING JOURNAL"
          subtitle="sassy,s trading journal"
          items={sidebarItems}
          activeTab={activeTab}
          onSelectTab={openTab}
          onNewTrade={openNewTrade}
          onOpenSettings={() => setShowSettingsModal(true)}
          today={today}
          openCount={openCount}
          room={<PropRoom guards={guards} look="card" onOpen={() => setGuardTab('prop')} />}
          narrowRoom={<PropRoom guards={guards} look="narrow" onOpen={() => setGuardTab('prop')} />}
        />
      )}

      {!isDesktop && (
        <MobileHeader
          title={sidebarItems.find(item => item.tab === activeTab)?.label ?? ''}
          today={today}
          openCount={openCount}
          room={<PropRoom guards={guards} look="strip" onOpen={() => setGuardTab('prop')} />}
          onOpenSettings={() => setShowSettingsModal(true)}
        />
      )}

      <div className="flex-1 min-w-0 flex flex-col">
      {isDesktop && <TopBar title={sidebarItems.find(item => item.tab === activeTab)?.label ?? ''} />}
      {/* 3. Main Dashboard Window Area */}
      <main className="flex-grow p-4 md:p-6 lg:p-5 max-w-[2200px] w-full mx-auto min-h-[75vh]">
        {(activeTab === 'live' || (activeTab === 'backtesting' && backtestSubTab === 'individual')) && <HomeScreenTip canClose hasTrades={hasOwnTrades} onBackup={exportToJSON} />}
        {/* Not during a replay or a test, which need the room */}
        {welcome.hasFirstSteps && (activeTab === 'live' || (activeTab === 'backtesting' && ['individual', 'comparison'].includes(backtestSubTab))) && renderFirstSteps()}
        {showsSamples && <SampleNote onRemove={welcome.removeSamples} />}
        {(activeTab === 'backtesting' || activeTab === 'live') && renderDashboard()}

        <CrashGuard name="This page" resetKey={`${activeTab} ${backtestSubTab}`}><Suspense fallback={<p className="p-8 text-center text-sm text-zinc-500">Loading…</p>}>
        {activeTab === 'morning' && (
          <MorningPage
            trades={liveTrades}
            systems={systems}
            today={today}
            prop={guards.active}
            limit={Number(redLimit) || 0}
            riskPerTrade={Number(riskPerTrade) || 1}
            onStart={() => openTab('live')}
            onOpenSettings={() => setShowSettingsModal(true)}
          />
        )}

        {activeTab === 'notes' && (
          <TradingNotesCenter 
            systems={systems} 
            liveTrades={liveTrades} 
            onUpdateLiveTrade={handleUpdateLiveTrade}
          />
        )}

        {activeTab === 'journal' && (
          <TradingJournal 
            systems={systems} 
            liveTrades={liveTrades} 
          />
        )}

        {activeTab === 'review' && (
          <ReviewPage
            trades={deferredLiveTrades}
            systems={deferredSystems}
            language={LANGUAGES.find(l => l.code === lang)?.name ?? 'English'}
          />
        )}

        {activeTab === 'account' && <AccountPage keys={brokerSync.keys} trades={deferredLiveTrades} />}

        </Suspense></CrashGuard>
      </main>

      {/* 4. Footer Section */}
      <footer id="swiss-footer" className="hidden lg:flex bg-zinc-950/70 border-t border-zinc-900 py-4 px-6 md:px-12 justify-between items-center text-[10px] font-mono text-zinc-500 shrink-0">
        <span>© 2026 Craft Trading Co.</span>
        <span>powered by sassquatch</span>
      </footer>
      </div>

      {!isDesktop && (
        <MobileNav
          items={sidebarItems.map(item => ({ ...item, shortLabel: MOBILE_LABELS[item.tab] }))}
          inMore={isPhone ? ['morning', 'notes', 'review', 'account'] : []}
          activeTab={activeTab}
          onSelectTab={openTab}
          onNewTrade={openNewTrade}
        />
      )}

      {showNewTrade && (
        <CrashGuard name="This window"><Suspense fallback={null}>
        <LiveTradesTracker
          onlyBlockId="new-trade-form"
          systems={systems}
          liveTrades={liveTrades}
          onAddLiveTrade={(trade) => {
            handleAddLiveTrade(trade);
            setActiveTab('live');
          }}
          onUpdateLiveTrade={handleUpdateLiveTrade}
          onDeleteLiveTrade={handleDeleteLiveTrade}
          onUpdateSystemRules={handleUpdateSystemRules}
          tradeSystemId={liveSystem.tradeSystemId}
          onTradeSystemChange={liveSystem.setTradeSystemId}
          riskPerTrade={riskPerTrade}
          guards={guards}
          chart={renderLiveChart()}
          chartPair={chartPair}
          onFormClose={() => {
            setShowNewTrade(false);
            // Trades placed on the chart are open now, so show them
            if (liveTrades.length > tradesBefore.current) setActiveTab('live');
          }}
        />
        </Suspense></CrashGuard>
      )}

      {welcome.page && (
        <Welcome
          welcome={welcome}
          onImportBroker={() => setShowBrokerImport(true)}
          onImportSpreadsheet={() => setShowImportSidebarModal(true)}
          onRestore={importJSON}
        />
      )}

      {/* 5. Add System Modal Overlay */}
      {showAddModal && (
        <AddSystemModal 
          onClose={() => setShowAddModal(false)} 
          onSave={handleAddSystem} 
        />
      )}

      {importedNote && !showBrokerImport && (
        <p role="status" className="fixed inset-x-4 bottom-20 lg:bottom-6 z-40 mx-auto w-fit max-w-sm px-4 py-3 rounded-lg border border-zinc-700 bg-zinc-900 text-xs text-zinc-100 shadow-2xl">
          {importedNote}
        </p>
      )}

      {closeOrders.notice && (
        <div role={closeOrders.notice.isProblem ? 'alert' : 'status'} className={`fixed inset-x-4 bottom-20 lg:bottom-6 z-50 mx-auto flex w-fit max-w-md items-start gap-3 px-4 py-3 rounded-lg border bg-zinc-900 text-xs leading-relaxed text-zinc-100 shadow-2xl ${closeOrders.notice.isProblem ? 'border-rose-500' : 'border-zinc-700'}`}>
          <span>{closeOrders.notice.text}</span>
          <button type="button" onClick={closeOrders.clearNotice} className="shrink-0 underline underline-offset-4 cursor-pointer">OK</button>
        </div>
      )}

      {hasBrokers && trading.notice && !closeOrders.notice && (
        <div role={trading.notice.isProblem ? 'alert' : 'status'} className={`fixed inset-x-4 bottom-20 lg:bottom-6 z-50 mx-auto flex w-fit max-w-md items-start gap-3 px-4 py-3 rounded-lg border bg-zinc-900 text-xs leading-relaxed text-zinc-100 shadow-2xl ${trading.notice.isProblem ? 'border-rose-500' : 'border-zinc-700'}`}>
          <span>{trading.notice.text}</span>
          <button type="button" onClick={trading.clearNotice} className="shrink-0 underline underline-offset-4 cursor-pointer">OK</button>
        </div>
      )}

      {snapshots.job && (
        <CrashGuard name="This window"><Suspense fallback={null}>
          <SnapshotCamera key={snapshots.job.id} job={snapshots.job} isLight={theme === 'light'} winColor={winColor} lossColor={lossColor} onDone={snapshots.finish} />
        </Suspense></CrashGuard>
      )}

      {showBrokerImport && (
        <CrashGuard name="This window"><Suspense fallback={null}>
          <BrokerImportModal
            systems={systems}
            liveTrades={liveTrades}
            onChange={setLiveTrades}
            sync={brokerSync}
            trading={trading}
            hasConnections={hasBrokers}
            isForTrading={showBrokerImport === 'trade'}
            onClose={() => setShowBrokerImport(false)}
          />
        </Suspense></CrashGuard>
      )}

      {showImportSidebarModal && (
        <CrashGuard name="This window"><Suspense fallback={null}>
        <ImportSpreadsheetModal
          onClose={() => setShowImportSidebarModal(false)}
          targetSystem={activeSystem}
          onSaveNewSystem={handleAddSystem}
          onUpdateExistingTrades={handleUpdateBacktests}
          existingTrades={activeSystem?.backtests || []}
        />
        </Suspense></CrashGuard>
      )}

      {/* Dynamic Layout Customization Modal */}
      {showLayoutModal && (
        <div id="layout-customizer-modal" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-2xl lg:max-w-4xl overflow-hidden flex flex-col shadow-2xl max-h-[90vh]">
            
            {/* Header */}
            <div className="p-5 border-b border-zinc-800 flex justify-between items-center bg-zinc-950/40">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-white">Change the layout</h3>
                  <p className="text-[10.5px] text-zinc-550 font-sans mt-0.5">Show, hide, move and color the panels</p>
                </div>
              </div>
              <button 
                onClick={() => setShowLayoutModal(false)}
                className="text-zinc-500 hover:text-white font-mono text-xs uppercase px-2 py-1 rounded hover:bg-zinc-800 transition-all cursor-pointer"
              >
                ✕ Close
              </button>
            </div>

            {/* Selector Tabs inside modal */}
            <div className="flex bg-zinc-950/45 p-1 border-b border-zinc-800 shrink-0">
              <button
                type="button"
                onClick={() => setLayoutMode('backtesting')}
                className={`flex-1 py-1.5 text-center font-mono text-xs font-bold uppercase tracking-wider transition-all border-r border-zinc-850/50 cursor-pointer ${
                  layoutMode === 'backtesting'
                    ? 'bg-zinc-905 text-emerald-400 font-extrabold'
                    : 'text-zinc-500 hover:text-zinc-305'
                }`}
              >
                Backtesting
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('live')}
                className={`flex-1 py-1.5 text-center font-mono text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                  layoutMode === 'live'
                    ? 'bg-zinc-905 text-emerald-400 font-extrabold'
                    : 'text-zinc-500 hover:text-zinc-305'
                }`}
              >
                Live trades
              </button>
            </div>

            {/* Block control items list */}
            <div className="p-5 overflow-y-auto space-y-3 flex-grow bg-zinc-955">
              <div className="space-y-2">
                {blockConfigs
                  .filter(b => b.tab === layoutMode)
                  .sort((a, b) => a.order - b.order)
                  .map((block, idx, sortedArr) => {
                    return (
                      <div 
                        key={block.id} 
                        draggable={true}
                        onDragStart={(e) => {
                          setDraggedModalId(block.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (draggedModalId && draggedModalId !== block.id) {
                            setDragOverModalId(block.id);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverModalId === block.id) {
                            setDragOverModalId(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (draggedModalId && draggedModalId !== block.id) {
                            reorderBlocks(draggedModalId, block.id);
                          }
                          setDraggedModalId(null);
                          setDragOverModalId(null);
                        }}
                        onDragEnd={() => {
                          setDraggedModalId(null);
                          setDragOverModalId(null);
                        }}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3.5 bg-zinc-905 border border-zinc-850/80 rounded-xl shadow-sm transition-all hover:bg-zinc-900 cursor-grab active:cursor-grabbing ${
                          draggedModalId === block.id ? 'opacity-30 border-dashed border-emerald-500 bg-zinc-900/50' : ''
                        } ${
                          dragOverModalId === block.id ? 'border-emerald-500 ring-2 ring-emerald-500 scale-[1.015] z-10 bg-zinc-900' : ''
                        }`}
                        style={{
                          borderColor: block.color || undefined,
                          boxShadow: block.neon && block.color ? `0 0 10px ${block.color}40, inset 0 0 3px ${block.color}15` : undefined
                        }}
                      >
                        {/* Title and visibility switch with drag grip handle */}
                        <div className="flex items-center gap-3">
                          <div className="text-zinc-600 hover:text-zinc-400 p-0.5 cursor-grab active:cursor-grabbing">
                            <GripVertical className="w-3.5 h-3.5" />
                          </div>
                          <button
                            type="button"
                            onClick={() => updateBlockConfig(block.id, { visible: !block.visible })}
                            className={`p-1.5 rounded-lg border transition-all cursor-pointer ${
                              block.visible 
                                ? 'bg-emerald-505/10 border-emerald-900 text-emerald-400' 
                                : 'bg-zinc-950 border-zinc-800 text-zinc-650'
                            }`}
                            title={block.visible ? "Hide Block" : "Show Block"}
                          >
                            {block.visible ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <div>
                                            <span className={`text-xs font-bold font-mono ${block.visible ? 'text-zinc-150' : 'text-zinc-550 line-through'}`}>{block.name}</span>
                          </div>
                        </div>

                        {/* Visual Customizers */}
                        <div className="flex items-center gap-3 self-end sm:self-auto">
                          {/* Colour Wheel Picker */}
                          <div className="flex items-center gap-1.5 bg-zinc-950 px-2 py-1 rounded-lg border border-zinc-850">
                            <span className="text-[9px] font-mono text-zinc-550 uppercase tracking-wide">Color:</span>
                            <div className="relative w-5 h-5 rounded-full border border-zinc-705 overflow-hidden cursor-pointer bg-zinc-900">
                              <input 
                                type="color"
                                value={block.color}
                                onChange={(e) => updateBlockConfig(block.id, { color: e.target.value })}
                                className="absolute inset-0 w-full h-full p-0 m-0 border-0 cursor-pointer opacity-100 scale-150"
                                title="Choose outline color using color wheel"
                              />
                            </div>
                            <span className="text-[10px] font-mono text-zinc-400 uppercase">{block.color}</span>
                          </div>

                          <select
                            value={block.zone}
                            onChange={(e) => updateBlockConfig(block.id, { zone: e.target.value as BlockZone })}
                            aria-label={`Position of ${block.name} on tablets and PCs`}
                            title="Position on tablets and PCs"
                            className="hidden sm:block bg-zinc-950 border border-zinc-850 rounded-lg px-2 py-1.5 text-[10px] text-zinc-300"
                          >
                            {ZONES.map(({ zone, label }) => <option key={zone} value={zone}>{label}</option>)}
                          </select>

                          {/* Neon effect toggle */}
                          <button
                            type="button"
                            onClick={() => updateBlockConfig(block.id, { neon: !block.neon })}
                            className={`px-2.5 py-1.5 rounded-lg border text-[9.5px] font-mono font-bold transition-all cursor-pointer leading-none flex items-center gap-1 ${
                              block.neon
                                ? 'bg-emerald-500/15 border-emerald-800 text-emerald-350 shadow-[0_0_8px_rgba(16,185,129,0.18)]'
                                : 'bg-zinc-950/40 border-zinc-800 text-zinc-550 hover:text-zinc-400'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${block.neon ? 'bg-emerald-400' : 'bg-zinc-750'}`}></span>
                            <span>Glow</span>
                          </button>

                          {/* Arrange sequence buttons */}
                          <div className="flex items-center bg-zinc-950 rounded-lg border border-zinc-800">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveBlock(block.id, 'up')}
                              className={`p-1.5 rounded cursor-pointer ${
                                idx === 0 
                                  ? 'text-zinc-800 cursor-not-allowed opacity-20' 
                                  : 'text-zinc-455 hover:text-white transition-colors'
                              }`}
                              title="Move block up in workstation stack"
                            >
                              <ChevronUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === sortedArr.length - 1}
                              onClick={() => moveBlock(block.id, 'down')}
                              className={`p-1.5 rounded cursor-pointer ${
                                idx === sortedArr.length - 1 
                                  ? 'text-zinc-800 cursor-not-allowed opacity-20' 
                                  : 'text-zinc-455 hover:text-white transition-colors'
                              }`}
                              title="Move block down in workstation stack"
                            >
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                      </div>
                    );
                  })
                }
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-zinc-800 flex justify-between items-center bg-zinc-950/40 shrink-0">
              <button
                type="button"
                onClick={resetBlockConfigs}
                className="px-3 py-1.5 border border-zinc-800 hover:bg-zinc-900 hover:text-white rounded-lg text-[9.5px] font-mono tracking-wider text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer uppercase font-bold"
              >
                Reset layout and colors
              </button>
              <button
                type="button"
                onClick={() => setShowLayoutModal(false)}
                className="px-4.5 py-1.5 bg-zinc-100 hover:bg-zinc-250 rounded-xl text-xs font-mono text-zinc-950 font-black transition-all cursor-pointer shadow-md uppercase tracking-wider"
              >
                Done
              </button>
            </div>

          </div>
        </div>
      )}

      {showChartLook && (
        <CrashGuard name="This window"><Suspense fallback={null}>
          <ChartLookDialog isLight={theme === 'light'} winColor={winColor} lossColor={lossColor} onClose={() => setShowChartLook(false)} />
        </Suspense></CrashGuard>
      )}

      {guardTab && (
        <CrashGuard name="This window"><Suspense fallback={null}>
          <RiskGuardsDialog tab={guardTab} guards={guards} trades={liveTrades} systems={systems} usualRisk={Number(riskPerTrade) || 1} onChangeTrades={setLiveTrades} onClose={() => setGuardTab(null)} />
        </Suspense></CrashGuard>
      )}

      {/* 6. Settings Popup Modal */}
      {showSettingsModal && (
        <div id="settings-modal" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg overflow-hidden flex flex-col shadow-2xl modal-content max-h-[90vh]">
            
            {/* Header */}
            <div className="p-5 border-b border-zinc-800 flex justify-between items-center bg-zinc-950/40">
              <div className="flex items-center gap-2">
                <Settings className="w-5 h-5 text-emerald-400" />
                <h3 className="text-sm font-bold font-mono uppercase tracking-wider text-white">Settings</h3>
              </div>
              <button 
                onClick={() => {
                  setShowSettingsModal(false);
                }} 
                className="text-zinc-500 hover:text-white font-mono text-sm uppercase px-2 py-1 rounded hover:bg-zinc-800 transition-all cursor-pointer"
              >
                ✕
              </button>
            </div>

            <nav className="settings-nav" aria-label="Settings">
              {SETTINGS_GROUPS.map(({ id, label }) => (
                <button key={id} type="button" onClick={() => document.getElementById(`settings-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>{label}</button>
              ))}
            </nav>

            {/* Content */}
            <div className="settings-body">
              <HomeScreenTip hasTrades={hasOwnTrades} onBackup={exportToJSON} />
              <section id="settings-look" className="settings-group" aria-label="Look">
                <h4>Look</h4>
              {/* Day / Night Theme */}
              <div className="space-y-2.5">
                <label className="block text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Theme</label>
                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                  <button
                    onClick={() => setTheme('dark')}
                    className={`flex flex-col sm:flex-row items-center justify-center gap-1.5 sm:gap-2 p-2 sm:p-3 rounded-xl border text-[10px] sm:text-xs font-mono font-bold tracking-wide transition-all cursor-pointer text-center ${
                      theme === 'dark'
                        ? 'bg-zinc-800 border-zinc-650 text-white shadow-md'
                        : 'bg-zinc-950/20 border-zinc-850 text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-purple-400 shrink-0" />
                    <span className="leading-tight">Night</span>
                  </button>
                  
                  <button
                    onClick={() => setTheme('light')}
                    className={`flex flex-col sm:flex-row items-center justify-center gap-1.5 sm:gap-2 p-2 sm:p-3 rounded-xl border text-[10px] sm:text-xs font-mono font-bold tracking-wide transition-all cursor-pointer text-center ${
                      theme === 'light'
                        ? 'bg-zinc-100 border-zinc-300 text-zinc-900 shadow-md'
                        : 'bg-zinc-950/20 border-zinc-850 text-zinc-500 hover:text-zinc-305'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500 shrink-0" />
                    <span className="leading-tight">Day</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 border-t border-zinc-800/60 pt-5" role="group" aria-label="Accent color">
                <p className="text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Accent color</p>
                <div className="grid grid-cols-3 gap-2">
                  {ACCENTS.map(({ name, color }) => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={accentColor === color}
                      onClick={() => setAccentColor(color)}
                      className={`flex items-center justify-center gap-2 h-10 rounded-lg border text-xs cursor-pointer ${
                        accentColor === color ? 'border-purple-400 text-zinc-100' : 'border-zinc-800 text-zinc-400'
                      }`}
                    >
                      <i className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: color }} />
                      {name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Dynamic Win / Loss Colors */}
              <div className="space-y-4 border-t border-zinc-800/60 pt-5">
                <label className="block text-[11px] font-mono text-zinc-400 uppercase tracking-widest leading-tight">Win and loss colors</label>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Win Color Selector */}
                  <div className="p-3 bg-zinc-950/40 border border-zinc-850 rounded-xl space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">Win</span>
                      <span className="w-3.5 h-3.5 rounded-full border border-zinc-800" style={{ backgroundColor: winColor }} />
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={winColor}
                        onChange={(e) => setWinColor(e.target.value)}
                        className="w-8 h-8 rounded bg-transparent border-0 cursor-pointer flex-shrink-0"
                      />
                      <input
                        type="text"
                        value={winColor}
                        onChange={(e) => setWinColor(e.target.value)}
                        placeholder="#10b981"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs text-center font-mono text-zinc-300 uppercase flex-grow"
                      />
                    </div>

                    {/* Quick win presets */}
                    <div className="flex gap-1.5 justify-center">
                      {['#10b981', '#06b6d4', '#3b82f6', '#eab308'].map((preset) => (
                        <button
                          key={preset}
                          onClick={() => setWinColor(preset)}
                          className="w-4 h-4 rounded-full border border-zinc-800 hover:scale-125 transition-all cursor-pointer"
                          style={{ backgroundColor: preset }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Loss Color Selector */}
                  <div className="p-3 bg-zinc-950/40 border border-zinc-850 rounded-xl space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">Loss</span>
                      <span className="w-3.5 h-3.5 rounded-full border border-zinc-800" style={{ backgroundColor: lossColor }} />
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={lossColor}
                        onChange={(e) => setLossColor(e.target.value)}
                        className="w-8 h-8 rounded bg-transparent border-0 cursor-pointer flex-shrink-0"
                      />
                      <input
                        type="text"
                        value={lossColor}
                        onChange={(e) => setLossColor(e.target.value)}
                        placeholder="#f43f5e"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs text-center font-mono text-zinc-300 uppercase flex-grow"
                      />
                    </div>

                    {/* Quick loss presets */}
                    <div className="flex gap-1.5 justify-center">
                      {['#f43f5e', '#ef4444', '#f97316', '#a855f7'].map((preset) => (
                        <button
                          key={preset}
                          onClick={() => setLossColor(preset)}
                          className="w-4 h-4 rounded-full border border-zinc-800 hover:scale-125 transition-all cursor-pointer"
                          style={{ backgroundColor: preset }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <LanguagePicker />

              {/* Layout Customizer Section */}
              <div className="space-y-2.5 border-t border-zinc-800/60 pt-5">
                <label className="block text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Panels</label>
                <button
                  type="button"
                  onClick={() => {
                    setLayoutMode(activeTab === 'live' ? 'live' : 'backtesting');
                    setShowLayoutModal(true);
                    setShowSettingsModal(false);
                  }}
                  className="replay-button w-full"
                  title="Configure Screen Layout, Block order, Colors, and Neon outline glow"
                >
                  <span>Change the layout</span>
                </button>
              </div>
              </section>
              <section id="settings-charts" className="settings-group" aria-label="Charts">
                <h4>Charts</h4>
              {/* How the replay and live charts look */}
              <div className="space-y-2.5 border-t border-zinc-800/60 pt-5">
                <label className="block text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Chart customization</label>
                <button
                  type="button"
                  onClick={() => {
                    setShowChartLook(true);
                    setShowSettingsModal(false);
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl border border-zinc-800 hover:border-zinc-600 text-left transition-all cursor-pointer"
                >
                  <ChartCandlestick className="w-5 h-5 text-emerald-400 shrink-0" />
                  <span>
                    <span className="block text-[13px] font-semibold text-zinc-100">Change how charts look</span>
                    <span className="block text-xs text-zinc-500">Candles, colours, background, grid, crosshair and scale</span>
                  </span>
                </button>
              </div>

              <div className="space-y-2.5 border-t border-zinc-800/60 pt-5">
                <p className="text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Chart pictures</p>
                <div className="flex items-center justify-between gap-4 p-3 rounded-xl border border-zinc-800">
                  <span>
                    <span className="block text-[13px] font-semibold text-zinc-100">Save a picture with each trade</span>
                    <span className="block text-xs text-zinc-500">Keeps the chart, with your drawings and indicators, as it was when you opened and closed the trade. You find them with the trade in your journal.</span>
                  </span>
                  <button type="button" role="switch" aria-label="Save chart pictures" aria-checked={takesSnapshots} onClick={() => switchSnapshots(!takesSnapshots)} className="replay-switch shrink-0"><span /></button>
                </div>
              </div>

              <ChartNewsSetting />
              </section>
              <section id="settings-trading" className="settings-group" aria-label="Trading">
                <h4>Trading</h4>
              {/* Daily Drawdown Limits & Custom Risk per Trade Settings */}
              {(() => {
                const safeYellowForMath = yellowLimit !== '' ? yellowLimit : 2.0;
                const safeRedForMath = redLimit !== '' ? redLimit : 5.0;
                const safeRiskForMath = riskPerTrade !== '' ? riskPerTrade : 1.0;
                const tradesLossYellow = Math.ceil(safeYellowForMath / safeRiskForMath);
                const tradesLossRed = Math.ceil(safeRedForMath / safeRiskForMath);

                return (
                  <div className="space-y-4 border-t border-zinc-800/60 pt-5">
                    <label className="block text-[11px] font-mono text-zinc-400 uppercase tracking-widest leading-tight">Risk limits</label>
                    
                    <div className="grid grid-cols-1 gap-3.5 text-left text-[11px] font-mono">
                      {/* Yellow Limit Slider & Input */}
                      <div className="p-3 bg-zinc-950/40 border border-zinc-850 rounded-xl space-y-3">
                        <div className="flex justify-between items-center">
                          <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                            <span>Warn me at a loss of</span>
                          </span>
                          <span className="text-amber-400 font-bold font-mono text-[10px]">{yellowLimit !== '' ? yellowLimit : '—'}%</span>
                        </div>

                        <div className="flex gap-3 items-center">
                          <input
                            type="range"
                            min="0.5"
                            max="10"
                            step="0.5"
                            value={yellowLimit === '' ? 2.0 : yellowLimit}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setYellowLimit(val);
                              if (val >= (redLimit === '' ? 5.0 : redLimit)) {
                                setRedLimit(Math.min(15, val + 1.0));
                              }
                            }}
                            className="flex-grow accent-amber-500 h-1 bg-zinc-900 rounded-lg appearance-none cursor-pointer"
                          />
                          <input
                            type="number"
                            step="any"
                            placeholder="e.g. 2.0"
                            value={yellowLimit}
                            onChange={(e) => {
                              const valStr = e.target.value;
                              if (valStr === '') {
                                setYellowLimit('');
                              } else {
                                const val = parseFloat(valStr);
                                setYellowLimit(isNaN(val) ? '' : val);
                              }
                            }}
                            onBlur={() => {
                              const numVal = yellowLimit === '' ? 2.0 : parseFloat(yellowLimit as any);
                              if (isNaN(numVal)) {
                                setYellowLimit(2.0);
                              } else {
                                const bounded = Math.max(0.1, Math.min(20, numVal));
                                setYellowLimit(bounded);
                                if (redLimit !== '' && bounded >= redLimit) {
                                  setRedLimit(Math.min(25, bounded + 1.0));
                                }
                              }
                            }}
                            className="w-12 bg-zinc-950 border border-zinc-800 text-zinc-100 text-center text-[10px] rounded py-0.5 outline-none focus:border-zinc-700 font-mono"
                          />
                        </div>
                        <p className="text-[9px] text-zinc-500 leading-relaxed font-sans">
                          A yellow warning shows after about {tradesLossYellow} {tradesLossYellow === 1 ? 'loss' : 'losses'} at your usual risk.
                        </p>
                      </div>

                      {/* Red Limit Slider & Input */}
                      <div className="p-3 bg-zinc-950/40 border border-zinc-850 rounded-xl space-y-3">
                        <div className="flex justify-between items-center">
                          <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                            <span>Daily loss limit</span>
                          </span>
                          <span className="text-rose-455 font-bold font-mono text-[10px]">{redLimit !== '' ? redLimit : '—'}%</span>
                        </div>

                        <div className="flex gap-3 items-center">
                          <input
                            type="range"
                            min="1.0"
                            max="20"
                            step="0.5"
                            value={redLimit === '' ? 5.0 : redLimit}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setRedLimit(val);
                              if (val <= (yellowLimit === '' ? 2.0 : yellowLimit)) {
                                setYellowLimit(Math.max(0.5, val - 1.0));
                              }
                            }}
                            className="flex-grow accent-rose-500 h-1 bg-zinc-900 rounded-lg appearance-none cursor-pointer"
                          />
                          <input
                            type="number"
                            step="any"
                            placeholder="e.g. 5.0"
                            value={redLimit}
                            onChange={(e) => {
                              const valStr = e.target.value;
                              if (valStr === '') {
                                setRedLimit('');
                              } else {
                                const val = parseFloat(valStr);
                                setRedLimit(isNaN(val) ? '' : val);
                              }
                            }}
                            onBlur={() => {
                              const numVal = redLimit === '' ? 5.0 : parseFloat(redLimit as any);
                              if (isNaN(numVal)) {
                                setRedLimit(5.0);
                              } else {
                                const bounded = Math.max(0.2, Math.min(40, numVal));
                                setRedLimit(bounded);
                                if (yellowLimit !== '' && bounded <= yellowLimit) {
                                  setYellowLimit(Math.max(0.1, bounded - 1.0));
                                }
                              }
                            }}
                            className="w-12 bg-zinc-950 border border-zinc-800 text-zinc-100 text-center text-[10px] rounded py-0.5 outline-none focus:border-zinc-700 font-mono"
                          />
                        </div>
                        <p className="text-[9px] text-zinc-500 leading-relaxed font-sans">
                          Locks new broker trades until tomorrow once you lose this much of your account in a day, or {tradesLossRed} losing {tradesLossRed === 1 ? 'trade' : 'trades'} at your usual risk. You can still change and close open trades.
                        </p>
                      </div>

                      {/* % Risk per Trade */}
                      <div className="p-3 bg-zinc-950/40 border border-zinc-850 rounded-xl space-y-3">
                        <div className="flex justify-between items-center">
                          <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-purple-500"></span>
                            <span>Risk a trade</span>
                          </span>
                          <span className="text-purple-400 font-bold font-mono text-[10px]">{riskPerTrade !== '' ? riskPerTrade : '—'}%</span>
                        </div>

                        <div className="flex gap-3 items-center">
                          <input
                            type="range"
                            min="0.1"
                            max="5.0"
                            step="0.1"
                            value={riskPerTrade === '' ? 1.0 : riskPerTrade}
                            onChange={(e) => setRiskPerTrade(parseFloat(e.target.value))}
                            className="flex-grow accent-purple-500 h-1 bg-zinc-900 rounded-lg appearance-none cursor-pointer"
                          />
                          <input
                            type="number"
                            step="any"
                            placeholder="e.g. 1.0"
                            value={riskPerTrade}
                            onChange={(e) => {
                              const valStr = e.target.value;
                              if (valStr === '') {
                                setRiskPerTrade('');
                              } else {
                                const val = parseFloat(valStr);
                                setRiskPerTrade(isNaN(val) ? '' : val);
                              }
                            }}
                            onBlur={() => {
                              const numVal = riskPerTrade === '' ? 1.0 : parseFloat(riskPerTrade as any);
                              if (isNaN(numVal)) {
                                setRiskPerTrade(1.0);
                              } else {
                                setRiskPerTrade(Math.max(0.01, Math.min(10, numVal)));
                              }
                            }}
                            className="w-12 bg-zinc-950 border border-zinc-800 text-zinc-100 text-center text-[10px] rounded py-0.5 outline-none focus:border-zinc-700 font-mono"
                          />
                        </div>
                        <div className="flex gap-1.5 items-center justify-center">
                          {[0.5, 1.0, 1.5, 2.0].map((val) => (
                            <button
                              type="button"
                              key={val}
                              onClick={() => setRiskPerTrade(val)}
                              className={`px-3 py-1 rounded text-[9px] font-bold border transition-all cursor-pointer ${
                                riskPerTrade === val
                                  ? 'bg-purple-500/10 text-purple-400 border-purple-500/30'
                                  : 'bg-zinc-900 hover:bg-zinc-850 border-zinc-800 text-zinc-455 hover:text-zinc-200'
                              }`}
                            >
                              {val}%
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <GuardSettings onOpen={tab => { setShowSettingsModal(false); setGuardTab(tab); }} />

              {/* Predefined Custom Entry Tags Templates */}
              <div className="space-y-3 border-t border-zinc-800/60 pt-5 text-left">
                <label className="block text-[11px] font-mono text-zinc-400 uppercase tracking-widest leading-tight flex items-center gap-1.5">
                  <span>Suggested tags</span>
                </label>
                <p className="text-[10px] text-zinc-500 font-sans leading-relaxed">
                  Tap one of these to add it while you log a trade.
                </p>

                <div className="flex flex-wrap gap-1.5 bg-zinc-950 p-3 rounded-xl border border-zinc-900">
                  {quickTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold bg-zinc-900 border border-zinc-800 px-2.5 py-1 rounded-lg text-zinc-300"
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => removeQuickTag(tag)}
                        className="text-zinc-550 hover:text-rose-455 cursor-pointer font-black select-none text-[11px] ml-1"
                        title={`Delete suggestion template "${tag}"`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {quickTags.length === 0 && (
                    <span className="text-[10px] text-zinc-550 italic font-mono">No tags yet.</span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    id="setup-settings-new-tag"
                    placeholder="Such as: news, breakout"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const val = e.currentTarget.value.trim();
                        if (val) {
                          addQuickTag(val);
                          e.currentTarget.value = '';
                        }
                      }
                    }}
                    className="flex-grow bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs font-mono text-zinc-200 placeholder:text-zinc-700 focus:outline-none focus:border-zinc-700 min-w-0"
                  />
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const input = document.getElementById('setup-settings-new-tag') as HTMLInputElement;
                        if (input && input.value.trim()) {
                          addQuickTag(input.value.trim());
                          input.value = '';
                        }
                      }}
                      className="flex-1 sm:flex-initial bg-zinc-800 hover:bg-zinc-750 text-zinc-200 hover:text-white border border-zinc-700 text-xs font-mono font-bold px-4 py-1.5 rounded-xl transition-all cursor-pointer whitespace-nowrap text-center"
                    >
                      Add Tag
                    </button>
                    <button
                      type="button"
                      onClick={resetToDefault}
                      className="flex-1 sm:flex-initial bg-rose-950/20 text-rose-400 hover:text-rose-300 border border-rose-900/40 text-xs font-mono px-3 py-1.5 rounded-xl transition-all cursor-pointer whitespace-nowrap text-center"
                      title="Reset to default suggestions (News, Breakout, Momentum)"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              </div>

              <MorningSetting isOn={hasMorning} onChange={switchMorning} />
              </section>
              <section id="settings-broker" className="settings-group" aria-label="Broker">
                <h4>Broker</h4>
              <div className="space-y-2.5 border-t border-zinc-800/60 pt-5">
                <p className="text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Broker connections</p>
                <div className="flex items-center justify-between gap-4 p-3 rounded-xl border border-zinc-800">
                  <span>
                    <span className="block text-[13px] font-semibold text-zinc-100">Connect a broker</span>
                    <span className="block text-xs text-zinc-500">Place trades with the broker you choose, and import the trades you close there. Turning this off hides it and pauses your connections. Trades that are open at a broker stay open.</span>
                  </span>
                  <button type="button" role="switch" aria-label="Broker connections" aria-checked={hasBrokers} onClick={() => switchBrokers(!hasBrokers)} className="replay-switch shrink-0"><span /></button>
                </div>
              </div>
              </section>
              <section id="settings-data" className="settings-group" aria-label="Data">
                <h4>Data</h4>
              {/* Backup */}
              <div className="space-y-3 border-t border-zinc-800/60 pt-5">
                <label className="block text-[11px] font-mono text-zinc-400 uppercase tracking-widest leading-tight flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Data Portability & Backup</span>
                </label>
                <p className="text-[10px] text-zinc-500 font-sans leading-relaxed">
                  Save everything in the app to one file, or bring it back from one.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={exportToJSON}
                    className="flex flex-col items-center justify-center p-3 bg-zinc-950 hover:bg-zinc-850 border border-zinc-800 hover:border-zinc-700 rounded-xl text-center transition-all cursor-pointer text-zinc-200 hover:text-white gap-1.5"
                  >
                    <Download className="w-4 h-4 text-emerald-400" />
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider block">Backup JSON</span>
                    <span className="text-[8px] text-zinc-550 font-sans block">Everything in one file</span>
                  </button>

                  <label
                    className="flex flex-col items-center justify-center p-3 bg-zinc-950 hover:bg-zinc-850 border border-zinc-800 hover:border-zinc-700 rounded-xl text-center transition-all cursor-pointer text-zinc-205 hover:text-white gap-1.5 select-none"
                  >
                    <Upload className="w-4 h-4 text-purple-400" />
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider block">Restore JSON</span>
                    <span className="text-[8px] text-zinc-550 font-sans block">From a saved file</span>
                    <input
                      type="file"
                      accept=".json"
                      onChange={importJSON}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={exportToCSV}
                    className="flex flex-col items-center justify-center p-3 bg-zinc-950 hover:bg-zinc-850 border border-zinc-800 hover:border-zinc-700 rounded-xl text-center transition-all cursor-pointer text-zinc-200 hover:text-white gap-1.5"
                  >
                    <Download className="w-4 h-4 text-indigo-400" />
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider block">Download CSV</span>
                    <span className="text-[8px] text-zinc-550 font-sans block">For Excel</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 border-t border-zinc-800/60 pt-5">
                <p className="text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Getting started</p>
                <button
                  type="button"
                  onClick={() => {
                    welcome.setPage('start');
                    setShowSettingsModal(false);
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl border border-zinc-800 hover:border-zinc-600 text-left transition-all cursor-pointer"
                >
                  <Sprout className="w-5 h-5 text-emerald-400 shrink-0" />
                  <span>
                    <span className="block text-[13px] font-semibold text-zinc-100">Open the welcome page</span>
                    <span className="block text-xs text-zinc-500">Import trades, start empty or look around with samples. Your own trades stay.</span>
                  </span>
                </button>
              </div>

              <ClearLiveTrades liveTrades={liveTrades} onClear={clearLiveTrades} onBackup={exportToJSON} />

              {/* The licence of Lightweight Charts requires this notice and link, because the charts hide its logo */}
              <p id="chart-credit" className="text-xs text-zinc-500 leading-relaxed border-t border-zinc-800/60 pt-5">
                Charts: TradingView Lightweight Charts™. Copyright © 2025 TradingView, Inc.{' '}
                <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" className="underline underline-offset-2 text-zinc-300">https://www.tradingview.com/</a>
              </p>
              </section>
            </div>

            {/* Footer */}
            <div className="p-5 border-t border-zinc-800 flex justify-end gap-2 bg-zinc-950/40">
              <button
                onClick={() => {
                  setShowSettingsModal(false);
                }}
                className="w-full py-2.5 bg-zinc-800 hover:bg-zinc-700 hover:text-white text-zinc-200 text-xs font-mono font-bold uppercase rounded-lg transition-all cursor-pointer"
              >
                Done
              </button>
            </div>

          </div>
        </div>
      )}

      <SaveStatusBanner onDownloadBackup={exportToJSON} />
      <AlertGate />
      <NewMarkets />
      <Toasts />
    </div>
  );
}
