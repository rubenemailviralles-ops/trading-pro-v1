import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Search, X } from 'lucide-react';
import { ActiveIndicator, CATEGORIES, INDICATORS } from '../../replay/indicators';

/** Dialog frame shared by the indicator windows. */
export const ReplayDialog: React.FC<{ title: string; className?: string; onClose: () => void; children: React.ReactNode }> = ({ title, className = '', onClose, children }) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <div className="replay-dialog fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()} className={`flex flex-col w-full max-h-[85vh] rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-zinc-900 text-left shadow-2xl ${className}`}>
        <header className="flex items-center justify-between pl-5 pr-3 py-3 border-b border-zinc-800">
          <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="grid place-items-center w-9 h-9 rounded-lg text-zinc-400 hover:text-zinc-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </header>
        {children}
      </div>
    </div>
  );
};

interface IndicatorPickerProps {
  active: ActiveIndicator[];
  onAdd: (id: string) => void;
  onClose: () => void;
}

export const IndicatorPicker: React.FC<IndicatorPickerProps> = ({ active, onAdd, onClose }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return INDICATORS.filter(i => {
      if (category && i.category !== category) return false;
      const text = `${i.name} ${i.shortName} ${i.category}`.toLowerCase();
      return words.every(word => text.includes(word));
    });
  }, [query, category]);

  return (
    <ReplayDialog title="Indicators" onClose={onClose} className="sm:max-w-3xl h-[85vh] sm:h-[640px]">
      <div className="p-4 pb-3 space-y-3 border-b border-zinc-800">
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input
            type="search" autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder={`Search ${INDICATORS.length} indicators`} aria-label="Search indicators"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] text-zinc-100"
          />
        </label>
        <div className="replay-categories flex gap-1.5 overflow-x-auto" role="group" aria-label="Kind of indicator">
          {[null, ...CATEGORIES].map(name => (
            <button key={name ?? 'all'} type="button" aria-pressed={category === name} onClick={() => setCategory(name)} className={`replay-chip is-small ${category === name ? 'is-selected' : ''}`}>{name ?? 'All'}</button>
          ))}
        </div>
      </div>
      <ul className="flex-1 overflow-y-auto overscroll-contain p-2">
        {found.map(i => {
          const count = active.filter(a => a.id === i.id).length;
          return (
            <li key={i.id}>
              <button type="button" onClick={() => onAdd(i.id)} className="replay-row group">
                <span className="min-w-0 mr-auto">
                  <span className="block text-[13px] font-medium text-zinc-100">{i.name}</span>
                  {i.description && <span className="block text-xs text-zinc-500 truncate">{i.description}</span>}
                </span>
                {count > 0 && <span className="flex items-center gap-1 text-xs text-emerald-400"><Check className="w-3.5 h-3.5" />{count > 1 ? `${count} added` : 'Added'}</span>}
                <Plus className="w-4 h-4 shrink-0 text-zinc-500 group-hover:text-zinc-100" />
              </button>
            </li>
          );
        })}
        {found.length === 0 && <li className="py-12 text-center text-[13px] text-zinc-500">No indicator matches “{query}”.</li>}
      </ul>
    </ReplayDialog>
  );
};
