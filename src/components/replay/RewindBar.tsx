import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { Rewind, X } from 'lucide-react';
import { Picker } from './rewind';

interface RewindBarProps {
  picker: Picker;
  format: (at: number) => string;
  /** The moment one candle earlier or later than this one, or than now */
  beside: (at: number | null, by: 1 | -1) => number;
  onPick: (at: number) => void;
  onCancel: () => void;
}

/** Takes the place of the play buttons while the user looks for the candle to go back to. */
export const RewindBar: React.FC<RewindBarProps> = ({ picker, format, beside, onPick, onCancel }) => {
  const at = useSyncExternalStore(picker.join, () => picker.at);
  const now = useRef({ beside, onPick, onCancel });
  now.current = { beside, onPick, onCancel };
  useEffect(() => {
    // Before the keys of the page, which play and trade
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') picker.put(now.current.beside(picker.at, e.key === 'ArrowLeft' ? -1 : 1));
      else if (e.key === 'Escape') now.current.onCancel();
      else if (e.key === 'Enter' && picker.at !== null && (e.target as HTMLElement).tagName !== 'BUTTON') now.current.onPick(picker.at);
      else if (!['b', 's', 'B', 'S'].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [picker]);
  return (
    <div className="replay-transport rewind-bar" role="group" aria-label="Rewind">
      <p role="status"><b>Pick a candle to go back to</b><span>{at === null ? 'Point at it on the chart' : format(at)}</span></p>
      <button type="button" disabled={at === null} onClick={() => at !== null && onPick(at)} className="replay-button is-strong"><Rewind className="w-4 h-4" /> Rewind here</button>
      <button type="button" onClick={onCancel} className="replay-icon" aria-label="Cancel" title="Cancel (Esc)"><X className="w-4 h-4" /></button>
    </div>
  );
};
