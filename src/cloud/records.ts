import { BACKUP_LOCAL_DATA_KEYS, BACKUP_SETTINGS } from '../backupFile';
import { INITIAL_SYSTEMS } from '../data';
import { merge } from '../merge';
import { CHARTS_SETTING, ChartStore, openChart, parseCharts, SavedChart, withOpen } from '../replay/savedCharts';
import type { BacktestTrade, JournalEntry, LiveTrade, TradingSystem } from '../types';

/**
 * The trader's data cut into records, so that a change sends one trade instead of everything, and
 * changes to different trades on two devices never touch each other.
 */
export interface Vault {
  systems: TradingSystem[];
  liveTrades: LiveTrade[];
  journals: Record<string, JournalEntry>;
  settings: Record<string, string>;
}

/** Records by "kind/id", as JSON with sorted fields, so equal records are equal texts. */
export type Records = Map<string, string>;

// How a device is laid out for its own screen stays on it. Keys to brokers and paid services are never sent.
const ON_THIS_DEVICE = ['live_chart', 'drawing_prefs'];
export const SYNCED_SETTINGS = [
  ...BACKUP_LOCAL_DATA_KEYS.filter(key => !ON_THIS_DEVICE.includes(key)),
  ...BACKUP_SETTINGS.map(name => `setting_${name}`),
  'broker_deleted_trades',
];

export const keyOf = (kind: string, ...ids: string[]) => [kind, ...ids.map(encodeURIComponent)].join('/');
export const splitKey = (key: string): [string, string] => [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)];
const idsOf = (key: string) => key.split('/').slice(1).map(decodeURIComponent);

// --- Pictures ------------------------------------------------------------------
// Each is sent once, as a record of its own named after its contents.

const isPicture = (value: unknown): value is string => typeof value === 'string' && value.length > 1000 && value.startsWith('data:');
const PICTURE_REF = /"picture:([0-9a-f]{64})"/g;
const names = new Map<string, string>();
const pictures = new Map<string, string>();

const forEachText = (value: unknown, visit: (text: string) => void): void => {
  if (typeof value === 'string') visit(value);
  else if (value && typeof value === 'object') Object.values(value).forEach(item => forEachText(item, visit));
};

/** Names pictures that are new. Records can only be cut once this finds nothing more to do. */
export async function namePictures(vault: Vault): Promise<void> {
  const unnamed = new Set<string>();
  forEachText([vault.systems, vault.liveTrades, vault.journals], text => { if (isPicture(text) && !names.has(text)) unnamed.add(text); });
  for (const picture of unnamed) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(picture));
    addPicture([...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join(''), picture);
  }
}
export const areNamed = (vault: Vault): boolean => {
  let isDone = true;
  forEachText([vault.systems, vault.liveTrades, vault.journals], text => { if (isPicture(text) && !names.has(text)) isDone = false; });
  return isDone;
};
export const addPicture = (name: string, picture: string) => { names.set(picture, name); pictures.set(name, picture); };
export const pictureOf = (name: string) => pictures.get(name);
export const missingPictures = (json: string[]): string[] =>
  [...new Set(json.flatMap(text => [...text.matchAll(PICTURE_REF)].map(match => match[1])))].filter(name => !pictures.has(name));

const toJson = (value: unknown): string => JSON.stringify(value, (_key, item) => {
  if (isPicture(item)) return `picture:${names.get(item)}`;
  if (item && typeof item === 'object' && !Array.isArray(item)) return Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)));
  return item;
});
const fromJson = (json: string) => JSON.parse(json, (_key, item) =>
  (typeof item === 'string' && item.startsWith('picture:') ? pictures.get(item.slice(8)) ?? item : item));

// --- Cutting and putting together ------------------------------------------------

const settingToJson = (key: string, value: string): string => {
  // Which chart is open is up to each device
  if (key === CHARTS_SETTING) return toJson({ json: { charts: parseCharts(value).charts } });
  if (/^\s*[[{]/.test(value)) {
    try {
      return toJson({ json: JSON.parse(value) });
    } catch { /* kept as it is */ }
  }
  return toJson({ text: value });
};
const settingFromJson = (key: string, json: string, current: string | undefined): string => {
  const { json: value, text } = JSON.parse(json);
  if (key === CHARTS_SETTING) {
    const now = parseCharts(current ?? null);
    const charts: SavedChart[] = value.charts;
    let next: ChartStore = { charts, open: Object.fromEntries(Object.entries(now.open).filter(([, id]) => charts.some(c => c.id === id))) };
    // A chart that is new here opens by itself where this device has none open yet
    [...charts].sort((a, b) => b.updatedAt - a.updatedAt).forEach(chart => {
      const isNew = !now.charts.some(c => c.id === chart.id);
      if (isNew && !openChart(next, 'live', chart.marketId)) next = withOpen(next, 'live', chart.marketId, chart.id);
    });
    return JSON.stringify(next);
  }
  return text ?? JSON.stringify(value);
};

export function cut({ systems, liveTrades, journals, settings }: Vault): Records {
  const records: Records = new Map();
  const add = (value: unknown, kind: string, ...ids: string[]) => {
    let key = keyOf(kind, ...ids);
    // Some imported trades share an id. They stay separate records.
    for (let n = 2; records.has(key); n++) key = keyOf(kind, ...ids, String(n));
    const json = toJson(value);
    for (const match of json.matchAll(PICTURE_REF)) records.set(keyOf('picture', match[1]), '');
    records.set(key, json);
  };
  systems.forEach(({ backtests, ...system }) => {
    add(system, 'system', system.id);
    (backtests ?? []).forEach(trade => add(trade, 'backtest', system.id, trade.id));
  });
  if (systems.length > 0) add({ ids: systems.map(s => s.id) }, 'order', 'systems');
  liveTrades.forEach(trade => add(trade, 'live', trade.id));
  Object.entries(journals).forEach(([date, entry]) => add(entry, 'journal', date));
  Object.entries(settings).forEach(([key, value]) => records.set(keyOf('setting', key), settingToJson(key, value)));
  return records;
}

/** Whether a record that is no longer on this device was deleted by the trader. Settings and pictures never are. */
export const canDelete = (key: string) => ['system', 'backtest', 'live', 'journal'].includes(splitKey(key)[0]);

/** Combines two versions of a record. Without a common base, what the profile already has wins. */
export function mergeRecords(key: string, base: string | null, mine: string, theirs: string): string {
  const [left, right] = [JSON.parse(mine), JSON.parse(theirs)];
  const isClosedHere = splitKey(key)[0] === 'live' && left.status !== 'active' && right.status === 'active';
  return toJson(merge(base === null ? undefined : JSON.parse(base), left, right, base !== null || isClosedHere));
}

const momentOf = (trade: { date?: string; time?: string }) => `${trade.date ?? ''} ${trade.time ?? ''}`;
const byMoment = (a: LiveTrade, b: LiveTrade) => (momentOf(a) + a.id < momentOf(b) + b.id ? -1 : 1);

const hasRepeat = (numbers: number[]) => new Set(numbers).size < numbers.length;

/** One trade that two devices imported from the broker on their own is kept once. */
const joinBrokerTrades = (trades: LiveTrade[]): LiveTrade[] => {
  const kept = new Map<string, LiveTrade>();
  trades.forEach(trade => {
    const key = trade.broker?.key;
    if (!key) return;
    const other = kept.get(key);
    if (!other) return void kept.set(key, trade);
    // Every device keeps the same one of the two
    const [first, second] = other.id < trade.id ? [other, trade] : [trade, other];
    const isSecondClosed = second.status !== 'active' && first.status === 'active';
    kept.set(key, { ...(merge(undefined, second, first, isSecondClosed) as LiveTrade), id: first.id });
  });
  const done = new Set<string>();
  return trades.flatMap(trade => {
    const key = trade.broker?.key;
    if (!key) return [trade];
    if (done.has(key)) return [];
    done.add(key);
    const single = kept.get(key)!;
    return [trades.filter(t => t.broker?.key === key).length === 1 ? trade : single];
  });
};

/** Puts changes from other devices into the data. A null means that the record was deleted. */
export function applyChanges(vault: Vault, changes: Map<string, string | null>): Vault {
  let { systems, liveTrades, journals } = vault;
  const settings = { ...vault.settings };
  const backtests = new Map<string, Map<string, string | null>>();
  const live = new Map<string, string | null>();
  let order: string[] | null = null;

  for (const [key, json] of changes) {
    const [kind] = splitKey(key);
    const ids = idsOf(key);
    if (kind === 'system') {
      const now = systems.find(s => s.id === ids[0]);
      if (json === null) {
        // The app needs one system. The last one stays, also when two devices each deleted another.
        if (systems.length > 1) systems = systems.filter(s => s !== now);
      } else {
        const next = { ...fromJson(json), backtests: now?.backtests ?? [] };
        systems = now ? systems.map(s => (s === now ? next : s)) : [...systems, next];
      }
    } else if (kind === 'backtest') backtests.set(ids[0], (backtests.get(ids[0]) ?? new Map()).set(key, json));
    else if (kind === 'live') live.set(key, json);
    else if (kind === 'journal') {
      journals = { ...journals };
      if (json === null) delete journals[ids[0]];
      else journals[ids[0]] = fromJson(json);
    } else if (kind === 'setting' && json !== null) settings[ids[0]] = settingFromJson(ids[0], json, settings[ids[0]]);
    else if (kind === 'order' && json !== null) order = JSON.parse(json).ids;
  }

  const patch = <T extends { id: string }>(list: T[], keysOf: (item: T) => string[], updates: Map<string, string | null>): { list: T[]; added: T[] } => {
    const left = new Map(updates);
    const count = new Map<string, number>();
    const kept = list.flatMap(item => {
      const nth = (count.get(item.id) ?? 0) + 1;
      count.set(item.id, nth);
      const key = keyOf(keysOf(item)[0], ...keysOf(item).slice(1), ...(nth > 1 ? [String(nth)] : []));
      if (!left.has(key)) return [item];
      const json = left.get(key)!;
      left.delete(key);
      return json === null ? [] : [fromJson(json) as T];
    });
    return { list: kept, added: [...left.values()].filter(json => json !== null).map(json => fromJson(json!) as T) };
  };

  systems = systems.map(system => {
    const updates = backtests.get(system.id);
    if (!updates) return system;
    const { list, added } = patch<BacktestTrade>(system.backtests ?? [], t => ['backtest', system.id, t.id], updates);
    let trades = [...list, ...added];
    if (added.length > 0) {
      trades.sort((a, b) => a.tradeNumber - b.tradeNumber || (momentOf(a) + a.id < momentOf(b) + b.id ? -1 : 1));
      if (hasRepeat(trades.map(t => t.tradeNumber))) trades = trades.map((t, i) => (t.tradeNumber === i + 1 ? t : { ...t, tradeNumber: i + 1 }));
    }
    return { ...system, backtests: trades };
  });
  if (order) {
    const place = new Map(order.map((id, i) => [id, i]));
    systems = [...systems].sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity) || 0);
  }

  if (live.size > 0) {
    const { list, added } = patch<LiveTrade>(liveTrades, t => ['live', t.id], live);
    // The journal lists the newest first
    liveTrades = [...added.sort(byMoment).reverse(), ...list];
    if (added.length > 0) {
      liveTrades = joinBrokerTrades(liveTrades);
      for (const systemId of new Set(added.map(t => t.systemId))) {
        const own = liveTrades.filter(t => t.systemId === systemId);
        if (!hasRepeat(own.map(t => t.tradeNumber))) continue;
        const numbers = new Map([...own].sort(byMoment).map((t, i) => [t.id, i + 1]));
        liveTrades = liveTrades.map(t => (t.systemId === systemId && numbers.get(t.id) !== t.tradeNumber ? { ...t, tradeNumber: numbers.get(t.id)! } : t));
      }
    }
  }
  return { systems, liveTrades, journals, settings };
}

// --- Sample systems --------------------------------------------------------------

const isSample = (system: TradingSystem): boolean => {
  const sample = INITIAL_SYSTEMS.find(s => s.id === system.id);
  return sample !== undefined && system.name === sample.name && system.notes === sample.notes && system.description === sample.description
    && !system.rules?.length && system.backtests?.length === sample.backtests.length
    && system.backtests.every(t => !t.pair && !t.entryPrice && !t.tags?.length);
};

/**
 * The samples that every new device starts with. Each device makes up its own trades for them, so they must not
 * pile up in the profile: they give way as soon as the profile has the same system, or any system at all
 * while this device has nothing but samples.
 */
export function placeholders(vault: Vault, isInProfile: (key: string) => boolean, arrives: (key: string) => boolean): TradingSystem[] {
  const isUsed = (system: TradingSystem) => vault.liveTrades.some(t => t.systemId === system.id);
  const samples = vault.systems.filter(s => !isInProfile(keyOf('system', s.id)) && isSample(s));
  const hasOnlySamples = samples.length === vault.systems.length && !samples.some(isUsed);
  return samples.filter(s => hasOnlySamples || arrives(keyOf('system', s.id)));
}

/** Whether there is anything on this device that the trader made. */
export const countOwn = (vault: Vault) => {
  const own = vault.systems.filter(s => !isSample(s));
  return {
    systems: own.length,
    backtests: own.reduce((sum, s) => sum + (s.backtests?.length ?? 0), 0),
    liveTrades: vault.liveTrades.length,
    journalDays: Object.keys(vault.journals).length,
  };
};
