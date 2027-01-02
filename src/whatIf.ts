import { BreakdownKey, labelsFor, maxDrawdownR } from './analytics';
import { openedAt } from './replay/live';
import { LiveTrade } from './types';

export type LeaveKey = Extract<BreakdownKey, 'pair' | 'weekday' | 'session' | 'direction' | 'tag' | 'mistake'>;

/** One thing the trader would have done differently. */
export type Rule =
  | { kind: 'losses'; count: number } // stop for the day after this many losses
  | { kind: 'most'; count: number } // at most this many trades a day
  | { kind: 'leave'; by: LeaveKey; label: string }
  | { kind: 'hold'; targetR: number | null } // to the stop or target. Null is the trade's own target
  | { kind: 'entry'; afterR: number } // stop to the entry once this far in profit
  | { kind: 'trail'; byR: number };
export type PriceRule = Extract<Rule, { kind: 'hold' | 'entry' | 'trail' }>;

/** These look at what the price did, the others only at the log. */
export const needsPrices = (rule: Rule): rule is PriceRule => rule.kind === 'hold' || rule.kind === 'entry' || rule.kind === 'trail';

/** Why a rule can't be applied to a trade. Its real result then counts. */
export type Problem = 'date' | 'details' | 'duration' | 'target' | 'prices' | 'mismatch';
export type Outcome = { r: number | null /* null: not taken */; isOpen?: boolean } | { problem: Problem };
export type Outcomes = Map<string, Outcome>;

const DAY = 86_400;
const dayOf = (seconds: number) => Math.floor(seconds / DAY);

/** The result of each trade under a rule that the log alone can answer. Trades are oldest first. */
export const applyToLog = (trades: LiveTrade[], rule: Exclude<Rule, PriceRule>): Outcomes => {
  const outcomes: Outcomes = new Map();
  const taken = new Map<number, number>();
  /** When each loss was known, by the day that was. 0 when the log doesn't say. */
  const losses = new Map<number, number[]>();
  trades.forEach(trade => {
    const r = trade.rMultiple ?? 0;
    if (rule.kind === 'leave') {
      outcomes.set(trade.id, { r: labelsFor(trade, rule.by, []).includes(rule.label) ? null : r });
      return;
    }
    const opened = openedAt(trade);
    if (!opened) { outcomes.set(trade.id, { problem: 'date' }); return; }
    const day = dayOf(opened);
    if (rule.kind === 'most') {
      const count = taken.get(day) ?? 0;
      outcomes.set(trade.id, { r: count >= rule.count ? null : r });
      taken.set(day, count + 1);
      return;
    }
    // A loss only counts once it has happened: a trade that was opened before then was already on
    const known = (losses.get(day) ?? []).filter(at => !trade.time || at <= opened).length;
    const isSkipped = known >= rule.count;
    outcomes.set(trade.id, { r: isSkipped ? null : r });
    if (isSkipped || r >= 0) return;
    const closed = trade.time && trade.duration !== undefined ? opened + trade.duration * 60 : 0;
    const closedOn = closed ? dayOf(closed) : day;
    losses.set(closedOn, [...(losses.get(closedOn) ?? []), closed]);
  });
  return outcomes;
};

export interface Side { totalR: number; trades: number; winRate: number; worstFall: number; curve: number[] }
export interface Change { trade: LiveTrade; was: number; now: number | null; isOpen?: boolean }
export interface Comparison { was: Side; now: Side; changes: Change[]; problems: Partial<Record<Problem, number>> }

const sideOf = (results: (number | null)[]): Side => {
  const taken = results.filter(r => r !== null);
  let total = 0;
  const curve = [0, ...results.map(r => (total += r ?? 0))];
  return { totalR: total, trades: taken.length, winRate: taken.length ? (taken.filter(r => r > 0).length / taken.length) * 100 : 0, worstFall: maxDrawdownR(taken), curve };
};

/** The real results beside those under the rule. */
export const compareOutcomes = (trades: LiveTrade[], outcomes: Outcomes): Comparison => {
  const problems: Comparison['problems'] = {};
  const changes: Change[] = [];
  const results = trades.map(trade => {
    const was = trade.rMultiple ?? 0;
    const outcome = outcomes.get(trade.id);
    if (!outcome) return was;
    if ('problem' in outcome) { problems[outcome.problem] = (problems[outcome.problem] ?? 0) + 1; return was; }
    if (outcome.r === null || Math.abs(outcome.r - was) >= 0.005 || outcome.isOpen) changes.push({ trade, was, now: outcome.r, isOpen: outcome.isOpen });
    return outcome.r;
  });
  const size = (c: Change) => Math.abs((c.now ?? 0) - c.was);
  return { was: sideOf(trades.map(t => t.rMultiple ?? 0)), now: sideOf(results), changes: changes.sort((a, b) => size(b) - size(a)), problems };
};
