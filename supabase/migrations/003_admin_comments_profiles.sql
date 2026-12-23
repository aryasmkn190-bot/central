-- Additive migration for comprehensive admin CRUD, user profiles with avatar,
-- and per-post comment CRUD. Safe to apply after 001_central.sql and 002_hardening.sql.
--
-- Rollback guide (manual, only if reverting before production data exists):
--   drop function if exists public.central_admin_overview(uuid);
--   drop function if exists public.central_media_targets(uuid,text,uuid);
--   drop table if exists central.comments;
--   drop table if exists central.profiles;
--   alter table central.posts drop column if exists updated_at;
--   (then restore central_feed and central_write from 001_central.sql)

begin;

alter table central.posts add column if not exists updated_at timestamptz;

create table if not exists central.profiles (
  member uuid primary key references auth.users on delete cascade,
  full_name text not null default '' check (length(full_name) <= 80),
  identity_number text not null default '' check (length(identity_number) <= 40),
  unit text not null default '' check (length(unit) <= 60),
  role_title text not null default '' check (length(role_title) <= 60),
  phone text not null default '' check (length(phone) <= 24),
  bio text not null default '' check (length(bio) <= 160),
  avatar text check (avatar is null or length(avatar) <= 200),
  updated_at timestamptz not null default now()
);

create table if not exists central.comments (
  id uuid primary key default gen_random_uuid(),
  post uuid not null references central.posts on delete cascade,
  member uuid not null references auth.users on delete cascade,
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create index if not exists comments_post_created_idx on central.comments(post, created_at asc);
create index if not exists comments_member_idx on central.comments(member);
create index if not exists comments_created_desc_idx on central.comments(created_at desc);

revoke all on central.profiles, central.comments from public, anon, authenticated, service_role;
alter table central.profiles enable row level security;
alter table central.comments enable row level security;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema='auth' and table_name='users' and column_name='raw_user_meta_data'
  ) then
    insert into central.profiles(member, full_name, identity_number, unit, role_title, phone, bio)
    select
      u.id,
      left(coalesce(u.raw_user_meta_data->>'full_name', ''), 80),
      left(coalesce(u.raw_user_meta_data->>'identity_number', ''), 40),
      left(coalesce(u.raw_user_meta_data->>'unit', ''), 60),
      left(coalesce(u.raw_user_meta_data->>'role_title', ''), 60),
      left(coalesce(u.raw_user_meta_data->>'phone', ''), 24),
      left(coalesce(u.raw_user_meta_data->>'bio', ''), 160)
    from auth.users u
    where u.deleted_at is null
      and coalesce(u.raw_user_meta_data->>'full_name', '') <> ''
    on conflict (member) do nothing;
  end if;
end $$;

create or replace function public.central_feed(actor uuid, installation_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  with viewer as (
    select exists(select from central.admins where member=actor) as is_admin
  ), visible as (
    select p.* from central.posts p, viewer vw
    where p.broadcast
      or vw.is_admin
      or exists(select from central.following f where f.channel=p.channel and f.member=actor)
  ), totals as (
    select a.post, a.reaction, count(*) as amount
    from central.actions a
    join visible v on v.id=a.post
    where a.reaction is not null
    group by a.post, a.reaction
  )
  select jsonb_build_object(
    'isAdmin', (select is_admin from viewer),
    'subscribed', exists(select from central.devices where member=actor and installation=installation_id),
    'me', (
      select jsonb_build_object(
        'id', actor,
        'profile', jsonb_build_object(
          'fullName', coalesce(pr.full_name, ''),
          'identityNumber', coalesce(pr.identity_number, ''),
          'unit', coalesce(pr.unit, ''),
          'roleTitle', coalesce(pr.role_title, ''),
          'phone', coalesce(pr.phone, ''),
          'bio', coalesce(pr.bio, ''),
          'avatar', pr.avatar
        )
      )
      from (select actor as member) s
      left join central.profiles pr on pr.member=s.member
    ),
    'channels', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'description', c.description,
        'verified', true,
        'followers', (select count(*) from central.following where channel=c.id),
        'followed', exists(select from central.following where channel=c.id and member=actor)
      ) order by c.created_at)
      from central.channels c
    ), '[]'::jsonb),
    'posts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id,
        'title', v.title,
        'text', v.body,
        'channelId', v.channel,
        'image', v.image,
        'important', v.important,
        'broadcast', v.broadcast,
        'time', floor(extract(epoch from v.created_at)*1000),
        'editedAt', case when v.updated_at is not null then floor(extract(epoch from v.updated_at)*1000) else null end,
        'seen', coalesce(a.seen, false),
        'saved', coalesce(a.saved, false),
        'reaction', a.reaction,
        'counts', coalesce((select jsonb_object_agg(reaction, amount) from totals where post=v.id), '{}'::jsonb),
        'readers', (select count(*) from central.actions where post=v.id and seen),
        'commentCount', (select count(*) from central.comments cm where cm.post=v.id),
        'comments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', cm.id,
            'postId', cm.post,
            'memberId', cm.member,
            'authorName', coalesce(nullif(pr.full_name, ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Anggota'),
            'authorSubtitle', concat_ws(' · ', nullif(pr.role_title, ''), nullif(pr.unit, '')),
            'authorAvatar', pr.avatar,
            'isAdmin', exists(select from central.admins ad where ad.member=cm.member),
            'mine', cm.member=actor,
            'text', cm.body,
            'time', floor(extract(epoch from cm.created_at)*1000),
            'edited', cm.updated_at is not null,
            'editedAt', case when cm.updated_at is not null then floor(extract(epoch from cm.updated_at)*1000) else null end
          ) order by cm.created_at asc, cm.id asc)
          from central.comments cm
          left join central.profiles pr on pr.member=cm.member
          left join auth.users u on u.id=cm.member
          where cm.post=v.id
        ), '[]'::jsonb)
      ) order by v.created_at desc)
      from visible v
      left join central.actions a on a.post=v.id and a.member=actor
    ), '[]'::jsonb)
  )
$$;

create or replace function public.central_admin_overview(actor uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not exists (select from central.admins where member=actor) then
    raise insufficient_privilege;
  end if;
  return jsonb_build_object(
    'stats', jsonb_build_object(
      'posts', (select count(*) from central.posts),
      'channels', (select count(*) from central.channels),
      'members', (
        select count(*) from auth.users u
        where u.email_confirmed_at is not null
          and not coalesce(u.is_anonymous, false)
          and u.deleted_at is null
      ),
      'admins', (select count(*) from central.admins),
      'devices', (select count(*) from central.devices),
      'pendingQueue', (select count(*) from central.queue where attempts < 5),
      'comments', (select count(*) from central.comments)
    ),
    'channels', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'description', c.description,
        'followers', (select count(*) from central.following f where f.channel=c.id),
        'postCount', (select count(*) from central.posts p where p.channel=c.id),
        'createdAt', floor(extract(epoch from c.created_at)*1000)
      ) order by c.created_at asc)
      from central.channels c
    ), '[]'::jsonb),
    'posts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'channelId', p.channel,
        'channelName', c.name,
        'title', p.title,
        'text', p.body,
        'image', p.image,
        'important', p.important,
        'broadcast', p.broadcast,
        'time', floor(extract(epoch from p.created_at)*1000),
        'editedAt', case when p.updated_at is not null then floor(extract(epoch from p.updated_at)*1000) else null end,
        'readers', (select count(*) from central.actions a where a.post=p.id and a.seen),
        'commentCount', (select count(*) from central.comments cm where cm.post=p.id)
      ) order by p.created_at desc)
      from central.posts p
      join central.channels c on c.id=p.channel
    ), '[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id,
        'email', coalesce(u.email, ''),
        'fullName', coalesce(pr.full_name, ''),
        'identityNumber', coalesce(pr.identity_number, ''),
        'unit', coalesce(pr.unit, ''),
        'roleTitle', coalesce(pr.role_title, ''),
        'phone', coalesce(pr.phone, ''),
        'bio', coalesce(pr.bio, ''),
        'avatar', pr.avatar,
        'isAdmin', (ad.member is not null),
        'isSelf', (u.id=actor),
        'devices', (select count(*) from central.devices d where d.member=u.id)
      ) order by (ad.member is not null) desc, coalesce(nullif(pr.full_name, ''), u.email, '') asc)
      from auth.users u
      left join central.profiles pr on pr.member=u.id
      left join central.admins ad on ad.member=u.id
      where u.email_confirmed_at is not null
        and not coalesce(u.is_anonymous, false)
        and u.deleted_at is null
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(row_json order by row_time desc)
      from (
        select
          cm.created_at as row_time,
          jsonb_build_object(
            'id', cm.id,
            'postId', cm.post,
            'postTitle', p.title,
            'channelName', c.name,
            'memberId', cm.member,
            'authorName', coalesce(nullif(pr.full_name, ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Anggota'),
            'authorEmail', coalesce(u.email, ''),
            'authorAvatar', pr.avatar,
            'text', cm.body,
            'time', floor(extract(epoch from cm.created_at)*1000),
            'edited', cm.updated_at is not null
          ) as row_json
        from central.comments cm
        join central.posts p on p.id=cm.post
        join central.channels c on c.id=p.channel
        left join central.profiles pr on pr.member=cm.member
        left join auth.users u on u.id=cm.member
        order by cm.created_at desc
        limit 100
      ) latest
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.central_media_targets(actor uuid, kind text, target_id uuid)
returns text[] language plpgsql stable security definer set search_path='' as $$
begin
  if kind='avatar' then
    return coalesce(
      array(select pr.avatar from central.profiles pr where pr.member=actor and pr.avatar is not null),
      array[]::text[]
    );
  end if;
  if not exists (select from central.admins where member=actor) then
    raise insufficient_privilege;
  end if;
  if kind='post' then
    return coalesce(
      array(select p.image from central.posts p where p.id=target_id and p.image is not null),
      array[]::text[]
    );
  elsif kind='channel' then
    return coalesce(
      array(select p.image from central.posts p where p.channel=target_id and p.image is not null),
      array[]::text[]
    );
  else
    raise invalid_parameter_value;
  end if;
end $$;

create or replace function public.central_write(actor uuid, installation_id uuid, payload jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  op text := payload->>'action';
  target uuid := (payload->>'id')::uuid;
  cid uuid := (payload->>'channelId')::uuid;
  addr jsonb := payload->'value';
  dest text;
begin
  if op in (
    'channel','updateChannel','deleteChannel',
    'publish','updatePost','deletePost',
    'setAdmin','adminDeleteComment','checkAdmin'
  ) then
    if not exists (select from central.admins where member=actor) then
      raise insufficient_privilege;
    end if;
    if op='checkAdmin' then return actor; end if;

    if op='channel' then
      insert into central.channels(name,description) values(payload->>'name',payload->>'description') returning id into cid;
      target := cid;
      insert into central.following values(actor,cid) on conflict do nothing;
    elsif op='updateChannel' then
      update central.channels
        set name=payload->>'name', description=payload->>'description'
        where id=target;
      if not found then raise no_data_found; end if;
    elsif op='deleteChannel' then
      if not exists (select from central.channels where id=target) then
        raise no_data_found;
      end if;
      delete from central.posts where channel=target;
      delete from central.channels where id=target;
    elsif op='publish' then
      insert into central.posts(channel,author,title,body,image,important,broadcast)
        values(cid,actor,payload->>'title',payload->>'text',payload->>'image',
          (payload->>'important')::boolean,(payload->>'broadcast')::boolean) returning id into target;
      insert into central.following values(actor,cid) on conflict do nothing;
      if (payload->>'notify')::boolean then
        insert into central.queue(device,post)
          select d.id,target from central.devices d where (payload->>'broadcast')::boolean
          or exists(select from central.following where channel=cid and member=d.member);
      end if;
    elsif op='updatePost' then
      if not exists (select from central.channels where id=cid) then
        raise foreign_key_violation;
      end if;
      update central.posts
        set channel=cid,
            title=payload->>'title',
            body=payload->>'text',
            important=(payload->>'important')::boolean,
            broadcast=(payload->>'broadcast')::boolean,
            image=case
              when coalesce((payload->>'removeImage')::boolean, false) then null
              when payload ? 'image' then payload->>'image'
              else image
            end,
            updated_at=now()
        where id=target;
      if not found then raise no_data_found; end if;
    elsif op='deletePost' then
      delete from central.posts where id=target;
      if not found then raise no_data_found; end if;
    elsif op='setAdmin' then
      if (payload->>'value')::boolean then
        if not exists (
          select from auth.users u
          where u.id=target and u.email_confirmed_at is not null
            and not coalesce(u.is_anonymous, false) and u.deleted_at is null
        ) then
          raise no_data_found;
        end if;
        insert into central.admins(member) values(target) on conflict do nothing;
      else
        if target=actor then raise invalid_parameter_value; end if;
        if (select count(*) from central.admins) <= 1 then raise invalid_parameter_value; end if;
        delete from central.admins where member=target;
        if not found then raise no_data_found; end if;
      end if;
    elsif op='adminDeleteComment' then
      delete from central.comments where id=target;
      if not found then raise no_data_found; end if;
    end if;

  elsif op='profile' then
    insert into central.profiles(
      member, full_name, identity_number, unit, role_title, phone, bio, avatar, updated_at
    ) values (
      actor,
      coalesce(payload->>'fullName', ''),
      coalesce(payload->>'identityNumber', ''),
      coalesce(payload->>'unit', ''),
      coalesce(payload->>'roleTitle', ''),
      coalesce(payload->>'phone', ''),
      coalesce(payload->>'bio', ''),
      case when coalesce((payload->>'removeAvatar')::boolean, false) then null else payload->>'avatar' end,
      now()
    )
    on conflict(member) do update set
      full_name=excluded.full_name,
      identity_number=excluded.identity_number,
      unit=excluded.unit,
      role_title=excluded.role_title,
      phone=excluded.phone,
      bio=excluded.bio,
      avatar=case
        when coalesce((payload->>'removeAvatar')::boolean, false) then null
        when payload ? 'avatar' then excluded.avatar
        else central.profiles.avatar
      end,
      updated_at=now();
    return actor;

  elsif op='comment' then
    if not exists(
      select from central.posts p
      where p.id=target and (
        p.broadcast
        or exists(select from central.following f where f.channel=p.channel and f.member=actor)
        or exists(select from central.admins ad where ad.member=actor)
      )
    ) then
      raise insufficient_privilege;
    end if;
    insert into central.comments(post,member,body)
      values(target,actor,trim(payload->>'text'))
      returning id into target;

  elsif op='updateComment' then
    update central.comments
      set body=trim(payload->>'text'), updated_at=now()
      where id=target and member=actor;
    if not found then
      if exists(select from central.comments where id=target) then
        raise insufficient_privilege;
      else
        raise no_data_found;
      end if;
    end if;

  elsif op='deleteComment' then
    delete from central.comments
      where id=target
        and (member=actor or exists(select from central.admins ad where ad.member=actor));
    if not found then
      if exists(select from central.comments where id=target) then
        raise insufficient_privilege;
      else
        raise no_data_found;
      end if;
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
    if not exists(
      select from central.posts p
      where p.id=target and (
        p.broadcast
        or exists(select from central.following f where f.channel=p.channel and f.member=actor)
        or exists(select from central.admins ad where ad.member=actor)
      )
    ) then
      raise insufficient_privilege;
    end if;
    insert into central.actions(member,post) values(actor,target) on conflict do nothing;
    if op='read' then update central.actions set seen=true where member=actor and post=target;
    elsif op='save' then update central.actions set saved=(payload->>'value')::boolean where member=actor and post=target;
    else update central.actions set reaction=payload->>'value' where member=actor and post=target;
    end if;

  else
    raise invalid_parameter_value;
  end if;
  return target;
end $$;

revoke all on function
  public.central_admin_overview(uuid),
  public.central_media_targets(uuid,text,uuid),
  public.central_feed(uuid,uuid),
  public.central_write(uuid,uuid,jsonb)
from public, anon, authenticated;

grant execute on function
  public.central_admin_overview(uuid),
  public.central_media_targets(uuid,text,uuid),
  public.central_feed(uuid,uuid),
  public.central_write(uuid,uuid,jsonb)
to service_role;

commit;
