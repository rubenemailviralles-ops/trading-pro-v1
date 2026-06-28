import React, { useMemo } from 'react';
import { TradingSystem, BacktestTrade } from '../types';
import { 
  GitCompare, 
  Activity, 
  TrendingUp, 
  Sparkles, 
  ChevronDown,
  RefreshCw,
  ShieldAlert,
  HelpCircle,
  BarChart2
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';

interface BaseCompProps {
  isCollapsed: boolean;
  setIsCollapsed: (c: boolean) => void;
}

interface SystemComparisonSelectorProps extends BaseCompProps {
  systems: TradingSystem[];
  selectedSystemIds: string[];
  setSelectedSystemIds: React.Dispatch<React.SetStateAction<string[]>>;
}

interface SystemPerformanceMatrixProps extends BaseCompProps {
  systems: TradingSystem[];
  selectedSystemIds: string[];
}

interface CumulativeEquityOverlayProps extends BaseCompProps {
  systems: TradingSystem[];
  selectedSystemIds: string[];
}

interface MonteCarloRuinEngineProps extends BaseCompProps {
  systems: TradingSystem[];
  selectedSystemIds: string[];
  mcStartingBalance: number | '';
  setMcStartingBalance: (v: number | '') => void;
  mcRiskPct: number | '';
  setMcRiskPct: (v: number | '') => void;
  mcTradesCount: number;
  setMcTradesCount: (v: number) => void;
  mcTargetGrowth: number | '';
  setMcTargetGrowth: (v: number | '') => void;
  mcRuinPct: number | '';
  setMcRuinPct: (v: number | '') => void;
  mcRiskType: 'fixed' | 'compounding';
  setMcRiskType: (v: 'fixed' | 'compounding') => void;
  mcTrigger: number;
  setMcTrigger: React.Dispatch<React.SetStateAction<number>>;
}

interface MonteCarloPathsChartProps extends BaseCompProps {
  systems: TradingSystem[];
  selectedSystemIds: string[];
  mcStartingBalance: number | '';
  mcRiskPct: number | '';
  mcTradesCount: number;
  mcTargetGrowth: number | '';
  mcRuinPct: number | '';
  mcRiskType: 'fixed' | 'compounding';
  mcTrigger: number;
}

interface SystemStats {
  total: number;
  winRate: number;
  avgR: number;
  totalR: number;
  profitFactor: number;
  consecWins: number;
  consecLosses: number;
  wins: number;
  losses: number;
  breakevens: number;
}

const computeStats = (trades: BacktestTrade[]): SystemStats => {
  const filledTrades = (trades || []).filter(t => t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven');
  if (filledTrades.length === 0) {
    return {
      total: 0,
      winRate: 0,
      avgR: 0,
      totalR: 0,
      profitFactor: 0,
      consecWins: 0,
      consecLosses: 0,
      wins: 0,
      losses: 0,
      breakevens: 0
    };
  }

  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let sumR = 0;
  let winRSum = 0;
  let lossRSum = 0;

  let currentWinsStreak = 0;
  let maxWinsStreak = 0;
  let currentLossStreak = 0;
  let maxLossStreak = 0;

  const chronoTrades = [...filledTrades].sort((a, b) => a.tradeNumber - b.tradeNumber);

  chronoTrades.forEach(t => {
    const rVal = t.rMultiple === '' || t.rMultiple === undefined || t.rMultiple === null ? 0 : Number(t.rMultiple) || 0;
    sumR += rVal;
    if (t.outcome === 'win') {
      wins++;
      winRSum += rVal;
      currentWinsStreak++;
      maxWinsStreak = Math.max(maxWinsStreak, currentWinsStreak);
      currentLossStreak = 0;
    } else if (t.outcome === 'loss') {
      losses++;
      lossRSum += Math.abs(rVal);
      currentLossStreak++;
      maxLossStreak = Math.max(maxLossStreak, currentLossStreak);
      currentWinsStreak = 0;
    } else {
      breakevens++;
      currentWinsStreak = 0;
      currentLossStreak = 0;
    }
  });

  const total = filledTrades.length;
  const winRate = (wins / total) * 100;
  const avgR = sumR / total;
  const profitFactor = lossRSum === 0 ? winRSum : winRSum / lossRSum;

  return {
    total,
    winRate,
    avgR,
    totalR: sumR,
    profitFactor,
    consecWins: maxWinsStreak,
    consecLosses: maxLossStreak,
    wins,
    losses,
    breakevens
  };
};

export interface MCSimulationOutput {
  milestonePct: number;
  ruinPct: number;
  profitablePct: number;
  medianEnding: number;
  worstEnding: number;
  bestEnding: number;
  avgEnding: number;
  samplePaths: number[][];
}

export const getMCParams = (system: TradingSystem | undefined) => {
  if (!system) {
    return { winRate: 0.5, lossRate: 0.5, breakevenRate: 0, avgWinR: 2.0, avgLossR: 1.0, hasData: false, sampleCount: 0 };
  }

  const filled = (system.backtests || []).filter(t => t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven');
  if (filled.length === 0) {
    return {
      winRate: 0.50,
      lossRate: 0.50,
      breakevenRate: 0.0,
      avgWinR: 2.0,
      avgLossR: 1.0,
      hasData: false,
      sampleCount: 0
    };
  }

  const wins = filled.filter(t => t.outcome === 'win');
  const losses = filled.filter(t => t.outcome === 'loss');
  const breakevens = filled.filter(t => t.outcome === 'breakeven');

  const total = filled.length;
  const winRate = wins.length / total;
  const lossRate = losses.length / total;
  const breakevenRate = breakevens.length / total;

  const avgWinR = wins.length > 0 
    ? wins.reduce((sum, t) => sum + (Number(t.rMultiple) || 0), 0) / wins.length 
    : 2.0;

  const avgLossR = losses.length > 0 
    ? losses.reduce((sum, t) => sum + Math.abs(Number(t.rMultiple) || 0), 0) / losses.length 
    : 1.0;

  return {
    winRate,
    lossRate,
    breakevenRate,
    avgWinR,
    avgLossR,
    hasData: true,
    sampleCount: total
  };
};

export const runMonteCarloSimulation = (
  winRate: number,
  lossRate: number,
  breakevenRate: number,
  avgWinR: number,
  avgLossR: number,
  startingBalance: number,
  riskPct: number,
  isCompounding: boolean,
  targetGrowthPct: number,
  ruinPct: number,
  simulatedTrades: number,
  runsCount: number
): MCSimulationOutput => {
  const targetBalance = startingBalance * (1 + targetGrowthPct / 100);
  const ruinBalance = startingBalance * (1 - ruinPct / 100);

  let milestoneHits = 0;
  let ruinHits = 0;
  let profitableEnds = 0;
  let totalEndingBalanceSum = 0;
  const endingBalances: number[] = [];
  const samplePaths: number[][] = [];
  
  const adjustedWin = Math.max(0.01, avgWinR);
  const adjustedLoss = Math.max(0.01, avgLossR);

  for (let run = 0; run < runsCount; run++) {
    let balance = startingBalance;
    let hitMilestone = false;
    let hitRuin = false;
    const currentPath: number[] = [startingBalance];

    for (let t = 0; t < simulatedTrades; t++) {
      if (balance <= 0) {
        hitRuin = true;
        balance = 0;
        if (run < 3) currentPath.push(0);
        break;
      }

      const roll = Math.random();
      let rAction = 0;
      if (roll < winRate) {
        rAction = adjustedWin;
      } else if (roll < winRate + lossRate) {
        rAction = -adjustedLoss;
      } else {
        rAction = 0;
      }

      const riskAmt = isCompounding 
        ? balance * (riskPct / 100)
        : startingBalance * (riskPct / 100);

      const netResult = riskAmt * rAction;
      balance += netResult;

      if (balance <= 0) {
        balance = 0;
      }

      if (balance >= targetBalance) {
        hitMilestone = true;
      }
      if (balance <= ruinBalance || balance <= 0) {
        hitRuin = true;
      }

      if (run < 3) {
        currentPath.push(Number(balance.toFixed(2)));
      }
    }

    if (hitMilestone) milestoneHits++;
    if (hitRuin) ruinHits++;
    if (balance > startingBalance) profitableEnds++;
    
    totalEndingBalanceSum += balance;
    endingBalances.push(balance);

    if (run < 3) {
      samplePaths.push(currentPath);
    }
  }

  endingBalances.sort((a, b) => a - b);
  const medianEnding = endingBalances[Math.floor(runsCount * 0.5)] || startingBalance;
  const worstEnding = endingBalances[0] || startingBalance;
  const bestEnding = endingBalances[runsCount - 1] || startingBalance;
  const avgEnding = totalEndingBalanceSum / runsCount;

  return {
    milestonePct: (milestoneHits / runsCount) * 100,
    ruinPct: (ruinHits / runsCount) * 100,
    profitablePct: (profitableEnds / runsCount) * 100,
    medianEnding,
    worstEnding,
    bestEnding,
    avgEnding,
    samplePaths
  };
};

export const SYSTEM_COLORS = [
  { stroke: '#10b981', text: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', hoverBorder: 'hover:border-emerald-500/40', badge: 'bg-emerald-950/30 border-emerald-900/35 text-emerald-400' },
  { stroke: '#a855f7', text: 'text-purple-400', bg: 'bg-purple-500/10', border: 'border-purple-500/20', hoverBorder: 'hover:border-purple-500/40', badge: 'bg-purple-950/30 border-purple-900/35 text-purple-400' },
  { stroke: '#3b82f6', text: 'text-blue-400', bg: 'bg-blue-500/10', border: 'border-blue-500/20', hoverBorder: 'hover:border-blue-500/40', badge: 'bg-blue-950/30 border-blue-900/35 text-blue-400' },
  { stroke: '#f59e0b', text: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/20', hoverBorder: 'hover:border-amber-500/40', badge: 'bg-amber-950/30 border-amber-900/35 text-amber-400' },
];

/* ========================================================================= */
/* BLOCK 1: Advanced Multi-System Comparison Ledger Selector                 */
/* ========================================================================= */
export const SystemComparisonSelector: React.FC<SystemComparisonSelectorProps> = ({
  systems,
  selectedSystemIds,
  setSelectedSystemIds,
  isCollapsed,
  setIsCollapsed
}) => {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4 text-left w-full">
      {/* Collapsible Header */}
      <div className="flex justify-between items-center pb-3 border-b border-zinc-805">
        <div 
          className="flex items-center gap-1.5 text-zinc-200 cursor-pointer select-none group/title"
          onClick={() => setIsCollapsed(!isCollapsed)}
        >
          <button
            type="button"
            className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
            title={isCollapsed ? "Expand Selector" : "Collapse Selector"}
          >
            <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isCollapsed ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
          </button>
          <GitCompare className="w-4 h-4 text-purple-400" />
          <span className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-400 group-hover/title:text-zinc-200 transition-colors">
            Advanced Multi-System Comparison Ledger Selector
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-zinc-400 bg-zinc-950 px-2 py-1 rounded-md border border-zinc-850">
            Selected: <strong className="text-purple-400">{selectedSystemIds.length}</strong> / 4
          </span>
        </div>
      </div>

      {!isCollapsed ? (
        <div className="space-y-4">
          <p className="text-[11px] text-zinc-500 font-sans leading-relaxed">
            Toggle checkboxes on up to 4 trading systems to cross-examine their risk profiles, compounding models, R accumulation, and probability profiles.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            {systems.map((system) => {
              const isSelected = selectedSystemIds.includes(system.id);
              const sysIdx = selectedSystemIds.indexOf(system.id);
              const colorTheme = isSelected ? SYSTEM_COLORS[sysIdx] : null;
              
              return (
                <div
                  key={system.id}
                  onClick={() => {
                    if (isSelected) {
                      setSelectedSystemIds(prev => prev.filter(id => id !== system.id));
                    } else {
                      if (selectedSystemIds.length >= 4) return;
                      setSelectedSystemIds(prev => [...prev, system.id]);
                    }
                  }}
                  className={`p-3.5 rounded-xl border transition-all duration-200 cursor-pointer select-none flex flex-col justify-between h-[95px] ${
                    isSelected
                      ? `${colorTheme?.bg || 'bg-purple-500/10'} ${colorTheme?.border || 'border-purple-500/30'} ring-1 ${sysIdx === 0 ? 'ring-emerald-500/25' : sysIdx === 1 ? 'ring-purple-500/25' : sysIdx === 2 ? 'ring-blue-500/25' : 'ring-amber-500/25'}`
                      : 'bg-zinc-950/45 border-zinc-850 hover:bg-zinc-950/80 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 truncate text-left">
                      <span className={`text-[9px] font-mono font-black tracking-widest ${isSelected ? (colorTheme?.text || 'text-purple-400') : 'text-zinc-500'}`}>
                        {isSelected ? `SYSTEM ${String.fromCharCode(65 + sysIdx)}` : `UNSELECTED`}
                      </span>
                      <h5 className="text-[11.5px] font-mono font-bold text-zinc-200 truncate">{system.name}</h5>
                    </div>
                    <div className={`w-4.5 h-4.5 rounded-full border flex items-center justify-center shrink-0 transition-all duration-200 ${
                      isSelected ? 'border-transparent bg-purple-500/10' : 'border-zinc-750'
                    }`}>
                      {isSelected && (
                        <span className={`w-2 h-2 rounded-full ${
                          sysIdx === 0 ? 'bg-emerald-400' : sysIdx === 1 ? 'bg-purple-400' : sysIdx === 2 ? 'bg-blue-400' : 'bg-amber-400'
                        }`} />
                      )}
                    </div>
                  </div>

                  <div className="flex justify-between items-center text-[9.5px] font-mono text-zinc-550">
                    <span>{system.backtests?.length || 0} setups logged</span>
                    {isSelected && (
                      <span className="font-bold uppercase tracking-wider text-[7.5px] px-1 bg-zinc-950 rounded border border-zinc-800">Selected</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="text-zinc-500 font-mono text-[10.5px] text-center py-1">
          Selector Collapsed • {selectedSystemIds.length} systems compared
        </div>
      )}
    </div>
  );
};

/* ========================================================================= */
/* BLOCK 2: System Performance Contrast Metrics Matrix                       */
/* ========================================================================= */
export const SystemPerformanceMatrix: React.FC<SystemPerformanceMatrixProps> = ({
  systems,
  selectedSystemIds,
  isCollapsed,
  setIsCollapsed
}) => {
  const selectedSystems = useMemo(() => {
    return systems.filter(s => selectedSystemIds.includes(s.id));
  }, [systems, selectedSystemIds]);

  const systemsStats = useMemo(() => {
    return selectedSystems.map(sys => {
      const stats = computeStats(sys.backtests || []);
      return { system: sys, stats };
    });
  }, [selectedSystems]);

  if (selectedSystems.length < 2) {
    return <FallbackSelectorMessage icon={<Activity className="w-5 h-5 text-zinc-500" />} text="System Performance Contrast Metrics Matrix" />;
  }

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden shadow-sm text-left">
      {/* Collapsible Header */}
      <div className="bg-zinc-950 px-5 py-3.5 border-b border-zinc-850 flex items-center justify-between">
        <div 
          className="flex items-center gap-1.5 text-zinc-200 cursor-pointer select-none group/title"
          onClick={() => setIsCollapsed(!isCollapsed)}
        >
          <button
            type="button"
            className="p-1 hover:bg-zinc-805 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
          >
            <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isCollapsed ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
          </button>
          <Activity className="w-4 h-4 text-purple-400" />
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-300">
            System Performance Contrast Metrics Matrix
          </span>
        </div>
      </div>

      {!isCollapsed ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse font-sans">
            <thead>
              <tr className="bg-zinc-950 border-b border-zinc-850">
                <th className="p-4 text-[10px] font-mono uppercase tracking-wider font-extrabold text-zinc-400">Performance Metric</th>
                {selectedSystems.map((sys, idx) => {
                  const theme = SYSTEM_COLORS[idx];
                  return (
                    <th key={sys.id} className="p-4 text-center min-w-[130px]">
                      <span className={`text-[9px] font-mono uppercase font-black tracking-widest ${theme.text} block`}>
                        System {String.fromCharCode(65 + idx)}
                      </span>
                      <span className="text-[11px] font-mono font-bold block truncate max-w-[150px] mx-auto mt-0.5 text-zinc-150">
                        {sys.name}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-850/60 font-mono text-[11px] font-bold text-zinc-300">
              {/* Row: Logged Samples */}
              <tr className="hover:bg-zinc-950/20 transition-colors">
                <td className="p-4 text-zinc-200 text-left font-sans text-xs">Logged Samples</td>
                {systemsStats.map(({ stats }, idx) => {
                  const theme = SYSTEM_COLORS[idx];
                  return (
                    <td key={idx} className={`p-4 text-center text-xs ${theme.text}`}>
                      {stats.total} <span className="text-[9.5px] text-zinc-500 font-normal">Trades</span>
                    </td>
                  );
                })}
              </tr>

              {/* Row: Win Rate Ratio */}
              <tr className="hover:bg-zinc-950/20 transition-colors">
                <td className="p-4 text-zinc-200 text-left font-sans text-xs">Win Rate Ratio</td>
                {systemsStats.map(({ stats }, idx) => (
                  <td key={idx} className="p-4 text-center text-xs text-zinc-200">
                    {stats.winRate.toFixed(1)}%
                  </td>
                ))}
              </tr>

              {/* Row: Total R Accrued */}
              <tr className="hover:bg-zinc-950/20 transition-colors">
                <td className="p-4 text-zinc-200 text-left font-sans text-xs">Total R Accrued</td>
                {systemsStats.map(({ stats }, idx) => (
                  <td key={idx} className="p-4 text-center text-xs font-black text-emerald-400">
                    {stats.totalR.toFixed(1)} R
                  </td>
                ))}
              </tr>

              {/* Row: Expectancy */}
              <tr className="hover:bg-zinc-950/20 transition-colors">
                <td className="p-4 text-zinc-200 text-left font-sans text-xs">Expectancy (E[R])</td>
                {systemsStats.map(({ stats }, idx) => (
                  <td key={idx} className="p-4 text-center text-xs text-zinc-200">
                    {stats.avgR.toFixed(2)} R
                  </td>
                ))}
              </tr>

              {/* Row: Profit Factor */}
              <tr className="hover:bg-zinc-950/20 transition-colors">
                <td className="p-4 text-zinc-200 text-left font-sans text-xs">Profit Factor</td>
                {systemsStats.map(({ stats }, idx) => (
                  <td key={idx} className="p-4 text-center text-xs text-zinc-200">
                    {stats.profitFactor.toFixed(2)}
                  </td>
                ))}
              </tr>

              {/* Row: Max Win Streak */}
              <tr className="hover:bg-zinc-950/20 transition-colors">
                <td className="p-4 text-zinc-200 text-left font-sans text-xs">Max Win Streak</td>
                {systemsStats.map(({ stats }, idx) => (
                  <td key={idx} className="p-4 text-center text-xs text-emerald-450">
                    {stats.consecWins} W
                  </td>
                ))}
              </tr>

              {/* Row: Max Loss Streak */}
              <tr className="hover:bg-zinc-950/20 transition-colors">
                <td className="p-4 text-zinc-200 text-left font-sans text-xs">Max Loss Streak</td>
                {systemsStats.map(({ stats }, idx) => (
                  <td key={idx} className="p-4 text-center text-xs text-rose-400">
                    {stats.consecLosses} L
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <div className="text-zinc-500 font-mono text-[10.5px] text-center py-3 bg-zinc-900/40">
          Contrast Matrix Collapsed • Click header to expand metrics
        </div>
      )}
    </div>
  );
};

/* ========================================================================= */
/* BLOCK 3: Cumulative Equity Curve Overlay                                 */
/* ========================================================================= */
export const CumulativeEquityOverlay: React.FC<CumulativeEquityOverlayProps> = ({
  systems,
  selectedSystemIds,
  isCollapsed,
  setIsCollapsed
}) => {
  const selectedSystems = useMemo(() => {
    return systems.filter(s => selectedSystemIds.includes(s.id));
  }, [systems, selectedSystemIds]);

  const chartData = useMemo(() => {
    if (selectedSystems.length === 0) return [];

    const chronos = selectedSystems.map(s => {
      return [...(s.backtests || [])]
        .filter(t => t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven')
        .sort((a, b) => a.tradeNumber - b.tradeNumber);
    });

    const maxLen = Math.max(...chronos.map(c => c.length));
    const data = [];

    const baseItem: any = {
      tradeIndex: 0,
      name: '0'
    };
    selectedSystems.forEach(s => {
      baseItem[s.name] = 0;
    });
    data.push(baseItem);

    const cumulativeR = selectedSystems.map(() => 0);

    for (let i = 0; i < maxLen; i++) {
      const item: any = {
        tradeIndex: i + 1,
        name: `${i + 1}`
      };

      selectedSystems.forEach((s, sysIdx) => {
        const chrono = chronos[sysIdx];
        if (i < chrono.length) {
          const trade = chrono[i];
          const rVal = trade.rMultiple === '' || trade.rMultiple === undefined || trade.rMultiple === null ? 0 : Number(trade.rMultiple) || 0;
          cumulativeR[sysIdx] += rVal;
          item[s.name] = Number(cumulativeR[sysIdx].toFixed(2));
        }
      });

      data.push(item);
    }

    return data;
  }, [selectedSystems]);

  if (selectedSystems.length < 2) {
    return <FallbackSelectorMessage icon={<TrendingUp className="w-5 h-5 text-zinc-500" />} text="Cumulative Equity Curve Overlay" />;
  }

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4 shadow-sm text-left">
      {/* Collapsible Header */}
      <div className="flex justify-between items-center pb-2.5 border-b border-zinc-805">
        <div 
          className="flex items-center gap-1.5 text-zinc-200 cursor-pointer select-none group/title"
          onClick={() => setIsCollapsed(!isCollapsed)}
        >
          <button
            type="button"
            className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
          >
            <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isCollapsed ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
          </button>
          <TrendingUp className="w-4 h-4 text-emerald-400" />
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-200">
            Cumulative Equity Curve Overlay (Accrued R)
          </span>
        </div>
        
        {!isCollapsed && (
          <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono">
            {selectedSystems.map((sys, idx) => {
              const theme = SYSTEM_COLORS[idx];
              return (
                <div key={sys.id} className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: theme.stroke }} />
                  <span className="text-zinc-400 font-bold">
                    {String.fromCharCode(65 + idx)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {!isCollapsed ? (
        <>
          {chartData.length <= 1 ? (
            <div className="py-12 border border-dashed border-zinc-800 rounded-xl bg-zinc-950/20 text-center text-zinc-500 text-xs font-mono">
              Please log trades in the backtest sheet of selected systems to compute actual equity overlay.
            </div>
          ) : (
            <div className="w-full h-64 pr-4 pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  margin={{ top: 10, right: 5, left: -20, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                  <XAxis 
                    dataKey="name" 
                    stroke="#71717a" 
                    fontSize={11} 
                    fontFamily="JetBrains Mono, monospace" 
                    tickLine={false}
                  />
                  <YAxis 
                    stroke="#71717a" 
                    fontSize={11} 
                    fontFamily="JetBrains Mono, monospace" 
                    tickLine={false}
                    label={{ value: 'R Accumulation', angle: -90, position: 'insideLeft', offset: -2, style: { fill: '#71717a', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' } }}
                  />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '12px', fontSize: '11px', fontFamily: 'JetBrains Mono, monospace', color: '#f4f4f5' }}
                    itemStyle={{ color: '#f4f4f5' }}
                  />
                  
                  {selectedSystems.map((sys, idx) => {
                    const theme = SYSTEM_COLORS[idx];
                    return (
                      <Line 
                        key={sys.id}
                        type="monotone" 
                        dataKey={sys.name} 
                        stroke={theme.stroke}
                        strokeWidth={2.5}
                        dot={{ r: 2, fill: theme.stroke, strokeWidth: 1 }}
                        activeDot={{ r: 4.5 }}
                        connectNulls
                      />
                    );
                  })}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
          
          <p className="text-[10px] text-zinc-550 leading-relaxed font-sans text-center">
            Accrued R represents multiple of risk size. Visually inspect volatility variance, drawdown periods, and the smooth drift of steady statistical performance.
          </p>
        </>
      ) : (
        <div className="text-zinc-500 font-mono text-[10.5px] text-center py-2">
          Equity Overlay Curve Collapsed • Compares sequential R accumulation
        </div>
      )}
    </div>
  );
};

/* ========================================================================= */
/* BLOCK 4: Monte Carlo Milestone & Drawdown Ruin Engine                     */
/* ========================================================================= */
export const MonteCarloRuinEngine: React.FC<MonteCarloRuinEngineProps> = ({
  systems,
  selectedSystemIds,
  mcStartingBalance,
  setMcStartingBalance,
  mcRiskPct,
  setMcRiskPct,
  mcTradesCount,
  setMcTradesCount,
  mcTargetGrowth,
  setMcTargetGrowth,
  mcRuinPct,
  setMcRuinPct,
  mcRiskType,
  setMcRiskType,
  mcTrigger,
  setMcTrigger,
  isCollapsed,
  setIsCollapsed
}) => {
  const selectedSystems = useMemo(() => {
    return systems.filter(s => selectedSystemIds.includes(s.id));
  }, [systems, selectedSystemIds]);

  const simResults = useMemo(() => {
    return selectedSystems.map((system) => {
      const params = getMCParams(system);
      const startBal = mcStartingBalance === '' ? 10000 : mcStartingBalance;
      const rPct = mcRiskPct === '' ? 1.0 : mcRiskPct;
      const targetGrowth = mcTargetGrowth === '' ? 20.0 : mcTargetGrowth;
      const ruinPct = mcRuinPct === '' ? 15.0 : mcRuinPct;

      const sim = runMonteCarloSimulation(
        params.winRate,
        params.lossRate,
        params.breakevenRate,
        params.avgWinR,
        params.avgLossR,
        startBal,
        rPct,
        mcRiskType === 'compounding',
        targetGrowth,
        ruinPct,
        mcTradesCount,
        1000
      );
      return { system, sim, params };
    });
  }, [selectedSystems, mcStartingBalance, mcRiskPct, mcRiskType, mcTargetGrowth, mcRuinPct, mcTradesCount, mcTrigger]);

  const gridCols = useMemo(() => {
    const len = selectedSystems.length;
    if (len === 2) return 'grid-cols-1 md:grid-cols-2';
    if (len === 3) return 'grid-cols-1 md:grid-cols-3';
    return 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4';
  }, [selectedSystems]);

  if (selectedSystems.length < 2) {
    return <FallbackSelectorMessage icon={<Sparkles className="w-5 h-5 text-zinc-500" />} text="Monte Carlo Milestone & Drawdown Ruin Engine" />;
  }

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-5 shadow-sm text-left">
      {/* Collapsible Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-805 text-left">
        <div 
          className="flex items-center gap-1.5 text-zinc-200 cursor-pointer select-none group/title"
          onClick={() => setIsCollapsed(!isCollapsed)}
        >
          <button
            type="button"
            className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
          >
            <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isCollapsed ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
          </button>
          <Sparkles className="w-4 h-4 text-purple-400" />
          <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-200">
            Monte Carlo Milestone & Drawdown Ruin Engine
          </h4>
        </div>
        
        {!isCollapsed && (
          <button
            type="button"
            onClick={() => setMcTrigger(prev => prev + 1)}
            className="inline-flex items-center justify-center gap-2 px-3 py-1.5 text-[10px] font-mono font-bold text-purple-300 hover:text-white bg-purple-950/20 hover:bg-purple-900/20 border border-purple-500/20 hover:border-purple-500/40 rounded-xl transition-all cursor-pointer shadow-sm active:scale-95 self-start"
          >
            <RefreshCw className="w-3 h-3" />
            <span>RE-RUN PATHS</span>
          </button>
        )}
      </div>

      {!isCollapsed ? (
        <>
          {/* Inputs panel */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-left bg-zinc-950/30 p-3 rounded-xl border border-zinc-850/40">
            {/* Input: Starting capital */}
            <div className="space-y-1">
              <label className="text-[9px] font-mono text-zinc-500 uppercase font-black tracking-wider block">Starting Capital</label>
              <div className="relative">
                <span className="absolute left-2 top-1.5 text-[9.5px] font-mono text-zinc-550">$</span>
                <input
                  type="number"
                  step="500"
                  placeholder="10000"
                  value={mcStartingBalance}
                  onChange={(e) => {
                    const valStr = e.target.value;
                    if (valStr === '') {
                      setMcStartingBalance('');
                    } else {
                      const val = parseFloat(valStr);
                      setMcStartingBalance(isNaN(val) ? '' : val);
                    }
                  }}
                  onBlur={() => {
                    const numVal = mcStartingBalance === '' ? 10000 : parseFloat(mcStartingBalance as any);
                    setMcStartingBalance(isNaN(numVal) ? 10000 : Math.max(100, Math.min(10000000, numVal)));
                  }}
                  className="w-full bg-zinc-950 pl-5 pr-2 py-1 text-[10.5px] font-mono font-bold border border-zinc-850 rounded-lg text-zinc-200 focus:outline-none focus:border-zinc-750"
                />
              </div>
            </div>

            {/* Input: Risk Per Trade % */}
            <div className="space-y-1">
              <label className="text-[9px] font-mono text-zinc-500 uppercase font-black tracking-wider block">Risk Per Trade</label>
              <div className="relative">
                <span className="absolute right-2 top-1.5 text-[9.5px] font-mono text-zinc-550">%</span>
                <input
                  type="number"
                  step="0.1"
                  placeholder="1.0"
                  value={mcRiskPct}
                  onChange={(e) => {
                    const valStr = e.target.value;
                    if (valStr === '') {
                      setMcRiskPct('');
                    } else {
                      const val = parseFloat(valStr);
                      setMcRiskPct(isNaN(val) ? '' : val);
                    }
                  }}
                  onBlur={() => {
                    const numVal = mcRiskPct === '' ? 1.0 : parseFloat(mcRiskPct as any);
                    setMcRiskPct(isNaN(numVal) ? 1.0 : Math.max(0.1, Math.min(50, numVal)));
                  }}
                  className="w-full bg-zinc-950 pl-2 pr-5 py-1 text-[10.5px] font-mono font-bold border border-zinc-850 rounded-lg text-zinc-200 focus:outline-none focus:border-zinc-750"
                />
              </div>
            </div>

            {/* Input: Simulated Steps */}
            <div className="space-y-1">
              <label className="text-[9px] font-mono text-zinc-500 uppercase font-black tracking-wider block">Sequence Length</label>
              <select
                value={mcTradesCount}
                onChange={(e) => setMcTradesCount(Number(e.target.value))}
                className="w-full bg-zinc-950 px-2 py-1 text-[10.5px] font-mono font-bold border border-zinc-850 rounded-lg text-zinc-200 cursor-pointer focus:outline-none focus:border-zinc-750"
              >
                <option value={25}>25 Trades</option>
                <option value={50}>50 Trades</option>
                <option value={100}>100 Trades</option>
                <option value={200}>200 Trades</option>
                <option value={300}>300 Trades</option>
              </select>
            </div>

            {/* Input: Growth Target % */}
            <div className="space-y-1">
              <label className="text-[9px] font-mono text-zinc-500 uppercase font-black tracking-wider block">Growth Target</label>
              <div className="relative">
                <span className="absolute right-2 top-1.5 text-[9.5px] font-mono text-zinc-550">%</span>
                <input
                  type="number"
                  step="5"
                  placeholder="20.0"
                  value={mcTargetGrowth}
                  onChange={(e) => {
                    const valStr = e.target.value;
                    if (valStr === '') {
                      setMcTargetGrowth('');
                    } else {
                      const val = parseFloat(valStr);
                      setMcTargetGrowth(isNaN(val) ? '' : val);
                    }
                  }}
                  onBlur={() => {
                    const numVal = mcTargetGrowth === '' ? 20.0 : parseFloat(mcTargetGrowth as any);
                    setMcTargetGrowth(isNaN(numVal) ? 20.0 : Math.max(1, Math.min(500, numVal)));
                  }}
                  className="w-full bg-zinc-950 pl-2 pr-5 py-1 text-[10.5px] font-mono font-bold border border-zinc-850 rounded-lg text-zinc-200 focus:outline-none focus:border-zinc-750"
                />
              </div>
            </div>

            {/* Input: drawdown ruin % */}
            <div className="space-y-1">
              <label className="text-[9px] font-mono text-zinc-500 uppercase font-black tracking-wider block">Max DD (Ruin)</label>
              <div className="relative">
                <span className="absolute right-2 top-1.5 text-[9.5px] font-mono text-zinc-550">%</span>
                <input
                  type="number"
                  step="5"
                  placeholder="15.0"
                  value={mcRuinPct}
                  onChange={(e) => {
                    const valStr = e.target.value;
                    if (valStr === '') {
                      setMcRuinPct('');
                    } else {
                      const val = parseFloat(valStr);
                      setMcRuinPct(isNaN(val) ? '' : val);
                    }
                  }}
                  onBlur={() => {
                    const numVal = mcRuinPct === '' ? 15.0 : parseFloat(mcRuinPct as any);
                    setMcRuinPct(isNaN(numVal) ? 15.0 : Math.max(1, Math.min(95, numVal)));
                  }}
                  className="w-full bg-zinc-950 pl-2 pr-5 py-1 text-[10.5px] font-mono font-bold border border-zinc-850 rounded-lg text-zinc-200 focus:outline-none focus:border-zinc-750"
                />
              </div>
            </div>

            {/* Input: risk compounding model */}
            <div className="space-y-1">
              <label className="text-[9px] font-mono text-zinc-500 uppercase font-black tracking-wider block">Risk Sizing</label>
              <select
                value={mcRiskType}
                onChange={(e) => setMcRiskType(e.target.value as any)}
                className="w-full bg-zinc-950 px-2 py-1 text-[10.5px] font-mono font-bold border border-zinc-850 rounded-lg text-zinc-200 cursor-pointer focus:outline-none focus:border-zinc-750"
              >
                <option value="compounding">Compounding %</option>
                <option value="fixed">Constant $</option>
              </select>
            </div>
          </div>

          {/* Dynamic Probability Cards */}
          <div className={`grid ${gridCols} gap-4`}>
            {simResults.map(({ system, sim, params }, idx) => {
              const theme = SYSTEM_COLORS[idx];
              const startBal = mcStartingBalance === '' ? 10000 : mcStartingBalance;
              const growthVal = mcTargetGrowth === '' ? 20.0 : mcTargetGrowth;
              const ruinVal = mcRuinPct === '' ? 15.0 : mcRuinPct;

              if (!sim) return null;

              return (
                <div key={system.id} className="border border-zinc-800 bg-zinc-950/20 rounded-2xl p-4.5 space-y-4 text-left relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute top-0 left-0 right-0 h-[2.5px]" style={{ backgroundColor: theme.stroke }} />
                  
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between border-b border-zinc-850/60 pb-2">
                      <div className="space-y-0.5 truncate text-left">
                        <span className={`text-[8.5px] font-mono uppercase border px-1.5 py-0.5 rounded font-bold leading-none ${theme.badge}`}>
                          System {String.fromCharCode(65 + idx)}
                        </span>
                        <h5 className="text-[12.5px] font-mono text-zinc-200 font-bold tracking-tight truncate mt-1">{system.name}</h5>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-[8px] font-mono uppercase text-zinc-500 block">Sample Source</span>
                        <span className="text-[9.5px] font-mono font-bold text-zinc-300">
                          {params.hasData ? `${params.sampleCount} Trades` : 'Default Spec'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {/* Milestone hit probability */}
                      <div className="bg-zinc-950/40 border border-zinc-850/50 p-3 rounded-xl space-y-0.5">
                        <span className="text-[8.5px] font-mono text-zinc-550 uppercase block tracking-wider font-bold">Hit Target Milestone</span>
                        <div className="flex items-baseline gap-1">
                          <span className="text-base font-black font-mono" style={{ color: theme.stroke }}>
                            {sim.milestonePct.toFixed(1)}%
                          </span>
                        </div>
                        <p className="text-[8.5px] text-zinc-500 leading-tight font-sans">
                          Prob. to reach ${(startBal * (1 + growthVal / 100)).toLocaleString()} checkpoint
                        </p>
                      </div>

                      {/* Ruin / Drawdown Risk */}
                      <div className="bg-zinc-950/40 border border-zinc-850/50 p-3 rounded-xl space-y-0.5">
                        <span className="text-[8.5px] font-mono text-zinc-550 uppercase block tracking-wider font-bold">Ruin/Drawdown Risk</span>
                        <div className="flex items-baseline gap-1">
                          <span className={`text-base font-black font-mono ${sim.ruinPct > 15 ? 'text-rose-450' : sim.ruinPct > 5 ? 'text-amber-450' : 'text-emerald-450'}`}>
                            {sim.ruinPct.toFixed(1)}%
                          </span>
                          {sim.ruinPct > 15 && <ShieldAlert className="w-3.5 h-3.5 text-rose-400 self-center" />}
                        </div>
                        <p className="text-[8.5px] text-zinc-500 leading-tight font-sans">
                          Prob. to hit ${(startBal * (1 - ruinVal / 100)).toLocaleString()} red-line
                        </p>
                      </div>

                      {/* Summary statistical outputs */}
                      <div className="bg-zinc-950/40 border border-zinc-850/50 p-3 rounded-xl space-y-2">
                        <div className="flex justify-between items-center pb-1.5 border-b border-zinc-900/50">
                          <span className="text-[8.5px] font-mono text-zinc-550 uppercase tracking-wider font-bold">Net Profitable Runs</span>
                          <span className="text-[10px] font-mono font-bold" style={{ color: theme.stroke }}>
                            {sim.profitablePct.toFixed(0)}% runs
                          </span>
                        </div>
                        
                        <div className="grid grid-cols-3 gap-1 text-center font-mono text-[9px]">
                          <div>
                            <span className="text-[7.5px] text-zinc-550 uppercase block">Worst Run</span>
                            <span className="text-rose-450 font-bold">${Math.round(sim.worstEnding).toLocaleString()}</span>
                          </div>
                          <div>
                            <span className="text-[7.5px] text-zinc-550 uppercase block">Median</span>
                            <span className="text-zinc-200 font-bold">${Math.round(sim.medianEnding).toLocaleString()}</span>
                          </div>
                          <div>
                            <span className="text-[7.5px] text-zinc-550 uppercase block">Best Run</span>
                            <span className="text-emerald-450 font-bold">${Math.round(sim.bestEnding).toLocaleString()}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="text-[8.5px] font-mono text-zinc-500 bg-zinc-950/60 p-1.5 rounded-lg border border-zinc-900/60 flex justify-between mt-3">
                    <span>WR: {(params.winRate * 100).toFixed(0)}%</span>
                    <span>Avg WR: {params.avgWinR.toFixed(1)}R / -{params.avgLossR.toFixed(1)}R</span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="text-zinc-500 font-mono text-[10.5px] text-center py-2">
          Monte Carlo Ruin Engine Collapsed • 1,000 randomized step-trials simulated per system
        </div>
      )}
    </div>
  );
};

/* ========================================================================= */
/* BLOCK 5: Monte Carlo Randomized Simulation Paths                         */
/* ========================================================================= */
export const MonteCarloPathsChart: React.FC<MonteCarloPathsChartProps> = ({
  systems,
  selectedSystemIds,
  mcStartingBalance,
  mcRiskPct,
  mcTradesCount,
  mcTargetGrowth,
  mcRuinPct,
  mcRiskType,
  mcTrigger,
  isCollapsed,
  setIsCollapsed
}) => {
  const selectedSystems = useMemo(() => {
    return systems.filter(s => selectedSystemIds.includes(s.id));
  }, [systems, selectedSystemIds]);

  const simResults = useMemo(() => {
    return selectedSystems.map((system) => {
      const params = getMCParams(system);
      const startBal = mcStartingBalance === '' ? 10000 : mcStartingBalance;
      const rPct = mcRiskPct === '' ? 1.0 : mcRiskPct;
      const targetGrowth = mcTargetGrowth === '' ? 20.0 : mcTargetGrowth;
      const ruinPct = mcRuinPct === '' ? 15.0 : mcRuinPct;

      const sim = runMonteCarloSimulation(
        params.winRate,
        params.lossRate,
        params.breakevenRate,
        params.avgWinR,
        params.avgLossR,
        startBal,
        rPct,
        mcRiskType === 'compounding',
        targetGrowth,
        ruinPct,
        mcTradesCount,
        1000
      );
      return { system, sim, params };
    });
  }, [selectedSystems, mcStartingBalance, mcRiskPct, mcRiskType, mcTargetGrowth, mcRuinPct, mcTradesCount, mcTrigger]);

  const mcChartData = useMemo(() => {
    if (simResults.length === 0) return [];

    const data: any[] = [];
    const maxSteps = mcTradesCount;

    for (let i = 0; i <= maxSteps; i++) {
      const item: any = {
        tradeIndex: i,
        name: `${i}`
      };

      simResults.forEach(({ sim }, idx) => {
        const sysCode = String.fromCharCode(65 + idx);
        if (sim && i < sim.samplePaths[0].length) {
          item[`${sysCode}_path_0`] = sim.samplePaths[0][i];
        }
      });

      data.push(item);
    }
    return data;
  }, [simResults, mcTradesCount]);

  if (selectedSystems.length < 2) {
    return <FallbackSelectorMessage icon={<BarChart2 className="w-5 h-5 text-zinc-500" />} text="Monte Carlo Randomized Simulation Paths" />;
  }

  return (
    <div className="border border-zinc-800 bg-zinc-900 p-5 rounded-2xl space-y-4 text-left">
      {/* Collapsible Header */}
      <div className="flex justify-between items-center pb-2.5 border-b border-zinc-805">
        <div 
          className="flex items-center gap-1.5 text-zinc-200 cursor-pointer select-none group/title"
          onClick={() => setIsCollapsed(!isCollapsed)}
        >
          <button
            type="button"
            className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
          >
            <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isCollapsed ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
          </button>
          <BarChart2 className="w-4 h-4 text-purple-400" />
          <span className="text-[10px] font-mono font-bold uppercase text-zinc-200 tracking-wide block">
            Monte Carlo Randomized Simulation Paths
          </span>
        </div>
      </div>

      {!isCollapsed ? (
        <>
          <div className="w-full h-60 pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={mcChartData}
                margin={{ top: 10, right: 5, left: -15, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1d1d21" vertical={false} />
                <XAxis 
                  dataKey="name" 
                  stroke="#71717a" 
                  fontSize={10} 
                  fontFamily="JetBrains Mono, monospace" 
                  tickLine={false}
                />
                <YAxis 
                  stroke="#71717a" 
                  fontSize={10} 
                  fontFamily="JetBrains Mono, monospace" 
                  tickLine={false}
                  tickFormatter={(val) => `$${(val / 1000).toFixed(0)}k`}
                  domain={['auto', 'auto']}
                />
                <Tooltip 
                  formatter={(value: any) => [`$${Number(value).toLocaleString()}`, 'Simulation Balance']}
                  contentStyle={{ backgroundColor: '#09090b', borderColor: '#27272a', borderRadius: '12px', fontSize: '11px', fontFamily: 'JetBrains Mono, monospace', color: '#f4f4f5' }}
                />

                {selectedSystems.map((sys, idx) => {
                  const theme = SYSTEM_COLORS[idx];
                  const sysCode = String.fromCharCode(65 + idx);
                  return (
                    <Line 
                      key={sys.id}
                      type="monotone" 
                      dataKey={`${sysCode}_path_0`} 
                      stroke={theme.stroke} 
                      strokeWidth={2.2} 
                      dot={false} 
                      strokeOpacity={0.95} 
                      name={`${sys.name} - Trial Path`} 
                    />
                  );
                })}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Caption */}
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[9.5px] font-mono text-zinc-550 leading-none py-2 border-t border-zinc-900">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-1.5 border-b-2 border-dashed border-emerald-500/80 inline-block" />
              <span>Target growth milestone level: +<strong>{mcTargetGrowth}%</strong> ($<strong>{(Number(mcStartingBalance === '' ? 10000 : mcStartingBalance) * (1 + Number(mcTargetGrowth === '' ? 20 : mcTargetGrowth) / 100)).toLocaleString()}</strong>)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-1.5 border-b-2 border-dotted border-rose-500/80 inline-block" />
              <span>Ruin red-line limit: -<strong>{mcRuinPct}%</strong> ($<strong>{(Number(mcStartingBalance === '' ? 10000 : mcStartingBalance) * (1 - Number(mcRuinPct === '' ? 15 : mcRuinPct) / 100)).toLocaleString()}</strong>)</span>
            </div>
          </div>
        </>
      ) : (
        <div className="text-zinc-500 font-mono text-[10.5px] text-center py-2">
          Simulation Paths Chart Collapsed • Visualizes sample trajectory trials
        </div>
      )}
    </div>
  );
};

/* ========================================================================= */
/* SHARED COMPACT FALLBACK COMPONENT                                         */
/* ========================================================================= */
const FallbackSelectorMessage: React.FC<{ icon: React.ReactNode; text: string }> = ({ icon, text }) => {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 flex items-center justify-between text-left">
      <div className="flex items-center gap-2.5">
        <div className="p-1.5 bg-zinc-950 rounded-lg border border-zinc-850">
          {icon}
        </div>
        <div>
          <span className="text-[10px] font-mono text-zinc-500 uppercase font-black tracking-wider block">Blocked Setup Panel</span>
          <h4 className="text-[11.5px] font-mono font-bold text-zinc-400">{text}</h4>
        </div>
      </div>
      <span className="text-[9px] font-mono text-zinc-550 bg-zinc-950 px-2 py-1 rounded border border-zinc-850 animate-pulse uppercase">Requires Selection</span>
    </div>
  );
};
