import { applySettings, dbGet, dbRun, flush, readData, saveData, subscribeChanges } from '../storage';
import type { JournalEntry, LiveTrade, TradingSystem } from '../types';
import { Change, CloudApi, CloudError } from './api';
import { addPicture, applyChanges, areNamed, canDelete, cut, mergeRecords, missingPictures, namePictures, pictureOf, placeholders, Records, splitKey, SYNCED_SETTINGS, Vault } from './records';

/**
 * Keeps this device and the profile's online copy the same.
 *
 * For every record the device remembers the last version it shared with the profile. A record that differs
 * from it was changed here and is sent. A record that arrives with a new number was changed elsewhere and is
 * put into the data here, or merged when both happened. The remembered versions are only updated after the
 * data itself is saved, so closing the app at any moment at worst repeats a step.
 */
interface Shared {
  /** Null once the record was deleted. */
  json: string | null;
  rev: number;
}
interface SyncState {
  /** The newest change of the profile that this device has. */
  cursor: number;
  shared: Map<string, Shared>;
}

const STATE = 'sync_state';
const STAMP = 'sync_stamp';
const PUSH_BYTES = 1_500_000;
const PUSH_COUNT = 400;

export const readVault = (): Vault => ({
  systems: readData<TradingSystem[]>('trading_systems_data') ?? [],
  liveTrades: readData<LiveTrade[]>('live_trades_data') ?? [],
  journals: readData<Record<string, JournalEntry>>('trading_journals_data') ?? {},
  settings: Object.fromEntries(SYNCED_SETTINGS.flatMap(key => {
    const value = localStorage.getItem(key);
    return value === null ? [] : [[key, value]];
  })),
});

// The state is large, so it is only read again after another tab wrote it
let known: { stamp: string; state: SyncState } | null = null;

const loadState = async (): Promise<SyncState> => {
  const stamp = await dbGet<string>(STAMP);
  if (stamp && known?.stamp === stamp) return known.state;
  const state = await dbGet<SyncState>(STATE) ?? { cursor: 0, shared: new Map() };
  known = stamp ? { stamp, state } : null;
  return state;
};

const saveState = async (state: SyncState) => {
  const stamp = crypto.randomUUID();
  await dbRun('readwrite', store => { store.put(state, STATE); store.put(stamp, STAMP); });
  known = { stamp, state };
};

export const hasSynced = async () => (await dbGet<string>(STAMP)) !== undefined;

/** Settings live in a storage that browsers can clear on its own. That must not look like the trader reset them. */
export async function restoreClearedSettings(): Promise<void> {
  const { shared } = await loadState();
  const changes = new Map([...shared].filter(([key, { json }]) => splitKey(key)[0] === 'setting' && json !== null).map(([key, { json }]) => [key, json]));
  const { settings } = applyChanges({ systems: [], liveTrades: [], journals: {}, settings: {} }, changes);
  applySettings(settings);
}

const saveVault = (before: Vault, after: Vault) => {
  if (after.systems !== before.systems) saveData('trading_systems_data', after.systems);
  if (after.liveTrades !== before.liveTrades) saveData('live_trades_data', after.liveTrades);
  if (after.journals !== before.journals) saveData('trading_journals_data', after.journals);
  const changed = Object.entries(after.settings).filter(([key, value]) => before.settings[key] !== value);
  if (changed.length > 0) applySettings(Object.fromEntries(changed));
};

/** Texts that were sent without hearing back, so that they are recognised when they return. */
const sent = new Map<string, string | null>();

export async function syncOnce(api: CloudApi, onProgress: (text: string) => void = () => undefined): Promise<void> {
  for (let round = 0; ; round++) {
    if (round === 20) throw new CloudError('Another device keeps changing the same data. The app will try again.');
    const state = await loadState();
    let { cursor } = state;
    const shared = new Map(state.shared);

    const arrived = new Map<string, Shared>();
    for (let rows = await api.pull(cursor); rows.length > 0; rows = await api.pull(cursor)) {
      for (const { kind, id, data, rev } of rows) {
        const key = `${kind}/${id}`;
        if (kind === 'picture' && data !== null) addPicture(id, data);
        arrived.set(key, { json: kind === 'picture' && data !== null ? '' : data, rev });
      }
      cursor = rows[rows.length - 1].rev;
      onProgress(`Getting your data: ${arrived.size} items`);
    }
    // A picture comes before its trade. It is only missing if the app was closed between the two.
    const missing = missingPictures([...arrived.values()].map(({ json }) => json ?? ''));
    if (missing.length > 0) (await api.pictures(missing)).forEach(({ id, data }) => addPicture(id, data));

    let vault = readVault();
    for (; !areNamed(vault); vault = readVault()) await namePictures(vault);

    // Nothing waits from here until the data is changed, so the trader cannot edit it in between
    const isInProfile = (key: string) => typeof shared.get(key)?.json === 'string';
    const arrives = (key: string) => typeof arrived.get(key)?.json === 'string';
    const skipped = new Set(placeholders(vault, isInProfile, arrives));
    const own = { ...vault, systems: vault.systems.filter(s => !skipped.has(s)) };
    let mine: Records = cut(own);
    const changes = new Map<string, string | null>();
    for (const [key, { json: theirs, rev }] of arrived) {
      const base = sent.has(key) && sent.get(key) === theirs ? theirs : shared.get(key)?.json ?? null;
      const here = mine.get(key) ?? null;
      shared.set(key, { json: theirs, rev });
      sent.delete(key);
      let result = theirs;
      if (here !== theirs && here !== base) {
        const wasDeleted = here === null || theirs === null;
        // Deleting a system counts over an edit, because its backtests are gone with it. Any other edit is kept.
        if (wasDeleted && base !== null && key.startsWith('system/')) result = null;
        else if (theirs === base || theirs === null) result = here;
        else if (here !== null) result = mergeRecords(key, base, here, theirs);
      }
      if (result !== here) changes.set(key, result);
    }
    if (changes.size > 0) {
      const merged = applyChanges(own, changes);
      // Until the profile has a system, a new device keeps showing its samples
      const next = merged.systems.length > 0 ? merged : { ...merged, systems: vault.systems };
      saveVault(vault, next);
      mine = cut(merged);
    }
    if (arrived.size > 0) {
      if (!(await flush())) throw new CloudError('This device could not save the changes from your profile. Free up some space.');
    }
    if (arrived.size > 0 || !known) await saveState({ cursor, shared: new Map(shared) });

    const outgoing: Change[] = [];
    const note = (key: string, data: string | null) => {
      const [kind, id] = splitKey(key);
      outgoing.push({ kind, id, data, rev: shared.get(key)?.rev ?? 0 });
    };
    for (const [key, json] of mine) if (shared.get(key)?.json !== json) note(key, json);
    for (const [key, { json }] of shared) if (json !== null && !mine.has(key) && canDelete(key)) note(key, null);
    if (outgoing.length === 0) return;

    // Pictures first, so that no device gets a trade before its picture
    outgoing.sort((a, b) => Number(b.kind === 'picture') - Number(a.kind === 'picture'));
    let isRefused = false;
    for (let from = 0; from < outgoing.length;) {
      const batch: Change[] = [];
      let bytes = 0;
      while (from < outgoing.length && batch.length < PUSH_COUNT && (bytes < PUSH_BYTES)) {
        const change = outgoing[from++];
        const data = change.kind === 'picture' ? pictureOf(change.id) ?? null : change.data;
        if (change.kind === 'picture' && data === null) continue;
        bytes += data?.length ?? 0;
        batch.push({ ...change, data });
      }
      if (batch.length === 0) continue;
      batch.forEach(({ kind, id, data }) => sent.set(`${kind}/${id}`, kind === 'picture' ? '' : data));
      const answers = await api.push(batch);
      answers.forEach(({ kind, id, rev }) => {
        const key = `${kind}/${id}`;
        if (rev === null) isRefused = true;
        else {
          shared.set(key, { json: sent.get(key)!, rev });
          // Numbers without a gap mean that nothing of another device came in between
          if (rev === cursor + 1) cursor = rev;
        }
        sent.delete(key);
      });
      await saveState({ cursor, shared: new Map(shared) });
      onProgress(`Saving your data: ${from} of ${outgoing.length} items`);
    }
    if (!isRefused) return;
  }
}

// --- Running it ------------------------------------------------------------------

export interface SyncStatus {
  phase: 'waiting' | 'syncing' | 'done' | 'failed';
  message?: string;
  needsSignIn?: boolean;
  at?: number;
}
let status: SyncStatus = { phase: 'waiting' };
const listeners = new Set<() => void>();
const publish = (next: SyncStatus) => { status = next; listeners.forEach(notify => notify()); };
export const getSyncStatus = () => status;
export const subscribeSyncStatus = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Only one tab syncs at a time. Others get its changes through the storage. */
const alone = async (work: () => Promise<void>, waits: boolean): Promise<void> => {
  if (!navigator.locks) return work();
  await navigator.locks.request('trading_pro_sync', waits ? {} : { ifAvailable: true }, lock => (lock ? work() : undefined));
};

let running: Promise<boolean> | null = null;
let runAgain = false;

/** Syncs now, and says whether that worked. */
export function sync(api: CloudApi, onProgress?: (text: string) => void): Promise<boolean> {
  if (running) {
    runAgain = true;
    return running;
  }
  const attempt = async () => {
    try {
      publish({ ...status, phase: 'syncing' });
      do {
        runAgain = false;
        await alone(() => syncOnce(api, onProgress), onProgress !== undefined);
      } while (runAgain);
      publish({ phase: 'done', at: Date.now() });
      return true;
    } catch (e) {
      if (!(e instanceof CloudError)) console.error('Sync failed', e);
      publish({
        phase: 'failed', at: status.at,
        message: e instanceof CloudError ? e.message : 'Something went wrong while syncing. Your data is safe on this device.',
        needsSignIn: e instanceof CloudError && e.needsSignIn,
      });
      return false;
    }
  };
  running = attempt().finally(() => { running = null; });
  return running;
}

const AFTER_EDIT_MS = 1500;
const EVERY_MS = 20_000;

/** Syncs after every edit, when the app is opened or closed, and regularly while it is on screen. */
export function keepSyncing(api: CloudApi): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const now = () => {
    clearTimeout(timer);
    if (!status.needsSignIn) void sync(api);
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(now, AFTER_EDIT_MS); };
  const every = setInterval(() => { if (document.visibilityState === 'visible') now(); }, EVERY_MS);
  const stop = subscribeChanges(soon);
  document.addEventListener('visibilitychange', now);
  window.addEventListener('online', now);
  now();
  return () => {
    clearTimeout(timer);
    clearInterval(every);
    stop();
    document.removeEventListener('visibilitychange', now);
    window.removeEventListener('online', now);
  };
}

