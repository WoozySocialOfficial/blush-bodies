begin;

create schema app_private;
revoke all on schema app_private from public, anon;
grant usage on schema app_private to authenticated;

-- Policies retain their references when the functions move to an internal schema.
alter function public.is_workspace_member(uuid) set schema app_private;
alter function public.is_workspace_owner(uuid) set schema app_private;
alter function public.shares_workspace(uuid) set schema app_private;
alter function public.handle_new_user() set schema app_private;
alter function app_private.is_workspace_member(uuid) set search_path = '';
alter function app_private.is_workspace_owner(uuid) set search_path = '';
alter function app_private.shares_workspace(uuid) set search_path = '';
alter function app_private.handle_new_user() set search_path = '';

revoke all on function app_private.is_workspace_member(uuid),
  app_private.is_workspace_owner(uuid), app_private.shares_workspace(uuid),
  app_private.handle_new_user() from public, anon, authenticated;
grant execute on function app_private.is_workspace_member(uuid),
  app_private.is_workspace_owner(uuid), app_private.shares_workspace(uuid) to authenticated;

revoke all on public.profiles, public.workspaces, public.workspace_members,
  public.workspace_state, public.workspace_invites from public, anon, authenticated;
grant select on public.profiles, public.workspaces, public.workspace_members,
  public.workspace_state, public.workspace_invites to authenticated;
grant update (full_name, updated_at) on public.profiles to authenticated;
grant update (name) on public.workspaces to authenticated;
grant insert (workspace_id, user_id, role), update (role), delete
  on public.workspace_members to authenticated;
grant insert (workspace_id, created_by, expires_at), delete on public.workspace_invites to authenticated;

-- Reject revoked sessions and keep recovery sessions limited to resetting credentials.
create function app_private.has_active_session()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.sessions session
    join auth.users account on account.id = session.user_id
    where session.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and session.user_id = auth.uid()
      and not coalesce(auth.jwt() -> 'amr' @> '[{"method":"recovery"}]'::jsonb, false)
      and (session.not_after is null or session.not_after > now())
      and account.email_confirmed_at is not null
      and not account.is_anonymous
      and account.deleted_at is null
      and (account.banned_until is null or account.banned_until <= now())
  );
$$;
revoke all on function app_private.has_active_session() from public, anon, authenticated;
grant execute on function app_private.has_active_session() to authenticated;

create policy "Active session required" on public.profiles as restrictive
  for all to authenticated using ((select app_private.has_active_session()));
create policy "Active session required" on public.workspaces as restrictive
  for all to authenticated using ((select app_private.has_active_session()));
create policy "Active session required" on public.workspace_members as restrictive
  for all to authenticated using ((select app_private.has_active_session()));
create policy "Active session required" on public.workspace_state as restrictive
  for all to authenticated using ((select app_private.has_active_session()));
create policy "Active session required" on public.workspace_invites as restrictive
  for all to authenticated using ((select app_private.has_active_session()));

-- Keep validation, revision checks, and deletion cleanup in the existing functions.
alter function public.save_workspace_state(uuid, bigint, jsonb) set schema app_private;
alter function public.accept_workspace_invite(text) set schema app_private;
alter function public.delete_my_account() set schema app_private;
revoke all on function app_private.save_workspace_state(uuid, bigint, jsonb),
  app_private.accept_workspace_invite(text), app_private.delete_my_account()
  from public, anon, authenticated;

create function public.save_workspace_state(p_workspace_id uuid, p_expected_revision bigint, p_data jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_active_session() then
    raise exception 'Sign in to save workspace changes' using errcode = '42501';
  end if;
  return app_private.save_workspace_state(p_workspace_id, p_expected_revision, p_data);
end;
$$;

create function public.accept_workspace_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_active_session() then
    raise exception 'Sign in to accept an invitation' using errcode = '42501';
  end if;
  return app_private.accept_workspace_invite(p_token);
end;
$$;

create function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_active_session()
     or not coalesce(auth.jwt() -> 'amr' @> '[{"method":"password"}]'::jsonb, false)
     or not exists (
       select 1 from auth.sessions
       where id = nullif(auth.jwt() ->> 'session_id', '')::uuid
         and user_id = auth.uid()
         and created_at >= now() - interval '5 minutes'
     ) then
    raise exception 'Confirm your current password to delete your account' using errcode = '42501';
  end if;
  perform app_private.delete_my_account();
end;
$$;

revoke all on function public.save_workspace_state(uuid, bigint, jsonb),
  public.accept_workspace_invite(text), public.delete_my_account() from public, anon, authenticated;
grant execute on function public.save_workspace_state(uuid, bigint, jsonb),
  public.accept_workspace_invite(text), public.delete_my_account() to authenticated;

notify pgrst, 'reload schema';
commit;
