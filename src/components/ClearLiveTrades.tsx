import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { LiveTrade } from '../types';

/** A position that the broker still holds. Without its trade, the app could no longer show or close it. */
export const isOpenAtBroker = (trade: LiveTrade): boolean => trade.status === 'active' && Boolean(trade.broker?.live);

const count = (n: number) => `${n} live ${n === 1 ? 'trade' : 'trades'}`;

interface ClearLiveTradesProps {
  liveTrades: LiveTrade[];
  onClear: () => void;
  onBackup: () => void;
}

/** The part of Settings that deletes all recorded live trades, after asking once more. */
export const ClearLiveTrades: React.FC<ClearLiveTradesProps> = ({ liveTrades, onClear, onBackup }) => {
  const [isAsking, setIsAsking] = useState(false);
  const [cleared, setCleared] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  // This is the end of a long window, so the question would open out of sight
  useEffect(() => { if (isAsking) panel.current?.scrollIntoView?.({ block: 'nearest' }); }, [isAsking]);
  const kept = liveTrades.filter(isOpenAtBroker).length;
  const removable = liveTrades.length - kept;
  const keptText = kept > 0 && `${count(kept)} still open at your broker will stay, so you can keep managing ${kept === 1 ? 'it' : 'them'} here.`;

  return (
    <div className="space-y-2.5 border-t border-zinc-800/60 pt-5">
      <p className="text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Start over</p>
      <div ref={panel} className="p-3 rounded-xl border border-zinc-800 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <span>
            <span className="block text-[13px] font-semibold text-zinc-100">Clear live trades</span>
            <span className="block text-xs text-zinc-500">Deletes every live trade you recorded, with its notes and pictures. Your systems, backtests, daily journal and settings stay.</span>
          </span>
          {!isAsking && (
            <button
              type="button"
              disabled={removable === 0}
              onClick={() => { setCleared(0); setIsAsking(true); }}
              className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/40 text-rose-400 hover:bg-rose-500/10 text-xs font-semibold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </button>
          )}
        </div>
        {isAsking ? (
          <div role="group" aria-label="Confirm clearing live trades" className="space-y-3 border-t border-zinc-800 pt-3">
            <p className="text-xs text-zinc-300">Delete {count(removable)}? This cannot be undone. {keptText}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => { onClear(); setCleared(removable); setIsAsking(false); }}
                className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-[#fff] text-xs font-semibold transition-all cursor-pointer"
              >
                Delete {count(removable)}
              </button>
              <button type="button" onClick={onBackup} className="px-3 py-2 rounded-lg border border-zinc-700 text-zinc-200 hover:bg-zinc-800 text-xs font-semibold transition-all cursor-pointer">Save a backup first</button>
              <button type="button" onClick={() => setIsAsking(false)} className="px-3 py-2 rounded-lg text-zinc-400 hover:bg-zinc-800 text-xs font-semibold transition-all cursor-pointer">Cancel</button>
            </div>
          </div>
        ) : (
          <p role="status" className="text-xs text-zinc-400 empty:hidden">
            {cleared > 0 ? `${count(cleared)} deleted.` : removable > 0 ? '' : kept > 0 ? `Nothing to clear. ${count(kept)} still open at your broker will stay until closed.` : 'There are no live trades to clear.'}
          </p>
        )}
      </div>
    </div>
  );
};
