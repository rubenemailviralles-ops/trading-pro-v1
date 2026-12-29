import { Backup, buildBackup } from '../backupFile';
import { forgetTradeKey, readTradeKey, saveTradeKey, TradeKey } from '../bybitTrade';
import { dbGet, dbPut, dbRun } from '../storage';
import { AUTH_STORAGE_KEY, User } from './api';

/**
 * Whose data is on this device. The app always works on one set of data. When another profile signs in,
 * the set of the last one is put away under its name, and comes back when it signs in again.
 */
const SIGNED_IN = 'profile';
const OWNER = 'owner';
const PENDING = 'pending_switch';
const JOINED_BACKUP = 'before_sync';
const PER_PROFILE = ['trading_systems_data', 'live_trades_data', 'trading_journals_data', 'sync_state', 'sync_stamp', JOINED_BACKUP];
/** The email that last signed in here, to fill in the next time. */
export const LAST_EMAIL = 'last_profile_email';
const SHARED_SETTINGS = [SIGNED_IN, LAST_EMAIL, AUTH_STORAGE_KEY, 'trading_data_in_indexeddb'];

/** The part of a profile that is kept outside the app's database: its settings and its key to Bybit. */
interface Outside {
  settings: Record<string, string>;
  tradeKey: TradeKey | null;
}
interface PutAway extends Outside {
  data: Record<string, unknown>;
}

export const signedInProfile = (): User | null => {
  try {
    const user = JSON.parse(localStorage.getItem(SIGNED_IN) ?? 'null');
    return typeof user?.id === 'string' ? user : null;
  } catch {
    return null;
  }
};
/** Every other tab of the app reloads when this changes. */
export const rememberProfile = (user: User) => localStorage.setItem(SIGNED_IN, JSON.stringify(user));
export const forgetProfile = () => localStorage.removeItem(SIGNED_IN);
export const onProfileChanged = (listener: () => void) =>
  window.addEventListener('storage', event => { if (event.key === SIGNED_IN || event.key === null) listener(); });

const ownSettings = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter(key => !SHARED_SETTINGS.includes(key)).map(key => [key, localStorage.getItem(key)!]));

/** Finishes a switch, also one that was cut short by closing the app. */
export async function finishSwitch(): Promise<void> {
  const pending = await dbGet<Outside>(PENDING);
  if (!pending) return;
  Object.keys(ownSettings()).forEach(key => localStorage.removeItem(key));
  Object.entries(pending.settings).forEach(([key, value]) => localStorage.setItem(key, value));
  if (pending.tradeKey) await saveTradeKey(pending.tradeKey);
  else await forgetTradeKey();
  await dbRun('readwrite', store => { store.delete(PENDING); });
}

/** Makes the data of this profile the data of the app. Data without an owner becomes the profile's own. */
export async function switchTo(userId: string): Promise<void> {
  await finishSwitch();
  const owner = await dbGet<string>(OWNER);
  if (owner === userId) return;
  if (owner === undefined) return dbPut(OWNER, userId);

  const outside: Outside = { settings: ownSettings(), tradeKey: await readTradeKey() };
  await dbRun('readwrite', store => {
    const data: Record<string, unknown> = {};
    const keys = PER_PROFILE.flatMap(key => [key, `version:${key}`]);
    keys.forEach(key => {
      const request = store.get(key);
      request.onsuccess = () => { if (request.result !== undefined) data[key] = request.result; };
    });
    const next = store.get(`profile:${userId}`);
    // Requests are answered in order, so everything above has been read by now
    next.onsuccess = () => {
      const back: PutAway | undefined = next.result;
      store.put({ ...outside, data } satisfies PutAway, `profile:${owner}`);
      keys.forEach(key => (back && key in back.data ? store.put(back.data[key], key) : store.delete(key)));
      store.delete(`profile:${userId}`);
      store.put({ settings: back?.settings ?? {}, tradeKey: back?.tradeKey ?? null } satisfies Outside, PENDING);
      store.put(userId, OWNER);
    };
  });
  await finishSwitch();
}

/** Undoes taking over this device's data, for a profile that turned out to be the wrong one before anything was synced. */
export const releaseData = () => dbRun<void>('readwrite', store => { store.delete(OWNER); });

/** A copy of what was on this device before it was combined with the profile. */
export const keepJoinedBackup = () => dbPut(JOINED_BACKUP, buildBackup());
export const readJoinedBackup = () => dbGet<Backup>(JOINED_BACKUP);
