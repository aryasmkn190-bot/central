-- Run once on a fresh Supabase project, as postgres.
begin;
create schema central;
revoke all on schema central from public, anon, authenticated;
create table central.admins (
  member uuid primary key references auth.users on delete cascade
);
create table central.channels (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 1 and 38),
  description text not null,
  created_at timestamptz not null default now()
);
create table central.following (
  member uuid references auth.users on delete cascade,
  channel uuid references central.channels on delete cascade,
  primary key (member,channel)
);
create index on central.following(channel);
create table central.posts (
  id uuid primary key default gen_random_uuid(),
  channel uuid not null references central.channels,
  author uuid references auth.users on delete set null,
  title text not null check (length(title) between 1 and 80),
  body text not null check (length(body) between 1 and 3000),
  image text,
  important boolean not null,
  broadcast boolean not null,
  created_at timestamptz not null default now()
);
create index on central.posts(created_at desc);
create table central.actions (
  member uuid references auth.users on delete cascade,
  post uuid references central.posts on delete cascade,
  saved boolean not null default false,
  seen boolean not null default false,
  reaction text,
  primary key(member,post)
);
create index on central.actions(post);
create table central.devices (
  id uuid primary key default gen_random_uuid(),
  member uuid not null references auth.users on delete cascade,
  installation uuid not null,
  destination text unique not null,
  address jsonb not null,
  unique(member,installation)
);
create table central.queue (
  device uuid references central.devices on delete cascade,
  post uuid references central.posts on delete cascade,
  due timestamptz not null default now(),
  attempts int not null default 0,
  lease uuid,
  primary key(device,post)
);
create index on central.queue(due) where attempts<5;

-- The API verifies the access token before passing the user ID.
-- Only service_role can call these functions. No browser table access.
create function public.central_feed(actor uuid, installation_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  with visible as (
    select p.* from central.posts p
    where p.broadcast or exists(select from central.following f where f.channel=p.channel and f.member=actor)
  ), totals as (
    select a.post,a.reaction,count(*) as amount from central.actions a join visible v on v.id=a.post
    where a.reaction is not null group by a.post,a.reaction
  )
  select jsonb_build_object(
    'isAdmin',exists(select from central.admins where member=actor),
    'subscribed',exists(select from central.devices where member=actor and installation=installation_id),
    'channels',coalesce((select jsonb_agg(jsonb_build_object(
      'id',c.id,'name',c.name,'description',c.description,'verified',true,
      'followers',(select count(*) from central.following where channel=c.id),
      'followed',exists(select from central.following where channel=c.id and member=actor)
    ) order by c.created_at) from central.channels c),'[]'),
    'posts',coalesce((select jsonb_agg(jsonb_build_object(
      'id',v.id,'title',v.title,'text',v.body,'channelId',v.channel,'image',v.image,
      'important',v.important,'broadcast',v.broadcast,'time',floor(extract(epoch from v.created_at)*1000),
      'seen',coalesce(a.seen,false),'saved',coalesce(a.saved,false),'reaction',a.reaction,
      'counts',coalesce((select jsonb_object_agg(reaction,amount) from totals where post=v.id),'{}'),
      'readers',(select count(*) from central.actions where post=v.id and seen)
    ) order by v.created_at desc) from visible v left join central.actions a on a.post=v.id and a.member=actor),'[]')
  )
$$;

create function public.central_write(actor uuid, installation_id uuid, payload jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  op text := payload->>'action';
  target uuid := (payload->>'id')::uuid;
  cid uuid := (payload->>'channelId')::uuid;
  addr jsonb := payload->'value';
  dest text;
begin
  if op in ('channel','publish','checkAdmin') then
    if not exists (select from central.admins where member=actor) then
      raise insufficient_privilege;
    end if;
    if op='checkAdmin' then return actor; end if;
    if op='channel' then
      insert into central.channels(name,description) values(payload->>'name',payload->>'description') returning id into cid;
      target := cid;
    else
      insert into central.posts(channel,author,title,body,image,important,broadcast)
        values(cid,actor,payload->>'title',payload->>'text',payload->>'image',
          (payload->>'important')::boolean,(payload->>'broadcast')::boolean) returning id into target;
    end if;
    insert into central.following values(actor,cid) on conflict do nothing;
    if op='publish' and (payload->>'notify')::boolean then
      insert into central.queue(device,post)
        select d.id,target from central.devices d where (payload->>'broadcast')::boolean
        or exists(select from central.following where channel=cid and member=d.member);
    end if;
  elsif op='device' then
    if addr='null'::jsonb then
      delete from central.devices where member=actor and installation=installation_id;
    else
      dest := coalesce(addr->>'endpoint',addr->>'fid');
      delete from central.devices where destination=dest and (member<>actor or installation<>installation_id);
      insert into central.devices(member,installation,destination,address)
        values(actor,installation_id,dest,addr)
        on conflict(member,installation) do update set destination=excluded.destination,address=excluded.address;
    end if;
  elsif op='follow' then
    if (payload->>'value')::boolean then
      insert into central.following values(actor,target) on conflict do nothing;
    else
      delete from central.following where member=actor and channel=target;
      delete from central.queue q using central.devices d, central.posts p
        where d.id=q.device and d.member=actor and p.id=q.post and not p.broadcast and p.channel=target;
    end if;
  elsif op in ('read','save','react') then
    if not exists(select from central.posts p where p.id=target and (broadcast or exists(
      select from central.following f where f.channel=p.channel and f.member=actor))) then
      raise insufficient_privilege;
    end if;
    insert into central.actions(member,post) values(actor,target) on conflict do nothing;
    if op='read' then update central.actions set seen=true where member=actor and post=target;
    elsif op='save' then update central.actions set saved=(payload->>'value')::boolean where member=actor and post=target;
    else update central.actions set reaction=payload->>'value' where member=actor and post=target;
    end if;
  else raise invalid_parameter_value;
  end if;
  return target;
end $$;

-- Simultaneous invocations never claim the same live lease. Expired leases are retried.
create function public.central_claim()
returns table(device uuid,post uuid,lease uuid,address jsonb,title text,body text,important boolean)
language sql security definer set search_path='' as $$
  with batch as (
    select q.device,q.post from central.queue q where q.due<=now() and q.attempts<5
    order by q.due limit 40 for update skip locked
  ), claimed as (
    update central.queue q set lease=gen_random_uuid(),due=now()+interval '2 minutes',attempts=attempts+1
    from batch b where q.device=b.device and q.post=b.post returning q.*
  )
  select c.device,c.post,c.lease,d.address,p.title,left(p.body,160),p.important
  from claimed c join central.devices d on d.id=c.device join central.posts p on p.id=c.post
$$;

create function public.central_finish(results jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare r record;
begin
  for r in select * from jsonb_to_recordset(results) as x(device uuid,post uuid,lease uuid,status text,address jsonb)
  loop
    if r.status='expired' then
      delete from central.devices d where d.id=r.device and d.address=r.address
      and exists(select from central.queue q where q.device=r.device and q.post=r.post and q.lease=r.lease);
    elsif r.status='sent' then
      delete from central.queue where device=r.device and post=r.post and lease=r.lease;
    else
      update central.queue set due=now()+interval '1 minute' * (1 << (attempts-1)),lease=null
        where device=r.device and post=r.post and lease=r.lease;
    end if;
  end loop;
end $$;

revoke all on function public.central_feed(uuid,uuid), public.central_write(uuid,uuid,jsonb),
  public.central_claim(),public.central_finish(jsonb) from public,anon,authenticated;
grant execute on function public.central_feed(uuid,uuid),public.central_write(uuid,uuid,jsonb),
  public.central_claim(),public.central_finish(jsonb) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('central-images','central-images',false,2097152,array['image/png','image/jpeg','image/webp']);
commit;
