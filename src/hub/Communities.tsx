import React, { useState } from 'react';
import { Copy, DoorOpen, Flag, Lock, Plus, RefreshCw, Settings2, Share2, Trash2, Trophy, UserMinus } from 'lucide-react';
import { call, hub, read } from './api';
import { CompetitionForm, CompetitionList } from './Competitions';
import { useHub } from './context';
import { Badge, Check, Choice, Confirm, Dialog, Empty, Field, HuePicker, HUES, Loading, Page, plural, Problem, useLoad, useTask } from './parts';
import { usePeople } from './people';
import { ShareSystem, SystemGrid } from './Systems';
import { Community, Member, Role } from './types';

const CommunityForm: React.FC<{ community?: Community; onClose: () => void; onSaved: (id: string) => void }> = ({ community, onClose, onSaved }) => {
  const [form, setForm] = useState({ name: community?.name ?? '', about: community?.about ?? '', hue: community?.hue ?? HUES[Math.floor(Math.random() * HUES.length)], is_private: community?.is_private ?? false });
  const task = useTask();
  return (
    <Dialog title={community ? 'Community settings' : 'Create a community'} onClose={onClose}>
      <form onSubmit={async e => {
        e.preventDefault();
        let id = '';
        if (await task.run(async () => { id = await call<string>('save_community', { community: community?.id ?? null, ...form }); })) { onSaved(id); onClose(); }
      }}>
        <div className="flex items-center gap-4"><Badge name={form.name || '?'} hue={form.hue} size={52} isSquare /><HuePicker value={form.hue} onChange={hue => setForm({ ...form, hue })} /></div>
        <Field label="Name">{id => <input id={id} required minLength={3} maxLength={40} placeholder="London open scalpers" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />}</Field>
        <Field label="What is it about?">{id => <textarea id={id} rows={3} maxLength={500} value={form.about} onChange={e => setForm({ ...form, about: e.target.value })} />}</Field>
        <Check label="Private" hint="Hidden from the list. People join with an invite code." isOn={form.is_private} onChange={is_private => setForm({ ...form, is_private })} />
        <Problem text={task.problem} />
        <footer><button type="submit" className="hub-button is-main" disabled={task.isBusy}>{community ? 'Save' : 'Create'}</button></footer>
      </form>
    </Dialog>
  );
};

const JoinByCode: React.FC<{ onClose: () => void; onJoined: (id: string) => void }> = ({ onClose, onJoined }) => {
  const [code, setCode] = useState('');
  const task = useTask();
  return (
    <Dialog title="Join with a code" onClose={onClose}>
      <form onSubmit={async e => { e.preventDefault(); let id = ''; if (await task.run(async () => { id = await call<string>('join_community', { community: null, code }); })) { onJoined(id); onClose(); } }}>
        <Field label="Invite code" hint="Ask someone in the community for it.">{id => <input id={id} required maxLength={12} autoComplete="off" autoCapitalize="characters" value={code} onChange={e => setCode(e.target.value.toUpperCase())} />}</Field>
        <Problem text={task.problem} />
        <footer><button type="submit" className="hub-button is-main" disabled={task.isBusy}>Join</button></footer>
      </form>
    </Dialog>
  );
};

export const CommunitiesPage: React.FC = () => {
  const { home, go, back, refresh } = useHub();
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<'new' | 'code' | null>(null);
  const { data, problem, reload } = useLoad('communities', () => read<Community[]>(hub().from('hub_communities').select('*').order('member_count', { ascending: false }).limit(200)));
  const wanted = search.trim().toLowerCase();
  const shown = (data ?? []).filter(c => `${c.name} ${c.about}`.toLowerCase().includes(wanted));
  const opened = async (id: string) => { await refresh(); go({ page: 'community', id }); };
  return (
    <Page title="Communities" note="Find traders who trade like you" onBack={back} actions={<button type="button" className="hub-button is-main" onClick={() => setDialog('new')}><Plus className="w-4 h-4" /><span>Create a community</span></button>}>
      <div className="hub-tools"><input type="search" placeholder="Search communities" aria-label="Search communities" value={search} onChange={e => setSearch(e.target.value)} /><button type="button" className="hub-button" onClick={() => setDialog('code')}>Join with a code</button></div>
      {!data ? <Loading problem={problem} onRetry={reload} /> : shown.length === 0 ? <Empty title={wanted ? 'No community found' : 'No communities yet'} text={wanted ? 'Try another word, or create it.' : 'Create the first one and invite traders you know.'} /> : (
        <div className="hub-cards">{shown.map(c => (
          <article key={c.id} className="hub-card">
            <div className="flex items-center gap-3"><Badge name={c.name} hue={c.hue} size={44} isSquare /><div className="min-w-0"><h4>{c.name}</h4><p className="hub-quiet">{plural(c.member_count, 'member')}{c.is_private && ', private'}</p></div></div>
            <p>{c.about || 'No description yet.'}</p>
            <footer><span>{home.communities.some(own => own.id === c.id) && 'You are a member'}</span><button type="button" className="hub-button" onClick={() => go({ page: 'community', id: c.id })}>Open</button></footer>
          </article>
        ))}</div>
      )}
      {dialog === 'new' && <CommunityForm onClose={() => setDialog(null)} onSaved={opened} />}
      {dialog === 'code' && <JoinByCode onClose={() => setDialog(null)} onJoined={opened} />}
    </Page>
  );
};

const ROLES: Record<Role, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };

const Members: React.FC<{ community: Community }> = ({ community }) => {
  const { me, go, refresh } = useHub();
  const { data, problem, reload } = useLoad(`members ${community.id}`, async () => {
    const runs = community.role === 'owner' || community.role === 'admin';
    const [members, banned] = await Promise.all([
      read<Member[]>(hub().from('hub_members').select('*').eq('community_id', community.id).order('joined_at').limit(500)),
      runs ? read<{ user_id: string }[]>(hub().from('hub_community_bans').select('user_id').eq('community_id', community.id)) : [],
    ]);
    return { members, banned };
  });
  const person = usePeople([...(data?.members ?? []), ...(data?.banned ?? [])].map(m => m.user_id));
  const [asking, setAsking] = useState<{ member: Member; what: 'remove' | 'owner' } | null>(null);
  const task = useTask();
  if (!data) return <Loading problem={problem} onRetry={reload} />;
  const change = async (work: () => Promise<unknown>) => { await work(); reload(); await refresh(); };
  const order: Role[] = ['owner', 'admin', 'member'];
  return (
    <>
      <Problem text={task.problem} />
      <ul className="space-y-1">{[...data.members].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role)).map(m => {
        const { name, hue, handle } = person(m.user_id);
        const canRemove = m.user_id !== me.id && m.role !== 'owner' && (community.role === 'owner' || community.role === 'admin' && m.role === 'member');
        return (
          <li key={m.user_id} className="flex items-center gap-2 min-h-12">
            <button type="button" className="hub-person flex-1" onClick={() => go({ page: 'person', id: m.user_id })}><Badge name={name} hue={hue} /><span>{name}<small>@{handle}</small></span></button>
            {community.role === 'owner' && m.user_id !== me.id ? (
              <select aria-label={`Role of ${name}`} className="w-auto!" value={m.role} disabled={task.isBusy} onChange={e => { const role = e.target.value as Role; if (role === 'owner') setAsking({ member: m, what: 'owner' }); else void task.run(() => change(() => call('set_role', { community: community.id, person: m.user_id, role }))); }}>{order.map(r => <option key={r} value={r}>{ROLES[r]}</option>)}</select>
            ) : m.role !== 'member' && <span className="hub-tag">{ROLES[m.role]}</span>}
            {canRemove && <button type="button" className="hub-icon" aria-label={`Remove ${name}`} title="Remove" onClick={() => setAsking({ member: m, what: 'remove' })}><UserMinus className="w-4 h-4" /></button>}
          </li>
        );
      })}</ul>
      {data.banned.length > 0 && <><h3>Removed</h3><ul className="space-y-1">{data.banned.map(b => <li key={b.user_id} className="flex items-center gap-2"><span className="flex-1">{person(b.user_id).name}</span><button type="button" className="hub-button" disabled={task.isBusy} onClick={() => task.run(() => change(() => call('let_back', { community: community.id, person: b.user_id })))}>Let back in</button></li>)}</ul></>}
      {asking?.what === 'remove' && <Confirm title={`Remove ${person(asking.member.user_id).name}?`} text="They cannot join again until you let them back in. Their messages stay, unless you remove those too." action="Remove" onClose={() => setAsking(null)} onConfirm={() => change(() => call('remove_member', { community: community.id, person: asking.member.user_id }))} />}
      {asking?.what === 'owner' && <Confirm title={`Make ${person(asking.member.user_id).name} the owner?`} text="You become an admin. Only they can undo this." action="Hand it over" onClose={() => setAsking(null)} onConfirm={() => change(() => call('set_role', { community: community.id, person: asking.member.user_id, role: 'owner' }))} />}
    </>
  );
};

const Settings: React.FC<{ community: Community; onEdit: () => void }> = ({ community, onEdit }) => {
  const { home, refresh, go } = useHub();
  const rooms = home.rooms.filter(r => r.community_id === community.id);
  const [name, setName] = useState('');
  const [asking, setAsking] = useState<{ room?: string; name: string } | null>(null);
  const task = useTask();
  return (
    <>
      <div className="hub-tools"><button type="button" className="hub-button" onClick={onEdit}><Settings2 className="w-4 h-4" />Name, text and privacy</button></div>
      <h3>Rooms</h3>
      <ul>{rooms.map(r => <li key={r.id} className="flex items-center gap-2 min-h-11"><span className="flex-1">{r.name}</span>{rooms.length > 1 && <button type="button" className="hub-icon" aria-label={`Delete ${r.name}`} onClick={() => setAsking({ room: r.id, name: r.name })}><Trash2 className="w-4 h-4" /></button>}</li>)}</ul>
      <form className="hub-tools" onSubmit={async e => { e.preventDefault(); if (await task.run(async () => { await call('add_room', { community: community.id, name }); await refresh(); })) setName(''); }}>
        <input aria-label="Name of a new room" placeholder="Name of a new room" required minLength={2} maxLength={30} value={name} onChange={e => setName(e.target.value)} /><button type="submit" className="hub-button" disabled={task.isBusy}><Plus className="w-4 h-4" />Add room</button>
      </form>
      <Problem text={task.problem} />
      {community.role === 'owner' && <button type="button" className="hub-button is-danger" onClick={() => setAsking({ name: community.name })}>Delete the community</button>}
      {asking && <Confirm
        title={`Delete ${asking.name}?`} text={asking.room ? 'All its messages are deleted for everyone. This cannot be undone.' : 'Its rooms, messages, systems and competitions are deleted for everyone. This cannot be undone.'} action="Delete it" onClose={() => setAsking(null)}
        onConfirm={async () => { if (asking.room) await call('remove_room', { room: asking.room }); else { await call('delete_community', { community: community.id }); go({ page: 'communities' }); } await refresh(); }}
      />}
    </>
  );
};

const Invite: React.FC<{ community: Community; onClose: () => void }> = ({ community, onClose }) => {
  const { data, problem, reload } = useLoad(`invite ${community.id}`, async () => (await read<{ code: string }[]>(hub().from('hub_invites').select('code').eq('community_id', community.id)))[0]?.code ?? '');
  const [isCopied, setIsCopied] = useState(false);
  const task = useTask();
  return (
    <Dialog title={`Invite to ${community.name}`} onClose={onClose}>
      <p className="hub-text">In the traders hub, choose Communities, then Join with a code.</p>
      {data === undefined ? <Loading problem={problem} onRetry={reload} /> : <p className="hub-clock select-all" style={{ letterSpacing: '0.12em' }}>{data}</p>}
      <Problem text={task.problem} />
      <footer>
        {community.role !== 'member' && <button type="button" className="hub-button" disabled={task.isBusy} onClick={() => task.run(async () => { await call('new_invite', { community: community.id }); setIsCopied(false); reload(); })}><RefreshCw className="w-4 h-4" />New code</button>}
        <button type="button" className="hub-button is-main" disabled={!data} onClick={() => task.run(async () => { await navigator.clipboard.writeText(data!); setIsCopied(true); })}><Copy className="w-4 h-4" />{isCopied ? 'Copied' : 'Copy the code'}</button>
      </footer>
    </Dialog>
  );
};

type Tab = 'about' | 'competitions' | 'systems' | 'members' | 'settings';

export const CommunityPage: React.FC<{ id: string }> = ({ id }) => {
  const { home, go, back, refresh, report } = useHub();
  const own = home.communities.find(c => c.id === id);
  const other = useLoad(own ? '' : id, async () => (own ? null : (await read<Community[]>(hub().from('hub_communities').select('*').eq('id', id)))[0] ?? null));
  const community = own ?? other.data;
  const [tab, setTab] = useState<Tab>('about');
  const [dialog, setDialog] = useState<'invite' | 'edit' | 'leave' | 'system' | 'competition' | null>(null);
  const [version, setVersion] = useState(0);
  const task = useTask();
  if (!community) return <Page title="Community" onBack={back}>{other.data === undefined ? <Loading problem={other.problem} onRetry={other.reload} /> : <Empty title="This community is gone" text="It was deleted, or it is private now." />}</Page>;
  const runs = own?.role === 'owner' || own?.role === 'admin';
  const rooms = home.rooms.filter(r => r.community_id === id);
  const added = () => setVersion(v => v + 1);
  const tabs: (readonly [Tab, string])[] = [['about', 'About'], ['competitions', 'Competitions'], ['systems', 'Systems'], ['members', 'Members'], ...(runs ? [['settings', 'Settings'] as const] : [])];
  return (
    <Page
      title={<><Badge name={community.name} hue={community.hue} size={28} isSquare /><span className="truncate">{community.name}</span>{community.is_private && <Lock className="w-3.5 h-3.5 shrink-0" aria-label="Private" />}</>} onBack={back}
      actions={own ? <button type="button" className="hub-button" onClick={() => setDialog('invite')}><Share2 className="w-4 h-4" /><span>Invite</span></button>
        : <button type="button" className="hub-button is-main" disabled={task.isBusy} onClick={() => task.run(async () => { await call('join_community', { community: id }); await refresh(); })}>Join</button>}
    >
      <Problem text={task.problem} />
      <div className="overflow-x-auto"><Choice label="Community" value={tab} onChange={setTab} options={tabs} /></div>
      {tab === 'about' && <>
        <p className="hub-text">{community.about || 'No description yet.'}</p>
        <p className="hub-quiet">{plural(community.member_count, 'member')}</p>
        {own ? <div className="hub-cards">{rooms.map(r => <button key={r.id} type="button" className="hub-card cursor-pointer text-left" onClick={() => go({ page: 'room', id: r.id })}><span className="font-semibold">{r.name}</span><span className="hub-quiet">{r.last ? r.last.body || 'Picture' : 'No messages yet'}</span></button>)}</div>
          : <p className="hub-quiet">Join to read along, write, and take part in its competitions.</p>}
        <div className="hub-tools">
          {own && own.role !== 'owner' && <button type="button" className="hub-button" onClick={() => setDialog('leave')}><DoorOpen className="w-4 h-4" />Leave</button>}
          {!runs && <button type="button" className="hub-button" onClick={() => report({ kind: 'community', id, name: community.name })}><Flag className="w-4 h-4" />Report</button>}
        </div>
      </>}
      {tab === 'competitions' && <>{runs && <button type="button" className="hub-button is-main" onClick={() => setDialog('competition')}><Trophy className="w-4 h-4" />Start a competition</button>}<CompetitionList communityId={id} /></>}
      {tab === 'systems' && <>{own && <button type="button" className="hub-button is-main" onClick={() => setDialog('system')}><Share2 className="w-4 h-4" />Share a system</button>}<SystemGrid communityId={id} version={version} /></>}
      {tab === 'members' && <Members community={community} />}
      {tab === 'settings' && runs && <Settings community={community} onEdit={() => setDialog('edit')} />}
      {dialog === 'invite' && <Invite community={community} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <CommunityForm community={community} onClose={() => setDialog(null)} onSaved={() => void refresh()} />}
      {dialog === 'system' && <ShareSystem communityId={id} onClose={() => setDialog(null)} onShared={added} />}
      {dialog === 'competition' && <CompetitionForm communityId={id} onClose={() => setDialog(null)} onSaved={made => go({ page: 'competition', id: made })} />}
      {dialog === 'leave' && <Confirm title={`Leave ${community.name}?`} text={community.is_private ? 'You need the invite code to come back.' : 'You can join again at any time.'} action="Leave" onClose={() => setDialog(null)} onConfirm={async () => { await call('leave_community', { community: id }); await refresh(); }} />}
    </Page>
  );
};
