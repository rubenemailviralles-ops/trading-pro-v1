import React, { useState, useMemo } from 'react';
import { dayOf, sideOf, statusOf } from '../words';
import { LiveTrade, TradingSystem } from '../types';
import { TradeSnapshots } from './TradeSnapshots';
import { Pager, usePages } from './Pager';
import { AlertCircle, ArrowLeft, Camera, FileText, Search } from 'lucide-react';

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
  // The trade being written about stays in the list, or a note that no longer fits the filters would go on in the next trade
  const [writtenId, setWrittenId] = useState<string | null>(null);
  const write = (trade: LiveTrade, notes: string) => {
    setSelectedTradeId(trade.id);
    setWrittenId(trade.id);
    onUpdateLiveTrade({ ...trade, notes });
  };

  // Filter and compute matching trades (newest trade numbers first)
  const filteredTrades = useMemo(() => {
    let list = [...liveTrades].sort((a, b) => b.tradeNumber - a.tradeNumber);

    // Filter by System
    if (selectedSystemId !== 'all') {
      list = list.filter(t => t.systemId === selectedSystemId || t.id === writtenId);
    }

    // Filter by Notes Only
    if (showOnlyWithNotes) {
      list = list.filter(t => t.id === writtenId || (t.notes && t.notes.trim() !== '') || t.image || t.snapshots?.open || t.snapshots?.close);
    }

    // Filter by Search Match (Pair, Trade number, Notes content)
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase();
      list = list.filter(t => 
        t.id === writtenId || t.pair.toLowerCase().includes(q) || 
        t.tradeNumber.toString().includes(q) || 
        (t.notes && t.notes.toLowerCase().includes(q))
      );
    }

    return list;
  }, [liveTrades, selectedSystemId, showOnlyWithNotes, searchQuery, writtenId]);

  const pages = usePages<LiveTrade>(filteredTrades, 25);

  // Find currently selected trade workflow active trade
  const activeTrade = useMemo(() => {
    if (selectedTradeId) {
      const found = filteredTrades.find(t => t.id === selectedTradeId);
      if (found) return found;
    }
    return filteredTrades[0] || null;
  }, [filteredTrades, selectedTradeId]);

  const withNotes = useMemo(() => liveTrades.filter(t => t.notes && t.notes.trim() !== '').length, [liveTrades]);
  // A phone shows the list, or the trade that was picked from it
  const isPicked = selectedTradeId !== null && activeTrade !== null;

  return (
    <div className="notes-page" data-picked={isPicked}>
      
      <div className="notes-filters">
        {/* Search Input */}
        <div className="relative flex-1 min-w-52">
          <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-zinc-500" />
          <input
            type="text"
            placeholder="Search trades and notes"
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setWrittenId(null); }}
            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg text-xs pl-9 pr-3.5 py-2 text-zinc-100 outline-none focus:border-zinc-700 font-sans"
          />
        </div>

        {/* System Selector */}
        <div>
          <select
            aria-label="Trading system"
            value={selectedSystemId}
            onChange={(e) => { setSelectedSystemId(e.target.value); setWrittenId(null); }}
            className="w-full bg-zinc-900 border border-zinc-800 text-zinc-300 text-xs font-mono rounded-lg p-2 focus:outline-none focus:border-zinc-700"
          >
            <option value="all">All systems</option>
            {systems.map(sys => (
              <option key={sys.id} value={sys.id}>{sys.name}</option>
            ))}
          </select>
        </div>

        <div className="replay-segment" role="group" aria-label="Show">
          <button type="button" aria-pressed={showOnlyWithNotes} onClick={() => { setShowOnlyWithNotes(true); setWrittenId(null); }}>With notes ({withNotes})</button>
          <button type="button" aria-pressed={!showOnlyWithNotes} onClick={() => { setShowOnlyWithNotes(false); setWrittenId(null); }}>All trades ({liveTrades.length})</button>
        </div>
      </div>

      {/* Main Workstation Partitioning */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Left column: Feed of trades */}
        <div className="notes-list lg:col-span-4 panel">
          {filteredTrades.length === 0 ? (
            <div className="border border-dashed border-zinc-800 bg-zinc-950/25 rounded-xl p-8 text-center flex flex-col items-center justify-center">
              <FileText className="w-5 h-5 text-zinc-600 mb-1.5" />
              <span className="text-zinc-500 font-medium text-xs font-sans">No trades found</span>
              <p className="text-[10px] text-zinc-550 mt-1 max-w-xs font-sans text-center">
                Clear the search, or choose All trades.
              </p>
            </div>
          ) : (
            <div className="trade-rows">
              {pages.shown.map((t) => {
                const system = systems.find(s => s.id === t.systemId);
                const isSelected = activeTrade?.id === t.id;
                
                return (
                  <button key={t.id} type="button" className="trade-row has-note" aria-current={isSelected || undefined} onClick={() => { setSelectedTradeId(t.id); if (t.id !== writtenId) setWrittenId(null); window.scrollTo(0, 0); }}>
                    <span>
                      <strong>{t.pair}</strong>
                      <small><b className={t.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}>{sideOf(t.direction)}</b> {dayOf(t.date)}, {system?.name ?? 'Deleted system'}</small>
                    </span>
                    <span className={`trade-row-result ${t.status === 'won' ? 'text-emerald-400' : t.status === 'lost' ? 'text-rose-400' : 'text-zinc-400'}`}>
                      {t.rMultiple === undefined ? statusOf(t.status) : `${t.rMultiple > 0 ? '+' : ''}${t.rMultiple.toFixed(2)}R`}
                    </span>
                    <small className="trade-row-note">
                      {(t.image || t.snapshots?.open || t.snapshots?.close) && <Camera aria-label="Has a picture" className="inline w-3.5 h-3.5 mr-1.5" />}
                      {t.notes?.trim() ? <span translate="no">{t.notes}</span> : 'No note yet'}
                    </small>
                  </button>
                );
              })}
            </div>
          )}
          <Pager pages={pages} name="trades" />
        </div>

        {/* Right column: Active Trade Note Workspace */}
        <div className="notes-trade lg:col-span-8 panel">
          {activeTrade ? (
            <div className="space-y-5 animate-in fade-in duration-200">
              
              <button type="button" className="notes-back" onClick={() => setSelectedTradeId(null)}><ArrowLeft className="w-4 h-4" /> All trades</button>
              <div className="open-trade-head">
                <div className="min-w-0">
                  <strong><b className={activeTrade.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}>{sideOf(activeTrade.direction)}</b> {activeTrade.pair}</strong>
                  <p>Trade {activeTrade.tradeNumber}, {dayOf(activeTrade.date)}{activeTrade.time && `, ${activeTrade.time}`}</p>
                </div>
                <span className={`text-xl font-semibold tabular-nums ${activeTrade.status === 'won' ? 'text-emerald-400' : activeTrade.status === 'lost' ? 'text-rose-400' : 'text-zinc-400'}`}>
                  {activeTrade.rMultiple === undefined ? statusOf(activeTrade.status) : `${activeTrade.rMultiple > 0 ? '+' : ''}${activeTrade.rMultiple.toFixed(2)}R`}
                </span>
              </div>

              <dl className="open-trade-levels">
                <div><dt>Entry</dt><dd>{activeTrade.entryPrice}</dd></div>
                <div><dt>Stop loss</dt><dd>{activeTrade.stopLoss ?? 'None'}</dd></div>
                <div><dt>Take profit</dt><dd>{activeTrade.takeProfit ?? 'None'}</dd></div>
                <div><dt>Result</dt><dd>{statusOf(activeTrade.status)}</dd></div>
              </dl>

              {/* Notes input form */}
              <div className="space-y-2">
                <label htmlFor="trade-note" className="block text-xs text-zinc-400">Notes</label>
                <div className="relative">
                  <textarea
                    id="trade-note"
                    value={activeTrade.notes || ''}
                    onChange={(e) => write(activeTrade, e.target.value)}
                    placeholder="Why did you take it, how did it go, and what would you do differently?"
                    rows={6}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl text-xs p-3.5 text-zinc-100 outline-none focus:border-zinc-700 resize-none font-sans leading-relaxed"
                  />
                </div>

                <p className="text-xs text-zinc-500">Saved as you type</p>
              </div>

              {/* Chart screenshot area */}
              <div className="space-y-2">
                <span className="block text-xs text-zinc-400">Chart pictures</span>
                
                <TradeSnapshots trade={activeTrade} onUpdate={onUpdateLiveTrade} />

                {activeTrade.image ? (
                  <div className="relative max-h-72 overflow-hidden rounded-xl border border-zinc-800 bg-black/40 group">
                    <img 
                      src={activeTrade.image} 
                      alt={`Trade #${activeTrade.tradeNumber} diagram`} 
                      className="w-full h-auto object-contain max-h-72 mx-auto select-none" 
                      referrerPolicy="no-referrer"
                    />
                  </div>
                ) : !activeTrade.snapshots?.open && !activeTrade.snapshots?.close && (
                  <div className="border border-dashed border-zinc-850 bg-zinc-900/10 rounded-xl p-6 text-center flex flex-col items-center justify-center">
                    <span className="text-zinc-400 font-medium text-xs font-sans">No picture</span>
                    <p className="text-[10px] text-zinc-550 mt-1 max-w-xs font-sans">
                      This trade was saved without a chart picture.
                    </p>
                  </div>
                )}
              </div>

            </div>
          ) : (
            <div className="border border-dashed border-zinc-850 rounded-2xl p-20 py-24 text-center">
              <AlertCircle className="w-8 h-8 mx-auto text-zinc-650 mb-3" />
              <h3 className="text-zinc-400 text-xs font-mono font-bold uppercase tracking-wider">No trade selected</h3>
              <p className="text-[10px] text-zinc-500 mt-1.5 max-w-xs mx-auto leading-relaxed">
                Pick a trade from the list to see its notes and pictures.
              </p>
            </div>
          )}
        </div>

      </div>

    </div>
  );
}
