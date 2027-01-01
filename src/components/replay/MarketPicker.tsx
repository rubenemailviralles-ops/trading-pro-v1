import React, { useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { CATEGORIES, Category, Market, MARKETS } from '../../replay/markets';
import { ReplayDialog } from './IndicatorPicker';

/** Marks the markets that only show prices with the user's own Twelve Data key. */
export const KeyBadge: React.FC<{ market: Market }> = ({ market }) =>
  market.source === 'twelvedata' ? <span className="key-badge" title="Needs a free Twelve Data key">Key</span> : null;

type CategoryTabsProps =
  | { hasAll?: false; selected: Category; onSelect: (category: Category) => void }
  | { hasAll: true; selected: Category | null; onSelect: (category: Category | null) => void };

export const CategoryTabs: React.FC<CategoryTabsProps> = props => (
  <div className="replay-categories flex gap-1.5 overflow-x-auto" role="group" aria-label="Kind of market">
    {props.hasAll && <button type="button" aria-pressed={props.selected === null} onClick={() => props.onSelect(null)} className={`replay-chip is-small ${props.selected === null ? 'is-selected' : ''}`}>All</button>}
    {CATEGORIES.map(({ id, name }) => (
      <button key={id} type="button" aria-pressed={props.selected === id} onClick={() => props.onSelect(id)} className={`replay-chip is-small ${props.selected === id ? 'is-selected' : ''}`}>{name}</button>
    ))}
  </div>
);

export const MarketDialog: React.FC<{ market: Market | null; title?: string; /** Left out of the list */ except?: string; onPick: (id: string) => void; onClose: () => void }> = ({ market, title = 'Markets', except, onPick, onClose }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | null>(null);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = CATEGORIES.filter(c => !category || c.id === category).map(c => ({
    ...c,
    markets: MARKETS.filter(m => m.category === c.id && m.id !== except && words.every(word => `${m.pair} ${m.pair.replace('/', '')} ${m.name} ${c.name}`.toLowerCase().includes(word))),
  })).filter(g => g.markets.length > 0);

  return (
    <ReplayDialog title={title} onClose={onClose} className="sm:max-w-2xl h-[85vh] sm:h-[640px]">
      <div className="p-4 pb-3 space-y-3 border-b border-zinc-800">
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input
            type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={`Search ${MARKETS.length} markets`} aria-label="Search markets"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] text-zinc-100"
          />
        </label>
        <CategoryTabs hasAll selected={category} onSelect={setCategory} />
        <p className="text-xs text-zinc-500">Markets marked <span className="key-badge">Key</span> need your free Twelve Data key. The others work right away.</p>
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain p-2">
        {groups.map(group => (
          <section key={group.id} aria-label={group.name}>
            <h4 className="replay-group">{group.name}</h4>
            <ul className="grid sm:grid-cols-2">
              {group.markets.map(m => (
                <li key={m.id}>
                  <button type="button" aria-pressed={m.id === market?.id} onClick={() => { onClose(); if (m.id !== market?.id) onPick(m.id); }} className="replay-row">
                    <span className="min-w-0 mr-auto">
                      <span className="block text-[13px] font-medium text-zinc-100">{m.pair}</span>
                      <span className="block text-xs text-zinc-500 truncate">{m.name}</span>
                    </span>
                    <KeyBadge market={m} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {groups.length === 0 && <p className="py-12 text-center text-[13px] text-zinc-500">No market matches “{query}”.</p>}
      </div>
    </ReplayDialog>
  );
};

/** The market of the chart, as a button that opens the whole list. */
export const MarketPicker: React.FC<{ market: Market; onPick: (id: string) => void; isWide?: boolean }> = ({ market, onPick, isWide }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={`Market: ${market.pair}, ${market.name}`} aria-haspopup="dialog" title={market.note ?? market.name} onClick={() => setIsOpen(true)} className={isWide ? 'maker-select w-full flex items-center justify-between gap-2 text-left cursor-pointer' : 'live-market'}>
        <span className="truncate">{market.pair}{isWide && `, ${market.name}`}</span><ChevronDown className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
      </button>
      {isOpen && <MarketDialog market={market} onPick={onPick} onClose={() => setIsOpen(false)} />}
    </>
  );
};
