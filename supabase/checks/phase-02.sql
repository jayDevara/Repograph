-- Run as postgres after the migration. Fixtures and claims are always rolled back.
-- This checks SQL behavior; the browser acceptance check remains manual.
begin;

do $$
declare
  table_name text;
  claim_shape text;
  expected_count integer;
  actual_count integer;
  denied boolean;
  org_a constant text := 'org_repographchecka';
  org_b constant text := 'org_repographcheckb';
  project_a uuid := gen_random_uuid();
  project_b uuid := gen_random_uuid();
  analysis_a uuid := gen_random_uuid();
  analysis_b uuid := gen_random_uuid();
  file_a uuid := gen_random_uuid();
  file_a2 uuid := gen_random_uuid();
  file_b uuid := gen_random_uuid();
  file_b2 uuid := gen_random_uuid();
  data_tables constant text[] := array[
    'projects', 'analyses', 'files', 'edges',
    'routes', 'explanations', 'file_roles', 'insights'
  ];
  all_tables constant text[] := array[
    'organizations', 'projects', 'analyses', 'files', 'edges',
    'routes', 'explanations', 'file_roles', 'insights'
  ];
begin
  if not exists (
    select 1 from pg_event_trigger
    where evtname = 'ensure_rls' and evtenabled = 'O'
      and evtfoid = 'public.rls_auto_enable()'::regprocedure
  ) then
    raise exception 'Automatic RLS safeguard missing';
  end if;

  foreach table_name in array all_tables loop
    if not exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = table_name and c.relrowsecurity
    ) then
      raise exception 'RLS missing on %', table_name;
    end if;
    if not exists (
      select 1 from pg_policies p
      where p.schemaname = 'public' and p.tablename = table_name
        and p.cmd = 'SELECT' and 'authenticated' = any(p.roles)
    ) then
      raise exception 'Read policy missing on %', table_name;
    end if;
    if has_table_privilege('anon', 'public.' || table_name, 'SELECT')
      or has_table_privilege('authenticated', 'public.' || table_name, 'INSERT,UPDATE,DELETE')
    then
      raise exception 'Unexpected grants on %', table_name;
    end if;
  end loop;

  foreach table_name in array data_tables loop
    if not exists (
      select 1 from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'organization_id'
      where c.conrelid = ('public.' || table_name)::regclass
        and c.confrelid = 'public.organizations'::regclass
        and c.contype = 'f' and c.confdeltype = 'c' and c.conkey = array[a.attnum]
    ) then
      raise exception 'Organization cascade missing on %', table_name;
    end if;
  end loop;

  insert into public.organizations (id) values (org_a), (org_b);
  insert into public.projects (id, organization_id, repository_url) values
    (project_a, org_a, 'https://github.com/fixture/a'),
    (project_b, org_b, 'https://github.com/fixture/b');
  insert into public.analyses (id, organization_id, project_id, is_seed) values
    (analysis_a, org_a, project_a, true), (analysis_b, org_b, project_b, true);
  insert into public.files (id, organization_id, analysis_id, path) values
    (file_a, org_a, analysis_a, 'fixture/source.ts'),
    (file_a2, org_a, analysis_a, 'fixture/target.ts'),
    (file_b, org_b, analysis_b, 'fixture/source.ts'),
    (file_b2, org_b, analysis_b, 'fixture/target.ts');
  insert into public.edges (organization_id, analysis_id, source_file_id, target_file_id) values
    (org_a, analysis_a, file_a, file_a2), (org_b, analysis_b, file_b, file_b2);
  insert into public.routes (organization_id, analysis_id, file_id, method, path) values
    (org_a, analysis_a, file_a, 'GET', '/fixture-a'),
    (org_b, analysis_b, file_b, 'GET', '/fixture-b');
  insert into public.explanations (organization_id, analysis_id, file_id, content) values
    (org_a, analysis_a, file_a, 'Rollback-only fixture'),
    (org_b, analysis_b, file_b, 'Rollback-only fixture');
  insert into public.file_roles (organization_id, analysis_id, file_id, role) values
    (org_a, analysis_a, file_a, 'fixture'), (org_b, analysis_b, file_b, 'fixture');
  insert into public.insights (organization_id, analysis_id, content) values
    (org_a, analysis_a, 'Rollback-only fixture'), (org_b, analysis_b, 'Rollback-only fixture');

  denied := false;
  begin
    insert into public.analyses (organization_id, project_id) values (org_a, project_b);
  exception when foreign_key_violation then denied := true;
  end;
  if not denied then raise exception 'Cross-organization project reference accepted'; end if;

  denied := false;
  begin
    insert into public.edges (organization_id, analysis_id, source_file_id, target_file_id)
      values (org_a, analysis_a, file_a, file_b);
  exception when foreign_key_violation then denied := true;
  end;
  if not denied then raise exception 'Cross-organization edge accepted'; end if;

  -- The same unfiltered reads under both JWT formats, no org, and an empty team.
  foreach claim_shape in array array['v2-a', 'v2-b', 'legacy-a', 'missing', 'empty'] loop
    perform set_config('request.jwt.claims',
      case claim_shape
        when 'v2-a' then jsonb_build_object('role', 'authenticated', 'o', jsonb_build_object('id', org_a))
        when 'v2-b' then jsonb_build_object('role', 'authenticated', 'o', jsonb_build_object('id', org_b))
        when 'legacy-a' then jsonb_build_object('role', 'authenticated', 'org_id', org_a)
        when 'empty' then jsonb_build_object('role', 'authenticated', 'o', jsonb_build_object('id', 'org_repographcheckempty'))
        else jsonb_build_object('role', 'authenticated')
      end::text, true);
    execute 'set local role authenticated';

    foreach table_name in array all_tables loop
      expected_count := case
        when claim_shape in ('missing', 'empty') then 0
        when table_name = 'files' then 2
        else 1
      end;
      execute format('select count(*) from public.%I', table_name) into actual_count;
      if actual_count <> expected_count then
        raise exception 'Isolation failed: %, %, expected %, got %',
          table_name, claim_shape, expected_count, actual_count;
      end if;
      if claim_shape in ('v2-a', 'v2-b', 'legacy-a') then
        execute format('select count(*) from public.%I where %I <> $1',
          table_name, case when table_name = 'organizations' then 'id' else 'organization_id' end)
          into actual_count using case when claim_shape = 'v2-b' then org_b else org_a end;
        if actual_count <> 0 then raise exception 'Foreign rows visible: %, %', table_name, claim_shape; end if;
      end if;
    end loop;
    execute 'reset role';
  end loop;

  -- Exercise actual cascading deletion across all eight tables.
  delete from public.organizations where id = org_a;
  foreach table_name in array data_tables loop
    execute format('select count(*) from public.%I where organization_id = $1', table_name)
      into actual_count using org_a;
    if actual_count <> 0 then raise exception 'Cascade failed on %', table_name; end if;
    execute format('select count(*) from public.%I where organization_id = $1', table_name)
      into actual_count using org_b;
    expected_count := case when table_name = 'files' then 2 else 1 end;
    if actual_count <> expected_count then raise exception 'Cascade affected the other team: %', table_name; end if;
  end loop;
end;
$$;

rollback;
select 'Phase 02 database checks passed; fixtures rolled back.' as result;
