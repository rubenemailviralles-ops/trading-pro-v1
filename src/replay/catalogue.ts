import catalogue from 'virtual:indicator-catalogue';

export type IndicatorEntry = (typeof catalogue)[number];
export const INDICATORS: IndicatorEntry[] = [...catalogue].sort((a, b) => a.name.localeCompare(b.name));
export const CATEGORIES = [...new Set(INDICATORS.map(i => i.category))].sort();
