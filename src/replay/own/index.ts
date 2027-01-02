import { registerIndicator } from 'lightweight-charts-indicators/loader';
import type { IndicatorRegistryEntry } from 'lightweight-charts-indicators';
import { calculateOwn, inputsOf, Own, OwnEvent } from './kit';
import type { OpenEvent } from '../open';
import { BOOKER } from './booker';
import { CAMPUS } from './campus';
import { CLASSICS } from './classics';
import { COMMUNITY } from './community';
import { ICT } from './ict';
import { LEVELS } from './levels';
import { LIQUIDITY } from './liquidity';
import { MOMENTUM } from './momentum';
import { STRUCTURE } from './structure';
import { TREND } from './trend';
import { VOLUME } from './volume';

export const OWN: Own[] = [...TREND, ...MOMENTUM, ...VOLUME, ...STRUCTURE, ...LEVELS, ...ICT, ...LIQUIDITY, ...CAMPUS, ...COMMUNITY, ...BOOKER, ...CLASSICS];

/** What an indicator of the app can say on top of those of the library */
export interface Extras {
  events?: (OwnEvent | OpenEvent)[];
  aliases?: string[];
  /** The plots that have a value of their own. All of them, when left out. */
  lines?: string[];
  /** Who wrote it, under which licence, and where its code can be read */
  credit?: { author: string; title: string; licence: string; link: string; source: string };
}

export const OWN_ENTRIES: (Omit<IndicatorRegistryEntry, 'calculate' | 'createRun'> & Extras)[] = OWN.map(own => {
  const inputConfig = inputsOf(own);
  const defaultInputs = Object.fromEntries(inputConfig.map(i => [i.id, i.defval]));
  const metadata = { title: own.name, shortTitle: own.shortName, overlay: own.overlay };
  const drawn = { inputConfig, defaultInputs, metadata, plotConfig: own.lines, hlineConfig: own.levels ?? [], fillConfig: own.fills ?? [] };
  // Found by the charts, the tests and the alerts alike, as they all load indicators by their id
  registerIndicator({ id: own.id, ...drawn, calculate: (bars, inputs) => calculateOwn(own, bars as never, inputs) }, { id: own.id, name: own.name, shortName: own.shortName, category: own.category });
  return { id: own.id, group: 'custom', name: own.name, shortName: own.shortName, description: own.description, category: own.category, overlay: own.overlay, ...drawn, events: own.events, aliases: own.aliases };
});
