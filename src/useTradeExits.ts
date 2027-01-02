import { useCallback, useEffect, useRef } from 'react';
import { exitMessage, readOpenTrades, saveOpenTrades, TRAIL_STEP_R, toWatched, useTradeProgress } from './alerts/trades';
import { computeOutcomeAndR } from './outcome';
import { closedByOf, Exit, rMultiple } from './replay/engine';
import { openedAt } from './replay/live';
import { movesOf } from './replay/trails';
import { snapshotMarket } from './snapshots';
import { LiveTrade } from './types';

/** The journal entry of a trade that reached its stop or target. */
export const closeAt = (trade: LiveTrade, exit: Exit, stop: number): LiveTrade => {
  const { price, time } = exit;
  return {
    ...trade,
    ...computeOutcomeAndR(trade, price),
    exitPrice: price,
    duration: Math.max(0, Math.round((time - openedAt(trade)) / 60)),
    closedBy: closedByOf(exit, trade.chart),
    needsNote: true,
    chart: { ...trade.chart, since: trade.chart?.since ?? openedAt(trade), stop, trailedTo: undefined, hit: { price, reason: exit.reason === 'target' ? 'target' : 'stop', time } },
  };
};

/** Opens a trade again that the app closed, as the trader still has it. The app then waits for them to move its levels. */
export const reopen = (trade: LiveTrade): LiveTrade => {
  const { closedBy: _closedBy, needsNote: _needsNote, exitPrice: _exitPrice, rMultiple: _r, duration: _duration, ...open } = trade;
  return { ...open, status: 'active', ...(trade.chart?.hit ? { chart: { ...trade.chart, hit: { ...trade.chart.hit, isDismissed: true } } } : {}) };
};

/** What saving a trade by hand means for its automatic closing and for the note it still needs. */
export const keepExit = (updated: LiveTrade, current: LiveTrade): LiveTrade => {
  if (updated.status === 'active' && current.status !== 'active' && current.closedBy && updated.closedBy) return reopen(updated);
  return updated.needsNote && updated.notes !== current.notes && updated.notes.trim() ? { ...updated, needsNote: undefined } : updated;
};

export type ExitNotice = ReturnType<typeof exitMessage> & { tradeId: string };

/**
 * Closes open trades in the journal once the price reached their stop or target. The checks of the prices run apart
 * from this, on Android also while the app is closed.
 */
export function useTradeExits(liveTrades: LiveTrade[], onChange: (update: (trades: LiveTrade[]) => LiveTrade[]) => void, onClosed: (notice: ExitNotice) => void) {
  const progress = useTradeProgress();
  const told = useRef(new Set<string>());
  const tell = useRef(onClosed);
  tell.current = onClosed;

  const replace = useCallback((old: LiveTrade, next: LiveTrade) => {
    onChange(trades => trades.map(t => (t === old ? next : t)));
  }, [onChange]);

  useEffect(() => {
    const before = new Map(readOpenTrades().map(t => [t.id, t]));
    const now = Date.now() / 1000;
    saveOpenTrades(liveTrades.flatMap(trade => toWatched(trade, now, before.get(trade.id)) ?? []));
  }, [liveTrades]);

  useEffect(() => {
    const watched = new Map(readOpenTrades().map(t => [t.id, t]));
    liveTrades.forEach(trade => {
      if (trade.status !== 'active' || trade.broker?.live) return;
      const close = (exit: Exit, stop: number, marketId: string, key: string) => {
        replace(trade, closeAt(trade, exit, stop)); // does nothing if the trade has just changed, and is then tried again
        if (told.current.has(key)) return;
        told.current.add(key);
        const position = { direction: trade.direction, entry: trade.entryPrice, initialStop: trade.stopLoss!, stop, target: trade.takeProfit ?? null, ...movesOf(trade.chart ?? {}), openedAt: openedAt(trade) };
        tell.current({ ...exitMessage({ id: trade.id, marketId }, position, exit), tradeId: trade.id });
      };
      // Reached before the app closed trades by itself, and still waiting for an answer
      const old = trade.chart?.hit;
      if (old && !old.isDismissed) {
        const marketId = snapshotMarket(trade.pair, trade.chart!.marketId)?.id;
        if (marketId && trade.stopLoss) close(old, trade.chart!.stop, marketId, `${trade.id} ${old.time}`);
        return;
      }
      const watch = watched.get(trade.id);
      const state = progress[trade.id];
      if (!watch || state?.key !== watch.key) return;
      const { position, hit } = state;
      if (hit) close(hit, position.stop, watch.marketId, `${trade.id} ${watch.key}`);
      else if (trade.chart && Math.abs(rMultiple(position, position.stop) - rMultiple(position, trade.chart.trailedTo ?? trade.chart.stop)) >= TRAIL_STEP_R) {
        replace(trade, { ...trade, chart: { ...trade.chart, trailedTo: position.stop } });
      }
    });
  }, [progress, liveTrades, replace]);
}
