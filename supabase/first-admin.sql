-- Replace both placeholders with the verified owner's details in SQL Editor only.
-- Use only after independently checking the UID and address in Authentication > Users.
do $$
declare
  owner_id uuid := 'GANTI-DENGAN-UID';
  owner_email text := 'GANTI-DENGAN-EMAIL';
begin
  lock table central.admins in share row exclusive mode;
  if exists(select from central.admins) then
    raise exception 'Admin sudah ada. Periksa penetapan peran secara manual.';
  end if;
  insert into central.admins(member)
  select id from auth.users where id=owner_id and lower(email)=lower(owner_email)
    and email_confirmed_at is not null and not is_anonymous
    and deleted_at is null and (banned_until is null or banned_until<=now());
  if not found then
    raise exception 'Akun tidak cocok, belum terverifikasi, atau tidak aktif.';
  end if;
end $$;
