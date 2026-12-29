/**
 * Persistence for the app's saved data.
 *
 * The three large records (systems, live trades, journals) live in IndexedDB,
 * because embedded screenshots quickly outgrow localStorage's ~5 MB cap. Small
 * settings stay in localStorage. No save failure is swallowed: failed keys are
 * tracked and shown by <SaveStatusBanner />.
 *
 * Call loadAppData() once before rendering. After that readData() is synchronous.
 *
 * Several tabs, and the sync with the trader's other devices, change the same data.
 * Each record has a version, so a write that finds a newer one is merged with it.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { SetStateAction } from 'react';
import { merge } from './merge';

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
const seen = new Map<DataKey, { value: unknown; version: number }>(); // what is on disk, as far as this tab knows
const dataListeners = new Set<() => void>();
const settingListeners = new Set<(keys: string[]) => void>();
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('trading_pro_data');
const unsaved = new Set<DataKey>(); // changed since the last write started
const failed = new Map<string, unknown>(); // values that could not be written
const listeners = new Set<() => void>();
let backend: 'indexedDB' | 'localStorage' = 'indexedDB';
export const hasLargeStorage = () => backend === 'indexedDB';
let dbPromise: Promise<IDBDatabase> | null = null;
let draining: Promise<void> | null = null;
let writing: DataKey | null = null;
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

const versionKey = (key: DataKey) => `version:${key}`;

/** Runs one transaction and resolves with what `work` put in the result, only once it is committed. */
export async function dbRun<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, done: (result: T) => void) => void): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let result: T;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error('Save was aborted'));
    work(tx.objectStore(STORE), value => { result = value; });
  });
}

/** Extra records of the profile and its sync, next to the app's data. */
export const dbGet = <T,>(key: string): Promise<T | undefined> =>
  dbRun('readonly', (store, done) => { const request = store.get(key); request.onsuccess = () => done(request.result); });

export const dbPut = (key: string, value: unknown): Promise<void> => dbRun('readwrite', store => { store.put(value, key); });

type Stored = { value: unknown; version: number };

function dbRead(keys: DataKey[]): Promise<Map<DataKey, Stored>> {
  return dbRun('readonly', (store, done) => {
    const found = new Map<DataKey, Stored>();
    done(found);
    keys.forEach(key => {
      const value = store.get(key);
      const version = store.get(versionKey(key));
      version.onsuccess = () => {
        if (value.result !== undefined) found.set(key, { value: value.result, version: version.result ?? 0 });
      };
    });
  });
}

/** Writes a record, or merges it with what another tab wrote since this one last looked. */
function dbSave(key: DataKey, value: unknown): Promise<Stored> {
  const known = seen.get(key);
  return dbRun('readwrite', (store, done) => {
    const request = store.get(versionKey(key));
    request.onsuccess = () => {
      const version: number = request.result ?? 0;
      const put = (next: unknown) => {
        store.put(next, key);
        store.put(version + 1, versionKey(key));
        done({ value: next, version: version + 1 });
      };
      if (version === (known?.version ?? 0)) return put(value);
      const newer = store.get(key);
      newer.onsuccess = () => put(merge(known?.value, value, newer.result, true));
    };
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
  let stored: Map<DataKey, Stored>;
  try {
    stored = await dbRead(DATA_KEYS);
  } catch (e) {
    if (localStorage.getItem(MARKER_KEY)) throw e;
    console.error('IndexedDB is unavailable, using localStorage', e);
    backend = 'localStorage';
    readLegacy().forEach((value, key) => cache.set(key, value));
    return;
  }

  stored.forEach((record, key) => {
    seen.set(key, record);
    cache.set(key, record.value);
  });
  const toMigrate = [...readLegacy()].filter(([key]) => !stored.has(key));
  toMigrate.forEach(([key, value]) => cache.set(key, value));

  if (toMigrate.length > 0) {
    try {
      for (const [key, value] of toMigrate) {
        const saved = await dbSave(key, value);
        seen.set(key, saved);
        cache.set(key, saved.value);
      }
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
  dataListeners.forEach(notify => notify());
  void flush();
}

const subscribeData = (listener: () => void) => {
  dataListeners.add(listener);
  return () => { dataListeners.delete(listener); };
};

/** Runs `listener` after any record or setting changed, so that the sync knows there is something to send. */
export function subscribeChanges(listener: () => void): () => void {
  const onSetting = () => listener();
  dataListeners.add(listener);
  settingListeners.add(onSetting);
  return () => {
    dataListeners.delete(listener);
    settingListeners.delete(onSetting);
  };
}

/** A saved record as React state. It also follows changes from other tabs and devices. */
export function useSavedData<T>(key: DataKey, initial: () => T): [T, (next: SetStateAction<T>) => void] {
  useState(() => saveData(key, initial()));
  const value = useSyncExternalStore(subscribeData, () => cache.get(key) as T);
  const setValue = useCallback((next: SetStateAction<T>) => {
    saveData(key, typeof next === 'function' ? (next as (current: T) => T)(cache.get(key) as T) : next);
  }, [key]);
  return [value, setValue];
}

// Another tab saved this record
if (channel) channel.onmessage = async ({ data: key }: MessageEvent<DataKey>) => {
  if (backend !== 'indexedDB' || unsaved.has(key) || writing === key) return; // the write under way finds and merges it
  const before = cache.get(key);
  try {
    const stored = (await dbRead([key])).get(key);
    if (!stored || cache.get(key) !== before || stored.version <= (seen.get(key)?.version ?? 0)) return;
    seen.set(key, stored);
    cache.set(key, stored.value);
    dataListeners.forEach(notify => notify());
  } catch (e) {
    console.error('Could not read what another tab saved', e);
  }
};

/** Resolves when nothing is waiting to be written: true if all of it was saved. */
export async function flush(): Promise<boolean> {
  while (draining || unsaved.size > 0) {
    draining ??= drain().finally(() => { draining = null; });
    await draining;
  }
  return failed.size === 0;
}

// One write at a time, always of the newest value, so quick edits (such as
// typing in the journal) cannot pile up or land out of order.
async function drain(): Promise<void> {
  while (unsaved.size > 0) {
    const key = unsaved.values().next().value as DataKey;
    unsaved.delete(key);
    const value = cache.get(key);
    writing = key;
    try {
      if (backend === 'indexedDB') {
        const saved = await dbSave(key, value);
        seen.set(key, saved);
        if (saved.value !== value) {
          // Another tab's changes came in. Edits made here in the meantime are put on top of them.
          const isEdited = cache.get(key) !== value;
          cache.set(key, isEdited ? merge(value, cache.get(key), saved.value, true) : saved.value);
          if (isEdited) unsaved.add(key);
          dataListeners.forEach(notify => notify());
        }
        channel?.postMessage(key);
      } else localStorage.setItem(key, JSON.stringify(value));
      clearFailure(key);
    } catch (e) {
      recordFailure(key, value, e);
    } finally {
      writing = null;
    }
  }
}

/** Saves a small setting to localStorage without ever throwing. */
export function saveSetting(key: string, value: string): void {
  try {
    const isNew = localStorage.getItem(key) !== value;
    localStorage.setItem(key, value);
    clearFailure(key);
    if (isNew) settingListeners.forEach(notify => notify([]));
  } catch (e) {
    recordFailure(key, value, e);
  }
}

/** Saves settings that changed on another device, and tells the parts of the app that show them. */
export function applySettings(settings: Record<string, string>): void {
  Object.entries(settings).forEach(([key, value]) => saveSetting(key, value));
  settingListeners.forEach(notify => notify(Object.keys(settings)));
}

/** Runs `reload` when another tab or device changed one of these settings. */
export function onSettingsChanged(keys: string[], reload: () => void): () => void {
  const onChange = (changed: string[]) => { if (changed.some(key => keys.includes(key))) reload(); };
  const onOtherTab = (event: StorageEvent) => { if (event.key) onChange([event.key]); };
  settingListeners.add(onChange);
  window.addEventListener('storage', onOtherTab);
  return () => {
    settingListeners.delete(onChange);
    window.removeEventListener('storage', onOtherTab);
  };
}

export function useSettingsChanged(keys: string[], reload: () => void): void {
  const latest = useRef(reload);
  useEffect(() => { latest.current = reload; });
  const list = keys.join();
  useEffect(() => onSettingsChanged(list.split(','), () => latest.current()), [list]);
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
  if (draining || failed.size > 0) event.preventDefault();
});
