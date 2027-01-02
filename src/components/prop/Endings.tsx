import React, { useMemo } from 'react';
import { localeOr } from '../../i18n';
import { endings, Habit, HURRIED_MINUTES } from '../../guards/lessons';
import { PropAccount } from '../../guards/settings';
import { canReopen, END_REASONS, reopenAccount, stepName } from '../../guards/steps';
import { RiskGuards } from '../../guards/useRiskGuards';
import { LiveTrade } from '../../types';
import { signedR } from '../shell/Today';
import { Panel } from './results';

const SUMMARY: Record<Habit, (n: number, all: number) => string> = {
  hurried: (n, all) => `${n} of ${all} ended on a day with a trade within ${HURRIED_MINUTES} minutes of a loss.`,
  bigger: (n, all) => `${n} of ${all} ended on a day with a bigger risk than usual.`,
  many: (n, all) => `${n} of ${all} ended on a day with many more trades than usual.`,
};
const ADVICE: Record<Habit, string> = {
  hurried: 'Turn on cool-down and take the break after each loss.',
  bigger: 'Keep the same risk on every trade, also after a loss.',
  many: 'Decide before the day how many trades you take, and stop there.',
};

/** What lost accounts have in common, and every step that is over. */
export const Endings: React.FC<{ guards: RiskGuards; trades: LiveTrade[]; accounts: PropAccount[]; onShow: (id: string) => void; onOpenCoolDown: () => void }> = ({ guards, trades, accounts, onShow, onOpenCoolDown }) => {
  const lost = useMemo(() => endings(trades, accounts), [trades, accounts]);
  const passed = guards.ended.filter(e => e.account.status === 'passed');
  const habits = (['hurried', 'bigger', 'many'] as Habit[]).map(habit => ({ habit, count: lost.filter(l => l.habits.includes(habit)).length })).filter(h => h.count > 0).sort((a, b) => b.count - a.count);
  const reasons = END_REASONS.map(([id, name]) => ({ name, count: lost.filter(l => (l.account.endReason ?? 'other') === id).length })).filter(r => r.count > 0);
  const dateOf = (account: PropAccount) => new Date(account.endedAt ?? 0).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short', year: 'numeric' });
  if (lost.length === 0 && passed.length === 0) return <Panel title="Ended accounts"><p className="text-[13px] text-zinc-400">No account has ended yet. When one does, the app shows here what its last day looked like, so that the next one lasts longer.</p></Panel>;
  return (<>
    {lost.length > 0 && (
      <Panel title="Why your accounts ended" note="Taken from the trades themselves, so you don’t have to fill in a reason.">
        <ul className="prop-legend">{reasons.map(r => <li key={r.name} className="is-total"><span>{r.name}</span><span translate="no">: {r.count}</span></li>)}</ul>
        {habits.length === 0 ? <p className="text-[13px] text-zinc-400">The last days looked like any other day. These accounts were lost to a normal losing streak, so a smaller risk is what helps.</p> : (
          <ul className="prop-lessons">{habits.map(({ habit, count }) => (
            <li key={habit}><b>{SUMMARY[habit](count, lost.length)}</b><span>{ADVICE[habit]}</span>{habit === 'hurried' && <button type="button" onClick={onOpenCoolDown} className="morning-link">Open cool-down</button>}</li>
          ))}</ul>
        )}
      </Panel>
    )}
    <Panel title="Ended accounts">
      <ul className="prop-ended">
        {lost.map(({ account, trades: last, habits: own, hurried, usualTrades, lasted }) => (
          <li key={account.id}>
            <div><button type="button" onClick={() => onShow(account.id)} translate="no" className="prop-name">{account.name}</button>
              <small><span>{stepName(account)}</span><span translate="no">, {dateOf(account)}</span></small>
              {last.length > 0 && <small>{lasted === 1 ? `It lasted 1 trading day. On it: ${last.map(t => (t.rMultiple === undefined ? t.pair : signedR(t.rMultiple))).join(', ')}.` : `It lasted ${lasted} trading days. On the last one: ${last.map(t => (t.rMultiple === undefined ? t.pair : signedR(t.rMultiple))).join(', ')}.`}</small>}
              {own.includes('hurried') && <small>{hurried === 1 ? '1 trade came right after a loss.' : `${hurried} trades came right after a loss.`}</small>}
              {own.includes('bigger') && <small>The risk was bigger than usual.</small>}
              {own.includes('many') && <small>{`There were ${last.length} trades, and ${usualTrades} is usual.`}</small>}
            </div>
            <span className="prop-badge is-lost">Lost account</span>
            {canReopen(account, accounts) && <button type="button" onClick={() => reopenAccount(account)} className="replay-button">Open it again</button>}
          </li>
        ))}
        {passed.map(({ account }) => (
          <li key={account.id}>
            <div><button type="button" onClick={() => onShow(account.id)} translate="no" className="prop-name">{account.name}</button><small><span>{stepName(account)}</span><span translate="no">, {dateOf(account)}</span></small></div>
            <span className="prop-badge is-passed">Passed step</span>
            {canReopen(account, accounts) && <button type="button" onClick={() => reopenAccount(account)} className="replay-button">Open it again</button>}
          </li>
        ))}
      </ul>
    </Panel>
  </>);
};
