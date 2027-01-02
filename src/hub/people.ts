import { useEffect, useSyncExternalStore } from 'react';
import { hub } from './api';
import { Person } from './types';

/** Names of everyone seen so far. A name is asked for once, together with the others that are needed at that moment. */
const known = new Map<string, Person | null>();
const wanted = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
const tell = () => { version++; listeners.forEach(listener => listener()); };

const load = async () => {
  const ids = [...wanted].slice(0, 100);
  ids.forEach(id => wanted.delete(id));
  const { data, error } = await hub().from('hub_profiles').select('id, handle, name, hue, is_staff').in('id', ids);
  if (error) { ids.forEach(id => known.delete(id)); return; }
  ids.forEach(id => known.set(id, null));
  (data as Person[]).forEach(person => known.set(person.id, person));
  tell();
  if (wanted.size > 0) void load();
};

export const learn = (person: Person) => { known.set(person.id, person); tell(); };

const ask = (ids: string[]) => {
  const fresh = ids.filter(id => !known.has(id) && !wanted.has(id));
  if (fresh.length === 0) return;
  if (wanted.size === 0) setTimeout(load, 0);
  fresh.forEach(id => wanted.add(id));
};

const GONE = { handle: '', name: 'Former trader', hue: 215, is_staff: false };
const LOADING = { ...GONE, name: '…' };

/** Gives the name of anyone by their id. */
export const usePeople = (ids: (string | null | undefined)[]): (id: string | null | undefined) => Person => {
  useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => version);
  const list = ids.filter((id): id is string => !!id);
  const key = [...new Set(list)].sort().join();
  useEffect(() => ask(list), [key]);
  return id => {
    if (!id) return { ...GONE, id: '' };
    const person = known.get(id);
    return person ?? { ...(person === null ? GONE : LOADING), id };
  };
};
