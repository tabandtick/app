-- Live channels. While a shared list is open, its people's pages tell each other of
-- each change as it's made (Realtime broadcast), ahead of the sync, which takes a few
-- seconds to reach everyone's Google Tasks. Each list has one, 'live:<list id>', and
-- it's private: only the list's people may listen or speak on it. (Realtime keeps
-- private and public channels apart, so joining it as a public one hears nothing.)

create function public.live_member(topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when topic ~ '^live:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_member(substr(topic, 6)::uuid)
    else false
  end;
$$;

revoke all on function public.live_member(text) from public, anon;
grant execute on function public.live_member(text) to authenticated;

create policy "a list's people hear its live channel" on realtime.messages
  for select to authenticated using (public.live_member(realtime.topic()));

create policy "a list's people speak on its live channel" on realtime.messages
  for insert to authenticated with check (public.live_member(realtime.topic()));
