import React, { useMemo, useState } from 'react';
import { Hourglass } from 'lucide-react';
import { hurriedScore, isBigger, recentLoss } from '../../guards/coolDown';
import { endBreak, saveGuard, startBreak, useGuardSettings } from '../../guards/settings';
import { OrderTarget, RiskGuards, TradeLock } from '../../guards/useRiskGuards';
import { useNow } from '../../hooks/useNow';
import { LiveTrade } from '../../types';
import { signedR } from '../shell/Today';
import { RoomBars } from './PropRoom';

/** Suggests a break after a fresh loss, or before a trade that is bigger than usual. It never stops a trade. */
const CoolDown: React.FC<{ trades: LiveTrade[]; risk: number | null; usual: number }> = ({ trades, risk, usual }) => {
  const { coolDown: { isOn, minutes } } = useGuardSettings();
  const now = useNow().getTime();
  const [passed, setPassed] = useState('');
  const loss = useMemo(() => (isOn ? recentLoss(trades, Math.max(now, Date.now()), minutes) : null), [isOn, trades, now, minutes]);
  const score = useMemo(() => (loss ? hurriedScore(trades, minutes) : null), [loss?.trade.id, trades, minutes]);
  const isBig = isOn && risk !== null && isBigger(risk, usual);
  const key = `${loss?.trade.id ?? ''}${isBig ? ' big' : ''}`;
  if (key === '' || key === passed) return null;
  const r = loss?.trade.rMultiple;
  return (
    <section role="status" aria-label="Cool-down" className="guard-note">
      <div className="news-close">
        <Hourglass className="w-4 h-4 shrink-0" aria-hidden="true" />
        <div>
          <strong>{loss ? 'You just had a loss' : 'Bigger than usual'}</strong>
          {loss && <span>{loss.trade.pair} closed{r === undefined ? ' at a loss' : ` at ${signedR(r)}`} {loss.minutesAgo === 0 ? 'less than a minute' : `${loss.minutesAgo} ${loss.minutesAgo === 1 ? 'minute' : 'minutes'}`} ago. </span>}
          {isBig && <span>This trade risks {risk}%, and you usually risk {usual}%. </span>}
          {score && <span>Your {score.trades} trades opened within {minutes} minutes of a loss made {signedR(score.totalR)}, with {Math.round(score.winRate)}% won.</span>}
        </div>
      </div>
      <div className="guard-buttons">
        <button type="button" onClick={() => startBreak(minutes)} className="replay-button">Break for {minutes} min</button>
        <button type="button" onClick={() => setPassed(key)} className="replay-button">Not now</button>
      </div>
    </section>
  );
};

/** The lock that holds for every new trade, with a way out of a break. */
export const LockNote: React.FC<{ lock: TradeLock | null; goesToBroker?: boolean }> = ({ lock, goesToBroker = false }) => {
  if (!lock) return null;
  return (
    <div role="status" className="live-real text-left space-y-2">
      <p>{goesToBroker ? `${lock.reason} You can still change and close open trades.` : lock.journal}</p>
      {lock.isBreak && <button type="button" onClick={endBreak} className="replay-button">End the break now</button>}
    </div>
  );
};

/** Which account a trade counts for, and what is left in it. */
export const AccountPicker: React.FC<{ guards: RiskGuards }> = ({ guards: { accounts, active } }) => {
  if (accounts.length === 0) return null;
  return (
    <div className="space-y-2">
      <label className="block text-xs text-zinc-500">
        <span className="block mb-1.5">Counts for</span>
        <select value={active?.account.id ?? ''} onChange={e => saveGuard('prop', { activeId: e.target.value || null })} className="live-field">
          {accounts.map(({ account }) => <option key={account.id} value={account.id} translate="no">{account.name}</option>)}
          <option value="">No prop firm account</option>
        </select>
      </label>
      {active && <RoomBars {...active} />}
    </div>
  );
};

interface TicketGuardsProps {
  guards: RiskGuards;
  trades: LiveTrade[];
  system: { id: string; name: string } | undefined;
  to: OrderTarget;
  risk: string;
  onRisk: (risk: string) => void;
  /** A trade is being set up, so its own risk can be judged. */
  hasDraft: boolean;
  /** What this trade would break. */
  wrong: TradeLock | null;
}

/** Everything about risk that a trader should see before the next trade. */
export const TicketGuards: React.FC<TicketGuardsProps> = ({ guards, trades, system, to, risk, onRisk, hasDraft, wrong }) => {
  const { earned } = useGuardSettings();
  const { lock } = guards;
  const level = guards.levelOf(system?.id);
  const percent = parseFloat(risk);
  const isJournal = to === 'journal';
  // A risk that was set for this account or system is not a surprise
  const usual = Math.max(guards.usual, guards.riskFor(system?.id, to));
  return (<>
    <LockNote lock={lock} goesToBroker={!isJournal} />
    {!lock && <CoolDown trades={trades} risk={hasDraft && percent > 0 ? percent : null} usual={usual} />}
    <AccountPicker guards={guards} />
    {level && system && (
      <p className="text-xs text-zinc-400">
        {level.level === 'full' ? <><b translate="no" className="text-zinc-200">{system.name}</b> has earned full size.</> : <>
          <b translate="no" className="text-zinc-200">{system.name}</b> is {level.level === 'demo' ? 'on demo' : `at small size, ${guards.smallRisk}% a trade`}. {level.count} of {earned.trades} trades done, {signedR(level.totalR)}.
        </>}
      </p>
    )}
    {isJournal && hasDraft && (guards.active || level) && (
      <label className="flex items-center justify-between gap-3 text-[13px] text-zinc-200">
        Risk of account
        <span className="flex items-center gap-1.5 text-zinc-400">
          <input type="number" inputMode="decimal" min="0" max="100" step="0.1" value={risk} onChange={e => onRisk(e.target.value)} aria-label="Risk in percent of the account" className="maker-number text-right" /> %
        </span>
      </label>
    )}
    {!lock && hasDraft && wrong && <p role="status" className="live-real">{wrong.reason}</p>}
  </>);
};
