begin;

-- Reminder preferences, push subscriptions, logical occurrences, delivery
-- attempts and scheduler heartbeat. Push endpoints and keys are private:
-- authenticated clients have no direct table grants and read only sanitized
-- projections through the owner RPCs. Only the service role can execute the
-- narrowly scoped worker RPCs.
create table public.reminder_preferences (
  owner_id uuid primary key references auth.users(id),
  version integer not null check(version > 0),
  enabled boolean not null,
  enabled_at timestamptz,
  active_since jsonb not null default '{}'::jsonb check(jsonb_typeof(active_since) = 'object'),
  quiet_enabled boolean not null,
  quiet_start text not null check(quiet_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  quiet_end text not null check(quiet_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  task_plan_enabled boolean not null,
  task_plan_time text not null check(task_plan_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  task_deadline_enabled boolean not null,
  task_deadline_lead integer not null check(task_deadline_lead between 0 and 10080),
  habits_enabled boolean not null,
  habits_time text not null check(habits_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  morning_review_enabled boolean not null,
  morning_review_time text not null check(morning_review_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  evening_review_enabled boolean not null,
  evening_review_time text not null check(evening_review_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  weekly_review_enabled boolean not null,
  weekly_review_time text not null check(weekly_review_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  updated_at timestamptz not null,
  check(not quiet_enabled or quiet_start <> quiet_end),
  check(not enabled or enabled_at is not null)
);

create table public.push_subscriptions (
  owner_id uuid not null references auth.users(id),
  id uuid not null,
  name text not null check(length(name) between 1 and 60 and name = btrim(name)
    and name ~ '[^[:space:]]' and name !~ '[[:cntrl:]]'),
  endpoint text check(length(endpoint) between 20 and 2048
    and endpoint ~ '^https://(fcm\.googleapis\.com|wns[0-9]+-[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]#\\?][^[:space:]#\\]*$'),
  endpoint_hash text not null check(endpoint_hash ~ '^[A-Za-z0-9_-]{43}$'),
  p256dh text check(p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text check(auth ~ '^[A-Za-z0-9_-]{22}$'),
  state text not null check(state in ('active','revoked')),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  activated_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz,
  primary key(owner_id,id),
  check(state<>'active' or (endpoint is not null and p256dh is not null and auth is not null)),
  check((state = 'active') = (activated_at is not null and revoked_at is null))
);
create unique index push_subscriptions_active_endpoint on public.push_subscriptions(endpoint_hash)
  where state = 'active';
create index push_subscriptions_active on public.push_subscriptions(owner_id,activated_at)
  where state = 'active';

create table public.reminder_occurrences (
  owner_id uuid not null references auth.users(id),
  id uuid not null,
  category text not null check(category in ('task_plan','task_deadline','habits',
    'morning_review','evening_review','weekly_review','test')),
  local_day date not null check(local_day between date '0001-01-01' and date '9999-12-31'),
  source_id uuid not null,
  source_version integer not null default 0 check(source_version >= 0),
  due_at timestamptz not null,
  expires_at timestamptz not null,
  state text not null check(state in ('active','cancelled','expired','skipped','completed')),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  primary key(owner_id,id),
  check(expires_at > due_at),
  unique(owner_id,category,local_day,source_id,due_at)
);
create index reminder_occurrences_due on public.reminder_occurrences(due_at);
create index reminder_occurrences_owner on public.reminder_occurrences(owner_id,created_at desc);

create table public.reminder_deliveries (
  owner_id uuid not null,
  id uuid not null,
  occurrence_id uuid not null,
  device_id uuid not null,
  device_name text not null check(length(device_name) between 1 and 60),
  state text not null check(state in ('scheduled','deferred','claimed','accepted',
    'failed','expired','cancelled','skipped','indeterminate')),
  attempt_count integer not null default 0 check(attempt_count between 0 and 6),
  next_attempt_at timestamptz,
  reason text check(reason is null or (length(reason) between 1 and 80 and reason ~ '^[a-z][a-z0-9_]*$')),
  claim_token uuid,
  lease_expires_at timestamptz,
  dispatch_started boolean not null default false,
  last_attempt_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  primary key(owner_id,id),
  unique(owner_id,occurrence_id,device_id),
  foreign key(owner_id,occurrence_id) references public.reminder_occurrences(owner_id,id) on delete cascade,
  foreign key(owner_id,device_id) references public.push_subscriptions(owner_id,id),
  check((state = 'claimed') = (claim_token is not null and lease_expires_at is not null)),
  check(state not in ('scheduled','deferred') or next_attempt_at is not null),
  check(state <> 'accepted' or accepted_at is not null)
);
create index reminder_deliveries_due on public.reminder_deliveries(next_attempt_at)
  where state in ('scheduled','deferred');
create index reminder_deliveries_lease on public.reminder_deliveries(lease_expires_at)
  where state = 'claimed';
create index reminder_deliveries_history on public.reminder_deliveries(owner_id,updated_at desc);
create index reminder_deliveries_device on public.reminder_deliveries(owner_id,device_id)
  where state in ('scheduled','deferred');

create table public.reminder_scheduler (
  owner_id uuid primary key references auth.users(id),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  updated_at timestamptz not null
);

alter table public.reminder_preferences enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminder_occurrences enable row level security;
alter table public.reminder_deliveries enable row level security;
alter table public.reminder_scheduler enable row level security;
revoke all on public.reminder_preferences,public.push_subscriptions,public.reminder_occurrences,
  public.reminder_deliveries,public.reminder_scheduler from public,anon,authenticated,service_role;
create policy read_own on public.reminder_preferences for select to authenticated
  using(owner_id = (select auth.uid()) and (select public.life_owner()));
-- Subscriptions deliberately have no permissive policy, even for the owner.
create policy read_own on public.reminder_occurrences for select to authenticated
  using(owner_id = (select auth.uid()) and (select public.life_owner()));
create policy read_own on public.reminder_deliveries for select to authenticated
  using(owner_id = (select auth.uid()) and (select public.life_owner()));
create policy read_own on public.reminder_scheduler for select to authenticated
  using(owner_id = (select auth.uid()) and (select public.life_owner()));

create function public.save_reminder_settings(item jsonb, request_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  envelope jsonb := jsonb_build_object('reminder_settings',item);
  prior public.reminder_preferences%rowtype;
  vbig bigint;
  v integer;
  lead integer;
  stamp timestamptz := clock_timestamp();
  new_enabled boolean;
  new_enabled_at timestamptz;
  new_active jsonb := '{}'::jsonb;
  plan_enabled boolean;
  deadline_enabled boolean;
  habits_on boolean;
  morning_on boolean;
  evening_on boolean;
  weekly_on boolean;
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  insert into life_private.receipts values(u,request_id,envelope,now()) on conflict do nothing;
  if not found then
    if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=envelope) then
      return true;
    end if;
    raise exception 'Request mismatch' using errcode='40001';
  end if;
  if item is null or jsonb_typeof(item) <> 'object' then
    raise exception 'Invalid reminder settings' using errcode='22023';
  end if;
  if (select count(*) from jsonb_object_keys(item)) <> 11
    or not (item ?& array['version','enabled','quietEnabled','quietStart','quietEnd','taskPlan',
      'taskDeadline','habits','morningReview','eveningReview','weeklyReview'])
  then
    raise exception 'Invalid reminder settings' using errcode='22023';
  end if;
  if jsonb_typeof(item->'taskPlan') is distinct from 'object'
    or jsonb_typeof(item->'taskDeadline') is distinct from 'object'
    or jsonb_typeof(item->'habits') is distinct from 'object'
    or jsonb_typeof(item->'morningReview') is distinct from 'object'
    or jsonb_typeof(item->'eveningReview') is distinct from 'object'
    or jsonb_typeof(item->'weeklyReview') is distinct from 'object'
  then
    raise exception 'Invalid reminder settings' using errcode='22023';
  end if;
  if (select count(*) from jsonb_object_keys(item->'taskPlan')) <> 2
    or not (item->'taskPlan' ?& array['enabled','time'])
    or (select count(*) from jsonb_object_keys(item->'taskDeadline')) <> 2
    or not (item->'taskDeadline' ?& array['enabled','leadMinutes'])
    or (select count(*) from jsonb_object_keys(item->'habits')) <> 2
    or not (item->'habits' ?& array['enabled','time'])
    or (select count(*) from jsonb_object_keys(item->'morningReview')) <> 2
    or not (item->'morningReview' ?& array['enabled','time'])
    or (select count(*) from jsonb_object_keys(item->'eveningReview')) <> 2
    or not (item->'eveningReview' ?& array['enabled','time'])
    or (select count(*) from jsonb_object_keys(item->'weeklyReview')) <> 2
    or not (item->'weeklyReview' ?& array['enabled','time'])
  then
    raise exception 'Invalid reminder settings' using errcode='22023';
  end if;
  if jsonb_typeof(item->'version') <> 'number'
    or (item->>'version') !~ '^(0|[1-9][0-9]{0,8})$'
    or jsonb_typeof(item->'enabled') <> 'boolean'
    or jsonb_typeof(item->'quietEnabled') <> 'boolean'
    or jsonb_typeof(item->'quietStart') <> 'string' or jsonb_typeof(item->'quietEnd') <> 'string'
    or jsonb_typeof(item->'taskPlan'->'enabled') <> 'boolean'
    or jsonb_typeof(item->'taskPlan'->'time') <> 'string'
    or jsonb_typeof(item->'taskDeadline'->'enabled') <> 'boolean'
    or jsonb_typeof(item->'taskDeadline'->'leadMinutes') <> 'number'
    or jsonb_typeof(item->'habits'->'enabled') <> 'boolean'
    or jsonb_typeof(item->'habits'->'time') <> 'string'
    or jsonb_typeof(item->'morningReview'->'enabled') <> 'boolean'
    or jsonb_typeof(item->'morningReview'->'time') <> 'string'
    or jsonb_typeof(item->'eveningReview'->'enabled') <> 'boolean'
    or jsonb_typeof(item->'eveningReview'->'time') <> 'string'
    or jsonb_typeof(item->'weeklyReview'->'enabled') <> 'boolean'
    or jsonb_typeof(item->'weeklyReview'->'time') <> 'string'
  then
    raise exception 'Invalid reminder settings' using errcode='22023';
  end if;
  if item->>'quietStart' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or item->>'quietEnd' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or item->'taskPlan'->>'time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or item->'habits'->>'time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or item->'morningReview'->>'time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or item->'eveningReview'->>'time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or item->'weeklyReview'->>'time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or (item->'taskDeadline'->>'leadMinutes') !~ '^(0|[1-9][0-9]{0,4})$'
    or (item->>'quietEnabled')::boolean and item->>'quietStart' = item->>'quietEnd'
  then
    raise exception 'Invalid reminder settings' using errcode='22023';
  end if;
  vbig := (item->>'version')::bigint;
  lead := (item->'taskDeadline'->>'leadMinutes')::integer;
  if vbig > 2147483646 or lead > 10080 then
    raise exception 'Invalid reminder settings' using errcode='22023';
  end if;
  v := vbig::integer;
  perform 1 from life_private.owner where uid=u for update;
  select * into prior from public.reminder_preferences where owner_id=u for update;
  if v = 0 then
    if prior.owner_id is not null then raise exception 'Stale reminder settings' using errcode='40001'; end if;
  elsif prior.owner_id is null or prior.version <> v then
    raise exception 'Stale reminder settings' using errcode='40001';
  end if;
  new_enabled := (item->>'enabled')::boolean;
  plan_enabled := (item->'taskPlan'->>'enabled')::boolean;
  deadline_enabled := (item->'taskDeadline'->>'enabled')::boolean;
  habits_on := (item->'habits'->>'enabled')::boolean;
  morning_on := (item->'morningReview'->>'enabled')::boolean;
  evening_on := (item->'eveningReview'->>'enabled')::boolean;
  weekly_on := (item->'weeklyReview'->>'enabled')::boolean;
  if new_enabled then
    if prior.owner_id is null or not prior.enabled or prior.enabled_at is null then
      new_enabled_at := stamp;
      new_active := '{}'::jsonb;
      if plan_enabled then new_active := new_active || jsonb_build_object('task_plan',stamp); end if;
      if deadline_enabled then new_active := new_active || jsonb_build_object('task_deadline',stamp); end if;
      if habits_on then new_active := new_active || jsonb_build_object('habits',stamp); end if;
      if morning_on then new_active := new_active || jsonb_build_object('morning_review',stamp); end if;
      if evening_on then new_active := new_active || jsonb_build_object('evening_review',stamp); end if;
      if weekly_on then new_active := new_active || jsonb_build_object('weekly_review',stamp); end if;
    else
      new_enabled_at := prior.enabled_at;
      new_active := prior.active_since;
      if plan_enabled and not prior.task_plan_enabled then
        new_active := new_active || jsonb_build_object('task_plan',stamp);
      end if;
      if deadline_enabled and not prior.task_deadline_enabled then
        new_active := new_active || jsonb_build_object('task_deadline',stamp);
      end if;
      if habits_on and not prior.habits_enabled then
        new_active := new_active || jsonb_build_object('habits',stamp);
      end if;
      if morning_on and not prior.morning_review_enabled then
        new_active := new_active || jsonb_build_object('morning_review',stamp);
      end if;
      if evening_on and not prior.evening_review_enabled then
        new_active := new_active || jsonb_build_object('evening_review',stamp);
      end if;
      if weekly_on and not prior.weekly_review_enabled then
        new_active := new_active || jsonb_build_object('weekly_review',stamp);
      end if;
    end if;
  else
    new_enabled_at := null;
    new_active := '{}'::jsonb;
  end if;
  if v = 0 then
    insert into public.reminder_preferences(owner_id,version,enabled,enabled_at,active_since,
      quiet_enabled,quiet_start,quiet_end,task_plan_enabled,task_plan_time,
      task_deadline_enabled,task_deadline_lead,habits_enabled,habits_time,
      morning_review_enabled,morning_review_time,evening_review_enabled,evening_review_time,
      weekly_review_enabled,weekly_review_time,updated_at)
    values(u,1,new_enabled,new_enabled_at,new_active,
      (item->>'quietEnabled')::boolean,item->>'quietStart',item->>'quietEnd',
      plan_enabled,item->'taskPlan'->>'time',deadline_enabled,lead,
      habits_on,item->'habits'->>'time',morning_on,item->'morningReview'->>'time',
      evening_on,item->'eveningReview'->>'time',weekly_on,item->'weeklyReview'->>'time',stamp);
  else
    update public.reminder_preferences set
      version = v + 1,
      enabled = new_enabled,
      enabled_at = new_enabled_at,
      active_since = new_active,
      quiet_enabled = (item->>'quietEnabled')::boolean,
      quiet_start = item->>'quietStart',
      quiet_end = item->>'quietEnd',
      task_plan_enabled = plan_enabled,
      task_plan_time = item->'taskPlan'->>'time',
      task_deadline_enabled = deadline_enabled,
      task_deadline_lead = lead,
      habits_enabled = habits_on,
      habits_time = item->'habits'->>'time',
      morning_review_enabled = morning_on,
      morning_review_time = item->'morningReview'->>'time',
      evening_review_enabled = evening_on,
      evening_review_time = item->'eveningReview'->>'time',
      weekly_review_enabled = weekly_on,
      weekly_review_time = item->'weeklyReview'->>'time',
      updated_at = stamp
    where owner_id = u and version = v;
    if not found then raise exception 'Stale reminder settings' using errcode='40001'; end if;
  end if;
  if not new_enabled or not plan_enabled or not deadline_enabled or not habits_on
    or not morning_on or not evening_on or not weekly_on
  then
    with cancelled as (
      update public.reminder_occurrences o set state='cancelled', updated_at=stamp
      where o.owner_id=u and o.category<>'test' and o.state='active'
        and (not new_enabled
          or (o.category='task_plan' and not plan_enabled)
          or (o.category='task_deadline' and not deadline_enabled)
          or (o.category='habits' and not habits_on)
          or (o.category='morning_review' and not morning_on)
          or (o.category='evening_review' and not evening_on)
          or (o.category='weekly_review' and not weekly_on))
      returning o.id
    )
    update public.reminder_deliveries d set
      state='cancelled', reason='disabled', next_attempt_at=null, updated_at=stamp
    from cancelled c
    where d.owner_id=u and d.occurrence_id=c.id and d.state in ('scheduled','deferred');
  end if;
  if prior.quiet_enabled and (not (item->>'quietEnabled')::boolean
    or prior.quiet_start<>item->>'quietStart' or prior.quiet_end<>item->>'quietEnd') then
    update public.reminder_deliveries set state='scheduled',reason=null,next_attempt_at=stamp,updated_at=stamp
      where owner_id=u and state='deferred' and reason='quiet_hours';
  end if;
  return true;
end $$;

create function public.register_push_device(item jsonb, device_hash text, request_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  envelope jsonb := jsonb_build_object('push_device',jsonb_build_object(
    'id',item->>'id','name',item->>'name','endpoint_hash',device_hash,
    'keys_hash',encode(sha256(convert_to((item->>'auth') || ':' || (item->>'p256dh'),'UTF8')),'hex')));
  k uuid;
  stamp timestamptz := clock_timestamp();
  old public.push_subscriptions%rowtype;
  prior public.push_subscriptions%rowtype;
  active_count integer;
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  insert into life_private.receipts values(u,request_id,envelope,now()) on conflict do nothing;
  if not found then
    if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=envelope) then
      return true;
    end if;
    raise exception 'Request mismatch' using errcode='40001';
  end if;
  if item is null or jsonb_typeof(item) <> 'object'
    or (select count(*) from jsonb_object_keys(item)) <> 5
    or not (item ?& array['id','name','endpoint','p256dh','auth'])
    or jsonb_typeof(item->'id') <> 'string'
    or jsonb_typeof(item->'name') <> 'string'
    or jsonb_typeof(item->'endpoint') <> 'string'
    or jsonb_typeof(item->'p256dh') <> 'string'
    or jsonb_typeof(item->'auth') <> 'string'
    or device_hash is null or device_hash !~ '^[A-Za-z0-9_-]{43}$'
    or item->>'id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or length(item->>'name') not between 1 and 60 or item->>'name' <> btrim(item->>'name')
    or item->>'name' !~ '[^[:space:]]' or item->>'name' ~ '[[:cntrl:]]'
    or length(item->>'endpoint') not between 20 and 2048
    or item->>'endpoint' !~ '^https://(fcm\.googleapis\.com|wns[0-9]+-[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]#\\?][^[:space:]#\\]*$'
    or device_hash <> translate(encode(sha256(convert_to(item->>'endpoint','UTF8')),'base64'),'+/=','-_')
    or item->>'p256dh' !~ '^B[A-Za-z0-9_-]{86}$'
    or item->>'auth' !~ '^[A-Za-z0-9_-]{22}$'
  then
    raise exception 'Invalid push device' using errcode='22023';
  end if;
  k := (item->>'id')::uuid;
  perform 1 from life_private.owner where uid=u for update;
  select * into prior from public.push_subscriptions where owner_id=u and id=k for update;
  if prior.state='active' and prior.endpoint=item->>'endpoint' and prior.name=item->>'name'
    and prior.auth=item->>'auth' and prior.p256dh=item->>'p256dh' then return true; end if;
  select * into old from public.push_subscriptions
    where endpoint_hash=device_hash and state='active' for update;
  if old.id is not null and old.owner_id <> u then
    raise exception 'Invalid push device' using errcode='22023';
  end if;
  if old.id is not null and old.id <> k then
    update public.push_subscriptions set state='revoked',activated_at=null,endpoint=null,p256dh=null,auth=null,
      revoked_at=coalesce(revoked_at,stamp),updated_at=stamp
      where owner_id=u and id=old.id and state='active';
    update public.reminder_deliveries set state='cancelled',reason='device_replaced',
      next_attempt_at=null,claim_token=null,lease_expires_at=null,updated_at=stamp
      where owner_id=u and device_id=old.id and state in ('scheduled','deferred');
  end if;
  select count(*) into active_count from public.push_subscriptions
    where owner_id=u and state='active' and id<>k;
  if active_count >= 20 then
    raise exception 'Too many push devices' using errcode='22023';
  end if;
  if prior.id is null then
    insert into public.push_subscriptions(owner_id,id,name,endpoint,endpoint_hash,p256dh,auth,
      state,created_at,updated_at,activated_at,last_used_at,revoked_at)
    values(u,k,item->>'name',item->>'endpoint',device_hash,item->>'p256dh',item->>'auth',
      'active',stamp,stamp,stamp,null,null);
  else
    update public.push_subscriptions set name=item->>'name',endpoint=item->>'endpoint',
      endpoint_hash=device_hash,p256dh=item->>'p256dh',auth=item->>'auth',state='active',
      updated_at=stamp,
      activated_at=case when prior.state='active' then prior.activated_at else stamp end,
      revoked_at=null
      where owner_id=u and id=k;
  end if;
  return true;
end $$;

create function public.remove_push_device(target_device uuid, request_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  envelope jsonb := jsonb_build_object('remove_device',target_device);
  stamp timestamptz := clock_timestamp();
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  if target_device is null then raise exception 'Invalid push device' using errcode='22023'; end if;
  insert into life_private.receipts values(u,request_id,envelope,now()) on conflict do nothing;
  if not found then
    if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=envelope) then
      return true;
    end if;
    raise exception 'Request mismatch' using errcode='40001';
  end if;
  perform 1 from life_private.owner where uid=u for update;
  update public.push_subscriptions set state='revoked',activated_at=null,endpoint=null,p256dh=null,auth=null,
    revoked_at=coalesce(revoked_at,stamp),updated_at=stamp
    where owner_id=u and id=target_device and state='active';
  update public.reminder_deliveries set state='cancelled',reason='device_removed',
    next_attempt_at=null,claim_token=null,lease_expires_at=null,updated_at=stamp
    where owner_id=u and device_id=target_device and state in ('scheduled','deferred');
  return true;
end $$;

create function public.queue_test_reminder(target_device uuid, request_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  envelope jsonb := jsonb_build_object('test_device',target_device);
  stamp timestamptz := clock_timestamp();
  target public.push_subscriptions%rowtype;
  occ uuid;
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  if target_device is null then raise exception 'Invalid push device' using errcode='22023'; end if;
  insert into life_private.receipts values(u,request_id,envelope,now()) on conflict do nothing;
  if not found then
    if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=envelope) then
      return true;
    end if;
    raise exception 'Request mismatch' using errcode='40001';
  end if;
  perform 1 from life_private.owner where uid=u for update;
  select * into target from public.push_subscriptions
    where owner_id=u and id=target_device and state='active';
  if target.id is null then raise exception 'Invalid push device' using errcode='22023'; end if;
  occ := gen_random_uuid();
  insert into public.reminder_occurrences(owner_id,id,category,local_day,source_id,source_version,
    due_at,expires_at,state,created_at,updated_at)
  values(u,occ,'test',(stamp at time zone 'Asia/Kolkata')::date,
    request_id,0,stamp,stamp + interval '10 minutes','active',stamp,stamp);
  insert into public.reminder_deliveries(owner_id,id,occurrence_id,device_id,device_name,state,
    attempt_count,next_attempt_at,created_at,updated_at)
  values(u,gen_random_uuid(),occ,target.id,target.name,'scheduled',0,stamp,stamp,stamp);
  return true;
end $$;

create function public.reminder_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  p public.reminder_preferences%rowtype;
  settings jsonb;
  devices jsonb;
  history jsonb;
  health jsonb;
  stamp timestamptz := statement_timestamp();
begin
  if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
  select * into p from public.reminder_preferences where owner_id=u;
  settings := jsonb_build_object(
    'version',coalesce(p.version,0),
    'enabled',coalesce(p.enabled,false),
    'quietEnabled',coalesce(p.quiet_enabled,false),
    'quietStart',coalesce(p.quiet_start,'22:00'),
    'quietEnd',coalesce(p.quiet_end,'07:00'),
    'taskPlan',jsonb_build_object('enabled',coalesce(p.task_plan_enabled,true),
      'time',coalesce(p.task_plan_time,'09:00')),
    'taskDeadline',jsonb_build_object('enabled',coalesce(p.task_deadline_enabled,true),
      'leadMinutes',coalesce(p.task_deadline_lead,30)),
    'habits',jsonb_build_object('enabled',coalesce(p.habits_enabled,true),
      'time',coalesce(p.habits_time,'09:00')),
    'morningReview',jsonb_build_object('enabled',coalesce(p.morning_review_enabled,true),
      'time',coalesce(p.morning_review_time,'07:00')),
    'eveningReview',jsonb_build_object('enabled',coalesce(p.evening_review_enabled,true),
      'time',coalesce(p.evening_review_time,'21:00')),
    'weeklyReview',jsonb_build_object('enabled',coalesce(p.weekly_review_enabled,true),
      'time',coalesce(p.weekly_review_time,'19:00'))
  );
  select coalesce(jsonb_agg(jsonb_build_object(
      'id',d.id,'name',d.name,'state',d.state,'createdAt',d.created_at,
      'lastUsedAt',d.last_used_at
    ) order by (d.state = 'active') desc, coalesce(d.revoked_at,d.updated_at) desc, d.id), '[]'::jsonb)
  into devices
  from (
    select * from public.push_subscriptions where owner_id=u
    order by (state = 'active') desc, coalesce(revoked_at,updated_at) desc, id
    limit 20
  ) d;
  select coalesce(jsonb_agg(jsonb_build_object(
      'category',h.category,'localDay',h.local_day,'dueAt',h.due_at,'state',h.state,
      'attemptCount',h.attempt_count,'reason',h.reason,'deviceName',h.device_name,
      'updatedAt',h.updated_at,'nextAttemptAt',h.next_attempt_at
    ) order by h.updated_at desc, h.id desc), '[]'::jsonb)
  into history
  from (
    select d.*,o.category,o.local_day,o.due_at
    from public.reminder_deliveries d
    join public.reminder_occurrences o on o.owner_id=d.owner_id and o.id=d.occurrence_id
    where d.owner_id=u
    order by d.updated_at desc, d.id desc
    limit 50
  ) h;
  select jsonb_build_object(
    'lastAttemptAt',s.last_attempt_at,
    'lastSuccessAt',s.last_success_at,
    'healthy',coalesce(s.last_success_at > stamp - interval '10 minutes',false)
  )
  into health
  from (select 1) one
  left join public.reminder_scheduler s on s.owner_id=u;
  return jsonb_build_object(
    'settings',settings,
    'devices',devices,
    'history',history,
    'health',health,
    'vapidPublicKey',null
  );
end $$;

create function public.reminder_worker_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid;
  stamp timestamptz := statement_timestamp();
  today date := (stamp at time zone 'Asia/Kolkata')::date;
  week_start date := date_trunc('week',today::timestamp)::date;
  p public.reminder_preferences%rowtype;
  settings jsonb;
  tasks jsonb;
  habits jsonb;
  logs jsonb;
  reviews jsonb;
  devices jsonb;
begin
  select uid into u from life_private.owner order by singleton limit 1;
  if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
  select * into p from public.reminder_preferences where owner_id=u;
  settings := jsonb_build_object(
    'enabled',coalesce(p.enabled,false),
    'enabledAt',p.enabled_at,
    'activeSince',coalesce(p.active_since,'{}'::jsonb),
    'quietEnabled',coalesce(p.quiet_enabled,false),
    'quietStart',coalesce(p.quiet_start,'22:00'),
    'quietEnd',coalesce(p.quiet_end,'07:00'),
    'taskPlan',jsonb_build_object('enabled',coalesce(p.task_plan_enabled,true),
      'time',coalesce(p.task_plan_time,'09:00')),
    'taskDeadline',jsonb_build_object('enabled',coalesce(p.task_deadline_enabled,true),
      'leadMinutes',coalesce(p.task_deadline_lead,30)),
    'habits',jsonb_build_object('enabled',coalesce(p.habits_enabled,true),
      'time',coalesce(p.habits_time,'09:00')),
    'morningReview',jsonb_build_object('enabled',coalesce(p.morning_review_enabled,true),
      'time',coalesce(p.morning_review_time,'07:00')),
    'eveningReview',jsonb_build_object('enabled',coalesce(p.evening_review_enabled,true),
      'time',coalesce(p.evening_review_time,'21:00')),
    'weeklyReview',jsonb_build_object('enabled',coalesce(p.weekly_review_enabled,true),
      'time',coalesce(p.weekly_review_time,'19:00'))
  );
  select coalesce(jsonb_agg(jsonb_build_object(
      'id',t.id,'version',t.version,'planned',t.planned,'time',t.time,
      'cutoff',t.cutoff,'deadline',t.deadline,'done',t.done
    ) order by coalesce(t.cutoff,t.planned,'9999-12-31'),t.id), '[]'::jsonb)
  into tasks
  from (
    select * from public.tasks
    where owner_id=u and p.enabled and (planned between today and today + 1
      or cutoff between today and today + 8)
    order by coalesce(cutoff,planned,'9999-12-31'),id
    limit 301
  ) t;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id',h.id,'version',h.version,'start',h.start,'retired',h.retired,
      'days',h.days
    ) order by h.position,h.id), '[]'::jsonb)
  into habits
  from (
    select h.*,r.days
    from public.habits h
    left join lateral (
      select days from public.habit_rules
      where owner_id=h.owner_id and id=h.id and effective<=today
      order by effective desc limit 1
    ) r on true
    where h.owner_id=u and p.enabled and h.start<=today and (h.retired is null or h.retired>=today - 1)
    order by h.position,h.id
    limit 301
  ) h;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id',l.id,'day',l.day,'result',l.result
    ) order by l.day,l.id), '[]'::jsonb)
  into logs
  from (
    -- Include yesterday so a claim held across IST midnight still rechecks
    -- a habit completion recorded for its local day.
    select id,day,result from public.habit_logs
    where owner_id=u and p.enabled and day between today - 1 and today
    order by day,id
    limit 601
  ) l;
  select coalesce(jsonb_agg(jsonb_build_object('kind',e.kind,'day',e.day) order by e.kind,e.day), '[]'::jsonb)
  into reviews
  from public.journal_entries e
  where e.owner_id=u and p.enabled and (
    (e.kind in ('Morning','Day') and e.day between today - 1 and today)
    or (e.kind='Week' and e.day in (week_start,week_start - 7))
  );
  select coalesce(jsonb_agg(jsonb_build_object(
      'id',s.id,'updatedAt',s.updated_at,'activatedAt',s.activated_at
    ) order by s.id), '[]'::jsonb)
  into devices
  from (
    select id,updated_at,activated_at from public.push_subscriptions
    where owner_id=u and state='active'
    order by id
    limit 20
  ) s;
  return jsonb_build_object(
    'now',stamp,
    'today',today,
    'settings',settings,
    'tasks',tasks,
    'habits',habits,
    'logs',logs,
    'reviews',reviews,
    'devices',devices
  );
end $$;

create function public.reminder_sync_occurrences(items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  u uuid;
  stamp timestamptz := statement_timestamp();
  p public.reminder_preferences%rowtype;
  x jsonb;
  cat text;
  day_value date;
  src uuid;
  ver integer;
  due_value timestamptz;
  expires_value timestamptz;
  occ uuid;
  existing_state text;
  inserted integer := 0;
  since_value timestamptz;
begin
  select uid into u from life_private.owner order by singleton limit 1;
  if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 100 then
    raise exception 'Invalid reminder occurrences' using errcode='22023';
  end if;
  select * into p from public.reminder_preferences where owner_id=u;
  if p.owner_id is null or not p.enabled then return 0; end if;
  if not exists(select 1 from public.push_subscriptions where owner_id=u and state='active') then
    return 0;
  end if;
  -- A completed task cancels its pending schedules before any new generation.
  with done_occ as (
    update public.reminder_occurrences o set state='cancelled', updated_at=stamp
    from public.tasks t
    where o.owner_id=u and t.owner_id=u and t.id=o.source_id
      and o.category in ('task_plan','task_deadline') and o.state='active' and t.done
    returning o.id
  )
  update public.reminder_deliveries d set
    state='cancelled', reason='completed', next_attempt_at=null, updated_at=stamp
  from done_occ c
  where d.owner_id=u and d.occurrence_id=c.id and d.state in ('scheduled','deferred');
  for x in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(x) <> 'object'
      or (select count(*) from jsonb_object_keys(x)) <> 6
      or not (x ?& array['category','localDay','sourceId','sourceVersion','dueAt','expiresAt'])
      or jsonb_typeof(x->'category') <> 'string'
      or jsonb_typeof(x->'localDay') <> 'string'
      or jsonb_typeof(x->'sourceId') <> 'string'
      or jsonb_typeof(x->'sourceVersion') <> 'number'
      or jsonb_typeof(x->'dueAt') <> 'string'
      or jsonb_typeof(x->'expiresAt') <> 'string'
    then
      raise exception 'Invalid reminder occurrences' using errcode='22023';
    end if;
    cat := x->>'category';
    if cat not in ('task_plan','task_deadline','habits','morning_review','evening_review','weekly_review')
      or x->>'localDay' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or x->>'sourceId' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or x->>'dueAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
      or x->>'expiresAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
      or (x->>'sourceVersion') !~ '^(0|[1-9][0-9]{0,8})$'
      or jsonb_typeof(x->'sourceVersion') <> 'number'
    then
      raise exception 'Invalid reminder occurrences' using errcode='22023';
    end if;
    if cat = 'task_plan' and not p.task_plan_enabled then continue; end if;
    if cat = 'task_deadline' and not p.task_deadline_enabled then continue; end if;
    if cat = 'habits' and not p.habits_enabled then continue; end if;
    if cat = 'morning_review' and not p.morning_review_enabled then continue; end if;
    if cat = 'evening_review' and not p.evening_review_enabled then continue; end if;
    if cat = 'weekly_review' and not p.weekly_review_enabled then continue; end if;
    begin
      day_value := (x->>'localDay')::date;
      src := (x->>'sourceId')::uuid;
      ver := (x->>'sourceVersion')::integer;
      due_value := (x->>'dueAt')::timestamptz;
      expires_value := (x->>'expiresAt')::timestamptz;
    exception when data_exception then
      raise exception 'Invalid reminder occurrences' using errcode='22023';
    end;
    if x->>'localDay' <> to_char(day_value,'YYYY-MM-DD')
      or not (p.enabled_at is not null and due_value >= p.enabled_at)
      or due_value < stamp - interval '24 hours' or due_value > stamp + interval '2 minutes'
      or expires_value <= due_value or expires_value <= stamp
      or ver > 2147483646
    then
      continue;
    end if;
    since_value := coalesce((p.active_since->>cat)::timestamptz,p.enabled_at);
    if since_value is null or due_value < since_value then continue; end if;
    -- A device registered after a reminder's intended instant must not receive
    -- that overdue occurrence.
    if not exists(select 1 from public.push_subscriptions s
      where s.owner_id=u and s.state='active' and s.activated_at <= due_value)
    then
      continue;
    end if;
    -- Recheck the source before creating or reactivating an occurrence so a
    -- stale schedule cannot resurrect a completed, retired, logged or removed
    -- source between worker reads. Delivery claims repeat these checks.
    if cat in ('task_plan','task_deadline') then
      if not exists(select 1 from public.tasks t
        where t.owner_id=u and t.id=src and t.version=ver and not t.done
          and (cat='task_deadline' or t.planned=day_value)
          and (cat='task_plan' or t.cutoff is not null))
      then
        continue;
      end if;
    elsif cat='habits' then
      if not exists(select 1 from public.habits h
        where h.owner_id=u and h.id=src and h.version=ver and h.start<=day_value
          and (h.retired is null or h.retired>day_value))
      then
        continue;
      end if;
      if exists(select 1 from public.habit_logs l
        where l.owner_id=u and l.id=src and l.day=day_value and l.result<>'unlogged')
      then
        continue;
      end if;
      if not exists(select 1 from public.habit_rules hr
        where hr.owner_id=u and hr.id=src and hr.effective<=day_value
          and extract(isodow from day_value)::integer = any(hr.days)
          and hr.effective=(select max(x.effective) from public.habit_rules x
            where x.owner_id=u and x.id=src and x.effective<=day_value))
      then
        continue;
      end if;
    end if;
    occ := null;
    existing_state := null;
    select o.id,o.state into occ,existing_state from public.reminder_occurrences o
      where o.owner_id=u and o.category=cat and o.local_day=day_value and o.source_id=src
        and o.due_at=due_value for update;
    if occ is null then
      insert into public.reminder_occurrences(owner_id,id,category,local_day,source_id,source_version,
        due_at,expires_at,state,created_at,updated_at)
      values(u,gen_random_uuid(),cat,day_value,src,ver,due_value,expires_value,'active',stamp,stamp)
      on conflict (owner_id,category,local_day,source_id,due_at) do nothing
      returning id into occ;
      if occ is not null then
        inserted := inserted + 1;
      else
        select o.id,o.state into occ,existing_state from public.reminder_occurrences o
          where o.owner_id=u and o.category=cat and o.local_day=day_value and o.source_id=src
            and o.due_at=due_value for update;
      end if;
    end if;
    if occ is not null then
      if existing_state = 'active' then
        update public.reminder_occurrences o set source_version=greatest(o.source_version,ver),
          expires_at=expires_value, updated_at=stamp
        where o.owner_id=u and o.id=occ and (o.source_version<ver or o.expires_at<>expires_value);
      elsif existing_state = 'cancelled' then
        -- Re-activate a cancelled occurrence only when no delivery was ever
        -- attempted. Previously accepted or attempted reminders never replay.
        if exists(select 1 from public.reminder_deliveries d
          where d.owner_id=u and d.occurrence_id=occ
            and (d.attempt_count > 0 or d.state in ('claimed','accepted','indeterminate','failed','expired','skipped')))
        then
          occ := null;
        else
          update public.reminder_occurrences o set state='active',
            source_version=greatest(o.source_version,ver), expires_at=expires_value, updated_at=stamp
          where o.owner_id=u and o.id=occ;
        end if;
      elsif existing_state is not null then
        occ := null;
      end if;
    end if;
    if occ is not null then
      -- A source can become eligible again before reconciliation sees the
      -- cancellation (e.g. undo a habit log). Never replay an attempted send.
      update public.reminder_deliveries d set state='scheduled',reason=null,
        next_attempt_at=due_value,updated_at=stamp
      from public.push_subscriptions s
      where d.owner_id=u and d.occurrence_id=occ and s.owner_id=u and s.id=d.device_id
        and s.state='active' and s.activated_at<=due_value and d.state='cancelled' and d.attempt_count=0
        and (existing_state='cancelled' or d.reason in ('completed','source_changed','source_missing',
          'habit_retired','habit_not_scheduled','habit_logged','review_recorded'));
      insert into public.reminder_deliveries(owner_id,id,occurrence_id,device_id,device_name,
        state,attempt_count,next_attempt_at,created_at,updated_at)
      select u,gen_random_uuid(),occ,s.id,s.name,'scheduled',0,due_value,stamp,stamp
      from public.push_subscriptions s
      where s.owner_id=u and s.state='active' and s.activated_at <= due_value
      on conflict do nothing;
      -- An amended source schedule cancels older pending occurrences.
      with changed as (
        update public.reminder_occurrences o set state='cancelled', updated_at=stamp
        where o.owner_id=u and o.category=cat and o.source_id=src and o.id<>occ
          and o.state='active' and o.expires_at > stamp
          and (o.local_day<>day_value or o.due_at<>due_value)
        returning o.id
      )
      update public.reminder_deliveries d set
        state='cancelled', reason='source_changed', next_attempt_at=null, updated_at=stamp
      from changed c
      where d.owner_id=u and d.occurrence_id=c.id and d.state in ('scheduled','deferred');
    end if;
  end loop;
  return inserted;
end $$;

-- Reconciliation and final authorization use the same owner-scoped source checks.
-- STABLE keeps task/rule/log/review reads on the calling statement's snapshot.
create function life_private.reminder_eligibility(
  o public.reminder_occurrences, p public.reminder_preferences,
  out reason text, out valid_until timestamptz
) language plpgsql stable set search_path = '' as $$
declare
  task record;
  habit record;
  due timestamp;
  review_kind text;
  review_day date := o.local_day;
begin
  valid_until := o.expires_at;
  if o.category='test' then return; end if;
  if p.owner_id is distinct from o.owner_id or not p.enabled or o.due_at<p.enabled_at
    or o.due_at<coalesce((p.active_since->>o.category)::timestamptz,p.enabled_at)
    or (o.category='task_plan' and not p.task_plan_enabled)
    or (o.category='task_deadline' and not p.task_deadline_enabled)
    or (o.category='habits' and not p.habits_enabled)
    or (o.category='morning_review' and not p.morning_review_enabled)
    or (o.category='evening_review' and not p.evening_review_enabled)
    or (o.category='weekly_review' and not p.weekly_review_enabled)
  then
    reason := 'disabled';
    return;
  end if;

  if o.category in ('task_plan','task_deadline') then
    select t.done,t.planned,t.time,t.cutoff,t.deadline into task
      from public.tasks t where t.owner_id=o.owner_id and t.id=o.source_id;
    if not found then reason := 'source_missing';
    elsif task.done then reason := 'completed';
    elsif o.category='task_plan' then
      due := task.planned + coalesce(task.time,p.task_plan_time)::time;
    else
      due := task.cutoff + coalesce(task.deadline,p.task_plan_time)::time;
      valid_until := least(valid_until, (case when task.deadline is null
        then (task.cutoff+1)::timestamp else due + interval '1 minute' end) at time zone 'Asia/Kolkata');
      due := due - make_interval(mins => p.task_deadline_lead);
    end if;
  elsif o.category='habits' then
    select h.start,h.retired,(select hr.days from public.habit_rules hr
      where hr.owner_id=h.owner_id and hr.id=h.id and hr.effective<=o.local_day
      order by hr.effective desc limit 1) as days into habit
      from public.habits h where h.owner_id=o.owner_id and h.id=o.source_id;
    if not found then reason := 'source_missing';
    elsif habit.retired<=o.local_day then reason := 'habit_retired';
    elsif habit.start>o.local_day or habit.days is null
      or not (extract(isodow from o.local_day)::integer = any(habit.days))
    then reason := 'habit_not_scheduled';
    elsif exists(select 1 from public.habit_logs l
      where l.owner_id=o.owner_id and l.id=o.source_id and l.day=o.local_day and l.result<>'unlogged')
    then reason := 'habit_logged';
    end if;
    due := o.local_day + p.habits_time::time;
  else
    if o.category='morning_review' then
      review_kind := 'Morning';
      due := o.local_day + p.morning_review_time::time;
    elsif o.category='evening_review' then
      review_kind := 'Day';
      due := o.local_day + p.evening_review_time::time;
    else
      if extract(isodow from o.local_day)<>7 then reason := 'source_changed'; return; end if;
      review_kind := 'Week';
      review_day := o.local_day - 6;
      due := o.local_day + p.weekly_review_time::time;
    end if;
    if exists(select 1 from public.journal_entries e
      where e.owner_id=o.owner_id and e.kind=review_kind and e.day=review_day)
    then reason := 'review_recorded'; end if;
  end if;
  if reason is not null then return; end if;
  if due is null then reason := 'source_missing';
  elsif due::date<>o.local_day or (due at time zone 'Asia/Kolkata')<>o.due_at
  then reason := 'source_changed';
  end if;
end $$;
revoke all on function life_private.reminder_eligibility(public.reminder_occurrences,public.reminder_preferences)
  from public,anon,authenticated,service_role;

create function public.reminder_reconcile_occurrences(keep jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
<<reconcile>>
declare
  u uuid;
  stamp timestamptz := clock_timestamp();
  p public.reminder_preferences%rowtype;
  k jsonb;
  r public.reminder_occurrences%rowtype;
  reason text;
  has_devices boolean;
  cancelled integer := 0;
begin
  select uid into u from life_private.owner order by singleton limit 1;
  if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
  if keep is null or jsonb_typeof(keep) <> 'array' or jsonb_array_length(keep) > 1000 then
    raise exception 'Invalid reminder occurrences' using errcode='22023';
  end if;
  for k in select value from jsonb_array_elements(keep) loop
    if jsonb_typeof(k) <> 'object'
      or (select count(*) from jsonb_object_keys(k)) <> 4
      or not (k ?& array['category','localDay','sourceId','dueAt'])
      or jsonb_typeof(k->'category') <> 'string'
      or jsonb_typeof(k->'localDay') <> 'string'
      or jsonb_typeof(k->'sourceId') <> 'string'
      or jsonb_typeof(k->'dueAt') <> 'string'
      or (k->>'category') not in ('task_plan','task_deadline','habits',
        'morning_review','evening_review','weekly_review')
      or k->>'localDay' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or k->>'sourceId' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or k->>'dueAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
    then
      raise exception 'Invalid reminder occurrences' using errcode='22023';
    end if;
    begin
      perform (k->>'localDay')::date, (k->>'sourceId')::uuid, (k->>'dueAt')::timestamptz;
    exception when data_exception then
      raise exception 'Invalid reminder occurrences' using errcode='22023';
    end;
  end loop;
  select * into p from public.reminder_preferences where owner_id=u;
  has_devices := exists(select 1 from public.push_subscriptions where owner_id=u and state='active');
  with expired_occ as (
    update public.reminder_occurrences o set state='expired', updated_at=stamp
    where o.owner_id=u and o.category<>'test' and o.state='active' and o.expires_at <= stamp
    returning o.id
  )
  update public.reminder_deliveries d set state='expired', reason='expired',
    next_attempt_at=null, updated_at=stamp
  from expired_occ e
  where d.owner_id=u and d.occurrence_id=e.id and d.state in ('scheduled','deferred');
  -- Older active occurrences can still be valid when a deadline has a long
  -- lead time. They are rechecked when claimed or expire normally.
  for r in
    select o.*
    from public.reminder_occurrences o
    where o.owner_id=u and o.category<>'test' and o.state='active'
      and o.due_at >= stamp - interval '24 hours'
      and not exists (
        select 1 from jsonb_array_elements(keep) kk
        where kk->>'category'=o.category
          and (kk->>'localDay')::date=o.local_day
          and (kk->>'sourceId')::uuid=o.source_id
          and (kk->>'dueAt')::timestamptz=o.due_at
      )
    order by o.due_at,o.id
    for update of o skip locked
  loop
    select e.reason into reason from life_private.reminder_eligibility(r,p) e;
    if not has_devices and reason is distinct from 'disabled' then reason := 'device_unavailable'; end if;
    reason := coalesce(reason,'source_changed');
    update public.reminder_occurrences set state='cancelled', updated_at=stamp
      where owner_id=u and id=r.id;
    update public.reminder_deliveries set state='cancelled', reason=reconcile.reason,
      next_attempt_at=null, updated_at=stamp
      where owner_id=u and occurrence_id=r.id and state in ('scheduled','deferred');
    cancelled := cancelled + 1;
  end loop;
  return cancelled;
end $$;

create function public.reminder_claim(batch_size integer default 5) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  u uuid;
  stamp timestamptz := clock_timestamp();
  result jsonb;
begin
  select uid into u from life_private.owner order by singleton limit 1;
  if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
  if batch_size is null or batch_size < 1 or batch_size > 10 then
    raise exception 'Invalid batch size' using errcode='22023';
  end if;
  update public.reminder_deliveries set
    state=case when dispatch_started then 'indeterminate' else 'scheduled' end,
    reason='lease_expired',claim_token=null,lease_expires_at=null,
    next_attempt_at=case when not dispatch_started then stamp end,updated_at=stamp
    where owner_id=u and state='claimed' and lease_expires_at <= stamp;
  update public.reminder_deliveries set
    state='failed',reason='attempts_exhausted',next_attempt_at=null,updated_at=stamp
    where owner_id=u and state in ('scheduled','deferred') and attempt_count >= 6;
  update public.reminder_occurrences set state='expired',updated_at=stamp
    where owner_id=u and state='active' and expires_at <= stamp;
  update public.reminder_deliveries d set
    state='expired',reason='expired',next_attempt_at=null,updated_at=stamp
    from public.reminder_occurrences o
    where d.owner_id=u and o.owner_id=d.owner_id and o.id=d.occurrence_id
      and d.state in ('scheduled','deferred')
      and (o.state='expired' or o.expires_at <= stamp);
  update public.reminder_deliveries d set
    state='cancelled',reason='source_changed',next_attempt_at=null,updated_at=stamp
    from public.reminder_occurrences o
    where d.owner_id=u and o.owner_id=d.owner_id and o.id=d.occurrence_id
      and d.state in ('scheduled','deferred') and o.state <> 'active';
  with due as (
    select d.owner_id,d.id
    from public.reminder_deliveries d
    join public.reminder_occurrences o on o.owner_id=d.owner_id and o.id=d.occurrence_id
    where d.owner_id=u and d.state in ('scheduled','deferred')
      and d.next_attempt_at <= stamp and d.attempt_count < 6 and o.state='active'
    order by d.next_attempt_at,d.created_at,d.id
    limit batch_size
    for update of d skip locked
  ), claimed as (
    update public.reminder_deliveries d set
      state='claimed',dispatch_started=false,
      claim_token=gen_random_uuid(),lease_expires_at=stamp + interval '3 minutes',
      next_attempt_at=null,updated_at=stamp
    from due
    where d.owner_id=due.owner_id and d.id=due.id
    returning d.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'deliveryId',c.id,
    'claimToken',c.claim_token,
    'attemptCount',c.attempt_count+1,
    'deviceId',c.device_id,
    'deviceName',c.device_name,
    'deviceState',s.state,
    'endpoint',case when s.state='active' then s.endpoint else null end,
    'p256dh',case when s.state='active' then s.p256dh else null end,
    'auth',case when s.state='active' then s.auth else null end,
    'deviceUpdatedAt',s.updated_at,
    'occurrenceId',o.id,
    'category',o.category,
    'localDay',o.local_day,
    'sourceId',o.source_id,
    'sourceVersion',o.source_version,
    'dueAt',o.due_at,
    'expiresAt',o.expires_at
  ) order by c.updated_at,c.id), '[]'::jsonb)
  into result
  from claimed c
  join public.push_subscriptions s on s.owner_id=c.owner_id and s.id=c.device_id
  join public.reminder_occurrences o on o.owner_id=c.owner_id and o.id=c.occurrence_id;
  return result;
end $$;

-- Lock only this delivery before taking the final authorization snapshot.
-- A denial settles the claim here; a stale token cannot touch another send.
create function public.reminder_begin_send(p_delivery_id uuid,p_claim_token uuid,p_device_updated_at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  delivery public.reminder_deliveries%rowtype;
  gate record;
  stamp timestamptz;
  local_now timestamp;
  outcome text := 'cancelled';
  resume_at timestamptz;
begin
  select d.* into delivery from public.reminder_deliveries d
    join life_private.owner a on a.uid=d.owner_id
    where d.id=p_delivery_id and d.claim_token=p_claim_token
      and d.state='claimed' and not d.dispatch_started and d.attempt_count<6
    for update of d;
  if not found then return false; end if;

  select o.state,o.due_at,o.expires_at,e.reason,e.valid_until,
    s.state='active' and s.updated_at=p_device_updated_at and s.activated_at<=o.due_at as authorized,
    o.category<>'test' and p.quiet_enabled as quiet_enabled,
    p.quiet_start::time as quiet_start,p.quiet_end::time as quiet_end
  into gate
  from life_private.owner a
  join public.push_subscriptions s on s.owner_id=a.uid and s.id=delivery.device_id
  join public.reminder_occurrences o on o.owner_id=a.uid and o.id=delivery.occurrence_id
  left join public.reminder_preferences p on p.owner_id=a.uid
  cross join lateral life_private.reminder_eligibility(o,p) e
  where a.uid=delivery.owner_id;
  stamp := clock_timestamp();
  if not found or delivery.lease_expires_at<=stamp or gate.due_at>stamp then return false; end if;
  local_now := stamp at time zone 'Asia/Kolkata';
  if gate.expires_at<=stamp or gate.state='expired' or (gate.reason is null and gate.valid_until<=stamp) then
    outcome := 'expired';
    gate.reason := 'expired';
  elsif gate.authorized is not true then
    gate.reason := 'device_unavailable';
  elsif gate.state<>'active' then
    gate.reason := coalesce(gate.reason,'source_changed');
  elsif gate.reason is null and gate.quiet_enabled and (
    (gate.quiet_start<gate.quiet_end and local_now::time>=gate.quiet_start and local_now::time<gate.quiet_end)
    or (gate.quiet_start>gate.quiet_end and (local_now::time>=gate.quiet_start or local_now::time<gate.quiet_end))
  ) then
    gate.reason := 'quiet_hours';
    resume_at := (local_now::date + gate.quiet_end
      + case when local_now::time>=gate.quiet_end then interval '1 day' else interval '0' end)
      at time zone 'Asia/Kolkata';
    if resume_at>=gate.valid_until then
      outcome := 'skipped';
      resume_at := null;
    else
      outcome := 'deferred';
    end if;
  end if;
  if gate.reason is not null then
    update public.reminder_deliveries set state=outcome,reason=gate.reason,next_attempt_at=resume_at,
      claim_token=null,lease_expires_at=null,updated_at=stamp
      where owner_id=delivery.owner_id and id=delivery.id;
    return false;
  end if;
  -- Commit the ambiguity boundary before the worker starts external I/O.
  update public.reminder_deliveries set dispatch_started=true,attempt_count=attempt_count+1,
    last_attempt_at=stamp,updated_at=stamp
    where owner_id=delivery.owner_id and id=delivery.id;
  return true;
end $$;

create function public.reminder_finish(p_delivery_id uuid, p_claim_token uuid, p_state text,
  p_reason text, p_next_attempt_at timestamptz, p_accepted_at timestamptz,
  p_device_updated_at timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  u uuid;
  stamp timestamptz := clock_timestamp();
  device uuid;
  revoked uuid;
begin
  select uid into u from life_private.owner order by singleton limit 1;
  if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
  if p_delivery_id is null or p_claim_token is null or p_state is null
    or p_device_updated_at is null
    or p_state not in ('scheduled','deferred','accepted','failed','expired','cancelled','skipped','indeterminate')
    or (p_reason is not null and (length(p_reason) > 80 or p_reason !~ '^[a-z][a-z0-9_]*$'))
    or (p_state in ('scheduled','deferred') and (p_next_attempt_at is null or p_reason is null))
    or (p_state not in ('scheduled','deferred') and p_next_attempt_at is not null)
    or (p_state = 'accepted' and (p_reason is not null or p_accepted_at is null))
    or (p_state <> 'accepted' and p_accepted_at is not null)
  then
    raise exception 'Invalid delivery outcome' using errcode='22023';
  end if;
  update public.reminder_deliveries d set
    state=p_state,
    dispatch_started=false,
    reason=p_reason,
    next_attempt_at=p_next_attempt_at,
    accepted_at=case when p_state='accepted' then coalesce(p_accepted_at,stamp) else null end,
    claim_token=null,
    lease_expires_at=null,
    updated_at=stamp
  where d.owner_id=u and d.id=p_delivery_id and d.state='claimed' and d.claim_token=p_claim_token
    and (d.dispatch_started or p_state in ('expired','cancelled','skipped','deferred')
      or (p_state='scheduled' and p_reason='time_budget'))
  returning d.device_id into device;
  if not found then return false; end if;
  if p_state='accepted' then
    update public.push_subscriptions set last_used_at=stamp
      where owner_id=u and id=device and state='active';
  elsif p_state='failed' and p_reason='subscription_gone' then
    -- Revoke only the subscription that was actually claimed. If the device
    -- was re-registered while the push was in flight, keep the new device.
    update public.push_subscriptions set state='revoked',activated_at=null,endpoint=null,p256dh=null,auth=null,
      revoked_at=coalesce(revoked_at,stamp),updated_at=stamp
      where owner_id=u and id=device and state='active' and updated_at=p_device_updated_at
      returning id into revoked;
    if revoked is not null then
      update public.reminder_deliveries set state='cancelled',reason='device_revoked',
        next_attempt_at=null,claim_token=null,lease_expires_at=null,updated_at=stamp
        where owner_id=u and device_id=device and state in ('scheduled','deferred') and id<>p_delivery_id;
    end if;
  end if;
  return true;
end $$;

create function public.reminder_heartbeat(success boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  u uuid;
  stamp timestamptz := clock_timestamp();
begin
  select uid into u from life_private.owner order by singleton limit 1;
  if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
  if success is null then raise exception 'Invalid heartbeat' using errcode='22023'; end if;
  insert into public.reminder_scheduler(owner_id,last_attempt_at,last_success_at,updated_at)
  values(u,stamp,case when success then stamp end,stamp)
  on conflict (owner_id) do update set
    last_attempt_at=stamp,
    last_success_at=case when success then stamp else public.reminder_scheduler.last_success_at end,
    updated_at=stamp;
  delete from public.reminder_occurrences where owner_id=u and due_at < stamp - interval '30 days';
  delete from public.push_subscriptions s where s.owner_id=u and s.state='revoked'
    and s.revoked_at < stamp - interval '30 days'
    and not exists(select 1 from public.reminder_deliveries d where d.owner_id=u and d.device_id=s.id);
  return true;
end $$;

revoke all on function public.save_reminder_settings(jsonb,uuid),
  public.register_push_device(jsonb,text,uuid),public.remove_push_device(uuid,uuid),
  public.queue_test_reminder(uuid,uuid),public.reminder_snapshot()
  from public,anon,authenticated,service_role;
grant execute on function public.save_reminder_settings(jsonb,uuid),
  public.register_push_device(jsonb,text,uuid),public.remove_push_device(uuid,uuid),
  public.queue_test_reminder(uuid,uuid),public.reminder_snapshot() to authenticated;

revoke all on function public.reminder_worker_state(),public.reminder_sync_occurrences(jsonb),
  public.reminder_reconcile_occurrences(jsonb),public.reminder_claim(integer),
  public.reminder_begin_send(uuid,uuid,timestamptz),
  public.reminder_finish(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz),
  public.reminder_heartbeat(boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.reminder_worker_state(),public.reminder_sync_occurrences(jsonb),
  public.reminder_reconcile_occurrences(jsonb),public.reminder_claim(integer),
  public.reminder_begin_send(uuid,uuid,timestamptz),
  public.reminder_finish(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz),
  public.reminder_heartbeat(boolean) to service_role;

commit;
