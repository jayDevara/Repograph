-- Supabase's default trigger logs and suppresses failures. This one must fail closed.
begin;

create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  command record;
begin
  for command in
    select * from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
      and schema_name = 'public'
  loop
    execute format('alter table %s enable row level security', command.objid::regclass);
  end loop;
end;
$$;
revoke all on function public.rls_auto_enable() from public, anon, authenticated, service_role;

drop event trigger if exists ensure_rls;
create event trigger ensure_rls on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.rls_auto_enable();

-- Verify every supported creation path before accepting this safeguard.
-- These probes are removed in the same transaction.
create table public._repograph_rls_create_probe (id integer);
insert into public._repograph_rls_create_probe values (1);
create table public._repograph_rls_as_probe as select 1 as id;
select 1 as id into public._repograph_rls_into_probe;
grant select on public._repograph_rls_create_probe to authenticated;

do $$
declare
  table_name text;
  visible_count integer;
begin
  foreach table_name in array array[
    '_repograph_rls_create_probe', '_repograph_rls_as_probe', '_repograph_rls_into_probe'
  ] loop
    if not exists (
      select 1 from pg_class c
      where c.oid = ('public.' || table_name)::regclass and c.relrowsecurity
    ) then
      raise exception 'New table did not receive RLS: %', table_name;
    end if;
  end loop;
  execute 'set local role authenticated';
  select count(*) into visible_count from public._repograph_rls_create_probe;
  if visible_count <> 0 then raise exception 'Table without policy exposed rows'; end if;
  execute 'reset role';
end;
$$;

drop table public._repograph_rls_create_probe;
drop table public._repograph_rls_as_probe;
drop table public._repograph_rls_into_probe;

commit;
