import { Position, rMultiple } from '../../replay/engine';
import { signedR } from '../shell/Today';
import type { Level } from './ReplayChart';
import type { Draft } from './TradeTicket';

/** The lines of an open trade. */
export const positionLevels = (position: Position): Level[] => {
  const levelR = (value: number) => signedR(rMultiple(position, value));
  return [
    { name: 'entry', price: position.entry, label: position.direction === 'long' ? 'Bought' : 'Sold', isDraggable: false },
    { name: 'stop', price: position.stop, label: `${position.trailR === null ? 'Stop' : 'Trailing stop'} ${levelR(position.stop)}`, isDraggable: true },
    ...(position.target === null ? [] : [{ name: 'target' as const, price: position.target, label: `Target ${levelR(position.target)}`, isDraggable: true, canRemove: true }]),
  ];
};

/** The lines of a trade that is still being set up. */
export const draftLevels = (draft: Draft, entry: number): Level[] => {
  const stop = parseFloat(draft.stop);
  const target = parseFloat(draft.target);
  const reward = signedR(rMultiple({ direction: draft.direction, entry, initialStop: stop }, target));
  return [
    ...(draft.entry && entry > 0 ? [{ name: 'entry' as const, price: entry, label: 'Entry', isDraggable: false }] : []),
    ...(stop > 0 ? [{ name: 'stop' as const, price: stop, label: draft.trailR === null ? 'Stop -1.00R' : 'Trailing stop -1.00R', isDraggable: true }] : []),
    ...(target > 0 ? [{ name: 'target' as const, price: target, label: stop > 0 ? `Target ${reward}` : 'Target', isDraggable: true, canRemove: true }] : []),
  ];
};
