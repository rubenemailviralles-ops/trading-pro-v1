-- The traders hub: profiles, chat, communities, shared systems, stats and competitions.
-- Everyone signed in can read what the policies below allow. Everything is written by the functions at the
-- end, which check who is asking, so a changed app cannot post as someone else or around a rule.

create schema if not exists hub;
grant usage on schema hub to authenticated;

create table public.hub_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  handle text not null check (handle ~ '^[a-z0-9_]{3,20}$') unique,
  name text not null check (length(name) between 1 and 40),
  bio text not null default '' check (length(bio) <= 300),
  hue smallint not null default 210 check (hue between 0 and 359),
  open_to_messages boolean not null default true,
  is_staff boolean not null default false,
  is_banned boolean not null default false,
  accepted_rules_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.hub_communities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 3 and 40),
  about text not null default '' check (length(about) <= 500),
  hue smallint not null default 210 check (hue between 0 and 359),
  is_private boolean not null default false,
  member_count integer not null default 0,
  created_by uuid references public.hub_profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index hub_communities_name on public.hub_communities (lower(name));

-- Apart from the community, so that only its members can read the code
create table public.hub_invites (
  community_id uuid primary key references public.hub_communities (id) on delete cascade,
  code text not null unique
);

create table public.hub_members (
  community_id uuid not null references public.hub_communities (id) on delete cascade,
  user_id uuid not null references public.hub_profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
create index hub_members_user on public.hub_members (user_id);

create table public.hub_community_bans (
  community_id uuid not null references public.hub_communities (id) on delete cascade,
  user_id uuid not null references public.hub_profiles (id) on delete cascade,
  primary key (community_id, user_id)
);

-- kind 'live' counts trades logged live, 'test' counts backtests. The markets are written as in the trade log.
create table public.hub_competitions (
  id uuid primary key default gen_random_uuid(),
  community_id uuid references public.hub_communities (id) on delete cascade,
  host_id uuid references public.hub_profiles (id) on delete set null,
  name text not null check (length(name) between 3 and 60),
  about text not null default '' check (length(about) <= 1000),
  kind text not null check (kind in ('live', 'test')),
  scoring text not null default 'r' check (scoring in ('r', 'money')),
  account text not null default 'any' check (account in ('any', 'real', 'demo')),
  broker_only boolean not null default false,
  markets text[] not null default '{}' check (cardinality(markets) <= 20),
  max_trades integer check (max_trades between 1 and 1000),
  minutes_per_trade integer check (minutes_per_trade between 1 and 43200),
  minutes_per_person integer check (minutes_per_person between 1 and 43200),
  can_join_late boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (scoring = 'r' or kind = 'live')
);
create index hub_competitions_community on public.hub_competitions (community_id);

create table public.hub_entries (
  competition_id uuid not null references public.hub_competitions (id) on delete cascade,
  user_id uuid not null references public.hub_profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  show_money boolean not null default false,
  has_left boolean not null default false,
  is_removed boolean not null default false,
  primary key (competition_id, user_id)
);
create index hub_entries_user on public.hub_entries (user_id);

create table public.hub_trades (
  competition_id uuid not null,
  user_id uuid not null,
  trade_id text not null check (length(trade_id) <= 100),
  pair text not null default '' check (length(pair) <= 40),
  direction text check (direction in ('long', 'short')),
  entry double precision,
  stop double precision,
  target double precision,
  exit double precision,
  r double precision check (r between -1000 and 1000),
  money double precision,
  currency text check (length(currency) <= 10),
  account text check (account in ('real', 'demo')),
  source text not null check (source in ('broker', 'typed', 'test')),
  is_open boolean not null,
  was_seen_open boolean not null,
  opened_at timestamptz not null,
  closed_at timestamptz,
  first_seen timestamptz not null default now(),
  primary key (competition_id, user_id, trade_id),
  foreign key (competition_id, user_id) references public.hub_entries on delete cascade
);

-- Rooms are where people talk: the global ones, those of a community or competition, and chats between two
create table public.hub_rooms (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('global', 'community', 'competition', 'direct')),
  name text not null default '' check (length(name) <= 30),
  about text not null default '' check (length(about) <= 120),
  sort integer not null default 0,
  community_id uuid references public.hub_communities (id) on delete cascade,
  competition_id uuid unique references public.hub_competitions (id) on delete cascade,
  person_a uuid references public.hub_profiles (id) on delete cascade,
  person_b uuid references public.hub_profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((kind = 'community') = (community_id is not null)),
  check ((kind = 'competition') = (competition_id is not null)),
  check ((kind = 'direct') = (person_a is not null and person_b is not null and person_a < person_b)),
  unique (person_a, person_b)
);
create index hub_rooms_community on public.hub_rooms (community_id);
create index hub_rooms_person_b on public.hub_rooms (person_b);

create table public.hub_systems (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.hub_profiles (id) on delete cascade,
  community_id uuid references public.hub_communities (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  description text not null default '' check (length(description) <= 4000),
  rules text[] not null default '{}' check (cardinality(rules) <= 40),
  copies integer not null default 0,
  created_at timestamptz not null default now()
);
create index hub_systems_author on public.hub_systems (author_id);
create index hub_systems_community on public.hub_systems (community_id);

create table public.hub_copies (
  system_id uuid not null references public.hub_systems (id) on delete cascade,
  user_id uuid not null references public.hub_profiles (id) on delete cascade,
  primary key (system_id, user_id)
);

-- What someone chose to show: all their trades together, or those of one shared system
create table public.hub_stats (
  user_id uuid not null references public.hub_profiles (id) on delete cascade,
  kind text not null check (kind in ('live', 'test')),
  system_id uuid references public.hub_systems (id) on delete cascade,
  trades integer not null check (trades between 1 and 1000000),
  win_rate real not null check (win_rate between 0 and 100),
  total_r real not null,
  avg_r real not null,
  profit_factor real,
  drawdown_r real not null check (drawdown_r >= 0),
  curve real[] not null default '{}' check (cardinality(curve) <= 120),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (user_id, kind, system_id)
);
create index hub_stats_system on public.hub_stats (system_id);

create table public.hub_messages (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.hub_rooms (id) on delete cascade,
  author_id uuid not null references public.hub_profiles (id) on delete cascade,
  body text not null default '' check (length(body) <= 2000),
  reply_to bigint references public.hub_messages (id) on delete set null,
  picture text check (length(picture) <= 200),
  system_id uuid references public.hub_systems (id) on delete set null,
  idea jsonb check (pg_column_size(idea) <= 1000),
  reactions jsonb not null default '{}',
  is_removed boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index hub_messages_room on public.hub_messages (room_id, id desc);
create index hub_messages_author on public.hub_messages (author_id, created_at desc);
create index hub_messages_picture on public.hub_messages (picture) where picture is not null;
create index hub_messages_reply on public.hub_messages (reply_to) where reply_to is not null;
create index hub_messages_system on public.hub_messages (system_id) where system_id is not null;

create table public.hub_reads (
  room_id uuid not null references public.hub_rooms (id) on delete cascade,
  user_id uuid not null references public.hub_profiles (id) on delete cascade,
  last_id bigint not null default 0,
  primary key (room_id, user_id)
);

create table public.hub_blocks (
  user_id uuid not null references public.hub_profiles (id) on delete cascade,
  blocked_id uuid not null references public.hub_profiles (id) on delete cascade,
  primary key (user_id, blocked_id)
);

create table public.hub_reports (
  id bigint generated always as identity primary key,
  reporter_id uuid references public.hub_profiles (id) on delete set null,
  person_id uuid references public.hub_profiles (id) on delete cascade,
  kind text not null check (kind in ('message', 'person', 'community', 'system', 'competition')),
  target text not null check (length(target) <= 60),
  reason text not null check (length(reason) between 1 and 500),
  excerpt text not null default '',
  community_id uuid references public.hub_communities (id) on delete cascade,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- ---------------------------------------------------------------- who may see what

create function hub.is_member() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hub_profiles where id = (select auth.uid()) and not is_banned)
$$;
create function hub.is_staff() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hub_profiles where id = (select auth.uid()) and is_staff and not is_banned)
$$;
create function hub.role_in(community uuid) returns text language sql stable security definer set search_path = '' as $$
  select role from public.hub_members where community_id = community and user_id = (select auth.uid())
$$;
create function hub.can_see_community(community uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select hub.is_member() and (community is null or hub.role_in(community) is not null
    or exists (select 1 from public.hub_communities c where c.id = community and not c.is_private)
      and not exists (select 1 from public.hub_community_bans b where b.community_id = community and b.user_id = (select auth.uid())))
$$;
create function hub.can_see_competition(competition uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hub_competitions c where c.id = competition and hub.can_see_community(c.community_id))
$$;
create function hub.can_see_room(room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.hub_rooms r where r.id = room and hub.is_member() and case r.kind
      when 'global' then true
      when 'community' then hub.can_see_community(r.community_id)
      when 'competition' then hub.can_see_competition(r.competition_id)
      else (select auth.uid()) in (r.person_a, r.person_b) end)
$$;
create function hub.can_see_system(system uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hub_systems s where s.id = system and hub.can_see_community(s.community_id))
$$;
create function hub.can_see_picture(path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hub_messages m where m.picture = path and not m.is_removed and hub.can_see_room(m.room_id))
$$;
-- Whoever runs a community also runs its competitions. Without a community it is the host alone.
create function hub.runs_competition(competition uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hub_competitions c where c.id = competition and hub.is_member()
    and (c.host_id = (select auth.uid()) or hub.role_in(c.community_id) in ('owner', 'admin') or hub.is_staff()))
$$;
create function hub.moderates_room(room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select hub.is_staff() or exists (select 1 from public.hub_rooms r where r.id = room
    and (hub.role_in(r.community_id) in ('owner', 'admin') or r.competition_id is not null and hub.runs_competition(r.competition_id)))
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'communities', 'invites', 'members', 'community_bans', 'competitions', 'entries', 'trades', 'rooms',
    'systems', 'copies', 'stats', 'messages', 'reads', 'blocks', 'reports'] loop
    execute format('alter table public.hub_%s enable row level security', t);
    execute format('revoke all on public.hub_%s from anon, authenticated', t);
    if t <> 'copies' then execute format('grant select on public.hub_%s to authenticated', t); end if;
  end loop;
end $$;

-- One's own profile stays readable after a ban, so that the app can say so
create policy "Members" on public.hub_profiles for select to authenticated using (id = (select auth.uid()) or (select hub.is_member()) and not is_banned);
create policy "Public, or a member" on public.hub_communities for select to authenticated using ((select hub.is_member()) and hub.can_see_community(id));
create policy "Members" on public.hub_invites for select to authenticated using (hub.role_in(community_id) is not null);
create policy "Who sees the community" on public.hub_members for select to authenticated using (hub.can_see_community(community_id));
create policy "Who runs the community" on public.hub_community_bans for select to authenticated using (hub.role_in(community_id) in ('owner', 'admin'));
create policy "Who sees the community" on public.hub_competitions for select to authenticated using (hub.can_see_community(community_id));
create policy "Who sees the competition" on public.hub_entries for select to authenticated using (hub.can_see_competition(competition_id));
create policy "Own trades" on public.hub_trades for select to authenticated using (user_id = (select auth.uid()));
create policy "Who may read it" on public.hub_rooms for select to authenticated using (hub.can_see_room(id));
create policy "Who sees the community" on public.hub_systems for select to authenticated using (hub.can_see_community(community_id));
create policy "Members" on public.hub_stats for select to authenticated using ((select hub.is_member()) and (system_id is null or hub.can_see_system(system_id)));
create policy "Who may read the room" on public.hub_messages for select to authenticated using (hub.can_see_room(room_id));
create policy "Own" on public.hub_reads for select to authenticated using (user_id = (select auth.uid()));
create policy "Own" on public.hub_blocks for select to authenticated using (user_id = (select auth.uid()));
create policy "Staff, and who runs the community" on public.hub_reports for select to authenticated
  using ((select hub.is_staff()) or hub.role_in(community_id) in ('owner', 'admin'));

-- Live updates: a room's topic is for its readers, a person's own topic for that person.
-- People may only say that they are there. Messages come from the database, so nobody can send one in another's name.
create function hub.can_follow(topic text) returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when topic ~ '^room:[0-9a-f-]{36}$' then hub.can_see_room(substr(topic, 6)::uuid)
    when topic ~ '^person:[0-9a-f-]{36}$' then substr(topic, 8)::uuid = (select auth.uid()) and hub.is_member()
    else false end
$$;
create policy "Follow rooms and oneself" on realtime.messages for select to authenticated using (hub.can_follow((select realtime.topic())));
create policy "Say that one is there" on realtime.messages for insert to authenticated
  with check (extension = 'presence' and (select realtime.topic()) like 'room:%' and hub.can_follow((select realtime.topic())));

-- Pictures in chats, in a folder for each person
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hub', 'hub', false, 1500000, array['image/webp', 'image/jpeg', 'image/png']) on conflict (id) do nothing;
create function hub.may_add_picture() returns boolean language sql stable security definer set search_path = '' as $$
  select hub.is_member() and (select count(*) from storage.objects o where o.bucket_id = 'hub'
    and o.name like (select auth.uid())::text || '/%' and o.created_at > now() - interval '1 hour') < 40
$$;
create policy "Hub pictures: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'hub' and (storage.foldername(name))[1] = (select auth.uid())::text and hub.may_add_picture());
create policy "Hub pictures: see" on storage.objects for select to authenticated
  using (bucket_id = 'hub' and ((storage.foldername(name))[1] = (select auth.uid())::text or hub.can_see_picture(name)));
create policy "Hub pictures: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'hub' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------- helpers for the functions below

-- HB001 marks a message that is written for the person, so the app shows it as it is
create function hub.refuse(message text) returns void language plpgsql set search_path = '' as $$
begin raise exception '%', message using errcode = 'HB001'; end $$;

create function hub.me() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare me public.hub_profiles;
begin
  select * into me from public.hub_profiles where id = auth.uid();
  if me.id is null then perform hub.refuse('Create your trader profile first.'); end if;
  if me.is_banned then perform hub.refuse('Your profile was removed from the hub for breaking its rules.'); end if;
  return me.id;
end $$;

create function hub.are_blocked(a uuid, b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hub_blocks where (user_id, blocked_id) in ((a, b), (b, a)))
$$;
create function hub.plain(pair text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(upper(pair), '[^A-Z0-9]', '', 'g')
$$;
create function hub.is_over(c public.hub_competitions) returns boolean language sql stable set search_path = '' as $$
  select coalesce(c.ended_at <= now(), false) or coalesce(c.ends_at <= now(), false)
$$;
create function hub.new_code() returns text language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(b, i) % 32, 1), '') from (select extensions.gen_random_bytes(8) b) x, generate_series(0, 7) i
$$;

create function hub.tell_room() returns trigger language plpgsql security definer set search_path = '' as $$
declare room public.hub_rooms;
begin
  perform realtime.send(to_jsonb(new), case tg_op when 'INSERT' then 'message' else 'change' end, 'room:' || new.room_id, true);
  if tg_op = 'INSERT' then
    select * into room from public.hub_rooms where id = new.room_id;
    if room.kind = 'direct' then
      perform realtime.send(jsonb_build_object('room_id', new.room_id, 'author_id', new.author_id), 'direct',
        'person:' || case new.author_id when room.person_a then room.person_b else room.person_a end, true);
    end if;
  end if;
  return null;
end $$;
create trigger hub_tell_room after insert or update on public.hub_messages for each row execute function hub.tell_room();

create function hub.count_members() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.hub_communities set member_count = member_count + case tg_op when 'INSERT' then 1 else -1 end
  where id = coalesce(new.community_id, old.community_id);
  return null;
end $$;
create trigger hub_count_members after insert or delete on public.hub_members for each row execute function hub.count_members();

create function hub.tell_competition(competition uuid, event text) returns void language sql security definer set search_path = '' as $$
  select realtime.send(jsonb_build_object('competition_id', competition), event, 'room:' || r.id, true) from public.hub_rooms r where r.competition_id = competition
$$;

-- ---------------------------------------------------------------- profiles

create function public.hub_save_profile(handle text, name text, bio text, hue integer, open_to_messages boolean, accepts_rules boolean)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare wanted text := lower(trim(handle));
begin
  if auth.uid() is null then perform hub.refuse('Sign in first.'); end if;
  if wanted !~ '^[a-z0-9_]{3,20}$' then perform hub.refuse('A username has 3 to 20 letters, numbers or underscores.'); end if;
  if length(trim(name)) not between 1 and 40 then perform hub.refuse('Enter a name of up to 40 characters.'); end if;
  if exists (select 1 from public.hub_profiles p where p.handle = wanted and p.id <> auth.uid()) then perform hub.refuse('That username is taken.'); end if;
  if exists (select 1 from public.hub_profiles p where p.id = auth.uid()) then
    perform hub.me();
    update public.hub_profiles p set handle = wanted, name = trim(hub_save_profile.name), bio = trim(hub_save_profile.bio), hue = hub_save_profile.hue,
      open_to_messages = hub_save_profile.open_to_messages where p.id = auth.uid();
  else
    if not accepts_rules then perform hub.refuse('Accept the rules to join.'); end if;
    insert into public.hub_profiles (id, handle, name, bio, hue, open_to_messages)
    values (auth.uid(), wanted, trim(name), trim(bio), hue, open_to_messages);
  end if;
end $$;

-- Takes the person and everything they wrote out of the hub. A community goes on with its next admin or oldest member.
create function public.hub_delete_profile() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me(); c uuid;
begin
  for c in select community_id from public.hub_members where user_id = me and role = 'owner' loop
    update public.hub_members set role = 'owner' where community_id = c and user_id =
      (select user_id from public.hub_members where community_id = c and user_id <> me order by role = 'admin' desc, joined_at limit 1);
    if not found then delete from public.hub_communities where id = c; end if;
  end loop;
  delete from public.hub_profiles where id = me;
end $$;

-- Everything the first screen shows, in one answer
create function public.hub_home() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'me', (select to_jsonb(p) from public.hub_profiles p where p.id = auth.uid()),
    'blocked', (select coalesce(jsonb_agg(b.blocked_id), '[]') from public.hub_blocks b where b.user_id = auth.uid()),
    'communities', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('role', m.role) order by m.joined_at), '[]')
      from public.hub_members m join public.hub_communities c on c.id = m.community_id where m.user_id = auth.uid()),
    'reports', (select count(*) from public.hub_reports r where r.resolved_at is null and (hub.is_staff() or hub.role_in(r.community_id) in ('owner', 'admin'))),
    'rooms', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object(
        'person', case when r.kind = 'direct' then (select jsonb_build_object('id', p.id, 'handle', p.handle, 'name', p.name, 'hue', p.hue)
          from public.hub_profiles p where p.id = case auth.uid() when r.person_a then r.person_b else r.person_a end) end,
        'last', (select jsonb_build_object('id', m.id, 'body', left(m.body, 80), 'created_at', m.created_at, 'author_id', m.author_id, 'has_picture', m.picture is not null)
          from public.hub_messages m where m.room_id = r.id and not m.is_removed order by m.id desc limit 1),
        'unread', (select count(*) from (select 1 from public.hub_messages m where m.room_id = r.id and m.author_id <> auth.uid() and not m.is_removed
          and m.id > coalesce((select d.last_id from public.hub_reads d where d.room_id = r.id and d.user_id = auth.uid()),
            case r.kind when 'direct' then 0 else (select coalesce(max(o.id), 0) from public.hub_messages o where o.room_id = r.id and o.created_at < (select p.created_at from public.hub_profiles p where p.id = auth.uid())) end)
          limit 100) u)
      ) order by r.sort, r.created_at), '[]')
      from public.hub_rooms r where hub.is_member() and (r.kind = 'global' or hub.role_in(r.community_id) is not null or auth.uid() in (r.person_a, r.person_b)
        and (exists (select 1 from public.hub_messages m where m.room_id = r.id))))
  )
$$;

-- ---------------------------------------------------------------- chat

create function public.hub_send(room uuid, body text, reply_to bigint default null, picture text default null, system uuid default null, idea jsonb default null)
returns public.hub_messages language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := hub.me(); r public.hub_rooms; sent public.hub_messages; other uuid; shared jsonb;
begin
  select * into r from public.hub_rooms x where x.id = room;
  if r.id is null or not hub.can_see_room(room) then perform hub.refuse('This chat is not open to you.'); end if;
  if r.kind = 'community' and hub.role_in(r.community_id) is null then perform hub.refuse('Join the community to write here.'); end if;
  if r.kind = 'competition' and (exists (select 1 from public.hub_entries e where e.competition_id = r.competition_id and e.user_id = me and e.is_removed)
    or (select c.community_id is not null and hub.role_in(c.community_id) is null from public.hub_competitions c where c.id = r.competition_id))
    then perform hub.refuse('Join the community to write here.'); end if;
  if r.kind = 'direct' then
    other := case me when r.person_a then r.person_b else r.person_a end;
    if hub.are_blocked(me, other) then perform hub.refuse('You cannot send messages to this trader.'); end if;
    if not (select p.open_to_messages from public.hub_profiles p where p.id = other)
      and not exists (select 1 from public.hub_messages m where m.room_id = room and m.author_id = other)
      then perform hub.refuse('This trader does not take private messages.'); end if;
  end if;
  body := trim(coalesce(body, ''));
  if body = '' and picture is null and system is null and idea is null then perform hub.refuse('Write something first.'); end if;
  if length(body) > 2000 then perform hub.refuse('A message can have 2,000 characters at most.'); end if;
  if (select count(*) from public.hub_messages m where m.author_id = me and m.created_at > now() - interval '10 seconds') >= 6
    or (select count(*) from public.hub_messages m where m.author_id = me and m.created_at > now() - interval '1 hour') >= 300
    then perform hub.refuse('You are sending messages too fast. Wait a moment.'); end if;
  if picture is not null and picture not like me::text || '/%' then perform hub.refuse('That picture could not be sent.'); end if;
  if system is not null and not hub.can_see_system(system) then perform hub.refuse('That system is not open to you.'); end if;
  if reply_to is not null and not exists (select 1 from public.hub_messages m where m.id = reply_to and m.room_id = room) then reply_to := null; end if;
  if idea is not null then
    -- Only the parts that the app knows, each of the right kind
    if length(coalesce(idea ->> 'pair', '')) not between 1 and 40 or coalesce(idea ->> 'direction', '') not in ('long', 'short')
      then perform hub.refuse('Choose a market and a direction for your idea.'); end if;
    begin
      shared := jsonb_strip_nulls(jsonb_build_object('pair', idea ->> 'pair', 'direction', idea ->> 'direction',
        'entry', (idea ->> 'entry')::float8, 'stop', (idea ->> 'stop')::float8, 'target', (idea ->> 'target')::float8));
    exception when others then perform hub.refuse('The prices of your idea must be numbers.');
    end;
  end if;
  insert into public.hub_messages (room_id, author_id, body, reply_to, picture, system_id, idea)
  values (room, me, body, reply_to, picture, system, shared) returning * into sent;
  insert into public.hub_reads as d values (room, me, sent.id) on conflict (room_id, user_id) do update set last_id = excluded.last_id;
  return sent;
end $$;

create function public.hub_edit_message(message bigint, body text) returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := hub.me();
begin
  if length(trim(body)) not between 1 and 2000 then perform hub.refuse('A message has 1 to 2,000 characters.'); end if;
  update public.hub_messages m set body = trim(hub_edit_message.body), edited_at = now()
  where m.id = message and m.author_id = me and not m.is_removed and hub.can_see_room(m.room_id);
  if not found then perform hub.refuse('You can only change your own messages.'); end if;
end $$;

create function public.hub_remove_message(message bigint) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me();
begin
  update public.hub_messages m set body = '', picture = null, system_id = null, idea = null, reactions = '{}', is_removed = true
  where m.id = message and (m.author_id = me or hub.moderates_room(m.room_id));
  if not found then perform hub.refuse('You cannot remove this message.'); end if;
end $$;

-- Kept with the message, as {"fire": ["<person>", ...]}
create function public.hub_react(message bigint, emoji text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me(); m public.hub_messages; people jsonb;
begin
  select * into m from public.hub_messages x where x.id = message and not x.is_removed for update;
  if m.id is null or not hub.can_see_room(m.room_id) then perform hub.refuse('This message is gone.'); end if;
  if emoji not in ('up', 'fire', 'bull', 'bear', 'laugh', 'eyes') then perform hub.refuse('Choose one of the reactions.'); end if;
  people := coalesce(m.reactions -> emoji, '[]');
  people := case when people ? me::text then people - me::text else people || to_jsonb(me::text) end;
  update public.hub_messages x set reactions = case when jsonb_array_length(people) = 0 then m.reactions - emoji else jsonb_set(m.reactions, array[emoji], people) end
  where x.id = message;
end $$;

create function public.hub_mark_read(room uuid, message bigint) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me();
begin
  if not hub.can_see_room(room) then return; end if;
  insert into public.hub_reads as d values (room, me, message)
  on conflict (room_id, user_id) do update set last_id = greatest(d.last_id, excluded.last_id);
end $$;

create function public.hub_open_chat(person uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me(); found_id uuid;
begin
  if person = me or not exists (select 1 from public.hub_profiles p where p.id = person and not p.is_banned) then perform hub.refuse('This trader is not in the hub anymore.'); end if;
  if hub.are_blocked(me, person) then perform hub.refuse('You cannot send messages to this trader.'); end if;
  insert into public.hub_rooms (kind, person_a, person_b) values ('direct', least(me, person), greatest(me, person)) on conflict (person_a, person_b) do nothing;
  select id into found_id from public.hub_rooms where person_a = least(me, person) and person_b = greatest(me, person);
  return found_id;
end $$;

create function public.hub_block(person uuid, is_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me();
begin
  if person = me then return; end if;
  if is_on then insert into public.hub_blocks values (me, person) on conflict do nothing;
  else delete from public.hub_blocks where user_id = me and blocked_id = person; end if;
end $$;

-- ---------------------------------------------------------------- communities

create function public.hub_save_community(community uuid, name text, about text, hue integer, is_private boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := hub.me(); made uuid;
begin
  name := trim(name);
  if length(name) not between 3 and 40 then perform hub.refuse('A community name has 3 to 40 characters.'); end if;
  if exists (select 1 from public.hub_communities c where lower(c.name) = lower(hub_save_community.name) and c.id is distinct from community)
    then perform hub.refuse('There is already a community with that name.'); end if;
  if community is not null then
    if coalesce(hub.role_in(community), '') not in ('owner', 'admin') then perform hub.refuse('Only admins can change the community.'); end if;
    update public.hub_communities c set name = hub_save_community.name, about = trim(hub_save_community.about), hue = hub_save_community.hue, is_private = hub_save_community.is_private where c.id = community;
    return community;
  end if;
  if (select count(*) from public.hub_communities c where c.created_by = me and c.created_at > now() - interval '1 day') >= 3
    then perform hub.refuse('You can make three communities a day.'); end if;
  insert into public.hub_communities (name, about, hue, is_private, created_by) values (name, trim(about), hue, is_private, me) returning id into made;
  insert into public.hub_invites values (made, hub.new_code());
  insert into public.hub_members (community_id, user_id, role) values (made, me, 'owner');
  insert into public.hub_rooms (kind, community_id, name, about, sort) values
    ('community', made, 'Chat', 'Talk about anything', 0), ('community', made, 'Trade ideas', 'Setups you are watching', 1);
  return made;
end $$;

-- By its id when it is public, or by its invite code
create function public.hub_join_community(community uuid, code text default null) returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := hub.me(); target uuid;
begin
  if code is not null then
    select i.community_id into target from public.hub_invites i where i.code = upper(regexp_replace(hub_join_community.code, '[^A-Za-z0-9]', '', 'g'));
    if target is null then perform hub.refuse('No community has that invite code. Check it with whoever sent it.'); end if;
  else
    select c.id into target from public.hub_communities c where c.id = community and not c.is_private;
    if target is null then perform hub.refuse('This community needs an invite code.'); end if;
  end if;
  if exists (select 1 from public.hub_community_bans b where b.community_id = target and b.user_id = me) then perform hub.refuse('You were removed from this community.'); end if;
  insert into public.hub_members (community_id, user_id) values (target, me) on conflict do nothing;
  return target;
end $$;

create function public.hub_leave_community(community uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me();
begin
  if hub.role_in(community) = 'owner' then perform hub.refuse('Make someone else the owner first, or delete the community.'); end if;
  delete from public.hub_members where community_id = community and user_id = me;
end $$;

create function public.hub_delete_community(community uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform hub.me();
  if hub.role_in(community) is distinct from 'owner' and not hub.is_staff() then perform hub.refuse('Only the owner can delete the community.'); end if;
  delete from public.hub_communities where id = community;
end $$;

create function public.hub_set_role(community uuid, person uuid, role text) returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := hub.me();
begin
  if hub.role_in(community) is distinct from 'owner' then perform hub.refuse('Only the owner can choose admins.'); end if;
  if person = me or role not in ('owner', 'admin', 'member') or not exists (select 1 from public.hub_members m where m.community_id = community and m.user_id = person)
    then perform hub.refuse('Choose another member.'); end if;
  if role = 'owner' then update public.hub_members m set role = 'admin' where m.community_id = community and m.user_id = me; end if;
  update public.hub_members m set role = hub_set_role.role where m.community_id = community and m.user_id = person;
end $$;

create function public.hub_remove_member(community uuid, person uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me(); mine text := hub.role_in(community); theirs text;
begin
  select role into theirs from public.hub_members where community_id = community and user_id = person;
  if mine is null or mine = 'member' or person = me or theirs = 'owner' or theirs = 'admin' and mine <> 'owner'
    then perform hub.refuse('You cannot remove this member.'); end if;
  insert into public.hub_community_bans values (community, person) on conflict do nothing;
  delete from public.hub_members where community_id = community and user_id = person;
  update public.hub_entries e set is_removed = true from public.hub_competitions c where c.id = e.competition_id and c.community_id = community and e.user_id = person;
end $$;

create function public.hub_let_back(community uuid, person uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform hub.me();
  if coalesce(hub.role_in(community), '') not in ('owner', 'admin') then perform hub.refuse('Only admins can do this.'); end if;
  delete from public.hub_community_bans where community_id = community and user_id = person;
end $$;

create function public.hub_new_invite(community uuid) returns text language plpgsql security definer set search_path = '' as $$
declare made text := hub.new_code();
begin
  perform hub.me();
  if coalesce(hub.role_in(community), '') not in ('owner', 'admin') then perform hub.refuse('Only admins can change the invite code.'); end if;
  update public.hub_invites set code = made where community_id = community;
  return made;
end $$;

create function public.hub_add_room(community uuid, name text) returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare made uuid;
begin
  perform hub.me();
  if coalesce(hub.role_in(community), '') not in ('owner', 'admin') then perform hub.refuse('Only admins can add rooms.'); end if;
  if length(trim(name)) not between 2 and 30 then perform hub.refuse('A room name has 2 to 30 characters.'); end if;
  if (select count(*) from public.hub_rooms r where r.community_id = community) >= 12 then perform hub.refuse('A community can have 12 rooms.'); end if;
  insert into public.hub_rooms (kind, community_id, name, sort)
  values ('community', community, trim(name), (select coalesce(max(r.sort), 0) + 1 from public.hub_rooms r where r.community_id = community)) returning id into made;
  return made;
end $$;

create function public.hub_remove_room(room uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  perform hub.me();
  select community_id into c from public.hub_rooms where id = room and kind = 'community';
  if c is null or coalesce(hub.role_in(c), '') not in ('owner', 'admin') then perform hub.refuse('Only admins can remove rooms.'); end if;
  if (select count(*) from public.hub_rooms where community_id = c) < 2 then perform hub.refuse('A community keeps at least one room.'); end if;
  delete from public.hub_rooms where id = room;
end $$;

-- ---------------------------------------------------------------- systems and stats

create function public.hub_share_system(community uuid, name text, description text, rules text[]) returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := hub.me(); made uuid;
begin
  if community is not null and hub.role_in(community) is null then perform hub.refuse('Join the community first.'); end if;
  if length(trim(name)) not between 1 and 80 then perform hub.refuse('A system name has up to 80 characters.'); end if;
  if length(description) > 4000 or cardinality(rules) > 40 or exists (select 1 from unnest(rules) x where length(x) > 300)
    then perform hub.refuse('This system is too long to share. Shorten its description or rules.'); end if;
  if (select count(*) from public.hub_systems s where s.author_id = me and s.created_at > now() - interval '1 day') >= 10
    then perform hub.refuse('You can share ten systems a day.'); end if;
  insert into public.hub_systems (author_id, community_id, name, description, rules)
  values (me, community, trim(name), trim(description), rules) returning id into made;
  return made;
end $$;

create function public.hub_remove_system(system uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me();
begin
  delete from public.hub_systems s where s.id = system and (s.author_id = me or hub.is_staff() or hub.role_in(s.community_id) in ('owner', 'admin'));
  if not found then perform hub.refuse('You cannot remove this system.'); end if;
end $$;

create function public.hub_copy_system(system uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me();
begin
  if not hub.can_see_system(system) then perform hub.refuse('This system is not shared anymore.'); end if;
  insert into public.hub_copies values (system, me) on conflict do nothing;
  if found then update public.hub_systems set copies = copies + 1 where id = system; end if;
end $$;

-- Replaces everything this person shows. An empty list hides their stats.
create function public.hub_show_stats(stats jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me();
begin
  if jsonb_array_length(stats) > 100 then perform hub.refuse('Too many systems at once.'); end if;
  delete from public.hub_stats where user_id = me;
  insert into public.hub_stats (user_id, kind, system_id, trades, win_rate, total_r, avg_r, profit_factor, drawdown_r, curve)
  select me, s.kind, s.system_id, s.trades, s.win_rate, s.total_r, s.avg_r, s.profit_factor, s.drawdown_r, coalesce(s.curve, '{}')
  from jsonb_to_recordset(stats) s (kind text, system_id uuid, trades integer, win_rate real, total_r real, avg_r real, profit_factor real, drawdown_r real, curve real[])
  where s.system_id is null or hub.can_see_system(s.system_id);
end $$;

-- ---------------------------------------------------------------- competitions

create function public.hub_save_competition(competition uuid, community uuid, settings jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := hub.me(); c public.hub_competitions; old public.hub_competitions;
begin
  select * into c from jsonb_populate_record(null::public.hub_competitions, settings);
  c.name := trim(c.name);
  if c.name is null or length(c.name) not between 3 and 60 then perform hub.refuse('A competition name has 3 to 60 characters.'); end if;
  c.starts_at := coalesce(c.starts_at, now());
  if c.ends_at <= greatest(c.starts_at, now()) then perform hub.refuse('The end has to be after the start, and not in the past.'); end if;
  if competition is not null then
    if not hub.runs_competition(competition) then perform hub.refuse('Only the host and admins can change the competition.'); end if;
    select * into old from public.hub_competitions x where x.id = competition;
    if hub.is_over(old) then perform hub.refuse('This competition has ended.'); end if;
    -- What people signed up for stays: whether it is live or a test, and how it is scored
    update public.hub_competitions x set name = c.name, about = coalesce(c.about, ''), broker_only = coalesce(c.broker_only, false), account = coalesce(c.account, 'any'),
      markets = coalesce(c.markets, '{}'), max_trades = c.max_trades, minutes_per_trade = c.minutes_per_trade, minutes_per_person = c.minutes_per_person,
      can_join_late = coalesce(c.can_join_late, true), starts_at = case when old.starts_at <= now() then old.starts_at else c.starts_at end, ends_at = c.ends_at
    where x.id = competition;
    perform hub.tell_competition(competition, 'rules');
    return competition;
  end if;
  if community is not null and coalesce(hub.role_in(community), '') not in ('owner', 'admin') then perform hub.refuse('Only the owner and admins can start a competition here.'); end if;
  if (select count(*) from public.hub_competitions x where x.host_id = me and x.created_at > now() - interval '1 day') >= 10
    then perform hub.refuse('You can start ten competitions a day.'); end if;
  insert into public.hub_competitions (community_id, host_id, name, about, kind, scoring, account, broker_only, markets, max_trades, minutes_per_trade, minutes_per_person, can_join_late, starts_at, ends_at)
  values (community, me, c.name, coalesce(c.about, ''), c.kind, coalesce(c.scoring, 'r'), coalesce(c.account, 'any'), coalesce(c.broker_only, false), coalesce(c.markets, '{}'),
    c.max_trades, c.minutes_per_trade, c.minutes_per_person, coalesce(c.can_join_late, true), c.starts_at, c.ends_at) returning * into c;
  insert into public.hub_rooms (kind, competition_id, name) values ('competition', c.id, 'Chat');
  return c.id;
end $$;

create function public.hub_end_competition(competition uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform hub.me();
  if not hub.runs_competition(competition) then perform hub.refuse('Only the host and admins can end the competition.'); end if;
  update public.hub_competitions c set ended_at = now() where c.id = competition and not hub.is_over(c);
  perform hub.tell_competition(competition, 'rules');
end $$;

create function public.hub_delete_competition(competition uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform hub.me();
  if not hub.runs_competition(competition) then perform hub.refuse('Only the host and admins can delete the competition.'); end if;
  delete from public.hub_competitions where id = competition;
end $$;

-- Coming back keeps the first start and the trades, so leaving is no way to begin again
create function public.hub_join_competition(competition uuid, show_money boolean) returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := hub.me(); c public.hub_competitions;
begin
  select * into c from public.hub_competitions x where x.id = competition;
  if c.id is null or not hub.can_see_competition(competition) then perform hub.refuse('This competition is not open to you.'); end if;
  if c.community_id is not null and hub.role_in(c.community_id) is null then perform hub.refuse('Join the community first.'); end if;
  if hub.is_over(c) then perform hub.refuse('This competition has ended.'); end if;
  if not c.can_join_late and c.starts_at < now() and not exists (select 1 from public.hub_entries e where e.competition_id = competition and e.user_id = me)
    then perform hub.refuse('This competition has started, and the host closed it to new traders.'); end if;
  if c.scoring = 'money' and not show_money then perform hub.refuse('This competition is ranked by money, so your results in money have to show.'); end if;
  insert into public.hub_entries as e (competition_id, user_id, joined_at, show_money) values (competition, me, greatest(now(), c.starts_at), show_money)
  on conflict (competition_id, user_id) do update set has_left = false, show_money = excluded.show_money where not e.is_removed;
  if not found then perform hub.refuse('The host removed you from this competition.'); end if;
  perform hub.tell_competition(competition, 'trades');
end $$;

create function public.hub_leave_competition(competition uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me();
begin
  update public.hub_entries set has_left = true where competition_id = competition and user_id = me;
  perform hub.tell_competition(competition, 'trades');
end $$;

create function public.hub_remove_entry(competition uuid, person uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform hub.me();
  if not hub.runs_competition(competition) then perform hub.refuse('Only the host and admins can do this.'); end if;
  update public.hub_entries set is_removed = true where competition_id = competition and user_id = person;
  perform hub.tell_competition(competition, 'trades');
end $$;

-- A trade is told when it opens and again when it closes. What it was opened with cannot be changed after that,
-- and neither can a closed trade. Deleting it in the app does not take it back.
create function public.hub_report_trades(competition uuid, trades jsonb) returns integer language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := hub.me(); c public.hub_competitions; t record; result double precision; changed integer := 0;
begin
  select * into c from public.hub_competitions x where x.id = competition;
  if c.id is null or not exists (select 1 from public.hub_entries e where e.competition_id = competition and e.user_id = me and not e.has_left and not e.is_removed)
    then perform hub.refuse('You are not in this competition.'); end if;
  if c.starts_at > now() then return 0; end if;
  if jsonb_array_length(trades) > 200 then perform hub.refuse('Too many trades at once.'); end if;
  if (select count(*) from public.hub_trades x where x.competition_id = competition and x.user_id = me) > 5000 then perform hub.refuse('Too many trades in this competition.'); end if;
  for t in select * from jsonb_to_recordset(trades) x (trade_id text, pair text, direction text, entry float8, stop float8, target float8, exit float8, r float8,
    money float8, currency text, account text, source text, is_open boolean, opened_at timestamptz, closed_at timestamptz) loop
    if c.kind = 'test' then t.source := 'test'; t.is_open := false; t.opened_at := now(); t.money := null;
    elsif t.source is distinct from 'broker' then t.source := 'typed'; t.account := null; t.money := null; end if;
    t.r := least(1000, greatest(-1000, t.r));
    -- The prices decide what a trade made. A broker's own result also has the fees in it.
    if t.source <> 'broker' and not t.is_open and t.entry <> t.stop and t.exit is not null then
      result := round(((case t.direction when 'long' then t.exit - t.entry else t.entry - t.exit end) / abs(t.entry - t.stop))::numeric, 2);
      t.r := least(1000, greatest(-1000, coalesce(result, t.r)));
    end if;
    insert into public.hub_trades as x (competition_id, user_id, trade_id, pair, direction, entry, stop, target, exit, r, money, currency, account, source, is_open, was_seen_open, opened_at, closed_at)
    select competition, me, t.trade_id, left(coalesce(t.pair, ''), 40), t.direction, t.entry, t.stop, t.target,
      case when t.is_open then null else t.exit end, case when t.is_open then null else t.r end, case when t.is_open then null else t.money end, t.currency, t.account, t.source, t.is_open, t.is_open,
      least(t.opened_at, now() + interval '1 minute'), case when t.is_open then null when t.source = 'broker' then least(t.closed_at, now()) else now() end
    where not hub.is_over(c) or exists (select 1 from public.hub_trades y where y.competition_id = competition and y.user_id = me and y.trade_id = t.trade_id)
    on conflict (competition_id, user_id, trade_id) do update set target = excluded.target, exit = excluded.exit, is_open = excluded.is_open, closed_at = excluded.closed_at,
      money = excluded.money, currency = excluded.currency,
      r = case when excluded.is_open then null when x.source <> 'broker' and x.entry <> x.stop and excluded.exit is not null
        then least(1000, greatest(-1000, round(((case x.direction when 'long' then excluded.exit - x.entry else x.entry - excluded.exit end) / abs(x.entry - x.stop))::numeric, 2)))
        else excluded.r end
      where x.is_open and (x.target, x.is_open) is distinct from (excluded.target, excluded.is_open);
    if found then changed := changed + 1; end if;
  end loop;
  if changed > 0 then perform hub.tell_competition(competition, 'trades'); end if;
  return changed;
end $$;

-- Every trade with what it counts for under the rules as they are now. `why` says why it does not count, or not in full.
create function public.hub_board(competition uuid)
returns table (user_id uuid, trade_id text, pair text, direction text, entry float8, stop float8, target float8, exit float8, r float8, money float8, currency text,
  source text, account text, is_open boolean, opened_at timestamptz, closed_at timestamptz, counts boolean, score_r float8, score_money float8, why text)
language sql stable security definer set search_path = '' as $$
  with c as (select * from public.hub_competitions x where x.id = competition and hub.can_see_competition(competition)),
  checked as (
    select t.*, e.show_money, c.max_trades, c.minutes_per_trade, c.kind, case
      when c.kind = 'live' and t.opened_at < date_trunc('minute', e.joined_at) then 'Opened before joining'
      when t.source = 'typed' and (not t.was_seen_open or t.first_seen > t.opened_at + interval '6 minutes') then 'Logged too late'
      when c.broker_only and t.source <> 'broker' then 'Not from a connected broker'
      when c.account <> 'any' and t.account is distinct from c.account then 'Not on a ' || c.account || ' account'
      when cardinality(c.markets) > 0 and not exists (select 1 from unnest(c.markets) m where starts_with(hub.plain(t.pair), hub.plain(m))) then 'Another market'
      when c.kind = 'live' and t.opened_at > least(c.ends_at, c.ended_at) then 'Opened after the end'
      when c.minutes_per_person is not null and case c.kind when 'test' then t.first_seen else t.opened_at end > e.joined_at + make_interval(mins => c.minutes_per_person) then 'After your time was up'
      when c.scoring = 'money' and t.money is null and not t.is_open then 'No result in money'
      when c.scoring = 'money' and coalesce(t.currency, 'USD') not in ('USD', 'USDT', 'USDC') then 'Not in dollars'
    end as problem
    from public.hub_trades t join c on c.id = t.competition_id
    join public.hub_entries e on e.competition_id = t.competition_id and e.user_id = t.user_id and not e.is_removed
  ),
  numbered as (select x.*, row_number() over (partition by x.user_id, x.problem is null order by x.first_seen, x.opened_at, length(x.trade_id), x.trade_id) as place from checked x),
  judged as (
    select n.*, coalesce(n.problem, case when n.place > n.max_trades then 'Over the trade limit' end) as verdict,
      n.kind = 'live' and coalesce(n.closed_at, now()) > n.opened_at + make_interval(mins => n.minutes_per_trade) as is_slow
    from numbered n
  )
  select j.user_id, j.trade_id, j.pair, j.direction, j.entry, j.stop, j.target, j.exit, j.r, case when j.show_money then j.money end, case when j.show_money then j.currency end,
    j.source, j.account, j.is_open, j.opened_at, j.closed_at, j.verdict is null,
    -- Past the time for a trade a win counts for nothing and a loss in full, so holding on never pays
    case when j.verdict is null and not j.is_open then case when j.is_slow then least(coalesce(j.r, 0), 0) else coalesce(j.r, 0) end else 0 end,
    case when j.verdict is null and not j.is_open and j.show_money then case when j.is_slow then least(coalesce(j.money, 0), 0) else coalesce(j.money, 0) end else 0 end,
    coalesce(j.verdict, case when j.is_slow then 'Over the time for a trade' end)
  from judged j order by j.opened_at desc
$$;

-- Passes what two browsers need to connect for live video. The database adds who it is from.
create function public.hub_signal(competition uuid, person uuid, payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := hub.me();
begin
  if not hub.can_see_competition(competition) or hub.are_blocked(me, person) or octet_length(payload::text) > 20000
    or exists (select 1 from public.hub_entries e where e.competition_id = competition and e.user_id = me and e.is_removed) then return; end if;
  perform realtime.send(jsonb_build_object('from', me, 'competition_id', competition, 'payload', payload), 'signal', 'person:' || person, true);
end $$;

-- ---------------------------------------------------------------- safety

create function public.hub_report(kind text, target text, reason text) returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := hub.me(); who uuid; what text := ''; place uuid;
begin
  if (select count(*) from public.hub_reports r where r.reporter_id = me and r.created_at > now() - interval '1 day') >= 30 then perform hub.refuse('You have sent many reports today. Try again tomorrow.'); end if;
  if length(trim(reason)) not between 1 and 500 then perform hub.refuse('Say in a few words what is wrong.'); end if;
  case kind
    when 'message' then select m.author_id, left(m.body, 500) || case when m.picture is not null then ' [picture]' else '' end, r.community_id into who, what, place
      from public.hub_messages m join public.hub_rooms r on r.id = m.room_id where m.id = target::bigint and hub.can_see_room(m.room_id);
    when 'person' then select p.id, p.name || ' @' || p.handle || ' ' || p.bio into who, what from public.hub_profiles p where p.id = target::uuid;
    when 'community' then select c.created_by, c.name || ': ' || c.about into who, what from public.hub_communities c where c.id = target::uuid;
    when 'system' then select s.author_id, s.name || ': ' || left(s.description, 400), s.community_id into who, what, place from public.hub_systems s where s.id = target::uuid;
    when 'competition' then select c.host_id, c.name || ': ' || left(c.about, 400), c.community_id into who, what, place from public.hub_competitions c where c.id = target::uuid;
    else perform hub.refuse('That cannot be reported.');
  end case;
  insert into public.hub_reports (reporter_id, person_id, kind, target, reason, excerpt, community_id) values (me, who, kind, target, trim(reason), coalesce(what, ''), place);
end $$;

-- action: 'dismiss', 'remove' what was reported, or 'ban' the person from the whole hub, which only staff can do
create function public.hub_resolve_report(report bigint, action text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.hub_reports;
begin
  perform hub.me();
  select * into r from public.hub_reports x where x.id = report;
  if r.id is null or not (hub.is_staff() or coalesce(hub.role_in(r.community_id), '') in ('owner', 'admin')) then perform hub.refuse('This report is not yours to answer.'); end if;
  if action = 'remove' then
    case r.kind
      when 'message' then update public.hub_messages set body = '', picture = null, system_id = null, idea = null, reactions = '{}', is_removed = true where id = r.target::bigint;
      when 'system' then delete from public.hub_systems where id = r.target::uuid;
      when 'competition' then delete from public.hub_competitions where id = r.target::uuid;
      when 'community' then delete from public.hub_communities where id = r.target::uuid;
      else perform hub.refuse('Only staff can remove a person.');
    end case;
  elsif action = 'ban' then
    if not hub.is_staff() then perform hub.refuse('Only staff can remove a person from the hub.'); end if;
    update public.hub_profiles set is_banned = true where id = r.person_id and not is_staff;
    update public.hub_messages set body = '', picture = null, system_id = null, idea = null, reactions = '{}', is_removed = true where author_id = r.person_id and not is_removed;
  elsif action <> 'dismiss' then perform hub.refuse('Choose what to do.');
  end if;
  update public.hub_reports set resolved_at = now() where id = report;
end $$;

-- Only people who are signed in can call any of this
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'hub' or n.nspname = 'public' and p.proname like 'hub\_%' loop
    execute format('revoke execute on function %s from public, anon', f);
    if (select n.nspname = 'public' or p.proname in ('is_member', 'is_staff', 'role_in', 'can_see_community', 'can_see_competition', 'can_see_room', 'can_see_system', 'can_see_picture', 'can_follow', 'may_add_picture')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.oid = f) then
      execute format('grant execute on function %s to authenticated', f);
    end if;
  end loop;
end $$;

insert into public.hub_rooms (kind, name, about, sort) values
  ('global', 'Global chat', 'Everyone in the hub', 0),
  ('global', 'Trade ideas', 'Setups you are watching, with your chart', 1),
  ('global', 'Wins and lessons', 'What worked and what did not', 2),
  ('global', 'Help', 'Ask anything about trading or the app', 3);
