import React, { useEffect, useState } from 'react';
import { Ban, Flag, MessageCircle, Settings2, ShieldCheck } from 'lucide-react';
import { call, deletePictures, hub, read } from './api';
import { useHub } from './context';
import { Badge, Check, Choice, Confirm, Curve, Dialog, Empty, Field, HuePicker, HUES, Loading, Page, plural, Problem, signed, StaffMark, toneOf, useLoad, useTask } from './parts';
import { usePeople } from './people';
import { readShow, saveShow, statsToShow } from './stats';
import { Kind, Me, PersonStats, Report, Stats } from './types';

const RULES = [
  'You are 18 or older.',
  'Be respectful. No insults, threats or hate.',
  'No selling, no asking for money or passwords, and no "account managers".',
  'Show your real results, and share only what is yours to share.',
  'Nothing here is financial advice. Decide your own trades.',
];

/** Makes the trader profile, and later changes it. */
export const ProfileForm: React.FC<{ me: Me | null; onSaved: () => void }> = ({ me, onSaved }) => {
  const [form, setForm] = useState({ handle: me?.handle ?? '', name: me?.name ?? '', bio: me?.bio ?? '', hue: me?.hue ?? HUES[Math.floor(Math.random() * HUES.length)], open_to_messages: me?.open_to_messages ?? true });
  const [show, setShow] = useState(readShow);
  const [accepts, setAccepts] = useState(false);
  const task = useTask();
  const set = (change: Partial<typeof form>) => setForm(old => ({ ...old, ...change }));
  return (
    <form className="space-y-4" onSubmit={async e => {
      e.preventDefault();
      if (!await task.run(() => call('save_profile', { ...form, accepts_rules: accepts }))) return;
      saveShow(show);
      onSaved();
    }}>
      <div className="flex items-center gap-4"><Badge name={form.name || '?'} hue={form.hue} size={56} /><HuePicker value={form.hue} onChange={hue => set({ hue })} /></div>
      <div className="hub-fields is-two">
        <Field label="Name">{id => <input id={id} required maxLength={40} autoComplete="off" value={form.name} onChange={e => set({ name: e.target.value })} />}</Field>
        <Field label="Username">{id => <input id={id} required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]+" title="Letters, numbers and underscores" autoComplete="off" autoCapitalize="none" value={form.handle} onChange={e => set({ handle: e.target.value })} />}</Field>
      </div>
      <Field label="About you" hint="Everyone in the hub can read this. Your email is never shown.">{id => <textarea id={id} rows={2} maxLength={300} value={form.bio} onChange={e => set({ bio: e.target.value })} />}</Field>
      <Check label="Show my live stats" hint="Win rate, R and your curve. Never single trades or money." isOn={show.live} onChange={live => setShow({ ...show, live })} />
      <Check label="Show my backtest stats" isOn={show.test} onChange={test => setShow({ ...show, test })} />
      <Check label="Anyone can send me private messages" isOn={form.open_to_messages} onChange={open_to_messages => set({ open_to_messages })} />
      {!me && <>
        <div><h3 className="font-semibold mb-1.5">Rules of the hub</h3><ul className="hub-rules">{RULES.map(rule => <li key={rule}>{rule}</li>)}</ul></div>
        <Check label="I agree to these rules" isOn={accepts} onChange={setAccepts} />
      </>}
      <Problem text={task.problem} />
      <button type="submit" className="hub-button is-main w-full" disabled={task.isBusy || (!me && !accepts)}>{me ? 'Save' : 'Join the hub'}</button>
    </form>
  );
};

const ROWS: [string, (s: Stats) => string, (s: Stats) => number | null][] = [
  ['Trades', s => s.trades.toLocaleString('en-US'), () => null],
  ['Win rate', s => `${s.win_rate.toFixed(1)}%`, s => s.win_rate],
  ['Average trade', s => signed(s.avg_r), s => s.avg_r],
  ['Total', s => signed(s.total_r), s => s.total_r],
  ['Profit factor', s => (s.profit_factor === null ? 'No losses' : s.profit_factor.toFixed(2)), s => s.profit_factor ?? Infinity],
  ['Worst fall', s => `${s.drawdown_r.toFixed(2)}R`, s => -s.drawdown_r],
];

/** Two traders side by side. The better figure of each line is marked. */
const Comparison: React.FC<{ theirs: Stats | undefined; mine: Stats | undefined; name: string; isMe: boolean }> = ({ theirs, mine, name, isMe }) => {
  if (!theirs) return <p className="hub-quiet">{isMe ? 'You have no such trades to show, or your stats are hidden. Change that under Edit profile.' : `${name} does not show these stats.`}</p>;
  if (isMe) return <><Curve points={theirs.curve} height={80} label="Your running total in R" /><dl className="hub-figures mt-4">{ROWS.map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text(theirs)}</dd></div>)}</dl></>;
  return (
    <>
      <Curve points={mine?.curve ?? []} others={theirs.curve} height={80} label={`Running totals of you and ${name}`} />
      <div className="hub-sideways"><table className="hub-table">
        <thead><tr><th className="is-text">Result</th><th>{name}</th><th style={{ color: 'var(--accent-ink)' }}>You</th></tr></thead>
        <tbody>{ROWS.map(([label, text, rank]) => {
          const [a, b] = [rank(theirs), mine ? rank(mine) : null];
          return <tr key={label}><td className="is-text">{label}</td><td style={{ fontWeight: a !== null && b !== null && a > b ? 700 : 400 }}>{text(theirs)}</td><td style={{ fontWeight: a !== null && b !== null && b > a ? 700 : 400 }}>{mine ? text(mine) : 'No trades'}</td></tr>;
        })}</tbody>
      </table></div>
    </>
  );
};

export const PersonPage: React.FC<{ id: string }> = ({ id }) => {
  const { me, home, blocked, systems, liveTrades, refresh, go, back, report } = useHub();
  const isMe = id === me.id;
  const [kind, setKind] = useState<Kind>('live');
  const [dialog, setDialog] = useState<'edit' | 'leave' | null>(null);
  const task = useTask();
  const { data, problem, reload } = useLoad(id, async () => {
    const [people, stats] = await Promise.all([
      read<Me[]>(hub().from('hub_profiles').select('*').eq('id', id)),
      read<PersonStats[]>(hub().from('hub_stats').select('*').eq('user_id', id).is('system_id', null)),
    ]);
    return { person: people[0], stats };
  });
  if (!data) return <Page title="Trader" onBack={back}><Loading problem={problem} onRetry={reload} /></Page>;
  if (!data.person) return <Page title="Trader" onBack={back}><Empty title="This trader left the hub" text="Their messages and systems went with them." /></Page>;
  const { person } = data;
  // One's own side is worked out here, so comparing needs no sharing
  const mine = statsToShow(systems, liveTrades, { live: true, test: true }).find(s => s.kind === kind && s.system_id === null);
  const isBlocked = blocked.has(id);
  return (
    <Page title={isMe ? 'Your profile' : 'Trader'} onBack={back} actions={isMe
      ? <button type="button" className="hub-button" onClick={() => setDialog('edit')}><Settings2 className="w-4 h-4" />Edit profile</button>
      : !isBlocked && <button type="button" className="hub-button is-main" disabled={task.isBusy} onClick={() => task.run(async () => { const room = await call<string>('open_chat', { person: id }); await refresh(); go({ page: 'room', id: room }); })}><MessageCircle className="w-4 h-4" />Message</button>}>
      <div className="flex items-center gap-4">
        <Badge name={person.name} hue={person.hue} size={64} />
        <div className="min-w-0"><p className="text-lg font-semibold flex items-center gap-2">{person.name}<StaffMark person={person} /></p><p className="hub-quiet">@{person.handle} · since {new Date(person.created_at).toLocaleDateString([], { month: 'long', year: 'numeric' })}</p></div>
      </div>
      {person.bio && <p className="hub-text">{person.bio}</p>}
      <Problem text={task.problem} />
      <div className="hub-tools justify-between"><h3>{isMe ? 'What others see' : 'Compared with you'}</h3><Choice label="Stats" value={kind} onChange={setKind} options={[['live', 'Live trades'], ['test', 'Backtests']]} /></div>
      <Comparison theirs={data.stats.find(s => s.kind === kind)} mine={mine} name={person.name} isMe={isMe} />
      {data.stats.length > 0 && <p className="hub-quiet">Traders log their own trades, so the hub cannot prove these results.</p>}
      <div className="hub-tools pt-2">
        {isMe ? <button type="button" className="hub-button is-danger" onClick={() => setDialog('leave')}>Delete my hub profile</button> : <>
          <button type="button" className="hub-button" disabled={task.isBusy} onClick={() => task.run(async () => { await call('block', { person: id, is_on: !isBlocked }); await refresh(); })}><Ban className="w-4 h-4" />{isBlocked ? 'Unblock' : 'Block'}</button>
          <button type="button" className="hub-button" onClick={() => report({ kind: 'person', id, name: person.name })}><Flag className="w-4 h-4" />Report</button>
        </>}
      </div>
      {dialog === 'edit' && <Dialog title="Edit profile" onClose={() => setDialog(null)}><ProfileForm me={me} onSaved={() => { setDialog(null); void refresh(); setTimeout(reload, 1500); }} /></Dialog>}
      {dialog === 'leave' && <Confirm title="Delete your hub profile?" text={`Your messages, pictures, shared systems, stats and competition results are deleted for everyone. ${home.communities.some(c => c.role === 'owner') ? 'Communities you own go to an admin or the oldest member. ' : ''}Your trades and systems in this app stay. This cannot be undone.`} action="Delete it" onClose={() => setDialog(null)} onConfirm={async () => { await deletePictures(me.id); await call('delete_profile'); saveShow({ live: false, test: false }); await refresh(); }} />}
    </Page>
  );
};

const LEAST_TRADES = 10;
const ORDER = { total_r: 'Total R', avg_r: 'Average trade', win_rate: 'Win rate' } as const;

export const RankingPage: React.FC = () => {
  const { me, go, back, blocked } = useHub();
  const [kind, setKind] = useState<Kind>('live');
  const [order, setOrder] = useState<keyof typeof ORDER>('total_r');
  const { data, problem, reload } = useLoad(`${kind} ${order}`, () => read<PersonStats[]>(hub().from('hub_stats').select('*').eq('kind', kind).is('system_id', null).gte('trades', LEAST_TRADES).order(order, { ascending: false }).limit(100)));
  const rows = (data ?? []).filter(r => !blocked.has(r.user_id));
  const person = usePeople(rows.map(r => r.user_id));
  return (
    <Page title="Leaderboard" note={`Traders who show their stats, from ${LEAST_TRADES} trades on`} onBack={back}>
      <div className="hub-tools">
        <Choice label="Trades" value={kind} onChange={setKind} options={[['live', 'Live trades'], ['test', 'Backtests']]} />
        <select aria-label="Order by" className="w-auto!" value={order} onChange={e => setOrder(e.target.value as keyof typeof ORDER)}>{Object.entries(ORDER).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </div>
      {!data ? <Loading problem={problem} onRetry={reload} /> : rows.length === 0 ? <Empty title="Nobody is on the board yet" text="Show your stats in your profile to be the first."><button type="button" className="hub-button is-main" onClick={() => go({ page: 'person', id: me.id })}>Go to my profile</button></Empty> : (
        <div className="hub-sideways"><table className="hub-table">
          <thead><tr><th className="is-text">Place</th><th className="is-text">Trader</th><th>Total</th><th>Average</th><th>Win rate</th><th>Trades</th><th>Worst fall</th><th>Curve</th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={r.user_id} className={r.user_id === me.id ? 'is-me' : ''}>
              <td className="is-text">{i + 1}</td>
              <td className="is-text"><button type="button" className="hub-person" onClick={() => go({ page: 'person', id: r.user_id })}><Badge name={person(r.user_id).name} hue={person(r.user_id).hue} size={28} /><span>{person(r.user_id).name}</span></button></td>
              <td className={toneOf(r.total_r)}>{signed(r.total_r)}</td><td>{signed(r.avg_r)}</td><td>{r.win_rate.toFixed(0)}%</td><td>{r.trades}</td><td>{r.drawdown_r.toFixed(1)}R</td><td><Curve points={r.curve} /></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <p className="hub-quiet">Open a trader to compare yourself with them. Traders log their own trades, so the hub cannot prove these results.</p>
    </Page>
  );
};

/** What traders reported, for staff and for those who run a community. */
export const ReportsPage: React.FC = () => {
  const { me, back, go, refresh } = useHub();
  const { data, problem, reload } = useLoad('reports', () => read<Report[]>(hub().from('hub_reports').select('*').is('resolved_at', null).order('id', { ascending: false }).limit(100)));
  const person = usePeople((data ?? []).flatMap(r => [r.person_id, r.reporter_id]));
  const [banning, setBanning] = useState<Report | null>(null);
  const task = useTask();
  const answer = async (report: Report, action: string) => { await call('resolve_report', { report: report.id, action }); reload(); await refresh(); };
  useEffect(() => { void refresh(); }, []);
  return (
    <Page title="Reports" note={data && plural(data.length, 'open report')} onBack={back}>
      <Problem text={task.problem} />
      {!data ? <Loading problem={problem} onRetry={reload} /> : data.length === 0 ? <Empty title="All clear" text="Nothing is waiting for you." /> : data.map(r => (
        <article key={r.id} className="hub-card">
          <p className="hub-quiet block!">A {r.kind}{r.person_id && <> from <button type="button" className="hub-link" onClick={() => go({ page: 'person', id: r.person_id! })}>{person(r.person_id).name}</button></>}, reported by {person(r.reporter_id).name}</p>
          <h4>{r.reason}</h4>
          {r.excerpt && <p className="hub-text">{r.excerpt}</p>}
          <div className="hub-tools">
            <button type="button" className="hub-button" disabled={task.isBusy} onClick={() => task.run(() => answer(r, 'dismiss'))}>Nothing wrong</button>
            {r.kind !== 'person' && <button type="button" className="hub-button is-danger" disabled={task.isBusy} onClick={() => task.run(() => answer(r, 'remove'))}>Remove it</button>}
            {me.is_staff && r.person_id && <button type="button" className="hub-button is-danger" onClick={() => setBanning(r)}><ShieldCheck className="w-4 h-4" />Ban the trader</button>}
          </div>
        </article>
      ))}
      {banning && <Confirm title={`Ban ${person(banning.person_id).name}?`} text="They can no longer use the hub, and all their messages are removed." action="Ban" onClose={() => setBanning(null)} onConfirm={() => answer(banning, 'ban')} />}
    </Page>
  );
};
