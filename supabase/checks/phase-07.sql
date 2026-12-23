-- Run as postgres after the current phase 7 migrations. Every fixture is rolled back.
do $$
declare
  org_a text := 'org_pipelinecheck' || replace(gen_random_uuid()::text, '-', '');
  org_b text := 'org_pipelinecheck' || replace(gen_random_uuid()::text, '-', '');
  reservation jsonb;
  duplicate jsonb;
  analysis uuid;
  run uuid;
  other_analysis uuid;
  denied boolean := false;
  payload jsonb := jsonb_build_object(
    'schemaVersion', 1, 'root', '.', 'adapter', 'generic',
    'files', jsonb_build_array(
      jsonb_build_object('path', 'fixture/a.ts', 'module', 'fixture', 'language', 'typescript', 'lineCount', 1,
        'contentHash', repeat('a', 64), 'fanIn', 0, 'fanOut', 1),
      jsonb_build_object('path', 'fixture/b.ts', 'module', 'fixture', 'language', 'typescript', 'lineCount', 1,
        'contentHash', repeat('b', 64), 'fanIn', 1, 'fanOut', 0)),
    'edges', jsonb_build_array(jsonb_build_object('source', 'fixture/a.ts', 'target', 'fixture/b.ts', 'kind', 'import')),
    'coverage', jsonb_build_object('fixture', true), 'imports', '[]'::jsonb,
    'skippedFiles', '[]'::jsonb, 'configurationDiagnostics', '[]'::jsonb);
begin
  begin
  if has_function_privilege('authenticated', 'public.reserve_analysis(text,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.reserve_analysis(text,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.complete_analysis(uuid,text,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.complete_analysis(uuid,text,uuid,jsonb)', 'EXECUTE') then
    raise exception 'Pipeline function exposed to an unprivileged role';
  end if;
  execute 'set local role service_role';
  reservation := public.reserve_analysis(org_a, 'https://github.com/fixture/pipeline');
  analysis := (reservation->>'id')::uuid;
  run := (reservation->>'runId')::uuid;
  if not (reservation->>'created')::boolean then raise exception 'New repository was not reserved'; end if;
  duplicate := public.reserve_analysis(org_a, 'https://github.com/fixture/pipeline');
  if duplicate->>'id' <> reservation->>'id' or (duplicate->>'created')::boolean then
    raise exception 'Duplicate submission created another analysis';
  end if;
  other_analysis := (public.reserve_analysis(org_b, 'https://github.com/fixture/pipeline')->>'id')::uuid;
  if other_analysis = analysis then raise exception 'Organizations share an analysis'; end if;
  update public.analyses set status = 'running', stage = 'storing', commit_sha = repeat('a', 40) where id = analysis;
  begin
    perform public.complete_analysis(analysis, org_b, run, payload);
  exception when raise_exception then denied := true;
  end;
  if not denied then raise exception 'Cross-organization completion accepted'; end if;
  denied := false;
  begin
    perform public.complete_analysis(analysis, org_a, run,
      jsonb_set(payload, '{edges,0,target}', '"fixture/missing.ts"'::jsonb));
  exception when raise_exception then denied := true;
  end;
  if not denied then raise exception 'Unknown endpoint accepted'; end if;
  if exists (select 1 from public.files where analysis_id = analysis) then raise exception 'Failed storage left partial files'; end if;
  perform public.complete_analysis(analysis, org_a, run, payload);
  if (select count(*) from public.files where analysis_id = analysis) <> 2
    or (select count(*) from public.edges where analysis_id = analysis) <> 1
    or not exists (select 1 from public.analyses where id = analysis and status = 'completed' and stage = 'completed'
      and parse_metadata->'coverage' = payload->'coverage' and not (parse_metadata ? 'files')) then
    raise exception 'Graph and metadata were not stored together';
  end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'o', jsonb_build_object('id', org_b))::text, true);
  execute 'set local role authenticated';
  if exists (select 1 from public.files) or exists (select 1 from public.edges)
    or (select count(*) from public.analyses) <> 1 then raise exception 'Cross-organization data visible'; end if;
  execute 'reset role';
  -- A caught exception rolls back this entire fixture block, including successful writes.
  raise sqlstate 'ZX007' using message = 'Rollback pipeline fixtures';
  exception when sqlstate 'ZX007' then
    raise notice 'Pipeline database checks passed; fixtures rolled back.';
  end;
end;
$$;
