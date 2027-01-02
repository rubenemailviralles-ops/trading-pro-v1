import { localeOr } from '../../i18n';
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Search, Sparkles } from 'lucide-react';
import { keepMarket, loadLongLists, useMarketLists } from '../../markets/finder';
import { CATEGORIES, Category, isChosen, isNewMarket, isOffered, knownMarkets, Market } from '../../replay/markets';
import { ReplayDialog } from './IndicatorPicker';

/** Marks the markets that only show prices with the user's own Twelve Data key. */
export const KeyBadge: React.FC<{ market: Market }> = ({ market }) =>
  market.source === 'twelvedata' ? <span className="key-badge" title="Needs a free Twelve Data key">Key</span> : null;

type CategoryTabsProps =
  | { hasAll?: false; selected: Category; onSelect: (category: Category) => void }
  | { hasAll: true; selected: View; onSelect: (view: View) => void };

export const CategoryTabs: React.FC<CategoryTabsProps> = props => (
  <div className="replay-categories flex gap-1.5 overflow-x-auto sm:flex-wrap" role="group" aria-label="Kind of market">
    {props.hasAll && <button type="button" aria-pressed={props.selected === null} onClick={() => props.onSelect(null)} className={`replay-chip is-small ${props.selected === null ? 'is-selected' : ''}`}>All</button>}
    {props.hasAll && <button type="button" aria-pressed={props.selected === 'new'} onClick={() => props.onSelect('new')} className={`replay-chip is-small ${props.selected === 'new' ? 'is-selected' : ''}`}><Sparkles className="inline w-3 h-3 mr-1 -mt-0.5" />New</button>}
    {CATEGORIES.map(({ id, name }) => (
      <button key={id} type="button" aria-pressed={props.selected === id} onClick={() => props.onSelect(id)} className={`replay-chip is-small ${props.selected === id ? 'is-selected' : ''}`}>{name}</button>
    ))}
  </div>
);

const dayText = (day: string) => new Date(day).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short', timeZone: 'UTC' });
const SHORT = 12; // of each kind, before one kind is chosen
const PAGE = 120;
const textOf = new WeakMap<Market, string>();
const searchText = (m: Market) => {
  let text = textOf.get(m);
  if (text === undefined) textOf.set(m, text = `${m.pair} ${m.pair.replace('/', '')} ${m.name} ${CATEGORIES.find(c => c.id === m.category)!.name}`.toLowerCase());
  return text;
};

/** Every market there is, the best known ones first. The long lists come in once they are downloaded. */
const useAllMarkets = () => {
  const version = useMarketLists();
  const [long, setLong] = useState<Market[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const load = () => {
    setHasFailed(false);
    loadLongLists().then(setLong, e => { console.warn('Could not download the long market lists', e); setHasFailed(true); });
  };
  useEffect(load, []);
  const markets = useMemo(() => {
    const known = knownMarkets().filter(isOffered);
    const ids = new Set(known.map(m => m.id));
    return [...known, ...(long ?? []).filter(m => !ids.has(m.id) && !isChosen(m))];
  }, [version, long]);
  return { markets, isLoading: long === null && !hasFailed, retry: hasFailed ? load : null };
};

type View = Category | 'new' | null;

export const MarketDialog: React.FC<{ market: Market | null; title?: string; /** Left out of the list */ except?: string; startsAt?: View; onPick: (id: string) => void; onClose: () => void }> = ({ market, title = 'Markets', except, startsAt = null, onPick, onClose }) => {
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>(startsAt);
  const [count, setCount] = useState(PAGE);
  const { markets, isLoading, retry } = useAllMarkets();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const choose = (next: View) => { setView(next); setCount(PAGE); };

  const groups = useMemo(() => {
    const found = markets.filter(m => m.id !== except && (view === 'new' ? isNewMarket(m) : !view || m.category === view) && words.every(word => searchText(m).includes(word)));
    const wanted = words.join('');
    // A short name that was typed in full comes before names that only contain it
    const rank = (m: Market) => {
      const short = m.pair.toLowerCase();
      return short.replace('/', '') === wanted || short.split('/')[0] === wanted ? 0 : short.startsWith(wanted) ? 1 : ` ${m.name.toLowerCase()}`.includes(` ${words[0]}`) ? 2 : 3;
    };
    if (wanted) found.sort((a, b) => rank(a) - rank(b));
    if (view === 'new') return [{ id: 'new', name: 'Listed in the last 30 days', markets: found.sort((a, b) => b.since.localeCompare(a.since)) }];
    return CATEGORIES.map(c => ({ ...c, markets: found.filter(m => m.category === c.id) })).sort((a, b) => (wanted ? Math.min(4, ...a.markets.slice(0, 1).map(rank)) - Math.min(4, ...b.markets.slice(0, 1).map(rank)) : 0));
  }, [markets, except, view, query]).filter(g => g.markets.length > 0);

  return (
    <ReplayDialog title={title} onClose={onClose} className="sm:max-w-2xl h-[85vh] sm:h-[640px]">
      <div className="p-4 pb-3 space-y-3 border-b border-zinc-800">
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input
            type="search" value={query} onChange={e => { setQuery(e.target.value); setCount(PAGE); }} placeholder={`Search ${markets.length.toLocaleString('en-US')} markets`} aria-label="Search markets"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] text-zinc-100"
          />
        </label>
        <CategoryTabs hasAll selected={view} onSelect={choose} />
        {retry
          ? <p role="alert" className="text-xs text-amber-400">The full lists of stocks, funds and currencies could not be loaded. <button type="button" onClick={retry} className="underline cursor-pointer">Try again</button></p>
          : <p className="text-xs text-zinc-500">{isLoading ? 'Loading the full lists…' : <>Markets marked <span className="key-badge">Key</span> need your free Twelve Data key. The others work right away.</>}</p>}
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain p-2">
        {groups.map(group => (
          <section key={group.id} aria-label={group.name}>
            <h4 className="replay-group">{group.name} <span className="font-normal tabular-nums">{group.markets.length.toLocaleString('en-US')}</span></h4>
            <ul className="grid sm:grid-cols-2">
              {group.markets.slice(0, view ? count : SHORT).map(m => (
                <li key={m.id}>
                  <button type="button" aria-pressed={m.id === market?.id} onClick={() => { onClose(); keepMarket(m); if (m.id !== market?.id) onPick(m.id); }} className="replay-row">
                    <span className="min-w-0 mr-auto">
                      <span className="block text-[13px] font-medium text-zinc-100">{m.pair}</span>
                      <span className="block text-xs text-zinc-500 truncate">{m.name}{view === 'new' && `, since ${dayText(m.since)}`}</span>
                    </span>
                    {view !== 'new' && isNewMarket(m) && <span className="key-badge is-new">New</span>}
                    <KeyBadge market={m} />
                  </button>
                </li>
              ))}
            </ul>
            {group.markets.length > (view ? count : SHORT) && (
              <button type="button" onClick={() => (view ? setCount(count + PAGE) : choose(group.id as Category))} className="replay-button w-full mt-1 mb-2">
                {view ? 'Show more' : `Show all ${group.name.toLowerCase()}`}
              </button>
            )}
          </section>
        ))}
        {groups.length === 0 && <p className="py-12 text-center text-[13px] text-zinc-500">{isLoading ? 'Loading…' : words.length > 0 ? `No market matches “${query}”.` : 'Nothing new in the last 30 days.'}</p>}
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
