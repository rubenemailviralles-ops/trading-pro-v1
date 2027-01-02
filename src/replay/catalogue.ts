import catalogue from 'virtual:indicator-catalogue';
import { LICENCES, OPEN, OpenIndicator, SOURCE_LINK } from './open';
import { Extras, OWN_ENTRIES } from './own';

type LibraryEntry = (typeof catalogue)[number];
export type IndicatorEntry = LibraryEntry & Extras;

/** "showZigZag1" and "     Period     ➞" both as people write them */
const tidy = (title: string) => {
  const words = title.replace(/_/g, ' ').replace(/([a-z])([A-Z0-9])/g, title.includes(' ') ? '$1$2' : '$1 $2').replace(/[➞?]|--/g, ' ').replace(/\s+/g, ' ').trim();
  return words && words[0].toUpperCase() + (title.includes(' ') ? words.slice(1) : words.slice(1).toLowerCase());
};

const OPPOSITES: [string, string][] = [['Upper', 'Lower'], ['Top', 'Bottom'], ['Overbought', 'Oversold'], ['Buying', 'Selling'], ['Accumulation', 'Distribution'], ['uptrend', 'downtrend']];
const opposite = (title: string) => {
  const both = OPPOSITES.flatMap(([a, b]) => [[a, b], [b, a]]).find(([a]) => title.includes(a));
  return both && title.replace(both[0], both[1]);
};

/** An entry of the library under the names the app gives it, with what its signals are and who made it */
const named = (entry: LibraryEntry, open: OpenIndicator): IndicatorEntry => {
  const lines = open.lines ?? {};
  const fixed = open.fixed ?? {};
  return {
    ...entry, name: open.name, shortName: open.shortName, description: open.description, category: open.category, aliases: open.aliases, events: open.events,
    metadata: { ...entry.metadata, title: open.name, shortTitle: open.shortName },
    defaultInputs: { ...entry.defaultInputs, ...fixed },
    inputConfig: entry.inputConfig.filter(i => !(i.id in fixed)).map(i => ({ ...i, title: tidy(i.title || i.id) })),
    plotConfig: entry.plotConfig.map(p => {
      const title = lines[p.id];
      const mirror = title && Object.keys(lines).find(id => lines[id] === opposite(title));
      return { ...p, title: title ?? tidy(p.title || p.id), ...(mirror ? { mirror } : {}) };
    }),
    lines: Object.keys(lines),
    credit: { author: open.author, title: open.title, licence: LICENCES[open.licence].name, link: LICENCES[open.licence].link, source: `${SOURCE_LINK}${open.id}.ts` },
  };
};

const openById = new Map(OPEN.map(o => [o.id, o]));
export const INDICATORS: IndicatorEntry[] = [
  ...catalogue.map(entry => { const open = openById.get(entry.id); return open ? named(entry, open) : entry; }), ...OWN_ENTRIES,
].sort((a, b) => a.name.localeCompare(b.name));
export const CATEGORIES = [...new Set(INDICATORS.map(i => i.category))].sort();
