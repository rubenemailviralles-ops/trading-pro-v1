import { describe, expect, it } from 'vitest';
import { mergeChanges } from './merge';

const list = (...ids: string[]) => ids.map(id => ({ id, note: '' }));
const ids = (items: { id: string }[]) => items.map(item => item.id).join('');
const copy = <T,>(value: T): T => structuredClone(value);

describe('joining the changes of two tabs', () => {
  const base = list('a', 'b', 'c');

  it('keeps what both added, in place', () => {
    expect(ids(mergeChanges(base, [...list('x'), ...base], copy([...list('y'), ...base])))).toBe('xyabc');
    expect(ids(mergeChanges(base, [...base, ...list('x')], copy([...base, ...list('y')])))).toBe('abcxy');
  });

  it('keeps deletions of both, but not of an item the other tab changed', () => {
    expect(ids(mergeChanges(base, base.slice(1), copy(base.slice(0, 2))))).toBe('b');
    const changed = base.map(item => item.id === 'a' ? { ...item, note: 'kept' } : item);
    expect(mergeChanges(base, base.slice(1), copy(changed))[0]).toEqual({ id: 'a', note: 'kept' });
    expect(mergeChanges(base, changed, copy(base.slice(1)))[0]).toEqual({ id: 'a', note: 'kept' });
  });

  it('joins changes inside one item, and lets mine win when both changed the same', () => {
    const old = [{ id: 's', name: 'one', backtests: list('a') }];
    const mine = [{ id: 's', name: 'mine', backtests: list('a', 'b') }];
    expect(mergeChanges(old, mine, [{ id: 's', name: 'theirs', backtests: list('a', 'c') }]))
      .toEqual([{ id: 's', name: 'mine', backtests: list('a', 'b', 'c') }]);
    expect(mergeChanges(old, mine.map(s => ({ ...s, name: 'one' })), [{ id: 's', name: 'theirs', backtests: [] }])[0])
      .toEqual({ id: 's', name: 'theirs', backtests: list('b') });
  });

  it('keeps a new order, and a field that was taken away', () => {
    expect(ids(mergeChanges(base, list('c', 'a', 'b'), copy([...base, ...list('y')])))).toBe('cyab');
    const open: { id: string; note: string; isOpen?: boolean }[] = [{ id: 'a', note: '', isOpen: true }];
    expect(mergeChanges(open, [{ id: 'a', note: '' }], [{ id: 'a', note: 'new', isOpen: true }])).toEqual([{ id: 'a', note: 'new' }]);
  });
});
