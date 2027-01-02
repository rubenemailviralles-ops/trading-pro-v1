import { useEffect, useMemo, useState } from 'react';
import { localeOr } from '../i18n';
import { LossLimit } from '../lossLimit';
import { currenciesOf, eventsFor, nameOf } from '../news/news';
import { useNews } from '../news/useNews';
import { LiveTrade, TradingSystem } from '../types';
import { usualRisk } from './coolDown';
import { EarnedLevel, earnedLevel } from './earned';
import { measureProp, propStop, PropState, scaledRisk, wholeMoney } from './prop';
import { PropAccount, useBreakEnd, useGuardSettings } from './settings';

/** Why no new trade may be sent to a broker. */
export interface TradeLock {
  reason: string;
  /** For the button. */
  label: string;
  /** For a trade that only goes in the journal. */
  journal: string;
  /** The trader started it, so they may also end it. */
  isBreak?: boolean;
}

export type OrderTarget = 'journal' | 'demo' | 'real';
export interface PlannedOrder { systemId: string | undefined; to: OrderTarget; riskPercent: number; /** The market, for rules about news. */ pair?: string; /** What the broker account holds, when known. */ equity?: number | null; /** The account it was made for, when that is settled already. */ accountId?: string | null }

export interface RiskGuards {
  /** Holds for every new trade, whatever its size. */
  lock: TradeLock | null;
  /** The account that new trades count for, while prop firm mode is on. */
  active: { account: PropAccount; state: PropState } | null;
  accounts: { account: PropAccount; state: PropState }[];
  /** Those that were passed or lost, the newest first. */
  ended: { account: PropAccount; state: PropState }[];
  /** Null while earned risk is off. */
  levelOf: (systemId: string | undefined) => EarnedLevel | null;
  /** The risk to begin with, in percent. */
  riskFor: (systemId: string | undefined, to: OrderTarget) => number;
  /** The most a system at small size may risk, in percent. */
  smallRisk: number;
  /** What this very order would break, or null. */
  check: (order: PlannedOrder) => TradeLock | null;
  /** The risk of the trader's recent trades. */
  usual: number;
  /** Notes the account and the risk of a new trade, where they are not known yet. */
  stamp: (trade: LiveTrade, risk?: number) => LiveTrade;
}

/** The minute of some releases is not announced, so more time is kept free around those. */
const UNSURE_MINUTES = 15;
const MAX_TIMEOUT = 2 ** 31 - 1;
const clock = (at: number) => new Date(at).toLocaleTimeString(localeOr('en-GB'), { hour: '2-digit', minute: '2-digit' });
const tidy = (value: number) => Number(value.toPrecision(4));

/** Prop firm rules, breaks and earned risk together, next to the daily loss limit. */
export function useRiskGuards(trades: LiveTrade[], systems: TradingSystem[], today: LossLimit, riskPerTrade: number): RiskGuards {
  const { prop, earned } = useGuardSettings();
  const breakEnd = useBreakEnd();
  const news = useNews();
  const [tick, setTick] = useState(0);

  const { accounts, ended } = useMemo(() => {
    const now = Date.now();
    const all = prop.isOn ? prop.accounts.map(account => ({ account, state: measureProp(account, trades, now, prop) })) : [];
    return {
      accounts: all.filter(a => a.account.status === 'active'),
      ended: all.filter(a => a.account.status !== 'active').sort((a, b) => (b.account.endedAt ?? 0) - (a.account.endedAt ?? 0)),
    };
  }, [prop, trades, tick]);

  const isOnBreak = breakEnd > Date.now();
  const nextChange = Math.min(isOnBreak ? breakEnd : Infinity, ...accounts.flatMap(({ state }) => [state.nextDayAt, ...(state.endsAt !== null && state.endsAt > Date.now() ? [state.endsAt] : [])]));
  useEffect(() => {
    if (nextChange === Infinity) return;
    // A device that slept finds out when the app is looked at again
    const check = () => { if (Date.now() >= nextChange) setTick(n => n + 1); };
    const timer = setTimeout(check, Math.min(MAX_TIMEOUT, Math.max(0, nextChange - Date.now()) + 50));
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [nextChange]);

  const levels = useMemo(() => (earned.isOn ? new Map(systems.map(s => [s.id, earnedLevel(s, trades, earned)])) : null), [earned, systems, trades]);
  const usual = useMemo(() => usualRisk(trades, riskPerTrade), [trades, riskPerTrade]);

  return useMemo((): RiskGuards => {
    const active = accounts.find(a => a.account.id === prop.activeId) ?? null;
    const stop = active && propStop(active.account, active.state);
    const isJustToday = active?.state.isOnlyToday;

    const lock: TradeLock | null = today.isLocked ? {
      reason: today.message, label: 'Locked until tomorrow',
      journal: 'You reached your daily loss limit, so trading is over for today. Only log a trade here that you already made.',
    } : stop ? {
      reason: `${stop}${isJustToday ? ` New broker trades open again at ${clock(active!.state.nextDayAt)}, when the firm's next day begins.` : ''}`,
      label: isJustToday ? `Locked until ${clock(active!.state.nextDayAt)}` : 'Locked for this account',
      journal: `${stop} Only log a trade here that you already made.`,
    } : isOnBreak ? {
      reason: `You are on a break until ${clock(breakEnd)}.`, label: `On a break until ${clock(breakEnd)}`,
      journal: `You are on a break until ${clock(breakEnd)}. Only log a trade here that you already made.`, isBreak: true,
    } : null;

    const levelOf = (systemId: string | undefined) => levels?.get(systemId ?? '') ?? null;
    const base = active?.account.risk ?? riskPerTrade;
    const smallRisk = tidy((base * earned.smallShare) / 100);
    const riskFor = (systemId: string | undefined, to: OrderTarget) => {
      const earnedBy = levelOf(systemId);
      return earnedBy && earnedBy.level !== 'full' && to !== 'demo' ? smallRisk : base;
    };

    const check = ({ systemId, to, riskPercent, equity = null, accountId, pair }: PlannedOrder): TradeLock | null => {
      const wrong = (label: string, reason: string) => ({ label, reason, journal: reason });
      const earnedBy = levelOf(systemId);
      const name = systems.find(s => s.id === systemId)?.name ?? 'This system';
      if (earnedBy?.level === 'demo' && to === 'real') {
        return wrong('Only on demo for now', `${name} has not earned real money yet. It has ${earnedBy.count} of ${earned.trades} demo trades.`);
      }
      const counted = accountId === undefined ? active : accounts.find(a => a.account.id === accountId) ?? null;
      const over = accountId ? ended.find(a => a.account.id === accountId) : undefined;
      if (over) return wrong('Locked for this account', `${over.account.name} has ended, so it takes no new trades.`);
      const countedStop = counted && propStop(counted.account, counted.state);
      if (countedStop) return counted === active ? null : wrong('Locked for this account', countedStop); // the lock tells it for the active one
      // What is copied to another account has to fit there too
      const reached = counted ? [counted, ...accounts.filter(a => a.account.copies === counted.account.groupId)] : [];
      const copyStop = reached.slice(1).map(({ account, state }) => propStop(account, state)).find(Boolean);
      if (copyStop) return wrong('Locked for a copied account', `${copyStop} It copies your trades.`);
      const newsMinutes = Math.max(0, ...reached.map(a => a.account.newsMinutes));
      if (newsMinutes > 0 && pair) {
        const now = Date.now() / 1000;
        const event = eventsFor(news, currenciesOf(pair)).find(e => Math.abs(e.time - now) <= (newsMinutes + (e.isAbout ? UNSURE_MINUTES : 0)) * 60);
        if (event) {
          const until = clock((event.time + (newsMinutes + (event.isAbout ? UNSURE_MINUTES : 0)) * 60) * 1000);
          return wrong(`Locked for news until ${until}`, `${counted!.account.firm} allows no orders within ${newsMinutes} minutes of big news. ${nameOf(event)} is too close, so wait until ${until}.`);
        }
      }
      if (!(riskPercent > 0)) return null; // the order itself says what is missing
      if (earnedBy?.level === 'small' && to !== 'demo' && riskPercent > smallRisk * 1.001) {
        return wrong('Too big for now', `${name} is at small size, so it may risk up to ${smallRisk}%.`);
      }
      for (const { account, state } of reached) {
        if (state.safeRoom === null) continue;
        // A copy takes the same share of its own size
        const loss = (scaledRisk(riskPercent, equity, counted!.account.size) * account.size) / counted!.account.size;
        if (loss > state.safeRoom! + 0.01) {
          const show = (amount: number) => wholeMoney(amount, account.currency);
          return wrong('Too big for the room left', `This trade can lose ${show(loss)}, and ${account.name} has ${show(state.safeRoom!)} left before you stop at ${account.stopAt}% of its limits${state.openRisk > 0 ? ', with your open trades counted at their stops' : ''}.`);
        }
      }
      return null;
    };

    const stamp = (trade: LiveTrade, risk?: number): LiveTrade => {
      if (!active && !levels) return trade;
      return {
        ...trade,
        ...(active && trade.propAccount === undefined ? { propAccount: active.account.id } : {}),
        ...(trade.riskPercent === undefined ? { riskPercent: risk !== undefined && risk > 0 ? risk : riskFor(trade.systemId, 'journal') } : {}),
      };
    };
    return { lock, active, accounts, ended, levelOf, riskFor, smallRisk, check, usual, stamp };
  }, [accounts, ended, prop.activeId, levels, earned, systems, today.isLocked, today.message, isOnBreak, breakEnd, riskPerTrade, usual, news]);
}
