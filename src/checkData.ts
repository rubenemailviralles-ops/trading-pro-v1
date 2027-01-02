import { BacktestTrade, JournalEntry, LiveTrade, TradingSystem } from './types';

/**
 * Repairs saved data that is damaged or comes from another program, so that one bad record can't stop the app.
 * Sound data is returned as it is, not as a copy.
 */
type Fields = Record<string, unknown>;

const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown) => typeof value === 'string';
const isNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
const isTexts = (value: unknown) => Array.isArray(value) && value.every(isText);
const isOneOf = (...options: unknown[]) => (value: unknown) => options.includes(value);
const newId = () => `repaired-${Math.random().toString(36).slice(2, 11)}`;

interface Rule { isValid: (value: unknown) => boolean; repair: (value: unknown) => unknown; isOptional?: boolean }

const toText = (value: unknown) => (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) ? String(value) : '');
const toNumber = (value: unknown) => (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : undefined);

const text: Rule = { isValid: isText, repair: toText };
const optional = (isValid: Rule['isValid'], repair: Rule['repair'] = () => undefined): Rule => ({ isValid, repair, isOptional: true });
const optionalNumber = optional(isNumber, toNumber);
const numberOrEmpty = optional(value => value === '' || isNumber(value), value => toNumber(value) ?? '');

const repairFields = <T,>(record: Fields, rules: Record<string, Rule>): T => {
  let fixed = record;
  Object.entries(rules).forEach(([name, { isValid, repair, isOptional }]) => {
    const value = record[name];
    if (isValid(value) || (isOptional && value === undefined)) return;
    if (fixed === record) fixed = { ...record };
    fixed[name] = repair(value);
  });
  return fixed as T;
};

/** Repairs each record and leaves out what is none. Two records never share an id. */
const repairList = <T extends { id: string }>(value: unknown, repair: (record: Fields, index: number) => T): T[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const fixed = value.filter(isRecord).map((record, index) => {
    const item = repair(record, index);
    const next = seen.has(item.id) ? { ...item, id: newId() } : item;
    seen.add(next.id);
    return next;
  });
  return fixed.length === value.length && fixed.every((item, i) => item === value[i]) ? value as T[] : fixed;
};

const id: Rule = { isValid: value => isText(value) && value !== '', repair: value => toText(value) || newId() };
const numbered = (index: number): Rule => ({ isValid: isNumber, repair: () => index + 1 });
const isSnapshot = (value: unknown) => value === undefined || value === null || (isRecord(value) && isText(value.image) && isNumber(value.at));
const snapshots = optional(value => isRecord(value) && isSnapshot(value.open) && isSnapshot(value.close),
  value => (isRecord(value) ? Object.fromEntries(Object.entries(value).filter(([, picture]) => isSnapshot(picture))) : undefined));
const closedBy = optional(isOneOf('stop', 'trail', 'target'));
const isHit = (value: unknown) => isRecord(value) && isNumber(value.price) && isNumber(value.time) && isOneOf('stop', 'target')(value.reason);
const isTrail = (value: unknown) => isRecord(value) && isNumber(value.size) && isNumber(value.seconds) && isOneOf('percent', 'steps', 'atr', 'candles', 'swing', 'average')(value.kind);
const isLevels = (value: unknown): value is Fields => isRecord(value) && isNumber(value.stop) && isNumber(value.since);
const chartRules: Record<string, Rule> = {
  trailR: optionalNumber, breakEvenR: optionalNumber, trailedTo: optionalNumber, marketId: optional(isText), trail: optional(isTrail), hit: optional(isHit),
};
const isSound = (record: Fields, rules: Record<string, Rule>) => Object.entries(rules).every(([name, { isValid }]) => record[name] === undefined || isValid(record[name]));
const isBroker = (value: unknown): value is Fields => isRecord(value) && isText(value.key) && isText(value.name);
// The link to an open trade at a broker is kept whenever it still says which one
const isBrokerLive = (value: unknown) => isRecord(value) && isText(value.symbol);
const brokerRules: Record<string, Rule> = {
  volume: optionalNumber, profit: optionalNumber, fees: optionalNumber, currency: optional(isText), source: optional(isText), live: optional(isBrokerLive),
};
const again = optional(value => isRecord(value) && isNumber(value.at) && (value.r === null || isNumber(value.r)));

const repairBacktest = (record: Fields, index: number) => repairFields<BacktestTrade>(record, {
  id, tradeNumber: numbered(index), notes: text,
  pair: optional(isText, toText), date: optional(isText), time: optional(isText), direction: optional(isOneOf('long', 'short')),
  outcome: { isValid: isOneOf('win', 'loss', 'breakeven', ''), repair: () => '' },
  rMultiple: { isValid: value => value === '' || isNumber(value), repair: value => toNumber(value) ?? '' },
  entryPrice: numberOrEmpty, stopLoss: numberOrEmpty, exitPrice: numberOrEmpty, duration: numberOrEmpty,
  tags: optional(isTexts), snapshots, again, closedBy,
});

const repairLiveTrade = (record: Fields, index: number) => repairFields<LiveTrade>(record, {
  id, systemId: text, tradeNumber: numbered(index), pair: text, notes: text, date: text,
  direction: { isValid: isOneOf('long', 'short'), repair: () => 'long' },
  // Without a known state it must not be watched as an open trade
  status: { isValid: isOneOf('active', 'won', 'lost', 'breakeven'), repair: () => 'breakeven' },
  entryPrice: { isValid: isNumber, repair: value => toNumber(value) ?? 0 },
  stopLoss: optionalNumber, takeProfit: optionalNumber, exitPrice: optionalNumber, rMultiple: optionalNumber, duration: optionalNumber, riskPercent: optionalNumber,
  propAccount: optional(isText),
  time: optional(isText), image: optional(isText), tags: optional(isTexts), mistakes: optional(isTexts),
  rulesFollowed: optional(isTexts), rulesBroken: optional(isTexts), snapshots, again, closedBy,
  chart: optional(value => isLevels(value) && isSound(value, chartRules), value => (isLevels(value) ? repairFields(value, chartRules) : undefined)),
  broker: optional(value => isBroker(value) && isSound(value, brokerRules), value => (isBroker(value) ? repairFields(value, brokerRules) : undefined)),
});

export const checkLiveTrades = (value: unknown): LiveTrade[] => repairList(value, repairLiveTrade);

export const checkSystems = (value: unknown): TradingSystem[] => repairList(value, record => {
  const system = repairFields<TradingSystem>(record, {
    id, name: { isValid: isText, repair: value => toText(value) || 'Unnamed system' }, description: text, notes: text,
    rules: optional(isTexts), plan: optional(value => isRecord(value) && isRecord(value.recipe) && isRecord(value.setup)),
    images: { isValid: isTexts, repair: value => (Array.isArray(value) ? value.filter(isText) : []) },
    createdAt: { isValid: value => isText(value) && !Number.isNaN(Date.parse(value as string)), repair: () => new Date().toISOString() },
  });
  const backtests = repairList(system.backtests, repairBacktest);
  return backtests === system.backtests ? system : { ...system, backtests };
});

export const checkJournals = (value: unknown): Record<string, JournalEntry> => {
  if (!isRecord(value)) return {};
  let isSound = true;
  const fixed = Object.entries(value).flatMap(([date, entry]) => {
    const next = isRecord(entry) && /^\d{4}-\d{2}-\d{2}$/.test(date) ? repairFields<JournalEntry>(entry, {
      date: { isValid: day => day === date, repair: () => date },
      personalJournal: text, marketOpenThoughts: text, tradeExecutionThoughts: text, endOfDayAnalysis: text,
      disciplineScore: optionalNumber, updatedAt: optional(isText),
    }) : null;
    if (next !== entry) isSound = false;
    return next ? [[date, next] as const] : [];
  });
  return isSound ? value as unknown as Record<string, JournalEntry> : Object.fromEntries(fixed);
};
