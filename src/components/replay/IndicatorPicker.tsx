import React, { useEffect, useState } from 'react';
import { Check, Copy, Pencil, Plus, Search, Star, Trash2, Wand2, X } from 'lucide-react';
import { ActiveIndicator, CATEGORIES, IndicatorEntry, INDICATORS, readFavourites, saveFavourites } from '../../replay/indicators';
import { ModalPortal } from '../ModalPortal';
import { copyRecipe, MICHAELS_BANDS, partName, Recipe } from '../../replay/recipe';

/** Dialog frame shared by the indicator windows. */
export const ReplayDialog: React.FC<{ title: string; className?: string; onClose: () => void; children: React.ReactNode }> = ({ title, className = '', onClose, children }) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <ModalPortal><div className="replay-dialog fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()} className={`flex flex-col w-full max-h-[85vh] rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-zinc-900 text-left shadow-2xl ${className}`}>
        <header className="flex items-center justify-between pl-5 pr-3 py-3 border-b border-zinc-800">
          <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="grid place-items-center w-9 h-9 rounded-lg text-zinc-400 hover:text-zinc-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </header>
        {children}
      </div>
    </div></ModalPortal>
  );
};

const AddedCount: React.FC<{ count: number }> = ({ count }) => (count === 0 ? null : (
  <span className="flex items-center gap-1 text-xs text-emerald-400"><Check className="w-3.5 h-3.5" />{count > 1 ? `${count} added` : 'Added'}</span>
));

/** Stands beside the kinds of indicator, but is a list the user makes */
const FAVOURITES = 'Favourites';
/** What traders, trading forums and well-known traders talk about most */
const POPULAR = 'Popular with traders';
/** Lists by what people look for. Each says which indicators it holds, the best known first. */
const LISTS: Record<string, string[]> = {
  [POPULAR]: [
  'own-smart-money', 'own-ict-concepts', 'own-order-blocks', 'own-gaps', 'own-structure', 'own-liquidity', 'own-liquidity-channels', 'own-killzones', 'own-previous-levels', 'own-volume-profile', 'own-squeeze', 'own-wave-suite', 'own-wave-trend', 'own-atr-trail', 'own-lorentzian', 'own-kernel', 'own-nine-count',
  'own-trendlines', 'own-opening-range', 'own-central-pivot', 'own-tdi', 'own-qqe', 'own-trend-template', 'own-pocket-pivot', 'own-darvas', 'own-signal-targets', 'own-ssl', 'own-half-trend', 'own-range-filter', 'alpha-trend', 'optimized-trend-tracker', 'support-resistance-channels', 'multi-zigzag-harmonic-patterns',
  'bull-market-support-band', 'supertrend', 'vwap', 'ichimoku', 'rsi', 'macd', 'bb',
  ],
  'ICT and liquidity': [
    'own-ict-concepts', 'own-smart-money', 'own-ict-2022', 'own-ict-silver-bullet', 'own-killzones', 'own-gaps', 'own-order-blocks', 'own-liquidity-channels', 'own-liquidity-pools', 'own-liquidity', 'own-ict-breaker', 'own-ict-inversion', 'own-ict-cisd', 'own-ict-bpr', 'own-ict-unicorn',
    'own-ict-power-of-three', 'own-ict-judas', 'own-ict-daily-bias', 'own-ict-opening-gaps', 'own-ict-projections', 'own-ict-quarters', 'own-ict-macros', 'own-ict-candle-range', 'own-ict-displacement', 'own-ict-volume-imbalance', 'own-ict-ipda', 'own-structure', 'own-discount', 'own-false-break', 'own-previous-levels',
    'own-liquidity-clusters', 'own-trend-channels', 'own-liquidation-levels',
  ],
  'The classics': [
    'sma', 'ema', 'rsi', 'macd', 'bb', 'stoch', 'atr', 'adx', 'own-demarker', 'own-accelerator', 'own-gator', 'own-market-facilitation', 'own-chaos-bands', 'own-swing-index', 'own-accumulative-swing', 'own-gann-hilo', 'own-impulse-moves', 'own-narrow-range', 'own-year-range',
    'own-starc', 'own-acceleration-bands', 'own-price-channel', 'own-average-channel', 'own-error-bands', 'own-projection-bands', 'own-vidya', 'own-frama', 'own-triangular', 'own-zlema', 'own-instant-trend', 'own-decycler', 'own-super-smoother', 'own-hamming', 'own-rainbow', 'own-typical-price', 'own-ttm-trend',
    'own-disparity', 'own-pretty-good', 'own-qstick', 'own-zero-lag-macd', 'own-volume-macd', 'own-derivative', 'own-cyber-cycle', 'own-roofing', 'own-gravity', 'own-random-walk', 'own-intraday-momentum', 'own-dynamic-momentum', 'own-relative-momentum', 'own-double-stochastic', 'own-psychological-line', 'own-trend-intensity', 'own-percent-rank', 'own-inertia', 'own-fractal-efficiency', 'own-slope', 'own-r-squared',
    'own-intraday-intensity', 'own-williams-ad', 'own-trade-volume', 'own-volume-zone', 'own-volume-change', 'own-chaikin-volatility', 'own-vertical-horizontal', 'own-ravi', 'own-gopalakrishnan', 'own-thermometer', 'own-range-volatility', 'own-normalized-range',
  ],
  // The 10 most viewed and then the 10 most trusted of each, from public sources
  YouTube: [
    'all-patterns', 'own-chart-patterns', 'macd', 'own-false-break', 'own-supply-demand', 'support-resistance-channels', 'auto-fib-retracement', 'own-five-ema', 'own-smart-money', 'bb',
    'donchian', 'rsi', 'connors-rsi', 'ichimoku', 'supertrend', 'ema', 'vwap', 'own-opening-range', 'atr', 'adx',
  ],
  Instagram: [
    'auto-fib-retracement', 'all-patterns', 'own-smart-money', 'rsi', 'own-supply-demand', 'elliot-wave-impulse', 'macd', 'ichimoku', 'ema', 'support-resistance-channels',
    'own-ict-concepts', 'own-liquidity-pools', 'own-vwap-bands', 'own-opening-range', 'seasonality', 'own-breakout-channels', 'own-structure', 'own-pocket-pivot', 'own-false-break', 'own-previous-levels',
  ],
  Discord: [
    'own-smart-money', 'support-resistance-with-breaks-and-retests', 'own-trendlines', 'own-volume-boxes', 'own-liquidity', 'own-kernel', 'own-breakout-channels', 'own-signal-targets', 'own-fractal-model', 'own-wave-suite',
    'own-ict-quarters', 'own-vector-zones', 'own-market-maker', 'own-tdi', 'own-opening-range', 'pivot-points-standard', 'macd', 'rsi', 'vwap', 'own-wave-trend',
  ],
  'The Real World': [
    'own-michael-bands', 'own-structure-momentum', 'own-previous-levels', 'own-structure', 'own-trend-probability', 'own-for-loop', 'own-squeeze-levels', 'own-squeeze', 'ema', 'rsi', 'macd', 'own-divergences', 'own-smooth-ha', 'supertrend', 'aroon', 'own-z-score', 'own-volume-profile',
  ],
};

interface IndicatorPickerProps {
  title?: string;
  /** What can be picked. All indicators, unless given. */
  indicators?: IndicatorEntry[];
  active: ActiveIndicator[];
  onAdd: (id: string) => void;
  onClose: () => void;
  /** The user's own indicators, shown on top. Left out where only the standard ones can be picked. */
  own?: { recipes: Recipe[]; onEdit: (recipe: Recipe | null) => void; onDelete: (id: string) => void };
}

export const IndicatorPicker: React.FC<IndicatorPickerProps> = ({ title = 'Indicators', indicators = INDICATORS, active, onAdd, onClose, own }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [favourites, setFavourites] = useState(readFavourites);
  const isStarred = (id: string) => favourites.includes(id);
  const toggleStar = (id: string) => {
    const next = isStarred(id) ? favourites.filter(f => f !== id) : [...favourites, id];
    setFavourites(next);
    saveFavourites(next);
  };

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every(word => text.toLowerCase().includes(word));
  const isOverview = !category && words.length === 0;
  const recipes = own ? [MICHAELS_BANDS.recipe, ...own.recipes].filter(r => matches(r.name)) : [];
  const standard = indicators.filter(i => matches([i.name, i.shortName, i.category, ...(i.aliases ?? []), i.credit?.title ?? '', i.credit?.author ?? ''].join(' ')));
  // What is called by the words comes before what only mentions them
  const asked = words.join(' ');
  const rank = (i: IndicatorEntry) => {
    const called = [i.name, i.shortName, ...(i.aliases ?? [])].map(n => n.toLowerCase());
    return called.slice(0, 2).includes(asked) ? 0 : called.includes(asked) ? 1 : called[0].startsWith(asked) ? 2 : called.some(n => n.startsWith(asked)) ? 3 : 4;
  };
  if (asked) standard.sort((a, b) => rank(a) - rank(b));
  const starredRecipes = recipes.filter(r => isStarred(r.id));
  const starred = standard.filter(i => isStarred(i.id));
  const ownFound = category === FAVOURITES ? starredRecipes : category === 'The Real World' ? recipes.filter(r => r.id === MICHAELS_BANDS.recipe.id) : category ? [] : recipes;
  const found = category === FAVOURITES ? starred : category && LISTS[category] ? LISTS[category].flatMap(id => standard.find(i => i.id === id) ?? []) : standard.filter(i => !category || i.category === category);
  const countOf = (id: string) => active.filter(a => a.id === id).length;

  const starButton = (id: string, name: string) => (
    <button type="button" aria-pressed={isStarred(id)} onClick={() => toggleStar(id)} className="replay-icon replay-star" aria-label={`Favourite ${name}`} title={isStarred(id) ? 'Remove from favourites' : 'Add to favourites'}>
      <Star className="w-4 h-4" />
    </button>
  );
  const recipeRow = (r: Recipe) => {
    const isBuiltIn = r.id === MICHAELS_BANDS.recipe.id;
    return (
      <li key={r.id} className="flex items-center">
        <button type="button" onClick={() => onAdd(r.id)} className="replay-row group">
          <span className="min-w-0 mr-auto">
            <span className="block text-[13px] font-medium text-zinc-100">{r.name}</span>
            <span className="block text-xs text-zinc-500 truncate">{isBuiltIn ? MICHAELS_BANDS.about : `Yours: ${r.parts.map(partName).join(', ')}`}</span>
          </span>
          <AddedCount count={countOf(r.id)} />
          <Plus className="w-4 h-4 shrink-0 text-zinc-500 group-hover:text-zinc-100" />
        </button>
        {starButton(r.id, r.name)}
        {isBuiltIn
          ? <button type="button" onClick={() => own!.onEdit(copyRecipe(r, 'My bands'))} className="replay-icon" aria-label={`Make your own version of ${r.name}`} title="Make your own version"><Copy className="w-4 h-4" /></button>
          : deleting === r.id
            ? <button type="button" onClick={() => own!.onDelete(r.id)} onBlur={() => setDeleting(null)} autoFocus className="replay-button is-danger">Delete</button>
            : <>
              <button type="button" onClick={() => own!.onEdit(r)} className="replay-icon" aria-label={`Edit ${r.name}`} title="Edit"><Pencil className="w-4 h-4" /></button>
              <button type="button" onClick={() => setDeleting(r.id)} className="replay-icon" aria-label={`Delete ${r.name}`} title="Delete"><Trash2 className="w-4 h-4" /></button>
            </>}
      </li>
    );
  };

  const indicatorRow = (i: IndicatorEntry) => {
    const count = countOf(i.id);
    return (
      <li key={i.id} className="flex items-center">
        <button type="button" onClick={() => onAdd(i.id)} className="replay-row group">
          <span className="min-w-0 mr-auto">
            <span className="block text-[13px] font-medium text-zinc-100">{i.name}</span>
            {i.description && <span className="block text-xs text-zinc-500 truncate">{i.description}</span>}
          </span>
          <AddedCount count={count} />
          <Plus className="w-4 h-4 shrink-0 text-zinc-500 group-hover:text-zinc-100" />
        </button>
        {starButton(i.id, i.name)}
      </li>
    );
  };

  return (
    <ReplayDialog title={title} onClose={onClose} className="sm:max-w-3xl h-[85vh] sm:h-[640px]">
      <div className="p-4 pb-3 space-y-3 border-b border-zinc-800">
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input
            type="search" autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder={`Search ${indicators.length} indicators`} aria-label="Search indicators"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] text-zinc-100"
          />
        </label>
        <div className="replay-categories flex gap-1.5 overflow-x-auto" role="group" aria-label="Kind of indicator">
          {[null, FAVOURITES, ...Object.keys(LISTS), ...CATEGORIES.filter(c => indicators.some(i => i.category === c))].map(name => (
            <button key={name ?? 'all'} type="button" aria-pressed={category === name} onClick={() => setCategory(name)} className={`replay-chip is-small ${category === name ? 'is-selected' : ''}`}>{name === FAVOURITES && <Star className="inline w-3 h-3 mr-1 -mt-0.5" />}{name ?? 'All'}</button>
          ))}
        </div>
      </div>
      <ul className="flex-1 overflow-y-auto overscroll-contain p-2">
        {own && isOverview && (
          <li>
            <button type="button" onClick={() => own.onEdit(null)} className="maker-banner">
              <Wand2 className="w-5 h-5 shrink-0" />
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold">Create your own indicator</span>
                <span className="block text-xs opacity-80">Combine indicators, colour bands or add buy and sell signals. No code.</span>
              </span>
            </button>
          </li>
        )}
        {isOverview && starred.length + starredRecipes.length > 0 && (
          <>
            <li className="replay-group">Favourites</li>
            {starredRecipes.map(recipeRow)}
            {starred.map(indicatorRow)}
            <li className="replay-group">All indicators</li>
          </>
        )}
        {ownFound.map(recipeRow)}
        {found.map(indicatorRow)}
        {found.length + ownFound.length === 0 && (
          <li className="py-12 text-center text-[13px] text-zinc-500">{category === FAVOURITES && words.length === 0 ? 'Press the star beside an indicator to keep it here.' : `No indicator matches “${query}”.`}</li>
        )}
      </ul>
    </ReplayDialog>
  );
};
