-- Everything a profile syncs, one row per trade, system, journal day, setting or picture.
-- A deleted record keeps its last contents, so a mistake can still be undone by hand.
create table public.sync_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (length(kind) <= 40),
  id text not null check (length(id) <= 1000),
  data text check (octet_length(data) <= 8000000),
  deleted boolean not null default false,
  rev bigint not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
create unique index sync_records_rev on public.sync_records (user_id, rev);

-- The number of a profile's newest change. Its row lock puts changes in order, so a device
-- that has read up to a number can never miss one before it.
create table public.sync_heads (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  rev bigint not null default 0
);

alter table public.sync_records enable row level security;
alter table public.sync_heads enable row level security;

create policy "Own records only" on public.sync_records for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own head only" on public.sync_heads for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.sync_records, public.sync_heads from anon, authenticated;
grant select, insert, update on public.sync_records, public.sync_heads to authenticated;

-- Saves changes that were based on the newest version, and answers with their new numbers.
-- A change based on an older version is refused with a null, so the device merges first.
create function public.push_changes(changes jsonb)
returns table (kind text, id text, rev bigint)
language plpgsql security invoker set search_path = ''
as $$
declare
  me uuid := auth.uid();
  head bigint;
  item jsonb;
  known bigint;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  insert into public.sync_heads (user_id) values (me) on conflict do nothing;
  select h.rev into head from public.sync_heads h where h.user_id = me for update;

  for item in select value from jsonb_array_elements(changes) loop
    kind := item ->> 'kind';
    id := item ->> 'id';
    select r.rev into known from public.sync_records r where r.user_id = me and r.kind = push_changes.kind and r.id = push_changes.id;
    if coalesce(known, 0) <> (item ->> 'rev')::bigint then
      rev := null;
    else
      head := head + 1;
      rev := head;
      insert into public.sync_records as r (user_id, kind, id, data, deleted, rev)
      values (me, push_changes.kind, push_changes.id, item ->> 'data', item ->> 'data' is null, head)
      on conflict on constraint sync_records_pkey do update set
        data = coalesce(excluded.data, r.data), deleted = excluded.deleted, rev = excluded.rev, updated_at = now();
    end if;
    return next;
  end loop;

  update public.sync_heads h set rev = head where h.user_id = me;
end $$;

-- The changes after a number, oldest first, about 4 MB at a time. An empty answer means there are no more.
create function public.pull_changes(after bigint)
returns table (kind text, id text, data text, rev bigint)
language sql stable security invoker set search_path = ''
as $$
  select s.kind, s.id, s.data, s.rev
  from (
    select r.*, sum(coalesce(octet_length(r.data), 0)) over (order by r.rev rows between unbounded preceding and 1 preceding) as before
    from (
      select n.kind, n.id, n.rev, case when n.deleted then null else n.data end as data
      from public.sync_records n
      where n.user_id = (select auth.uid()) and n.rev > after
      order by n.rev limit 500
    ) r
  ) s
  where coalesce(s.before, 0) < 4000000
  order by s.rev
$$;

revoke execute on function public.push_changes(jsonb), public.pull_changes(bigint) from public, anon;
grant execute on function public.push_changes(jsonb), public.pull_changes(bigint) to authenticated;
