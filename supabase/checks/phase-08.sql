-- Run as postgres after framework_adapters. All fixture rows and broadcasts roll back.
do $$
declare
  org_a text := 'org_adaptercheck' || replace(gen_random_uuid()::text, '-', '');
  org_b text := 'org_adaptercheck' || replace(gen_random_uuid()::text, '-', '');
  reservation jsonb;
  analysis uuid;
  run uuid;
  snapshot jsonb;
  payload jsonb := jsonb_build_object(
    'schemaVersion', 1, 'root', '.', 'adapter', 'nestjs',
    'files', jsonb_build_array(jsonb_build_object('path', 'src/cats.controller.ts', 'module', 'src',
      'language', 'typescript', 'lineCount', 4, 'contentHash', repeat('a', 64), 'fanIn', 0, 'fanOut', 0)),
    'edges', '[]'::jsonb,
    'roles', jsonb_build_array(jsonb_build_object('file', 'src/cats.controller.ts', 'role', 'controller')),
    'routes', jsonb_build_array(jsonb_build_object('file', 'src/cats.controller.ts', 'method', 'GET', 'path', '/cats/:id')),
    'coverage', '{}'::jsonb, 'imports', '[]'::jsonb, 'skippedFiles', '[]'::jsonb, 'configurationDiagnostics', '[]'::jsonb);
begin
  begin
    if exists (select 1 from pg_class where oid in ('public.routes'::regclass, 'public.file_roles'::regclass) and not relrowsecurity)
      or has_table_privilege('anon', 'public.routes', 'SELECT')
      or has_table_privilege('authenticated', 'public.routes', 'INSERT')
      or has_table_privilege('authenticated', 'public.file_roles', 'INSERT')
      or has_function_privilege('authenticated', 'public.complete_analysis(uuid,text,uuid,jsonb)', 'EXECUTE')
      or exists (select 1 from pg_proc where oid in ('public.complete_analysis(uuid,text,uuid,jsonb)'::regprocedure,
        'public.read_analysis_map(uuid)'::regprocedure) and prosecdef) then
      raise exception 'Adapter storage must retain RLS, read-only browser access and invoker functions';
    end if;
    execute 'set local role service_role';
    reservation := public.reserve_analysis(org_a, 'https://github.com/fixture/adapters');
    analysis := (reservation->>'id')::uuid;
    run := (reservation->>'runId')::uuid;
    update public.analyses set status = 'running', stage = 'storing', commit_sha = repeat('a', 40) where id = analysis;
    perform public.complete_analysis(analysis, org_a, run, payload);
    if (select count(*) from public.routes where analysis_id = analysis) <> 1
      or (select count(*) from public.file_roles where analysis_id = analysis) <> 1 then
      raise exception 'Routes or roles were not stored';
    end if;
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'o', jsonb_build_object('id', org_a))::text, true);
    snapshot := public.read_analysis_map(analysis);
    if snapshot->'result'->'routes' is distinct from payload->'routes'
      or snapshot->'result'->'roles' is distinct from payload->'roles'
      or (select count(*) from public.routes) <> 1 or (select count(*) from public.file_roles) <> 1 then
      raise exception 'Stored adapter data did not round-trip under RLS';
    end if;
    perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'org_id', org_b)::text, true);
    if public.read_analysis_map(analysis) is not null or exists (select 1 from public.routes) or exists (select 1 from public.file_roles) then
      raise exception 'Another organization can read adapter rows';
    end if;
    execute 'set local role service_role';
    reservation := public.rerun_analysis(analysis, org_a, run);
    run := (reservation->>'runId')::uuid;
    update public.analyses set status = 'running', stage = 'storing', commit_sha = repeat('b', 40) where id = analysis;
    begin
      perform public.complete_analysis(analysis, org_a, run, jsonb_set(payload, '{routes,0,file}', '"missing.ts"'));
      raise exception 'Unknown route source was accepted';
    exception when raise_exception then
      if sqlerrm <> 'Invalid route source or method' then raise; end if;
    end;
    if (select count(*) from public.routes where analysis_id = analysis) <> 1 then raise exception 'Failed storage destroyed previous routes'; end if;
    perform public.complete_analysis(analysis, org_a, run, jsonb_set(payload, '{routes}', '[]'));
    if exists (select 1 from public.routes where analysis_id = analysis)
      or (select count(*) from public.file_roles where analysis_id = analysis) <> 1 then
      raise exception 'Rerun left stale adapter rows';
    end if;
    raise exception using errcode = 'ZX008', message = 'Rollback adapter fixtures';
  exception when sqlstate 'ZX008' then null;
  end;
  raise notice 'Phase 08 database checks passed: roles/routes, RLS, atomic failure and rerun replacement. Fixtures rolled back.';
end;
$$;
