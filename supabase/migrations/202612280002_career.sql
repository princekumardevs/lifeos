begin;

create table public.career_applications (
  owner_id uuid references auth.users(id), id uuid,
  version integer not null default 1 check(version > 0),
  archived boolean not null default false,
  stage text not null check(stage in ('Discovered','Interested','Ignored','Applied','Assessment','Interview',
    'Selected','Rejected','Withdrawn','Offer received','Offer accepted','Background verification','Onboarding','Joined')),
  transitions jsonb not null check(jsonb_typeof(transitions)='array' and jsonb_array_length(transitions)>0),
  profile jsonb not null check(jsonb_typeof(profile)='object'),
  offer jsonb check(jsonb_typeof(offer)='object'),
  primary key(owner_id,id)
);

create table public.career_activities (
  owner_id uuid, application_id uuid, id uuid,
  kind text not null check(kind in ('Registration deadline','Aptitude test','Coding assessment',
    'Communication assessment','Group discussion','Technical interview','HR interview','Document submission',
    'Background verification','Training','Onboarding','Joining','Follow-up','Acceptance deadline','Custom activity')),
  label text check(length(label) between 1 and 160),
  status text not null check(status in ('Planned','Tentative','Confirmed','Rescheduled','Completed','Cancelled')),
  day date check(day between date '0001-01-01' and date '9999-12-31'),
  time text check(time is null or (day is not null and time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')),
  source text check(length(source) between 1 and 500),
  history jsonb not null default '[]' check(jsonb_typeof(history)='array'),
  task_id uuid,
  primary key(owner_id,application_id,id),
  foreign key(owner_id,application_id) references public.career_applications,
  foreign key(owner_id,task_id) references public.tasks(owner_id,id),
  unique(owner_id,task_id),
  check(status <> 'Confirmed' or day is not null)
);

create table public.career_checks (
  owner_id uuid, application_id uuid, id uuid,
  name text not null check(length(name) between 1 and 160),
  status text not null check(status in ('Pending','In progress','Submitted','Complete','Not required')),
  due date check(due between date '0001-01-01' and date '9999-12-31'),
  source text check(length(source) between 1 and 500),
  primary key(owner_id,application_id,id),
  foreign key(owner_id,application_id) references public.career_applications
);

do $$
declare t text;
begin
  foreach t in array array['career_applications','career_activities','career_checks'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy read_own on public.%I for select to authenticated
      using(owner_id=(select auth.uid()) and (select public.life_owner()))',t);
  end loop;
end $$;

-- A linked task exposes the confirmed activity to the existing planner and worker.
-- Career writes update the source first, then use save_task in this transaction.
create function life_private.career_deadline_guard() returns trigger
language plpgsql set search_path='' as $$
begin
  if exists(select 1 from public.career_activities x join public.career_applications a
    on (a.owner_id,a.id)=(x.owner_id,x.application_id)
    where x.owner_id=new.owner_id and x.task_id=new.id and
      (new.cutoff,new.deadline) is distinct from
      (case when not a.archived and x.status='Confirmed' then x.day end,
       case when not a.archived and x.status='Confirmed' then x.time end))
    then raise exception 'Edit deadline in Career' using errcode='P0002'; end if;
  return new;
end $$;
revoke all on function life_private.career_deadline_guard() from public,anon,authenticated,service_role;
create trigger career_deadline before update of cutoff,deadline on public.tasks
  for each row when (old.cutoff is distinct from new.cutoff or old.deadline is distinct from new.deadline)
  execute function life_private.career_deadline_guard();

create function life_private.project_career_deadline(k uuid) returns void
language plpgsql set search_path='' as $$
declare t public.tasks%rowtype; d date; tm text;
begin
  select * into strict t from public.tasks where owner_id=auth.uid() and id=k for update;
  select x.day,x.time into d,tm from public.career_activities x join public.career_applications a
    on (a.owner_id,a.id)=(x.owner_id,x.application_id)
    where x.owner_id=t.owner_id and x.task_id=k and not a.archived and x.status='Confirmed';
  if (d,tm) is distinct from (t.cutoff,t.deadline) then
    perform public.save_task(jsonb_build_object('id',k,'version',t.version,'title',t.title,'done',t.done,
      'planned',t.planned,'time',t.time,'cutoff',d,'deadline',tm),gen_random_uuid());
  end if;
end $$;
revoke all on function life_private.project_career_deadline(uuid) from public,anon,authenticated,service_role;

create function public.save_career(item jsonb, request_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid(); envelope jsonb:=jsonb_build_object('career',item);
  op text:=item->>'action'; k uuid; v integer; sub uuid; stamp timestamptz:=clock_timestamp();
  a public.career_applications%rowtype; x public.career_activities%rowtype; t public.tasks%rowtype;
  body jsonb; link jsonb:=item->'link'; target uuid; previous uuid; field text; value_text text;
  allowed text[]; extra text[]; change_event jsonb;
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  insert into life_private.receipts values(u,request_id,envelope,now()) on conflict do nothing;
  if not found then
    if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=envelope)
      then return true; end if;
    raise exception 'Request mismatch' using errcode='40001';
  end if;
  k:=(item->>'id')::uuid; v:=(item->>'version')::integer;
  if k is null or v is null or v<0 or jsonb_typeof(item->'version')<>'number' or
    length(item::text)>24000
    then raise exception 'Invalid change' using errcode='22023'; end if;
  case op
    when 'application' then
      extra:=array['profile','stage']; body:=item->'profile';
      allowed:=array['organization','role','opportunity','channel','employment','location','arrangement',
        'applied','source','eligibility','registration','compensation','notes'];
    when 'offer' then
      extra:=array['offer']; body:=item->'offer';
      allowed:=array['status','written','loi','currency','ctc','fixed','variable','bonus','training','location','conditions','notes'];
      if not (body ?& array['status','written','loi','currency']) or body->>'currency' !~ '^[A-Z]{3}$'
        or body->>'status' not in ('Unknown','Pending','Received','Accepted','Declined','Expired','Rescinded')
        or body->>'written' not in ('Unknown','Pending','Received','Signed','Not applicable')
        or body->>'loi' not in ('Unknown','Pending','Received','Signed','Not applicable')
        then raise exception 'Invalid offer' using errcode='22023'; end if;
    when 'archive' then
      extra:=array['archived']; body:='{}'; allowed:=array[]::text[];
      if jsonb_typeof(item->'archived') is distinct from 'boolean'
        then raise exception 'Invalid archive' using errcode='22023'; end if;
    when 'activity' then
      extra:=array['activity','edit','link']; body:=item->'activity';
      allowed:=array['id','kind','label','status','day','time','source'];
      if link <> 'null'::jsonb and (jsonb_typeof(link)<>'object' or link->>'id' is null
        or jsonb_typeof(link->'version') is distinct from 'number' or link - array['id','version','title'] <> '{}'
        or ((link->>'version')::int=0) is distinct from (link ? 'title'))
        then raise exception 'Invalid link' using errcode='22023'; end if;
    when 'check' then
      extra:=array['check','edit']; body:=item->'check'; allowed:=array['id','name','status','due','source'];
    else raise exception 'Invalid action' using errcode='22023';
  end case;
  if jsonb_typeof(body) is distinct from 'object' or body - allowed <> '{}' or not (item ?& extra)
    or item - array['id','version','action'] - extra <> '{}'
    or (op in ('activity','check') and (not (body ?& allowed) or jsonb_typeof(item->'edit')<>'boolean'))
    then raise exception 'Invalid fields' using errcode='22023'; end if;
  for field,value_text in select * from jsonb_each_text(body) loop
    if value_text is null and op in ('activity','check') and field in ('source','day','time','due','label') then continue; end if;
    if jsonb_typeof(body->field)<>'string' or value_text !~ '[^[:space:]]'
      or (field not in ('id','ctc','fixed','variable','bonus','training') and
        value_text ~* '\m([2-9][0-9]{3}[ -]?[0-9]{4}[ -]?[0-9]{4}|[a-z]{5}[0-9]{4}[a-z])\M|(password|passwd|bank pin)\s*[:=]|data:.*;base64,')
      or length(value_text) > (case when field in ('eligibility','registration','compensation','conditions','notes')
        then 2000 when field='source' then 500 else 160 end)
      or (field in ('ctc','fixed','variable','bonus','training') and value_text !~ '^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$')
      or (op='application' and field='source' and value_text !~* '^https?://[^/@[:space:]\\]+([/?#][^[:space:]\\]*)?$')
      then raise exception 'Invalid value' using errcode='22023'; end if;
    if field in ('day','applied','due') and (value_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or to_char(value_text::date,'YYYY-MM-DD')<>value_text)
      then raise exception 'Invalid day' using errcode='22023'; end if;
  end loop;

  select * into a from public.career_applications where owner_id=u and id=k for update;
  if coalesce(a.version,0)<>v or (v=0 and op<>'application') or (a.archived and op<>'archive')
    then raise exception 'Stale application' using errcode='40001'; end if;
  if op='application' then
    change_event:=jsonb_build_array(jsonb_build_object('at',stamp,'stage',item->>'stage'));
    if v=0 then
      insert into public.career_applications(owner_id,id,profile,stage,transitions)
        values(u,k,body,item->>'stage',change_event) on conflict do nothing;
      if not found then raise exception 'Stale application' using errcode='40001'; end if;
      return true;
    end if;
    update public.career_applications set profile=body,stage=item->>'stage',
      transitions=case when stage=item->>'stage' then transitions else transitions||change_event end
      where owner_id=u and id=k;
  elsif op='archive' then
    update public.career_applications set archived=(item->>'archived')::boolean where owner_id=u and id=k;
    for target in select task_id from public.career_activities where owner_id=u and application_id=k
      and task_id is not null order by task_id loop
      perform life_private.project_career_deadline(target);
    end loop;
  elsif op='offer' then
    update public.career_applications set offer=body where owner_id=u and id=k;
  elsif op='check' then
    sub:=(body->>'id')::uuid;
    if (item->>'edit')::boolean then
      update public.career_checks set name=body->>'name',status=body->>'status',due=(body->>'due')::date,source=body->>'source'
        where owner_id=u and application_id=k and id=sub;
    else
      insert into public.career_checks values(u,k,sub,body->>'name',body->>'status',(body->>'due')::date,body->>'source')
        on conflict do nothing;
    end if;
    if not found then raise exception 'Stale check' using errcode='40001'; end if;
  else
    sub:=(body->>'id')::uuid; target:=(link->>'id')::uuid;
    select * into x from public.career_activities where owner_id=u and application_id=k and id=sub;
    if found is distinct from (item->>'edit')::boolean then raise exception 'Stale activity' using errcode='40001'; end if;
    previous:=x.task_id;
    if target is not null then
      if (link->>'version')::int=0 then
        perform public.save_task(jsonb_build_object('id',target,'title',link->'title','version',0,'done',false,
          'planned',null,'time',null,'category','Career',
          'cutoff',case when body->>'status'='Confirmed' then body->>'day' end,
          'deadline',case when body->>'status'='Confirmed' then body->>'time' end),gen_random_uuid());
      else
        select * into t from public.tasks where owner_id=u and id=target for update;
        if not found or t.version<>(link->>'version')::int then raise exception 'Stale link' using errcode='40001'; end if;
        if previous is distinct from target and (t.done or (t.cutoff is not null and
          (body->>'status'<>'Confirmed' or (t.cutoff,t.deadline) is distinct from ((body->>'day')::date,body->>'time'))))
          then raise exception 'Conflicting deadline' using errcode='22023'; end if;
      end if;
    end if;
    if x.id is null then
      insert into public.career_activities(owner_id,application_id,id,kind,label,status,day,time,source,task_id)
        values(u,k,sub,body->>'kind',body->>'label',body->>'status',(body->>'day')::date,body->>'time',body->>'source',target);
    else
      change_event:=to_jsonb(x)-array['owner_id','application_id','id','task_id','history'];
      update public.career_activities set kind=body->>'kind',label=body->>'label',status=body->>'status',
        day=(body->>'day')::date,time=body->>'time',source=body->>'source',task_id=target,
        history=case when change_event=body-'id' then history else history||
          jsonb_build_array(change_event||jsonb_build_object('at',stamp)) end
        where owner_id=u and application_id=k and id=sub;
    end if;
    if previous is not null and previous is distinct from target then perform life_private.project_career_deadline(previous); end if;
    if target is not null then perform life_private.project_career_deadline(target); end if;
  end if;
  update public.career_applications set version=v+1 where owner_id=u and id=k;
  return true;
end $$;

create function public.career_snapshot() returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  return jsonb_build_object(
    'applications',coalesce((select jsonb_agg((to_jsonb(a)-'owner_id')||jsonb_build_object(
      'activities',coalesce((select jsonb_agg(to_jsonb(x)-array['owner_id','application_id'] order by x.day,x.time,x.id)
        from public.career_activities x where x.owner_id=a.owner_id and x.application_id=a.id),'[]'),
      'checks',coalesce((select jsonb_agg(to_jsonb(c)-array['owner_id','application_id'] order by c.due,c.id)
        from public.career_checks c where c.owner_id=a.owner_id and c.application_id=a.id),'[]')
      ) order by a.id) from public.career_applications a where a.owner_id=auth.uid()),'[]'),
    'tasks',coalesce((select jsonb_agg(to_jsonb(t)-array['owner_id','updated_at','completed_at'] order by t.id)
      from public.tasks t join public.career_activities x on (x.owner_id,x.task_id)=(t.owner_id,t.id)
      where t.owner_id=auth.uid()),'[]'));
end $$;
revoke all on function public.save_career(jsonb,uuid),public.career_snapshot() from public,anon,authenticated,service_role;
grant execute on function public.save_career(jsonb,uuid),public.career_snapshot() to authenticated;
commit;
