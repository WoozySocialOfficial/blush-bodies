begin;

-- Keep these checks in step with isSharedWorkspaceSnapshot in src/workspaceBackup.ts.
create function app_private.workspace_fields(
  item jsonb, required jsonb, optional jsonb default '{}'::jsonb
)
returns boolean language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_typeof(item) = 'object' and not exists (
    select 1 from jsonb_each_text(required) as field(key, kind)
    where jsonb_typeof(item -> field.key) is distinct from field.kind
  ) and not exists (
    select 1 from jsonb_each_text(optional) as field(key, kind)
    where item ? field.key and jsonb_typeof(item -> field.key) is distinct from field.kind
  ), false);
$$;

create function app_private.workspace_number(value jsonb)
returns numeric language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(value) = 'number' then
    case when abs((value #>> '{}')::numeric) <= 1.7976931348623157e308
      then (value #>> '{}')::numeric end
  end;
$$;

create function app_private.workspace_list(value jsonb, kind text)
returns boolean language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(value) = 'array' then not exists (
    select 1 from jsonb_array_elements(value) as entry(item)
    where case when kind = 'number' then app_private.workspace_number(item) is null
      else jsonb_typeof(item) is distinct from kind end
  ) else false end;
$$;

create function app_private.workspace_date(value text)
returns boolean language sql immutable set search_path = ''
as $$
  select case when value ~ '^[0-9]{4}-(0[1-9]|1[0-2])-[0-9]{2}$' then
    substring(value, 9, 2)::int between 1 and case substring(value, 6, 2)::int
      when 2 then case when substring(value, 1, 4)::int % 4 = 0 and
        (substring(value, 1, 4)::int % 100 <> 0 or substring(value, 1, 4)::int % 400 = 0)
        then 29 else 28 end
      when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end
    else false end;
$$;

create function app_private.workspace_plan_valid(item jsonb)
returns boolean language plpgsql immutable set search_path = ''
as $$
begin
  if not app_private.workspace_fields(item,
    '{"id":"string","brief":"object","status":"string","version":"number","movements":"array"}',
    '{"sequenceMode":"string"}')
    or not app_private.workspace_fields(item -> 'brief',
      '{"program":"string","week":"string","day":"string","energy":"string","equipment":"array"}',
      '{"scheduledDate":"string","scheduledTime":"string"}')
    then return false;
  end if;
  return coalesce(item ->> 'status' in ('saved','draft')
    and (not item ? 'sequenceMode' or item ->> 'sequenceMode' in ('auto','manual'))
    and app_private.workspace_number(item -> 'version') >= 1
    and app_private.workspace_list(item #> '{brief,equipment}', 'string')
    and (not (item -> 'brief') ? 'scheduledDate' or app_private.workspace_date(item #>> '{brief,scheduledDate}'))
    and (not (item -> 'brief') ? 'scheduledTime' or item #>> '{brief,scheduledTime}' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    and not exists (
      select 1 from jsonb_array_elements(item -> 'movements') as movement(entry)
      where (app_private.workspace_fields(entry,
        '{"id":"string","title":"string","position":"string","phase":"string","duration":"number"}',
        '{"cue":"string","sourceMovementId":"string","imageUri":"string","pairId":"string","side":"string"}')
        and entry ->> 'phase' in ('Warm-up','Main','Cool-down')
        and app_private.workspace_number(entry -> 'duration') > 0) is not true
    ), false);
end;
$$;

create function app_private.workspace_movement_valid(item jsonb)
returns boolean language plpgsql immutable set search_path = ''
as $$
declare
  reference jsonb := item -> 'reference';
  manual jsonb := item -> 'manual';
  image jsonb := item -> 'backupImage';
begin
  if not app_private.workspace_fields(item,
    '{"id":"string","name":"string","position":"string","equipment":"string","level":"string","duration":"number","cues":"array"}',
    '{"imageUri":"string","formCheck":"string","mainLevel":"string","reviewedBy":"string","phases":"array","reference":"object","manual":"object","backupImage":"object"}')
    then return false;
  end if;
  return coalesce(app_private.workspace_number(item -> 'duration') > 0
    and app_private.workspace_list(item -> 'cues', 'string')
    and not exists (
      select 1 from jsonb_array_elements(coalesce(item -> 'phases', '[]')) as phase(entry)
      where jsonb_typeof(entry) <> 'string' or entry #>> '{}' not in ('Warm-up','Main','Cool-down')
    )
    and (reference is null or (app_private.workspace_fields(reference,
      '{"document":"string","page":"number"}', '{"reviewNote":"string"}')
      and app_private.workspace_number(reference -> 'page') is not null))
    and (manual is null or (app_private.workspace_fields(manual,
      '{"document":"string","units":"array","notes":"array","pages":"array"}',
      '{"levelNote":"string","setup":"string","movement":"string","watchPoints":"string","progressions":"string","regressions":"string","variations":"string","additionalWatchPoints":"string","muscles":"string","purpose":"string"}')
      and app_private.workspace_list(manual -> 'units', 'string')
      and app_private.workspace_list(manual -> 'notes', 'string')
      and app_private.workspace_list(manual -> 'pages', 'number')))
    and (image is null or (app_private.workspace_fields(image, '{"fileName":"string","base64":"string"}')
      and char_length(image ->> 'fileName') between 1 and 255
      and char_length(image ->> 'base64') > 0
      and char_length(image ->> 'base64') % 4 = 0
      and image ->> 'base64' ~ '^[A-Za-z0-9+/]*={0,2}$')), false);
end;
$$;

create function app_private.workspace_status_valid(value text)
returns boolean language sql immutable set search_path = ''
as $$
  select coalesce(value in ('READY','NEEDS PLAN','DRAFT','IN PROGRESS','COMPLETED','ENDED EARLY','CANCELLED'), false);
$$;

create function app_private.workspace_snapshot_valid(snapshot jsonb)
returns boolean language plpgsql immutable set search_path = ''
as $$
declare
  field text;
  item jsonb;
  completed numeric;
  total numeric;
  started numeric;
  ended numeric;
begin
  if not app_private.workspace_fields(snapshot, '{"plan":"object"}',
    '{"account":"object","savedPlans":"array","schedule":"array","libraryMovements":"array","sessionHistory":"array","recentlyDeleted":"array","deletedMovementIds":"array","favourites":"array","hasActiveDraft":"boolean","activeTeachingSession":"object"}')
    or not app_private.workspace_plan_valid(snapshot -> 'plan')
    or (snapshot ? 'account' and not app_private.workspace_fields(snapshot -> 'account', '{}',
      '{"email":"string","name":"string","role":"string","phone":"string","authUserId":"string"}'))
    or (snapshot ? 'activeTeachingSession' and not app_private.workspace_plan_valid(snapshot #> '{activeTeachingSession,plan}'))
    then return false;
  end if;

  foreach field in array array['deletedMovementIds','favourites'] loop
    if snapshot ? field and not app_private.workspace_list(snapshot -> field, 'string') then return false; end if;
  end loop;
  if exists (
    select 1 from jsonb_array_elements(coalesce(snapshot -> 'savedPlans', '[]')) as plan(entry)
    where not app_private.workspace_plan_valid(entry)
  ) or exists (
    select 1 from jsonb_array_elements(coalesce(snapshot -> 'schedule', '[]')) as booking(entry)
    where (app_private.workspace_fields(entry,
      '{"id":"string","date":"string","time":"string","status":"string","level":"string","lesson":"string"}',
      '{"classType":"string","planId":"string"}')
      and app_private.workspace_date(entry ->> 'date')
      and entry ->> 'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      and app_private.workspace_status_valid(entry ->> 'status')
      and (not entry ? 'classType' or entry ->> 'classType' in ('Mat','Reformer'))) is not true
  ) or exists (
    select 1 from jsonb_array_elements(coalesce(snapshot -> 'libraryMovements', '[]')) as movement(entry)
    where not app_private.workspace_movement_valid(entry)
  ) then return false; end if;

  for item in select value from jsonb_array_elements(coalesce(snapshot -> 'sessionHistory', '[]')) loop
    started := app_private.workspace_number(item -> 'startedAt');
    ended := app_private.workspace_number(item -> 'endedAt');
    completed := app_private.workspace_number(item -> 'completed');
    total := app_private.workspace_number(item -> 'total');
    if (app_private.workspace_fields(item, '{}', '{"notes":"string","planId":"string","program":"string","scheduledClassId":"string"}')
      and ended >= started and total > 0 and total = trunc(total)
      and completed between 0 and total and completed = trunc(completed)
      and app_private.workspace_number(item -> 'plannedSeconds') > 0
      and app_private.workspace_number(item -> 'actualSeconds') >= 0) is not true
      then return false; end if;
  end loop;

  for item in select value from jsonb_array_elements(coalesce(snapshot -> 'recentlyDeleted', '[]')) loop
    if not app_private.workspace_fields(item, '{"id":"string","kind":"string","deletedAt":"number"}')
      or app_private.workspace_number(item -> 'deletedAt') is null then return false; end if;
    case item ->> 'kind'
      when 'movement' then
        if not app_private.workspace_movement_valid(item -> 'movement') then return false; end if;
      when 'plan', 'draft' then
        if not app_private.workspace_plan_valid(item -> 'plan')
          or jsonb_typeof(item -> 'assignments') is distinct from 'array' then return false; end if;
        if exists (
          select 1 from jsonb_array_elements(item -> 'assignments') as assignment(entry)
          where not app_private.workspace_fields(entry, '{"id":"string","status":"string"}')
            or not app_private.workspace_status_valid(entry ->> 'status')
        ) then return false; end if;
      else return false;
    end case;
  end loop;
  return true;
end;
$$;

create table app_private.workspace_previous_state (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  data jsonb not null,
  revision bigint not null,
  updated_at timestamptz not null
);

revoke all on app_private.workspace_previous_state from public, anon, authenticated;
alter table app_private.workspace_previous_state enable row level security;

create or replace function app_private.save_workspace_state(
  p_workspace_id uuid, p_expected_revision bigint, p_data jsonb
)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  previous public.workspace_state%rowtype;
  snapshot jsonb;
  previous_snapshot jsonb;
  next_revision bigint;
begin
  perform 1 from public.workspace_members
  where workspace_id = p_workspace_id and user_id = actor
  for key share;
  if not found then raise exception 'Workspace access denied' using errcode = '42501'; end if;

  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'Workspace data is invalid' using errcode = '22023';
  end if;
  if octet_length(p_data::text) > 8388608 then
    raise exception 'Workspace data exceeds the 8 MB sync limit' using errcode = '22023';
  end if;
  snapshot := jsonb_set(p_data, '{account}', '{}'::jsonb);
  if not app_private.workspace_snapshot_valid(snapshot) then
    raise exception 'Workspace data is invalid' using errcode = '22023';
  end if;

  select * into previous from public.workspace_state where workspace_id = p_workspace_id for update;
  if not found or previous.revision is distinct from p_expected_revision then
    raise exception 'Workspace changed on another device';
  end if;
  if jsonb_typeof(previous.data) = 'object' and octet_length(previous.data::text) <= 8388608 then
    previous_snapshot := jsonb_set(previous.data, '{account}', '{}'::jsonb);
  end if;
  if previous_snapshot is distinct from snapshot
    and app_private.workspace_snapshot_valid(previous_snapshot) then
    insert into app_private.workspace_previous_state (workspace_id, data, revision, updated_at)
    values (p_workspace_id, previous_snapshot, previous.revision, previous.updated_at)
    on conflict (workspace_id) do update
    set data = excluded.data, revision = excluded.revision, updated_at = excluded.updated_at;
  end if;

  update public.workspace_state
  set data = snapshot, revision = revision + 1, updated_by = actor, updated_at = now()
  where workspace_id = p_workspace_id
  returning revision into next_revision;
  return next_revision;
end;
$$;

create function app_private.require_remaining_workspace_owner()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.role = 'owner' and new.workspace_id = old.workspace_id then return null; end if;
  -- Serialize removals even when different owners are removed by concurrent transactions.
  update public.workspaces set updated_at = updated_at where id = old.workspace_id;
  if found and not exists (
    select 1 from public.workspace_members where workspace_id = old.workspace_id and role = 'owner'
  ) then
    -- Account deletion may leave an empty workspace whose original creator already left.
    if not exists (select 1 from auth.users where id = old.user_id)
      and not exists (select 1 from public.workspace_members where workspace_id = old.workspace_id) then
      delete from public.workspaces where id = old.workspace_id;
      return null;
    end if;
    raise exception 'Transfer ownership before removing the last workspace owner' using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger require_remaining_workspace_owner
after delete or update on public.workspace_members
deferrable initially deferred for each row when (old.role = 'owner')
execute function app_private.require_remaining_workspace_owner();

-- Cap outstanding invites. Accepted invites retain their historical timestamps.
update public.workspace_invites set expires_at = created_at + interval '7 days'
where accepted_at is null and expires_at > created_at + interval '7 days';

create function app_private.check_workspace_invite_expiry()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.expires_at <= new.created_at or new.expires_at > new.created_at + interval '7 days' then
    raise exception 'Workspace invites must expire within seven days' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_workspace_invite_expiry before insert or update of expires_at, created_at
on public.workspace_invites for each row execute function app_private.check_workspace_invite_expiry();

revoke all on function app_private.workspace_fields(jsonb,jsonb,jsonb), app_private.workspace_number(jsonb),
  app_private.workspace_list(jsonb,text), app_private.workspace_date(text), app_private.workspace_plan_valid(jsonb),
  app_private.workspace_movement_valid(jsonb), app_private.workspace_status_valid(text),
  app_private.workspace_snapshot_valid(jsonb), app_private.require_remaining_workspace_owner(),
  app_private.check_workspace_invite_expiry() from public, anon, authenticated;

commit;
