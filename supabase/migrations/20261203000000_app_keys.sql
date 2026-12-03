-- The phone app's key. When you log in, Tab & Tick's iPhone or Android app is given a key
-- of its own (see giveAppSiriKey in tasks.js), made as Siri's are. As well as adding a
-- task for Siri, an app's key lets the home-screen widget show one of your lists and
-- tick its tasks (supabase/functions/widget). A key for the Siri shortcut still only
-- adds tasks.

alter table public.voice_keys add column app boolean not null default false;

-- Keys made by the app before now
update public.voice_keys set app = true where label in ('iPhone app', 'Android app');

grant select (app) on public.voice_keys to authenticated;

drop function public.make_voice_key(text, text);

create function public.make_voice_key(tasklist text default null, label text default null, app boolean default false) returns json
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
  insert into public.voice_keys (user_id, hash, tasklist, label, app)
  values (me, encode(extensions.digest(k, 'sha256'), 'hex'), nullif(tasklist, ''), nullif(left(label, 40), ''), coalesce(app, false))
  returning id into made;
  return json_build_object('id', made, 'key', k);
end;
$$;

revoke all on function public.make_voice_key(text, text, boolean) from public, anon;
grant execute on function public.make_voice_key(text, text, boolean) to authenticated;
