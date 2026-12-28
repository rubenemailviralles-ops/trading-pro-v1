import React from 'react';
import { LiveTrade } from '../../types';

export const signedR = (r: number) => `${r > 0 ? '+' : ''}${r.toFixed(2)}R`;
export const toneOf = (r: number) => (r > 0 ? 'text-emerald-400' : r < 0 ? 'text-rose-400' : 'text-zinc-200');

/** Net result of trades dated today against the loss limit set under Risk Limits. */
export const useToday = (liveTrades: LiveTrade[], lossLimitR: number | '') => {
  // The same UTC date that the trade form fills in
  const today = new Date().toISOString().split('T')[0];
  const closed = liveTrades.filter(t => t.date === today && t.status !== 'active');
  const resultR = closed.reduce((sum, t) => sum + (t.rMultiple ?? 0), 0);
  const limit = Number(lossLimitR) || 0;
  const usedLimit = limit > 0 ? Math.min(1, Math.max(0, -resultR) / limit) : 0;
  return {
    resultR,
    usedLimit,
    closedCount: closed.length,
    openCount: liveTrades.filter(t => t.status === 'active').length,
    message: usedLimit >= 1
      ? 'Daily loss limit reached. Stop trading.'
      : limit > 0 ? `${(limit + Math.min(0, resultR)).toFixed(1)}R left before your loss limit` : 'No loss limit set',
  };
};

export const TodayCard: React.FC<{ liveTrades: LiveTrade[]; lossLimitR: number | '' }> = ({ liveTrades, lossLimitR }) => {
  const { resultR, usedLimit, closedCount, openCount, message } = useToday(liveTrades, lossLimitR);

  return (
    <section className="space-y-2" aria-label="Today">
      <div className="flex items-baseline justify-between">
        <h2 className="text-xs text-zinc-400">Today</h2>
        <span className={`text-lg font-semibold tabular-nums ${toneOf(resultR)}`}>{signedR(resultR)}</span>
      </div>
      <div className="h-1 rounded-full bg-zinc-800 overflow-hidden">
        <div className="h-full bg-rose-500" style={{ width: `${usedLimit * 100}%` }} />
      </div>
      <p className={`text-xs ${usedLimit >= 1 ? 'text-rose-400 font-semibold' : 'text-zinc-500'}`}>{message}</p>
      <p className="text-xs text-zinc-500">{closedCount} closed, {openCount} open</p>
    </section>
  );
};
