-- Siri: "Hey Siri, add a task" runs a shortcut on your iPhone, iPad or Mac, which sends
-- what you said to the function voice with a key of yours. The key is made here, shown
-- to you once, and only its hash is kept: it can add a task to your Google Tasks and
-- nothing else, and you can remove it. See supabase/functions/voice.

create table public.voice_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  hash text not null unique,      -- sha256 of the key, in hex
  tasklist text,                  -- the Google list it adds to, unless you name one; null: your first
  label text,                     -- where it's used, if Tab & Tick made it there: 'iPhone app'
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index voice_keys_user on public.voice_keys (user_id);

alter table public.voice_keys enable row level security;
revoke all on public.voice_keys from anon, authenticated;
-- Your keys, without their hashes: to see them, change the list they add to, or remove them
grant select (id, tasklist, label, created_at, last_used_at), update (tasklist), delete on public.voice_keys to authenticated;
create policy "your own keys" on public.voice_keys for select to authenticated using (user_id = (select auth.uid()));
create policy "your own keys' list" on public.voice_keys for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "removing your own keys" on public.voice_keys for delete to authenticated using (user_id = (select auth.uid()));

-- A new key, returned this once with its id ({ id, key }). Only for someone whose Google
-- sign-in the server keeps, as that's what it adds tasks with: otherwise 'no_google'.
create function public.make_voice_key(tasklist text default null, label text default null) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  k text;
  made uuid;
begin
  if me is null then raise exception 'signed_out'; end if;
  if not exists (
    select 1 from public.google_tokens t
    where t.user_id = me or t.google_sub = public.google_sub_of(me)
  ) then raise exception 'no_google'; end if;
  if (select count(*) from public.voice_keys v where v.user_id = me) >= 10 then raise exception 'too_many'; end if;
  k := 'tt_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.voice_keys (user_id, hash, tasklist, label)
  values (me, encode(extensions.digest(k, 'sha256'), 'hex'), nullif(tasklist, ''), nullif(left(label, 40), ''))
  returning id into made;
  return json_build_object('id', made, 'key', k);
end;
$$;

revoke all on function public.make_voice_key(text, text) from public, anon;
grant execute on function public.make_voice_key(text, text) to authenticated;

-- The function voice wakes the sync when it adds to a shared list's copy, as a page does
grant execute on function public.wake_copies(uuid[]) to service_role;
