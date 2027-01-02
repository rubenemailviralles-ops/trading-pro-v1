import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Flag, MonitorUp, Plus, Settings2, Timer, Trophy, UserMinus } from 'lucide-react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { TradingSystem } from '../types';
import { call, hub, read } from './api';
import { Chat } from './Chat';
import { useHub } from './context';
import { contestSystemId, floatingR, phaseOf, shortTime, spoken, standings, timeLeft } from './contest';
import { Badge, Check, Choice, clock, Confirm, dayAndTime, Dialog, Empty, Field, Loading, Page, plural, Problem, signed, toneOf, useLoad, useTask } from './parts';
import { usePeople } from './people';
import { useTopic } from './realtime';
import { Screens, ShareScreen } from './Screens';
import { BoardTrade, Competition, CompetitionRules, Entry } from './types';
import { usePrices } from './usePrices';
import { goOffAir, useOnAir } from './video';

/** The time, each second. */
const useClock = () => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  return now;
};

const ACCOUNTS = { any: '', real: 'Real accounts only', demo: 'Demo accounts only' };
/** The rules in a few words each. */
const ruleWords = (c: CompetitionRules): string[] => [
  c.kind === 'live' ? 'Live trades' : 'Backtests',
  c.scoring === 'money' ? 'Ranked by money' : 'Ranked by R',
  ...(c.max_trades ? [`First ${plural(c.max_trades, 'trade')} count`] : []),
  ...(c.minutes_per_trade ? [`${spoken(c.minutes_per_trade)} per trade`] : []),
  ...(c.minutes_per_person ? [`${spoken(c.minutes_per_person)} each`] : []),
  ...(c.markets.length ? [c.markets.join(', ')] : []),
  ...(c.broker_only ? ['Connected brokers only'] : []),
  ...(ACCOUNTS[c.account] ? [ACCOUNTS[c.account]] : []),
  ...(c.can_join_late ? [] : ['No joining after the start']),
];

const Chips: React.FC<{ rules: CompetitionRules }> = ({ rules }) => <div className="hub-chips">{ruleWords(rules).map(word => <span key={word} className="hub-tag">{word}</span>)}</div>;

const Status: React.FC<{ competition: Competition; now: number }> = ({ competition: c, now }) => {
  const phase = phaseOf(c, now);
  return phase === 'running' ? <span className="hub-tag is-live">Running</span> : <span className="hub-tag">{phase === 'soon' ? 'Starts soon' : 'Ended'}</span>;
};
const untilWhat = (c: Competition, now: number): [string, string] => {
  const phase = phaseOf(c, now);
  if (phase === 'soon') return ['Starts in', shortTime(Date.parse(c.starts_at) - now)];
  if (phase === 'over') return ['Ended', dayAndTime([c.ended_at, c.ends_at].filter((x): x is string => !!x).sort((a, b) => Date.parse(a) - Date.parse(b))[0])];
  return c.ends_at ? ['Ends in', shortTime(Date.parse(c.ends_at) - now)] : ['Ends', 'when the host ends it'];
};

export const CompetitionList: React.FC<{ communityId?: string }> = ({ communityId }) => {
  const { go, home } = useHub();
  const now = useClock();
  const { data, problem, reload } = useLoad(`competitions ${communityId ?? ''}`, async () => {
    let query = hub().from('hub_competitions').select('*, hub_entries(count)').order('created_at', { ascending: false }).limit(100);
    if (communityId) query = query.eq('community_id', communityId);
    return read<(Competition & { hub_entries: { count: number }[] })[]>(query);
  });
  if (!data) return <Loading problem={problem} onRetry={reload} />;
  if (data.length === 0) return <Empty title="No competitions yet" text={communityId ? 'The owner and admins can start one here.' : 'Start one, set the rules, and see who trades best.'} />;
  const order = { running: 0, soon: 1, over: 2 };
  const list = data.map(c => ({ c, phase: phaseOf(c, now) })).sort((a, b) => order[a.phase] - order[b.phase]);
  return (
    <div className="hub-cards">{list.map(({ c }) => {
      const [label, time] = untilWhat(c, now);
      return (
        <article key={c.id} className="hub-card">
          <div className="flex items-start justify-between gap-2"><h4>{c.name}</h4><Status competition={c} now={now} /></div>
          <Chips rules={c} />
          <footer><span>{label} {time}<br />{plural(c.hub_entries[0]?.count ?? 0, 'trader')}{!communityId && c.community_id && `, ${home.communities.find(x => x.id === c.community_id)?.name ?? 'in a community'}`}</span><button type="button" className="hub-button" onClick={() => go({ page: 'competition', id: c.id })}>Open</button></footer>
        </article>
      );
    })}</div>
  );
};

/** For a date field, in the trader's own time. */
const toField = (at: string | null) => {
  if (!at) return '';
  const date = new Date(at);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

const Limit: React.FC<{ label: string; hint: string; value: number | null; isTime?: boolean; onChange: (value: number | null) => void }> = ({ label, hint, value, isTime, onChange }) => {
  const [unit, setUnit] = useState(() => (!isTime || !value ? 1 : value % 1440 === 0 ? 1440 : value % 60 === 0 ? 60 : 1));
  return (
    <Field label={label} hint={hint}>{id => (
      <div className="flex gap-2">
        <input id={id} type="number" min={1} max={isTime ? Math.floor(43200 / unit) : 1000} step={1} placeholder="No limit" value={value === null ? '' : value / unit} onChange={e => onChange(e.target.value === '' ? null : Math.round(Number(e.target.value) * unit))} />
        {isTime && <select aria-label="Unit" className="w-auto!" value={unit} onChange={e => { const next = Number(e.target.value); if (value !== null) onChange((value / unit) * next); setUnit(next); }}><option value={1}>minutes</option><option value={60}>hours</option><option value={1440}>days</option></select>}
      </div>
    )}</Field>
  );
};

export const CompetitionForm: React.FC<{ competition?: Competition; communityId?: string; onClose: () => void; onSaved: (id: string) => void }> = ({ competition, communityId, onClose, onSaved }) => {
  const { home } = useHub();
  const [rules, setRules] = useState<CompetitionRules>(competition ?? {
    name: '', about: '', kind: 'live', scoring: 'r', account: 'any', broker_only: false, markets: [], max_trades: null, minutes_per_trade: null, minutes_per_person: null, can_join_late: true, starts_at: '', ends_at: null,
  });
  const [markets, setMarkets] = useState(() => (competition?.markets ?? []).join(', '));
  const [place, setPlace] = useState(communityId ?? competition?.community_id ?? '');
  const task = useTask();
  const set = (change: Partial<CompetitionRules>) => setRules(old => ({ ...old, ...change }));
  const hasStarted = !!competition && Date.parse(competition.starts_at) <= Date.now();
  const isLive = rules.kind === 'live';
  const places = home.communities.filter(c => c.role !== 'member');
  return (
    <Dialog title={competition ? 'Change the rules' : 'Start a competition'} onClose={onClose} isWide>
      <form onSubmit={async e => {
        e.preventDefault();
        const list = markets.split(',').map(m => m.trim().toUpperCase()).filter(Boolean);
        const settings = {
          ...rules, markets: list, starts_at: rules.starts_at ? new Date(rules.starts_at).toISOString() : null,
          ...(isLive ? { minutes_per_person: rules.minutes_per_person } : { minutes_per_trade: null, broker_only: false, account: 'any', scoring: 'r' }),
          ...(rules.scoring === 'money' && isLive && { broker_only: true }),
        };
        let id = '';
        if (await task.run(async () => { id = await call<string>('save_competition', { competition: competition?.id ?? null, community: place || null, settings }); })) { onSaved(id); onClose(); }
      }}>
        <Field label="Name">{id => <input id={id} required minLength={3} maxLength={60} placeholder="Friday sprint" value={rules.name} onChange={e => set({ name: e.target.value })} />}</Field>
        {!competition && <div className="hub-fields is-two">
          <div className="hub-field"><label>Trades</label><Choice label="Trades" value={rules.kind} onChange={kind => set({ kind })} options={[['live', 'Live'], ['test', 'Backtests']]} /><p>{isLive ? 'Live trades count as they are placed.' : 'Trades from a replay or test. Nobody risks money.'}</p></div>
          {!communityId && <Field label="Who can join">{id => <select id={id} value={place} onChange={e => setPlace(e.target.value)}><option value="">Everyone in the hub</option>{places.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}</Field>}
        </div>}
        {!competition && isLive && <div className="hub-field"><label>Ranked by</label><Choice label="Ranked by" value={rules.scoring} onChange={scoring => set({ scoring })} options={[['r', 'R, fair for any account size'], ['money', 'Dollars made']]} />{rules.scoring === 'money' && <p>Counts trades from connected brokers, in dollars.</p>}</div>}
        <div className="hub-fields is-two">
          <Limit label="Trades that count" hint="The first ones of each trader." value={rules.max_trades} onChange={max_trades => set({ max_trades })} />
          {isLive && <Limit label="Time for each trade" hint="After it a win counts for nothing, and a loss in full." isTime value={rules.minutes_per_trade} onChange={minutes_per_trade => set({ minutes_per_trade })} />}
          <Limit label="Time for each trader" hint="Starts when they join." isTime value={rules.minutes_per_person} onChange={minutes_per_person => set({ minutes_per_person })} />
          <Field label="Markets" hint="Separate them with commas. Empty allows all.">{id => <input id={id} placeholder="All" value={markets} onChange={e => setMarkets(e.target.value)} />}</Field>
        </div>
        <div className="hub-fields is-two">
          {!hasStarted && <Field label="Starts" hint="Empty starts it now.">{id => <input id={id} type="datetime-local" value={rules.starts_at && !rules.starts_at.endsWith('Z') && !rules.starts_at.includes('+') ? rules.starts_at : toField(rules.starts_at || null)} onChange={e => set({ starts_at: e.target.value })} />}</Field>}
          <Field label="Ends" hint="Empty runs until you end it.">{id => <input id={id} type="datetime-local" value={toField(rules.ends_at)} onChange={e => set({ ends_at: e.target.value ? new Date(e.target.value).toISOString() : null })} />}</Field>
        </div>
        {isLive && <div className="hub-fields is-two">
          <Field label="Accounts">{id => <select id={id} value={rules.account} onChange={e => set({ account: e.target.value as CompetitionRules['account'] })}><option value="any">Any</option><option value="real">{ACCOUNTS.real}</option><option value="demo">{ACCOUNTS.demo}</option></select>}</Field>
          {rules.scoring !== 'money' && <div className="self-end"><Check label="Only trades from a connected broker" hint="Harder to cheat than trades typed in." isOn={rules.broker_only} onChange={broker_only => set({ broker_only })} /></div>}
        </div>}
        <Check label="Traders can join after the start" isOn={rules.can_join_late} onChange={can_join_late => set({ can_join_late })} />
        <Field label="More about it">{id => <textarea id={id} rows={2} maxLength={1000} value={rules.about} onChange={e => set({ about: e.target.value })} />}</Field>
        <Problem text={task.problem} />
        <footer><button type="submit" className="hub-button is-main" disabled={task.isBusy}>{competition ? 'Save' : <><Trophy className="w-4 h-4" />Start it</>}</button></footer>
      </form>
    </Dialog>
  );
};

export const CompetitionsPage: React.FC = () => {
  const { back, go } = useHub();
  const [isNew, setIsNew] = useState(false);
  return (
    <Page title="Competitions" note="Trade against each other, live or in backtests" onBack={back} actions={<button type="button" className="hub-button is-main" onClick={() => setIsNew(true)}><Plus className="w-4 h-4" /><span>Start a competition</span></button>}>
      <CompetitionList />
      {isNew && <CompetitionForm onClose={() => setIsNew(false)} onSaved={id => go({ page: 'competition', id })} />}
    </Page>
  );
};

const Lane: React.FC<{ value: number; floating: number; from: number; to: number }> = ({ value, floating, from, to }) => {
  const x = (v: number) => ((v - from) / (to - from)) * 100;
  const bar = (a: number, b: number, isOpen: boolean) => <i className={isOpen ? 'is-open' : ''} style={{ left: `${Math.min(x(a), x(b))}%`, width: `${Math.abs(x(b) - x(a))}%`, background: b >= a ? 'var(--win-color)' : 'var(--loss-color)' }} />;
  return <div className="hub-track" aria-hidden="true">{value !== 0 && bar(0, value, false)}{floating !== 0 && bar(value, value + floating, true)}<b style={{ left: `${x(0)}%` }} /></div>;
};

const Trades: React.FC<{ competition: Competition; board: BoardTrade[]; prices: Map<string, number>; now: number }> = ({ competition, board, prices, now }) => {
  const { blocked, go } = useHub();
  const rows = board.filter(t => !blocked.has(t.user_id)).slice(0, 200);
  const person = usePeople(rows.map(t => t.user_id));
  if (rows.length === 0) return <Empty title="No trades yet" text={competition.kind === 'live' ? 'Trades show here the moment someone opens one.' : 'Backtested trades show here as they are logged.'} />;
  const isLive = competition.kind === 'live';
  const price = (v: number | null) => (v === null ? '' : v.toLocaleString('en-US', { maximumFractionDigits: 8 }));
  return (
    <div className="hub-sideways"><table className="hub-table">
      <thead><tr><th className="is-text">Trader</th><th className="is-text">Trade</th>{isLive && <><th className="is-extra">Entry</th><th className="is-extra">Stop</th><th className="is-extra">Exit</th></>}<th>Result</th><th className="is-text">Status</th></tr></thead>
      <tbody>{rows.map(t => {
        const r = t.is_open ? floatingR(t, prices.get(t.pair)) : t.r;
        const left = t.is_open ? timeLeft(competition, t.opened_at, now) : null;
        return (
          <tr key={`${t.user_id} ${t.trade_id}`} style={{ opacity: t.counts ? 1 : 0.6 }}>
            <td className="is-text"><button type="button" className="hub-person" onClick={() => go({ page: 'person', id: t.user_id })}><span>{person(t.user_id).name}</span></button></td>
            <td className="is-text">{t.pair || 'Backtest'} {t.direction && <span className={t.direction === 'long' ? 'is-up' : 'is-down'}>{t.direction}</span>}{isLive && <small className="hub-quiet block">{clock(t.opened_at)}{t.source === 'broker' && `, ${t.account ?? ''} broker`}</small>}</td>
            {isLive && <><td className="is-extra">{price(t.entry)}</td><td className="is-extra">{price(t.stop)}</td><td className="is-extra">{price(t.exit)}</td></>}
            <td className={r === null ? '' : toneOf(r)}>{r === null ? 'Unknown' : signed(r)}{t.money !== null && <small className="hub-quiet block">{signed(t.money, '')} {t.currency}</small>}</td>
            <td className="is-text">{t.why ?? (t.is_open ? left === null ? 'Open' : left > 0 ? `${shortTime(left)} left` : 'Over time' : 'Counts')}</td>
          </tr>
        );
      })}</tbody>
    </table></div>
  );
};

type Tab = 'standings' | 'trades' | 'rules' | 'chat';

export const CompetitionPage: React.FC<{ id: string; onJoined: () => void }> = ({ id, onJoined }) => {
  const { me, home, systems, back, go, report, onAddSystem, onOpenSystem, refresh } = useHub();
  const now = useClock();
  const [tab, setTab] = useState<Tab>('standings');
  const [dialog, setDialog] = useState<'rules' | 'end' | 'delete' | 'leave' | 'join' | 'live' | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [showMoney, setShowMoney] = useState(false);
  const task = useTask();
  const isWide = useMediaQuery('(min-width: 1280px)');
  const onAir = useOnAir();
  const info = useLoad(`competition ${id}`, async () => {
    const [[competition], [room]] = await Promise.all([
      read<Competition[]>(hub().from('hub_competitions').select('*').eq('id', id)),
      read<{ id: string }[]>(hub().from('hub_rooms').select('id').eq('competition_id', id)),
    ]);
    return { competition, roomId: room?.id };
  });
  const results = useLoad(`board ${id}`, async () => {
    const [entries, board] = await Promise.all([read<Entry[]>(hub().from('hub_entries').select('*').eq('competition_id', id).limit(1000)), call<BoardTrade[]>('board', { competition: id })]);
    return { entries, board };
  });
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hear = (name: string) => {
    if (name === 'rules') info.reload();
    if (name !== 'trades' && name !== 'rules') return;
    clearTimeout(soon.current);
    soon.current = setTimeout(results.reload, 400); // several trades often come together
  };
  useEffect(() => () => clearTimeout(soon.current), []);
  const here = useTopic(info.data?.roomId ? `room:${info.data.roomId}` : null, me.id, { event: hear, ready: results.reload });
  const competition = info.data?.competition;
  const board = results.data?.board ?? [];
  const entries = results.data?.entries ?? [];
  const phase = competition ? phaseOf(competition, now) : 'over';
  // The end changes what counts
  useEffect(() => { if (competition) results.reload(); }, [phase]);
  const prices = usePrices(competition?.kind === 'live' && phase !== 'soon' ? board.filter(t => t.is_open).map(t => t.pair) : []);
  const rows = useMemo(() => (competition ? standings(competition, entries, board, prices) : []), [competition, entries, board, prices]);
  const person = usePeople([competition?.host_id, ...rows.map(r => r.userId)]);

  if (!competition || !info.data) return <Page title="Competition" onBack={back}>{info.data ? <Empty title="This competition is gone" text="The host deleted it, or you have no access to it anymore." /> : <Loading problem={info.problem} onRetry={info.reload} />}</Page>;
  const roomId = info.data.roomId!;
  const role = home.communities.find(c => c.id === competition.community_id)?.role;
  const runs = competition.host_id === me.id || role === 'owner' || role === 'admin' || me.is_staff;
  const isMember = !competition.community_id || !!role;
  const entry = entries.find(e => e.user_id === me.id);
  const isIn = !!entry && !entry.has_left && !entry.is_removed;
  const unit = competition.scoring === 'money' ? '$' : 'R';
  const isLive = competition.kind === 'live';
  const ends = rows.flatMap(r => [r.score, unit === 'R' ? r.score + r.floating : r.score, 0]);
  const [low, high] = [Math.min(-0.5, ...ends), Math.max(1, ...ends)];
  const [label, time] = untilWhat(competition, now);
  const ownEnd = entry && competition.minutes_per_person ? Date.parse(entry.joined_at) + competition.minutes_per_person * 60_000 - now : null;
  const isTimeUp = ownEnd !== null && ownEnd <= 0;

  const openTest = () => {
    const systemId = contestSystemId(id);
    if (!systems.some(s => s.id === systemId)) {
      const made: TradingSystem = { id: systemId, name: `${competition.name} (competition)`, description: competition.about, notes: '', images: [], backtests: [], createdAt: new Date().toISOString() };
      onAddSystem(made);
    }
    onOpenSystem(systemId, 'backtesting');
  };
  const join = (show_money: boolean) => task.run(async () => { await call('join_competition', { competition: id, show_money }); results.reload(); onJoined(); });

  const chat = <Chat
    key={roomId} roomId={roomId} canModerate={runs} onEvent={hear} welcome="Say hello to the others, or cheer someone on."
    closed={!isMember ? <>Join the community to write here. <button type="button" className="hub-link" onClick={() => go({ page: 'community', id: competition.community_id! })}>Open it</button></> : entry?.is_removed ? 'The host removed you from this competition.' : undefined}
  />;
  const tabs: (readonly [Tab, string])[] = [['standings', 'Standings'], ['trades', 'Trades'], ['rules', 'Rules'], ...(isWide ? [] : [['chat', 'Chat'] as const])];
  const shown = isWide && tab === 'chat' ? 'standings' : tab;

  return (
    <Page
      isFlush onBack={back} title={<><span className="truncate">{competition.name}</span><Status competition={competition} now={now} /></>}
      note={<>Hosted by {person(competition.host_id).name}, {plural(rows.length, 'trader')}</>}
      actions={runs && phase !== 'over' && <><button type="button" className="hub-button" onClick={() => setDialog('rules')}><Settings2 className="w-4 h-4" /><span>Rules</span></button><button type="button" className="hub-button is-danger" onClick={() => setDialog('end')}>End it</button></>}
    >
      <div className={`hub-contest ${isWide ? 'has-chat' : ''}`}>
        <div className="flex flex-col min-h-0 min-w-0">
          {shown === 'chat' && <div className="px-4 pt-3 pb-1"><Choice label="Competition" value={shown} onChange={setTab} options={tabs} /></div>}
          {shown === 'chat' ? chat : (
            <div className="hub-body">
              <div className="hub-bar">
                <div><p className="hub-quiet">{label}</p><p className="hub-clock">{time}</p></div>
                {isIn && ownEnd !== null && phase === 'running' && <div><p className="hub-quiet">Your time</p><p className="hub-clock">{isTimeUp ? 'Up' : shortTime(ownEnd)}</p></div>}
                <div className="hub-tools">
                  {phase !== 'over' && !isIn && !entry?.is_removed && (isMember
                    ? <button type="button" className="hub-button is-main" disabled={task.isBusy} onClick={() => (isLive ? setDialog('join') : join(false))}>{entry ? 'Come back' : 'Join'}</button>
                    : <button type="button" className="hub-button is-main" onClick={() => go({ page: 'community', id: competition.community_id! })}>Open the community to join</button>)}
                  {phase === 'running' && isIn && !isTimeUp && <button type="button" className="hub-button is-main" onClick={() => (isLive ? onOpenSystem('', 'live') : openTest())}>{isLive ? 'Place a trade' : 'Log my backtests'}</button>}
                  {phase === 'running' && isIn && (onAir?.competitionId === id ? <button type="button" className="hub-button is-danger" onClick={goOffAir}>Stop sharing</button> : <button type="button" className="hub-button" onClick={() => setDialog('live')}><MonitorUp className="w-4 h-4" />Go live</button>)}
                </div>
              </div>
              <Problem text={task.problem} />
              <Screens competition={competition} here={here} allowed={new Set(entries.filter(e => !e.is_removed && !e.has_left).map(e => e.user_id))} />
              <Choice label="Competition" value={shown} onChange={setTab} options={tabs} />
              {!results.data ? <Loading problem={results.problem} onRetry={results.reload} /> : shown === 'trades' ? <Trades competition={competition} board={board} prices={prices} now={now} /> : shown === 'rules' ? <>
                {competition.about && <p className="hub-text">{competition.about}</p>}
                <Chips rules={competition} />
                <ul className="hub-rules">
                  {isLive ? <>
                    <li>A trade counts when it is opened after you join. Log it while it is open: one that is typed in later does not count.</li>
                    <li>A trade needs a stop, so its result can be measured in R. What you opened it with cannot be changed afterwards.</li>
                    <li>A trade that is still open at the end counts once it closes.</li>
                  </> : <li>Log your trades in the system that this competition adds to your Backtesting page. What you log counts, also if you delete it later.</li>}
                  {competition.minutes_per_trade && <li>A trade that stays open longer than {spoken(competition.minutes_per_trade)} can only lose: a win counts for nothing.</li>}
                  {!competition.broker_only && <li>Traders log these trades themselves, so agree that everyone plays fair.</li>}
                </ul>
                <div className="hub-tools">
                  {isIn && <button type="button" className="hub-button" onClick={() => setDialog('leave')}>Leave</button>}
                  {!runs && <button type="button" className="hub-button" onClick={() => report({ kind: 'competition', id, name: competition.name })}><Flag className="w-4 h-4" />Report</button>}
                  {runs && <button type="button" className="hub-button is-danger" onClick={() => setDialog('delete')}>Delete the competition</button>}
                </div>
              </> : rows.length === 0 ? <Empty title="Nobody has joined yet" text="Be the first, and tell the others in a chat." /> : (
                <div className="hub-race">{rows.map(r => {
                  const next = r.open.map(t => timeLeft(competition, t.opened_at, now)).filter((x): x is number => x !== null).sort((a, b) => a - b)[0];
                  return (
                    <div key={r.userId} className={`hub-lane ${r.userId === me.id ? 'is-me' : ''} ${r.hasLeft ? 'is-gone' : ''}`}>
                      <span className="hub-place">{r.trades > 0 ? r.place : ''}</span>
                      <button type="button" className="hub-person" onClick={() => go({ page: 'person', id: r.userId })}><Badge name={person(r.userId).name} hue={person(r.userId).hue} size={32} isHere={here.has(r.userId)} /><span>{person(r.userId).name}<small>{r.hasLeft ? 'Left' : r.trades === 0 ? 'No trade yet' : `${plural(r.trades, 'trade')}, ${Math.round((r.won / r.trades) * 100)}% won`}</small></span></button>
                      <Lane value={r.score} floating={unit === 'R' ? r.floating : 0} from={low} to={high} />
                      <div className="flex items-center gap-1">
                        <span className="hub-score"><strong className={toneOf(r.score)}>{signed(r.score, unit)}</strong>{r.open.length > 0 && <small className="hub-quiet">{r.open.length} open {signed(r.floating)}{next !== undefined && <><br /><Timer className="inline w-3 h-3" /> {next > 0 ? shortTime(next) : 'Over time'}</>}</small>}</span>
                        {runs && (r.userId !== me.id ? <button type="button" className="hub-icon" aria-label={`Remove ${person(r.userId).name}`} title="Remove from the competition" onClick={() => setRemoving(r.userId)}><UserMinus className="w-3.5 h-3.5" /></button> : <span className="w-9" />)}
                      </div>
                    </div>
                  );
                })}</div>
              )}
            </div>
          )}
        </div>
        {isWide && chat}
      </div>
      {dialog === 'rules' && <CompetitionForm competition={competition} onClose={() => setDialog(null)} onSaved={() => { info.reload(); results.reload(); }} />}
      {dialog === 'end' && <Confirm title="End the competition now?" text="New trades no longer count. Trades that are open now still count once they close. This cannot be undone." action="End it" onClose={() => setDialog(null)} onConfirm={async () => { await call('end_competition', { competition: id }); info.reload(); }} />}
      {dialog === 'delete' && <Confirm title="Delete the competition?" text="Its standings, trades and chat are deleted for everyone. This cannot be undone." action="Delete it" onClose={() => setDialog(null)} onConfirm={async () => { await call('delete_competition', { competition: id }); await refresh(); back(); }} />}
      {dialog === 'leave' && <Confirm title="Leave the competition?" text="New trades no longer count. The ones you made stay, also if you come back." action="Leave" onClose={() => setDialog(null)} onConfirm={async () => { await call('leave_competition', { competition: id }); if (onAir?.competitionId === id) goOffAir(); results.reload(); onJoined(); }} />}
      {removing && <Confirm title={`Remove ${person(removing).name}?`} text="Their trades no longer count, and they cannot join this competition again." action="Remove" onClose={() => setRemoving(null)} onConfirm={async () => { await call('remove_entry', { competition: id, person: removing }); results.reload(); }} />}
      {dialog === 'live' && <ShareScreen competition={competition} roomId={roomId} onClose={() => setDialog(null)} />}
      {dialog === 'join' && <Dialog title={`Join ${competition.name}`} onClose={() => setDialog(null)}>
        <p className="hub-text">Every live trade you open from now on is shown to the others while the competition runs: its market, prices and result.</p>
        {competition.scoring === 'money' ? <p className="hub-text">This one is ranked by money, so they also see what each trade made in dollars.</p> : <Check label="Also show what each trade made in money" hint="Only for trades from a connected broker." isOn={showMoney} onChange={setShowMoney} />}
        <Problem text={task.problem} />
        <footer><button type="button" className="hub-button is-main" disabled={task.isBusy} onClick={async () => { if (await join(showMoney || competition.scoring === 'money')) setDialog(null); }}>Join</button></footer>
      </Dialog>}
    </Page>
  );
};
