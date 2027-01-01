import { LiveTrade, TradingSystem } from './types';
import { getSessionForTime } from './sessions';

export type BreakdownKey = 'pair' | 'system' | 'session' | 'weekday' | 'direction' | 'tag' | 'mistake' | 'plan';

export interface TradeScore {
  trades: number;
  winRate: number;
  totalR: number;
  avgR: number;
  /** null when the group has no losing trades, so no ratio exists. */
  profitFactor: number | null;
}

export interface BreakdownRow extends TradeScore {
  label: string;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Whether every setup rule recorded on a trade was followed; undefined if none were recorded. */
export const followedPlan = (trade: LiveTrade): boolean | undefined => {
  if (trade.rulesBroken?.length) return false;
  if (trade.rulesFollowed?.length) return true;
  return undefined;
};

/** Oldest first. Trade numbers restart for each system, so they cannot order live trades. */
export const sortChronologically = (trades: LiveTrade[]): LiveTrade[] => {
  const key = (t: LiveTrade) => `${t.date || ''}T${t.time || ''}`;
  // New trades are added to the front, so reversing first keeps ties in logging order
  return [...trades].reverse().sort((a, b) => key(a).localeCompare(key(b)));
};

export const labelsFor = (trade: LiveTrade, by: BreakdownKey, systems: TradingSystem[]): string[] => {
  switch (by) {
    case 'pair':
      return [trade.pair || 'No pair'];
    case 'system':
      return [systems.find(s => s.id === trade.systemId)?.name ?? 'Deleted system'];
    case 'session': {
      const session = getSessionForTime(trade.time, trade.date);
      return [session === 'Unknown' ? 'No time logged' : session];
    }
    case 'weekday': {
      const day = new Date(`${trade.date}T00:00:00Z`).getUTCDay();
      return [Number.isNaN(day) ? 'No date logged' : WEEKDAYS[day]];
    }
    case 'direction':
      return [trade.direction === 'long' ? 'Long' : 'Short'];
    case 'tag':
      return trade.tags?.length ? trade.tags : ['No tags'];
    case 'mistake':
      return trade.mistakes?.length ? trade.mistakes : ['No mistakes logged'];
    case 'plan': {
      const followed = followedPlan(trade);
      return [followed === undefined ? 'Checklist not used' : followed ? 'Followed every rule' : 'Broke a rule'];
    }
  }
};

/** Scores closed trades. Every figure is 0 when there are none. */
export const scoreTrades = (closed: LiveTrade[]): TradeScore => {
  const rs = closed.map(t => t.rMultiple ?? 0);
  const totalR = rs.reduce((sum, r) => sum + r, 0);
  const gains = rs.filter(r => r > 0).reduce((sum, r) => sum + r, 0);
  const losses = Math.abs(rs.filter(r => r < 0).reduce((sum, r) => sum + r, 0));
  const count = closed.length || 1;
  return {
    trades: closed.length,
    winRate: (closed.filter(t => t.status === 'won').length / count) * 100,
    totalR,
    avgR: totalR / count,
    profitFactor: losses === 0 ? null : gains / losses,
  };
};

/** One more than the highest number in the system, so a deleted trade's number never ends up on two others. */
export const nextTradeNumber = (trades: LiveTrade[], systemId: string): number =>
  trades.reduce((highest, t) => t.systemId === systemId ? Math.max(highest, t.tradeNumber) : highest, 0) + 1;

/** What was won for each R lost. Endless when nothing was lost. */
export const profitFactorOf = (won: number, lost: number): number => (lost > 0 ? won / lost : won > 0 ? Infinity : 0);
export const factorText = (factor: number): string => (factor === Infinity ? 'No losses' : factor.toFixed(2));

/**
 * Groups closed trades and scores each group, best net R first. A trade with
 * several tags or mistakes counts once in each of those groups.
 */
export const breakdown = (trades: LiveTrade[], by: BreakdownKey, systems: TradingSystem[]): BreakdownRow[] => {
  const groups = new Map<string, LiveTrade[]>();
  trades.filter(t => t.status !== 'active').forEach(trade => {
    new Set(labelsFor(trade, by, systems)).forEach(label => {
      groups.set(label, [...(groups.get(label) ?? []), trade]);
    });
  });

  return [...groups].map(([label, group]) => ({ label, ...scoreTrades(group) })).sort((a, b) => b.totalR - a.totalR);
};

/** Largest fall from a running peak, in R, for results given oldest first. */
export const maxDrawdownR = (results: number[]): number => {
  let total = 0;
  let peak = 0;
  let worst = 0;
  results.forEach(r => {
    total += r;
    peak = Math.max(peak, total);
    worst = Math.max(worst, peak - total);
  });
  return worst;
};

export interface PositionSize {
  riskAmount: number;
  units: number;
  /** Reward for each 1 risked; undefined without a valid take profit. */
  rewardRisk?: number;
}

/** Units to trade so that being stopped out loses exactly `riskPct` of the balance. */
export const positionSize = (
  balance: number, riskPct: number, entry: number, stop: number, target?: number,
): PositionSize | null => {
  const distance = Math.abs(entry - stop);
  if (![balance, riskPct, entry, stop].every(Number.isFinite) || balance <= 0 || riskPct <= 0 || distance === 0) return null;
  const riskAmount = balance * (riskPct / 100);
  const reward = target === undefined || !Number.isFinite(target)
    ? undefined
    : (target - entry) * Math.sign(entry - stop);
  return {
    riskAmount,
    units: riskAmount / distance,
    rewardRisk: reward === undefined || reward <= 0 ? undefined : reward / distance,
  };
};
