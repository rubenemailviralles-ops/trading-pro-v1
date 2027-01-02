import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Eye, EyeOff, Palette, Settings, Sigma, Wand2, X } from 'lucide-react';
import { Candle } from '../../replay/engine';
import { ActiveIndicator, findIndicator, findRecipe, indicatorsSettingOf, inputSummary, newIndicator, readIndicators, readRecipes, saveIndicators, saveRecipes, shownIndicators } from '../../replay/indicators';
import { saveSetting } from '../../storage';
import { copyRecipe, MICHAELS_BANDS, partName, Recipe } from '../../replay/recipe';
import { ChartLookDialog } from './ChartLookDialog';
import { IndicatorMaker } from './IndicatorMaker';
import { IndicatorPicker } from './IndicatorPicker';
import { IndicatorSettings } from './IndicatorSettings';

const FOLDED_SETTING = 'chart_names_folded';

/**
 * The indicators on the chart and the user's own ones. The replay and the live chart share them. A chart beside
 * another one has its own list, and shares the user's own indicators with `main`.
 */
export const useIndicatorTools = (onOpenMaker?: () => void, main?: MainTools, slot = 0, place = ''): Tools => {
  const ownRecipes = useState<Recipe[]>(readRecipes);
  const [recipes, setRecipes] = main ? [main.recipes, main.setRecipes] as const : ownRecipes;
  const setting = indicatorsSettingOf(slot, place);
  const [indicators, setIndicators] = useState<ActiveIndicator[]>(() => readIndicators(recipes, setting));
  const unchanged = useRef(indicators);
  /** Those that are drawn. The chart draws again for a new list, so it stays the same between changes. */
  const shown = useMemo(() => shownIndicators(indicators), [indicators]);
  const [failed, setFailed] = useState<string[]>([]);
  const [isPicking, setIsPicking] = useState(false);
  const [editedKey, setEditedKey] = useState<string | null>(null);
  /** The indicator maker: a recipe to change, or null to start a new one. Closed while undefined. */
  const [making, setMaking] = useState<Recipe | null>();

  const [isStyling, setIsStyling] = useState(false);
  /** The names on the chart are folded away */
  const ownFolded = useState(() => localStorage.getItem(FOLDED_SETTING) === '1');
  const [isFolded, setIsFolded] = main ? [main.isFolded, main.setIsFolded] as const : ownFolded;
  useEffect(() => saveSetting(FOLDED_SETTING, isFolded ? '1' : '0'), [isFolded]);

  // The chart beside another one follows that one's list until it gets its own
  useEffect(() => { if (!main || indicators !== unchanged.current) saveIndicators(indicators, setting); }, [indicators]);
  useEffect(() => saveRecipes(recipes), [recipes]);

  const openMaker = (recipe: Recipe | null) => { onOpenMaker?.(); setIsPicking(false); setMaking(recipe); };
  const saveRecipe = (recipe: Recipe) => {
    setRecipes(list => (list.some(r => r.id === recipe.id) ? list.map(r => (r.id === recipe.id ? recipe : r)) : [...list, recipe]));
    setIndicators(list => (list.some(i => i.id === recipe.id) ? list : [...list, newIndicator(recipe.id)]));
    setMaking(undefined);
  };
  const deleteRecipe = (id: string) => {
    setIndicators(list => list.filter(i => i.id !== id));
    setRecipes(list => list.filter(r => r.id !== id));
  };
  const markFailed = useCallback((key: string, hasFailed: boolean) => {
    setFailed(current => (current.includes(key) === hasFailed ? current : hasFailed ? [...current, key] : current.filter(k => k !== key)));
  }, []);

  return {
    recipes, setRecipes, indicators, shown, setIndicators, failed, markFailed, isPicking, setIsPicking, editedKey, setEditedKey, making, setMaking,
    openMaker, saveRecipe, deleteRecipe, isFolded, setIsFolded, isStyling, setIsStyling, isDialogOpen: isStyling || isPicking || editedKey !== null || making !== undefined,
  };
};

/** What the charts beside the first one share with it */
export type MainTools = Pick<Tools, 'recipes' | 'setRecipes' | 'isFolded' | 'setIsFolded'>;

export interface Tools {
  recipes: Recipe[];
  setRecipes: React.Dispatch<React.SetStateAction<Recipe[]>>;
  indicators: ActiveIndicator[];
  shown: ActiveIndicator[];
  setIndicators: React.Dispatch<React.SetStateAction<ActiveIndicator[]>>;
  failed: string[];
  markFailed: (key: string, hasFailed: boolean) => void;
  isPicking: boolean;
  setIsPicking: (isPicking: boolean) => void;
  editedKey: string | null;
  setEditedKey: (key: string | null) => void;
  making: Recipe | null | undefined;
  setMaking: (recipe: Recipe | null | undefined) => void;
  openMaker: (recipe: Recipe | null) => void;
  saveRecipe: (recipe: Recipe) => void;
  deleteRecipe: (id: string) => void;
  isFolded: boolean;
  setIsFolded: (isFolded: boolean) => void;
  isStyling: boolean;
  setIsStyling: (isStyling: boolean) => void;
  isDialogOpen: boolean;
}

export const IndicatorButtons: React.FC<{ tools: Tools }> = ({ tools }) => (
  <>
    <button type="button" onClick={() => tools.setIsPicking(true)} className="replay-button is-tool" aria-label="Indicators"><Sigma className="w-4 h-4" /><span className="hidden sm:inline">Indicators</span></button>
    <button type="button" onClick={() => tools.openMaker(null)} className="replay-button is-tool" aria-label="Create an indicator" title="Create your own indicator"><Wand2 className="w-4 h-4" /><span className="hidden sm:inline">Create</span></button>
    <button type="button" onClick={() => tools.setIsStyling(true)} className="replay-icon look-shortcut" aria-label="Chart customization" title="Chart customization"><Palette className="w-4 h-4" /></button>
  </>
);

/** What the other charts share with these, the same until it changes. */
export const useMainTools = ({ recipes, setRecipes, isFolded, setIsFolded }: Tools): MainTools =>
  useMemo(() => ({ recipes, setRecipes, isFolded, setIsFolded }), [recipes, isFolded]);

/** What is on the chart. Beside each name are buttons to hide it, change its settings and take it off. */
export const IndicatorChips: React.FC<{ tools: Tools; only?: string; except?: string[] }> = ({ tools: { indicators: all, setIndicators, recipes, failed, openMaker, setEditedKey, isFolded, setIsFolded }, only, except }) => {
  const indicators = all.filter(i => (only ? i.key === only : !except?.includes(i.key)));
  if (indicators.length === 0) return null;
  const canFold = !only && indicators.length > 1;
  const chip = (i: ActiveIndicator, look: { name: string; label: React.ReactNode; color?: string; about: string; onSettings: () => void }) => {
    const hasFailed = !i.isHidden && failed.includes(i.key);
    const settings = `${look.name} settings`;
    const visibility = `${i.isHidden ? 'Show' : 'Hide'} ${look.name}`;
    const remove = `Remove ${look.name}`;
    return (
      <li key={i.key} className={`${hasFailed ? 'has-failed' : ''} ${i.isHidden ? 'is-hidden' : ''}`}>
        <button type="button" className="is-name" onClick={look.onSettings} title={hasFailed ? 'Could not be drawn with these settings' : look.about}>
          <i style={{ background: look.color && look.color !== 'transparent' ? look.color : 'var(--color-zinc-500)' }} />
          {look.label}
        </button>
        <span className="chip-values" data-values={i.key} />
        <button type="button" aria-label={visibility} title={visibility} onClick={() => setIndicators(list => list.map(x => (x.key === i.key ? { ...x, isHidden: !x.isHidden } : x)))}>
          {i.isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
        <button type="button" aria-label={settings} title={settings} onClick={look.onSettings}><Settings className="w-3.5 h-3.5" /></button>
        <button type="button" aria-label={remove} title={remove} onClick={() => setIndicators(list => list.filter(x => x.key !== i.key))}><X className="w-3.5 h-3.5" /></button>
      </li>
    );
  };
  return (
    <ul className="replay-active" aria-label="Indicators on the chart">
      {(canFold && isFolded ? [] : indicators).map(i => {
        const recipe = findRecipe(i.id, recipes);
        if (recipe) {
          return chip(i, {
            name: recipe.name, label: recipe.name, color: recipe.bands[0]?.up, about: recipe.parts.map(partName).join(', '),
            onSettings: () => openMaker(recipe.id === MICHAELS_BANDS.recipe.id ? copyRecipe(recipe, 'My bands') : recipe),
          });
        }
        const entry = findIndicator(i.id);
        if (!entry) return null;
        const summary = inputSummary(entry, i.inputs);
        return chip(i, {
          name: summary ? `${entry.name} ${summary}` : entry.name, about: entry.name,
          label: <>{entry.shortName}{summary && <span className="text-zinc-500 tabular-nums">{summary}</span>}</>,
          color: i.plots[entry.plotConfig[0]?.id]?.color ?? entry.plotConfig[0]?.color,
          onSettings: () => setEditedKey(i.key),
        });
      })}
      {canFold && (
        <li className="is-fold">
          <button type="button" aria-expanded={!isFolded} onClick={() => setIsFolded(!isFolded)} aria-label={isFolded ? `Show ${indicators.length} indicator names` : 'Fold the indicator names away'} title={isFolded ? 'Show the indicator names' : 'Fold the names away'}>
            {isFolded ? <><ChevronDown className="w-3.5 h-3.5" />{indicators.length}</> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </li>
      )}
    </ul>
  );
};

interface IndicatorDialogsProps {
  tools: Tools;
  drawings?: unknown[];
  candles: Candle[];
  digits: number;
  seconds: number;
  pair: string;
  isLight: boolean;
  winColor: string;
  lossColor: string;
}

export const IndicatorDialogs: React.FC<IndicatorDialogsProps> = ({ tools, ...chart }) => {
  const { indicators, setIndicators, recipes, editedKey, setEditedKey, making } = tools;
  const edited = indicators.find(i => i.key === editedKey);
  return (
    <>
      {tools.isStyling && <ChartLookDialog isLight={chart.isLight} winColor={chart.winColor} lossColor={chart.lossColor} onClose={() => tools.setIsStyling(false)} />}
      {tools.isPicking && <IndicatorPicker active={indicators} onAdd={id => setIndicators(list => [...list, newIndicator(id)])} onClose={() => tools.setIsPicking(false)} own={{ recipes, onEdit: tools.openMaker, onDelete: tools.deleteRecipe }} />}
      {making !== undefined && <IndicatorMaker initial={making} active={indicators} {...chart} onSave={tools.saveRecipe} onClose={() => tools.setMaking(undefined)} />}
      {edited && (
        <IndicatorSettings
          key={edited.key} indicator={edited}
          onChange={next => setIndicators(list => list.map(i => (i.key === next.key ? next : i)))}
          onRemove={() => { setIndicators(list => list.filter(i => i.key !== edited.key)); setEditedKey(null); }}
          onClose={() => setEditedKey(null)}
        />
      )}
    </>
  );
};
