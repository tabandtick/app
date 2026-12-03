-- Deleting your account (functions/delete-account), from the app's account menu.
--
-- Before the account itself goes (auth.users, whose rows here go with it), this deletes
-- what the server keeps for it, as deleting and leaving lists do: the shared lists it
-- made, for everyone in them, whose copies in the others' Google Tasks are then removed
-- (queue_copy_removal); its place in the lists shared with it; invitations to its
-- address; its kept Google sign-in; and its Siri and widget keys. Its own Google Tasks,
-- copies of shared lists included, stay as they are, so the removals queued for it are
-- dropped. Each is its own statement, so what's queued is checked against an account
-- that's still there; deleting the account alone would queue removals for one that's
-- gone, and fail.
create function public.forget_account(u uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  mail text;
  sub text;
begin
  select lower(email) into mail from auth.users where id = u;
  sub := public.google_sub_of(u);
  delete from public.lists where owner = u;
  delete from public.list_members where user_id = u or (user_id is null and email = mail);
  delete from public.google_tokens where user_id = u or google_sub = sub;
  delete from public.voice_keys where user_id = u;
  delete from public.google_copies_to_remove where user_id = u;
end;
$$;

revoke all on function public.forget_account(uuid) from public, anon, authenticated;
grant execute on function public.forget_account(uuid) to service_role;
