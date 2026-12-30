import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { SnapshotKind, whyNoSnapshot } from '../snapshots';
import { LiveTrade } from '../types';
import { ModalPortal } from './ModalPortal';

const KINDS: { kind: SnapshotKind; name: string }[] = [{ kind: 'open', name: 'When you opened' }, { kind: 'close', name: 'When you closed' }];

interface TradeSnapshotsProps {
  trade: Pick<LiveTrade, 'pair' | 'snapshots'> | LiveTrade;
  /** Without it, pictures cannot be deleted */
  onUpdate?: (trade: LiveTrade) => void;
  className?: string;
}

/** The pictures of the chart that the app took when a trade opened and closed. */
export const TradeSnapshots: React.FC<TradeSnapshotsProps> = ({ trade, onUpdate, className = '' }) => {
  const [shown, setShown] = useState<SnapshotKind | null>(null);
  const pictures = KINDS.flatMap(({ kind, name }) => {
    const snapshot = trade.snapshots?.[kind];
    return snapshot ? [{ kind, name, ...snapshot }] : [];
  });
  const reason = pictures.length === 0 && 'status' in trade ? whyNoSnapshot(trade) : null;
  if (reason) return <p className={`text-xs text-zinc-500 ${className}`}>{reason}</p>;
  if (pictures.length === 0) return null;
  const large = pictures.find(p => p.kind === shown);

  return (
    <div className={className}>
      <div className={pictures.length > 1 ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'max-w-lg'}>
        {pictures.map(({ kind, name, image, isLate }) => (
          <button key={kind} type="button" onClick={() => setShown(kind)} aria-label={`${name}: enlarge the chart of ${trade.pair}`} className="block w-full min-w-0 text-left cursor-zoom-in">
            <span className="block mb-1.5 text-xs text-zinc-400">{name}{isLate && <span className="text-zinc-500">, drawn later</span>}</span>
            <img src={image} alt="" width={960} height={540} loading="lazy" className="block w-full h-auto rounded-lg border border-zinc-800" />
          </button>
        ))}
      </div>
      {large && (
        <SnapshotDialog
          title={`${trade.pair}, ${large.name.toLowerCase()}`} image={large.image} onClose={() => setShown(null)}
          note={large.isLate ? 'The app drew this after that moment, with the drawings and indicators you had by then.' : undefined}
          others={pictures.length > 1 ? pictures.map(({ kind, name }) => ({ name, isOn: kind === shown, onPick: () => setShown(kind) })) : []}
          onDelete={onUpdate && 'status' in trade ? (() => { onUpdate({ ...trade, snapshots: { ...trade.snapshots, [large.kind]: null } }); setShown(null); }) : undefined}
        />
      )}
    </div>
  );
};

interface SnapshotDialogProps {
  title: string;
  image: string;
  note?: string;
  others: { name: string; isOn: boolean; onPick: () => void }[];
  onClose: () => void;
  onDelete?: () => void;
}

const SnapshotDialog: React.FC<SnapshotDialogProps> = ({ title, image, note, others, onClose, onDelete }) => {
  const [isConfirming, setIsConfirming] = useState(false);
  useEffect(() => setIsConfirming(false), [image]);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <ModalPortal>
      <div className="replay-dialog fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 sm:p-6" onClick={onClose}>
        <div role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()} className="flex flex-col w-full max-w-5xl max-h-[92vh] overflow-hidden rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-zinc-900 text-left shadow-2xl">
          <header className="flex items-center justify-between pl-5 pr-3 py-3 border-b border-zinc-800">
            <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
            <button type="button" autoFocus onClick={onClose} aria-label="Close" className="grid place-items-center w-9 h-9 rounded-lg text-zinc-400 hover:text-zinc-100 cursor-pointer"><X className="w-4 h-4" /></button>
          </header>
          {/* On a phone the picture keeps a readable size and scrolls sideways, starting at the newest prices */}
          <div className="overflow-auto" ref={box => { if (box) box.scrollLeft = box.scrollWidth; }}>
            <img src={image} alt={`Chart: ${title}`} width={960} height={540} className="block w-full min-w-[720px] h-auto" />
          </div>
          <footer className="flex flex-wrap items-center gap-2 p-3 border-t border-zinc-800">
            {others.length > 0 && (
              <div className="replay-segment is-compact" role="group" aria-label="Picture">
                {others.map(({ name, isOn, onPick }) => <button key={name} type="button" aria-pressed={isOn} onClick={onPick}>{name}</button>)}
              </div>
            )}
            {onDelete && (
              <button type="button" onClick={() => (isConfirming ? onDelete() : setIsConfirming(true))} className={`replay-button ml-auto ${isConfirming ? 'text-rose-400' : ''}`}>
                <Trash2 className="w-4 h-4" /> {isConfirming ? 'Delete for good?' : 'Delete picture'}
              </button>
            )}
            {note && <p className="w-full px-1 text-xs text-zinc-400">{note}</p>}
          </footer>
        </div>
      </div>
    </ModalPortal>
  );
};
