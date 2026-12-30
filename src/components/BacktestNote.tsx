import React, { useEffect, useState } from 'react';
import { NotebookPen, X } from 'lucide-react';
import { BacktestTrade } from '../types';
import { ModalPortal } from './ModalPortal';
import { signedR } from './shell/Today';
import { TradeSnapshots } from './TradeSnapshots';

/** Opens the note and chart picture of one trade in the backtest log. */
export const BacktestNote: React.FC<{ trade: BacktestTrade; onChange: (change: Partial<BacktestTrade>) => void }> = ({ trade, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const has = Boolean(trade.notes?.trim() || trade.snapshots?.close);
  const label = trade.needsNote ? 'Add a note' : has ? 'Note and chart picture' : 'Write a note';
  return (<>
    <button
      type="button" onClick={() => setIsOpen(true)} title={label} aria-label={`${label}, trade ${trade.tradeNumber}`}
      className={`p-1 rounded-md cursor-pointer ${trade.needsNote ? 'text-amber-400' : has ? 'text-zinc-300' : 'text-zinc-600'} hover:text-zinc-100`}
    >
      <NotebookPen className="w-3.5 h-3.5" />
    </button>
    {isOpen && <NoteDialog trade={trade} onChange={onChange} onClose={() => setIsOpen(false)} />}
  </>);
};

const NoteDialog: React.FC<{ trade: BacktestTrade; onChange: (change: Partial<BacktestTrade>) => void; onClose: () => void }> = ({ trade, onChange, onClose }) => {
  const [notes, setNotes] = useState(trade.notes ?? '');
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape' && document.querySelectorAll('.replay-dialog').length === 1) onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  const title = `${trade.pair || 'Trade'} ${trade.rMultiple === '' ? '' : signedR(Number(trade.rMultiple))}`.trim();
  return (
    <ModalPortal>
      <div className="replay-dialog fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 sm:p-6" onClick={onClose}>
        <form
          role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}
          onSubmit={e => { e.preventDefault(); onChange({ notes: notes.trim(), needsNote: undefined }); onClose(); }}
          className="flex flex-col w-full max-w-xl max-h-[92vh] overflow-hidden rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-zinc-900 text-left shadow-2xl"
        >
          <header className="flex items-center justify-between pl-5 pr-3 py-3 border-b border-zinc-800">
            <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
            <button type="button" onClick={onClose} aria-label="Close" className="replay-icon"><X className="w-4 h-4" /></button>
          </header>
          <div className="p-4 space-y-4 overflow-y-auto">
            <TradeSnapshots trade={{ pair: trade.pair ?? '', snapshots: trade.snapshots }} />
            <textarea autoFocus aria-label="Notes" rows={5} value={notes} onChange={e => setNotes(e.target.value)} placeholder="What went well, and what would you do differently?" className="w-full p-3 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] text-zinc-100" />
          </div>
          <footer className="p-3 border-t border-zinc-800"><button type="submit" className="replay-button is-strong w-full">Save note</button></footer>
        </form>
      </div>
    </ModalPortal>
  );
};
