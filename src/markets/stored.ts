import type { Market } from '../replay/markets';
import type { ListedRow, Listings } from './listings';

// Everything here can be found again, so it is kept out of backups
const STORE_KEY = 'market_lists';

export interface StoredLists {
  /** The lists as they were last downloaded */
  listings: Listings | null;
  /** Found on Binance by this device, before they were in those lists */
  found: ListedRow[];
  /** Chosen from the long lists, so that their names are there at once */
  kept: Market[];
}

export const isListings = (file: any): file is Listings =>
  file?.version === 1 && Number.isFinite(file.updatedAt) && Array.isArray(file.binance) && file.binance.length > 0 && file.binance.every((row: unknown) => Array.isArray(row) && row.length >= 5)
  && Array.isArray(file.memes) && Array.isArray(file.newShares);

export const readStoredLists = (): StoredLists => {
  let stored: any = null;
  try {
    stored = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
  } catch { /* they are downloaded again */ }
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  return {
    listings: isListings(stored?.listings) ? stored.listings : null,
    found: list(stored?.found).filter(row => Array.isArray(row) && row.length >= 5),
    kept: list(stored?.kept).filter(m => m && ['id', 'pair', 'symbol', 'name', 'source', 'category', 'since'].every(key => typeof m[key] === 'string') && typeof m.digits === 'number'),
  };
};

export const saveStoredLists = (lists: StoredLists) => {
  // Losing them only means asking again, so a full storage is no reason to alarm anyone
  try { localStorage.setItem(STORE_KEY, JSON.stringify(lists)); } catch { /* asked again next time */ }
};
