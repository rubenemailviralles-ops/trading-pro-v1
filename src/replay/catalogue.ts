import catalogue from 'virtual:indicator-catalogue';
import { Extras, OWN_ENTRIES } from './own';

export type IndicatorEntry = (typeof catalogue)[number] & Extras;
export const INDICATORS: IndicatorEntry[] = [...catalogue, ...OWN_ENTRIES].sort((a, b) => a.name.localeCompare(b.name));
export const CATEGORIES = [...new Set(INDICATORS.map(i => i.category))].sort();
