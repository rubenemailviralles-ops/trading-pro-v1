import React, { useState } from 'react';
import { Check as CheckIcon, Copy, Flag, Share2, Trash2 } from 'lucide-react';
import { withoutSamples } from '../welcome';
import { call, hub, read } from './api';
import { useHub } from './context';
import { Choice, Confirm, Curve, Dialog, Empty, Field, Loading, Page, plural, Problem, signed, toneOf, useLoad, useTask } from './parts';
import { usePeople } from './people';
import { PersonStats, SharedSystem } from './types';

const byBest = (a: PersonStats, b: PersonStats) => b.total_r - a.total_r;

/** One shared system: what it is, its rules, and how those who took it did with it. */
const SystemDialog: React.FC<{ system: SharedSystem; onClose: () => void; onRemoved?: () => void }> = ({ system, onClose, onRemoved }) => {
  const { me, home, systems, go, report, takeSystem, onOpenSystem } = useHub();
  const mine = systems.find(s => s.sharedId === system.id);
  const [kind, setKind] = useState<'test' | 'live'>('test');
  const [isRemoving, setIsRemoving] = useState(false);
  const results = useLoad(system.id, () => read<PersonStats[]>(hub().from('hub_stats').select('*').eq('system_id', system.id).limit(200)));
  const rows = (results.data ?? []).filter(r => r.kind === kind).sort(byBest);
  const person = usePeople([system.author_id, ...rows.map(r => r.user_id)]);
  const task = useTask();
  const role = home.communities.find(c => c.id === system.community_id)?.role;
  const canRemove = system.author_id === me.id || me.is_staff || role === 'owner' || role === 'admin';
  if (isRemoving) return <Confirm title="Stop sharing this system?" text="It goes from the hub with everyone's results on it. Traders who took it keep their own copy." action="Stop sharing" onClose={() => setIsRemoving(false)} onConfirm={async () => { await call('remove_system', { system: system.id }); onRemoved?.(); onClose(); }} />;
  return (
    <Dialog title={system.name} onClose={onClose} isWide>
      <p className="hub-quiet">Shared by <button type="button" className="hub-link" onClick={() => { onClose(); go({ page: 'person', id: system.author_id }); }}>{person(system.author_id).name}</button>. Taken by {plural(system.copies, 'trader')}.</p>
      {system.description && <p className="hub-text">{system.description}</p>}
      {system.rules.length > 0 && <div><h3 className="font-semibold mb-1.5">Rules</h3><ul className="hub-rules">{system.rules.map((rule, i) => <li key={i}>{rule}</li>)}</ul></div>}
      <div className="hub-tools justify-between"><h3 className="font-semibold">Results of traders</h3><Choice label="Results" value={kind} onChange={setKind} options={[['test', 'Backtests'], ['live', 'Live']]} /></div>
      {results.data ? rows.length === 0 ? <p className="hub-quiet">Nobody shows {kind === 'test' ? 'backtests' : 'live results'} of it yet. Your own appear here once you take the system, trade it and show your stats.</p> : (
        <div className="hub-sideways"><table className="hub-table"><thead><tr><th className="is-text">Trader</th><th>Trades</th><th>Win rate</th><th>Average</th><th>Total</th></tr></thead><tbody>
          {rows.map(r => <tr key={r.user_id} className={r.user_id === me.id ? 'is-me' : ''}><td className="is-text">{person(r.user_id).name}</td><td>{r.trades}</td><td>{r.win_rate.toFixed(0)}%</td><td>{signed(r.avg_r)}</td><td className={toneOf(r.total_r)}>{signed(r.total_r)}</td></tr>)}
        </tbody></table></div>
      ) : <Loading problem={results.problem} onRetry={results.reload} />}
      <Problem text={task.problem} />
      <footer>
        {system.author_id !== me.id && <button type="button" className="hub-button" onClick={() => { onClose(); report({ kind: 'system', id: system.id, name: system.name }); }}><Flag className="w-4 h-4" />Report</button>}
        {canRemove && <button type="button" className="hub-button is-danger" onClick={() => setIsRemoving(true)}><Trash2 className="w-4 h-4" />Stop sharing</button>}
        {mine ? <>
          <button type="button" className="hub-button" onClick={() => onOpenSystem(mine.id, 'live')}>Trade it live</button>
          <button type="button" className="hub-button is-main" onClick={() => onOpenSystem(mine.id, 'backtesting')}>Test it</button>
        </> : <button type="button" className="hub-button is-main" disabled={task.isBusy} onClick={() => task.run(() => takeSystem(system))}><Copy className="w-4 h-4" />Add to my systems</button>}
      </footer>
    </Dialog>
  );
};

export const SystemCard: React.FC<{ system: SharedSystem; best?: PersonStats; onRemoved?: () => void }> = ({ system, best, onRemoved }) => {
  const { systems } = useHub();
  const [isOpen, setIsOpen] = useState(false);
  const person = usePeople([system.author_id]);
  return (
    <article className="hub-card">
      <h4>{system.name}</h4>
      <p>{system.description || (system.rules.length > 0 ? system.rules.join('. ') : 'No description.')}</p>
      {best && <div><Curve points={best.curve} label={`Results of ${person(system.author_id).name}`} /><p className="hub-quiet mt-1"><span className={toneOf(best.total_r)}>{signed(best.total_r)}</span> in {plural(best.trades, best.kind === 'test' ? 'backtest' : 'live trade')}, {best.win_rate.toFixed(0)}% won</p></div>}
      <footer>
        <span className="truncate">{person(system.author_id).name} · {plural(system.rules.length, 'rule')}</span>
        <button type="button" className="hub-button" onClick={() => setIsOpen(true)}>{systems.some(s => s.sharedId === system.id) ? <><CheckIcon className="w-4 h-4" />Yours</> : 'Open'}</button>
      </footer>
      {isOpen && <SystemDialog system={system} onClose={() => setIsOpen(false)} onRemoved={onRemoved} />}
    </article>
  );
};

/** Shares one of the trader's own systems: its name, description and rules. Notes, pictures and trades stay private. */
export const ShareSystem: React.FC<{ communityId?: string; onClose: () => void; onShared: () => void }> = ({ communityId, onClose, onShared }) => {
  const { systems, liveTrades, home, onUpdateSystem } = useHub();
  const own = withoutSamples(systems, liveTrades).filter(s => !s.sharedId && !s.id.startsWith('competition-'));
  const [id, setId] = useState(own[0]?.id ?? '');
  const [place, setPlace] = useState(communityId ?? '');
  const system = own.find(s => s.id === id);
  const [edited, setEdited] = useState<{ id: string; text: string }>();
  const description = edited && edited.id === id ? edited.text : system?.description ?? '';
  const task = useTask();
  if (!system) return <Dialog title="Share a system" onClose={onClose}><p className="hub-text">You have no system of your own that is not in the hub yet. Make one on the Backtesting page first.</p></Dialog>;
  return (
    <Dialog title="Share a system" onClose={onClose}>
      <form onSubmit={async e => {
        e.preventDefault();
        if (await task.run(async () => {
          const shared = await call<string>('share_system', { community: place || null, name: system.name.slice(0, 80), description, rules: system.rules ?? [] });
          onUpdateSystem(system.id, { sharedId: shared });
        })) { onShared(); onClose(); }
      }}>
        <Field label="System">{f => <select id={f} value={id} onChange={e => setId(e.target.value)}>{own.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Field>
        <Field label="What should others know?">{f => <textarea id={f} rows={5} maxLength={4000} value={description} onChange={e => setEdited({ id, text: e.target.value })} />}</Field>
        <Field label="Who can see it">{f => <select id={f} value={place} onChange={e => setPlace(e.target.value)}><option value="">Everyone in the hub</option>{home.communities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}</Field>
        <p className="hub-quiet">The name, this text and {plural(system.rules?.length ?? 0, 'rule')} are shared. Your notes, pictures and trades are not. Its results show only if you show your stats.</p>
        <Problem text={task.problem} />
        <footer><button type="submit" className="hub-button is-main" disabled={task.isBusy}><Share2 className="w-4 h-4" />Share</button></footer>
      </form>
    </Dialog>
  );
};

export const SystemGrid: React.FC<{ communityId?: string; search?: string; key?: React.Key; version?: number }> = ({ communityId, search = '', version = 0 }) => {
  const { data, problem, reload } = useLoad(`${communityId ?? ''} ${version}`, async () => {
    let query = hub().from('hub_systems').select('*').order('copies', { ascending: false }).order('created_at', { ascending: false }).limit(100);
    if (communityId) query = query.eq('community_id', communityId);
    const systems = await read<SharedSystem[]>(query);
    const stats = systems.length ? await read<PersonStats[]>(hub().from('hub_stats').select('*').in('system_id', systems.map(s => s.id)).limit(1000)) : [];
    return { systems, stats };
  });
  if (!data) return <Loading problem={problem} onRetry={reload} />;
  const wanted = search.trim().toLowerCase();
  const shown = data.systems.filter(s => `${s.name} ${s.description}`.toLowerCase().includes(wanted));
  if (shown.length === 0) return <Empty title={wanted ? 'No system found' : 'No systems yet'} text={wanted ? 'Try another word.' : 'Share one of yours, so others can test it and trade it live.'} />;
  return <div className="hub-cards">{shown.map(s => {
    // The author's own record stands for the system. Live says more than a backtest.
    const own = data.stats.filter(r => r.system_id === s.id && r.user_id === s.author_id);
    return <React.Fragment key={s.id}><SystemCard system={s} best={own.find(r => r.kind === 'live') ?? own[0]} onRemoved={reload} /></React.Fragment>;
  })}</div>;
};

export const SystemsPage: React.FC = () => {
  const { back } = useHub();
  const [isSharing, setIsSharing] = useState(false);
  const [search, setSearch] = useState('');
  const [version, setVersion] = useState(0);
  return (
    <Page title="Shared systems" note="Take one, test it, then trade it live" onBack={back} actions={<button type="button" className="hub-button is-main" onClick={() => setIsSharing(true)}><Share2 className="w-4 h-4" /><span>Share a system</span></button>}>
      <div className="hub-tools"><input type="search" placeholder="Search systems" aria-label="Search systems" value={search} onChange={e => setSearch(e.target.value)} /></div>
      <SystemGrid search={search} version={version} />
      {isSharing && <ShareSystem onClose={() => setIsSharing(false)} onShared={() => setVersion(v => v + 1)} />}
    </Page>
  );
};
