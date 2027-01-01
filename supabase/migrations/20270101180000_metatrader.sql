-- Trades that the MetaTrader add-on sends, kept until every device of the profile has read them.
-- The add-on has no sign-in. It shows a code that the app made, and only the hash of that code is kept here.
create table public.metatrader_links (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  code_hash bytea not null unique,
  created_at timestamptz not null default now(),
  last_push timestamptz
);
create table public.metatrader_trades (
  user_id uuid not null references public.metatrader_links (user_id) on delete cascade,
  account text not null check (length(account) <= 40),
  id text not null check (length(id) <= 40),
  data jsonb not null check (octet_length(data::text) <= 2000),
  rev bigint generated always as identity,
  primary key (user_id, account, id)
);
create index metatrader_trades_rev on public.metatrader_trades (user_id, rev);

alter table public.metatrader_links enable row level security;
alter table public.metatrader_trades enable row level security;
revoke all on public.metatrader_links, public.metatrader_trades from anon, authenticated;
create policy "Own link only" on public.metatrader_links for select to authenticated using (user_id = (select auth.uid()));
create policy "Own trades only" on public.metatrader_trades for select to authenticated using (user_id = (select auth.uid()));
grant select on public.metatrader_links, public.metatrader_trades to authenticated;

-- Starts or replaces the code of the profile that is signed in. An old code stops working at once. Null disconnects.
create function public.metatrader_link(code text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if code is null then
    delete from public.metatrader_links where user_id = auth.uid();
    return;
  end if;
  if code !~ '^[A-Za-z0-9]{32,64}$' then raise exception 'Bad code' using errcode = '22023'; end if;
  insert into public.metatrader_links (user_id, code_hash) values (auth.uid(), pg_catalog.sha256(convert_to(code, 'UTF8')))
  on conflict (user_id) do update set code_hash = excluded.code_hash, created_at = now(), last_push = null;
end $$;

-- Called by the add-on. A trade that did not change keeps its number, so devices do not read it again.
create function public.metatrader_push(code text, account text, trades jsonb)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid;
begin
  -- The lock puts pushes in order, so a device that has read up to a number can never miss one before it
  update public.metatrader_links l set last_push = now()
  where l.code_hash = pg_catalog.sha256(convert_to(metatrader_push.code, 'UTF8')) returning l.user_id into me;
  if me is null then raise exception 'Unknown code' using errcode = '42501'; end if;
  if jsonb_typeof(trades) <> 'array' or jsonb_array_length(trades) > 200 then raise exception 'Too many trades at once' using errcode = '22023'; end if;
  if (select count(*) from public.metatrader_trades t where t.user_id = me) > 20000 then raise exception 'Too many trades' using errcode = '54000'; end if;

  delete from public.metatrader_trades t using jsonb_array_elements(trades) n
  where t.user_id = me and t.account = metatrader_push.account and t.id = n.value ->> 'id' and t.data <> n.value;
  insert into public.metatrader_trades (user_id, account, id, data)
  select distinct on (n.value ->> 'id') me, metatrader_push.account, n.value ->> 'id', n.value from jsonb_array_elements(trades) n
  on conflict do nothing;
  return jsonb_array_length(trades);
end $$;

revoke execute on function public.metatrader_link(text), public.metatrader_push(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.metatrader_link(text) to authenticated;
grant execute on function public.metatrader_push(text, text, jsonb) to anon, authenticated;
