-- Workspace writes remain revisioned, but only authenticated members may write
-- a well-formed snapshot. Keep personal profile data out of shared snapshots.
create or replace function public.save_workspace_state(
  p_workspace_id uuid,
  p_expected_revision bigint,
  p_data jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  next_revision bigint;
  entry jsonb;
begin
  perform 1 from public.workspace_members
  where workspace_id = p_workspace_id and user_id = actor
  for key share;
  if not found then
    raise exception 'Workspace access denied' using errcode = '42501';
  end if;

  if jsonb_typeof(p_data) is distinct from 'object'
     or jsonb_typeof(p_data -> 'plan') is distinct from 'object'
     or jsonb_typeof(p_data -> 'savedPlans') is distinct from 'array'
     or jsonb_typeof(p_data -> 'schedule') is distinct from 'array'
     or jsonb_typeof(p_data -> 'libraryMovements') is distinct from 'array'
     or exists (
       select 1 from unnest(array['sessionHistory', 'favourites', 'deletedMovementIds', 'recentlyDeleted']) as fields(name)
       where p_data ? name and jsonb_typeof(p_data -> name) <> 'array'
     )
     or (p_data ? 'hasActiveDraft' and jsonb_typeof(p_data -> 'hasActiveDraft') <> 'boolean')
     or (p_data ? 'activeTeachingSession' and
       (jsonb_typeof(p_data -> 'activeTeachingSession') <> 'object' or
        jsonb_typeof(p_data #> '{activeTeachingSession,plan}') is distinct from 'object')) then
    raise exception 'Workspace data is invalid' using errcode = '22023';
  end if;

  for entry in
    select p_data -> 'plan'
    union all select value from jsonb_array_elements(p_data -> 'savedPlans')
    union all select p_data #> '{activeTeachingSession,plan}' where p_data ? 'activeTeachingSession'
  loop
    if jsonb_typeof(entry) is distinct from 'object'
       or jsonb_typeof(entry -> 'id') is distinct from 'string'
       or jsonb_typeof(entry #> '{brief,program}') is distinct from 'string'
       or jsonb_typeof(entry #> '{brief,equipment}') is distinct from 'array'
       or jsonb_typeof(entry -> 'movements') is distinct from 'array' then
      raise exception 'Workspace plan is invalid' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_array_elements(entry #> '{brief,equipment}') as equipment(value)
      where jsonb_typeof(value) <> 'string'
    ) or exists (
      select 1 from jsonb_array_elements(entry -> 'movements') as movements(value)
      where jsonb_typeof(value -> 'id') is distinct from 'string'
         or jsonb_typeof(value -> 'title') is distinct from 'string'
         or (value ->> 'phase') is null
         or (value ->> 'phase') not in ('Warm-up', 'Main', 'Cool-down')
         or case when jsonb_typeof(value -> 'duration') = 'number'
            then (value ->> 'duration')::numeric <= 0 else true end
    ) then
      raise exception 'Workspace movements are invalid' using errcode = '22023';
    end if;
  end loop;

  if exists (
    select 1 from jsonb_array_elements(p_data -> 'schedule') as bookings(value)
    where jsonb_typeof(value -> 'id') is distinct from 'string'
       or coalesce(value ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
       or coalesce(value ->> 'time', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       or coalesce(value ->> 'status', '') not in
         ('READY', 'NEEDS PLAN', 'DRAFT', 'IN PROGRESS', 'COMPLETED', 'ENDED EARLY', 'CANCELLED')
       or (value ? 'classType' and coalesce(value ->> 'classType', '') not in ('Mat', 'Reformer'))
  ) or exists (
    select 1 from jsonb_array_elements(p_data -> 'libraryMovements') as library(value)
    where jsonb_typeof(value -> 'id') is distinct from 'string'
       or jsonb_typeof(value -> 'name') is distinct from 'string'
       or jsonb_typeof(value -> 'equipment') is distinct from 'string'
       or jsonb_typeof(value -> 'cues') is distinct from 'array'
  ) then
    raise exception 'Workspace schedule or library is invalid' using errcode = '22023';
  end if;

  update public.workspace_state
  set data = jsonb_set(p_data, '{account}', '{}'::jsonb),
      revision = revision + 1,
      updated_by = actor,
      updated_at = now()
  where workspace_id = p_workspace_id and revision = p_expected_revision
  returning revision into next_revision;

  if next_revision is null then
    raise exception 'Workspace changed on another device';
  end if;
  return next_revision;
end;
$$;

-- Older clients expect the account property to be present. An empty object
-- keeps the saved snapshot readable while the profile comes from Auth.
update public.workspace_state
set data = jsonb_set(data, '{account}', '{}'::jsonb),
    revision = revision + 1,
    updated_at = now()
where jsonb_typeof(data) = 'object'
  and data ? 'account' and data -> 'account' is distinct from '{}'::jsonb;

create or replace function public.accept_workspace_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  selected_invite public.workspace_invites%rowtype;
begin
  if actor is null then
    raise exception 'Sign in to accept an invitation' using errcode = '42501';
  end if;
  select * into selected_invite from public.workspace_invites
  where token = p_token and accepted_at is null and expires_at > now()
  for update;
  if not found then
    raise exception 'Invite is invalid or expired';
  end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (selected_invite.workspace_id, actor, selected_invite.role)
  on conflict (workspace_id, user_id) do nothing;

  update public.workspace_invites set accepted_at = now(), accepted_by = actor
  where id = selected_invite.id;
  return selected_invite.workspace_id;
end;
$$;

revoke all on function public.save_workspace_state(uuid, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.accept_workspace_invite(text) from public, anon, authenticated;
grant execute on function public.save_workspace_state(uuid, bigint, jsonb) to authenticated;
grant execute on function public.accept_workspace_invite(text) to authenticated;

revoke insert, update, delete on public.workspace_state from public, anon, authenticated;
revoke update on public.workspaces from public, anon, authenticated;
grant update (name) on public.workspaces to authenticated;
