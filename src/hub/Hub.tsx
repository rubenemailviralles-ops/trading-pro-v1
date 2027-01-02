import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookCopy, Flag, Hash, ListOrdered, TrendingUp, Trophy, Users } from 'lucide-react';
import { call, signedInId } from './api';
import { Chat } from './Chat';
import { CommunitiesPage, CommunityPage } from './Communities';
import { CompetitionPage, CompetitionsPage } from './Competitions';
import { AppSide, HubContext, HubState, useHub, View } from './context';
import './hub.css';
import { Badge, Loading, Page, ReportDialog, ReportTarget, useLoad } from './parts';
import { learn } from './people';
import { PersonPage, ProfileForm, RankingPage, ReportsPage } from './People';
import { follow, useTopic } from './realtime';
import { HUB_CHANGED } from './signals';
import { SystemsPage } from './Systems';
import { Home, Room, SharedSystem } from './types';

const Count: React.FC<{ count: number }> = ({ count }) => (count > 0 ? <span className="hub-count" aria-label={`${count} unread`}>{count > 99 ? '99+' : count}</span> : null);

const Sidebar: React.FC<{ view: View | null }> = ({ view }) => {
  const { me, home, go, blocked } = useHub();
  const is = (page: View['page'], id?: string) => (view?.page === page && (!id || 'id' in view && view.id === id) ? 'page' as const : undefined);
  const room = (r: Room, isInner = false) => (
    <button key={r.id} type="button" className={`hub-row ${r.unread ? 'is-unread' : ''} ${isInner ? 'is-inner' : ''}`} aria-current={is('room', r.id)} onClick={() => go({ page: 'room', id: r.id })}>{!isInner && <Hash />}<span>{r.name}</span><Count count={r.unread} /></button>
  );
  const chats = home.rooms.filter(r => r.kind === 'direct' && r.person && !blocked.has(r.person.id)).sort((a, b) => (b.last?.id ?? Infinity) - (a.last?.id ?? Infinity));
  const places = [['competitions', 'Competitions', <Trophy />], ['communities', 'Communities', <Users />], ['systems', 'Shared systems', <BookCopy />], ['ranking', 'Leaderboard', <ListOrdered />]] as const;
  return (
    <nav className="hub-list" aria-label="Traders hub">
      <div className="hub-scroll">
        {places.map(([page, name, icon]) => <button key={page} type="button" className="hub-row" aria-current={is(page)} onClick={() => go({ page })}>{icon}<span>{name}</span></button>)}
        {home.reports > 0 && <button type="button" className="hub-row is-unread" aria-current={is('reports')} onClick={() => go({ page: 'reports' })}><Flag /><span>Reports</span><Count count={home.reports} /></button>}
        <h3>Everyone</h3>
        {home.rooms.filter(r => r.kind === 'global').map(r => room(r))}
        {home.communities.length > 0 && <h3>Your communities</h3>}
        {home.communities.map(c => (
          <React.Fragment key={c.id}>
            <button type="button" className="hub-row" aria-current={is('community', c.id)} onClick={() => go({ page: 'community', id: c.id })}><Badge name={c.name} hue={c.hue} size={26} isSquare /><span>{c.name}</span></button>
            {home.rooms.filter(r => r.community_id === c.id).map(r => room(r, true))}
          </React.Fragment>
        ))}
        {chats.length > 0 && <h3>Private messages</h3>}
        {chats.map(r => <button key={r.id} type="button" className={`hub-row ${r.unread ? 'is-unread' : ''}`} aria-current={is('room', r.id)} onClick={() => go({ page: 'room', id: r.id })}><Badge name={r.person!.name} hue={r.person!.hue} size={26} /><span>{r.person!.name}</span><Count count={r.unread} /></button>)}
      </div>
      <button type="button" className="hub-me" onClick={() => go({ page: 'person', id: me.id })}><Badge name={me.name} hue={me.hue} size={34} /><span className="min-w-0"><span className="block truncate font-medium">{me.name}</span><small>@{me.handle}</small></span></button>
    </nav>
  );
};

const RoomPage: React.FC<{ id: string }> = ({ id }) => {
  const { me, home, back, go } = useHub();
  const room = home.rooms.find(r => r.id === id);
  const here = useTopic(`room:${id}`, me.id, {});
  const community = home.communities.find(c => c.id === room?.community_id);
  const title = room?.person ? room.person.name : room?.name ?? 'Private chat';
  const others = room?.kind === 'direct' ? (room.person && here.has(room.person.id) ? 'Here now' : `@${room.person?.handle}`) : [room?.about || community?.name, here.size > 0 && `${here.size} here now`].filter(Boolean).join(' · ');
  return (
    <Page isFlush onBack={back} title={title} note={room && others} actions={room?.person ? <button type="button" className="hub-button" onClick={() => go({ page: 'person', id: room.person!.id })}>Profile</button> : community && <button type="button" className="hub-button" onClick={() => go({ page: 'community', id: community.id })}>Community</button>}>
      <Chat key={id} roomId={id} canModerate={me.is_staff || community?.role === 'owner' || community?.role === 'admin'} welcome={room?.kind === 'direct' ? `This is the start of your chat with ${title}.` : room?.about ? `${room.about}. Write the first message.` : undefined} />
    </Page>
  );
};

const isNarrow = () => window.matchMedia('(max-width: 767px)').matches;
/** The page to come back to after a trade was placed. */
let lastView: View | null = null;

export const Hub: React.FC<AppSide> = app => {
  const first = useLoad('hub', async () => {
    const id = await signedInId();
    return { id, home: id ? await call<Home>('home') : null };
  });
  const [home, setHome] = useState<Home | null>(null);
  const [trail, setTrail] = useState<View[]>(() => (lastView ? [lastView] : []));
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  useEffect(() => { if (first.data?.home) setHome(first.data.home); }, [first.data]);
  useEffect(() => { if (home?.me) learn(home.me); }, [home?.me]);

  const refresh = useCallback(async () => { setHome(await call<Home>('home')); }, []);
  const meId = home?.me && !home.me.is_banned ? home.me.id : null;

  // New private messages come by themselves. Unread counts of the other rooms are read once a minute.
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!meId) return;
    const soon = () => { clearTimeout(later.current); later.current = setTimeout(() => void refresh().catch(() => undefined), 300); };
    const stop = follow(`person:${meId}`, meId, { event: name => { if (name === 'direct') soon(); } });
    const timer = setInterval(() => { if (document.visibilityState === 'visible') soon(); }, 60_000);
    return () => { stop(); clearInterval(timer); clearTimeout(later.current); };
  }, [meId, refresh]);

  // Wide screens always show a page beside the list. A phone starts with the list.
  const start = home?.rooms.find(r => r.kind === 'global');
  const view = trail[trail.length - 1] ?? (start && !isNarrow() ? { page: 'room' as const, id: start.id } : null);
  useEffect(() => { lastView = trail[trail.length - 1] ?? null; }, [trail]);

  const state = useMemo((): HubState | null => home?.me ? {
    ...app, me: home.me, home, blocked: new Set(home.blocked), refresh, report: setReporting,
    go: next => setTrail(old => [...old.slice(-20), next]),
    back: () => setTrail(old => old.slice(0, -1)),
    markRead: id => setHome(old => old && old.rooms.some(r => r.id === id && r.unread > 0) ? { ...old, rooms: old.rooms.map(r => (r.id === id ? { ...r, unread: 0 } : r)) } : old),
    takeSystem: async (system: SharedSystem) => {
      await call('copy_system', { system: system.id });
      app.onAddSystem({ id: `system-${crypto.randomUUID()}`, name: system.name, description: system.description, notes: '', rules: system.rules, images: [], backtests: [], createdAt: new Date().toISOString(), sharedId: system.id });
    },
  } : null, [home, app.systems, app.liveTrades, refresh]);

  const whole = (content: React.ReactNode) => <div className="hub"><div className="hub-frame" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}><div className="overflow-y-auto grid">{content}</div></div></div>;
  if (!first.data || (first.data.home && !home)) return whole(<Loading problem={first.problem} onRetry={first.reload} />);
  if (!home) return whole(<div className="hub-empty"><h3>Sign in to meet other traders</h3><p>The hub uses the same profile as your synced trades. Sign in under Settings, then come back.</p></div>);
  if (home.me?.is_banned) return whole(<div className="hub-empty"><h3>Your hub profile was removed</h3><p>It broke the rules of the hub. Your trades and systems in this app are not affected.</p></div>);
  if (!state) return whole(
    <div className="m-auto w-full max-w-lg p-5 sm:p-8">
      <span className="app-mark mb-4"><TrendingUp className="w-4 h-4" /></span>
      <h2 className="text-xl font-semibold tracking-tight">Meet other traders</h2>
      <p className="hub-text mt-1.5 mb-6">Talk, share systems, compare results and compete. Choose how others see you.</p>
      <ProfileForm me={null} onSaved={() => { void refresh(); window.dispatchEvent(new Event(HUB_CHANGED)); }} />
    </div>,
  );
  const key = view && 'id' in view ? view.id : view?.page;
  return (
    <HubContext.Provider value={state}>
      <div className="hub">
        <div className={`hub-frame ${view ? 'shows-page' : ''}`}>
          <Sidebar view={view} />
          {view?.page === 'room' && <RoomPage key={key} id={view.id} />}
          {view?.page === 'communities' && <CommunitiesPage />}
          {view?.page === 'community' && <CommunityPage key={key} id={view.id} />}
          {view?.page === 'competitions' && <CompetitionsPage />}
          {view?.page === 'competition' && <CompetitionPage key={key} id={view.id} onJoined={() => window.dispatchEvent(new Event(HUB_CHANGED))} />}
          {view?.page === 'systems' && <SystemsPage />}
          {view?.page === 'ranking' && <RankingPage />}
          {view?.page === 'person' && <PersonPage key={key} id={view.id} />}
          {view?.page === 'reports' && <ReportsPage />}
        </div>
        {reporting && <ReportDialog target={reporting} onClose={() => setReporting(null)} />}
      </div>
    </HubContext.Provider>
  );
};
