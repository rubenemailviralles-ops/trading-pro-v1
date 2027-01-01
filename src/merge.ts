/**
 * Joins changes made in two open tabs. `base` is what both started from, `mine` is this tab's version and `theirs`
 * is what the other tab saved. Changes of both are kept. Where both changed the very same value, mine wins.
 */
export function mergeChanges<T>(base: T, mine: T, theirs: T): T;
export function mergeChanges(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (mine === base || mine === theirs) return theirs;
  if (isList(mine) && isList(theirs)) return mergeLists(isList(base) ? base : [], mine, theirs);
  if (isRecord(mine) && isRecord(theirs)) {
    const old = isRecord(base) ? base : {};
    const merged: Record<string, unknown> = {};
    new Set([...Object.keys(theirs), ...Object.keys(mine)]).forEach(key => {
      const value = mergeChanges(old[key], mine[key], theirs[key]);
      if (value !== undefined) merged[key] = value;
    });
    return merged;
  }
  return isSame(theirs, base) || !isSame(mine, base) ? mine : theirs;
}

interface Item { id: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A list whose items can be told apart by their id, such as trades. */
const isList = (value: unknown): value is Item[] =>
  Array.isArray(value) && value.every(item => isRecord(item) && typeof item.id === 'string') && new Set(value.map(item => item.id)).size === value.length;

function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, i) => isSame(value, b[i]));
  if (!isRecord(a) || !isRecord(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => isSame(a[key], b[key]));
}

function mergeLists(base: Item[], mine: Item[], theirs: Item[]): Item[] {
  const [inBase, inMine, inTheirs] = [base, mine, theirs].map(list => new Map(list.map(item => [item.id, item])));
  const merged = new Map<string, Item>();
  new Set([...inMine.keys(), ...inTheirs.keys()]).forEach(id => {
    const [old, own, other] = [inBase.get(id), inMine.get(id), inTheirs.get(id)];
    if (own && other) merged.set(id, mergeChanges(old, own, other));
    // Gone from one side: deleted there, unless it is new here or was changed here since
    else if (own ? !old || !isSame(own, old) : !old || !isSame(other, old)) merged.set(id, (own ?? other)!);
  });

  // The order is theirs, unless this tab moved things around. New items go behind the item they followed
  const orderOf = (list: Item[], other: Map<string, Item>) => list.filter(item => inBase.has(item.id) && other.has(item.id)).map(item => item.id);
  const hasMoved = !isSame(orderOf(mine, inBase), orderOf(base, inMine));
  const [lead, rest] = hasMoved ? [mine, theirs] : [theirs, mine];
  const inLead = new Set(lead.map(item => item.id));
  const followers = new Map<string | null, string[]>();
  let last: string | null = null;
  rest.forEach(({ id }) => {
    if (inLead.has(id)) last = id;
    else followers.set(last, [...(followers.get(last) ?? []), id]);
  });
  return [null, ...lead.map(item => item.id)]
    .flatMap(id => [...(id === null ? [] : [id]), ...(followers.get(id) ?? [])])
    .flatMap(id => merged.get(id) ?? []);
}
