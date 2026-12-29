import React, { useCallback, useEffect, useState } from 'react';
import { Palette, Settings2, Sigma, Wand2, X } from 'lucide-react';
import { Candle } from '../../replay/engine';
import { ActiveIndicator, findIndicator, findRecipe, INDICATORS_SETTING, inputSummary, newIndicator, readIndicators, readRecipes, saveIndicators, RECIPES_SETTING, saveRecipes } from '../../replay/indicators';
import { useSettingsChanged } from '../../storage';
import { copyRecipe, MICHAELS_BANDS, partName, Recipe } from '../../replay/recipe';
import { ChartLookDialog } from './ChartLookDialog';
import { IndicatorMaker } from './IndicatorMaker';
import { IndicatorPicker } from './IndicatorPicker';
import { IndicatorSettings } from './IndicatorSettings';

/** The indicators on the chart and the user's own ones. The replay and the live chart share them. */
export const useIndicatorTools = (onOpenMaker?: () => void) => {
  const [recipes, setRecipes] = useState<Recipe[]>(readRecipes);
  const [indicators, setIndicators] = useState<ActiveIndicator[]>(() => readIndicators(recipes));
  const [failed, setFailed] = useState<string[]>([]);
  const [isPicking, setIsPicking] = useState(false);
  const [editedKey, setEditedKey] = useState<string | null>(null);
  /** The indicator maker: a recipe to change, or null to start a new one. Closed while undefined. */
  const [making, setMaking] = useState<Recipe | null>();

  const [isStyling, setIsStyling] = useState(false);

  useSettingsChanged([INDICATORS_SETTING, RECIPES_SETTING], () => {
    const latest = readRecipes();
    setRecipes(latest);
    setIndicators(readIndicators(latest));
  });
  useEffect(() => saveIndicators(indicators), [indicators]);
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
    recipes, indicators, setIndicators, failed, markFailed, isPicking, setIsPicking, editedKey, setEditedKey, making, setMaking,
    openMaker, saveRecipe, deleteRecipe, isStyling, setIsStyling, isDialogOpen: isStyling || isPicking || editedKey !== null || making !== undefined,
  };
};

type Tools = ReturnType<typeof useIndicatorTools>;

export const IndicatorButtons: React.FC<{ tools: Tools }> = ({ tools }) => (
  <>
    <button type="button" onClick={() => tools.setIsPicking(true)} className="replay-button is-tool" aria-label="Indicators"><Sigma className="w-4 h-4" /><span className="hidden sm:inline">Indicators</span></button>
    <button type="button" onClick={() => tools.openMaker(null)} className="replay-button is-tool" aria-label="Create an indicator" title="Create your own indicator"><Wand2 className="w-4 h-4" /><span className="hidden sm:inline">Create</span></button>
    <button type="button" onClick={() => tools.setIsStyling(true)} className="replay-icon look-shortcut" aria-label="Chart customization" title="Chart customization"><Palette className="w-4 h-4" /></button>
  </>
);

/** What is on the chart, each with its settings and a button to take it off. */
export const IndicatorChips: React.FC<{ tools: Tools }> = ({ tools: { indicators, setIndicators, recipes, failed, openMaker, setEditedKey } }) => {
  if (indicators.length === 0) return null;
  return (
    <ul className="replay-active" aria-label="Indicators on the chart">
      {indicators.map(i => {
        const recipe = findRecipe(i.id, recipes);
        if (recipe) {
          return (
            <li key={i.key} className={failed.includes(i.key) ? 'has-failed' : ''}>
              <button type="button" onClick={() => openMaker(recipe.id === MICHAELS_BANDS.recipe.id ? copyRecipe(recipe, 'My bands') : recipe)} title={failed.includes(i.key) ? 'Could not be drawn' : recipe.parts.map(partName).join(', ')}>
                <i style={{ background: recipe.bands[0]?.up ?? 'var(--color-zinc-500)' }} />
                {recipe.name}
                <Settings2 className="w-3 h-3 text-zinc-500" />
              </button>
              <button type="button" aria-label={`Remove ${recipe.name}`} onClick={() => setIndicators(list => list.filter(x => x.key !== i.key))}><X className="w-3 h-3" /></button>
            </li>
          );
        }
        const entry = findIndicator(i.id);
        if (!entry) return null;
        const color = i.plots[entry.plotConfig[0]?.id]?.color ?? entry.plotConfig[0]?.color;
        const summary = inputSummary(entry, i.inputs);
        return (
          <li key={i.key} className={failed.includes(i.key) ? 'has-failed' : ''}>
            <button type="button" onClick={() => setEditedKey(i.key)} title={failed.includes(i.key) ? 'Could not be drawn with these settings' : `${entry.name} settings`}>
              <i style={{ background: color && color !== 'transparent' ? color : 'var(--color-zinc-500)' }} />
              {entry.shortName}{summary && <span className="text-zinc-500 tabular-nums">{summary}</span>}
              <Settings2 className="w-3 h-3 text-zinc-500" />
            </button>
            <button type="button" aria-label={`Remove ${entry.name}`} onClick={() => setIndicators(list => list.filter(x => x.key !== i.key))}><X className="w-3 h-3" /></button>
          </li>
        );
      })}
    </ul>
  );
};

interface IndicatorDialogsProps {
  tools: Tools;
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
