begin;

-- The existing global task key alone cannot enforce ownership on a link.
create unique index tasks_owner_id on public.tasks(owner_id,id);

create table public.goals (
  owner_id uuid references auth.users(id), id uuid,
  name text not null check(length(name) between 1 and 120 and name ~ '[^[:space:]]'),
  description text check(length(description) between 1 and 2000 and description ~ '[^[:space:]]'),
  why text check(length(why) between 1 and 1000 and why ~ '[^[:space:]]'),
  category text not null check(length(category) between 1 and 40 and category ~ '[^[:space:]]'),
  start date not null check(start between date '0001-01-01' and date '9999-12-31'),
  due date check(due between start and date '9999-12-31'),
  position integer not null check(position between 0 and 9999),
  kind text not null, baseline numeric, target numeric,
  unit text check(length(unit) between 1 and 24 and unit ~ '[^[:space:]]'),
  archived boolean not null default false, version integer not null default 1 check(version>0),
  primary key(owner_id,id),
  check ((kind='milestone' and baseline is null and target is null and unit is null) or
    (kind='numeric' and baseline is not null and target is not null and unit is not null and baseline<>target
      and abs(baseline)<=1e9 and abs(target)<=1e9 and baseline=round(baseline,3) and target=round(target,3)))
);
create table public.goal_milestones (
  owner_id uuid, goal_id uuid, step uuid,
  name text not null check(length(name) between 1 and 120 and name ~ '[^[:space:]]'),
  due date check(due between date '0001-01-01' and date '9999-12-31'),
  position integer not null check(position between 0 and 9999),
  archived boolean not null default false,
  events jsonb not null default '[]' check(jsonb_typeof(events)='array'),
  primary key(owner_id,goal_id,step),
  foreign key(owner_id,goal_id) references public.goals
);
-- Corrections append a revision of the same entry. seq is the parent version at write time.
create table public.goal_observations (
  owner_id uuid, goal_id uuid, entry uuid not null, seq integer check(seq>1),
  day date not null check(day between date '0001-01-01' and date '9999-12-31'),
  value numeric not null check(abs(value)<=1e9 and value=round(value,3)),
  note text check(length(note) between 1 and 1000 and note ~ '[^[:space:]]'),
  at timestamptz not null default clock_timestamp(),
  primary key(owner_id,goal_id,seq),
  foreign key(owner_id,goal_id) references public.goals
);
create table public.goal_links (
  owner_id uuid not null, goal_id uuid not null, task_id uuid, habit_id uuid,
  check(num_nonnulls(task_id,habit_id)=1),
  unique nulls not distinct(owner_id,goal_id,task_id,habit_id),
  foreign key(owner_id,goal_id) references public.goals,
  foreign key(owner_id,task_id) references public.tasks(owner_id,id),
  foreign key(owner_id,habit_id) references public.habits(owner_id,id)
);
create table public.goal_visions (
  owner_id uuid references auth.users(id), year integer check(year between 1 and 9999),
  statement text check(length(statement) between 1 and 1000 and statement ~ '[^[:space:]]'),
  version integer not null check(version>0), primary key(owner_id,year)
);

do $$
declare t text;
begin
  foreach t in array array['goals','goal_milestones','goal_observations','goal_links','goal_visions'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy read_own on public.%I for select to authenticated
      using(owner_id=(select auth.uid()) and (select public.life_owner()))',t);
  end loop;
end $$;

create function public.save_goal(item jsonb, request_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid(); envelope jsonb:=jsonb_build_object('goal',item);
  op text:=item->>'action'; k uuid; v integer; s uuid; y integer;
  g public.goals%rowtype; d date; due_day date; field text;
  task_key uuid; habit_key uuid;
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  insert into life_private.receipts values(u,request_id,envelope,now()) on conflict do nothing;
  if not found then
    if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=envelope)
      then return true; end if;
    raise exception 'Request mismatch' using errcode='40001';
  end if;
  v:=(item->>'version')::integer;
  if v is null or v<0 or jsonb_typeof(item->'version')<>'number' or op is null
    then raise exception 'Invalid change' using errcode='22023'; end if;
  foreach field in array array['start','due','day'] loop
    if item->>field is not null and (item->>field !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or to_char((item->>field)::date,'YYYY-MM-DD')<>item->>field)
      then raise exception 'Invalid date' using errcode='22023'; end if;
  end loop;
  foreach field in array array['name','description','why','category','unit','statement','note'] loop
    if jsonb_typeof(item->field) not in ('string','null')
      then raise exception 'Invalid text' using errcode='22023'; end if;
  end loop;
  foreach field in array array['archived','linked','done','correction','edit'] loop
    if item ? field and jsonb_typeof(item->field)<>'boolean'
      then raise exception 'Invalid flag' using errcode='22023'; end if;
  end loop;
  if op='vision' then
    y:=(item->>'year')::integer;
    if not (item ? 'statement') or jsonb_typeof(item->'year') is distinct from 'number'
      then raise exception 'Invalid vision' using errcode='22023'; end if;
    if v=0 then
      insert into public.goal_visions values(u,y,item->>'statement',1) on conflict do nothing;
    else
      update public.goal_visions set statement=item->>'statement',version=v+1 where owner_id=u and year=y and version=v;
    end if;
    if not found then raise exception 'Stale vision' using errcode='40001'; end if;
    return true;
  end if;

  k:=(item->>'id')::uuid;
  select * into g from public.goals where owner_id=u and id=k for update;
  if coalesce(g.version,0)<>v or (v=0 and op<>'define') or (g.archived and op<>'archive')
    then raise exception 'Stale goal' using errcode='40001'; end if;
  due_day:=(item->>'due')::date;
  if op='define' then
    d:=(item->>'start')::date;
    if not (item ?& array['baseline','target','unit','due','why','description']) or
      jsonb_typeof(item->'baseline') not in ('number','null') or jsonb_typeof(item->'target') not in ('number','null')
      or jsonb_typeof(item->'position') is distinct from 'number'
      then raise exception 'Invalid definition' using errcode='22023'; end if;
    if v=0 then
      insert into public.goals(owner_id,id,name,description,why,category,start,due,position,kind,baseline,target,unit)
        values(u,k,item->>'name',item->>'description',item->>'why',item->>'category',d,due_day,
          (item->>'position')::integer,item->>'kind',(item->>'baseline')::numeric,(item->>'target')::numeric,item->>'unit')
        on conflict do nothing;
      if not found then raise exception 'Stale goal' using errcode='40001'; end if;
      return true;
    end if;
    if (g.start,g.kind,g.baseline,g.target,g.unit) is distinct from
       (d,item->>'kind',(item->>'baseline')::numeric,(item->>'target')::numeric,item->>'unit')
       and (exists(select from public.goal_observations where owner_id=u and goal_id=k)
         or exists(select from public.goal_milestones where owner_id=u and goal_id=k and events<>'[]'))
      then raise exception 'Measurement locked' using errcode='22023'; end if;
    update public.goals set name=item->>'name',description=item->>'description',why=item->>'why',
      category=item->>'category',start=d,due=due_day,position=(item->>'position')::integer,kind=item->>'kind',
      baseline=(item->>'baseline')::numeric,target=(item->>'target')::numeric,unit=item->>'unit'
      where owner_id=u and id=k;
  elsif op='archive' and item ? 'archived' then
    update public.goals set archived=(item->>'archived')::boolean where owner_id=u and id=k;
  elsif op='observe' and item ? 'correction' then
    d:=(item->>'day')::date; s:=(item->>'entry')::uuid;
    if g.kind<>'numeric' or d<g.start or d>(clock_timestamp() at time zone 'Asia/Kolkata')::date
      or jsonb_typeof(item->'value') is distinct from 'number'
      or (item->>'correction')::boolean<>exists(select from public.goal_observations where owner_id=u and goal_id=k and entry=s)
      then raise exception 'Invalid observation' using errcode='22023'; end if;
    insert into public.goal_observations(owner_id,goal_id,entry,seq,day,value,note)
      values(u,k,s,v+1,d,(item->>'value')::numeric,item->>'note');
  elsif op in ('milestone','complete','shelve') then
    s:=(item->>'step')::uuid;
    if op='milestone' and item ? 'edit' and jsonb_typeof(item->'position')='number' then
      if (item->>'edit')::boolean then
        update public.goal_milestones set name=item->>'name',due=due_day,position=(item->>'position')::integer
          where owner_id=u and goal_id=k and step=s and not archived;
      else
        insert into public.goal_milestones(owner_id,goal_id,step,name,due,position)
          values(u,k,s,item->>'name',due_day,(item->>'position')::integer);
      end if;
    elsif op='complete' and item ? 'done' then
      update public.goal_milestones set events=events || jsonb_build_object('done',item->'done','at',clock_timestamp())
        where owner_id=u and goal_id=k and step=s and not archived
          and coalesce((events->-1->>'done')::boolean,false)<>(item->>'done')::boolean;
    elsif op='shelve' and item ? 'archived' then
      update public.goal_milestones set archived=(item->>'archived')::boolean where owner_id=u and goal_id=k and step=s;
    else raise exception 'Invalid milestone' using errcode='22023';
    end if;
    if not found then raise exception 'Invalid milestone' using errcode='22023'; end if;
  elsif op='link' and item ? 'linked' and item->>'source' in ('task','habit') then
    if item->>'source'='task' then task_key:=(item->>'ref')::uuid;
    else habit_key:=(item->>'ref')::uuid; end if;
    if (item->>'linked')::boolean then
      insert into public.goal_links values(u,k,task_key,habit_key);
    else
      delete from public.goal_links where owner_id=u and goal_id=k and (task_id=task_key or habit_id=habit_key);
      if not found then raise exception 'Missing link' using errcode='22023'; end if;
    end if;
  else raise exception 'Invalid action' using errcode='22023';
  end if;
  update public.goals set version=v+1 where owner_id=u and id=k;
  return true;
end $$;

create function public.goal_snapshot() returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'today',(now() at time zone 'Asia/Kolkata')::date,
    'visions',coalesce((select jsonb_agg(to_jsonb(v)-'owner_id') from public.goal_visions v),'[]'),
    'tasks',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id'-'updated_at'-'completed_at')
      from public.tasks t where exists(select from public.goal_links l where l.owner_id=t.owner_id and l.task_id=t.id)),'[]'),
    'goals',coalesce((select jsonb_agg((to_jsonb(g)-'owner_id') || jsonb_build_object(
      'milestones',coalesce((select jsonb_agg(to_jsonb(m)-'owner_id'-'goal_id' order by m.position,m.step)
        from public.goal_milestones m where owner_id=g.owner_id and goal_id=g.id),'[]'),
      'observations',coalesce((select jsonb_agg(to_jsonb(o)-'owner_id'-'goal_id' order by seq)
        from public.goal_observations o where owner_id=g.owner_id and goal_id=g.id),'[]'),
      'tasks',array(select task_id from public.goal_links where owner_id=g.owner_id and goal_id=g.id and task_id is not null),
      'habits',array(select habit_id from public.goal_links where owner_id=g.owner_id and goal_id=g.id and habit_id is not null)
    ) order by g.position,g.name,g.id) from public.goals g),'[]'))
$$;
revoke all on function public.save_goal(jsonb,uuid),public.goal_snapshot() from public,anon,authenticated;
grant execute on function public.save_goal(jsonb,uuid),public.goal_snapshot() to authenticated;
commit;
