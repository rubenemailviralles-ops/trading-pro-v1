import type { InputConfig } from 'oakscriptjs';
import type { PlotOverride } from 'lightweight-charts-indicators/render';
import { saveSetting } from '../storage';
import { INDICATORS, IndicatorEntry } from './catalogue';
import { cleanRecipes, MICHAELS_BANDS, Recipe } from './recipe';

export { CATEGORIES, INDICATORS } from './catalogue';
export type { IndicatorEntry } from './catalogue';

/** An indicator on the chart, with the settings that differ from its defaults. */
export interface ActiveIndicator {
  key: string;
  id: string;
  inputs: Record<string, unknown>;
  plots: Record<string, PlotOverride>;
  /** Kept with its settings, but not drawn */
  isHidden?: boolean;
}

export const shownIndicators = (indicators: ActiveIndicator[]) => indicators.filter(i => !i.isHidden);

export const INDICATORS_SETTING = 'replay_indicators';
/** For the charts beside the first one, which start with the same ones as that has */
export const indicatorsSettingOf = (slot: number, place = '') => (slot === 0 ? INDICATORS_SETTING : `${place || 'replay'}_indicators_${slot + 1}`);
export const RECIPES_SETTING = 'replay_own_indicators';

const byId = new Map(INDICATORS.map(i => [i.id, i]));
export const findIndicator = (id: string) => byId.get(id);

export const newIndicator = (id: string): ActiveIndicator => ({
  key: `${id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, id, inputs: {}, plots: {},
});

const STARTERS: ActiveIndicator[] = [
  { key: 'ema-20', id: 'ema', inputs: { length: 20 }, plots: {} },
  { key: 'ema-50', id: 'ema', inputs: { length: 50 }, plots: { plot0: { color: '#f59e0b' } } },
];

export const readRecipes = (): Recipe[] => {
  try {
    return cleanRecipes(JSON.parse(localStorage.getItem(RECIPES_SETTING) ?? '[]'));
  } catch (e) {
    console.error('Could not read your own indicators', e);
    return [];
  }
};

export const saveRecipes = (recipes: Recipe[]) => saveSetting(RECIPES_SETTING, JSON.stringify(recipes));

const FAVOURITES_SETTING = 'replay_favourites';

/** The ids of the starred indicators, the newest last. */
export const readFavourites = (): string[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FAVOURITES_SETTING) ?? '[]');
    return Array.isArray(saved) ? [...new Set(saved.filter((id): id is string => typeof id === 'string'))] : [];
  } catch (e) {
    console.error('Could not read the favourite indicators', e);
    return [];
  }
};

export const saveFavourites = (ids: string[]) => saveSetting(FAVOURITES_SETTING, JSON.stringify(ids));

export const findRecipe = (id: string, recipes: Recipe[]) => (id === MICHAELS_BANDS.recipe.id ? MICHAELS_BANDS.recipe : recipes.find(r => r.id === id));

export const readIndicators = (recipes: Recipe[], setting = INDICATORS_SETTING): ActiveIndicator[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(setting) ?? localStorage.getItem(INDICATORS_SETTING) ?? 'null');
    if (Array.isArray(saved)) return saved.filter(i => byId.has(i?.id) || findRecipe(i?.id, recipes)).map(i => ({ ...i, inputs: i.inputs ?? {}, plots: i.plots ?? {} }));
  } catch (e) {
    console.error('Could not read saved indicators', e);
  }
  return STARTERS;
};

export const saveIndicators = (indicators: ActiveIndicator[], setting = INDICATORS_SETTING) => saveSetting(setting, JSON.stringify(indicators));

/** The first few numbers that tell two copies apart, such as "14, 3". */
export const inputSummary = (entry: IndicatorEntry, inputs: Record<string, unknown>) =>
  entry.inputConfig
    .filter(i => (i.type === 'int' || i.type === 'float') && i.display !== 'none')
    .slice(0, 3)
    .map(i => String(inputs[i.id] ?? i.defval))
    .join(', ');

type Rule = string | { input: string; eq?: unknown; ne?: unknown } | { not: Rule } | { any: Rule[] } | { all: Rule[] };

const isMet = (rule: Rule, values: Record<string, unknown>): boolean => {
  if (typeof rule === 'string') return Boolean(values[rule]);
  if ('not' in rule) return !isMet(rule.not, values);
  if ('any' in rule) return rule.any.some(r => isMet(r, values));
  if ('all' in rule) return rule.all.every(r => isMet(r, values));
  if ('eq' in rule) return values[rule.input] === rule.eq;
  if ('ne' in rule) return values[rule.input] !== rule.ne;
  return Boolean(values[rule.input]);
};

/** Whether an input has any effect, given the other settings. */
export const isInputActive = (input: InputConfig, values: Record<string, unknown>): boolean => {
  const { active } = input as { active?: Rule };
  return active === undefined || isMet(active, values);
};
