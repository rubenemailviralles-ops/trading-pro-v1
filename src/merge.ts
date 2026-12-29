/** Combines two versions of the same data that were changed apart from each other. */

type Json = unknown;
type Fields = Record<string, Json>;

const isFields = (value: Json): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

export const isSame = (a: Json, b: Json): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => isSame(item, b[i]));
  if (!isFields(a) || !isFields(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => isSame(a[key], b[key]));
};

/** Text the trader wrote. When both sides changed it, both are kept. */
const WRITTEN = new Set(['notes', 'description', 'personalJournal', 'marketOpenThoughts', 'tradeExecutionThoughts', 'endOfDayAnalysis']);

const mergeText = (base: Json, mine: string, theirs: string): string => {
  if (mine.includes(theirs)) return mine;
  if (theirs.includes(mine)) return theirs;
  if (typeof base === 'string' && base && mine.startsWith(base) && theirs.startsWith(base)) return `${theirs}\n${mine.slice(base.length).trimStart()}`;
  return `${theirs}\n\n${mine}`;
};

const keyOf = (item: Json): string | null => {
  if (!isFields(item)) return JSON.stringify(item) ?? null;
  const key = item.key ?? item.id;
  return typeof key === 'string' ? key : null;
};

const byKey = (list: Json[]): Map<string, Json> | null => {
  const map = new Map<string, Json>();
  for (const item of list) {
    const key = keyOf(item);
    if (key === null || map.has(key)) return null;
    map.set(key, item);
  }
  return map;
};

/**
 * `base` is the last version both sides had, or undefined when they never had one in common.
 * A change on one side always wins over no change, and over a deletion. Where both changed the same
 * value, `prefersMine` decides.
 */
export function merge(base: Json, mine: Json, theirs: Json, prefersMine: boolean, field = ''): Json {
  if (isSame(mine, theirs) || isSame(theirs, base)) return mine;
  if (isSame(mine, base)) return theirs;
  if (mine === undefined) return theirs;
  if (theirs === undefined) return mine;

  if (isFields(mine) && isFields(theirs)) {
    const before = isFields(base) ? base : {};
    const merged: Fields = {};
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const value = merge(before[key], mine[key], theirs[key], prefersMine, key);
      if (value !== undefined) merged[key] = value;
    }
    return merged;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const [before, left, right] = [byKey(Array.isArray(base) ? base : []) ?? new Map<string, Json>(), byKey(mine), byKey(theirs)];
    if (left && right) {
      // New items go where each side put them: in front of the list, or at its end
      const isNewInFront = mine.length > 0 && !right.has(keyOf(mine[0])!);
      const own = [...left.keys()].filter(key => !right.has(key));
      const keys = isNewInFront ? [...own, ...right.keys()] : [...right.keys(), ...own];
      return keys.map(key => merge(before.get(key), left.get(key), right.get(key), prefersMine)).filter(item => item !== undefined);
    }
  }
  if (WRITTEN.has(field) && typeof mine === 'string' && typeof theirs === 'string') return mergeText(base, mine, theirs);
  return prefersMine ? mine : theirs;
}
