import React, { useState, useMemo } from 'react';
import { BacktestTrade, LiveTrade } from '../types';
import { 
  TrendingUp, 
  Sliders, 
  Info,
  ChevronDown,
  Sparkles
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Area
} from 'recharts';

interface EquityAndMonteCarloSuiteProps {
  trades: (BacktestTrade | LiveTrade)[];
  title: string;
  isLiveData?: boolean; // Kept for backwards compatibility but unused
}

export const EquityAndMonteCarloSuite: React.FC<EquityAndMonteCarloSuiteProps> = ({ trades, title }) => {
  // Configurable parameters to plot hypothetical outcome curves from actual R-Multiples
  const [startingBalance, setStartingBalance] = useState<number | ''>(10000);
  const [riskPct, setRiskPct] = useState<number | ''>(1.0);
  const [metricType, setMetricType] = useState<'balance' | 'rMultiple'>('balance');
  const [riskType, setRiskType] = useState<'compounding' | 'fixed'>('compounding');
  const [isEquityMinimized, setIsEquityMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isEquityCtrlMinimized') === 'true';
    } catch {
      return false;
    }
  });
  const [isParamsMinimized, setIsParamsMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isEquityParamsMinimized') === 'true';
    } catch {
      return false;
    }
  });

  React.useEffect(() => {
    try {
      localStorage.setItem('isEquityCtrlMinimized', String(isEquityMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isEquityMinimized]);

  React.useEffect(() => {
    try {
      localStorage.setItem('isEquityParamsMinimized', String(isParamsMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isParamsMinimized]);

  // Extract completed trades in order
  const completedHistory = useMemo(() => {
    return trades
      .filter(t => {
        // Backtest Trade Check
        if ('outcome' in t) {
          return t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven';
        }
        // Live Trade Check
        return t.status === 'won' || t.status === 'lost' || t.status === 'breakeven';
      })
      .map(t => {
        const rVal = Number(t.rMultiple) || 0;
        let finalOutcome: 'win' | 'loss' | 'breakeven' = 'breakeven';
        if ('outcome' in t) {
          if (t.outcome === 'win') finalOutcome = 'win';
          else if (t.outcome === 'loss') finalOutcome = 'loss';
        } else {
          if (t.status === 'won') finalOutcome = 'win';
          else if (t.status === 'lost') finalOutcome = 'loss';
        }
        return {
          id: t.id,
          rMultiple: rVal,
          outcome: finalOutcome,
          date: t.date || ''
        };
      });
  }, [trades]);

  // Empirical performance stats
  const stats = useMemo(() => {
    if (completedHistory.length === 0) {
      return { winRate: 0.5, lossRate: 0.5, breakevenRate: 0, avgWinR: 2.0, avgLossR: 1.0, totalR: 0 };
    }
    const wins = completedHistory.filter(t => t.outcome === 'win');
    const losses = completedHistory.filter(t => t.outcome === 'loss');
    const total = completedHistory.length;

    const winRate = wins.length / total;
    const lossRate = losses.length / total;
    const breakevenRate = 1 - winRate - lossRate;

    const avgWinR = wins.length > 0 
      ? wins.reduce((sum, t) => sum + t.rMultiple, 0) / wins.length 
      : 2.0;

    const avgLossR = losses.length > 0 
      ? losses.reduce((sum, t) => sum + Math.abs(t.rMultiple), 0) / losses.length 
      : 1.0;

    const totalR = completedHistory.reduce((sum, t) => sum + t.rMultiple, 0);

    return {
      winRate,
      lossRate,
      breakevenRate,
      avgWinR,
      avgLossR,
      totalR
    };
  }, [completedHistory]);

  // Actual Cumulative Equity Curve Data based on configuration
  const actualEquityData = useMemo(() => {
    const startBal = startingBalance === '' ? 10000 : startingBalance;
    const rPct = riskPct === '' ? 1.0 : riskPct;

    const data: any[] = [{
      tradeIndex: 0,
      rMultiple: 0,
      cumR: 0,
      balance: startBal,
      pnl: 0
    }];

    let balance = startBal;
    let cumR = 0;

    completedHistory.forEach((trade, index) => {
      cumR += trade.rMultiple;
      
      const riskAmt = riskType === 'compounding' 
        ? balance * (rPct / 100)
        : startBal * (rPct / 100);

      const pnl = riskAmt * trade.rMultiple;
      balance += pnl;
      if (balance < 0) balance = 0;

      data.push({
        tradeIndex: index + 1,
        rMultiple: trade.rMultiple,
        cumR: Number(cumR.toFixed(2)),
        balance: Number(balance.toFixed(2)),
        pnl: Number(pnl.toFixed(2))
      });
    });

    return data;
  }, [completedHistory, startingBalance, riskPct, riskType]);

  return (
    <div id="reusable-equity-analytics-suite" className="space-y-6">
      
      {/* Parameter configurations card block */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
        
        <div 
          className={`flex flex-col md:flex-row md:items-center justify-between gap-3 text-left cursor-pointer select-none group/title ${isParamsMinimized ? '' : 'pb-3 border-b border-zinc-805'}`}
          onClick={() => setIsParamsMinimized(!isParamsMinimized)}
        >
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-emerald-450" />
              <div className="flex items-center gap-1.5 focus:outline-none">
                <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-400 group-hover/title:text-white ${isParamsMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
                <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-200 group-hover/title:text-zinc-100 transition-colors">
                  Actual Equity Progression Curve Overlay: {title}
                </h3>
              </div>
            </div>
            <p className="text-[10px] text-zinc-550 font-sans pl-5 sm:pl-6">
              Analyzes and projects historical actual equity progression and variance based on settled trade sequences.
            </p>
          </div>

          {!isParamsMinimized && (
            <div className="flex bg-zinc-950 p-1 border border-zinc-800 rounded-xl space-x-1 self-start md:self-auto shrink-0" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => setMetricType('balance')}
                className={`px-3 py-1 font-mono text-[9.5px] font-bold uppercase rounded-lg transition-all cursor-pointer ${
                  metricType === 'balance' ? 'bg-zinc-850 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                USD Balance ($)
              </button>
              <button
                onClick={() => setMetricType('rMultiple')}
                className={`px-3 py-1 font-mono text-[9.5px] font-bold uppercase rounded-lg transition-all cursor-pointer ${
                  metricType === 'rMultiple' ? 'bg-zinc-850 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                R-Multiple (R)
              </button>
            </div>
          )}
        </div>

        {!isParamsMinimized && (
          /* Configurations parameter controls */
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-left">
            
            <div className="space-y-1">
              <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider block font-bold">Initial Balance</label>
              <div className="relative">
                <span className="absolute left-2.5 top-2 text-[10px] font-mono text-zinc-550">$</span>
                <input
                  type="number"
                  step={500}
                  placeholder="e.g. 10000"
                  value={startingBalance}
                  onChange={e => {
                    const valStr = e.target.value;
                    if (valStr === '') {
                      setStartingBalance('');
                    } else {
                      const val = parseFloat(valStr);
                      setStartingBalance(isNaN(val) ? '' : val);
                    }
                  }}
                  onBlur={() => {
                    const numVal = startingBalance === '' ? 10000 : parseFloat(startingBalance as any);
                    if (isNaN(numVal)) {
                      setStartingBalance(10000);
                    } else {
                      setStartingBalance(Math.max(100, Math.min(10000000, numVal)));
                    }
                  }}
                  className="w-full bg-zinc-950/60 pl-6 pr-2 py-1.5 text-[11px] font-mono font-bold text-zinc-200 border border-zinc-850 rounded-xl focus:outline-none focus:border-zinc-700"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider block font-bold">Risk Per Trade</label>
              <div className="relative">
                <span className="absolute right-2.5 top-2 text-[10px] font-mono text-zinc-550">%</span>
                <input
                  type="number"
                  step={0.1}
                  placeholder="e.g. 1.0"
                  value={riskPct}
                  onChange={e => {
                    const valStr = e.target.value;
                    if (valStr === '') {
                      setRiskPct('');
                    } else {
                      const val = parseFloat(valStr);
                      setRiskPct(isNaN(val) ? '' : val);
                    }
                  }}
                  onBlur={() => {
                    const numVal = riskPct === '' ? 1.0 : parseFloat(riskPct as any);
                    if (isNaN(numVal)) {
                      setRiskPct(1.0);
                    } else {
                      setRiskPct(Math.max(0.1, Math.min(50, numVal)));
                    }
                  }}
                  className="w-full bg-zinc-950/60 pl-2 pr-6 py-1.5 text-[11px] font-mono font-bold text-zinc-200 border border-zinc-850 rounded-xl focus:outline-none focus:border-zinc-700"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider block font-bold">Risk Model</label>
              <select
                value={riskType}
                onChange={e => setRiskType(e.target.value as any)}
                className="w-full bg-zinc-950/60 px-2.5 py-1.5 text-[11px] font-mono font-bold text-zinc-200 border border-zinc-850 rounded-xl cursor-pointer focus:outline-none focus:border-zinc-700"
              >
                <option value="compounding">Compounding %</option>
                <option value="fixed">Constant $</option>
              </select>
            </div>

          </div>
        )}

      </div>

      {/* Main Charts Overlay Stack */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        
        {/* Actual Cumulative Equity Curve */}
        <div className="lg:col-span-12 bg-zinc-900 border border-zinc-800 rounded-2xl p-5 flex flex-col justify-between space-y-3">
          
          <div className="flex justify-between items-start text-left">
            <div>
              <span className="text-[9px] font-mono uppercase font-bold text-emerald-400 bg-emerald-950/30 border border-emerald-900/30 px-1.5 py-0.5 rounded leading-none pl-6">Actual Results</span>
              <div 
                className="flex items-center gap-2 cursor-pointer select-none group/title"
                onClick={() => setIsEquityMinimized(!isEquityMinimized)}
              >
                <button
                  type="button"
                  className="p-1 hover:bg-zinc-805 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
                  title={isEquityMinimized ? "Expand Equity Curve" : "Minimize Equity Curve"}
                >
                  <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 ${isEquityMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
                </button>
                <h4 className="text-sm font-mono font-bold text-zinc-100 tracking-tight group-hover/title:text-zinc-50 transition-colors">
                  Cumulative Equity Curve Progression
                </h4>
              </div>
            </div>

            {!isEquityMinimized && (
              <div className="text-right select-none animate-in fade-in">
                <span className="text-[9px] font-mono uppercase text-zinc-500 block">Total Logged</span>
                <span className="text-xs font-mono font-bold text-zinc-300">{completedHistory.length} Settled Positions</span>
              </div>
            )}
          </div>

          {isEquityMinimized ? (
            <div 
              className="py-1 text-center text-zinc-550 hover:text-zinc-350 transition-colors font-mono text-[10.5px] cursor-pointer"
              onClick={() => setIsEquityMinimized(false)}
            >
              Equity Curve Data Collapsed • Click parent to expand
            </div>
          ) : (
            <>
              {/* Actual Line/Area Chart */}
          <div className="w-full h-72 pt-2">
            {completedHistory.length === 0 ? (
              <div className="w-full h-full flex flex-col items-center justify-center border border-dashed border-zinc-800 rounded-xl bg-zinc-955/20 text-center p-6">
                <Info className="w-6 h-6 text-zinc-650 mb-1.5" />
                <p className="text-xs text-zinc-500 font-mono">No logged trades yet in this workspace.</p>
                <p className="text-[10px] text-zinc-600 mt-0.5 font-sans">Sequence requires at least 1 settled trade of win/loss/breakeven.</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={actualEquityData}
                  margin={{ top: 10, right: 10, left: -20, bottom: 5 }}
                >
                  <defs>
                    <linearGradient id="actualGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.15}/>
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.00}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#222" vertical={false} />
                  <XAxis 
                    dataKey="tradeIndex" 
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
                    tickFormatter={(val) => metricType === 'balance' ? `$${val.toLocaleString()}` : `${val}R`}
                    domain={['auto', 'auto']}
                  />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#09090b', borderColor: '#27272a', borderRadius: '12px', fontSize: '11px', fontFamily: 'JetBrains Mono, monospace', color: '#f4f4f5' }}
                    labelFormatter={(label) => `Trade: #${label}`}
                    formatter={(value: any, name: any) => {
                      if (name === 'balance') return [`$${value.toLocaleString()}`, 'Account Equity'];
                      if (name === 'cumR') return [`${value} R`, 'Accrued Multiplier'];
                      return [value, name];
                    }}
                  />

                  {/* Baseline reference */}
                  <Line 
                    type="monotone" 
                    dataKey={() => metricType === 'balance' ? startingBalance : 0} 
                    stroke="#444" 
                    strokeWidth={1} 
                    strokeDasharray="4 4" 
                    dot={false}
                    name="Initial Capital Baseline"
                  />

                  <Area 
                    type="monotone" 
                    dataKey={metricType === 'balance' ? 'balance' : 'cumR'} 
                    stroke="#10b981" 
                    strokeWidth={2.5} 
                    fillOpacity={1} 
                    fill="url(#actualGradient)" 
                    dot={{ r: 2, fill: '#10b981', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                    name={metricType === 'balance' ? 'balance' : 'cumR'}
                  />

                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Quick actual outcome performance footer metrics */}
          <div className="flex justify-between items-center text-[9.5px] font-mono text-zinc-500 bg-zinc-950 p-2.5 rounded-xl border border-zinc-850/60">
            <span>WR: {(stats.winRate * 100).toFixed(0)}% | BR: {(stats.breakevenRate * 100).toFixed(0)}%</span>
            <span>Avg Win: {stats.avgWinR.toFixed(1)}R | Avg Loss: -{stats.avgLossR.toFixed(1)}R</span>
            <span className={`font-bold ${stats.totalR >= 0 ? 'text-emerald-400' : 'text-rose-450'}`}>Accrued R: {stats.totalR >= 0 ? '+' : ''}{stats.totalR.toFixed(2)} R</span>
          </div>

            </>
          )}

        </div>

      </div>

    </div>
  );
};

export interface EquityProgressionOverlayProps {
  trades: (BacktestTrade | LiveTrade)[];
  title: string;
  startingBalance: number | '';
  setStartingBalance: (val: number | '') => void;
  riskPct: number | '';
  setRiskPct: (val: number | '') => void;
  riskType: 'compounding' | 'fixed';
  setRiskType: (val: 'compounding' | 'fixed') => void;
  metricType: 'balance' | 'rMultiple';
  setMetricType: (val: 'balance' | 'rMultiple') => void;
  isParamsMinimized: boolean;
  setIsParamsMinimized: (val: boolean) => void;
}

export const EquityProgressionOverlay: React.FC<EquityProgressionOverlayProps> = ({
  trades,
  title,
  startingBalance,
  setStartingBalance,
  riskPct,
  setRiskPct,
  riskType,
  setRiskType,
  metricType,
  setMetricType,
  isParamsMinimized,
  setIsParamsMinimized
}) => {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4 text-left w-full">
      <div 
        className={`flex flex-col md:flex-row md:items-center justify-between gap-3 text-left cursor-pointer select-none group/title ${isParamsMinimized ? '' : 'pb-3 border-b border-zinc-805'}`}
        onClick={() => setIsParamsMinimized(!isParamsMinimized)}
      >
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-emerald-450" />
            <div className="flex items-center gap-1.5 focus:outline-none">
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-400 group-hover/title:text-white ${isParamsMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
              <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-200 group-hover/title:text-zinc-100 transition-colors">
                Actual Equity Progression Curve Overlay: {title}
              </h3>
            </div>
          </div>
          <p className="text-[10px] text-zinc-550 font-sans pl-5 sm:pl-6">
            Analyzes and projects historical actual equity progression and variance based on settled trade sequences.
          </p>
        </div>

        {!isParamsMinimized && (
          <div className="flex bg-zinc-950 p-1 border border-zinc-800 rounded-xl space-x-1 self-start md:self-auto shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setMetricType('balance')}
              className={`px-3 py-1 font-mono text-[9.5px] font-bold uppercase rounded-lg transition-all cursor-pointer ${
                metricType === 'balance' ? 'bg-zinc-850 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              USD Balance ($)
            </button>
            <button
              onClick={() => setMetricType('rMultiple')}
              className={`px-3 py-1 font-mono text-[9.5px] font-bold uppercase rounded-lg transition-all cursor-pointer ${
                metricType === 'rMultiple' ? 'bg-zinc-850 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              R-Multiple (R)
            </button>
          </div>
        )}
      </div>

      {!isParamsMinimized && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-left">
          <div className="space-y-1">
            <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider block font-bold">Initial Balance</label>
            <div className="relative">
              <span className="absolute left-2.5 top-2 text-[10px] font-mono text-zinc-555">$</span>
              <input
                type="number"
                step={500}
                placeholder="e.g. 10000"
                value={startingBalance}
                onChange={e => {
                  const valStr = e.target.value;
                  if (valStr === '') {
                    setStartingBalance('');
                  } else {
                    const val = parseFloat(valStr);
                    setStartingBalance(isNaN(val) ? '' : val);
                  }
                }}
                onBlur={() => {
                  const numVal = startingBalance === '' ? 10005 : parseFloat(startingBalance as any);
                  if (isNaN(numVal)) {
                    setStartingBalance(10000);
                  } else {
                    setStartingBalance(Math.max(100, Math.min(10000000, numVal)));
                  }
                }}
                className="w-full bg-zinc-955 pl-6 pr-2 py-1.5 text-[11px] font-mono font-bold text-zinc-200 border border-zinc-850 rounded-xl focus:outline-none focus:border-zinc-700"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider block font-bold">Risk Per Trade</label>
            <div className="relative">
              <span className="absolute right-2.5 top-2 text-[10px] font-mono text-zinc-555">%</span>
              <input
                type="number"
                step={0.1}
                placeholder="e.g. 1.0"
                value={riskPct}
                onChange={e => {
                  const valStr = e.target.value;
                  if (valStr === '') {
                    setRiskPct('');
                  } else {
                    const val = parseFloat(valStr);
                    setRiskPct(isNaN(val) ? '' : val);
                  }
                }}
                onBlur={() => {
                  const numVal = riskPct === '' ? 1.0 : parseFloat(riskPct as any);
                  if (isNaN(numVal)) {
                    setRiskPct(1.0);
                  } else {
                    setRiskPct(Math.max(0.1, Math.min(50, numVal)));
                  }
                }}
                className="w-full bg-zinc-955 pl-2 pr-6 py-1.5 text-[11px] font-mono font-bold text-zinc-200 border border-zinc-850 rounded-xl focus:outline-none focus:border-zinc-700"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider block font-bold">Risk Model</label>
            <select
              value={riskType}
              onChange={e => setRiskType(e.target.value as any)}
              className="w-full bg-zinc-955 px-2.5 py-1.5 text-[11px] font-mono font-bold text-zinc-200 border border-zinc-850 rounded-xl cursor-pointer focus:outline-none focus:border-zinc-700"
            >
              <option value="compounding">Compounding %</option>
              <option value="fixed">Constant $</option>
            </select>
          </div>
        </div>
      )}
    </div>
  );
};

export interface CumulativeCurveProgressionProps {
  trades: (BacktestTrade | LiveTrade)[];
  startingBalance: number | '';
  riskPct: number | '';
  riskType: 'compounding' | 'fixed';
  metricType: 'balance' | 'rMultiple';
  isEquityMinimized: boolean;
  setIsEquityMinimized: (val: boolean) => void;
}

export const CumulativeCurveProgression: React.FC<CumulativeCurveProgressionProps> = ({
  trades,
  startingBalance,
  riskPct,
  riskType,
  metricType,
  isEquityMinimized,
  setIsEquityMinimized
}) => {
  // Extract completed trades in order
  const completedHistory = useMemo(() => {
    return trades
      .filter(t => {
        if ('outcome' in t) {
          return t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven';
        }
        return t.status === 'won' || t.status === 'lost' || t.status === 'breakeven';
      })
      .map(t => {
        const rVal = Number(t.rMultiple) || 0;
        let finalOutcome: 'win' | 'loss' | 'breakeven' = 'breakeven';
        if ('outcome' in t) {
          if (t.outcome === 'win') finalOutcome = 'win';
          else if (t.outcome === 'loss') finalOutcome = 'loss';
        } else {
          if (t.status === 'won') finalOutcome = 'win';
          else if (t.status === 'lost') finalOutcome = 'loss';
        }
        return {
          id: t.id,
          rMultiple: rVal,
          outcome: finalOutcome,
          date: t.date || ''
        };
      });
  }, [trades]);

  // Empirical performance stats
  const stats = useMemo(() => {
    if (completedHistory.length === 0) {
      return { winRate: 0.5, lossRate: 0.5, breakevenRate: 0, avgWinR: 2.0, avgLossR: 1.0, totalR: 0 };
    }
    const wins = completedHistory.filter(t => t.outcome === 'win');
    const losses = completedHistory.filter(t => t.outcome === 'loss');
    const total = completedHistory.length;

    const winRate = wins.length / total;
    const lossRate = losses.length / total;
    const breakevenRate = 1 - winRate - lossRate;

    const avgWinR = wins.length > 0 
      ? wins.reduce((sum, t) => sum + t.rMultiple, 0) / wins.length 
      : 2.0;

    const avgLossR = losses.length > 0 
      ? losses.reduce((sum, t) => sum + Math.abs(t.rMultiple), 0) / losses.length 
      : 1.0;

    const totalR = completedHistory.reduce((sum, t) => sum + t.rMultiple, 0);

    return {
      winRate,
      lossRate,
      breakevenRate,
      avgWinR,
      avgLossR,
      totalR
    };
  }, [completedHistory]);

  // Actual Cumulative Equity Curve Data based on configuration
  const actualEquityData = useMemo(() => {
    const startBal = startingBalance === '' ? 10000 : startingBalance;
    const rPct = riskPct === '' ? 1.0 : riskPct;

    const data: any[] = [{
      tradeIndex: 0,
      rMultiple: 0,
      cumR: 0,
      balance: startBal,
      pnl: 0
    }];

    let balance = startBal;
    let cumR = 0;

    completedHistory.forEach((trade, index) => {
      cumR += trade.rMultiple;
      
      const riskAmt = riskType === 'compounding' 
        ? balance * (rPct / 100)
        : startBal * (rPct / 100);

      const pnl = riskAmt * trade.rMultiple;
      balance += pnl;
      if (balance < 0) balance = 0;

      data.push({
        tradeIndex: index + 1,
        rMultiple: trade.rMultiple,
        cumR: Number(cumR.toFixed(2)),
        balance: Number(balance.toFixed(2)),
        pnl: Number(pnl.toFixed(2))
      });
    });

    return data;
  }, [completedHistory, startingBalance, riskPct, riskType]);

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 flex flex-col justify-between space-y-3 text-left w-full">
      <div className="flex justify-between items-start text-left">
        <div>
          <span className="text-[9px] font-mono uppercase font-bold text-emerald-400 bg-emerald-950/30 border border-emerald-900/30 px-1.5 py-0.5 rounded leading-none pl-6">Actual Results</span>
          <div 
            className="flex items-center gap-2 cursor-pointer select-none group/title"
            onClick={() => setIsEquityMinimized(!isEquityMinimized)}
          >
            <button
              type="button"
              className="p-1 hover:bg-zinc-805 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
              title={isEquityMinimized ? "Expand Equity Curve" : "Minimize Equity Curve"}
            >
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 ${isEquityMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
            </button>
            <h4 className="text-sm font-mono font-bold text-zinc-100 tracking-tight group-hover/title:text-zinc-50 transition-colors">
              Cumulative Equity Curve Progression
            </h4>
          </div>
        </div>

        {!isEquityMinimized && (
          <div className="text-right select-none animate-in fade-in">
            <span className="text-[9px] font-mono uppercase text-zinc-500 block">Total Logged</span>
            <span className="text-xs font-mono font-bold text-zinc-300">{completedHistory.length} Settled Positions</span>
          </div>
        )}
      </div>

      {isEquityMinimized ? (
        <div 
          className="py-1 text-center text-zinc-550 hover:text-zinc-350 transition-colors font-mono text-[10.5px] cursor-pointer"
          onClick={() => setIsEquityMinimized(false)}
        >
          Equity Curve Data Collapsed • Click parent to expand
        </div>
      ) : (
        <>
          <div className="w-full h-72 pt-2">
            {completedHistory.length === 0 ? (
              <div className="w-full h-full flex flex-col items-center justify-center border border-dashed border-zinc-805 rounded-xl bg-zinc-955/20 text-center p-6">
                <Info className="w-6 h-6 text-zinc-650 mb-1.5" />
                <p className="text-xs text-zinc-500 font-mono">No logged trades yet in this workspace.</p>
                <p className="text-[10px] text-zinc-600 mt-0.5 font-sans">Sequence requires at least 1 settled trade of win/loss/breakeven.</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={actualEquityData}
                  margin={{ top: 10, right: 10, left: -20, bottom: 5 }}
                >
                  <defs>
                    <linearGradient id="actualGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.15}/>
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.00}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#222" vertical={false} />
                  <XAxis 
                    dataKey="tradeIndex" 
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
                    tickFormatter={(val) => metricType === 'balance' ? `$${val.toLocaleString()}` : `${val}R`}
                    domain={['auto', 'auto']}
                  />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#09090b', borderColor: '#27272a', borderRadius: '12px', fontSize: '11px', fontFamily: 'JetBrains Mono, monospace', color: '#f4f4f5' }}
                    labelFormatter={(label) => `Trade: #${label}`}
                    formatter={(value: any, name: any) => {
                      if (name === 'balance') return [`$${value.toLocaleString()}`, 'Account Equity'];
                      if (name === 'cumR') return [`${value} R`, 'Accrued Multiplier'];
                      return [value, name];
                    }}
                  />

                  <Line 
                    type="monotone" 
                    dataKey={() => metricType === 'balance' ? startingBalance : 0} 
                    stroke="#444" 
                    strokeWidth={1} 
                    strokeDasharray="4 4" 
                    dot={false}
                    name="Initial Capital Baseline"
                  />

                  <Area 
                    type="monotone" 
                    dataKey={metricType === 'balance' ? 'balance' : 'cumR'} 
                    stroke="#10b981" 
                    strokeWidth={2.5} 
                    fillOpacity={1} 
                    fill="url(#actualGradient)" 
                    dot={{ r: 2, fill: '#10b981', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                    name={metricType === 'balance' ? 'balance' : 'cumR'}
                  />

                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="flex justify-between items-center text-[9.5px] font-mono text-zinc-500 bg-zinc-950 p-2.5 rounded-xl border border-zinc-850/60">
            <span>WR: {(stats.winRate * 100).toFixed(0)}% | BR: {(stats.breakevenRate * 100).toFixed(0)}%</span>
            <span>Avg Win: {stats.avgWinR.toFixed(1)}R | Avg Loss: -{stats.avgLossR.toFixed(1)}R</span>
            <span className={`font-bold ${stats.totalR >= 0 ? 'text-emerald-400' : 'text-rose-450'}`}>Accrued R: {stats.totalR >= 0 ? '+' : ''}{stats.totalR.toFixed(2)} R</span>
          </div>
        </>
      )}
    </div>
  );
};

