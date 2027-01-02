import { useCallback, useState } from 'react';

/** What a changing number of parts of the page hand over, by their place. Null takes one away. */
export const useKept = <V,>(): [ReadonlyMap<number, V>, (place: number, value: V | null) => void] => {
  const [kept, setKept] = useState<ReadonlyMap<number, V>>(new Map());
  const put = useCallback((place: number, value: V | null) => setKept(old => {
    if ((old.get(place) ?? null) === value) return old;
    const next = new Map(old);
    if (value === null) next.delete(place); else next.set(place, value);
    return next;
  }), []);
  return [kept, put];
};
