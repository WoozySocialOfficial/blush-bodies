begin;

create function app_private.check_workspace_drafts()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not new.data ? 'draftPlans' then
    if tg_op = 'UPDATE' and jsonb_typeof(old.data -> 'draftPlans') = 'array'
      and jsonb_array_length(old.data -> 'draftPlans') > 1 then
      raise exception 'Update the app to save a workspace with multiple drafts' using errcode = '22023';
    end if;
    return new;
  end if;

  if jsonb_typeof(new.data -> 'draftPlans') is distinct from 'array' then
    raise exception 'Workspace drafts are invalid' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.data -> 'draftPlans') as draft(item)
    where not app_private.workspace_plan_valid(item) or item ->> 'status' <> 'draft'
  ) or exists (
    select 1 from jsonb_array_elements(new.data -> 'draftPlans') as draft(item)
    group by item ->> 'id' having count(*) > 1
  ) then
    raise exception 'Workspace drafts are invalid' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function app_private.check_workspace_drafts() from public, anon, authenticated;

create trigger check_workspace_drafts before insert or update of data on public.workspace_state
for each row execute function app_private.check_workspace_drafts();

commit;
