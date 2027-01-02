import React from 'react';
import { PropState, wholeMoney } from '../../guards/prop';
import { RiskGuards } from '../../guards/useRiskGuards';
import { PropAccount } from '../../guards/settings';

interface Limit { label: string; room: number; limit: number }

export const limitsOf = (state: PropState): Limit[] => [
  ...(state.dailyRoom === null ? [] : [{ label: 'left today', room: Math.max(0, state.dailyRoom), limit: state.dailyLimit! }]),
  ...(state.totalRoom === null ? [] : [{ label: 'left in total', room: Math.max(0, state.totalRoom), limit: state.totalLimit! }]),
];

/** What can still be lost today and in total. The bar empties as the room gets smaller. */
export const RoomBars: React.FC<{ account: PropAccount; state: PropState }> = ({ account, state }) => (
  <div className="guard-rooms">
    {limitsOf(state).map(({ label, room, limit }) => (
      <div key={label}>
        <p><b className="tabular-nums">{wholeMoney(room, account.currency)}</b> {label}</p>
        <div className="guard-bar"><span className={room <= limit * (1 - account.stopAt / 100) ? 'is-out' : room < limit / 2 ? 'is-low' : ''} style={{ width: `${Math.min(1, room / limit) * 100}%` }} /></div>
      </div>
    ))}
  </div>
);

/** The room left in the account that is being traded, always in view. */
export const PropRoom: React.FC<{ guards: RiskGuards; look: 'card' | 'narrow' | 'strip'; onOpen: () => void }> = ({ guards: { active }, look, onOpen }) => {
  if (!active) return null;
  const { account, state } = active;
  const limits = limitsOf(state);
  const isStopped = ['total-limit', 'daily-limit', 'stopped'].includes(state.status);
  const nearest = limits.reduce<Limit | null>((least, l) => (!least || l.room < least.room ? l : least), null);
  if (look === 'narrow') {
    return nearest && (
      <button type="button" onClick={onOpen} className="guard-narrow" title={`${account.name}: ${limits.map(l => `${wholeMoney(l.room, account.currency)} ${l.label}`).join(', ')}`}>
        <span>Room</span><b className={isStopped ? 'text-rose-400' : ''}>{`${((nearest.room * 100) / account.size).toFixed(1)}%`}</b>
      </button>
    );
  }
  if (look === 'strip') {
    return (
      <button type="button" onClick={onOpen} className={`guard-strip ${isStopped ? 'is-stopped' : ''}`} aria-label={`${account.name}, show the account`}>
        <span translate="no" className="truncate">{account.name}</span>
        {limits.map(l => <span key={l.label} className="shrink-0"><b className="tabular-nums">{wholeMoney(l.room, account.currency)}</b> {l.label === 'left today' ? 'today' : 'in total'}</span>)}
        {limits.length === 0 && <b className="tabular-nums">{wholeMoney(state.balance, account.currency)}</b>}
      </button>
    );
  }
  return (
    <section aria-label={account.name} className="space-y-2">
      <button type="button" onClick={onOpen} className="guard-title"><span translate="no" className="truncate">{account.name}</span><b className="tabular-nums">{wholeMoney(state.balance, account.currency)}</b></button>
      <RoomBars account={account} state={state} />
      {isStopped && <p className="text-xs font-semibold text-rose-400">No new trades {state.isOnlyToday ? 'today' : 'in this account'}</p>}
      {state.status === 'passed' && <p className="text-xs font-semibold text-emerald-400">Target and rules met</p>}
    </section>
  );
};
