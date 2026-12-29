import React, { useState, useMemo } from 'react';
import { LiveTrade, TradingSystem } from '../types';
import { TradeSnapshots } from './TradeSnapshots';
import { 
  Camera, 
  Image as ImageIcon, 
  FileText, 
  TrendingUp, 
  TrendingDown, 
  Search, 
  Filter, 
  Clock, 
  Calendar, 
  Tag, 
  AlertCircle,
  FileEdit
} from 'lucide-react';

interface TradingNotesCenterProps {
  systems: TradingSystem[];
  liveTrades: LiveTrade[];
  onUpdateLiveTrade: (trade: LiveTrade) => void;
}

export function TradingNotesCenter({ 
  systems, 
  liveTrades, 
  onUpdateLiveTrade 
}: TradingNotesCenterProps) {
  // Filters & Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSystemId, setSelectedSystemId] = useState<string>('all');
  const [showOnlyWithNotes, setShowOnlyWithNotes] = useState(true);
  
  // Selected Trade ID State. Defaults to null, we'll compute default active selection in useMemo
  const [selectedTradeId, setSelectedTradeId] = useState<string | null>(null);

  // Filter and compute matching trades (newest trade numbers first)
  const filteredTrades = useMemo(() => {
    let list = [...liveTrades].sort((a, b) => b.tradeNumber - a.tradeNumber);

    // Filter by System
    if (selectedSystemId !== 'all') {
      list = list.filter(t => t.systemId === selectedSystemId);
    }

    // Filter by Notes Only
    if (showOnlyWithNotes) {
      list = list.filter(t => (t.notes && t.notes.trim() !== '') || t.image || t.snapshots?.open || t.snapshots?.close);
    }

    // Filter by Search Match (Pair, Trade number, Notes content)
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase();
      list = list.filter(t => 
        t.pair.toLowerCase().includes(q) || 
        t.tradeNumber.toString().includes(q) || 
        (t.notes && t.notes.toLowerCase().includes(q))
      );
    }

    return list;
  }, [liveTrades, selectedSystemId, showOnlyWithNotes, searchQuery]);

  // Find currently selected trade workflow active trade
  const activeTrade = useMemo(() => {
    if (selectedTradeId) {
      const found = filteredTrades.find(t => t.id === selectedTradeId);
      if (found) return found;
    }
    return filteredTrades[0] || null;
  }, [filteredTrades, selectedTradeId]);

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-6 animate-in fade-in duration-200">
      
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest block leading-none">Review & Diagnostic Office</span>
          <h2 className="text-lg font-bold font-mono tracking-tight text-zinc-200 flex items-center gap-2">
            <FileEdit className="w-4.5 h-4.5 text-amber-400" />
            <span>Trading Notes Center</span>
          </h2>
          <p className="text-xs text-zinc-400 mt-1 font-sans">
            Review detailed notes, study chart screenshots, and write logs for live market execution setups.
          </p>
        </div>

        {/* Global Stats bar for notes */}
        <div className="flex items-center gap-4 bg-zinc-950/40 border border-zinc-850 px-4 py-2.5 rounded-xl text-xs font-mono">
          <div>
            <span className="text-zinc-500 text-[9px] uppercase block">Total Live Trades</span>
            <span className="text-zinc-200 font-bold">{liveTrades.length}</span>
          </div>
          <div className="w-px h-6 bg-zinc-800"></div>
          <div>
            <span className="text-zinc-400 text-[9px] uppercase block">Logged with Notes</span>
            <span className="text-amber-400 font-bold">
              {liveTrades.filter(t => t.notes && t.notes.trim() !== '').length}
            </span>
          </div>
        </div>
      </div>

      {/* Filter Control Bar */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 bg-zinc-950/30 border border-zinc-850 p-3.5 rounded-xl">
        
        {/* Search Input */}
        <div className="relative md:col-span-5">
          <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-zinc-500" />
          <input
            type="text"
            placeholder="Search by pair, number, note text..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg text-xs pl-9 pr-3.5 py-2 text-zinc-100 outline-none focus:border-zinc-700 font-sans"
          />
        </div>

        {/* System Selector */}
        <div className="md:col-span-4 flex items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          <select
            value={selectedSystemId}
            onChange={(e) => setSelectedSystemId(e.target.value)}
            className="w-full bg-zinc-900 border border-zinc-800 text-zinc-300 text-xs font-mono rounded-lg p-2 focus:outline-none focus:border-zinc-700"
          >
            <option value="all">All Trading Systems</option>
            {systems.map(sys => (
              <option key={sys.id} value={sys.id}>{sys.name}</option>
            ))}
          </select>
        </div>

        {/* Notes Only Toggle */}
        <div className="md:col-span-3 flex items-center justify-end">
          <button
            type="button"
            onClick={() => setShowOnlyWithNotes(p => !p)}
            className={`w-full md:w-auto text-xs font-mono font-bold px-3 py-2 rounded-lg border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              showOnlyWithNotes 
                ? 'bg-amber-400/10 text-amber-300 border-amber-500/30' 
                : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:border-zinc-700'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
            <span>{showOnlyWithNotes ? "Notes Only Screen" : "Showing All Live Logs"}</span>
          </button>
        </div>

      </div>

      {/* Main Workstation Partitioning */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Left column: Feed of trades */}
        <div className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest font-black">
              Filtered Live Feed ({filteredTrades.length})
            </span>
            <span className="text-[9.5px] font-mono text-zinc-650">Select to open workspace</span>
          </div>

          {filteredTrades.length === 0 ? (
            <div className="border border-dashed border-zinc-800 bg-zinc-950/25 rounded-xl p-8 text-center flex flex-col items-center justify-center">
              <FileText className="w-5 h-5 text-zinc-600 mb-1.5" />
              <span className="text-zinc-500 font-medium text-xs font-sans">No matching entries found</span>
              <p className="text-[10px] text-zinc-550 mt-1 max-w-xs font-sans text-center">
                Try clearing your search query or enabling "Showing All Live Logs."
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
              {filteredTrades.map((t) => {
                const system = systems.find(s => s.id === t.systemId);
                const isSelected = activeTrade?.id === t.id;
                
                return (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTradeId(t.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col gap-2 relative overflow-hidden ${
                      isSelected
                        ? 'bg-zinc-800/80 border-zinc-650 shadow-sm'
                        : 'bg-zinc-950/30 border-zinc-850 hover:border-zinc-800'
                    }`}
                  >
                    {/* Top row */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <strong className="text-zinc-100 text-xs font-mono leading-none">
                          #{t.tradeNumber} [{t.pair}]
                        </strong>
                        <span className={`text-[8.5px] font-mono font-bold uppercase px-1.5 py-0.5 rounded ${
                          t.direction === 'long' 
                            ? 'bg-emerald-500/10 text-emerald-400' 
                            : 'bg-rose-500/10 text-rose-450'
                        }`}>
                          {t.direction}
                        </span>
                      </div>
                      
                      <span className={`text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded border ${
                        t.status === 'active' 
                          ? 'bg-amber-500/10 text-amber-450 border-amber-500/15'
                          : t.status === 'won'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/15'
                          : 'bg-rose-500/10 text-rose-400 border border-rose-500/15'
                      }`}>
                        {t.status}
                      </span>
                    </div>

                    {/* Middle row: System name & Date */}
                    <div className="flex justify-between items-center text-[10px] text-zinc-500 font-mono">
                      <span className="truncate max-w-[140px] text-zinc-400">{system?.name || 'Unknown System'}</span>
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3 h-3 text-zinc-600" />
                        <span>{t.date}</span>
                      </span>
                    </div>

                    {/* Notes Preview Snippet */}
                    <p className="text-[11px] text-zinc-400 line-clamp-2 leading-relaxed bg-black/10 p-2 rounded border border-zinc-850/60 font-sans italic">
                      {t.notes && t.notes.trim() !== '' 
                        ? t.notes 
                        : "📝 No note logged yet. Click to write details..."}
                    </p>

                    {/* Attachment icons indicators */}
                    <div className="flex items-center gap-2.5 text-[9px] text-zinc-550 font-mono pt-1">
                      {(t.image || t.snapshots?.open || t.snapshots?.close) && (
                        <span className="flex items-center gap-1 text-amber-400/80 font-semibold">
                          <Camera className="w-3 h-3" />
                          <span>HAS CHART</span>
                        </span>
                      )}
                      {t.notes && t.notes.trim() !== '' && (
                        <span className="flex items-center gap-1 text-zinc-400">
                          <FileText className="w-3 h-3" />
                          <span>{t.notes.length} chars</span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right column: Active Trade Note Workspace */}
        <div className="lg:col-span-7 bg-zinc-950/40 border border-zinc-800 rounded-xl p-5 space-y-5 shadow-inner">
          {activeTrade ? (
            <div className="space-y-5 animate-in fade-in duration-200">
              
              {/* Workspace Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold font-mono text-zinc-100 flex items-center gap-2">
                    <span>Trade Workspace #{activeTrade.tradeNumber}</span>
                    <span className="text-zinc-600 font-normal">|</span>
                    <span className="text-amber-400 font-mono">{activeTrade.pair}</span>
                  </h3>
                  <p className="text-[11px] text-zinc-500 font-mono mt-0.5">
                    Date of execution: {activeTrade.date} {activeTrade.time ? `at ${activeTrade.time}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold uppercase border ${
                    activeTrade.status === 'active' 
                      ? 'bg-amber-500/10 text-amber-450 border-amber-500/20' 
                      : activeTrade.status === 'won'
                      ? 'bg-emerald-500/10 text-emerald-450 border-emerald-500/20'
                      : 'bg-rose-500/10 text-rose-455 border border-rose-500/20'
                  }`}>
                    {activeTrade.status.toUpperCase()}
                  </span>
                </div>
              </div>

              {/* Price Details Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-zinc-900 border border-zinc-850 p-3 rounded-xl font-mono text-xs">
                <div>
                  <span className="block text-[9px] text-zinc-500 uppercase tracking-wider">Entry Price</span>
                  <span className="text-zinc-200 font-bold text-sm">{activeTrade.entryPrice}</span>
                </div>
                <div>
                  <span className="block text-[9px] text-rose-400/80 uppercase tracking-wider">Stop Loss</span>
                  <span className="text-rose-400 font-bold text-sm">{activeTrade.stopLoss ?? 'None'}</span>
                </div>
                <div>
                  <span className="block text-[9px] text-emerald-400/80 uppercase tracking-wider">Take Profit</span>
                  <span className="text-emerald-400 font-bold text-sm">
                    {activeTrade.takeProfit !== undefined ? activeTrade.takeProfit : 'None'}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] text-zinc-500 uppercase tracking-wider">r-Multiple Exit</span>
                  <span className={`font-bold text-sm ${
                    activeTrade.rMultiple !== undefined && activeTrade.rMultiple > 0
                      ? 'text-emerald-405 text-emerald-400'
                      : activeTrade.rMultiple !== undefined && activeTrade.rMultiple < 0
                      ? 'text-rose-400'
                      : 'text-zinc-400'
                  }`}>
                    {activeTrade.rMultiple !== undefined ? `${activeTrade.rMultiple} R` : 'Pending'}
                  </span>
                </div>
              </div>

              {/* Chart screenshot area */}
              <div className="space-y-2">
                <span className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-amber-400" />
                  <span>Execution Attachment Screenshot</span>
                </span>
                
                <TradeSnapshots trade={activeTrade} onUpdate={onUpdateLiveTrade} />

                {activeTrade.image ? (
                  <div className="relative max-h-72 overflow-hidden rounded-xl border border-zinc-800 bg-black/40 group">
                    <img 
                      src={activeTrade.image} 
                      alt={`Trade #${activeTrade.tradeNumber} diagram`} 
                      className="w-full h-auto object-contain max-h-72 mx-auto select-none" 
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute top-2.5 right-2.5 bg-zinc-950/85 border border-zinc-800 px-2 py-1 rounded text-[9.5px] font-mono text-zinc-400">
                      Chart Screenshot Attached
                    </div>
                  </div>
                ) : !activeTrade.snapshots?.open && !activeTrade.snapshots?.close && (
                  <div className="border border-dashed border-zinc-850 bg-zinc-900/10 rounded-xl p-8 py-10 text-center flex flex-col items-center justify-center">
                    <ImageIcon className="w-8 h-8 text-zinc-700 mb-2" />
                    <span className="text-zinc-400 font-medium text-xs font-sans">No Screen Captured</span>
                    <p className="text-[10px] text-zinc-550 mt-1 max-w-xs font-sans">
                      This live trade was registered without a diagnostic screenshot attachment.
                    </p>
                  </div>
                )}
              </div>

              {/* Notes input form */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] uppercase font-mono text-amber-400 font-bold tracking-wider flex items-center gap-1.5">
                    <span>💬 Edit Diagnostic Notes & Reviews</span>
                  </label>
                  <span className="text-[9.5px] text-zinc-500 font-mono">Updates immediately</span>
                </div>

                <div className="relative">
                  <textarea
                    value={activeTrade.notes || ''}
                    onChange={(e) => onUpdateLiveTrade({ ...activeTrade, notes: e.target.value })}
                    placeholder="Describe market mood, setup formation details, internal focus flags, or exit reasons..."
                    rows={6}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl text-xs p-3.5 text-zinc-100 outline-none focus:border-zinc-700 resize-none font-sans leading-relaxed"
                  />
                </div>

                <div className="flex items-center justify-between text-[10px] text-zinc-500 font-mono mt-0.5">
                  <div className="flex items-center gap-1">
                    <Tag className="w-3.5 h-3.5 text-zinc-600" />
                    <span>Auto-saving updates in realtime system</span>
                  </div>
                  <span className="text-emerald-400 font-semibold flex items-center gap-1">
                     ✓ Live Auto-Saved
                  </span>
                </div>
              </div>

            </div>
          ) : (
            <div className="border border-dashed border-zinc-850 rounded-2xl p-20 py-24 text-center">
              <AlertCircle className="w-8 h-8 mx-auto text-zinc-650 mb-3" />
              <h3 className="text-zinc-400 text-xs font-mono font-bold uppercase tracking-wider">No Trade Workspace Selected</h3>
              <p className="text-[10px] text-zinc-500 mt-1.5 max-w-xs mx-auto leading-relaxed">
                Choose a trade log from the timeline on the left index to edit notes and view screenshots.
              </p>
            </div>
          )}
        </div>

      </div>

    </div>
  );
}
