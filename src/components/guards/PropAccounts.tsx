import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { closedAt } from '../../lossLimit';
import { profitOf, propStop, PropState, wholeMoney } from '../../guards/prop';
import { PRESETS_CHECKED, PROP_PRESETS, PROP_ZONES, PropAccount, saveGuard, TotalLossMode, useGuardSettings } from '../../guards/settings';
import { RiskGuards } from '../../guards/useRiskGuards';
import { LiveTrade } from '../../types';
import { Pager, usePages } from '../Pager';
import { signedR } from '../shell/Today';
import { RoomBars } from './PropRoom';

const PAGE = 10;
const MODES: [TotalLossMode, string][] = [
  ['fixed', 'Stays where it is'], ['daily', 'Follows your highest day-end balance'], ['daily-to-start', 'Follows it up to your starting size'], ['always', 'Follows every new high'],
];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY'];
const localDay = (at = new Date()) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;

const Line: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="guard-line"><span>{label}{hint && <small>{hint}</small>}</span>{children}</label>
);

const NUMBERS = ['size', 'risk', 'target', 'dailyLoss', 'totalLoss', 'minDays', 'bestDay', 'stopAt', 'startBalance'] as const;
type NumberName = typeof NUMBERS[number];
type Draft = Omit<PropAccount, NumberName> & Record<NumberName, string>;
const toDraft = (account: PropAccount): Draft => ({ ...account, ...Object.fromEntries(NUMBERS.map(name => [name, String(account[name])])) as Record<NumberName, string> });
const RANGES: Record<NumberName, [min: number, max: number, name: string]> = {
  size: [1, 1e12, 'The size'], risk: [0.01, 10, 'The risk of a trade'], target: [0, 1000, 'The profit target'], dailyLoss: [0, 100, 'The daily loss limit'], totalLoss: [0, 100, 'The total loss limit'],
  minDays: [0, 365, 'The number of trading days'], bestDay: [0, 100, 'The best day rule'], stopAt: [10, 100, 'Your own stop'], startBalance: [0, 1e12, 'The balance'],
};

const newAccount = (risk: number): PropAccount => ({
  ...PROP_PRESETS[0].rules, id: `prop-${Math.random().toString(36).slice(2, 11)}`, name: PROP_PRESETS[0].name, size: PROP_PRESETS[0].size, currency: 'USD',
  risk, stopAt: 80, since: localDay(), startBalance: PROP_PRESETS[0].size,
});

const AccountForm: React.FC<{ account: PropAccount; isNew: boolean; onSave: (account: PropAccount) => void; onCancel: () => void }> = ({ account, isNew, onSave, onCancel }) => {
  const [draft, setDraft] = useState(() => toDraft(account));
  const [presetId, setPresetId] = useState(isNew ? PROP_PRESETS[0].id : '');
  const [problem, setProblem] = useState<string | null>(null);
  const preset = PROP_PRESETS.find(p => p.id === presetId);
  const set = (change: Partial<Draft>) => { setProblem(null); setDraft(d => ({ ...d, ...change })); };
  const pickPreset = (id: string) => {
    const next = PROP_PRESETS.find(p => p.id === id)!;
    setPresetId(id);
    set({ ...toDraft({ ...account, ...next.rules, size: next.size, startBalance: next.size }), name: next.id === 'own' ? 'My prop account' : next.name, currency: draft.currency, risk: draft.risk, stopAt: draft.stopAt, since: draft.since });
  };
  const number = (name: NumberName, unit: string, label: string) => (
    <span className="guard-number"><input type="number" inputMode="decimal" step="any" aria-label={label} className="maker-number" value={draft[name]} onChange={e => set({ [name]: e.target.value, ...(name === 'size' && draft.startBalance === draft.size ? { startBalance: e.target.value } : {}) })} />{unit}</span>
  );
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const numbers = {} as Record<NumberName, number>;
    for (const name of NUMBERS) {
      const value = draft[name].trim() === '' ? NaN : Number(draft[name]);
      const [min, max, text] = RANGES[name];
      if (!(value >= min && value <= max)) return setProblem(`${text} must be a number from ${min} to ${max.toLocaleString('en-US')}.`);
      numbers[name] = value;
    }
    if (numbers.dailyLoss === 0 && numbers.totalLoss === 0) return setProblem('Enter a daily or a total loss limit, so there is something to stay within.');
    if (!draft.since) return setProblem('Choose the day that the account starts.');
    onSave({ ...draft, ...numbers, name: draft.name.trim() || 'My prop account' });
  };
  return (
    <form onSubmit={save} className="space-y-4">
      {isNew && (
        <Line label="Choose your firm">
          <select value={presetId} onChange={e => pickPreset(e.target.value)} className="look-select draw-wide">{PROP_PRESETS.map(p => <option key={p.id} value={p.id} translate={p.id === 'own' ? undefined : 'no'}>{p.name}</option>)}</select>
        </Line>
      )}
      {preset?.url && <p className="text-xs leading-relaxed text-zinc-500">These rules were copied from <a href={preset.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 text-zinc-200">the firm’s page</a> on {PRESETS_CHECKED}. Firms change them, so compare them with your own account.</p>}
      <div className="guard-lines">
        <Line label="Account name"><input type="text" maxLength={40} value={draft.name} onChange={e => set({ name: e.target.value })} className="look-select draw-wide" /></Line>
        <Line label="Size"><span className="guard-number">
          <input type="number" inputMode="decimal" step="any" aria-label="Size" className="maker-number is-money" value={draft.size} onChange={e => set({ size: e.target.value, ...(draft.startBalance === draft.size ? { startBalance: e.target.value } : {}) })} />
          <select aria-label="Currency" value={draft.currency} onChange={e => set({ currency: e.target.value })} className="maker-number">{[...new Set([...CURRENCIES, draft.currency])].map(c => <option key={c}>{c}</option>)}</select>
        </span></Line>
        <Line label="Your risk for each trade">{number('risk', '%', 'Your risk for each trade')}</Line>
        <Line label="Stop new trades early" hint="Reaching a limit can end the account, so stop before it.">{number('stopAt', '% of a limit', 'Stop new trades early')}</Line>
      </div>
      <h4 className="text-xs font-semibold text-zinc-500">Rules of the firm, 0 for none</h4>
      <div className="guard-lines">
        <Line label="Daily loss limit">{number('dailyLoss', '%', 'Daily loss limit')}</Line>
        <Line label="Total loss limit">{number('totalLoss', '%', 'Total loss limit')}</Line>
        <Line label="The total limit"><select value={draft.totalLossMode} onChange={e => set({ totalLossMode: e.target.value as TotalLossMode })} className="look-select guard-wide">{MODES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Line>
        <Line label="Profit target">{number('target', '%', 'Profit target')}</Line>
        <Line label="Trading days needed">{number('minDays', 'days', 'Trading days needed')}</Line>
        <Line label="Best day at most"><span className="guard-number">{number('bestDay', '% of', 'Best day at most')}
          <select aria-label="Best day is a share of" value={draft.bestDayOf} onChange={e => set({ bestDayOf: e.target.value as PropAccount['bestDayOf'] })} className="maker-number"><option value="profit">profit</option><option value="target">target</option></select>
        </span></Line>
        <Line label="A new day starts at"><span className="guard-number">
          <input type="time" aria-label="A new day starts at" value={draft.dayStart} onChange={e => e.target.value && set({ dayStart: e.target.value })} className="maker-number is-money" />
          <select aria-label="Time zone of the firm" value={draft.dayZone} onChange={e => set({ dayZone: e.target.value })} className="maker-number is-money">{PROP_ZONES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        </span></Line>
      </div>
      <h4 className="text-xs font-semibold text-zinc-500">Already started, or paid out?</h4>
      <div className="guard-lines">
        <Line label="Count trades closed from"><input type="date" value={draft.since} onChange={e => set({ since: e.target.value })} className="look-select draw-wide" /></Line>
        <Line label="Balance on that day"><input type="number" inputMode="decimal" step="any" value={draft.startBalance} onChange={e => set({ startBalance: e.target.value })} className="look-select draw-wide tabular-nums" /></Line>
      </div>
      {problem && <p role="alert" className="text-xs text-rose-400">{problem}</p>}
      <div className="guard-buttons">
        <button type="button" onClick={onCancel} className="replay-button">Cancel</button>
        <button type="submit" className="replay-button is-strong">{isNew ? 'Add account' : 'Save'}</button>
      </div>
    </form>
  );
};

/** Which trades count for the account, for those that were imported or logged before it was added. */
const TradePicker: React.FC<{ account: PropAccount; trades: LiveTrade[]; accounts: PropAccount[]; onChange: (ids: string[], change: (trade: LiveTrade) => LiveTrade) => void }> = ({ account, trades, accounts, onChange }) => {
  const since = Date.parse(`${account.since}T00:00`);
  const listed = useMemo(() => trades.filter(t => t.status === 'active' || closedAt(t) >= since).sort((a, b) => closedAt(b) - closedAt(a)), [trades, since]);
  const free = listed.filter(t => !t.propAccount || !accounts.some(a => a.id === t.propAccount));
  const { shown, ...pages } = usePages<LiveTrade>(listed, PAGE);
  if (listed.length === 0) return <p className="text-xs text-zinc-500">There are no trades since this account started.</p>;
  return (
    <div className="space-y-3">
      {free.length > 0 && <button type="button" onClick={() => onChange(free.map(t => t.id), t => ({ ...t, propAccount: account.id }))} className="replay-button w-full">Add all {free.length} {free.length === 1 ? 'trade that is' : 'trades that are'} in no account</button>}
      <ul>
        {shown.map(t => {
          const isIn = t.propAccount === account.id;
          const other = accounts.find(a => a.id === t.propAccount && a.id !== account.id);
          const profit = t.status === 'active' ? null : profitOf(t, account);
          // The broker knows what a trade that came from there risked
          const hasOwnRisk = t.broker === undefined;
          return (
            <li key={t.id} className="alert-row">
              <input type="checkbox" aria-label={`${t.pair} on ${t.date} counts for ${account.name}`} checked={isIn} onChange={() => onChange([t.id], x => ({ ...x, propAccount: isIn ? undefined : account.id }))} className="accent-emerald-500 w-4 h-4 shrink-0" />
              <p><b>{t.pair} {t.status === 'active' ? 'open' : t.rMultiple === undefined ? '' : signedR(t.rMultiple)}</b><small>{t.date}{other ? `, in ${other.name}` : ''}{isIn && profit !== null ? `, ${wholeMoney(profit, account.currency)}` : ''}</small></p>
              {isIn && hasOwnRisk && <span className="guard-number"><input
                type="number" inputMode="decimal" step="0.1" aria-label={`Risk of ${t.pair} on ${t.date} in percent`} className="maker-number" defaultValue={t.riskPercent ?? account.risk}
                onBlur={e => { const risk = Number(e.target.value); if (risk > 0 && risk <= 100) { if (risk !== (t.riskPercent ?? account.risk)) onChange([t.id], x => ({ ...x, riskPercent: risk })); } else e.target.value = String(t.riskPercent ?? account.risk); }}
              />%</span>}
            </li>
          );
        })}
      </ul>
      <Pager pages={pages} name="trades" />
    </div>
  );
};

const Progress: React.FC<{ account: PropAccount; state: PropState }> = ({ account, state }) => {
  const show = (amount: number) => wholeMoney(amount, account.currency);
  const stop = propStop(account, state);
  const rows: [string, string, boolean | null][] = [
    ...(account.target > 0 ? [['Profit target', `${show(state.profit)} of ${show((account.size * account.target) / 100)}`, state.targetLeft! < 0.01] as [string, string, boolean]] : []),
    ...(account.minDays > 0 ? [['Trading days', `${state.tradingDays} of ${account.minDays}`, state.tradingDays >= account.minDays] as [string, string, boolean]] : []),
    ...(state.bestDayMax !== null && state.profit > 0 ? [['Best day', `${show(state.bestDay)}, at most ${show(state.bestDayMax)}`, state.bestDay <= state.bestDayMax + 0.01] as [string, string, boolean]] : []),
    ...(state.openRisk > 0 ? [['Open trades at their stops', show(-state.openRisk), null] as [string, string, null]] : []),
  ];
  return (<>
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-xl font-semibold tabular-nums text-zinc-100">{show(state.balance)}</span>
      <span className={`text-[13px] font-semibold tabular-nums ${state.profit > 0 ? 'text-emerald-400' : state.profit < 0 ? 'text-rose-400' : 'text-zinc-400'}`}>{state.profit > 0 ? '+' : ''}{show(state.profit)}</span>
    </div>
    <RoomBars account={account} state={state} />
    {stop && <p role="status" className="live-real">{stop}</p>}
    {state.status === 'passed' && <p role="status" className="text-[13px] font-semibold text-emerald-400">You met the target and every rule. Check it at your firm before you trade on.</p>}
    {state.brokenDays.length > 0 && <p className="live-real">The daily limit was reached on {state.brokenDays.join(', ')}. Most firms end an account for that.</p>}
    {state.unknown > 0 && <p className="text-xs text-amber-400">{state.unknown} closed {state.unknown === 1 ? 'trade has' : 'trades have'} no result, so the balance is not complete.</p>}
    <dl className="space-y-1.5 text-xs">{rows.map(([label, value, isDone]) => (
      <div key={label} className="flex justify-between gap-3"><dt className="text-zinc-500">{label}</dt><dd className={`tabular-nums ${isDone ? 'text-emerald-400' : 'text-zinc-200'}`}>{value}</dd></div>
    ))}</dl>
  </>);
};

export const PropAccounts: React.FC<{ guards: RiskGuards; trades: LiveTrade[]; usualRisk: number; onChangeTrades: (change: (trades: LiveTrade[]) => LiveTrade[]) => void }> = ({ guards, trades, usualRisk, onChangeTrades }) => {
  const { prop } = useGuardSettings();
  const [editing, setEditing] = useState<string | null>(null); // an account's id, or "new"
  const [showsTrades, setShowsTrades] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [shownId, setShownId] = useState(prop.activeId ?? prop.accounts[0]?.id ?? null);
  const shown = guards.accounts.find(a => a.account.id === shownId) ?? guards.accounts[0];
  const [fresh] = useState(() => newAccount(Math.min(usualRisk, 1)));
  const show = (id: string) => { setShownId(id); setShowsTrades(false); setIsDeleting(false); };

  if (editing || !shown) {
    const isNew = editing !== shown?.account.id;
    return (
      <AccountForm
        key={editing} account={isNew ? fresh : shown!.account} isNew={isNew}
        onCancel={() => { if (shown) setEditing(null); else saveGuard('prop', { isOn: false }); }}
        onSave={account => {
          const id = isNew ? newAccount(1).id : account.id;
          saveGuard('prop', isNew ? { accounts: [...prop.accounts, { ...account, id }], activeId: id } : { accounts: prop.accounts.map(a => (a.id === id ? account : a)) });
          show(id);
          setEditing(null);
        }}
      />
    );
  }
  const { account, state } = shown;
  const change = (ids: string[], update: (trade: LiveTrade) => LiveTrade) => {
    const chosen = new Set(ids);
    onChangeTrades(all => all.map(t => (chosen.has(t.id) ? update(t) : t)));
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {guards.accounts.map(a => <button key={a.account.id} type="button" aria-pressed={a.account.id === account.id} onClick={() => show(a.account.id)} className={`replay-chip is-small ${a.account.id === account.id ? 'is-selected' : ''}`} translate="no">{a.account.name}</button>)}
        <button type="button" onClick={() => setEditing('new')} className="replay-chip is-small">Add account</button>
      </div>
      <Progress account={account} state={state} />
      <p className="text-xs leading-relaxed text-zinc-500">
        {prop.activeId === account.id ? 'New trades count for this account. ' : <>New trades do not count for this account. <button type="button" onClick={() => saveGuard('prop', { activeId: account.id })} className="underline underline-offset-2 text-zinc-200 cursor-pointer">Use it for new trades</button>. </>}
        The app counts closed trades, and open ones as if they hit their stops. Your firm also counts swaps, commissions and the open result, so its own numbers decide.
      </p>
      <div className="guard-buttons">
        <button type="button" aria-expanded={showsTrades} onClick={() => setShowsTrades(!showsTrades)} className="replay-button">{showsTrades ? 'Hide trades' : 'Choose its trades'}</button>
        <button type="button" onClick={() => setEditing(account.id)} className="replay-button">Change rules</button>
        <button type="button" onClick={() => setIsDeleting(true)} aria-label={`Delete ${account.name}`} title="Delete" className="replay-icon"><Trash2 className="w-4 h-4" /></button>
      </div>
      {isDeleting && (
        <div role="alertdialog" aria-label="Delete this account" className="live-real space-y-3">
          <p>Delete {account.name}? Its trades stay in your journal.</p>
          <div className="guard-buttons">
            <button type="button" onClick={() => setIsDeleting(false)} className="replay-button">Keep it</button>
            <button type="button" onClick={() => { setIsDeleting(false); saveGuard('prop', { accounts: prop.accounts.filter(a => a.id !== account.id), activeId: prop.activeId === account.id ? null : prop.activeId }); }} className="replay-button is-danger">Delete account</button>
          </div>
        </div>
      )}
      {showsTrades && <TradePicker key={account.id} account={account} trades={trades} accounts={prop.accounts} onChange={change} />}
    </div>
  );
};
