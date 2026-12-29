/**
 * Persistence for the app's saved data.
 *
 * The three large records (systems, live trades, journals) live in IndexedDB,
 * because embedded screenshots quickly outgrow localStorage's ~5 MB cap. Small
 * settings stay in localStorage. No save failure is swallowed: failed keys are
 * tracked and shown by <SaveStatusBanner />.
 *
 * Call loadAppData() once before rendering. After that readData() is synchronous.
 */
export type DataKey = 'trading_systems_data' | 'live_trades_data' | 'trading_journals_data';

const DATA_KEYS: DataKey[] = ['trading_systems_data', 'live_trades_data', 'trading_journals_data'];
const DB_NAME = 'trading_pro';
const STORE = 'data';
// Set once this browser's data lives in IndexedDB. If IndexedDB later fails to
// open, we must stop rather than start empty and look as if the data were gone.
const MARKER_KEY = 'trading_data_in_indexeddb';

export interface SaveStatus {
  /** Names of records whose latest changes are not on disk. */
  failedKeys: string[];
}

const cache = new Map<DataKey, unknown>();
const unsaved = new Set<DataKey>(); // changed since the last write started
const failed = new Map<string, unknown>(); // values that could not be written
const listeners = new Set<() => void>();
let backend: 'indexedDB' | 'localStorage' = 'indexedDB';
export const hasLargeStorage = () => backend === 'indexedDB';
let dbPromise: Promise<IDBDatabase> | null = null;
let draining: Promise<void> | null = null;
let status: SaveStatus = { failedKeys: [] };

// --- IndexedDB -------------------------------------------------------------

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        // Browsers may close the connection; reopen it on next use.
        db.onclose = () => { dbPromise = null; };
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
    });
    dbPromise = opening;
    opening.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

async function dbRead(): Promise<Map<DataKey, unknown>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const found = new Map<DataKey, unknown>();
    const tx = db.transaction(STORE, 'readonly');
    DATA_KEYS.forEach(key => {
      const request = tx.objectStore(STORE).get(key);
      request.onsuccess = () => {
        if (request.result !== undefined) found.set(key, request.result);
      };
    });
    tx.oncomplete = () => resolve(found);
    tx.onabort = () => reject(tx.error);
  });
}

/** Writes all entries in one transaction; resolves only once it is committed. */
async function dbWrite(entries: [DataKey, unknown][]): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Save was aborted'));
    entries.forEach(([key, value]) => tx.objectStore(STORE).put(value, key));
  });
}

// --- Loading and migration ---------------------------------------------------

function readLegacy(): Map<DataKey, unknown> {
  const found = new Map<DataKey, unknown>();
  DATA_KEYS.forEach(key => {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    try {
      found.set(key, JSON.parse(raw));
    } catch (e) {
      // Leave the unreadable copy where it is rather than deleting it.
      console.error(`Could not parse saved ${key}`, e);
    }
  });
  return found;
}

/** Loads saved data, moving it from localStorage to IndexedDB on first run. */
export async function loadAppData(): Promise<void> {
  let stored: Map<DataKey, unknown>;
  try {
    stored = await dbRead();
  } catch (e) {
    if (localStorage.getItem(MARKER_KEY)) throw e;
    console.error('IndexedDB is unavailable, using localStorage', e);
    backend = 'localStorage';
    readLegacy().forEach((value, key) => cache.set(key, value));
    return;
  }

  stored.forEach((value, key) => cache.set(key, value));
  const toMigrate = [...readLegacy()].filter(([key]) => !stored.has(key));
  toMigrate.forEach(([key, value]) => cache.set(key, value));

  if (toMigrate.length > 0) {
    try {
      await dbWrite(toMigrate);
    } catch (e) {
      // The originals are untouched, so keep using them.
      console.error('Could not move saved data to IndexedDB', e);
      if (stored.size === 0) backend = 'localStorage';
      else toMigrate.forEach(([key]) => recordFailure(key, cache.get(key), e));
      return;
    }
    // Only now that the copy is committed is it safe to free the old space.
    toMigrate.forEach(([key]) => localStorage.removeItem(key));
  }
  saveSetting(MARKER_KEY, 'true');
}

// --- Saving ------------------------------------------------------------------

export function readData<T>(key: DataKey): T | undefined {
  return cache.get(key) as T | undefined;
}

/** Records a new value and saves it in the background. */
export function saveData(key: DataKey, value: unknown): void {
  if (cache.get(key) === value) return;
  cache.set(key, value);
  unsaved.add(key);
  void settle();
}

/** Resolves when nothing is waiting to be written: true if all of it was saved. */
export function flush(): Promise<boolean> {
  endPause();
  return settle();
}

async function settle(): Promise<boolean> {
  while (draining || unsaved.size > 0) {
    draining ??= drain().finally(() => { draining = null; });
    await draining;
  }
  return failed.size === 0;
}

// Each write copies the whole record, which takes a while once a journal holds many pictures. Then the next one
// waits a little, so that typing does not stall on every key. Leaving the page, or flush(), ends the wait.
const MAX_PAUSE_MS = 1000;
let endPause = () => {};
const pause = (ms: number) => new Promise<void>(resolve => {
  const timer = setTimeout(resolve, ms);
  endPause = () => { clearTimeout(timer); resolve(); };
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') endPause(); });
window.addEventListener('pagehide', () => endPause());

// One write at a time, always of the newest value, so quick edits (such as
// typing in the journal) cannot pile up or land out of order.
async function drain(): Promise<void> {
  while (unsaved.size > 0) {
    const key = unsaved.values().next().value as DataKey;
    unsaved.delete(key);
    const value = cache.get(key);
    const startedAt = performance.now();
    try {
      if (backend === 'indexedDB') await dbWrite([[key, value]]);
      else localStorage.setItem(key, JSON.stringify(value));
      clearFailure(key);
    } catch (e) {
      recordFailure(key, value, e);
    }
    const took = performance.now() - startedAt;
    if (unsaved.size === 1 && unsaved.has(key) && took > 20) await pause(Math.min(MAX_PAUSE_MS, took * 5));
  }
}

/** Saves a small setting to localStorage without ever throwing. */
export function saveSetting(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
    clearFailure(key);
  } catch (e) {
    recordFailure(key, value, e);
  }
}

export async function retryFailedSaves(): Promise<void> {
  [...failed].forEach(([key, value]) => {
    if ((DATA_KEYS as string[]).includes(key)) unsaved.add(key as DataKey);
    else saveSetting(key, value as string);
  });
  await flush();
}

// --- Save status ---------------------------------------------------------------

function recordFailure(key: string, value: unknown, error: unknown) {
  console.error(`Could not save ${key}`, error);
  failed.set(key, value);
  publishStatus();
}

function clearFailure(key: string) {
  if (failed.delete(key)) publishStatus();
}

function publishStatus() {
  status = { failedKeys: [...failed.keys()] };
  listeners.forEach(listener => listener());
}

export function subscribeSaveStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getSaveStatus(): SaveStatus {
  return status;
}

// Ask before the page closes while anything is not on disk yet.
window.addEventListener('beforeunload', event => {
  endPause();
  if (draining || failed.size > 0) event.preventDefault();
});
