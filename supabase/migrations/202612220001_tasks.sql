begin;
create schema if not exists life_private;
revoke all on schema life_private from public,anon,authenticated;
create table life_private.owner (
 singleton boolean primary key default true check(singleton),
 uid uuid unique not null references auth.users(id)
);
create function public.life_owner() returns boolean language sql stable security definer
set search_path='' as $$
 select exists(select 1 from life_private.owner where uid=auth.uid())
$$;
revoke all on function public.life_owner() from public,anon;
grant execute on function public.life_owner() to authenticated;
create table public.tasks (
 id uuid primary key, owner_id uuid not null references auth.users(id),
 title text not null check(length(trim(title)) between 1 and 120),
 planned date, time text check(time is null or (planned is not null and time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')),
 cutoff date, deadline text check(deadline is null or (cutoff is not null and deadline ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')),
 done boolean not null, completed_at timestamptz, version integer not null check(version>0),
 updated_at timestamptz not null default now()
);
alter table public.tasks enable row level security;
revoke all on public.tasks from public,anon,authenticated;
grant select on public.tasks to authenticated;
create policy read_own on public.tasks for select to authenticated
 using (owner_id=(select auth.uid()) and (select public.life_owner()));
create table life_private.receipts (
 owner_id uuid, request uuid, payload jsonb not null, created_at timestamptz default now(),
 primary key(owner_id,request)
);
create function public.save_task(item jsonb, request_id uuid) returns boolean language plpgsql
security definer set search_path='' as $$
declare u uuid:=auth.uid(); v int:=(item->>'version')::int; k uuid:=(item->>'id')::uuid;
 d boolean:=(item->>'done')::boolean;
begin
 if not public.life_owner() then raise exception 'Forbidden' using errcode='42501'; end if;
 insert into life_private.receipts values(u,request_id,item,now()) on conflict do nothing;
 if not found then
   if exists(select 1 from life_private.receipts where owner_id=u and request=request_id and payload=item) then return true; end if;
   raise exception 'Request mismatch' using errcode='40001';
 end if;
 if v=0 then
   insert into public.tasks(id,owner_id,title,planned,time,cutoff,deadline,done,completed_at,version)
   values(k,u,item->>'title',(item->>'planned')::date,item->>'time',(item->>'cutoff')::date,item->>'deadline',d,case when d then now() end,1)
   on conflict do nothing;
 else
   update public.tasks set title=item->>'title',planned=(item->>'planned')::date,time=item->>'time',
   cutoff=(item->>'cutoff')::date,deadline=item->>'deadline',done=d,
   completed_at=case when d then coalesce(completed_at,now()) end,version=v+1,updated_at=now()
   where id=k and owner_id=u and version=v;
 end if;
 if not found then raise exception 'Stale edit' using errcode='40001'; end if;
 return true;
end $$;
revoke all on function public.save_task(jsonb,uuid) from public,anon;
grant execute on function public.save_task(jsonb,uuid) to authenticated;
commit;
