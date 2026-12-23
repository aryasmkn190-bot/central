-- Read-only inventory before and after migration. No user data, URLs or keys.
with tables as (
  select c.oid, c.relname, c.relrowsecurity,
    exists(select from pg_roles r where r.rolname in ('anon','authenticated','service_role')
      and has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) as direct_grant
  from pg_class c where c.relnamespace=to_regnamespace('central') and c.relkind in ('r','p')
), functions as (
  select p.oid::regprocedure::text as signature,
    p.prosecdef and coalesce('search_path=""'=any(p.proconfig),false)
    and has_function_privilege('service_role',p.oid,'EXECUTE')
    and not has_function_privilege('anon',p.oid,'EXECUTE')
    and not has_function_privilege('authenticated',p.oid,'EXECUTE') as restricted
  from pg_proc p where p.pronamespace='public'::regnamespace and starts_with(p.proname,'central_')
)
select
  to_regnamespace('central') is not null as schema_exists,
  array(select rolname from pg_roles where rolname in ('anon','authenticated','service_role')
    and has_schema_privilege(oid,to_regnamespace('central'),'USAGE,CREATE')) as direct_schema_access,
  array(select relname from tables order by relname) as central_tables,
  array(select relname from tables where not relrowsecurity or direct_grant) as check_table_access,
  array(select signature from functions order by signature) as central_functions,
  array(select signature from functions where not restricted) as check_rpc_access,
  array(select indexname from pg_indexes where schemaname='central' order by indexname) as central_indexes,
  array(select schemaname||'.'||tablename||'.'||policyname from pg_policies
    where schemaname='central' or (schemaname='storage' and tablename in ('buckets','objects'))) as review_policies,
  (select jsonb_build_object('public',public,'bytes',file_size_limit,'types',allowed_mime_types)
    from storage.buckets where id='central-images') as bucket,
  array(select id from storage.buckets) as bucket_ids,
  array(select tablename from pg_tables where schemaname='public') as other_public_tables,
  to_regclass('supabase_migrations.schema_migrations') is not null as migration_history_available;
