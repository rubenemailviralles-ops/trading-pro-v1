import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { dayKey } from '../../accountStats';
import { byFirm, netCurve, totals } from '../../guards/money';
import { wholeMoney } from '../../guards/prop';
import { isIncome, MONEY_KINDS, MoneyEntry, MoneyKind, PropAccount } from '../../guards/settings';
import { addMoney, MONEY_NAMES, removeMoney } from '../../guards/steps';
import { localeOr } from '../../i18n';
import { Pager, usePages } from '../Pager';
import { Panel } from './results';

const axis = { stroke: 'var(--axis-text)', fontSize: 11, tickLine: false, axisLine: false } as const;
const tone = (n: number) => (n > 0 ? 'text-emerald-400' : n < 0 ? 'text-rose-400' : 'text-zinc-200');
const dateText = (at: number) => new Date(at).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short', year: 'numeric' });

const EntryForm: React.FC<{ accounts: PropAccount[]; currency: string; first: { kind: MoneyKind; accountId: string } | null }> = ({ accounts, currency, first }) => {
  const [kind, setKind] = useState<MoneyKind>(first?.kind ?? 'fee');
  const [accountId, setAccountId] = useState(first?.accountId ?? accounts[0]?.id ?? '');
  const [firm, setFirm] = useState('');
  const [amount, setAmount] = useState('');
  const [taken, setTaken] = useState('');
  const [date, setDate] = useState(() => dayKey(Date.now()));
  const [problem, setProblem] = useState<string | null>(null);
  const account = accounts.find(a => a.id === accountId);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!(Number(amount) > 0)) return setProblem('Enter an amount above 0.');
    if (taken.trim() !== '' && !(Number(taken) >= Number(amount))) return setProblem('What left the account cannot be less than what you received.');
    if (!date) return setProblem('Choose the day.');
    if (!account && firm.trim() === '') return setProblem('Enter the name of the firm.');
    addMoney({
      kind, amount: Number(amount), currency: account?.currency ?? currency, at: date === dayKey(Date.now()) ? Date.now() : Date.parse(`${date}T12:00`), firm: account?.firm ?? firm.trim(), accountId: account?.id ?? null,
      ...(kind === 'payout' && account && taken.trim() !== '' ? { taken: Number(taken) } : {}),
    });
    setAmount(''); setTaken(''); setProblem(null);
  };
  return (
    <form onSubmit={save} className="prop-entry">
      <label>What it is<select value={kind} onChange={e => setKind(e.target.value as MoneyKind)} className="look-select">{MONEY_KINDS.map(k => <option key={k} value={k}>{MONEY_NAMES[k]}</option>)}</select></label>
      <label>For which account<select value={accountId} onChange={e => setAccountId(e.target.value)} className="look-select">{accounts.map(a => <option key={a.id} value={a.id} translate="no">{a.name}</option>)}<option value="">An older account</option></select></label>
      {!account && <label>Name of the firm<input type="text" maxLength={40} value={firm} onChange={e => setFirm(e.target.value)} className="look-select" /></label>}
      <label>{isIncome(kind) ? 'Amount you received' : 'Amount you paid'}<input type="number" inputMode="decimal" step="any" min={0} value={amount} onChange={e => setAmount(e.target.value)} className="look-select" /></label>
      {kind === 'payout' && account && <label>Taken out of the account<input type="number" inputMode="decimal" step="any" min={0} value={taken} placeholder={amount || '0'} onChange={e => setTaken(e.target.value)} className="look-select" /></label>}
      <label>On which day<input type="date" value={date} onChange={e => setDate(e.target.value)} className="look-select" /></label>
      <button type="submit" className="replay-button is-strong">Add to the list</button>
      {problem && <p role="alert" className="text-xs text-rose-400">{problem}</p>}
      {kind === 'payout' && account && <p className="text-xs text-zinc-500">A payout lowers the balance of the account without counting as a loss. Leave the second amount empty if the firm took no share.</p>}
    </form>
  );
};

/** What the firms cost, what they paid, and whether it was worth it. */
export const MoneyPanel: React.FC<{ money: MoneyEntry[]; accounts: PropAccount[]; first: { kind: MoneyKind; accountId: string } | null }> = ({ money, accounts, first }) => {
  const all = useMemo(() => totals(money), [money]);
  const firms = useMemo(() => byFirm(money), [money]);
  const currency = all[0]?.currency ?? accounts[0]?.currency ?? 'USD';
  const curve = useMemo(() => netCurve(money, currency), [money, currency]);
  const sorted = useMemo(() => [...money].sort((a, b) => b.at - a.at), [money]);
  const { shown, ...pages } = usePages<MoneyEntry>(sorted, 10);
  return (
    <div className="account-grid">
      <Panel title="Are prop firms worth it" note="Everything you paid and received, in one place.">
        {money.length === 0 ? <p className="text-[13px] text-zinc-400">Add your first fee or payout to see it.</p> : all.map(t => (
          <dl key={t.currency} className="prop-totals">
            <div><dt>Paid to firms</dt><dd className="figure">{wholeMoney(t.spent, t.currency)}</dd></div>
            <div><dt>Received from firms</dt><dd className="figure">{wholeMoney(t.earned, t.currency)}</dd></div>
            <div><dt>What is left for you</dt><dd className={`figure ${tone(t.net)}`}>{wholeMoney(t.net, t.currency)}{t.percent !== null && <small>{`${t.percent > 0 ? '+' : ''}${Math.round(t.percent)}%`}</small>}</dd></div>
          </dl>
        ))}
        {curve.length > 1 && <div className="h-44" role="img" aria-label={`Net result over time, now ${wholeMoney(curve[curve.length - 1].net, currency)}`}>
          <ResponsiveContainer width="100%" height="100%"><LineChart data={curve} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid-line)" vertical={false} />
            <XAxis dataKey="at" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={at => new Date(at).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short' })} minTickGap={48} {...axis} />
            <YAxis width={48} tickFormatter={n => n.toLocaleString('en-US', { notation: 'compact' })} {...axis} />
            <Tooltip content={({ active, payload }) => { const p = active && payload?.[0]?.payload as (typeof curve)[number] | undefined; return p ? <div className="chart-tip"><p>{dateText(p.at)}</p><strong className="figure">{wholeMoney(p.net, currency)}</strong></div> : null; }} />
            <ReferenceLine y={0} stroke="var(--axis-text)" strokeOpacity={0.5} strokeDasharray="4 4" />
            <Line isAnimationActive={false} type="stepAfter" dataKey="net" stroke="var(--accent-ink)" strokeWidth={2} dot={false} />
          </LineChart></ResponsiveContainer>
        </div>}
      </Panel>
      <Panel title="Add a fee or payout"><EntryForm key={first ? `${first.kind}${first.accountId}` : ''} accounts={accounts} currency={currency} first={first} /></Panel>
      {firms.length > 0 && <Panel title="Result by firm">
        <table className="account-table"><thead><tr><th>Prop firm</th><th>Paid by you</th><th>Received by you</th><th>Net result</th></tr></thead>
          <tbody>{firms.map(f => <tr key={`${f.firm}${f.currency}`}><td translate="no">{f.firm}</td><td>{wholeMoney(f.spent, f.currency)}</td><td>{wholeMoney(f.earned, f.currency)}</td><td className={tone(f.net)}>{wholeMoney(f.net, f.currency)}</td></tr>)}</tbody></table>
      </Panel>}
      {money.length > 0 && <Panel title="Fees and payouts">
        <ul>{shown.map(m => {
          const account = accounts.find(a => a.id === m.accountId);
          return (
            <li key={m.id} className="alert-row">
              <p><b>{MONEY_NAMES[m.kind]}</b><small translate="no">{dateText(m.at)}, {account?.name ?? m.firm}</small></p>
              <span className={`tabular-nums text-[13px] ${isIncome(m.kind) ? 'text-emerald-400' : 'text-zinc-200'}`}>{wholeMoney(isIncome(m.kind) ? m.amount : -m.amount, m.currency)}</span>
              <button type="button" onClick={() => removeMoney(m.id)} aria-label={`Delete ${MONEY_NAMES[m.kind]} of ${dateText(m.at)}`} title="Delete" className="replay-icon"><Trash2 className="w-4 h-4" /></button>
            </li>
          );
        })}</ul>
        <Pager pages={pages} name="entries" />
      </Panel>}
    </div>
  );
};
