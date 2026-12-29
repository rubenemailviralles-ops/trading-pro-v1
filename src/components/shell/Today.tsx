import React from 'react';
import { LossLimit } from '../../lossLimit';

export const signedR = (r: number) => `${r > 0 ? '+' : ''}${r.toFixed(2)}R`;
export const toneOf = (r: number) => (r > 0 ? 'text-emerald-400' : r < 0 ? 'text-rose-400' : 'text-zinc-200');

export const TodayCard: React.FC<{ today: LossLimit; openCount: number }> = ({ today: { resultR, usedLimit, closedCount, isLocked, message }, openCount }) => {
  return (
    <section className="space-y-2" aria-label="Today">
      <div className="flex items-baseline justify-between">
        <h2 className="text-xs text-zinc-400">Today</h2>
        <span className={`text-lg font-semibold tabular-nums ${toneOf(resultR)}`}>{signedR(resultR)}</span>
      </div>
      <div className="h-1 rounded-full bg-zinc-800 overflow-hidden">
        <div className="h-full bg-rose-500" style={{ width: `${usedLimit * 100}%` }} />
      </div>
      <p className={`text-xs ${isLocked ? 'text-rose-400 font-semibold' : 'text-zinc-500'}`}>{message}</p>
      <p className="text-xs text-zinc-500">{closedCount} closed, {openCount} open</p>
    </section>
  );
};
