import { maxDrawdownR } from '../analytics';
import { closedAt } from '../lossLimit';
import { BacktestTrade, LiveTrade, TradingSystem } from '../types';
import { GuardSettings, Level, LEVELS } from './settings';

// A system earns its size: demo first, then small, then full. Its level comes from its trades, oldest first, so nothing
// has to be kept in step when a trade is corrected.

/** A test with fewer trades says too little about how deep a system can fall. */
const TEST_TRADES = 20;
/** How far a system without such a test may fall, in R. */
export const USUAL_DROP = 5;

export interface EarnedLevel {
  level: Level;
  /** Trades at this level so far, and what they brought. */
  count: number;
  totalR: number;
  /** The worst fall at this level, and the one at which it goes down a level. */
  dropR: number;
  allowedDropR: number;
  hasTest: boolean;
  /** When it last went down a level, in milliseconds. */
  droppedAt: number | null;
}

/** The worst fall in the test, or the usual one without a test that says enough. */
export const allowedDrop = (tests: BacktestTrade[] | undefined): { allowedDropR: number; hasTest: boolean } => {
  const results = (tests ?? []).filter(t => t.rMultiple !== '').map(t => Number(t.rMultiple));
  return results.length < TEST_TRADES ? { allowedDropR: USUAL_DROP, hasTest: false } : { allowedDropR: Math.max(1, maxDrawdownR(results)), hasTest: true };
};

export const earnedLevel = (system: TradingSystem, trades: LiveTrade[], { trades: needed, starts }: GuardSettings['earned']): EarnedLevel => {
  const start = starts[system.id];
  const allowed = allowedDrop(system.backtests);
  const closed = trades
    .filter(t => t.systemId === system.id && t.status !== 'active' && t.rMultiple !== undefined && closedAt(t) >= (start?.at ?? -Infinity))
    .sort((a, b) => closedAt(a) - closedAt(b));

  let step = LEVELS.indexOf(start?.level ?? 'demo');
  let results: number[] = [];
  let droppedAt: number | null = null;
  closed.forEach(trade => {
    // Once a system trades real money, its demo trades no longer count
    if (step > 0 && trade.broker?.live?.account === 'demo') return;
    results.push(trade.rMultiple!);
    if (maxDrawdownR(results) > allowed.allowedDropR + 1e-9) {
      if (step > 0) droppedAt = closedAt(trade);
      step = Math.max(0, step - 1);
      results = [];
    } else if (step < LEVELS.length - 1 && results.length >= needed && results.reduce((sum, r) => sum + r, 0) > 0) {
      step++;
      results = [];
    }
  });
  return { level: LEVELS[step], count: results.length, totalR: results.reduce((sum, r) => sum + r, 0), dropR: maxDrawdownR(results), ...allowed, droppedAt };
};
