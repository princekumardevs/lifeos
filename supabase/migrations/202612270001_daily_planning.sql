begin;

alter table public.tasks
  add column description text check (length(description) between 1 and 2000 and description ~ '[^[:space:]]'),
  add column priority text not null default 'none' check (priority in ('none','low','medium','high','urgent')),
  add column category text check (length(category) between 1 and 40 and category ~ '[^[:space:]]' and category !~ E'[\\r\\n]');

-- Every accepted write advances this transactionally. It brackets multi-page reads.
alter table life_private.owner add column revision bigint not null default 0;

create table public.task_activity (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id),
  task_id uuid not null references public.tasks(id),
  kind text not null check (kind in ('completed','reopened','rescheduled')),
  occurred_at timestamptz not null,
  old_plan date, old_time text, new_plan date, new_time text
);
create index activity_by_task on public.task_activity(task_id, occurred_at desc, id desc);
create index completions_by_day on public.task_activity(occurred_at) where kind='completed';

-- The only historical transition evidenced by the old schema.
insert into public.task_activity(owner_id,task_id,kind,occurred_at)
  select owner_id,id,'completed',completed_at from public.tasks where done and completed_at is not null;

create table public.daily_focus (
  owner_id uuid not null references auth.users(id),
  day date not null,
  task_ids uuid[] not null check (cardinality(task_ids) <= 3 and array_position(task_ids,null) is null
    and task_ids[1] <> task_ids[2] and task_ids[1] <> task_ids[3] and task_ids[2] <> task_ids[3]),
  version integer not null check(version > 0),
  primary key(owner_id,day)
);
alter table public.task_activity enable row level security;
alter table public.daily_focus enable row level security;
revoke all on public.task_activity,public.daily_focus from public,anon,authenticated;
revoke all on sequence public.task_activity_id_seq from public,anon,authenticated;
grant select on public.task_activity,public.daily_focus to authenticated;
create policy read_own on public.task_activity for select to authenticated
  using (owner_id=(select auth.uid()) and (select public.life_owner()));
create policy read_own on public.daily_focus for select to authenticated
  using (owner_id=(select auth.uid()) and (select public.life_owner()));

create or replace function public.save_task(item jsonb, request_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid(); v int:=(item->>'version')::int; k uuid:=(item->>'id')::uuid;
  d boolean:=(item->>'done')::boolean; p date:=(item->>'planned')::date;
  previous public.tasks%rowtype; stamp timestamptz:=clock_timestamp();
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  insert into life_private.receipts values(u,request_id,item,now()) on conflict do nothing;
  if not found then
    if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=item) then return true; end if;
    raise exception 'Request mismatch' using errcode='40001';
  end if;
  if not (item ?& array['id','version','title','done','planned','time','cutoff','deadline'])
    or jsonb_typeof(item->'title') <> 'string' or jsonb_typeof(item->'done') <> 'boolean'
    or jsonb_typeof(item->'version') <> 'number' or length(item->>'title') > 120 or (item->>'title') !~ '[^[:space:]]'
    or jsonb_typeof(item->'description') not in ('string','null')
    or jsonb_typeof(item->'category') not in ('string','null')
    or jsonb_typeof(item->'priority') <> 'string'
    or (item->>'planned') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or (item->>'cutoff') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    then raise exception 'Invalid task' using errcode='22023'; end if;
  if v=0 then
    insert into public.tasks(id,owner_id,title,planned,time,cutoff,deadline,done,completed_at,version,description,priority,category)
    values(k,u,item->>'title',p,item->>'time',(item->>'cutoff')::date,item->>'deadline',d,
      case when d then stamp end,1,item->>'description',coalesce(item->>'priority','none'),item->>'category')
    on conflict do nothing;
    if not found then raise exception 'Stale edit' using errcode='40001'; end if;
  else
    select * into previous from public.tasks where id=k and owner_id=u and version=v for update;
    if not found then raise exception 'Stale edit' using errcode='40001'; end if;
    update public.tasks set title=item->>'title',planned=p,time=item->>'time',
      cutoff=(item->>'cutoff')::date,deadline=item->>'deadline',done=d,
      completed_at=case when d then coalesce(completed_at,stamp) end,version=v+1,updated_at=stamp,
      description=case when item ? 'description' then item->>'description' else description end,
      priority=case when item ? 'priority' then item->>'priority' else priority end,
      category=case when item ? 'category' then item->>'category' else category end
      where id=k and owner_id=u;
    if (previous.planned,previous.time) is distinct from (p,item->>'time') then
      insert into public.task_activity(owner_id,task_id,kind,occurred_at,old_plan,old_time,new_plan,new_time)
        values(u,k,'rescheduled',stamp,previous.planned,previous.time,p,item->>'time');
    end if;
  end if;
  if d <> coalesce(previous.done,false) then
    insert into public.task_activity(owner_id,task_id,kind,occurred_at)
      values(u,k,case when d then 'completed' else 'reopened' end,stamp);
  end if;
  update life_private.owner set revision=revision+1 where uid=u;
  return true;
end $$;

create function public.save_focus(item jsonb, request_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid(); v int:=(item->>'version')::int; k uuid:=(item->>'task_id')::uuid;
  target date:=(item->>'day')::date; selected boolean:=(item->>'selected')::boolean;
  payload_key jsonb:=jsonb_build_object('focus',item);
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  insert into life_private.receipts values(u,request_id,payload_key,now()) on conflict do nothing;
  if not found then
    if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=payload_key) then return true; end if;
    raise exception 'Request mismatch' using errcode='40001';
  end if;
  if target is distinct from (clock_timestamp() at time zone 'Asia/Kolkata')::date
    or (item->>'day') <> to_char(target,'YYYY-MM-DD') or jsonb_typeof(item->'version') <> 'number'
    or selected is null or jsonb_typeof(item->'selected') <> 'boolean'
    or not exists(select 1 from public.tasks where id=k and owner_id=u and (not selected or not done))
    then raise exception 'Refresh focus' using errcode='40001'; end if;
  if v=0 and selected then
    insert into public.daily_focus values(u,target,array[k],1) on conflict do nothing;
  else
    update public.daily_focus set version=version+1,
      task_ids=case when selected then array_append(task_ids,k) else array_remove(task_ids,k) end
      where owner_id=u and day=target and version=v and selected <> (k=any(task_ids))
        and (not selected or cardinality(task_ids)<3);
  end if;
  if not found then raise exception 'Refresh focus' using errcode='40001'; end if;
  update life_private.owner set revision=revision+1 where uid=u;
  return true;
end $$;

create function public.planner_revision() returns text language sql stable security definer set search_path='' as $$
  select revision::text from life_private.owner where uid=auth.uid()
$$;

-- Invoker functions use the same RLS policies as direct SELECT.
create function public.planner_day(target date) returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'revision',public.planner_revision(),
    'day',target,
    'focus',coalesce((select jsonb_build_object('ids',task_ids,'version',version)
      from public.daily_focus where day=target),'{"ids":[],"version":0}'::jsonb),
    'finished',coalesce((select jsonb_agg(jsonb_build_object('item',to_jsonb(t)-'owner_id'-'updated_at'-'completed_at','at',e.at)
      order by e.at desc,t.id)
      from (select task_id,max(occurred_at) as at from public.task_activity
        where kind='completed' and occurred_at >= (target::timestamp at time zone 'Asia/Kolkata')
        and occurred_at < ((target+1)::timestamp at time zone 'Asia/Kolkata') group by task_id) e
      join public.tasks t on t.id=e.task_id),'[]'::jsonb))
$$;

create function public.search_completed(term text, importance text, label text, plan text, schedule text, today date)
returns setof public.tasks language sql stable security invoker set search_path='' as $$
  select t.* from public.tasks t where t.done
    and (term='' or strpos(lower(t.title),lower(term))>0 or strpos(lower(t.description),lower(term))>0)
    and (importance='' or priority=importance) and (label='' or lower(category)=lower(label))
    and case plan when '' then true when 'planned' then planned is not null else planned is null end
    and case schedule when '' then true when 'upcoming' then planned>today or cutoff>today else false end
$$;

revoke all on function public.save_task(jsonb,uuid),public.save_focus(jsonb,uuid),public.planner_revision(),
  public.planner_day(date),public.search_completed(text,text,text,text,text,date) from public,anon,authenticated;
grant execute on function public.save_task(jsonb,uuid),public.save_focus(jsonb,uuid),public.planner_revision(),
  public.planner_day(date),public.search_completed(text,text,text,text,text,date) to authenticated;
commit;
