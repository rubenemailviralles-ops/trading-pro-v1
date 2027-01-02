import { BROKERS, IMPORTERS } from './index';
import { ImporterId, ImportKey } from './importer';
import { BrokerId, TradeAccount, TradeKey } from './broker';

// Keys are kept apart from the app's data and never go into a backup.

/** One account at one broker, such as "okx:demo". */
export type Connection = `${BrokerId}:${TradeAccount}`;
export const connectionOf = (broker: BrokerId, account: TradeAccount): Connection => `${broker}:${account}`;
export const partsOf = (connection: Connection) => connection.split(':') as [BrokerId, TradeAccount];
export type TradeKeys = Partial<Record<Connection, TradeKey>>;
/** A key that only reads the history of a real account. */
export type ImportConnection = `${ImporterId}:import`;
export type ImportKeys = Partial<Record<ImportConnection, ImportKey>>;

const KEY_DB = 'trading_pro_keys';

async function withKeys<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(KEY_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('keys', mode);
      const request = work(tx.objectStore('keys'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Bybit was the only broker once, with demo as its only account, and keeps the name it had then. */
const nameOf = (connection: Connection) => connection.replace(/:demo$/, '').replace(/:real$/, '_real');

export async function readTradeKeys(): Promise<TradeKeys> {
  const all = BROKERS.flatMap(b => (['demo', 'real'] as const).map(a => connectionOf(b.id, a)));
  const saved = await Promise.all(all.map(c => withKeys<TradeKey | undefined>('readonly', store => store.get(nameOf(c)))));
  return Object.fromEntries(all.flatMap((c, i) => (saved[i] ? [[c, { ...saved[i], broker: partsOf(c)[0] }]] : [])));
}
export const saveTradeKey = (key: TradeKey) => withKeys('readwrite', store => store.put(key, nameOf(connectionOf(key.broker, key.account))));
export const forgetTradeKey = (connection: Connection) => withKeys('readwrite', store => store.delete(nameOf(connection)));

const importNameOf = (broker: ImporterId) => `${broker}_import`;
export async function readImportKeys(): Promise<ImportKeys> {
  const saved = await Promise.all(IMPORTERS.map(b => withKeys<ImportKey | undefined>('readonly', store => store.get(importNameOf(b.id)))));
  return Object.fromEntries(IMPORTERS.flatMap((b, i) => (saved[i] ? [[`${b.id}:import`, saved[i]]] : [])));
}
export const saveImportKey = (key: ImportKey) => withKeys('readwrite', store => store.put(key, importNameOf(key.broker)));
export const forgetImportKey = (broker: ImporterId) => withKeys('readwrite', store => store.delete(importNameOf(broker)));
