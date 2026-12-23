do $$
declare
  org_a text := 'org_explaincheck' || replace(gen_random_uuid()::text, '-', '');
  org_b text := 'org_explaincheck' || replace(gen_random_uuid()::text, '-', '');
  reservation jsonb;
  analysis uuid;
  run uuid;
  roles jsonb;
  payload jsonb := jsonb_build_object(
    'schemaVersion', 1, 'root', '.', 'adapter', 'generic',
    'files', jsonb_build_array(jsonb_build_object('path', 'src/helper.ts', 'module', 'src',
      'language', 'typescript', 'lineCount', 4, 'contentHash', repeat('a', 64), 'fanIn', 0, 'fanOut', 0)),
    'edges', '[]'::jsonb, 'roles', jsonb_build_array(jsonb_build_object('file', 'src/helper.ts', 'role', 'typescript')),
    'routes', '[]'::jsonb, 'coverage', '{}'::jsonb, 'imports', '[]'::jsonb, 'skippedFiles', '[]'::jsonb, 'configurationDiagnostics', '[]'::jsonb);
begin
  if not (select relrowsecurity from pg_class where oid = 'public.explanation_cache'::regclass)
    or has_table_privilege('anon', 'public.explanation_cache', 'SELECT')
    or has_table_privilege('authenticated', 'public.explanation_cache', 'INSERT')
    or has_function_privilege('authenticated', 'public.save_explanation(uuid,uuid,text,text,text,text,text,text,text,text)', 'EXECUTE')
    or exists (select 1 from pg_proc where oid in ('public.save_explanation(uuid,uuid,text,text,text,text,text,text,text,text)'::regprocedure,
      'public.read_explanation_roles(uuid,text)'::regprocedure) and prosecdef) then
    raise exception 'Explanation cache must retain RLS, read-only browser access and invoker functions';
  end if;
  begin
    execute 'set local role service_role';
    reservation := public.reserve_analysis(org_a, 'https://github.com/fixture/explain');
    analysis := (reservation->>'id')::uuid; run := (reservation->>'runId')::uuid;
    update public.analyses set status = 'running', stage = 'storing', commit_sha = repeat('a', 40) where id = analysis;
    perform public.complete_analysis(analysis, org_a, run, payload);
    perform public.save_explanation(analysis, run, org_a, 'pinned-model', repeat('1', 64), 'file', 'src/helper.ts', repeat('a', 64), 'A helper.', 'util');
    perform public.save_explanation(analysis, run, org_a, 'pinned-model', repeat('2', 64), 'module', 'src', repeat('b', 64), 'A folder.', null);
    begin
      perform public.save_explanation(analysis, run, org_a, 'pinned-model', repeat('3', 64), 'file', 'src/helper.ts', repeat('a', 64), 'Invalid role.', 'controller');
      raise exception 'Structural AI role was accepted';
    exception when check_violation then null;
    end;
    begin
      perform public.save_explanation(analysis, gen_random_uuid(), org_a, 'pinned-model', repeat('4', 64), 'file', 'src/helper.ts', repeat('a', 64), 'Old run.', 'util');
      raise exception 'Old run was accepted';
    exception when raise_exception then
      if sqlerrm <> 'Analysis changed while Explain was running. Reload the map.' then raise; end if;
    end;
    begin
      perform public.save_explanation(analysis, run, org_b, 'pinned-model', repeat('5', 64), 'file', 'src/helper.ts', repeat('a', 64), 'Foreign run.', 'util');
      raise exception 'Foreign organization was accepted';
    exception when raise_exception then
      if sqlerrm <> 'Analysis changed while Explain was running. Reload the map.' then raise; end if;
    end;
    update public.file_roles set role = 'page' where analysis_id = analysis;
    begin
      perform public.save_explanation(analysis, run, org_a, 'pinned-model', repeat('6', 64), 'file', 'src/helper.ts', repeat('a', 64), 'Override.', 'util');
      raise exception 'Convention role was replaced';
    exception when raise_exception then
      if sqlerrm <> 'AI cannot replace a convention role' then raise; end if;
    end;
    update public.file_roles set role = 'typescript' where analysis_id = analysis;
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'o', jsonb_build_object('id', org_a))::text, true);
    if (select count(*) from public.explanation_cache where analysis_id = analysis) <> 2 then raise exception 'Own cache is unreadable'; end if;
    roles := public.read_explanation_roles(analysis, 'pinned-model');
    if roles <> '[{"file":"src/helper.ts","role":"util"}]'::jsonb then raise exception 'Roles did not round-trip'; end if;
    if public.read_explanation_roles(analysis, 'another-model') <> '[]'::jsonb then raise exception 'Repinning reused another model cache'; end if;
    perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'org_id', org_b)::text, true);
    if exists (select 1 from public.explanation_cache where analysis_id = analysis)
      or public.read_explanation_roles(analysis, 'pinned-model') <> '[]'::jsonb then raise exception 'Foreign cache is visible'; end if;
    execute 'set local role service_role';
    update public.files set content_hash = repeat('b', 64) where analysis_id = analysis;
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'org_id', org_a)::text, true);
    if public.read_explanation_roles(analysis, 'pinned-model') <> '[]'::jsonb then raise exception 'Changed content reused a stored AI role'; end if;
    raise exception using errcode = 'ZX010', message = 'Rollback explanation fixtures';
  exception when sqlstate 'ZX010' then null;
  end;
  raise notice 'Phase 10 database checks passed. Fixtures rolled back.';
end;
$$;
