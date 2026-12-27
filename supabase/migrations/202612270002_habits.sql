begin;

create table public.habits (
  owner_id uuid not null references auth.users(id),
  id uuid not null,
  name text not null check (length(name) between 1 and 120 and name ~ '[^[:space:]]'),
  description text check (length(description) between 1 and 2000 and description ~ '[^[:space:]]'),
  kind text not null check (kind in ('boolean','avoidance','numeric','duration')),
  start date not null,
  retired date,
  routine text not null check (routine in ('Morning','Afternoon','Evening','Anytime')),
  position integer not null check (position between 0 and 9999),
  version integer not null check (version > 0),
  primary key (owner_id,id)
);

create table public.habit_rules (
  owner_id uuid not null,
  id uuid not null,
  effective date not null,
  days integer[] not null check (cardinality(days) between 1 and 7 and days <@ array[1,2,3,4,5,6,7]),
  target numeric check (target > 0 and target <= 1000000000 and target=round(target,3)),
  unit text check (length(unit) between 1 and 24 and unit ~ '[^[:space:]]'),
  check ((target is null) = (unit is null)),
  primary key (owner_id,id,effective),
  foreign key (owner_id,id) references public.habits
);

create table public.habit_logs (
  owner_id uuid not null,
  id uuid not null,
  day date not null,
  result text not null check (result in ('amount','done','failed','excused','unlogged')),
  value numeric check (value between 0 and 1000000000 and value=round(value,3)),
  check ((result='amount') = (value is not null)),
  version integer not null check (version > 0),
  updated_at timestamptz not null,
  primary key (owner_id,id,day),
  foreign key (owner_id,id) references public.habits
);
create index habit_logs_by_day on public.habit_logs(owner_id,day);

create table public.habit_corrections (
  owner_id uuid not null,
  id uuid not null,
  day date not null,
  version integer not null check (version >= 0),
  result text not null,
  value numeric,
  corrected timestamptz not null,
  primary key (owner_id,id,day,version),
  foreign key (owner_id,id,day) references public.habit_logs
);

alter table public.habits enable row level security;
alter table public.habit_rules enable row level security;
alter table public.habit_logs enable row level security;
alter table public.habit_corrections enable row level security;
revoke all on public.habits,public.habit_rules,public.habit_logs,public.habit_corrections from public,anon,authenticated;
grant select on public.habits,public.habit_rules,public.habit_logs,public.habit_corrections to authenticated;
create policy read_own on public.habits for select to authenticated
  using (owner_id=(select auth.uid()) and (select public.life_owner()));
create policy read_own on public.habit_rules for select to authenticated
  using (owner_id=(select auth.uid()) and (select public.life_owner()));
create policy read_own on public.habit_logs for select to authenticated
  using (owner_id=(select auth.uid()) and (select public.life_owner()));
create policy read_own on public.habit_corrections for select to authenticated
  using (owner_id=(select auth.uid()) and (select public.life_owner()));

create function public.save_habit(item jsonb, request_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid(); envelope jsonb:=jsonb_build_object('habit',item);
  k uuid; v integer; op text:=item->>'action'; h public.habits%rowtype;
  previous public.habit_logs%rowtype; stamp timestamptz; today date; d date;
  r jsonb:=item->'rule'; weekdays integer[]; goal numeric; amount numeric; outcome text;
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  insert into life_private.receipts values(u,request_id,envelope,now()) on conflict do nothing;
  if not found then
    if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=envelope)
      then return true; end if;
    raise exception 'Request mismatch' using errcode='40001';
  end if;
  k:=(item->>'id')::uuid; v:=(item->>'version')::integer;
  if k is null or v is null or v<0 or jsonb_typeof(item->'version') <> 'number'
    then raise exception 'Invalid habit' using errcode='22023'; end if;

  -- Serialize rule, retirement and log decisions for this habit. Log versions are per date.
  select * into h from public.habits where owner_id=u and id=k for update;
  stamp:=clock_timestamp(); today:=(stamp at time zone 'Asia/Kolkata')::date;
  if op='log' then
    d:=(item->>'day')::date; outcome:=item->>'result'; amount:=(item->>'value')::numeric;
    if h.id is null or d is null or d>today or d>=h.retired or item->>'day'<>to_char(d,'YYYY-MM-DD')
      or coalesce((select extract(isodow from d)::integer=any(days) from public.habit_rules
        where owner_id=u and id=k and effective<=d order by effective desc limit 1),false)=false
      or (outcome='done' and h.kind in ('numeric','duration'))
      or (outcome='amount' and h.kind not in ('numeric','duration'))
      or jsonb_typeof(item->'value') not in ('number','null')
      then raise exception 'Invalid occurrence' using errcode='22023'; end if;
    select * into previous from public.habit_logs where owner_id=u and id=k and day=d;
    if coalesce(previous.version,0)<>v then raise exception 'Stale log' using errcode='40001'; end if;
    insert into public.habit_logs values(u,k,d,outcome,amount,v+1,stamp)
      on conflict (owner_id,id,day) do update set result=excluded.result,value=excluded.value,
        version=excluded.version,updated_at=excluded.updated_at;
    if v>0 or d<today then
      insert into public.habit_corrections values(u,k,d,v,coalesce(previous.result,'unlogged'),previous.value,stamp);
    end if;
    return true;
  end if;

  if coalesce(h.version,0)<>v or h.retired is not null then raise exception 'Stale habit' using errcode='40001'; end if;
  if op='retire' and v>0 then
    update public.habits set retired=today+1,version=v+1 where owner_id=u and id=k;
    return true;
  end if;
  d:=(item->>'start')::date;
  if op is distinct from 'define' or d is null or item->>'start'<>to_char(d,'YYYY-MM-DD')
    or (v=0 and d<today) or (v>0 and (h.start<>d or h.kind is distinct from item->>'kind'))
    or jsonb_typeof(item->'name') is distinct from 'string' or jsonb_typeof(item->'description') not in ('null','string')
    or jsonb_typeof(item->'position') is distinct from 'number'
    or jsonb_typeof(r->'days') is distinct from 'array'
    or jsonb_typeof(r->'target') not in ('null','number') or jsonb_typeof(r->'unit') not in ('null','string')
    then raise exception 'Invalid definition' using errcode='22023'; end if;
  goal:=(r->>'target')::numeric;
  weekdays:=array(select distinct x::integer from jsonb_array_elements_text(r->'days') x order by 1);
  if cardinality(weekdays)<>jsonb_array_length(r->'days')
    or (goal is not null)<>((item->>'kind') in ('numeric','duration'))
    or (item->>'kind'='duration' and r->>'unit' is distinct from 'min')
    then raise exception 'Invalid schedule' using errcode='22023'; end if;
  if v=0 then
    insert into public.habits(owner_id,id,name,description,kind,start,routine,position,version)
      values(u,k,item->>'name',item->>'description',item->>'kind',d,item->>'routine',(item->>'position')::integer,1)
      on conflict do nothing;
    if not found then raise exception 'Stale habit' using errcode='40001'; end if;
  else
    update public.habits set name=item->>'name', description=item->>'description', routine=item->>'routine',
      position=(item->>'position')::integer, version=v+1 where owner_id=u and id=k;
    d:=greatest(d,today+1);
    if (select (days,target,unit) is not distinct from (weekdays,goal,r->>'unit')
        from public.habit_rules where owner_id=u and id=k order by effective desc limit 1)
      then return true; end if;
  end if;
  insert into public.habit_rules values(u,k,d,weekdays,goal,r->>'unit')
    on conflict (owner_id,id,effective) do update set days=excluded.days,target=excluded.target,unit=excluded.unit;
  return true;
end $$;

-- One MVCC snapshot. Expand elapsed days only for the selected habit's lifetime streaks.
create function public.habit_day(selected date, detail uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  with bounds as (
    select (statement_timestamp() at time zone 'Asia/Kolkata')::date today,
      least(date_trunc('week',selected::timestamp),date_trunc('month',selected::timestamp))::date lo,
      greatest(date_trunc('week',selected::timestamp)+interval '6 days',
        date_trunc('month',selected::timestamp)+interval '1 month - 1 day')::date hi
  ), intervals as (
    select r.*, lead(effective) over (partition by id order by effective) until_day
    from public.habit_rules r
  ), occurrences as (
    select r.effective+i as day, r.target, b.today
    from intervals r join public.habits h using(owner_id,id) cross join bounds b
    cross join lateral generate_series(0,least(b.today,r.until_day-1,h.retired-1)-r.effective) i
    where r.id=detail and extract(isodow from r.effective+i)::int=any(r.days)
  ), scored as (
    select o.day, o.today, coalesce(l.result='done' or l.value>=o.target,false) as done
    from occurrences o left join public.habit_logs l on l.id=detail and l.day=o.day
    where l.result is distinct from 'excused'
  ), runs as (
    select done,count(*) filter(where not done and day<today) over(order by day desc) as breaks
    from scored
  ), lengths as (
    select breaks,count(*) filter(where done) as n from runs group by breaks
  )
  select jsonb_build_object('day',selected,'today',b.today,'detail',detail,
    'habits',coalesce((select jsonb_agg((to_jsonb(h)-'owner_id') || jsonb_build_object('rules',
      (select jsonb_agg(to_jsonb(r)-'owner_id'-'id'-'until_day' order by effective) from intervals r
       where r.id=h.id and (r.until_day is null or r.effective<=b.today and r.until_day>b.today
         or r.effective<=selected and r.until_day>selected or r.id=detail and r.effective<=b.hi and r.until_day>b.lo))))
       from public.habits h),'[]'::jsonb),
    'logs',coalesce((select jsonb_agg(to_jsonb(l)-'owner_id'-'updated_at') from public.habit_logs l
      where day=selected or (id=detail and day between b.lo and b.hi)),'[]'::jsonb),
    'corrections',coalesce((select jsonb_agg(to_jsonb(c)-'owner_id' order by version desc)
      from public.habit_corrections c where id=detail and day=selected),'[]'::jsonb),
    'streaks',case when detail is not null then (select jsonb_build_object(
      'current',coalesce(max(n) filter(where breaks=0),0),'longest',coalesce(max(n),0)) from lengths) end)
  from bounds b
$$;

revoke all on function public.save_habit(jsonb,uuid),public.habit_day(date,uuid) from public,anon,authenticated;
grant execute on function public.save_habit(jsonb,uuid),public.habit_day(date,uuid) to authenticated;
commit;
