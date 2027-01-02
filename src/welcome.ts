import { INITIAL_SYSTEMS } from './data';
import { readData } from './storage';
import { BacktestTrade, JournalEntry, LiveTrade, TradingSystem } from './types';

/** How a new user chose to begin. */
export type Start = 'import' | 'empty' | 'look';

export const WELCOME_KEY = 'welcome_choice'; // how the user began. Missing until they chose
export const FIRST_STEPS_KEY = 'first_steps'; // 'on' while the list of first steps shows

const SAMPLE_NOTES = {
  win: /^Clean momentum break out during active volume peak\. TP reached at (\S+)R\.$/,
  breakeven: /^Price struggled near local high, rolled over, stopped out at breakeven at \d\d:\d\d\.$/,
  loss: /^Fakeout breakout during session overlap, stopped out cleanly at \S+R\.$/,
};

/** True for a trade that the app made up. Once the user changes anything about it, it counts as theirs. */
export const isSampleTrade = (trade: BacktestTrade): boolean => {
  if (!trade.outcome || trade.pair || trade.entryPrice || trade.tags?.length || trade.snapshots) return false;
  const match = SAMPLE_NOTES[trade.outcome].exec(trade.notes);
  return !!match && (trade.outcome !== 'win' || Number(match[1]) === trade.rMultiple);
};

export const hasSamples = (system?: TradingSystem): boolean => !!system?.backtests?.some(isSampleTrade);

const isUntouched = (system: TradingSystem) => INITIAL_SYSTEMS.some(sample =>
  sample.id === system.id && sample.name === system.name && sample.description === system.description && sample.notes === system.notes)
  && !system.rules?.length && (system.backtests ?? []).every(isSampleTrade);

/** Takes out the made-up trades, and the sample systems that hold nothing of the user's own. */
export const withoutSamples = (systems: TradingSystem[], liveTrades: LiveTrade[]): TradingSystem[] => systems
  .filter(system => !isUntouched(system) || liveTrades.some(t => t.systemId === system.id))
  .map(system => hasSamples(system)
    ? { ...system, backtests: system.backtests.filter(t => !isSampleTrade(t)).map((t, i) => ({ ...t, tradeNumber: i + 1 })) }
    : system);

/** Puts back the sample systems that are not there. */
export const withSamples = (systems: TradingSystem[]): TradingSystem[] => systems.some(hasSamples)
  ? systems
  : [...systems, ...INITIAL_SYSTEMS.map(sample => systems.some(s => s.id === sample.id) ? { ...sample, id: `${sample.id}-${Date.now().toString(36)}` } : sample)];

export const makeSystem = (name: string): TradingSystem => ({
  id: `system-${Math.random().toString(36).slice(2, 11)}`,
  name, description: '', notes: '', images: [], backtests: [], createdAt: new Date().toISOString(),
});

export const hasJournal = (): boolean => Object.values(readData<Record<string, JournalEntry>>('trading_journals_data') ?? {}).some(entry =>
  [entry?.personalJournal, entry?.marketOpenThoughts, entry?.tradeExecutionThoughts, entry?.endOfDayAnalysis].some(text => text?.trim()));

/** True when there is nothing in the app but the samples, and the user has not chosen how to begin. */
export const isNewUser = (systems: TradingSystem[], liveTrades: LiveTrade[]): boolean =>
  !localStorage.getItem(WELCOME_KEY) && liveTrades.length === 0 && withoutSamples(systems, liveTrades).length === 0 && !hasJournal();
