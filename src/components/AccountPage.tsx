import React, { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { accountName, accountsOf, AccountStats, CurvePoint, DayResult, lastDays, measureAccount, measureTrades, profitOf, TradeStats } from '../accountStats';
import { brokerOf } from '../brokers';
import { BrokerId, money, TradeKey } from '../brokers/broker';
import type { Source } from '../brokerSync';
import { factorText } from '../analytics';
import { saveSetting } from '../storage';
import { LiveTrade } from '../types';
import { useAccountStats } from '../useAccountStats';

const DAY = 86_400_000;
const ACCOUNT_KEY = 'account_page_account';
const PERIODS = [{ days: 7, label: '7 days' }, { days: 30, label: '30 days' }, { days: 90, label: '90 days' }, { days: 365, label: '1 year' }];
/** More bars than this get too thin to read. */
const MAX_BARS = 90;

const toneOf = (amount: number) => (amount >= 0.005 ? 'text-emerald-400' : amount <= -0.005 ? 'text-rose-400' : 'text-zinc-200');
const signedPercent = (percent: number) => `${percent >= 0.005 ? '+' : ''}${(Math.abs(percent) < 0.005 ? 0 : percent).toFixed(2)}%`;
const dateText = (at: number, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => new Date(at).toLocaleDateString([], options);
const dayText = (day: string) => dateText(new Date(`${day}T12:00`).getTime(), { weekday: 'short', day: 'numeric', month: 'short' });
const useMoney = (currency: string) => useMemo(() => {
  const plain = (amount: number) => money(Math.abs(amount) < 0.005 ? 0 : amount, currency);
  return { plain, signed: (amount: number) => `${amount >= 0.005 ? '+' : ''}${plain(amount)}` };
}, [currency]);
type Money = ReturnType<typeof useMoney>;

const Panel: React.FC<{ title: string; note?: string; className?: string; children: React.ReactNode }> = ({ title, note, className = '', children }) => (
  <section className={`panel space-y-4 ${className}`} aria-label={title}>
    <div className="flex items-baseline justify-between gap-3">
      <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
      {note && <p className="text-xs text-zinc-500 text-right">{note}</p>}
    </div>
    {children}
  </section>
);

const Segment = <T extends string | number>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (value: T) => void }) => (
  <div className="replay-segment is-compact" role="group" aria-label={label}>
    {options.map(o => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
  </div>
);

/** One headline: the money, the share of the account, and what it means. */
const Headline: React.FC<{ label: string; amount: string; percent: string; note: string; tone: string }> = ({ label, amount, percent, note, tone }) => (
  <div className="account-headline">
    <dt>{label}</dt>
    <dd className={`figure ${tone}`}>{amount}<span>{percent}</span></dd>
    <dd className="text-xs text-zinc-500">{note}</dd>
  </div>
);

const Rows: React.FC<{ rows: [string, React.ReactNode, string?][] }> = ({ rows }) => (
  <dl className="account-rows">
    {rows.map(([label, value, tone]) => <div key={label}><dt>{label}</dt><dd className={`figure ${tone ?? 'text-zinc-100'}`}>{value}</dd></div>)}
  </dl>
);

const axis = { stroke: 'var(--axis-text)', fontSize: 11, tickLine: false, axisLine: false } as const;

/** The result over time. The shaded gap below the highest point so far is the drawdown. */
const ResultCurve: React.FC<{ curve: CurvePoint[]; inPercent: boolean; show: Money }> = ({ curve, inPercent, show }) => {
  const data = useMemo(() => {
    let high = -Infinity;
    return curve.map(({ at, profit, percent }) => {
      const value = inPercent ? percent : profit;
      high = Math.max(high, value);
      return { at, value, high, gap: [value, high] };
    });
  }, [curve, inPercent]);
  const format = inPercent ? signedPercent : show.signed;
  const values = data.map(d => d.value);
  const range = Math.max(...values) - Math.min(...values);
  const tick = (n: number) => (inPercent ? `${Number(n.toFixed(range < 1 ? 2 : 1))}%` : n.toLocaleString('en-US', { notation: range >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: range < 5 ? 2 : range >= 10_000 ? 1 : 0 }));

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--grid-line)" vertical={false} />
        <XAxis dataKey="at" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={at => dateText(at)} minTickGap={48} {...axis} />
        <YAxis width={52} tickFormatter={tick} domain={['auto', 'auto']} {...axis} />
        <Tooltip
          cursor={{ stroke: 'var(--axis-text)', strokeDasharray: '3 3' }}
          content={({ active, payload }) => {
            const point = active && payload?.[0]?.payload as (typeof data)[number] | undefined;
            if (!point) return null;
            return (
              <div className="chart-tip">
                <p>{new Date(point.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p>
                <strong className="figure">{format(point.value)}</strong>
                {point.high - point.value >= 0.005 && <p>{inPercent ? `${((1 - (100 + point.value) / (100 + point.high)) * 100).toFixed(2)}%` : show.plain(point.high - point.value)} below the high</p>}
              </div>
            );
          }}
        />
        <ReferenceLine y={0} stroke="var(--axis-text)" strokeOpacity={0.5} strokeDasharray="4 4" />
        <Area isAnimationActive={false} type="linear" dataKey="gap" stroke="none" fill="var(--loss-color)" fillOpacity={0.16} activeDot={false} />
        <Line isAnimationActive={false} type="linear" dataKey="value" stroke="var(--win-color)" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: 'var(--win-color)', strokeWidth: 0 }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
};

const DayBars: React.FC<{ days: DayResult[]; show: Money }> = ({ days, show }) => (
  <ResponsiveContainer width="100%" height="100%">
    <BarChart data={days} margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barCategoryGap={days.length > 40 ? 1 : 2}>
      <CartesianGrid stroke="var(--grid-line)" vertical={false} />
      <XAxis dataKey="day" tickFormatter={day => dateText(new Date(`${day}T12:00`).getTime())} minTickGap={32} {...axis} />
      <YAxis width={44} tickFormatter={n => n.toLocaleString('en-US', { notation: 'compact' })} {...axis} />
      <Tooltip
        cursor={{ fill: 'var(--grid-line)' }}
        content={({ active, payload }) => {
          const day = active && payload?.[0]?.payload as DayResult | undefined;
          return day ? <div className="chart-tip"><p>{dayText(day.day)}</p><strong className="figure">{day.profit === 0 ? 'No result' : show.signed(day.profit)}</strong></div> : null;
        }}
      />
      <ReferenceLine y={0} stroke="var(--axis-text)" strokeOpacity={0.5} />
      <Bar isAnimationActive={false} dataKey="profit" maxBarSize={24} radius={2}>
        {days.map(d => <Cell key={d.day} fill={d.profit < 0 ? 'var(--loss-color)' : 'var(--win-color)'} />)}
      </Bar>
    </BarChart>
  </ResponsiveContainer>
);

const Days: React.FC<{ stats: AccountStats; count: number; now: number; show: Money }> = ({ stats: { days }, count, now, show }) => {
  const sorted = [...days].sort((a, b) => a.profit - b.profit);
  const worst = sorted[0];
  const best = sorted[sorted.length - 1];
  const today = lastDays(days, 1, now)[0].profit;
  const shown = Math.min(count, MAX_BARS);
  return (
    <Panel title="Results by day" note={count > MAX_BARS ? `Bars show the last ${MAX_BARS} days` : undefined}>
      <div className="h-40" role="img" aria-label={`Result of each of the last ${shown} days`}><DayBars days={lastDays(days, shown, now)} show={show} /></div>
      <Rows rows={[
        ['Today', show.signed(today), toneOf(today)],
        ['Winning days', `${days.filter(d => d.profit > 0).length} of ${days.length}`],
        ['Best day', best && best.profit > 0 ? `${show.signed(best.profit)} on ${dayText(best.day)}` : 'None yet'],
        ['Worst day', worst && worst.profit < 0 ? `${show.signed(worst.profit)} on ${dayText(worst.day)}` : 'None yet'],
      ]} />
    </Panel>
  );
};

const Trades: React.FC<{ stats: TradeStats; show: Money }> = ({ stats, show }) => {
  const tradeText = (trade: LiveTrade | null) => (trade ? `${show.signed(profitOf(trade))} on ${trade.pair}` : 'None yet');
  return (
    <Panel title="Closed trades" note="From your journal">
      {stats.trades === 0 ? <p className="text-[13px] text-zinc-500">Your journal has no closed trades from this account in this period. They come in on their own while the app is open.</p> : (
        <Rows rows={[
          ['Trades', stats.trades],
          ['Win rate', `${((stats.wins / stats.trades) * 100).toFixed(0)}%, ${stats.wins} won and ${stats.losses} lost`],
          ['Average win', show.signed(stats.averageWin), toneOf(stats.averageWin)],
          ['Average loss', show.signed(stats.averageLoss), toneOf(stats.averageLoss)],
          ['Profit factor', factorText(stats.profitFactor ?? Infinity)],
          ['Average trade', show.signed(stats.markets.reduce((sum, m) => sum + m.profit, 0) / stats.trades)],
          ['Best trade', tradeText(stats.best)],
          ['Worst trade', tradeText(stats.worst)],
        ]} />
      )}
    </Panel>
  );
};

const Markets: React.FC<{ stats: TradeStats; show: Money }> = ({ stats: { markets }, show }) => (
  <Panel title="Results by market" note="From your journal">
    <table className="account-table">
      <thead><tr><th>Market</th><th>Trades</th><th>Won</th><th>Result</th></tr></thead>
      <tbody>
        {markets.map(m => (
          <tr key={m.market}><td>{m.market}</td><td>{m.trades}</td><td>{((m.wins / m.trades) * 100).toFixed(0)}%</td><td className={toneOf(m.profit)}>{show.signed(m.profit)}</td></tr>
        ))}
      </tbody>
    </table>
  </Panel>
);

interface AccountPageProps {
  keys: Partial<Record<Source, TradeKey>>;
  trades: LiveTrade[];
}

/** Everything about one connected account: what it made or lost, how far it is below its high, and why. */
export const AccountPage: React.FC<AccountPageProps> = ({ keys, trades }) => {
  const accounts = accountsOf(Object.keys(keys) as Source[]);
  const [choice, setChoice] = useState(() => localStorage.getItem(ACCOUNT_KEY));
  const source = accounts.find(a => a === choice) ?? accounts[0];
  const [wanted, setDays] = useState(30);
  const [inPercent, setInPercent] = useState(false);
  const broker = source && brokerOf(source.split(':')[0] as BrokerId);
  const periods = PERIODS.filter(p => p.days <= (broker?.historyDays ?? 0) + 1);
  const days = periods.some(p => p.days === wanted) ? wanted : 90;
  const { reading, isLoading, error, refresh } = useAccountStats(source && keys[source], days);

  const since = reading ? Math.max(reading.since, reading.at - days * DAY) : 0;
  const stats = useMemo(() => reading && measureAccount(reading.account, reading.ledger, since, reading.at), [reading, since]);
  const tradeStats = useMemo(() => (source && reading ? measureTrades(trades, source, since) : null), [trades, source, reading, since]);
  const show = useMoney(reading?.account.currency ?? 'USD');

  if (!source) return <p className="p-8 text-center text-sm text-zinc-500">Connect a broker to see your account here. Open Live trades, then Import from broker.</p>;
  // A longer period is on its way
  const isShort = reading !== null && reading.since > reading.at - Math.min(days, broker!.historyDays - 1) * DAY + 3_600_000;
  const isDown = stats !== null && stats.profit <= -0.005;

  return (
    <div className="account-page">
      <div className="account-controls">
        {accounts.length > 1 ? (
          <Segment label="Account" value={source} onChange={next => { setChoice(next); saveSetting(ACCOUNT_KEY, next); }} options={accounts.map(a => ({ value: a, label: accountName(a) }))} />
        ) : <h2 className="text-sm font-semibold text-zinc-100">{accountName(source)} account</h2>}
        <div className="flex items-center gap-2 min-w-0">
          <Segment label="Period" value={days} onChange={setDays} options={periods.map(p => ({ value: p.days, label: p.label }))} />
          <button type="button" onClick={refresh} disabled={isLoading} aria-label="Refresh" title="Refresh" className="account-refresh"><RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} /></button>
        </div>
      </div>

      {error && <p role="alert" className="panel text-[13px] text-rose-400">{error}{reading && ' The figures below are from before.'}</p>}
      {!reading && !error && <p role="status" className="p-8 text-center text-sm text-zinc-500">Reading your account from {broker!.name}…</p>}

      {reading && stats && tradeStats && (<>
        <section className="panel space-y-5" aria-label="Account result">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
            <p>
              <span className="block text-xs text-zinc-400">Account value</span>
              <span className="figure text-3xl font-semibold text-zinc-100">{show.plain(reading.account.equity)}</span>
            </p>
            <p role="status" className="text-xs text-zinc-500">
              {isShort && !error ? 'Reading older history…' : `Since ${dateText(since, { day: 'numeric', month: 'short', year: 'numeric' })}. Updated ${new Date(reading.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
            </p>
          </div>
          <dl className="account-headlines">
            <Headline label={isDown ? 'Loss' : 'Gain'} amount={show.signed(stats.profit)} percent={signedPercent(stats.percent)} tone={toneOf(stats.profit)} note="After fees, open trades included" />
            <Headline label="Drawdown now" amount={show.signed(-stats.fallNow.money)} percent={signedPercent(-stats.fallNow.percent)} tone={toneOf(-stats.fallNow.money)}
              note={stats.fallNow.money < 0.005 ? 'You are at your highest point' : 'Below your highest point'} />
            <Headline label="Largest drawdown" amount={show.signed(-stats.worstFall.money)} percent={signedPercent(-stats.worstFall.percent)} tone={toneOf(-stats.worstFall.money)}
              note={stats.worstFallAt ? `Lowest on ${dateText(stats.worstFallAt)}` : 'No fall in this period'} />
          </dl>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-zinc-100">Gain and drawdown</h3>
            <Segment label="Show the chart in" value={inPercent ? 'percent' : 'money'} onChange={unit => setInPercent(unit === 'percent')}
              options={[{ value: 'money', label: /^USD/.test(reading.account.currency) ? '$' : reading.account.currency }, { value: 'percent', label: '%' }]} />
          </div>
          <div className="h-56 md:h-72" role="img" aria-label={`Result since ${dateText(since)}: ${show.signed(stats.profit)}, ${signedPercent(stats.percent)}`}>
            <ResultCurve curve={stats.curve} inPercent={inPercent} show={show} />
          </div>
          <p className="text-xs text-zinc-500">The shaded part is drawdown: how far you were below your highest point. Deposits and withdrawals do not count as gain or loss. Past figures come from closed trades, so falls while a trade was still open are not in them.</p>
        </section>

        <div className="account-grid">
          <Panel title="Where the money went">
            <Rows rows={[
              ['Balance at the start', show.plain(stats.startBalance)],
              ['Closed trades before fees', show.signed(stats.trading), toneOf(stats.trading)],
              ['Fees', show.signed(stats.fees), toneOf(stats.fees)],
              [broker!.id === 'oanda' ? 'Overnight financing' : 'Funding', show.signed(stats.funding), toneOf(stats.funding)],
              ['Open trades right now', show.signed(stats.openProfit), toneOf(stats.openProfit)],
              ['Deposits and bonuses', show.signed(stats.deposits)],
              ['Withdrawals', show.signed(-stats.withdrawals)],
              ['Account value now', <b key="now">{show.plain(reading.account.equity)}</b>],
              ...(reading.account.available === null ? [] : [['Free for new trades', show.plain(reading.account.available)] as [string, string]]),
            ]} />
          </Panel>
          <Days stats={stats} count={days} now={reading.at} show={show} />
          <Trades stats={tradeStats} show={show} />
          {tradeStats.markets.length > 0 && <Markets stats={tradeStats} show={show} />}
        </div>
      </>)}
    </div>
  );
};
