-- Non-destructive migration: allow central_write(action='device') to store
-- standard FCM registration tokens ({ token }) in addition to FID ({ fid })
-- and Web Push subscriptions ({ endpoint, keys }).
--
-- Rollback:
--   Restore public.central_write from supabase/migrations/003_admin_comments_profiles.sql
--   (replacing coalesce(addr->>'endpoint', addr->>'token', addr->>'fid') with
--   coalesce(addr->>'endpoint', addr->>'fid')).

begin;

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
      dest := coalesce(addr->>'endpoint', addr->>'token', addr->>'fid');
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

revoke all on function public.central_write(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.central_write(uuid,uuid,jsonb) to service_role;

commit;
