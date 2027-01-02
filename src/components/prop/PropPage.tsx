import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { IMPORTERS } from '../../brokers';
import { PropState, sourceOf, wholeMoney } from '../../guards/prop';
import { MoneyKind, PropAccount, saveGuard, useGuardSettings } from '../../guards/settings';
import { newAccount, newId, stepName } from '../../guards/steps';
import { RiskGuards } from '../../guards/useRiskGuards';
import { LiveTrade, TradingSystem } from '../../types';
import { RoomBars } from '../guards/PropRoom';
import { AccountForm, FormExtras } from './AccountForm';
import { AccountView } from './AccountView';
import { Compare } from './Compare';
import { Endings } from './Endings';
import { MoneyPanel } from './MoneyPanel';

type View = 'accounts' | 'fit' | 'money' | 'ended';
const VIEWS: [View, string][] = [['accounts', 'My accounts'], ['fit', 'Find a challenge'], ['money', 'Fees and payouts'], ['ended', 'Ended accounts']];
const LOST = ['total-limit', 'daily-limit', 'expired'];

const Card: React.FC<{ account: PropAccount; state: PropState; isShown: boolean; isActive: boolean; onShow: () => void }> = ({ account, state, isShown, isActive, onShow }) => (
  <button type="button" aria-pressed={isShown} onClick={onShow} className={`prop-card ${isShown ? 'is-shown' : ''}`}>
    <span className="prop-card-top"><b translate="no">{account.name}</b><b className="figure">{wholeMoney(state.balance, account.currency)}</b></span>
    <small><span>{stepName(account)}</span>{state.status === 'passed' ? <span className="text-emerald-400">Target and rules met</span> : LOST.includes(state.status) || state.status === 'stopped' ? <span className="text-rose-400">No new trades</span> : isActive ? <span className="text-zinc-300">New trades count here</span> : null}</small>
    <RoomBars account={account} state={state} />
  </button>
);

const sourceName = (key: string) => {
  if (key.startsWith('file:')) return key.slice(5);
  const [id, account] = key.split(':');
  return `${IMPORTERS.find(b => b.id === id)?.name ?? id} ${account === 'demo' ? 'demo' : 'real'}`;
};

interface PropPageProps {
  guards: RiskGuards;
  trades: LiveTrade[];
  systems: TradingSystem[];
  usualRisk: number;
  onChangeTrades: (change: (trades: LiveTrade[]) => LiveTrade[]) => void;
  onOpenCoolDown: () => void;
}

/** The home of everything about prop firms: accounts, chances, costs and what went wrong. */
export const PropPage: React.FC<PropPageProps> = ({ guards, trades, systems, usualRisk, onChangeTrades, onOpenCoolDown }) => {
  const { prop } = useGuardSettings();
  const [view, setView] = useState<View>('accounts');
  const [shownId, setShownId] = useState<string | null>(prop.activeId);
  const [editing, setEditing] = useState<{ account: PropAccount; isNew: boolean } | null>(null);
  const [moneyStart, setMoneyStart] = useState<{ kind: MoneyKind; accountId: string } | null>(null);
  const all = [...guards.accounts, ...guards.ended];
  const shown = all.find(a => a.account.id === shownId) ?? guards.accounts[0];
  const sources = useMemo(() => [...new Set(trades.map(sourceOf))].filter((key): key is string => key !== null).map((key): [string, string] => [key, sourceName(key)]), [trades]);
  const edit = (account: PropAccount, isNew: boolean) => { setView('accounts'); setEditing({ account, isNew }); window.scrollTo(0, 0); };
  const add = () => edit(newAccount(Math.min(usualRisk, 1)), true);
  const show = (id: string) => { setShownId(id); setView('accounts'); setEditing(null); window.scrollTo(0, 0); };

  const save = (account: PropAccount, { copies, fee }: FormExtras) => {
    if (!editing!.isNew) {
      saveGuard('prop', { accounts: prop.accounts.map(a => (a.id === account.id ? account : a)) });
      return show(account.id);
    }
    const added = Array.from({ length: copies }, (_, i): PropAccount => {
      if (i === 0) return account;
      const id = newId('prop');
      return { ...account, id, groupId: id, name: `${account.name} (${i + 1})`, source: null, copies: account.groupId };
    });
    saveGuard('prop', {
      accounts: [...prop.accounts, ...added], activeId: account.copies ? prop.activeId : account.id,
      money: fee > 0 ? [...prop.money, ...added.map(a => ({ id: newId('money'), kind: 'fee' as const, amount: fee, currency: a.currency, at: Date.parse(`${a.since}T12:00`), firm: a.firm, accountId: a.id }))] : prop.money,
    });
    show(account.id);
  };

  const leaders = guards.accounts.filter(({ account }) => !account.copies && account.groupId !== editing?.account.groupId && !prop.accounts.some(a => a.copies === editing?.account.groupId)).map(({ account }): [string, string] => [account.groupId, account.name]);
  return (
    <div className="prop-page">
      <div className="prop-top">
        <div className="replay-segment is-compact" role="group" aria-label="Prop firm pages">
          {VIEWS.map(([id, name]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => { setView(id); setEditing(null); setMoneyStart(null); }}>{name}</button>)}
        </div>
        <button type="button" onClick={add} className="replay-button is-strong"><Plus className="w-4 h-4" /> Add account</button>
      </div>

      {view === 'accounts' && (editing ? (
        <section className="panel prop-form" aria-label={editing.isNew ? 'Add an account' : 'Change the account'}>
          <h3 className="text-sm font-semibold text-zinc-100">{editing.isNew ? 'Add an account' : 'Change the account'}</h3>
          <AccountForm key={editing.account.id} account={editing.account} isNew={editing.isNew} sources={sources} leaders={leaders} onSave={save} onCancel={() => setEditing(null)} />
        </section>
      ) : !shown ? (
        <section className="panel prop-empty">
          <h2 className="text-base font-semibold text-zinc-100">Track your prop firm accounts</h2>
          <p>Choose your challenge and its rules are filled in. The app then shows what you can still lose, stops orders that would break a rule, and tells you how likely you are to pass.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={add} className="replay-button is-strong">Add your first account</button>
            <button type="button" onClick={() => setView('fit')} className="replay-button">Find a challenge that fits me</button>
          </div>
        </section>
      ) : (<>
        {guards.accounts.length > 1 && <div className="prop-cards">{guards.accounts.map(({ account, state }) => <Card key={account.id} account={account} state={state} isShown={shown.account.id === account.id} isActive={prop.activeId === account.id} onShow={() => setShownId(account.id)} />)}</div>}
        <AccountView
          key={shown.account.id} account={shown.account} state={shown.state} accounts={prop.accounts} money={prop.money} activeId={prop.activeId} trades={trades} systems={systems}
          onEdit={() => edit(shown.account, false)} onShow={show} onChangeTrades={onChangeTrades}
          onAddMoney={(kind, accountId) => { setMoneyStart({ kind, accountId }); setView('money'); window.scrollTo(0, 0); }}
        />
      </>))}
      {view === 'fit' && <Compare trades={trades} systems={systems} onAdd={(programId, risk) => edit(newAccount(risk, programId), true)} />}
      {view === 'money' && <MoneyPanel money={prop.money} accounts={prop.accounts} first={moneyStart} />}
      {view === 'ended' && <Endings guards={guards} trades={trades} accounts={prop.accounts} onShow={show} onOpenCoolDown={onOpenCoolDown} />}
    </div>
  );
};
