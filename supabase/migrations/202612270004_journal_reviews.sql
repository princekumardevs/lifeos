begin;

-- Journal entries and append-only revisions. A review's day is its period start.
create table public.journal_entries (
  owner_id uuid references auth.users(id),
  id uuid,
  day date not null check(day between date '0001-01-01' and date '9999-12-31'),
  kind text not null check(kind in ('Journal','Reflection','Decision','Lesson','Life event','Achievement',
    'Personal milestone','Morning','Day','Week','Month','Quarter','Year')),
  title text check(length(title)<=160 and title ~ '[^[:space:]]'),
  mood text check(mood is null or mood in ('Happy','Calm','Neutral','Sad','Anxious','Angry','Mixed')),
  body text[] not null check(array_ndims(body)=1 and array_position(body,null) is null
    and cardinality(body)=case kind when 'Morning' then 3 when 'Day' then 4 else 1 end
    and length(array_to_string(body,''))<=20000 and array_to_string(body,'') ~ '[^[:space:]]'),
  archived boolean not null,
  timeline boolean not null,
  created timestamptz not null,
  edited timestamptz not null,
  version integer not null check(version>0),
  evidence jsonb,
  primary key(owner_id,id),
  check (kind not in ('Morning','Day','Week','Month','Quarter','Year') or
    (not archived and not timeline and title is null and mood is null)),
  check ((kind in ('Day','Week','Month','Quarter','Year')) = (evidence is not null))
);
create unique index journal_period on public.journal_entries(owner_id,kind,day)
  where kind in ('Morning','Day','Week','Month','Quarter','Year');
create index journal_by_date on public.journal_entries(owner_id,archived,day desc,id desc);

create table public.journal_revisions (
  owner_id uuid,
  id uuid,
  version integer check(version>0),
  snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
  primary key(owner_id,id,version),
  foreign key(owner_id,id) references public.journal_entries(owner_id,id)
);
alter table public.journal_entries enable row level security;
alter table public.journal_revisions enable row level security;
revoke all on public.journal_entries,public.journal_revisions from public,anon,authenticated;
grant select on public.journal_entries,public.journal_revisions to authenticated;
create policy read_own on public.journal_entries for select to authenticated
  using(owner_id=(select auth.uid()) and (select public.life_owner()));
create policy read_own on public.journal_revisions for select to authenticated
  using(owner_id=(select auth.uid()) and (select public.life_owner()));
-- Capture bounded source rows for a period. The API validates the result with
-- the review evidence schemas; note text and task titles are never included.
create function public.review_evidence(first_day date, period text) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare
  start_day date;
  end_day date;
  stamp timestamptz:=statement_timestamp();
  today date:=(stamp at time zone 'Asia/Kolkata')::date;
  u uuid:=auth.uid();
  tasks jsonb;
  habits jsonb;
  logs jsonb;
  goals jsonb;
begin
  if period not in ('Day','Week','Month','Quarter','Year') then
    raise exception 'Invalid period' using errcode='22023';
  end if;
  if first_day is null then
    raise exception 'Invalid period start' using errcode='22023';
  end if;
  start_day := date_trunc(lower(period), first_day::timestamp)::date;
  if start_day <> first_day then
    raise exception 'Invalid period start' using errcode='22023';
  end if;
  if first_day > today then
    raise exception 'Future period' using errcode='22023';
  end if;
  case period
    when 'Day' then end_day := start_day;
    when 'Week' then end_day := start_day + 6;
    when 'Month' then end_day := (date_trunc('month', start_day) + interval '1 month' - interval '1 day')::date;
    when 'Quarter' then end_day := (date_trunc('quarter', start_day) + interval '3 month' - interval '1 day')::date;
    else end_day := (date_trunc('year', start_day) + interval '1 year' - interval '1 day')::date;
  end case;
  if not public.life_owner() then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  select coalesce(jsonb_build_object(
      'distinct', count(distinct task_id) filter (where kind='completed'),
      'completions', count(*) filter (where kind='completed'),
      'reopened', count(*) filter (where kind='reopened'),
      'rescheduled', count(*) filter (where kind='rescheduled')
    ), jsonb_build_object('distinct',0,'completions',0,'reopened',0,'rescheduled',0))
  into tasks
  from public.task_activity
  where owner_id=u
    and occurred_at >= (start_day::timestamp at time zone 'Asia/Kolkata')
    and occurred_at < ((end_day + 1)::timestamp at time zone 'Asia/Kolkata');

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', h.id,
      'version', h.version,
      'name', h.name,
      'description', h.description,
      'kind', h.kind,
      'start', h.start,
      'routine', h.routine,
      'position', h.position,
      'retired', h.retired,
      'rules', coalesce((
        select jsonb_agg(jsonb_build_object(
          'days', r.days,
          'target', r.target,
          'unit', r.unit,
          'effective', r.effective
        ) order by r.effective)
        from public.habit_rules r
        where r.owner_id=h.owner_id and r.id=h.id and r.effective<=end_day
      ), '[]'::jsonb)
    ) order by h.position, h.id), '[]'::jsonb)
  into habits
  from public.habits h
  where h.owner_id=u and h.start<=end_day and (h.retired is null or h.retired>start_day);

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id,
      'version', l.version,
      'day', l.day,
      'result', l.result,
      'value', l.value
    ) order by l.id, l.day), '[]'::jsonb)
  into logs
  from public.habit_logs l
  where l.owner_id=u and l.day between start_day and end_day and l.day<=today;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id,
      'name', g.name,
      'unit', g.unit,
      'next', (
        select m.name
        from public.goal_milestones m
        where m.owner_id=g.owner_id and m.goal_id=g.id and not m.archived
          and coalesce((m.events->-1->>'done')::boolean, false)=false
        order by m.position, m.step
        limit 1
      ),
      'points', coalesce((
        select jsonb_agg(jsonb_build_object(
          'day', o.day,
          'value', o.value::float8
        ) order by o.day, o.seq)
        from public.goal_observations o
        where o.owner_id=g.owner_id and o.goal_id=g.id
          and o.day between start_day and end_day and o.day<=today
          and o.seq = (
            select max(o2.seq)
            from public.goal_observations o2
            where o2.owner_id=o.owner_id and o2.goal_id=o.goal_id and o2.entry=o.entry
          )
      ), '[]'::jsonb),
      'milestones', coalesce(history.milestones, '[]'::jsonb)
    ) order by g.position, g.id), '[]'::jsonb)
  into goals
  from public.goals g
  -- Completion dates survive archiving and can precede the planned goal start.
  cross join lateral (
    select jsonb_agg(jsonb_build_object(
      'day', ((e->>'at')::timestamptz at time zone 'Asia/Kolkata')::date,
      'name', m.name
    ) order by ((e->>'at')::timestamptz at time zone 'Asia/Kolkata')::date, m.position, m.step) as milestones
    from public.goal_milestones m
    cross join lateral jsonb_array_elements(m.events) e
    where m.owner_id=g.owner_id and m.goal_id=g.id and (e->>'done')='true'
      and ((e->>'at')::timestamptz at time zone 'Asia/Kolkata')::date between start_day and end_day
  ) history
  where g.owner_id=u and (g.start<=end_day or history.milestones is not null);

  return jsonb_build_object(
    'captured', to_char(stamp at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS') || 'Z',
    'today', today,
    'start', start_day,
    'end', end_day,
    'tasks', tasks,
    'habits', habits,
    'logs', logs,
    'goals', goals
  );
end; $$;

-- Save a journal item. Edits keep id, version, day and kind; each edit appends
-- a revision snapshot and bumps the version. Day-to-year reviews store the
-- evidence captured when created or refreshed with capture=true.
create function public.save_journal(item jsonb, request_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  envelope jsonb:=jsonb_build_object('journal',item);
  k uuid;
  v int;
  d date;
  kind_name text;
  prior public.journal_entries%rowtype;
  today date:=(clock_timestamp() at time zone 'Asia/Kolkata')::date;
  stamp timestamptz:=clock_timestamp();
  body_parts text[];
  review_data jsonb;
  is_review boolean;
  expected int;
  f text;
begin
  if not public.life_owner() then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  insert into life_private.receipts values(u,request_id,envelope,now()) on conflict do nothing;
  if not found then
    if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=envelope) then
      return true;
    end if;
    raise exception 'Request mismatch' using errcode='40001';
  end if;
  if item is null or jsonb_typeof(item)<>'object' then
    raise exception 'Invalid journal' using errcode='22023';
  end if;
  foreach f in array array['id','version','day','kind','title','mood','body','archived','timeline','capture'] loop
    if not item ? f then
      raise exception 'Invalid journal' using errcode='22023';
    end if;
  end loop;
  if jsonb_typeof(item->'id')<>'string' or jsonb_typeof(item->'version')<>'number'
    or jsonb_typeof(item->'day')<>'string' or jsonb_typeof(item->'kind')<>'string'
    or jsonb_typeof(item->'title') not in ('string','null')
    or jsonb_typeof(item->'mood') not in ('string','null')
    or jsonb_typeof(item->'body')<>'array' or jsonb_typeof(item->'archived')<>'boolean'
    or jsonb_typeof(item->'timeline')<>'boolean' or jsonb_typeof(item->'capture')<>'boolean'
  then
    raise exception 'Invalid journal' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(item->'body') x where jsonb_typeof(x)<>'string') then
    raise exception 'Invalid body' using errcode='22023';
  end if;
  if item->>'id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or item->>'day' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or item->>'version' !~ '^(0|[1-9][0-9]{0,9})$'
    or (item->>'version')::numeric > 2147483646
  then
    raise exception 'Invalid journal' using errcode='22023';
  end if;
  begin
    k:=(item->>'id')::uuid;
    v:=(item->>'version')::int;
    d:=(item->>'day')::date;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'Invalid journal' using errcode='22023';
  end;
  kind_name:=item->>'kind';
  if kind_name not in ('Journal','Reflection','Decision','Lesson','Life event','Achievement',
      'Personal milestone','Morning','Day','Week','Month','Quarter','Year')
    or item->>'day'<>to_char(d,'YYYY-MM-DD') or d>today
    or (item->>'mood' is not null and item->>'mood' not in
      ('Happy','Calm','Neutral','Sad','Anxious','Angry','Mixed'))
  then
    raise exception 'Invalid journal' using errcode='22023';
  end if;
  body_parts := (select array(select jsonb_array_elements_text(item->'body')));
  if kind_name='Morning' then expected:=3; elsif kind_name='Day' then expected:=4; else expected:=1; end if;
  if array_ndims(body_parts)<>1 or array_position(body_parts,null) is not null
    or cardinality(body_parts)<>expected
  then
    raise exception 'Invalid body' using errcode='22023';
  end if;
  is_review := kind_name in ('Morning','Day','Week','Month','Quarter','Year');
  if is_review then
    if (item->>'archived')::boolean or (item->>'timeline')::boolean
      or item->>'title' is not null or item->>'mood' is not null
    then
      raise exception 'Invalid review' using errcode='22023';
    end if;
    if kind_name in ('Week','Month','Quarter','Year')
      and date_trunc(lower(kind_name), d::timestamp)::date <> d
    then
      raise exception 'Invalid review' using errcode='22023';
    end if;
  end if;
  if (item->>'capture')::boolean and (not is_review or kind_name='Morning') then
    raise exception 'Invalid capture' using errcode='22023';
  end if;
  select * into prior from public.journal_entries where owner_id=u and id=k for update;
  if v=0 then
    if prior.id is not null then
      raise exception 'Stale journal' using errcode='40001';
    end if;
  else
    if prior.id is null or prior.version<>v or (prior.day,prior.kind)<>(d,kind_name) then
      raise exception 'Stale journal' using errcode='40001';
    end if;
  end if;
  review_data := null;
  if is_review and kind_name<>'Morning' and (v=0 or (item->>'capture')::boolean) then
    review_data := public.review_evidence(d,kind_name);
  elsif is_review and kind_name<>'Morning' then
    review_data := prior.evidence;
  end if;
  if v=0 then
    insert into public.journal_entries(owner_id,id,day,kind,title,mood,body,archived,timeline,created,edited,version,evidence)
    values(u,k,d,kind_name,item->>'title',item->>'mood',body_parts,(item->>'archived')::boolean,
      (item->>'timeline')::boolean,stamp,stamp,1,review_data)
    on conflict do nothing;
    if not found then
      raise exception 'Stale journal' using errcode='40001';
    end if;
  else
    insert into public.journal_revisions(owner_id,id,version,snapshot)
    values(u,k,v,(to_jsonb(prior)-'owner_id'));
    update public.journal_entries set
      title=item->>'title',
      mood=item->>'mood',
      body=body_parts,
      archived=(item->>'archived')::boolean,
      timeline=(item->>'timeline')::boolean,
      edited=stamp,
      version=v+1,
      evidence=review_data
    where owner_id=u and id=k;
  end if;
  return true;
end; $$;

-- Read queries. list returns non-review entry indexes; entry and review return
-- the current or requested revision row; export returns selected records.
create function public.read_journal(q jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  u uuid:=auth.uid();
  mode text:=q->>'view';
  from_day date:=(q->>'from')::date;
  to_day date:=(q->>'to')::date;
  filter_type text:=coalesce(q->>'type','');
  term text:=lower(coalesce(q->>'term',''));
  archived_only boolean:=coalesce((q->>'archived')::boolean,false);
  timeline_only boolean:=coalesce((q->>'timeline')::boolean,false);
  before jsonb:=case when jsonb_typeof(q->'before')='object' then q->'before' end;
  cur public.journal_entries%rowtype;
  snap jsonb;
  row jsonb;
  live jsonb;
  period_name text;
  target_day date;
  rev int;
  result jsonb;
  entries_only boolean:=coalesce((q->>'entries')::boolean,false);
  reviews_only boolean:=coalesce((q->>'reviews')::boolean,false);
  content boolean:=coalesce((q->>'content')::boolean,false);
  today date:=(clock_timestamp() at time zone 'Asia/Kolkata')::date;
begin
  if not public.life_owner() then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  if mode='list' then
    if from_day is null or to_day is null or from_day > to_day then
      raise exception 'Invalid range' using errcode='22023';
    end if;
    select coalesce(jsonb_agg(to_jsonb(r) order by r.day desc, r.id desc), '[]'::jsonb)
    into result
    from (
      select id, day, kind, title, mood, archived, timeline, created, edited, version
      from public.journal_entries
      where owner_id=u
        and day between from_day and to_day
        and archived=archived_only
        and kind not in ('Morning','Day','Week','Month','Quarter','Year')
        and (filter_type='' or kind=filter_type)
        and (not timeline_only or timeline)
        and (term='' or (title is not null and strpos(lower(title),term)>0)
          or exists(select 1 from unnest(body) b where strpos(lower(b),term)>0))
        and (before is null or (day,id) < ((before->>'day')::date,(before->>'id')::uuid))
      order by day desc, id desc
      limit 21
    ) r;
    return jsonb_build_object('view','list','rows',result);
  elsif mode='entry' then
    select * into cur from public.journal_entries
      where owner_id=u and id=(q->>'id')::uuid
        and kind not in ('Morning','Day','Week','Month','Quarter','Year');
    if cur.id is null then
      if (q->>'revision') is not null then
        raise exception 'Invalid revision' using errcode='22023';
      end if;
      return jsonb_build_object('view','entry','row',null,'latest',null);
    end if;
    row := to_jsonb(cur)-'owner_id';
    if (q->>'revision') is not null then
      rev := (q->>'revision')::int;
      if rev < 1 then raise exception 'Invalid revision' using errcode='22023'; end if;
      if rev <> cur.version then
        select snapshot into snap from public.journal_revisions
          where owner_id=u and id=cur.id and version=rev;
        if snap is null then
          raise exception 'Invalid revision' using errcode='22023';
        end if;
        row := snap;
      end if;
    end if;
    return jsonb_build_object('view','entry','row',row,'latest',cur.version);
  elsif mode='review' then
    period_name := q->>'period';
    target_day := (q->>'day')::date;
    if target_day is null or period_name not in ('Morning','Day','Week','Month','Quarter','Year') then
      raise exception 'Invalid period' using errcode='22023';
    end if;
    if period_name='Morning' then
      if target_day>today then raise exception 'Future period' using errcode='22023'; end if;
    else
      if date_trunc(lower(period_name), target_day::timestamp)::date <> target_day then
        raise exception 'Invalid period start' using errcode='22023';
      end if;
      live := public.review_evidence(target_day, period_name);
    end if;
    select * into cur from public.journal_entries
      where owner_id=u and kind=period_name and day=target_day;
    row := null;
    rev := null;
    if (q->>'revision') is not null then
      rev := (q->>'revision')::int;
      if rev < 1 then raise exception 'Invalid revision' using errcode='22023'; end if;
    end if;
    if cur.id is not null then
      row := to_jsonb(cur)-'owner_id';
      if rev is not null and rev <> cur.version then
        select snapshot into snap from public.journal_revisions
          where owner_id=u and id=cur.id and version=rev;
        if snap is null then
          raise exception 'Invalid revision' using errcode='22023';
        end if;
        row := snap;
      end if;
    elsif rev is not null then
      raise exception 'Invalid revision' using errcode='22023';
    end if;
    return jsonb_build_object('view','review','row',row,'latest',cur.version,'live',live);
  elsif mode='export' then
    if from_day is null or to_day is null or from_day > to_day then
      raise exception 'Invalid range' using errcode='22023';
    end if;
    if content then
      select coalesce(jsonb_agg(to_jsonb(e)-'owner_id' order by e.day, e.created, e.id), '[]'::jsonb)
      into result
      from public.journal_entries e
      where e.owner_id=u and e.day between from_day and to_day
        and ((e.kind in ('Morning','Day','Week','Month','Quarter','Year') and reviews_only)
          or (e.kind not in ('Morning','Day','Week','Month','Quarter','Year') and entries_only));
    else
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', e.id, 'day', e.day, 'kind', e.kind, 'title', e.title, 'mood', e.mood,
          'archived', e.archived, 'timeline', e.timeline, 'created', e.created,
          'edited', e.edited, 'version', e.version, 'captured', e.evidence->'captured'
        ) order by e.day, e.created, e.id), '[]'::jsonb)
      into result
      from public.journal_entries e
      where e.owner_id=u and e.day between from_day and to_day
        and ((e.kind in ('Morning','Day','Week','Month','Quarter','Year') and reviews_only)
          or (e.kind not in ('Morning','Day','Week','Month','Quarter','Year') and entries_only));
    end if;
    return jsonb_build_object('view','export','records',result);
  end if;
  raise exception 'Invalid request' using errcode='22023';
end; $$;

revoke all on function public.review_evidence(date,text),public.save_journal(jsonb,uuid),public.read_journal(jsonb)
  from public,anon,authenticated;
grant execute on function public.review_evidence(date,text),public.save_journal(jsonb,uuid),public.read_journal(jsonb)
  to authenticated;
commit;
