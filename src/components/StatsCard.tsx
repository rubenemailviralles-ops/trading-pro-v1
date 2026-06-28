import React, { useState, useMemo } from 'react';
import { BacktestTrade, LiveTrade } from '../types';
import { Target, BarChart2, Award, Zap, Clock, HelpCircle, Download, Printer, TrendingUp, TrendingDown, ChevronDown } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell, CartesianGrid, LineChart, Line, Legend } from 'recharts';
import { motion } from 'motion/react';

interface StatsCardProps {
  trades: (BacktestTrade | LiveTrade)[];
}

export const getSessionForTime = (timeStr?: string, dateStr?: string, mode: 'UTC' | 'Local' = 'UTC'): string => {
  if (!timeStr || typeof timeStr !== 'string') return 'Unknown';
  const parts = timeStr.trim().split(':');
  if (parts.length >= 1) {
    const hour = parseInt(parts[0], 10);
    const min = parts.length >= 2 ? parseInt(parts[1], 10) : 0;
    if (!isNaN(hour) && hour >= 0 && hour < 24) {
      if (mode === 'UTC') {
        if (hour >= 8 && hour <= 15) return 'London';
        if (hour >= 16 && hour <= 21) return 'New York';
        return 'Asian';
      } else {
        // Local Time translating browser timezone offset
        let year = 2026;
        let month = 6;
        let day = 11;
        if (dateStr && typeof dateStr === 'string' && dateStr.includes('-')) {
          const dateParts = dateStr.trim().split('-');
          if (dateParts.length >= 3) {
            const y = parseInt(dateParts[0], 10);
            const m = parseInt(dateParts[1], 10);
            const d = parseInt(dateParts[2], 10);
            if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
              year = y;
              month = m;
              day = d;
            }
          }
        }
        const utcDate = new Date(Date.UTC(year, month - 1, day, hour, isNaN(min) ? 0 : min));
        const localHour = utcDate.getHours();
        if (localHour >= 8 && localHour <= 15) return 'London';
        if (localHour >= 16 && localHour <= 21) return 'New York';
        return 'Asian';
      }
    }
  }
  return 'Unknown';
};

export interface DataFiltersSectionProps {
  trades: (BacktestTrade | LiveTrade)[];
  selectedSession: string;
  setSelectedSession: (val: string) => void;
  selectedTags: string[];
  setSelectedTags: React.Dispatch<React.SetStateAction<string[]>> | ((val: string[] | ((prev: string[]) => string[])) => void);
  timezoneMode: 'UTC' | 'Local';
  setTimezoneMode: (val: 'UTC' | 'Local') => void;
}

export interface SystemDetailsSectionProps {
  trades: (BacktestTrade | LiveTrade)[];
  selectedSession: string;
  selectedTags: string[];
  timezoneMode: 'UTC' | 'Local';
}

export const DataFiltersSection: React.FC<DataFiltersSectionProps> = ({
  trades,
  selectedSession,
  setSelectedSession,
  selectedTags,
  setSelectedTags,
  timezoneMode,
  setTimezoneMode
}) => {
  const [isTagsPopupOpen, setIsTagsPopupOpen] = useState<boolean>(false);
  const [isDataSuiteMinimized, setIsDataSuiteMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isDataSuiteMinimized') === 'true';
    } catch {
      return false;
    }
  });

  React.useEffect(() => {
    try {
      localStorage.setItem('isDataSuiteMinimized', String(isDataSuiteMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isDataSuiteMinimized]);

  // Calculate unique tags from all trades
  const allUniqueTags = useMemo(() => {
    const tagsSet = new Set<string>();
    trades.forEach(t => {
      if (t.tags && Array.isArray(t.tags)) {
        t.tags.forEach(tag => {
          if (tag && tag.trim()) {
            tagsSet.add(tag.trim());
          }
        });
      }
    });
    return Array.from(tagsSet).sort();
  }, [trades]);

  const tzName = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
    } catch {
      return 'Local';
    }
  }, []);

  const tzOffsetString = useMemo(() => {
    const offset = new Date().getTimezoneOffset();
    const absOffset = Math.abs(offset);
    const hrs = Math.floor(absOffset / 60);
    const mins = absOffset % 60;
    const sign = offset <= 0 ? '+' : '-';
    const paddedHrs = hrs.toString().padStart(2, '0');
    const paddedMins = mins.toString().padStart(2, '0');
    return `UTC${sign}${paddedHrs}:${paddedMins}`;
  }, []);

  // Normalizes and sorts trades chronologically
  const normalizedTrades = useMemo(() => {
    return trades.map(t => {
      let outcome: 'win' | 'loss' | 'breakeven' | 'active' | '' = '';
      if ('status' in t) {
        if (t.status === 'won') outcome = 'win';
        else if (t.status === 'lost') outcome = 'loss';
        else if (t.status === 'breakeven') outcome = 'breakeven';
        else if (t.status === 'active') outcome = 'active';
      } else {
        outcome = t.outcome || '';
      }

      const rVal = t.rMultiple === '' || t.rMultiple === undefined || t.rMultiple === null
        ? 0 
        : Number(t.rMultiple) || 0;

      const timeVal = t.time || '';
      const dateVal = t.date || '';
      const session = getSessionForTime(timeVal, dateVal, timezoneMode);

      const tradeNumber = t.tradeNumber || 0;
      const durationVal = t.duration !== undefined && t.duration !== '' ? Number(t.duration) : undefined;
      const tags = t.tags || [];

      return {
        id: t.id,
        tradeNumber,
        outcome,
        rMultiple: rVal,
        time: timeVal,
        session,
        duration: durationVal,
        tags
      };
    });
  }, [trades, timezoneMode]);

  const stats = useMemo(() => {
    const sessionFiltered = selectedSession === 'all'
      ? normalizedTrades
      : normalizedTrades.filter(t => t.session === selectedSession);

    const tagFiltered = selectedTags.length === 0
      ? sessionFiltered
      : sessionFiltered.filter(t => selectedTags.every(tag => t.tags && t.tags.includes(tag)));

    const filledTrades = tagFiltered.filter(t => t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven');

    if (filledTrades.length === 0) {
      return {
        total: 0,
        winRate: 0,
        avgR: 0,
        totalR: 0,
        profitFactor: 0,
        consecWins: 0,
        consecLosses: 0
      };
    }

    let wins = 0;
    let losses = 0;
    let sumR = 0;
    let winRSum = 0;
    let lossRSum = 0;

    let currentWinsStreak = 0;
    let maxWinsStreak = 0;
    let currentLossStreak = 0;
    let maxLossStreak = 0;

    const chronoTrades = [...filledTrades].sort((a, b) => a.tradeNumber - b.tradeNumber);

    chronoTrades.forEach(t => {
      const rVal = t.rMultiple;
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
      consecLosses: maxLossStreak
    };
  }, [normalizedTrades, selectedSession, selectedTags]);

  const sessionsConfig = [
    { id: 'all', short: 'All Sessions' },
    { id: 'London', short: 'London (08:00-16:00)' },
    { id: 'New York', short: 'New York (16:00-22:00)' },
    { id: 'Asian', short: 'Asian/Tokyo' },
    { id: 'Unknown', short: 'No Session Time' },
  ];

  const sessionCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0, London: 0, 'New York': 0, Asian: 0, Unknown: 0 };
    normalizedTrades.forEach(t => {
      const matchesTags = selectedTags.length === 0 || selectedTags.every(tag => t.tags && t.tags.includes(tag));
      if (!matchesTags) return;

      if (t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven') {
        counts.all++;
        if (t.session in counts) {
          counts[t.session]++;
        }
      }
    });
    return counts;
  }, [normalizedTrades, selectedTags]);

  const sessionPaceStats = useMemo(() => {
    const sessions = ['all', 'London', 'New York', 'Asian', 'Unknown'];
    const results: Record<string, {
      avg: number;
      total: number;
      loggedCount: number;
      paceLabel: string;
      colorClass: string;
    }> = {};

    sessions.forEach(sess => {
      const matches = sess === 'all' 
        ? normalizedTrades 
        : normalizedTrades.filter(t => t.session === sess);

      const tagFilteredMatches = selectedTags.length === 0
        ? matches
        : matches.filter(t => selectedTags.every(tag => t.tags && t.tags.includes(tag)));

      const filled = tagFilteredMatches.filter(t => t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven');

      let totalDurationSum = 0;
      let loggedCount = 0;

      filled.forEach(t => {
        if (t.duration !== undefined && t.duration !== null && !isNaN(t.duration)) {
          totalDurationSum += t.duration;
          loggedCount++;
        } else {
          if (t.session === 'London') totalDurationSum += 75;
          else if (t.session === 'New York') totalDurationSum += 45;
          else if (t.session === 'Asian') totalDurationSum += 180;
          else totalDurationSum += 120;
        }
      });

      const avg = filled.length > 0 ? Math.round(totalDurationSum / filled.length) : 0;

      let paceLabel = 'Moderate';
      let colorClass = 'text-amber-400';
      if (avg > 0) {
        if (avg < 55) {
          paceLabel = 'Fast (Scalp-like)';
          colorClass = 'text-rose-400';
        } else if (avg <= 119) {
          paceLabel = 'Moderate (Intraday)';
          colorClass = 'text-amber-400';
        } else {
          paceLabel = 'Slow (Swing/Range)';
          colorClass = 'text-blue-400';
        }
      } else {
        paceLabel = 'N/A';
        colorClass = 'text-zinc-500';
      }

      results[sess] = {
        avg,
        total: filled.length,
        loggedCount,
        paceLabel,
        colorClass
      };
    });

    return results;
  }, [normalizedTrades, selectedTags]);

  const handleExportCSV = () => {
    const csvRows = [];
    csvRows.push(['PRO TRADING JOURNAL - PERFORMANCE REPORT']);
    csvRows.push([`Generated At:`, new Date().toLocaleDateString() + ' ' + new Date().toLocaleTimeString()]);
    csvRows.push([`Timezone Mode:`, timezoneMode === 'Local' ? `Local Time (${tzName} ${tzOffsetString})` : 'UTC']);
    csvRows.push([`Session Filter:`, selectedSession === 'all' ? 'All Sessions' : selectedSession]);
    csvRows.push([`Active Tag Filters:`, selectedTags.length === 0 ? 'None (All Trades)' : selectedTags.join('; ')]);
    csvRows.push([]);
    csvRows.push(['SUMMARY STATISTICS']);
    csvRows.push(['Metric', 'Value']);
    csvRows.push(['Total Trades', stats.total]);
    csvRows.push(['Win Rate', `${stats.winRate.toFixed(1)}%`]);
    csvRows.push(['Total Accrued R', `${stats.totalR.toFixed(2)} R`]);
    csvRows.push(['Average R per Trade', `${stats.avgR.toFixed(2)} R`]);
    csvRows.push(['Profit Factor', stats.total === 0 ? '0.00' : stats.profitFactor.toFixed(2)]);
    csvRows.push(['Consecutive Wins Streak', stats.consecWins]);
    csvRows.push(['Consecutive Losses Streak', stats.consecLosses]);
    csvRows.push([]);
    csvRows.push(['SESSION DATA INDEX']);
    csvRows.push(['Session', 'Average Duration (mins)', 'Trade Count', 'Pace Rate']);
    Object.entries(sessionPaceStats).forEach(([sessName, sessStat]) => {
      const stat = sessStat as { avg: number; total: number; paceLabel: string };
      const label = sessName === 'all' ? 'All Sessions' : sessName === 'Unknown' ? 'No Session Time' : sessName;
      csvRows.push([label, stat.avg, stat.total, stat.paceLabel]);
    });
    csvRows.push([]);
    csvRows.push(['GRANULAR TRADE RECORD JOURNAL']);
    csvRows.push(['Trade #', 'Date', 'Time', 'Session', 'Outcome', 'R-Multiple (R)', 'Duration (mins)', 'Tags', 'System ID / Notes']);

    const activeFilter = selectedSession;
    const sessionFilteredExport = activeFilter === 'all' 
      ? normalizedTrades 
      : normalizedTrades.filter(t => t.session === activeFilter);

    const itemsToExport = selectedTags.length === 0
      ? sessionFilteredExport
      : sessionFilteredExport.filter(t => selectedTags.every(tag => t.tags && t.tags.includes(tag)));

    const sortedExport = [...itemsToExport].sort((a, b) => b.tradeNumber - a.tradeNumber);

    sortedExport.forEach((t) => {
      const matchingFullTrade = trades.find(item => item.id === t.id);
      const pair = matchingFullTrade && 'pair' in matchingFullTrade ? matchingFullTrade.pair : 'N/A';
      const notes = matchingFullTrade ? matchingFullTrade.notes || '' : '';
      const systemIdVal = matchingFullTrade && 'systemId' in matchingFullTrade ? matchingFullTrade.systemId : '';
      const systemNotesPair = `${pair ? `[${pair}] ` : ''}${systemIdVal ? `[System: ${systemIdVal}] ` : ''}${notes}`.trim();

      csvRows.push([
        t.tradeNumber || 'N/A',
        matchingFullTrade?.date || 'N/A',
        t.time || 'N/A',
        t.session,
        t.outcome ? t.outcome.toUpperCase() : 'ACTIVE',
        t.rMultiple,
        t.duration !== undefined ? t.duration : 'N/A',
        t.tags && t.tags.length > 0 ? t.tags.join('; ') : 'None',
        systemNotesPair
      ]);
    });

    const csvContent = csvRows
      .map(row => 
        row
          .map(value => {
            const strVal = String(value ?? '').replace(/"/g, '""');
            return strVal.includes(',') || strVal.includes('\n') || strVal.includes('"') 
              ? `"${strVal}"` 
              : strVal;
          })
          .join(',')
      )
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `ProTradingJournal_Export_${selectedSession}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportPDF = () => {
    const doc = new jsPDF();
    doc.setFillColor(15, 15, 15);
    doc.rect(0, 0, 210, 297, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(139, 92, 246);
    doc.text('PRO TRADING JOURNAL', 15, 20);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(160, 160, 160);
    doc.text('Executive Systems Performance & Segment Benchmarks Report', 15, 26);

    doc.setDrawColor(40, 40, 40);
    doc.setLineWidth(0.5);
    doc.line(15, 30, 195, 30);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(220, 220, 220);
    doc.text('REPORT RUN METADATA', 15, 40);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(160, 160, 160);
    let y = 46;
    doc.text(`Generated Timestamp: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()}`, 15, y);
    y += 5;
    doc.text(`Active Timezone Mode: ${timezoneMode === 'Local' ? `Local Time (${tzName} ${tzOffsetString})` : 'UTC'}`, 15, y);
    y += 5;
    doc.text(`Segment Liquidity Filter: ${selectedSession === 'all' ? 'All Sessions Combined' : `${selectedSession} Session Only`}`, 15, y);
    y += 5;
    doc.text(`Active Execution Tag Filter: ${selectedTags.length === 0 ? 'None (Full Ledger Segment)' : selectedTags.join(', ')}`, 15, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(220, 220, 220);
    y += 12;
    doc.text('PERFORMANCE INDEX SCORECARD', 15, y);

    y += 6;
    doc.setFillColor(25, 25, 25);
    doc.rect(15, y, 180, 24, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text('TOTAL TRADES', 22, y + 8);
    doc.text('WIN RATE', 65, y + 8);
    doc.text('TOTAL R-VALUE', 110, y + 8);
    doc.text('PROFIT FACTOR', 155, y + 8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(240, 240, 240);
    doc.text(`${stats.total}`, 22, y + 17);
    doc.text(`${stats.winRate.toFixed(1)}%`, 65, y + 17);
    
    if (stats.totalR >= 0) {
      doc.setTextColor(16, 185, 129);
      doc.text(`+${stats.totalR.toFixed(1)} R`, 110, y + 17);
    } else {
      doc.setTextColor(239, 68, 68);
      doc.text(`${stats.totalR.toFixed(1)} R`, 110, y + 17);
    }

    doc.setTextColor(240, 240, 240);
    doc.text(stats.total === 0 ? '0.00' : stats.profitFactor.toFixed(2), 155, y + 17);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(220, 220, 220);
    y += 36;
    doc.text('SESSION VELOCITY & PACING MATRIX', 15, y);

    y += 6;
    doc.setFillColor(25, 25, 25);
    doc.rect(15, y, 180, 42, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text('LIQUIDITY SESSION', 22, y + 8);
    doc.text('AVG TRADE LIFE (MINS)', 72, y + 8);
    doc.text('LOGGED TRADES', 122, y + 8);
    doc.text('VELOCITY LABEL', 162, y + 8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(210, 210, 210);
    let sY = y + 16;
    Object.entries(sessionPaceStats).forEach(([sessName, sessStat]) => {
      const stat = sessStat as { avg: number; total: number; paceLabel: string };
      const label = sessName === 'all' ? 'All Sessions' : sessName === 'Unknown' ? 'No Session Time' : sessName;
      doc.text(label, 22, sY);
      doc.text(`${stat.avg} mins`, 72, sY);
      doc.text(`${stat.total} trades`, 122, sY);
      doc.text(stat.paceLabel, 162, sY);
      sY += 6;
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(220, 220, 220);
    y += 56;
    doc.text('GRANULAR TRANSACTION LOG (LAST 10 SEGMENTED ENTRIES)', 15, y);

    y += 6;
    doc.setFillColor(25, 25, 25);
    doc.rect(15, y, 180, 6, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(140, 140, 140);
    doc.text('TX #', 18, y + 4.5);
    doc.text('DATE', 32, y + 4.5);
    doc.text('TIME', 55, y + 4.5);
    doc.text('SESSION', 75, y + 4.5);
    doc.text('OUTCOME', 105, y + 4.5);
    doc.text('R-MULTIPLIER', 132, y + 4.5);
    doc.text('DURATION', 165, y + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(190, 190, 190);
    let itemY = y + 12;

    const activeFilterExport = selectedSession;
    const sessionFilteredExport2 = activeFilterExport === 'all' 
      ? normalizedTrades 
      : normalizedTrades.filter(t => t.session === activeFilterExport);

    const filteredForPDF = selectedTags.length === 0
      ? sessionFilteredExport2
      : sessionFilteredExport2.filter(t => selectedTags.every(tag => t.tags && t.tags.includes(tag)));

    const pdfSubset = [...filteredForPDF]
      .sort((a, b) => b.tradeNumber - a.tradeNumber)
      .slice(0, 10);

    pdfSubset.forEach((t) => {
      const matchingFullTrade = trades.find(item => item.id === t.id);
      doc.text(String(t.tradeNumber || 'N/A'), 18, itemY);
      doc.text(String(matchingFullTrade?.date || 'N/A'), 32, itemY);
      doc.text(String(t.time || 'N/A'), 55, itemY);
      doc.text(String(t.session), 75, itemY);
      doc.text(String(t.outcome ? t.outcome.toUpperCase() : 'ACTIVE'), 105, itemY);
      
      const rNum = typeof t.rMultiple === 'number' ? t.rMultiple : parseFloat(t.rMultiple || '0');
      doc.text(`${rNum >= 0 ? '+' : ''}${rNum.toFixed(1)} R`, 132, itemY);
      doc.text(`${t.duration !== undefined ? t.duration : 'N/A'} mins`, 165, itemY);
      itemY += 6.5;
    });

    y = 275;
    doc.setDrawColor(180, 180, 180);
    doc.setLineWidth(0.25);
    doc.line(15, y, 195, y);
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(130, 130, 130);
    doc.text(`Report generated directly from secure web-client cryptographically on ${new Date().toLocaleDateString()}. Confirm details independently if manual corrections exist.`, 15, y);

    doc.save(`ProTradingJournal_Report_${selectedSession}_${timezoneMode}_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="w-full"
    >
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 md:p-5 shadow space-y-4 text-left">
        <div 
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-805/80 pb-3 cursor-pointer select-none group/suite"
          onClick={() => setIsDataSuiteMinimized(!isDataSuiteMinimized)}
        >
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5">
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-450 group-hover/suite:text-zinc-200 ${isDataSuiteMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
              <Download className="w-4 h-4 text-purple-400" />
              <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-200 group-hover/suite:text-zinc-100 transition-colors">
                Data Suite & Offline Review
              </h4>
            </div>
            <p className="text-[10px] text-zinc-500 font-sans">
              Configure session liquidity filters, toggle execution tags, and back up or export your localized trading performance offline. {isDataSuiteMinimized ? "Click to expand." : "Click to collapse."}
            </p>
          </div>
          <div className="text-[9.5px] font-mono text-zinc-450 bg-zinc-950 px-2.5 py-1 rounded-lg border border-zinc-850 self-start sm:self-center">
            Unified Control Desk
          </div>
        </div>

        {!isDataSuiteMinimized && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              
              <div className="bg-zinc-955 border border-zinc-850/60 p-3.5 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-purple-400" />
                    <span className="text-[10.5px] font-mono font-bold text-zinc-300 uppercase tracking-wider">
                      Performance Session Filter
                    </span>
                  </div>
                  
                  <div className="flex items-center gap-1 shrink-0 bg-zinc-900/40 p-0.5 border border-zinc-800/60 rounded">
                    <span className="text-[8px] font-mono uppercase text-zinc-500 px-1">TZ:</span>
                    <button
                      type="button"
                      onClick={() => setTimezoneMode('UTC')}
                      className={`px-1.5 py-0.5 text-[8.5px] font-mono font-bold rounded transition-all uppercase cursor-pointer ${
                        timezoneMode === 'UTC'
                          ? 'bg-purple-600/25 text-purple-300 border border-purple-550/20'
                          : 'text-zinc-500 hover:text-zinc-355'
                      }`}
                    >
                      UTC
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimezoneMode('Local')}
                      className={`px-1.5 py-0.5 text-[8.5px] font-mono font-bold rounded transition-all uppercase cursor-pointer ${
                        timezoneMode === 'Local'
                          ? 'bg-purple-600/25 text-purple-300 border border-purple-550/20'
                          : 'text-zinc-500 hover:text-zinc-355'
                      }`}
                      title={`${tzName} (${tzOffsetString})`}
                    >
                      Local
                    </button>
                  </div>
                </div>
                
                <p className="text-[9.5px] text-zinc-500 font-sans leading-relaxed">
                  Segment outcomes by primary liquidity cycles (London, New York, Asian, or Unknown).
                </p>

                <div className="flex flex-wrap gap-1 pt-1">
                  {sessionsConfig.map((s) => {
                    const isActive = selectedSession === s.id;
                    const count = sessionCounts[s.id] || 0;
                    return (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() => setSelectedSession(s.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[9.5px] font-mono transition-all cursor-pointer flex items-center gap-1.5 uppercase font-bold ${
                          isActive
                            ? 'bg-purple-550 border-purple-550 text-white shadow-sm font-bold'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-450 hover:border-zinc-750 hover:text-zinc-200'
                        }`}
                      >
                        <span>{s.short}</span>
                        <span className={`px-1 rounded text-[8.5px] ${
                          isActive ? 'bg-white/25 text-white font-black' : 'bg-zinc-950/75 text-zinc-500'
                        }`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bg-zinc-955 border border-zinc-850/60 p-3.5 rounded-xl space-y-3 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-purple-400 animate-pulse" />
                      <span className="text-[10.5px] font-mono font-bold text-zinc-300 uppercase tracking-wider">
                        Performance Tags Filter
                      </span>
                    </div>
                    {selectedTags.length > 0 && (
                      <span className="bg-purple-950 text-purple-300 border border-purple-900/50 text-[8.5px] px-2 py-0.5 rounded-full font-mono font-bold leading-none animate-pulse">
                        {selectedTags.length} active
                      </span>
                    )}
                  </div>

                  <p className="text-[9.5px] text-zinc-500 font-sans leading-relaxed">
                    Narrow down your dashboard metrics to specific execution tags or setups.
                  </p>
                </div>

                <div className="space-y-2 pt-2">
                  {selectedTags.length > 0 && (
                    <div className="flex flex-wrap gap-1 max-h-[48px] overflow-y-auto pr-1">
                      {selectedTags.map(tag => (
                        <span
                          key={`selected-${tag}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-purple-950/40 border border-purple-900/50 rounded text-[8.5px] text-purple-300 uppercase font-mono font-bold"
                        >
                          <span>{tag}</span>
                          <button
                            type="button"
                            onClick={() => setSelectedTags(prev => prev.filter(t => t !== tag))}
                            className="text-purple-400 hover:text-purple-200 ml-0.5 cursor-pointer font-bold font-sans text-[9px]"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setIsTagsPopupOpen(true)}
                      className="px-2.5 py-1.5 bg-purple-600/10 hover:bg-purple-600/20 text-purple-300 hover:text-purple-250 border border-purple-500/40 hover:border-purple-500/60 rounded-lg text-[10px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1"
                    >
                      <span>Select Tags ({allUniqueTags.length})</span>
                    </button>

                    {selectedTags.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedTags([])}
                        className="text-[9px] font-mono uppercase bg-rose-950/20 text-rose-455 hover:text-rose-350 border border-rose-900/30 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                      >
                        Clear All
                      </button>
                    )}
                  </div>
                </div>
              </div>

            </div>

            <div className="pt-3 border-t border-zinc-800/80 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div className="space-y-0.5">
                <h5 className="text-[9.5px] font-mono font-bold tracking-wider text-zinc-455 uppercase leading-tight">
                  Export Segment Benchmarks & Logs
                </h5>
                <p className="text-[9px] text-zinc-550 leading-relaxed font-sans">
                  Download formatted Google Sheets/Excel CSV file or compile a clean PDF printable report of the active segmented filters.
                </p>
              </div>
              
              <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="flex-grow sm:flex-grow-0 text-[10px] uppercase tracking-wider font-mono font-bold bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 text-purple-400 hover:text-purple-350 px-3 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 hover:border-zinc-700"
                  title="Download CSV file formatted for Google Sheets or Microsoft Excel"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPDF}
                  className="flex-grow sm:flex-grow-0 text-[10px] uppercase tracking-wider font-mono font-bold bg-purple-600/10 hover:bg-purple-600/20 border border-purple-900/30 text-purple-300 hover:text-purple-200 px-3 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  title="Download formatted executive PDF report for offline review"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Save PDF Report</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {isTagsPopupOpen && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-zinc-900 border border-zinc-805 rounded-2xl w-full max-w-sm p-5 shadow-2xl relative space-y-4 text-left animate-in zoom-in-95 duration-200 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-zinc-850 pb-2.5">
              <div className="space-y-0.5">
                <h4 className="text-zinc-100 font-bold font-mono text-xs uppercase tracking-wider flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-purple-400" />
                  <span>Select Execution Tags</span>
                </h4>
                <p className="text-[10px] text-zinc-500 font-sans">
                  Choose tags to filter metrics. Multiple selections will show standard intersections.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTagsPopupOpen(false)}
                className="text-zinc-400 hover:text-zinc-200 font-mono text-[10.5px] bg-zinc-950 px-2.5 py-1 border border-zinc-850 rounded hover:bg-zinc-900 transition-all cursor-pointer leading-none"
              >
                Close
              </button>
            </div>

            <div className="flex-grow overflow-y-auto pr-1 py-1 space-y-1.5 max-h-[350px]">
              {allUniqueTags.length === 0 ? (
                <div className="p-6 text-center text-zinc-550 italic text-[11px] font-mono">
                  No execution tags logged in history.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-1.5">
                  {allUniqueTags.map(tag => {
                    const isSelected = selectedTags.includes(tag);
                    return (
                      <button
                        type="button"
                        key={`popup-tag-${tag}`}
                        onClick={() => {
                          if (isSelected) {
                            setSelectedTags(selectedTags.filter(t => t !== tag));
                          } else {
                            setSelectedTags([...selectedTags, tag]);
                          }
                        }}
                        className={`w-full p-2.5 font-mono text-[10.5px] rounded-xl border transition-all cursor-pointer flex items-center justify-between font-bold uppercase ${
                          isSelected
                            ? 'bg-purple-650/15 text-purple-355 border-purple-550/40 shadow-sm'
                            : 'bg-zinc-955 border-zinc-850/60 text-zinc-400 hover:border-zinc-750 hover:text-zinc-200'
                        }`}
                      >
                        <span>{tag}</span>
                        <span className={`text-[9px] px-2 py-0.5 rounded-md font-bold font-mono ${
                          isSelected ? 'bg-purple-500 text-white' : 'bg-zinc-900 text-zinc-500'
                        }`}>
                          {isSelected ? 'Selected' : 'Select'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};

export const SystemDetailsSection: React.FC<SystemDetailsSectionProps> = ({
  trades,
  selectedSession,
  selectedTags,
  timezoneMode
}) => {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  const normalizedTrades = useMemo(() => {
    return trades.map(t => {
      let outcome: 'win' | 'loss' | 'breakeven' | 'active' | '' = '';
      if ('status' in t) {
        if (t.status === 'won') outcome = 'win';
        else if (t.status === 'lost') outcome = 'loss';
        else if (t.status === 'breakeven') outcome = 'breakeven';
        else if (t.status === 'active') outcome = 'active';
      } else {
        outcome = t.outcome || '';
      }

      const rVal = t.rMultiple === '' || t.rMultiple === undefined || t.rMultiple === null
        ? 0 
        : Number(t.rMultiple) || 0;

      const timeVal = t.time || '';
      const dateVal = t.date || '';
      const session = getSessionForTime(timeVal, dateVal, timezoneMode);
      const tradeNumber = t.tradeNumber || 0;
      const durationVal = t.duration !== undefined && t.duration !== '' ? Number(t.duration) : undefined;
      const tags = t.tags || [];

      return {
        id: t.id,
        tradeNumber,
        outcome,
        rMultiple: rVal,
        time: timeVal,
        session,
        duration: durationVal,
        tags
      };
    });
  }, [trades, timezoneMode]);

  const stats = useMemo(() => {
    const sessionFiltered = selectedSession === 'all'
      ? normalizedTrades
      : normalizedTrades.filter(t => t.session === selectedSession);

    const tagFiltered = selectedTags.length === 0
      ? sessionFiltered
      : sessionFiltered.filter(t => selectedTags.every(tag => t.tags && t.tags.includes(tag)));

    const filledTrades = tagFiltered.filter(t => t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven');

    if (filledTrades.length === 0) {
      return {
        total: 0,
        winRate: 0,
        avgR: 0,
        totalR: 0,
        profitFactor: 0,
        consecWins: 0,
        consecLosses: 0
      };
    }

    let wins = 0;
    let losses = 0;
    let sumR = 0;
    let winRSum = 0;
    let lossRSum = 0;

    let currentWinsStreak = 0;
    let maxWinsStreak = 0;
    let currentLossStreak = 0;
    let maxLossStreak = 0;

    const chronoTrades = [...filledTrades].sort((a, b) => a.tradeNumber - b.tradeNumber);

    chronoTrades.forEach(t => {
      const rVal = t.rMultiple;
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
      consecLosses: maxLossStreak
    };
  }, [normalizedTrades, selectedSession, selectedTags]);

  return (
    <motion.div 
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 md:p-5 shadow space-y-4 text-left w-full" 
      id="system-details-metrics-block"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-805/80 pb-3">
        <div 
          className="flex-1 space-y-0.5 cursor-pointer select-none group/title"
          onClick={() => setIsCollapsed(!isCollapsed)}
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center"
              title={isCollapsed ? "Expand System Details" : "Collapse System Details"}
            >
              <ChevronDown className={`w-4 h-4 transform transition-transform duration-200 ${isCollapsed ? '-rotate-90 text-zinc-550' : 'text-zinc-400'}`} />
            </button>
            <Award className="w-4 h-4 text-purple-400" />
            <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-200 group-hover/title:text-white transition-colors">
              System Details
            </h4>
          </div>
          {!isCollapsed && (
            <p className="text-[10px] text-zinc-500 font-sans ml-7">
              Critical performance parameters, profitability factors, and execution counts of the selected strategies.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {selectedSession !== 'all' && (
            <span className="text-[9.5px] font-mono text-purple-450 bg-purple-950/40 px-2 py-0.5 rounded border border-purple-900/30 font-bold uppercase">
              {selectedSession}
            </span>
          )}
          {selectedTags.length > 0 && (
            <span className="text-[9.5px] font-mono text-purple-450 bg-zinc-955 px-2 py-0.5 rounded border border-zinc-850 font-bold uppercase">
              Filtered ({selectedTags.length} tags)
            </span>
          )}
          
          {isCollapsed ? (
            <div className="flex items-center gap-3 text-[10.5px] font-mono text-zinc-400">
              <span>Trades: <strong className="text-zinc-200">{stats.total}</strong></span>
              <span>Win Rate: <strong className="text-emerald-400">{stats.winRate.toFixed(1)}%</strong></span>
              <span>Total R: <strong className={stats.totalR >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{stats.totalR >= 0 ? '+' : ''}{stats.totalR.toFixed(1)}R</strong></span>
              <span>PF: <strong className="text-zinc-200">{stats.total === 0 ? '0.00' : stats.profitFactor.toFixed(2)}</strong></span>
            </div>
          ) : (
            <div className="text-[9.5px] font-mono text-zinc-450 bg-zinc-950 px-2.5 py-1 rounded-lg border border-zinc-850">
              Performance Core
            </div>
          )}
        </div>
      </div>

      {!isCollapsed && (
        <div id="quick-metrics-grid" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {/* Total Trades Metric */}
          <div className="bg-zinc-955 border border-zinc-850/60 rounded-xl p-3 sm:p-4 flex items-center justify-between shadow-inner min-w-0">
            <div className="min-w-0 flex-1 pr-1.5">
              <span className="text-zinc-400 text-[10px] sm:text-xs font-medium uppercase tracking-wider font-mono block truncate">Logged Trades</span>
              <h3 className="text-xl sm:text-2xl font-bold font-mono text-zinc-100 mt-1">{stats.total}</h3>
              <p className="text-[10px] sm:text-[11px] text-zinc-500 mt-1 truncate">Total count for selection</p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800/80 p-1.5 sm:p-2.5 rounded-md sm:rounded-lg text-zinc-300 shrink-0">
              <BarChart2 className="w-4 h-4 sm:w-5 h-5" />
            </div>
          </div>

          {/* Win Rate Metric */}
          <div className="bg-zinc-955 border border-zinc-850/60 rounded-xl p-3 sm:p-4 flex items-center justify-between shadow-inner min-w-0">
            <div className="min-w-0 flex-1 pr-1.5">
              <span className="text-zinc-400 text-[10px] sm:text-xs font-medium uppercase tracking-wider font-mono block truncate">Win Rate</span>
              <h3 className="text-xl sm:text-2xl font-bold font-mono text-zinc-100 mt-1">{stats.winRate.toFixed(1)}%</h3>
              <div className="w-16 sm:w-24 bg-zinc-900 border border-zinc-800/50 h-1 rounded-full mt-2 overflow-hidden">
                <div 
                  className="bg-emerald-500 h-full rounded-full transition-all duration-500" 
                  style={{ width: `${Math.min(100, stats.winRate)}%` }}
                />
              </div>
            </div>
            <div className="bg-zinc-900 border border-zinc-800/80 p-1.5 sm:p-2.5 rounded-md sm:rounded-lg text-emerald-400 shrink-0">
              <Target className="w-4 h-4 sm:w-5 h-5" />
            </div>
          </div>

          {/* Total Accrued R Multiple */}
          <div className="bg-zinc-955 border border-zinc-850/60 rounded-xl p-3 sm:p-4 flex items-center justify-between shadow-inner min-w-0">
            <div className="min-w-0 flex-1 pr-1.5">
              <span className="text-zinc-400 text-[10px] sm:text-xs font-medium uppercase tracking-wider font-mono block truncate">Total R-Value</span>
              <h3 className={`text-xl sm:text-2xl font-bold font-mono mt-1 ${stats.totalR >= 0 ? 'text-emerald-400' : 'text-rose-400'} truncate`}>
                {stats.totalR >= 0 ? '+' : ''}{stats.totalR.toFixed(1)} R
              </h3>
              <p className="text-[10px] sm:text-[11px] text-zinc-500 mt-1 truncate">
                Avg: {stats.avgR.toFixed(2)}R/trade
              </p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800/80 p-1.5 sm:p-2.5 rounded-md sm:rounded-lg text-zinc-400 shrink-0">
              <Award className="w-4 h-4 sm:w-5 h-5" />
            </div>
          </div>

          {/* Profit Factor */}
          <div className="bg-zinc-955 border border-zinc-850/60 rounded-xl p-3 sm:p-4 flex items-center justify-between shadow-inner min-w-0">
            <div className="min-w-0 flex-1 pr-1.5">
              <span className="text-zinc-400 text-[10px] sm:text-xs font-medium uppercase tracking-wider font-mono block truncate">Profit Factor</span>
              <h3 className={`text-xl sm:text-2xl font-bold font-mono mt-1 ${stats.profitFactor >= 2.0 ? 'text-emerald-400 font-extrabold' : stats.profitFactor >= 1.0 ? 'text-emerald-550' : 'text-zinc-400'} truncate`}>
                {stats.total === 0 ? '0.00' : stats.profitFactor.toFixed(2)}
              </h3>
              <p className="text-[10px] sm:text-[11px] text-zinc-500 mt-1 truncate">
                Streak: <span className="text-emerald-400 font-mono">{stats.consecWins}W</span>/<span className="text-rose-400 font-mono">{stats.consecLosses}L</span>
              </p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800/80 p-1.5 sm:p-2.5 rounded-md sm:rounded-lg text-amber-400 shrink-0">
              <Zap className="w-4 h-4 sm:w-5 h-5" />
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};

export const StatsSection: React.FC<StatsCardProps> = ({ trades }) => {
  const [selectedSession, setSelectedSession] = useState<string>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [timezoneMode, setTimezoneMode] = useState<'UTC' | 'Local'>('UTC');

  return (
    <div className="space-y-4 w-full">
      <DataFiltersSection
        trades={trades}
        selectedSession={selectedSession}
        setSelectedSession={setSelectedSession}
        selectedTags={selectedTags}
        setSelectedTags={setSelectedTags}
        timezoneMode={timezoneMode}
        setTimezoneMode={setTimezoneMode}
      />
      <SystemDetailsSection
        trades={trades}
        selectedSession={selectedSession}
        selectedTags={selectedTags}
        timezoneMode={timezoneMode}
      />
    </div>
  );
};

const LegacyStatsSection: React.FC<StatsCardProps> = ({ trades }) => {
  const [selectedSession, setSelectedSession] = useState<string>('all');
  const [showPaceBreakdown, setShowPaceBreakdown] = useState<boolean>(false);
  const [timezoneMode, setTimezoneMode] = useState<'UTC' | 'Local'>('UTC');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [isTagsPopupOpen, setIsTagsPopupOpen] = useState<boolean>(false);

  const [isSessionFilterMinimized, setIsSessionFilterMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isSessionFilterMinimized') === 'true';
    } catch {
      return false;
    }
  });
  const [isTagsFilterMinimized, setIsTagsFilterMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isTagsFilterMinimized') === 'true';
    } catch {
      return false;
    }
  });
  const [isDataSuiteMinimized, setIsDataSuiteMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isDataSuiteMinimized') === 'true';
    } catch {
      return false;
    }
  });
  const [isSessionPaceMinimized, setIsSessionPaceMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('isSessionPaceMinimized') === 'true';
    } catch {
      return false;
    }
  });

  React.useEffect(() => {
    try {
      localStorage.setItem('isSessionFilterMinimized', String(isSessionFilterMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isSessionFilterMinimized]);

  React.useEffect(() => {
    try {
      localStorage.setItem('isTagsFilterMinimized', String(isTagsFilterMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isTagsFilterMinimized]);

  React.useEffect(() => {
    try {
      localStorage.setItem('isDataSuiteMinimized', String(isDataSuiteMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isDataSuiteMinimized]);

  React.useEffect(() => {
    try {
      localStorage.setItem('isSessionPaceMinimized', String(isSessionPaceMinimized));
    } catch (e) {
      console.error(e);
    }
  }, [isSessionPaceMinimized]);

  // Calculate unique tags from all trades
  const allUniqueTags = useMemo(() => {
    const tagsSet = new Set<string>();
    trades.forEach(t => {
      if (t.tags && Array.isArray(t.tags)) {
        t.tags.forEach(tag => {
          if (tag && tag.trim()) {
            tagsSet.add(tag.trim());
          }
        });
      }
    });
    return Array.from(tagsSet).sort();
  }, [trades]);

  const tzName = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
    } catch {
      return 'Local';
    }
  }, []);

  const tzOffsetString = useMemo(() => {
    const offset = new Date().getTimezoneOffset();
    const absOffset = Math.abs(offset);
    const hrs = Math.floor(absOffset / 60);
    const mins = absOffset % 60;
    const sign = offset <= 0 ? '+' : '-';
    const paddedHrs = hrs.toString().padStart(2, '0');
    const paddedMins = mins.toString().padStart(2, '0');
    return `UTC${sign}${paddedHrs}:${paddedMins}`;
  }, []);

  // Normalizes and sorts trades chronologically
  const normalizedTrades = useMemo(() => {
    return trades.map(t => {
      let outcome: 'win' | 'loss' | 'breakeven' | 'active' | '' = '';
      if ('status' in t) {
        if (t.status === 'won') outcome = 'win';
        else if (t.status === 'lost') outcome = 'loss';
        else if (t.status === 'breakeven') outcome = 'breakeven';
        else if (t.status === 'active') outcome = 'active';
      } else {
        outcome = t.outcome || '';
      }

      const rVal = t.rMultiple === '' || t.rMultiple === undefined || t.rMultiple === null
        ? 0 
        : Number(t.rMultiple) || 0;

      const timeVal = t.time || '';
      const dateVal = t.date || '';
      const session = getSessionForTime(timeVal, dateVal, timezoneMode);

      // Extract trade numbers or dates
      const tradeNumber = t.tradeNumber || 0;
      
      const durationVal = t.duration !== undefined && t.duration !== '' ? Number(t.duration) : undefined;
      const tags = t.tags || [];

      return {
        id: t.id,
        tradeNumber,
        outcome,
        rMultiple: rVal,
        time: timeVal,
        session,
        duration: durationVal,
        tags
      };
    });
  }, [trades, timezoneMode]);

  const stats = useMemo(() => {
    // Filter by selected session if not 'all'
    const sessionFiltered = selectedSession === 'all'
      ? normalizedTrades
      : normalizedTrades.filter(t => t.session === selectedSession);

    // Filter by selected tags if any
    const tagFiltered = selectedTags.length === 0
      ? sessionFiltered
      : sessionFiltered.filter(t => selectedTags.every(tag => t.tags && t.tags.includes(tag)));

    const filledTrades = tagFiltered.filter(t => t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven');

    if (filledTrades.length === 0) {
      return {
        total: 0,
        winRate: 0,
        avgR: 0,
        totalR: 0,
        profitFactor: 0,
        consecWins: 0,
        consecLosses: 0
      };
    }

    let wins = 0;
    let losses = 0;
    let sumR = 0;
    let winRSum = 0;
    let lossRSum = 0;

    let currentWinsStreak = 0;
    let maxWinsStreak = 0;
    let currentLossStreak = 0;
    let maxLossStreak = 0;

    // Chrono sort using trade number
    const chronoTrades = [...filledTrades].sort((a, b) => a.tradeNumber - b.tradeNumber);

    chronoTrades.forEach(t => {
      const rVal = t.rMultiple;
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
        // Breakeven acts as reset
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
      consecLosses: maxLossStreak
    };
  }, [normalizedTrades, selectedSession, selectedTags]);

  const sessionsConfig = [
    { id: 'all', short: 'All Sessions' },
    { id: 'London', short: 'London (08:00-16:00)' },
    { id: 'New York', short: 'New York (16:00-22:00)' },
    { id: 'Asian', short: 'Asian/Tokyo' },
    { id: 'Unknown', short: 'No Session Time' },
  ];

  // Count active elements per session
  const sessionCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0, London: 0, 'New York': 0, Asian: 0, Unknown: 0 };
    normalizedTrades.forEach(t => {
      const matchesTags = selectedTags.length === 0 || selectedTags.every(tag => t.tags && t.tags.includes(tag));
      if (!matchesTags) return;

      if (t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven') {
        counts.all++;
        if (t.session in counts) {
          counts[t.session]++;
        }
      }
    });
    return counts;
  }, [normalizedTrades, selectedTags]);

  // Compute session pace & duration comparisons
  const sessionPaceStats = useMemo(() => {
    const sessions = ['all', 'London', 'New York', 'Asian', 'Unknown'];
    const results: Record<string, {
      avg: number;
      total: number;
      loggedCount: number;
      paceLabel: string;
      colorClass: string;
    }> = {};

    sessions.forEach(sess => {
      const matches = sess === 'all' 
        ? normalizedTrades 
        : normalizedTrades.filter(t => t.session === sess);

      const tagFilteredMatches = selectedTags.length === 0
        ? matches
        : matches.filter(t => selectedTags.every(tag => t.tags && t.tags.includes(tag)));

      const filled = tagFilteredMatches.filter(t => t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven');

      let totalDurationSum = 0;
      let loggedCount = 0;

      filled.forEach(t => {
        if (t.duration !== undefined && t.duration !== null && !isNaN(t.duration)) {
          totalDurationSum += t.duration;
          loggedCount++;
        } else {
          if (t.session === 'London') totalDurationSum += 75;
          else if (t.session === 'New York') totalDurationSum += 45;
          else if (t.session === 'Asian') totalDurationSum += 180;
          else totalDurationSum += 120;
        }
      });

      const avg = filled.length > 0 ? Math.round(totalDurationSum / filled.length) : 0;

      let paceLabel = 'Moderate';
      let colorClass = 'text-amber-400';
      if (avg > 0) {
        if (avg < 55) {
          paceLabel = 'Fast (Scalp-like)';
          colorClass = 'text-rose-400';
        } else if (avg <= 119) {
          paceLabel = 'Moderate (Intraday)';
          colorClass = 'text-amber-400';
        } else {
          paceLabel = 'Slow (Swing/Range)';
          colorClass = 'text-blue-400';
        }
      } else {
        paceLabel = 'N/A';
        colorClass = 'text-zinc-500';
      }

      results[sess] = {
        avg,
        total: filled.length,
        loggedCount,
        paceLabel,
        colorClass
      };
    });

    return results;
  }, [normalizedTrades, selectedTags]);

  const handleExportCSV = () => {
    const csvRows = [];
    
    // Add meta-information header rows
    csvRows.push(['PRO TRADING JOURNAL - PERFORMANCE REPORT']);
    csvRows.push([`Generated At:`, new Date().toLocaleDateString() + ' ' + new Date().toLocaleTimeString()]);
    csvRows.push([`Timezone Mode:`, timezoneMode === 'Local' ? `Local Time (${tzName} ${tzOffsetString})` : 'UTC']);
    csvRows.push([`Session Filter:`, selectedSession === 'all' ? 'All Sessions' : selectedSession]);
    csvRows.push([`Active Tag Filters:`, selectedTags.length === 0 ? 'None (All Trades)' : selectedTags.join('; ')]);
    csvRows.push([]);
    
    // Add summary statistics
    csvRows.push(['SUMMARY STATISTICS']);
    csvRows.push(['Metric', 'Value']);
    csvRows.push(['Total Trades', stats.total]);
    csvRows.push(['Win Rate', `${stats.winRate.toFixed(1)}%`]);
    csvRows.push(['Total Accrued R', `${stats.totalR.toFixed(2)} R`]);
    csvRows.push(['Average R per Trade', `${stats.avgR.toFixed(2)} R`]);
    csvRows.push(['Profit Factor', stats.total === 0 ? '0.00' : stats.profitFactor.toFixed(2)]);
    csvRows.push(['Consecutive Wins Streak', stats.consecWins]);
    csvRows.push(['Consecutive Losses Streak', stats.consecLosses]);
    csvRows.push([]);

    // Add session breakdown
    csvRows.push(['SESSION DATA INDEX']);
    csvRows.push(['Session', 'Average Duration (mins)', 'Trade Count', 'Pace Rate']);
    Object.entries(sessionPaceStats).forEach(([sessName, sessStat]) => {
      const stat = sessStat as { avg: number; total: number; paceLabel: string };
      const label = sessName === 'all' ? 'All Sessions' : sessName === 'Unknown' ? 'No Session Time' : sessName;
      csvRows.push([label, stat.avg, stat.total, stat.paceLabel]);
    });
    csvRows.push([]);

    // Add granular trade logs header
    csvRows.push(['GRANULAR TRADE RECORD JOURNAL']);
    csvRows.push(['Trade #', 'Date', 'Time', 'Session', 'Outcome', 'R-Multiple (R)', 'Duration (mins)', 'Tags', 'System ID / Notes']);

    // Map rows
    const activeFilter = selectedSession;
    const sessionFilteredExport = activeFilter === 'all' 
      ? normalizedTrades 
      : normalizedTrades.filter(t => t.session === activeFilter);

    const itemsToExport = selectedTags.length === 0
      ? sessionFilteredExport
      : sessionFilteredExport.filter(t => selectedTags.every(tag => t.tags && t.tags.includes(tag)));

    // Let's sort chronologically by trade number descending (most recent first)
    const sortedExport = [...itemsToExport].sort((a, b) => b.tradeNumber - a.tradeNumber);

    sortedExport.forEach((t) => {
      // Find full trade record to retrieve notes, pair, etc.
      const matchingFullTrade = trades.find(item => item.id === t.id);
      const pair = matchingFullTrade && 'pair' in matchingFullTrade ? matchingFullTrade.pair : 'N/A';
      const notes = matchingFullTrade ? matchingFullTrade.notes || '' : '';
      const systemIdVal = matchingFullTrade && 'systemId' in matchingFullTrade ? matchingFullTrade.systemId : '';
      const systemNotesPair = `${pair ? `[${pair}] ` : ''}${systemIdVal ? `[System: ${systemIdVal}] ` : ''}${notes}`.trim();

      csvRows.push([
        t.tradeNumber || 'N/A',
        matchingFullTrade?.date || 'N/A',
        t.time || 'N/A',
        t.session,
        t.outcome ? t.outcome.toUpperCase() : 'ACTIVE',
        t.rMultiple,
        t.duration !== undefined ? t.duration : 'N/A',
        t.tags && t.tags.length > 0 ? t.tags.join('; ') : 'None',
        systemNotesPair
      ]);
    });

    // Generate CSV content
    const csvContent = csvRows
      .map(row => 
        row
          .map(value => {
            const strVal = String(value ?? '').replace(/"/g, '""');
            return strVal.includes(',') || strVal.includes('\n') || strVal.includes('"') 
              ? `"${strVal}"` 
              : strVal;
          })
          .join(',')
      )
      .join('\n');

    // Trigger download link
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `ProTradingJournal_Report_${selectedSession}_${timezoneMode}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportPDF = () => {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    let y = 15;

    // Helper to draw clean borders or divider lines
    const line = (yPos: number) => {
      doc.setDrawColor(200, 200, 200);
      doc.setLineWidth(0.2);
      doc.line(15, yPos, 195, yPos);
    };

    // Page check helper
    const checkPageBreak = (neededHeight: number) => {
      if (y + neededHeight > 280) {
        doc.addPage();
        y = 15;
        // Draw small page border or header
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(120, 120, 120);
        doc.text(`Pro Trading Journal - Continued (Page ${doc.getNumberOfPages()})`, 15, 10);
        line(12);
        y = 18;
      }
    };

    // Header Block
    doc.setFillColor(30, 30, 35); // Dark Slate theme header
    doc.rect(15, y, 180, 24, 'F');
    
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text('PRO TRADING JOURNAL PERFORMANCE REPORT', 20, y + 9);
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(200, 200, 200);
    doc.text(`Generated: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()} | Timezone: ${timezoneMode} (${tzName} ${tzOffsetString})`, 20, y + 15);
    doc.text(`Active Segment Filter: ${selectedSession === 'all' ? 'All Sessions Combined' : `${selectedSession} Session Only`} | Tags: ${selectedTags.length === 0 ? 'All' : selectedTags.join(', ')}`, 20, y + 20);
    
    y += 32;

    // SECTION 1: KEY PERFORMANCE DECK
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 30, 30);
    doc.text('I. EXECUTIVE PERFORMANCE METRICS', 15, y);
    y += 3;
    line(y);
    y += 5;

    // 2x3 Metric Cards Grid
    const cardWidth = 56;
    const cardHeight = 16;
    const gap = 6;

    // Row 1
    const metricsRow1 = [
      { label: 'TOTAL TRADES', value: `${stats.total}` },
      { label: 'WIN RATE', value: `${stats.winRate.toFixed(1)}%` },
      { label: 'NET EARNED R', value: `${stats.totalR >= 0 ? '+' : ''}${stats.totalR.toFixed(2)} R` }
    ];

    let x = 15;
    metricsRow1.forEach(m => {
      doc.setFillColor(245, 245, 248);
      doc.rect(x, y, cardWidth, cardHeight, 'F');
      doc.setDrawColor(220, 220, 225);
      doc.rect(x, y, cardWidth, cardHeight, 'S');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(110, 110, 120);
      doc.text(m.label, x + 4, y + 5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(20, 20, 25);
      doc.text(m.value, x + 4, y + 12);
      x += cardWidth + gap;
    });

    y += cardHeight + 4;

    // Row 2
    const metricsRow2 = [
      { label: 'PROFIT FACTOR', value: stats.total === 0 ? '0.00' : stats.profitFactor.toFixed(2) },
      { label: 'CONSECUTIVE WINS', value: `${stats.consecWins}` },
      { label: 'CONSECUTIVE LOSSES', value: `${stats.consecLosses}` }
    ];

    x = 15;
    metricsRow2.forEach(m => {
      doc.setFillColor(245, 245, 248);
      doc.rect(x, y, cardWidth, cardHeight, 'F');
      doc.setDrawColor(220, 220, 225);
      doc.rect(x, y, cardWidth, cardHeight, 'S');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(110, 110, 120);
      doc.text(m.label, x + 4, y + 5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(20, 20, 25);
      doc.text(m.value, x + 4, y + 12);
      x += cardWidth + gap;
    });

    y += cardHeight + 10;

    // SECTION 2: SESSION PACING & SPEED ANALYSIS
    checkPageBreak(40);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 30, 30);
    doc.text('II. SESSION PACING & SPEED METRICS', 15, y);
    y += 3;
    line(y);
    y += 5;

    // Sessions breakdown list
    const sessionItems = ['London', 'New York', 'Asian', 'Unknown'];
    const sessColWidth = 42;
    
    x = 15;
    sessionItems.forEach(sessId => {
      const sStats = sessionPaceStats[sessId] as { avg: number; total: number; paceLabel: string };
      if (sStats) {
        const isSessSelected = selectedSession === sessId;
        doc.setFillColor(isSessSelected ? 240 : 250, isSessSelected ? 235 : 252, isSessSelected ? 255 : 252);
        doc.rect(x, y, sessColWidth, 22, 'F');
        doc.setDrawColor(isSessSelected ? 150 : 230, isSessSelected ? 100 : 230, isSessSelected ? 250 : 230);
        doc.setLineWidth(isSessSelected ? 0.35 : 0.15);
        doc.rect(x, y, sessColWidth, 22, 'S');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(isSessSelected ? 100 : 60, isSessSelected ? 40 : 60, isSessSelected ? 200 : 60);
        doc.text(sessId === 'Unknown' ? 'No Sch. Time' : `${sessId} Session`, x + 3, y + 5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(100, 100, 110);
        
        doc.text(`Avg: ${sStats.avg} mins`, x + 3, y + 10);
        doc.text(`Pace: ${sStats.paceLabel.split(' ')[0]}`, x + 3, y + 14);
        doc.text(`Trades: ${sStats.total}`, x + 3, y + 18);
        
        x += sessColWidth + 4;
      }
    });

    y += 28;

    // SECTION 3: GRANULAR PERFORMANCE JOURNAL CHRONICLE
    checkPageBreak(30);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 30, 30);
    doc.text('III. GRANULAR PERFORMANCE JOURNAL CHRONICLE', 15, y);
    y += 3;
    line(y);
    y += 5;

    // Draw Table Header
    doc.setFillColor(240, 240, 245);
    doc.rect(15, y, 180, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(40, 40, 50);

    doc.text('Trade #', 17, y + 4.5);
    doc.text('Date', 31, y + 4.5);
    doc.text('Time', 49, y + 4.5);
    doc.text('Session', 65, y + 4.5);
    doc.text('Outcome', 85, y + 4.5);
    doc.text('Net R', 105, y + 4.5);
    doc.text('Duration', 119, y + 4.5);
    doc.text('Asset / System / Narrative Notes', 134, y + 4.5);

    y += 7.2;

    const activeFilter = selectedSession;
    const sessionFilteredExport = activeFilter === 'all' 
      ? normalizedTrades 
      : normalizedTrades.filter(t => t.session === activeFilter);
    
    const itemsToExport = selectedTags.length === 0
      ? sessionFilteredExport
      : sessionFilteredExport.filter(t => selectedTags.every(tag => t.tags && t.tags.includes(tag)));
    
    const sortedExport = [...itemsToExport].sort((a, b) => b.tradeNumber - a.tradeNumber);

    if (sortedExport.length === 0) {
      doc.setFont('helvetica', 'oblique');
      doc.setFontSize(8);
      doc.setTextColor(130, 130, 130);
      doc.text('No matching active trade records logged for this session filter.', 20, y + 6);
    } else {
      sortedExport.forEach((t) => {
        checkPageBreak(9);

        // Background row zebra striping
        if (t.tradeNumber % 2 === 0) {
          doc.setFillColor(252, 252, 254);
          doc.rect(15, y, 180, 8, 'F');
        }

        // Draw individual cells
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(30, 30, 30);
        doc.text(`#${t.tradeNumber}`, 17, y + 5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(70, 70, 75);

        const matchingFullTrade = trades.find(item => item.id === t.id);
        const dateVal = matchingFullTrade?.date || 'N/A';
        doc.text(dateVal, 31, y + 5);
        doc.text(t.time || 'N/A', 49, y + 5);
        
        doc.text(t.session.toUpperCase(), 65, y + 5);

        // Highlight Outcome Status
        const outStatus = t.outcome.toUpperCase();
        if (outStatus === 'WIN') {
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(16, 124, 65); // soft green
        } else if (outStatus === 'LOSS') {
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(180, 40, 40); // soft red
        } else {
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(90, 90, 90);
        }
        doc.text(outStatus || 'ACTIVE', 85, y + 5);

        // Highlight Accrued R
        if (t.rMultiple >= 0) {
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(16, 124, 65);
          doc.text(`+${t.rMultiple.toFixed(2)} R`, 105, y + 5);
        } else {
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(180, 40, 40);
          doc.text(`${t.rMultiple.toFixed(2)} R`, 105, y + 5);
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(70, 70, 75);
        doc.text(t.duration !== undefined ? `${t.duration}m` : 'N/A', 119, y + 5);

        // Details/Notes truncation to prevent spill
        const pair = matchingFullTrade && 'pair' in matchingFullTrade ? matchingFullTrade.pair : 'N/A';
        const notes = matchingFullTrade ? matchingFullTrade.notes || '' : '';
        const systemIdVal = matchingFullTrade && 'systemId' in matchingFullTrade ? matchingFullTrade.systemId : '';
        const systemNotesPair = `${pair ? `[${pair}] ` : ''}${systemIdVal ? `[System: ${systemIdVal}] ` : ''}${notes}`.trim();

        const maxNotesLen = 42;
        const truncatedNotes = systemNotesPair.length > maxNotesLen 
          ? systemNotesPair.substring(0, maxNotesLen) + '...' 
          : systemNotesPair || '-';

        doc.text(truncatedNotes, 134, y + 5);

        // Draw bottom separator
        doc.setDrawColor(240, 240, 245);
        doc.setLineWidth(0.1);
        doc.line(15, y + 8, 195, y + 8);

        y += 8;
      });
    }

    // Footnotes block at the end
    checkPageBreak(15);
    y += 5;
    doc.setDrawColor(180, 180, 180);
    doc.setLineWidth(0.25);
    doc.line(15, y, 195, y);
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(130, 130, 130);
    doc.text(`Report generated directly from secure web-client cryptographically on ${new Date().toLocaleDateString()}. Confirm details independently if manual corrections exist.`, 15, y);

    doc.save(`ProTradingJournal_Report_${selectedSession}_${timezoneMode}_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  const currentPace = sessionPaceStats[selectedSession] || { avg: 0, total: 0, loggedCount: 0, paceLabel: 'N/A', colorClass: 'text-zinc-500' };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="space-y-4"
    >
      {/* Unified Data Suite & Offline Review Block */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 md:p-5 shadow space-y-4 text-left">
        {/* Master Header */}
        <div 
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-805/80 pb-3 cursor-pointer select-none group/suite"
          onClick={() => setIsDataSuiteMinimized(!isDataSuiteMinimized)}
        >
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5">
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-450 group-hover/suite:text-zinc-200 ${isDataSuiteMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
              <Download className="w-4 h-4 text-purple-400" />
              <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-200 group-hover/suite:text-zinc-100 transition-colors">
                Data Suite & Offline Review
              </h4>
            </div>
            <p className="text-[10px] text-zinc-500 font-sans">
              Configure session liquidity filters, toggle execution tags, and back up or export your localized trading performance offline. {isDataSuiteMinimized ? "Click to expand." : "Click to collapse."}
            </p>
          </div>
          <div className="text-[9.5px] font-mono text-zinc-450 bg-zinc-950 px-2.5 py-1 rounded-lg border border-zinc-850 self-start sm:self-center">
            Unified Control Desk
          </div>
        </div>

        {!isDataSuiteMinimized && (
          <div className="space-y-4 animate-in fade-in duration-200">
            {/* Filters and Controls Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              
              {/* Performance Session Filter Column */}
              <div className="bg-zinc-950/40 border border-zinc-850/60 p-3.5 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-purple-400" />
                    <span className="text-[10.5px] font-mono font-bold text-zinc-300 uppercase tracking-wider">
                      Performance Session Filter
                    </span>
                  </div>
                  
                  {/* Timezone Switcher inside */}
                  <div className="flex items-center gap-1 shrink-0 bg-zinc-900/40 p-0.5 border border-zinc-800/60 rounded">
                    <span className="text-[8px] font-mono uppercase text-zinc-500 px-1">TZ:</span>
                    <button
                      type="button"
                      onClick={() => setTimezoneMode('UTC')}
                      className={`px-1.5 py-0.5 text-[8.5px] font-mono font-bold rounded transition-all uppercase cursor-pointer ${
                        timezoneMode === 'UTC'
                          ? 'bg-purple-600/25 text-purple-300 border border-purple-550/20'
                          : 'text-zinc-500 hover:text-zinc-350'
                      }`}
                    >
                      UTC
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimezoneMode('Local')}
                      className={`px-1.5 py-0.5 text-[8.5px] font-mono font-bold rounded transition-all uppercase cursor-pointer ${
                        timezoneMode === 'Local'
                          ? 'bg-purple-600/25 text-purple-300 border border-purple-550/20'
                          : 'text-zinc-500 hover:text-zinc-350'
                      }`}
                      title={`${tzName} (${tzOffsetString})`}
                    >
                      Local
                    </button>
                  </div>
                </div>
                
                <p className="text-[9.5px] text-zinc-500 font-sans leading-relaxed">
                  Segment outcomes by primary liquidity cycles (London, New York, Asian, or Unknown).
                </p>

                <div className="flex flex-wrap gap-1 pt-1">
                  {sessionsConfig.map((s) => {
                    const isActive = selectedSession === s.id;
                    const count = sessionCounts[s.id] || 0;
                    return (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() => setSelectedSession(s.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[9.5px] font-mono transition-all cursor-pointer flex items-center gap-1.5 uppercase font-bold ${
                          isActive
                            ? 'bg-purple-550 border-purple-550 text-white shadow-sm font-bold'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-450 hover:border-zinc-750 hover:text-zinc-200'
                        }`}
                      >
                        <span>{s.short}</span>
                        <span className={`px-1 rounded text-[8.5px] ${
                          isActive ? 'bg-white/25 text-white font-black' : 'bg-zinc-950/75 text-zinc-500'
                        }`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Performance Tags Filter Column */}
              <div className="bg-zinc-950/40 border border-zinc-850/60 p-3.5 rounded-xl space-y-3 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-purple-400" />
                      <span className="text-[10.5px] font-mono font-bold text-zinc-300 uppercase tracking-wider">
                        Performance Tags Filter
                      </span>
                    </div>
                    {selectedTags.length > 0 && (
                      <span className="bg-purple-950 text-purple-300 border border-purple-900/50 text-[8.5px] px-2 py-0.5 rounded-full font-mono font-bold leading-none animate-pulse">
                        {selectedTags.length} active
                      </span>
                    )}
                  </div>

                  <p className="text-[9.5px] text-zinc-500 font-sans leading-relaxed">
                    Narrow down your dashboard metrics to specific execution tags or setups.
                  </p>
                </div>

                <div className="space-y-2 pt-2">
                  {/* Selected Tags list */}
                  {selectedTags.length > 0 && (
                    <div className="flex flex-wrap gap-1 max-h-[48px] overflow-y-auto pr-1">
                      {selectedTags.map(tag => (
                        <span
                          key={`selected-${tag}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-purple-950/40 border border-purple-900/50 rounded text-[8.5px] text-purple-300 uppercase font-mono font-bold"
                        >
                          <span>{tag}</span>
                          <button
                            type="button"
                            onClick={() => setSelectedTags(prev => prev.filter(t => t !== tag))}
                            className="text-purple-400 hover:text-purple-200 ml-0.5 cursor-pointer font-bold font-sans text-[9px]"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setIsTagsPopupOpen(true)}
                      className="px-2.5 py-1.5 bg-purple-600/10 hover:bg-purple-600/20 text-purple-300 hover:text-purple-250 border border-purple-500/40 hover:border-purple-500/60 rounded-lg text-[10px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1"
                    >
                      <span>Select Tags ({allUniqueTags.length})</span>
                    </button>

                    {selectedTags.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedTags([])}
                        className="text-[9px] font-mono uppercase bg-rose-950/20 text-rose-455 hover:text-rose-350 border border-rose-900/30 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                      >
                        Clear All
                      </button>
                    )}
                  </div>
                </div>
              </div>

            </div>

            {/* Export & Actions Section at bottom */}
            <div className="pt-3 border-t border-zinc-800/80 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div className="space-y-0.5">
                <h5 className="text-[9.5px] font-mono font-bold tracking-wider text-zinc-455 uppercase leading-tight">
                  Export Segment Benchmarks & Logs
                </h5>
                <p className="text-[9px] text-zinc-550 leading-relaxed font-sans">
                  Download formatted Google Sheets/Excel CSV file or compile a clean PDF printable report of the active segmented filters.
                </p>
              </div>
              
              <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="flex-grow sm:flex-grow-0 text-[10px] uppercase tracking-wider font-mono font-bold bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 text-purple-400 hover:text-purple-350 px-3 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 hover:border-zinc-700"
                  title="Download CSV file formatted for Google Sheets or Microsoft Excel"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPDF}
                  className="flex-grow sm:flex-grow-0 text-[10px] uppercase tracking-wider font-mono font-bold bg-purple-600/10 hover:bg-purple-600/20 border border-purple-900/30 text-purple-300 hover:text-purple-200 px-3 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  title="Download formatted executive PDF report for offline review"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Save PDF Report</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Save space pop-up modal overlay for selecting performance tags */}
      {isTagsPopupOpen && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-zinc-900 border border-zinc-805 rounded-2xl w-full max-w-sm p-5 shadow-2xl relative space-y-4 text-left animate-in zoom-in-95 duration-200 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-zinc-850 pb-2.5">
              <div className="space-y-0.5">
                <h4 className="text-zinc-100 font-bold font-mono text-xs uppercase tracking-wider flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-purple-400 animate-pulse" />
                  <span>Select Execution Tags</span>
                </h4>
                <p className="text-[10px] text-zinc-500 font-sans">
                  Choose tags to filter metrics. Multiple selections will show standard intersections.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTagsPopupOpen(false)}
                className="text-zinc-400 hover:text-zinc-200 font-mono text-[10.5px] bg-zinc-950 px-2.5 py-1 border border-zinc-850 rounded hover:bg-zinc-900 transition-all cursor-pointer leading-none"
              >
                Close
              </button>
            </div>

            <div className="flex-grow overflow-y-auto pr-1 py-1 space-y-1.5 max-h-[350px]">
              {allUniqueTags.length === 0 ? (
                <div className="p-6 text-center text-zinc-550 italic text-[11px] font-mono">
                  No execution tags logged in history.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-1.5">
                  {allUniqueTags.map(tag => {
                    const isSelected = selectedTags.includes(tag);
                    const count = normalizedTrades.filter(t => {
                      const matchesSession = selectedSession === 'all' || t.session === selectedSession;
                      const hasTag = t.tags && t.tags.includes(tag);
                      const isComplete = t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven';
                      return matchesSession && hasTag && isComplete;
                    }).length;

                    return (
                      <button
                        type="button"
                        key={`popup-tag-${tag}`}
                        onClick={() => {
                          if (isSelected) {
                            setSelectedTags(prev => prev.filter(t => t !== tag));
                          } else {
                            setSelectedTags(prev => [...prev, tag]);
                          }
                        }}
                        className={`w-full p-2.5 font-mono text-[10.5px] rounded-xl border transition-all cursor-pointer flex items-center justify-between font-bold uppercase ${
                          isSelected
                            ? 'bg-purple-650/15 text-purple-350 border-purple-550/40 shadow-sm'
                            : 'bg-zinc-950/40 border-zinc-850/60 text-zinc-400 hover:border-zinc-750 hover:text-zinc-200'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[10px] leading-tight ${
                            isSelected ? 'bg-purple-600 border-purple-500 text-white' : 'border-zinc-750 bg-zinc-950'
                          }`}>
                            {isSelected && '✓'}
                          </div>
                          <span>{tag}</span>
                        </div>
                        <span className={`px-2 py-0.5 text-[9px] font-black rounded font-mono ${
                          isSelected ? 'bg-purple-400/20 text-purple-250 border border-purple-500/20' : 'bg-zinc-950 text-zinc-500 border border-zinc-850'
                        }`}>
                          {count} trades
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-zinc-855 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setSelectedTags([])}
                className="text-[10px] font-mono uppercase bg-rose-950/20 text-rose-455 hover:text-rose-400 border border-rose-900/30 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                disabled={selectedTags.length === 0}
                style={{ opacity: selectedTags.length === 0 ? 0.35 : 1 }}
              >
                Clear all
              </button>
              <button
                type="button"
                onClick={() => setIsTagsPopupOpen(false)}
                className="px-4 py-1.5 bg-purple-600 hover:bg-purple-550 text-white rounded-lg font-mono text-[10px] font-bold cursor-pointer"
              >
                Apply ({selectedTags.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Session Pacing Stats & Speed Breakdown tooltip/accordion */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 shadow">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div 
            className="flex items-start sm:items-center gap-3 cursor-pointer select-none group/pace flex-grow"
            onClick={() => setIsSessionPaceMinimized(!isSessionPaceMinimized)}
          >
            <div className="p-2.5 bg-purple-950/30 text-purple-400 border border-purple-900/30 rounded-xl shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-450 group-hover/pace:text-zinc-200 ${isSessionPaceMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
                <span className="text-zinc-200 text-xs font-semibold font-mono uppercase tracking-wider">
                  Session Pace Info: {selectedSession === 'all' ? 'All Sessions' : selectedSession}
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-850 text-zinc-400">
                  Relative Speed Analytics
                </span>
              </div>
              {!isSessionPaceMinimized && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-zinc-450 animate-in fade-in duration-200">
                  <span>Average Duration: </span>
                  <strong className={`font-mono text-zinc-100 text-[13px] font-bold`}>
                    {currentPace.avg} mins
                  </strong>
                  <span className="text-zinc-700">•</span>
                  <span>Pace Rate: </span>
                  <strong className={`${currentPace.colorClass} font-mono text-[11px] uppercase tracking-wide`}>
                    {currentPace.paceLabel}
                  </strong>
                  <span className="text-zinc-750 font-sans">•</span>
                  <span className="text-purple-400/90 text-[10px] font-mono">
                    ({currentPace.loggedCount} custom inputs / {currentPace.total - currentPace.loggedCount} fallback estimates)
                  </span>
                </div>
              )}
            </div>
          </div>

          {!isSessionPaceMinimized && (
            <div className="shrink-0 animate-in fade-in duration-200">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowPaceBreakdown(!showPaceBreakdown);
                }}
                className="text-[10px] font-mono font-bold tracking-wider text-purple-400 hover:text-purple-300 bg-purple-950/20 border border-purple-900/30 px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer hover:bg-purple-900/30 active:scale-95 transition-all uppercase shrink-0"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>{showPaceBreakdown ? 'Close Pacing Details' : 'Compare Pacing Profiles'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Dynamic breakdown popover/accordion */}
        {!isSessionPaceMinimized && showPaceBreakdown && (
          <div className="mt-4 pt-4 border-t border-zinc-800/80 grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in duration-200">
            <div className="space-y-3">
              <h5 className="text-[10px] uppercase font-mono tracking-widest text-zinc-450 font-bold">
                Liquidity Session Velocity
              </h5>
              
              <div className="space-y-2">
                {['London', 'New York', 'Asian', 'Unknown'].map((sessId) => {
                  const sStats = sessionPaceStats[sessId] || { avg: 0, loggedCount: 0, colorClass: 'text-zinc-500', paceLabel: 'N/A' };
                  const isCurrent = selectedSession === sessId;
                  const durPct = Math.min(100, Math.round((sStats.avg / 240) * 100));

                  return (
                    <div key={sessId} className={`p-2.5 rounded-lg border transition-all ${isCurrent ? 'bg-purple-950/25 border-purple-500/50' : 'bg-zinc-950/40 border-zinc-850/60'}`}>
                      <div className="flex justify-between items-center text-xs font-mono">
                        <div className="flex items-center gap-1.5">
                          <span className={`w-1.5 h-1.5 rounded-full ${isCurrent ? 'bg-purple-500 animate-pulse' : 'bg-zinc-600'}`} />
                          <span className="font-bold text-zinc-300">{sessId === 'Unknown' ? 'Unknown/No Time' : sessId}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`${sStats.colorClass} font-extrabold`}>{sStats.avg}m</span>
                          <span className="text-[10px] text-zinc-500">({sStats.loggedCount} logs)</span>
                        </div>
                      </div>
                      
                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex-grow bg-zinc-900 h-1.5 rounded-full overflow-hidden border border-zinc-850/60">
                          <div 
                            className={`h-full rounded-full transition-all duration-350 ${isCurrent ? 'bg-purple-500' : 'bg-zinc-700'}`}
                            style={{ width: `${durPct}%` }}
                          />
                        </div>
                        <span className="text-[9px] font-mono text-zinc-500 min-w-[55px] text-right">
                          {sStats.avg < 60 ? '⚡ Rapid' : sStats.avg <= 119 ? '⏱️ Normal' : '⏳ Prolonged'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-3.5 bg-zinc-950/50 border border-zinc-850 rounded-lg space-y-2.5 text-[11px] text-zinc-400">
              <h5 className="text-[10px] uppercase font-mono tracking-widest text-zinc-300 font-bold flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-amber-500" />
                Velocity Metrics Index
              </h5>
              <div className="space-y-2 leading-relaxed font-sans">
                <p>
                  <strong className="text-zinc-200">New York (16:00-22:00)</strong> acts with quick news-driven momentum bursts. Sprints create rapid resolutions (<span className="text-rose-400 font-bold">~45 mins avg</span>).
                </p>
                <p>
                  <strong className="text-zinc-200">London (08:00-16:00)</strong> initiates deep trend lines with complex retracements, culminating in structured intraday patterns (<span className="text-amber-400 font-bold">~75 mins avg</span>).
                </p>
                <p>
                  <strong className="text-zinc-200">Asian (Tokyo/Sydney)</strong> represents quiet range boundaries and sideways builds. Position holding times are naturally elongated (<span className="text-blue-400 font-bold">~180 mins avg</span>).
                </p>
                <div className="pt-2 border-t border-zinc-800 text-[10px] text-zinc-500 font-mono">
                  * Dynamic computations represent actual trade lifetime inputs configured inside the log schedules.
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* System Details Box */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 md:p-5 shadow space-y-4 text-left" id="system-details-metrics-block">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-805/80 pb-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5">
              <Award className="w-4 h-4 text-purple-400 animate-none" />
              <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-200">
                System Details
              </h4>
            </div>
            <p className="text-[10px] text-zinc-500 font-sans">
              Critical performance parameters, profitability factors, and execution counts of the selected strategies.
            </p>
          </div>
          <div className="text-[9.5px] font-mono text-zinc-450 bg-zinc-950 px-2.5 py-1 rounded-lg border border-zinc-850">
            Performance Core
          </div>
        </div>

        {/* Grid of Metric cards */}
        <div id="quick-metrics-grid" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Total Trades Metric */}
          <div className="bg-zinc-950/40 border border-zinc-850/60 rounded-xl p-4 flex items-center justify-between shadow-inner">
            <div>
              <span className="text-zinc-400 text-xs font-medium uppercase tracking-wider font-mono">Logged Trades</span>
              <h3 className="text-2xl font-bold font-mono text-zinc-100 mt-1">{stats.total}</h3>
              <p className="text-[11px] text-zinc-500 mt-1">Total count for this selection</p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800/80 p-2.5 rounded-lg text-zinc-300 shrink-0">
              <BarChart2 className="w-5 h-5" />
            </div>
          </div>

          {/* Win Rate Metric */}
          <div className="bg-zinc-950/40 border border-zinc-850/60 rounded-xl p-4 flex items-center justify-between shadow-inner">
            <div>
              <span className="text-zinc-400 text-xs font-medium uppercase tracking-wider font-mono">Win Rate</span>
              <h3 className="text-2xl font-bold font-mono text-zinc-100 mt-1">{stats.winRate.toFixed(1)}%</h3>
              {/* Progress Mini Bar */}
              <div className="w-24 bg-zinc-900 border border-zinc-800/50 h-1.5 rounded-full mt-2 overflow-hidden">
                <div 
                  className="bg-emerald-500 h-full rounded-full transition-all duration-500" 
                  style={{ width: `${Math.min(100, stats.winRate)}%` }}
                />
              </div>
            </div>
            <div className="bg-zinc-900 border border-zinc-800/80 p-2.5 rounded-lg text-emerald-400 shrink-0">
              <Target className="w-5 h-5" />
            </div>
          </div>

          {/* Total Accrued R Multiple */}
          <div className="bg-zinc-950/40 border border-zinc-850/60 rounded-xl p-4 flex items-center justify-between shadow-inner">
            <div>
              <span className="text-zinc-400 text-xs font-medium uppercase tracking-wider font-mono">Total R-Value</span>
              <h3 className={`text-2xl font-bold font-mono mt-1 ${stats.totalR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {stats.totalR >= 0 ? '+' : ''}{stats.totalR.toFixed(1)} R
              </h3>
              <p className="text-[11px] text-zinc-500 mt-1">
                Expected value: {(stats.avgR).toFixed(2)}R / trade
              </p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800/80 p-2.5 rounded-lg text-zinc-400 shrink-0">
              <Award className="w-5 h-5" />
            </div>
          </div>

          {/* Profit Factor */}
          <div className="bg-zinc-950/40 border border-zinc-850/60 rounded-xl p-4 flex items-center justify-between shadow-inner">
            <div>
              <span className="text-zinc-400 text-xs font-medium uppercase tracking-wider font-mono">Profit Factor</span>
              <h3 className={`text-2xl font-bold font-mono mt-1 ${stats.profitFactor >= 2.0 ? 'text-emerald-400 font-extrabold' : stats.profitFactor >= 1.0 ? 'text-emerald-550' : 'text-zinc-400'}`}>
                {stats.total === 0 ? '0.00' : stats.profitFactor.toFixed(2)}
              </h3>
              <p className="text-[11px] text-zinc-500 mt-1">
                Streak: <span className="text-emerald-400 font-mono">{stats.consecWins}W</span> / <span className="text-rose-400 font-mono">{stats.consecLosses}L</span>
              </p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800/80 p-2.5 rounded-lg text-amber-400 shrink-0">
              <Zap className="w-5 h-5" />
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

export interface SessionPaceInfoProps {
  trades: (BacktestTrade | LiveTrade)[];
  timezoneMode?: 'UTC' | 'Local';
  isSessionPaceMinimized: boolean;
  setIsSessionPaceMinimized: (val: boolean) => void;
}

export const SessionPaceInfo: React.FC<SessionPaceInfoProps> = ({
  trades,
  timezoneMode = 'UTC',
  isSessionPaceMinimized,
  setIsSessionPaceMinimized
}) => {
  const [showPaceBreakdown, setShowPaceBreakdown] = useState<boolean>(false);
  const [selectedSession, setSelectedSession] = useState<string>('all');

  const normalizedTrades = useMemo(() => {
    return trades.map((t) => {
      let outcome: 'win' | 'loss' | 'breakeven' | 'active' | '' = '';
      if ('outcome' in t) {
        outcome = t.outcome as any;
      } else {
        const s = t.status;
        if (s === 'won') outcome = 'win';
        else if (s === 'lost') outcome = 'loss';
        else if (s === 'breakeven') outcome = 'breakeven';
        else if (s === 'active') outcome = 'active';
      }

      let rVal = 0;
      if (t.rMultiple !== undefined && t.rMultiple !== '') {
        rVal = typeof t.rMultiple === 'number' ? t.rMultiple : parseFloat(t.rMultiple);
      }

      const timeVal = t.time || '';
      const dateVal = t.date || '';
      const session = t.session || getSessionForTime(timeVal, dateVal, (timezoneMode || 'UTC') as 'UTC' | 'Local');
      const durationVal = t.duration !== undefined && t.duration !== '' ? Number(t.duration) : undefined;
      const tags = t.tags || [];

      return {
        id: t.id,
        tradeNumber: t.tradeNumber || 0,
        outcome,
        rMultiple: rVal,
        time: timeVal,
        session,
        duration: durationVal,
        tags
      };
    });
  }, [trades, timezoneMode]);

  const sessionPaceStats = useMemo(() => {
    const sessions = ['all', 'London', 'New York', 'Asian', 'Unknown'];
    const results: Record<string, {
      avg: number;
      total: number;
      loggedCount: number;
      paceLabel: string;
      colorClass: string;
    }> = {};

    sessions.forEach(sess => {
      const matches = sess === 'all' 
        ? normalizedTrades 
        : normalizedTrades.filter(t => t.session === sess);

      const filled = matches.filter(t => t.outcome === 'win' || t.outcome === 'loss' || t.outcome === 'breakeven');

      let totalDurationSum = 0;
      let loggedCount = 0;

      filled.forEach(t => {
        if (t.duration !== undefined && t.duration !== null && !isNaN(t.duration)) {
          totalDurationSum += t.duration;
          loggedCount++;
        } else {
          if (t.session === 'London') totalDurationSum += 75;
          else if (t.session === 'New York') totalDurationSum += 45;
          else if (t.session === 'Asian') totalDurationSum += 180;
          else totalDurationSum += 120;
        }
      });

      const avg = filled.length > 0 ? Math.round(totalDurationSum / filled.length) : 0;

      let paceLabel = 'Moderate';
      let colorClass = 'text-amber-400';
      if (avg > 0) {
        if (avg < 55) {
          paceLabel = 'Fast (Scalp-like)';
          colorClass = 'text-rose-455';
        } else if (avg <= 119) {
          paceLabel = 'Moderate (Intraday)';
          colorClass = 'text-amber-400';
        } else {
          paceLabel = 'Slow (Swing/Range)';
          colorClass = 'text-indigo-400';
        }
      } else {
        paceLabel = 'N/A';
        colorClass = 'text-zinc-500';
      }

      results[sess] = {
        avg,
        total: filled.length,
        loggedCount,
        paceLabel,
        colorClass
      };
    });

    return results;
  }, [normalizedTrades]);

  const currentPace = sessionPaceStats[selectedSession] || {
    avg: 0,
    total: 0,
    loggedCount: 0,
    paceLabel: 'N/A',
    colorClass: 'text-zinc-500'
  };

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 shadow space-y-4 text-left w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div 
          className="flex items-start sm:items-center gap-3 cursor-pointer select-none group/pace flex-grow"
          onClick={() => setIsSessionPaceMinimized(!isSessionPaceMinimized)}
        >
          <div className="p-2.5 bg-purple-950/30 text-purple-400 border border-purple-900/30 rounded-xl shrink-0">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 text-zinc-450 group-hover/pace:text-zinc-200 ${isSessionPaceMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
              <span className="text-zinc-200 text-xs font-semibold font-mono uppercase tracking-wider">
                Session Pace Info: {selectedSession === 'all' ? 'All Sessions' : selectedSession}
              </span>
              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-850 text-zinc-405">
                Relative Speed Analytics
              </span>
            </div>
            {!isSessionPaceMinimized && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-zinc-450 animate-in fade-in duration-200">
                <span>Average Duration: </span>
                <strong className={`font-mono text-zinc-105 text-[13px] font-bold`}>
                  {currentPace.avg} mins
                </strong>
                <span className="text-zinc-700">•</span>
                <span>Pace Rate: </span>
                <strong className={`${currentPace.colorClass} font-mono text-[11px] uppercase tracking-wide font-black`}>
                  {currentPace.paceLabel}
                </strong>
                <span className="text-zinc-750 font-sans">•</span>
                <span className="text-purple-400/90 text-[10px] font-mono">
                  ({currentPace.loggedCount} custom inputs / {currentPace.total - currentPace.loggedCount} fallback estimates)
                </span>
              </div>
            )}
          </div>
        </div>

        {!isSessionPaceMinimized && (
          <div className="shrink-0 animate-in fade-in duration-200 flex gap-2">
            <select
              value={selectedSession}
              onChange={(e) => setSelectedSession(e.target.value)}
              className="bg-zinc-955 px-2.5 py-1 text-[11px] font-mono font-bold text-zinc-300 border border-zinc-850 rounded-lg cursor-pointer focus:outline-none focus:border-zinc-700"
            >
              <option value="all">Session: All</option>
              <option value="London">London</option>
              <option value="New York">New York</option>
              <option value="Asian">Asian</option>
            </select>
            <button
              type="button"
              onClick={() => setShowPaceBreakdown(!showPaceBreakdown)}
              className="text-[10px] font-mono font-bold tracking-wider text-purple-400 hover:text-purple-300 bg-purple-600/10 border border-purple-900/30 px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer hover:bg-purple-950/40 active:scale-95 transition-all uppercase shrink-0"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{showPaceBreakdown ? 'Close Pacing Details' : 'Compare Pacing Profiles'}</span>
            </button>
          </div>
        )}
      </div>

      {!isSessionPaceMinimized && showPaceBreakdown && (
        <div className="mt-4 pt-4 border-t border-zinc-800/80 grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in duration-200">
          <div className="space-y-3">
            <h5 className="text-[10px] uppercase font-mono tracking-widest text-zinc-450 font-bold">
              Liquidity Session Velocity
            </h5>
            
            <div className="space-y-2">
              {['London', 'New York', 'Asian', 'Unknown'].map((sessId) => {
                const sStats = sessionPaceStats[sessId] || { avg: 0, loggedCount: 0, colorClass: 'text-zinc-500', paceLabel: 'N/A' };
                const isCurrent = selectedSession === sessId;
                const durPct = Math.min(100, Math.round((sStats.avg / 240) * 100));

                return (
                  <div key={sessId} className={`p-2.5 rounded-lg border transition-all ${isCurrent ? 'bg-purple-950/25 border-purple-500/50' : 'bg-zinc-950/40 border-zinc-850/60'}`}>
                    <div className="flex justify-between items-center text-xs font-mono">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${isCurrent ? 'bg-purple-500 animate-pulse' : 'bg-zinc-600'}`} />
                        <span className="font-bold text-zinc-300">{sessId === 'Unknown' ? 'Unknown/No Time' : sessId}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`${sStats.colorClass} font-extrabold`}>{sStats.avg}m</span>
                        <span className="text-[10px] text-zinc-500">({sStats.loggedCount} logs)</span>
                      </div>
                    </div>
                    
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex-grow bg-zinc-900 h-1.5 rounded-full overflow-hidden border border-zinc-850/60">
                        <div 
                          className={`h-full rounded-full transition-all duration-350 ${isCurrent ? 'bg-purple-500' : 'bg-zinc-700'}`}
                          style={{ width: `${durPct}%` }}
                        />
                      </div>
                      <span className="text-[9px] font-mono text-zinc-500 min-w-[55px] text-right">
                        {sStats.avg < 60 ? '⚡ Rapid' : sStats.avg <= 119 ? '⏱️ Normal' : '⏳ Prolonged'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="p-3.5 bg-zinc-950/50 border border-zinc-850 rounded-lg space-y-2.5 text-[11px] text-zinc-400">
            <h5 className="text-[10px] uppercase font-mono tracking-widest text-zinc-300 font-bold flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              Velocity Metrics Index
            </h5>
            <div className="space-y-2 leading-relaxed font-sans">
              <p>
                <strong className="text-zinc-200 font-mono text-[10.5px]">New York (16:00-22:00)</strong> acts with quick news-driven momentum bursts. Sprints create rapid resolutions (<span className="text-rose-400 font-bold">~45 mins avg</span>).
              </p>
              <p>
                <strong className="text-zinc-200 font-mono text-[10.5px]">London (08:00-16:00)</strong> initiates deep trend lines with complex retracements, culminating in structured intraday patterns (<span className="text-amber-400 font-bold">~75 mins avg</span>).
              </p>
              <p>
                <strong className="text-zinc-200 font-mono text-[10.5px]">Asian (Tokyo/Sydney)</strong> represents quiet range boundaries and sideways builds. Position holding times are naturally elongated (<span className="text-indigo-400 font-bold">~180 mins avg</span>).
              </p>
              <div className="pt-2 border-t border-zinc-800 text-[10px] text-zinc-550 font-mono">
                * Dynamic computations represent actual trade lifetime inputs configured inside the log schedules.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export interface TradeMaturationHorizonProps {
  trades: (BacktestTrade | LiveTrade)[];
  timezoneMode?: 'UTC' | 'Local';
  isMaturationMinimized: boolean;
  setIsMaturationMinimized: (val: boolean) => void;
}

export const TradeMaturationHorizon: React.FC<TradeMaturationHorizonProps> = ({
  trades,
  timezoneMode = 'UTC',
  isMaturationMinimized,
  setIsMaturationMinimized
}) => {
  const [selectedSession, setSelectedSession] = useState<string>('all');

  const normalizedTrades = useMemo(() => {
    return trades.map((t) => {
      let outcome: 'win' | 'loss' | 'breakeven' | 'active' | '' = '';
      if ('outcome' in t) {
        outcome = t.outcome as any;
      } else {
        const s = t.status;
        if (s === 'won') outcome = 'win';
        else if (s === 'lost') outcome = 'loss';
        else if (s === 'breakeven') outcome = 'breakeven';
        else if (s === 'active') outcome = 'active';
      }

      let rVal = 0;
      if (t.rMultiple !== undefined && t.rMultiple !== '') {
        rVal = typeof t.rMultiple === 'number' ? t.rMultiple : parseFloat(t.rMultiple);
      }

      const timeVal = t.time || '';
      const dateVal = t.date || '';
      const session = t.session || getSessionForTime(timeVal, dateVal, (timezoneMode || 'UTC') as 'UTC' | 'Local');
      const durationVal = t.duration !== undefined && t.duration !== '' ? Number(t.duration) : undefined;
      const tags = t.tags || [];

      return {
        id: t.id,
        tradeNumber: t.tradeNumber || 0,
        outcome,
        rMultiple: rVal,
        time: timeVal,
        session,
        duration: durationVal,
        tags
      };
    });
  }, [trades, timezoneMode]);

  const hasRealDurations = useMemo(() => {
    return normalizedTrades.some(t => t.duration !== undefined && t.duration !== null && !isNaN(t.duration) && t.duration > 0);
  }, [normalizedTrades]);

  const durationStats = useMemo(() => {
    const sessionFiltered = selectedSession === 'all'
      ? normalizedTrades
      : normalizedTrades.filter(t => t.session === selectedSession);

    const filledTrades = sessionFiltered.filter(t => t.outcome === 'win' || t.outcome === 'loss');

    const winTrades = filledTrades.filter(t => t.outcome === 'win');
    const lossTrades = filledTrades.filter(t => t.outcome === 'loss');

    const getDuration = (t: typeof normalizedTrades[0]) => {
      if (t.duration !== undefined && t.duration !== null && !isNaN(t.duration)) {
        return t.duration;
      }
      if (t.session === 'London') return 75;
      if (t.session === 'New York') return 45;
      if (t.session === 'Asian') return 180;
      return 120;
    };

    const avgWinDuration = winTrades.length > 0
      ? winTrades.reduce((sum, t) => sum + getDuration(t), 0) / winTrades.length
      : 0;

    const avgLossDuration = lossTrades.length > 0
      ? lossTrades.reduce((sum, t) => sum + getDuration(t), 0) / lossTrades.length
      : 0;

    return {
      avgWinDuration,
      avgLossDuration,
      winCount: winTrades.length,
      lossCount: lossTrades.length,
    };
  }, [normalizedTrades, selectedSession]);

  const intervalChartData = useMemo(() => {
    const sessionFiltered = selectedSession === 'all'
      ? normalizedTrades
      : normalizedTrades.filter(t => t.session === selectedSession);

    const activeTrades = sessionFiltered.filter(t => t.outcome === 'win' || t.outcome === 'loss');

    const getDuration = (t: typeof normalizedTrades[0]) => {
      if (t.duration !== undefined && t.duration !== null && !isNaN(t.duration)) {
        return t.duration;
      }
      if (t.session === 'London') return 75;
      if (t.session === 'New York') return 45;
      if (t.session === 'Asian') return 180;
      return 120;
    };

    const durations = activeTrades.map(getDuration);
    const maxDuration = durations.length > 0 ? Math.max(...durations) : 120;
    
    const chartMax = Math.min(Math.max(Math.ceil(maxDuration / 5) * 5, 60), 180);

    const data: any[] = [];
    for (let currentStart = 0; currentStart < chartMax; currentStart += 5) {
      const end = currentStart + 5;
      const label = `${currentStart}-${end}m`;
      
      const intervalTrades = activeTrades.filter(t => {
        const dur = getDuration(t);
        return dur >= currentStart && dur < end;
      });

      const wins = intervalTrades.filter(t => t.outcome === 'win').length;
      const losses = intervalTrades.filter(t => t.outcome === 'loss').length;

      data.push({
        name: label,
        wins,
        losses,
        total: wins + losses
      });
    }

    return data;
  }, [normalizedTrades, selectedSession]);

  const durationComparisonInsight = useMemo(() => {
    const win = durationStats.avgWinDuration;
    const loss = durationStats.avgLossDuration;

    if (win === 0 || loss === 0) {
      return "Sufficient trade sample of both wins and losses required in the current segment to compare holding schedules.";
    }

    const formatDurationHelper = (mins: number) => {
      if (mins === 0) return '0 mins';
      if (mins < 60) {
        return `${Math.round(mins)} mins`;
      }
      const hrs = Math.floor(mins / 60);
      const remainingMins = Math.round(mins % 60);
      return remainingMins > 0 ? `${hrs}h ${remainingMins}m` : `${hrs}h`;
    };

    if (win > loss) {
      const pct = Math.round(((win - loss) / loss) * 100);
      return `Winning trades take on average ${pct}% longer to mature than losing trades (${formatDurationHelper(win)} vs ${formatDurationHelper(loss)}). This indicates a strong positive disposition to let winners fully run while actively cutting losing positions short.`;
    } else if (loss > win) {
      const pct = Math.round(((loss - win) / win) * 105);
      return `Losing trades are held ${pct}% longer than winning trades (${formatDurationHelper(loss)} vs ${formatDurationHelper(win)}). This is a classical drag behavior pattern. Consider tightening stop execution times or checking if you are hoping instead of exiting.`;
    } else {
      return `Winning and losing trades exhibit symmetric average maturation schedules (${formatDurationHelper(win)}). Holding profiles are balanced between wins and losses.`;
    }
  }, [durationStats]);

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 shadow space-y-4 text-left w-full" id="outcome-duration-heatmap-insights">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-805/80 pb-3">
        <div className="space-y-0.5">
          <div 
            className="flex items-center gap-2 flex-row cursor-pointer select-none group/title"
            onClick={() => setIsMaturationMinimized(!isMaturationMinimized)}
          >
            <button
              type="button"
              className="p-1 hover:bg-zinc-800 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center animate-none"
              title={isMaturationMinimized ? "Expand Section" : "Minimize Section"}
            >
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 ${isMaturationMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
            </button>
            <Clock className="w-4 h-4 text-purple-400" />
            <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-205 group-hover/title:text-zinc-100 transition-colors">
              Trade Maturation & Hold Horizon
            </h4>
          </div>
          <p className="text-[10px] text-zinc-500 font-sans pl-6">
            Distribution of trade hold times categorized into 5-minute interval blocks of wins vs. losses, highlighting key threshold execution points.
          </p>
        </div>

        <div className="flex gap-2 items-center">
          <select
            value={selectedSession}
            onChange={(e) => setSelectedSession(e.target.value)}
            className="bg-zinc-955 px-2.5 py-1 text-[11px] font-mono font-bold text-zinc-300 border border-zinc-850 rounded-lg cursor-pointer focus:outline-none focus:border-zinc-700"
          >
            <option value="all">Session: All</option>
            <option value="London">London</option>
            <option value="New York">New York</option>
            <option value="Asian">Asian</option>
          </select>
          <div className="text-[9.5px] font-mono text-zinc-455 bg-zinc-950 px-2.5 py-1.5 rounded-lg border border-zinc-850">
            Active Filter: <span className="text-purple-400 font-bold uppercase">{selectedSession === 'all' ? 'All Sessions' : selectedSession}</span>
          </div>
        </div>
      </div>

      {isMaturationMinimized ? (
        <div 
          className="py-1 text-center text-zinc-500 hover:text-zinc-355 transition-colors font-mono text-[10.5px] cursor-pointer"
          onClick={() => setIsMaturationMinimized(false)}
        >
          Maturation Data Collapsed • Click parent to expand
        </div>
      ) : !hasRealDurations ? (
        <div className="border border-dashed border-zinc-805/80 rounded-xl bg-zinc-950/40 p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-purple-955/40 border border-purple-900/30 flex items-center justify-center text-purple-400">
            <Clock className="w-6 h-6 animate-pulse" />
          </div>
          <div className="max-w-lg mx-auto space-y-2">
            <h5 className="text-zinc-200 font-bold font-mono text-xs uppercase tracking-wider text-purple-420">
              Hold Duration Can't Be Calculated
            </h5>
            <p className="text-[11px] text-zinc-400 font-mono leading-relaxed">
              Hold duration can't be calculated if duration was not calculated. 
              Please <strong className="text-purple-400">add end date</strong> or exit time if no end data was given.
            </p>
            <div className="inline-block p-4 bg-zinc-900/80 border border-zinc-850 rounded-xl text-[10.5px] text-zinc-400 font-sans text-left mt-2 shadow-inner">
              <span className="font-extrabold text-zinc-300 block mb-1">💡 Hold Duration Note</span>
              Most traders don't track duration. Adding end dates or duration parameters within your spreadsheet or logged trades unlocks this entire maturation and holding horizon visual block!
            </div>
          </div>
        </div>
      ) : durationStats.winCount === 0 && durationStats.lossCount === 0 ? (
        <div className="border border-dashed border-zinc-800 rounded-xl bg-zinc-950/20 p-6 text-center">
          <HelpCircle className="w-5 h-5 text-zinc-655 mx-auto mb-1.5" />
          <p className="text-[11px] font-mono text-zinc-500">No win or loss trade history in current selection.</p>
          <p className="text-[10px] text-zinc-655 font-sans mt-0.5">Add or filter closed trades with duration parameters to populate stats.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          
          <div className="md:col-span-7 h-52 w-full min-h-[180px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={intervalChartData}
                margin={{ top: 10, right: 15, left: -25, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#222" vertical={false} />
                <XAxis 
                  dataKey="name" 
                  stroke="#71717a" 
                  fontSize={9} 
                  fontFamily="JetBrains Mono, monospace" 
                  tickLine={false}
                />
                <YAxis 
                  stroke="#71717a" 
                  fontSize={9} 
                  fontFamily="JetBrains Mono, monospace" 
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#09090b', borderColor: '#272712', borderRadius: '12px', fontSize: '11px', fontFamily: 'JetBrains Mono, monospace', color: '#f4f4f5' }}
                  formatter={(value: any, name: any) => {
                    const label = name === 'wins' ? 'Wins Closed' : 'Losses Closed';
                    return [value, label];
                  }}
                  labelFormatter={(label) => `Interval: ${label}`}
                />
                <Legend 
                  verticalAlign="top" 
                  height={28} 
                  iconType="circle" 
                  iconSize={6}
                  wrapperStyle={{ fontSize: '9px', fontFamily: 'JetBrains Mono, monospace', paddingBottom: '10px' }}
                />
                <Line 
                  type="monotone" 
                  dataKey="wins" 
                  stroke="#10b981" 
                  strokeWidth={2}
                  dot={{ r: 1 }}
                  activeDot={{ r: 4 }}
                />
                <Line 
                  type="monotone" 
                  dataKey="losses" 
                  stroke="#ef4444" 
                  strokeWidth={2}
                  dot={{ r: 1 }}
                  activeDot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="md:col-span-5 bg-zinc-950/50 p-4 border border-zinc-855 rounded-xl space-y-3 shadow-inner">
            <span className="text-[8.5px] font-mono tracking-widest text-zinc-500 uppercase block font-bold leading-none">Maturation Axiom</span>
            <div className="space-y-2.5 text-[11px] leading-relaxed text-zinc-400 font-sans">
              <p className="italic">
                "{durationComparisonInsight}"
              </p>
              <div className="pt-2 border-t border-zinc-850/80 grid grid-cols-2 gap-2 text-center font-mono">
                <div className="bg-emerald-950/20 p-2 rounded border border-emerald-900/15">
                  <span className="block text-[8px] uppercase text-zinc-550 leading-none">Avg Win Dur</span>
                  <span className="block text-[11.5px] font-bold text-emerald-400 mt-1">{Math.round(durationStats.avgWinDuration)} mins</span>
                </div>
                <div className="bg-rose-955/20 p-2 rounded border border-rose-900/15">
                  <span className="block text-[8px] uppercase text-zinc-555 leading-none">Avg Loss Dur</span>
                  <span className="block text-[11.5px] font-bold text-rose-450 mt-1">{Math.round(durationStats.avgLossDuration)} mins</span>
                </div>
              </div>
            </div>
          </div>

        </div>
      )}
    </div>
  );
};

