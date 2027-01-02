import type {Plugin} from 'vite';
import {OPEN} from './src/replay/open';

// Virtual module with the settings of every indicator that chart replay offers.
const CATALOGUE = 'virtual:indicator-catalogue';

// These compare the chart with other markets, which replay has no prices for.
const NEEDS_OTHER_MARKETS = ['open-interest', 'correlation-coefficient', 'performance'];

/**
 * lightweight-charts-indicators ships about 20 MB of code. Most of it is ports of community
 * scripts that keep their authors' own licences, many of them unclear. This keeps only the
 * MIT-licensed standard indicators and candlestick patterns, and the community scripts of
 * src/replay/open.ts, whose licences allow it. Each is loaded when first used.
 */
export function indicatorPlugin(): Plugin {
  const readCatalogue = async () => {
    const {indicatorRegistry} = await import('lightweight-charts-indicators');
    const open = new Set(OPEN.map(o => o.id));
    return indicatorRegistry.filter(e => (open.has(e.id) || ['standard', 'candlestick'].includes(e.group)) && !NEEDS_OTHER_MARKETS.includes(e.id));
  };

  return {
    name: 'replay-indicators',
    config: () => ({optimizeDeps: {exclude: ['lightweight-charts-indicators']}}),
    resolveId: id => (id === CATALOGUE ? `\0${CATALOGUE}` : undefined),
    async load(id) {
      if (id !== `\0${CATALOGUE}`) return;
      // JSON drops the calculations, which are loaded one by one instead
      const entries = (await readCatalogue()).map(entry => ({...entry, alertConditions: undefined}));
      return `export default ${JSON.stringify(entries)};`;
    },
    async transform(code, id) {
      if (!/lightweight-charts-indicators\/dist\/loader\/loader\.js/.test(id)) return;
      const kept = new Set((await readCatalogue()).map(entry => entry.id));
      let removed = 0;
      const slim = code
        .replace(/^ +"([\w-]+)": \(\) => import\("[^"]+"\),?\n/gm, (line, name) => {
          if (kept.has(name)) return line;
          removed++;
          return '';
        })
        .replace(/var COMMUNITY_STYLE_OUTPUTS = \{\n[\s\S]*?\n\};\n/, 'var COMMUNITY_STYLE_OUTPUTS = {};\n');
      if (removed < 1000) this.error('The indicator library changed its layout: community scripts were not left out.');
      return {code: slim, map: null};
    },
  };
}
