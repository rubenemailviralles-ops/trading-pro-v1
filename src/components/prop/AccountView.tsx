import React, { useMemo, useState } from 'react';
import { CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Check } from 'lucide-react';
import { scoreTrades } from '../../analytics';
import { propStop, PropState, tradesOf, wholeMoney } from '../../guards/prop';
import { isFunded, MoneyEntry, MoneyKind, PropAccount, saveGuard, EndReason } from '../../guards/settings';
import { canReopen, endAccount, END_REASONS, reasonOf, reopenAccount, startNextStep, stepName } from '../../guards/steps';
import { useNow } from '../../hooks/useNow';
import { localeOr } from '../../i18n';
import { LiveTrade, TradingSystem } from '../../types';
import { RoomBars } from '../guards/PropRoom';
import { signedR } from '../shell/Today';
import { Chances } from './Chances';
import { Panel } from './results';
import { TradePicker } from './TradePicker';

const axis = { stroke: 'var(--axis-text)', fontSize: 11, tickLine: false, axisLine: false } as const;
const MAX_POINTS = 400;
const dateText = (at: number, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => new Date(at).toLocaleDateString(localeOr('en-GB'), options);

/** The balance above the line that ends the account, and below the target. */
const BalanceChart: React.FC<{ account: PropAccount; state: PropState }> = ({ account, state }) => {
  const show = (amount: number) => wholeMoney(amount, account.currency);
  const target = account.target > 0 ? account.size * (1 + account.target / 100) : null;
  const data = useMemo(() => { const step = Math.ceil(state.curve.length / MAX_POINTS); return state.curve.filter((_, i) => i % step === 0 || i === state.curve.length - 1); }, [state.curve]);
  const values = [...data.flatMap(d => [d.balance, ...(d.floor === null ? [] : [d.floor])]), ...(target === null ? [] : [target])];
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const rough = Math.max((high - low) / 4, account.size * 0.002);
  const unit = 10 ** Math.floor(Math.log10(rough));
  const gap = [1, 2, 2.5, 5, 10].find(n => n * unit >= rough)! * unit;
  const ticks = Array.from({ length: Math.ceil((high + gap / 20) / gap) - Math.floor((low - gap / 20) / gap) + 1 }, (_, i) => (Math.floor((low - gap / 20) / gap) + i) * gap);
  return (
    <div className="h-60 md:h-72" role="img" aria-label={`Balance ${show(state.balance)}${state.totalRoom === null ? '' : `, ${show(Math.max(0, state.totalRoom))} above the loss line`}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--grid-line)" vertical={false} />
          <XAxis dataKey="at" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={at => dateText(at)} minTickGap={48} {...axis} />
          <YAxis width={56} domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} tickFormatter={n => n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 })} {...axis} />
          <Tooltip cursor={{ stroke: 'var(--axis-text)', strokeDasharray: '3 3' }} content={({ active, payload }) => {
            const p = active && payload?.[0]?.payload as PropState['curve'][number] | undefined;
            return p ? <div className="chart-tip"><p>{dateText(p.at, { day: 'numeric', month: 'short', year: 'numeric' })}</p><strong className="figure">{show(p.balance)}</strong>{p.floor !== null && <p>{`Loss line at ${show(p.floor)}`}</p>}</div> : null;
          }} />
          {target !== null && <ReferenceLine y={target} stroke="var(--win-color)" strokeDasharray="5 4" />}
          <ReferenceLine y={account.size} stroke="var(--axis-text)" strokeOpacity={0.5} strokeDasharray="2 4" />
          {account.totalLoss > 0 && <Line isAnimationActive={false} type="stepAfter" dataKey="floor" stroke="var(--loss-color)" strokeWidth={2} dot={false} activeDot={false} />}
          <Line isAnimationActive={false} type="linear" dataKey="balance" stroke="var(--accent-ink)" strokeWidth={2} dot={data.length < 3} activeDot={{ r: 4, strokeWidth: 0 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
};

/** One rule of the firm, and how far along it is. */
const Rule: React.FC<{ name: string; value: string; part: number; isMet?: boolean; isLimit?: boolean }> = ({ name, value, part, isMet = false, isLimit = false }) => (
  <li className={isMet ? 'is-met' : ''}>
    <p><span>{isMet && <Check className="w-3.5 h-3.5" aria-label="Done" />}{name}</span><b translate="no">{value}</b></p>
    <div className="guard-bar"><span className={isLimit ? (part >= 0.8 ? 'is-out' : part >= 0.5 ? 'is-low' : '') : ''} style={{ width: `${Math.min(1, Math.max(0, part)) * 100}%` }} /></div>
  </li>
);

const Rules: React.FC<{ account: PropAccount; state: PropState }> = ({ account, state }) => {
  const show = (amount: number) => wholeMoney(amount, account.currency);
  const target = (account.size * account.target) / 100;
  const hasRoom = state.totalLimit !== null && state.totalRoom !== null;
  return (
    <ul className="prop-path">
      {account.target > 0 && <Rule name="Profit target" value={`${show(Math.max(0, state.profit))} / ${show(target)}`} part={state.profit / target} isMet={state.targetLeft! < 0.01} />}
      {account.minDays > 0 && <Rule name="Trading days needed" value={`${state.tradingDays} / ${account.minDays}`} part={state.tradingDays / account.minDays} isMet={state.tradingDays >= account.minDays} />}
      {state.dailyLimit !== null && <Rule name="Daily loss limit used" value={`${show(state.mostLostToday)} / ${show(state.dailyLimit)}`} part={state.mostLostToday / state.dailyLimit} isLimit />}
      {hasRoom && <Rule name="Total loss limit used" value={`${show(Math.max(0, state.totalLimit! - state.totalRoom!))} / ${show(state.totalLimit!)}`} part={1 - state.totalRoom! / state.totalLimit!} isLimit />}
      {state.bestDayMax !== null && <Rule name="Best day" value={`${show(Math.max(0, state.bestDay))} / ${show(state.bestDayMax)}`} part={state.bestDayMax > 0 ? state.bestDay / state.bestDayMax : 0} isMet={state.bestDay > 0 && state.bestDay <= state.bestDayMax + 0.01} />}
    </ul>
  );
};

/** What today still allows, so that no rule has to be worked out by head. */
const Today: React.FC<{ account: PropAccount; state: PropState; openCount: number }> = ({ account, state, openCount }) => {
  const now = useNow();
  const show = (amount: number) => wholeMoney(amount, account.currency);
  const loss = (account.size * account.risk) / 100;
  const losses = state.safeRoom === null ? null : Math.floor((state.safeRoom + 0.01) / loss);
  const share = account.bestDay / 100;
  const target = (account.size * account.target) / 100;
  // One day under this share of the target never stands in the way
  const dayCap = account.bestDay > 0 && target > 0 ? target * share : null;
  const needed = account.bestDay > 0 && account.bestDayOf === 'profit' && state.bestDay > 0 ? state.bestDay / share : null;
  const isFriday = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'America/New_York' }).format(now) === 'Fri';
  const daysLeft = state.endsAt === null ? null : Math.max(0, Math.ceil((state.endsAt - now.getTime()) / 86_400_000));
  return (
    <div className="space-y-2 text-[13px] text-zinc-300">
      {losses !== null && <p><b className="prop-big figure">{losses}</b> <span>{losses === 1 ? `more loss of ${account.risk}% fits before your stop` : `more losses of ${account.risk}% fit before your stop`}</span></p>}
      {state.openRisk > 0 && <p>{`Your open trades could still lose ${show(state.openRisk)}. That is counted already.`}</p>}
      {dayCap !== null && <p>{`Keep the profit of one day under ${show(dayCap)}, because of the best day rule.`}</p>}
      {needed !== null && needed > Math.max(target, state.cycleProfit) + 0.01 && <p className="text-amber-400">{`Your best day of ${show(state.bestDay)} now asks for a total profit of ${show(needed)}.`}</p>}
      {account.newsMinutes > 0 && <p>{`The app sends no orders within ${account.newsMinutes} minutes of big news.`}</p>}
      {account.noWeekend && openCount > 0 && <p className={isFriday ? 'font-semibold text-amber-400' : ''}>{openCount === 1 ? 'Close your open trade before the weekend.' : `Close your ${openCount} open trades before the weekend.`}</p>}
      {daysLeft !== null && <p className={daysLeft <= 5 ? 'font-semibold text-amber-400' : ''}>{daysLeft === 1 ? '1 day left to reach the target.' : `${daysLeft} days left to reach the target.`}</p>}
      <p className="text-xs text-zinc-500">{`The firm's next day begins at ${new Date(state.nextDayAt).toLocaleTimeString(localeOr('en-GB'), { hour: '2-digit', minute: '2-digit' })} on your clock.`}</p>
    </div>
  );
};

const Results: React.FC<{ account: PropAccount; state: PropState; trades: LiveTrade[] }> = ({ account, state, trades }) => {
  const closed = trades.filter(t => t.status !== 'active' && t.rMultiple !== undefined);
  const score = scoreTrades(closed);
  const show = (amount: number) => `${amount > 0 ? '+' : ''}${wholeMoney(amount, account.currency)}`;
  const byProfit = [...state.days].sort((a, b) => a.profit - b.profit);
  const won = closed.filter(t => t.rMultiple! > 0);
  const lost = closed.filter(t => t.rMultiple! < 0);
  const average = (list: LiveTrade[]) => (list.length > 0 ? signedR(list.reduce((sum, t) => sum + t.rMultiple!, 0) / list.length) : '-');
  const rows: [string, string][] = [
    ['Closed trades', String(state.closedCount)], ['Win rate', closed.length > 0 ? `${Math.round(score.winRate)}%` : '-'], ['Average win', average(won)], ['Average loss', average(lost)],
    ['Best day', byProfit.length > 0 ? show(byProfit[byProfit.length - 1].profit) : '-'], ['Worst day', byProfit.length > 0 ? show(byProfit[0].profit) : '-'],
    ...(state.paidOut > 0 ? [['Paid out to you', wholeMoney(state.paidOut, account.currency)] as [string, string]] : []),
  ];
  return <dl className="account-rows">{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd className="figure text-zinc-100" translate="no">{value}</dd></div>)}</dl>;
};

interface AccountViewProps {
  account: PropAccount;
  state: PropState;
  accounts: PropAccount[];
  money: MoneyEntry[];
  activeId: string | null;
  trades: LiveTrade[];
  systems: TradingSystem[];
  onEdit: () => void;
  onShow: (id: string) => void;
  onAddMoney: (kind: MoneyKind, accountId: string) => void;
  onChangeTrades: (change: (trades: LiveTrade[]) => LiveTrade[]) => void;
}

/** Everything about one account on one screen. */
export const AccountView: React.FC<AccountViewProps> = ({ account, state, accounts, money, activeId, trades, systems, onEdit, onShow, onAddMoney, onChangeTrades }) => {
  const [asks, setAsks] = useState<'end' | 'delete' | null>(null);
  const [reason, setReason] = useState<EndReason>(() => reasonOf(state));
  const [showsTrades, setShowsTrades] = useState(false);
  const own = useMemo(() => tradesOf(account, trades, accounts).map(o => o.trade), [account, trades, accounts]);
  const openCount = own.filter(t => t.status === 'active').length;
  const isOver = account.status !== 'active';
  const stop = isOver ? null : propStop(account, state);
  const show = (amount: number) => wholeMoney(amount, account.currency);
  const isLost = !isOver && (state.status === 'total-limit' || state.status === 'expired' || state.brokenDays.length > 0 || (state.status === 'daily-limit' && !account.dailyPauses));
  const leader = account.copies ? accounts.find(a => a.groupId === account.copies) : undefined;
  const change = (ids: string[], update: (trade: LiveTrade) => LiveTrade) => {
    const chosen = new Set(ids);
    onChangeTrades(all => all.map(t => (chosen.has(t.id) ? update(t) : t)));
  };
  return (
    <div className="space-y-4 min-w-0">
      <section className="panel space-y-4" aria-label={account.name}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 translate="no" className="text-base font-semibold text-zinc-100 break-words">{account.name}</h2>
            <p className="text-xs text-zinc-400"><span>{stepName(account)}</span>{leader && <span>{`, copies ${leader.name}`}</span>}</p>
          </div>
          <p className="sm:text-right"><span className="block figure text-2xl font-semibold text-zinc-100">{show(state.balance)}</span>
            <span className={`figure text-[13px] font-semibold ${state.profit > 0 ? 'text-emerald-400' : state.profit < 0 ? 'text-rose-400' : 'text-zinc-400'}`}>{state.profit > 0 ? '+' : ''}{show(state.profit)}</span></p>
        </div>
        {!isOver && <RoomBars account={account} state={state} />}
        {stop && <p role="status" className="live-real">{stop}</p>}
        {state.brokenDays.length > 0 && !isOver && <p className="live-real">{`The daily limit was reached on ${state.brokenDays.join(', ')}. Most firms end an account for that.`}</p>}
        {state.unknown > 0 && <p className="text-xs text-amber-400">{state.unknown === 1 ? '1 closed trade has no result, so the balance is not complete.' : `${state.unknown} closed trades have no result, so the balance is not complete.`}</p>}
        {!isOver && state.status === 'passed' && <div className="prop-done">
          <p><b>You met the target and every rule.</b> <span>{account.step === account.steps ? 'Once your firm confirms it, go on to the funded account.' : 'Once your firm confirms it, go on to the next step.'}</span></p>
          <button type="button" onClick={() => onShow(startNextStep(account).id)} className="replay-button is-strong">{account.step === account.steps ? 'Start the funded account' : 'Start the next step'}</button>
        </div>}
        {!isOver && state.isPayoutReady && <div className="prop-done">
          <p><b>You can ask for a payout.</b> <span>{`You made ${show(state.cycleProfit)} since the last one and met the rules for it. Your firm may also keep a buffer.`}</span></p>
          <button type="button" onClick={() => onAddMoney('payout', account.id)} className="replay-button is-strong">Write down a payout</button>
        </div>}
        {isOver ? <div className="flex flex-wrap items-center gap-3"><p className="text-[13px] text-zinc-400">{account.status === 'passed' ? 'You passed this step.' : `This account has ended: ${END_REASONS.find(([id]) => id === account.endReason)?.[1] ?? 'Another reason'}.`}</p>
          {canReopen(account, accounts) && <button type="button" onClick={() => reopenAccount(account)} className="replay-button">Open it again</button>}</div> : (
          <div className="flex flex-wrap gap-2">
            {activeId === account.id ? <span className="prop-badge is-active">New trades count here</span> : <button type="button" onClick={() => saveGuard('prop', { activeId: account.id })} className="replay-button">Use it for new trades</button>}
            <button type="button" onClick={onEdit} className="replay-button">Change rules</button>
            <button type="button" onClick={() => onAddMoney(isFunded(account) ? 'payout' : 'reset', account.id)} className="replay-button">Add a fee or payout</button>
            <button type="button" onClick={() => { setReason(reasonOf(state)); setAsks('end'); }} className={`replay-button ${isLost ? 'is-danger' : ''}`}>This account has ended</button>
          </div>
        )}
        {asks === 'end' && (
          <div role="alertdialog" aria-label="This account has ended" className="live-real space-y-3">
            <p>What ended it? You can open it again later.</p>
            <select aria-label="What ended it" value={reason} onChange={e => setReason(e.target.value as EndReason)} className="look-select guard-wide">{END_REASONS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
            <div className="guard-buttons">
              <button type="button" onClick={() => setAsks(null)} className="replay-button">Keep it going</button>
              <button type="button" onClick={() => { setAsks(null); endAccount(account, reason); }} className="replay-button is-danger">End this account</button>
            </div>
          </div>
        )}
      </section>

      <Panel title="Balance and loss line" note={account.totalLoss === 0 ? undefined : account.totalLossMode === 'fixed' ? 'The red line ends the account. At this firm it stays where it is.' : 'The red line ends the account. At this firm it moves up with you, and never down.'}>
        <BalanceChart account={account} state={state} />
      </Panel>

      <div className="account-grid">
        <Panel title={isFunded(account) ? 'Rules for a payout' : 'The way to the next step'}><Rules account={account} state={state} /></Panel>
        {!isOver && <Panel title="What today still allows"><Today account={account} state={state} openCount={openCount} /></Panel>}
        {!isOver && <Chances account={account} state={state} trades={trades} systems={systems} money={money} />}
        <Panel title="Results in this account"><Results account={account} state={state} trades={own} /></Panel>
      </div>

      <section className="panel space-y-4" aria-label="Trades in this account">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-zinc-100">{`Trades in this account (${own.length})`}</h3>
          <button type="button" aria-expanded={showsTrades} onClick={() => setShowsTrades(!showsTrades)} className="replay-button">{showsTrades ? 'Hide trades' : 'Choose its trades'}</button>
        </div>
        {showsTrades && <TradePicker account={account} trades={trades} accounts={accounts} onChange={change} />}
        <p className="text-xs leading-relaxed text-zinc-500">The app counts closed trades, and open ones as if they hit their stops. Your firm also counts swaps, commissions and the open result, so its own numbers decide.</p>
        {asks === 'delete' ? (
          <div role="alertdialog" aria-label="Delete this account" className="live-real space-y-3">
            <p>{`Delete ${account.name}? Its trades, fees and payouts stay.`}</p>
            <div className="guard-buttons">
              <button type="button" onClick={() => setAsks(null)} className="replay-button">Keep it</button>
              <button type="button" onClick={() => saveGuard('prop', { accounts: accounts.filter(a => a.id !== account.id).map(a => (a.copies === account.groupId && !accounts.some(b => b.groupId === account.groupId && b.id !== account.id) ? { ...a, copies: null } : a)), activeId: activeId === account.id ? null : activeId })} className="replay-button is-danger">Delete account</button>
            </div>
          </div>
        ) : <button type="button" onClick={() => setAsks('delete')} className="morning-link">Delete this account</button>}
      </section>
    </div>
  );
};
