-- Run as postgres after the rerun migration. Every synthetic row and broadcast rolls back.
do $$
declare
  org_a text := 'org_reruncheck' || replace(gen_random_uuid()::text, '-', '');
  org_b text := 'org_reruncheck' || replace(gen_random_uuid()::text, '-', '');
  reservation jsonb;
  restarted jsonb;
  duplicate jsonb;
  analysis uuid;
  first_run uuid;
  second_run uuid;
  third_run uuid;
  original_file uuid;
  changed integer;
  denied boolean;
  snapshot jsonb;
  payload jsonb := jsonb_build_object(
    'schemaVersion', 1, 'root', '.', 'adapter', 'generic',
    'files', jsonb_build_array(
      jsonb_build_object('path', 'fixture/a.ts', 'module', 'fixture', 'language', 'typescript', 'lineCount', 1,
        'contentHash', repeat('a', 64), 'fanIn', 0, 'fanOut', 1),
      jsonb_build_object('path', 'fixture/b.ts', 'module', 'fixture', 'language', 'typescript', 'lineCount', 1,
        'contentHash', repeat('b', 64), 'fanIn', 1, 'fanOut', 0)),
    'edges', jsonb_build_array(jsonb_build_object('source', 'fixture/a.ts', 'target', 'fixture/b.ts', 'kind', 'import')),
    'coverage', jsonb_build_object('fixture', 'original'), 'imports', '[]'::jsonb,
    'skippedFiles', '[]'::jsonb, 'configurationDiagnostics', '[]'::jsonb);
  replacement jsonb;
begin
  begin
    if to_regprocedure('public.complete_analysis(uuid,text,jsonb)') is not null then
      raise exception 'Unfenced completion function still exists';
    end if;
    if has_function_privilege('anon', 'public.rerun_analysis(uuid,text,uuid)', 'EXECUTE')
      or has_function_privilege('authenticated', 'public.rerun_analysis(uuid,text,uuid)', 'EXECUTE')
      or has_function_privilege('authenticated', 'public.complete_analysis(uuid,text,uuid,jsonb)', 'EXECUTE')
      or has_function_privilege('anon', 'public.complete_analysis(uuid,text,uuid,jsonb)', 'EXECUTE')
      or not has_function_privilege('service_role', 'public.rerun_analysis(uuid,text,uuid)', 'EXECUTE')
      or exists (select 1 from pg_proc where oid in ('public.rerun_analysis(uuid,text,uuid)'::regprocedure,
        'public.complete_analysis(uuid,text,uuid,jsonb)'::regprocedure) and prosecdef) then
      raise exception 'Rerun writer functions have incorrect grants or bypass RLS';
    end if;
    execute 'set local role service_role';
    reservation := public.reserve_analysis(org_a, 'https://github.com/fixture/rerun');
    analysis := (reservation->>'id')::uuid;
    first_run := (reservation->>'runId')::uuid;
    duplicate := public.reserve_analysis(org_a, 'https://github.com/fixture/rerun');
    if duplicate->>'id' is distinct from analysis::text or duplicate->>'runId' is distinct from first_run::text
      or (duplicate->>'created')::boolean is distinct from false then raise exception 'Pasting URL restarted or duplicated analysis'; end if;
    update public.analyses set status = 'running', stage = 'storing', commit_sha = repeat('a', 40) where id = analysis;
    perform public.complete_analysis(analysis, org_a, first_run, payload);
    select id into original_file from public.files where analysis_id = analysis and path = 'fixture/a.ts';
    restarted := public.rerun_analysis(analysis, org_a, first_run);
    second_run := (restarted->>'runId')::uuid;
    if (restarted->>'started')::boolean is distinct from true or restarted->>'id' is distinct from analysis::text
      or second_run is null or second_run = first_run then raise exception 'Completed analysis did not reuse ID with a new run'; end if;
    if not exists (select 1 from public.analyses where id = analysis and stage = 'queued' and status = 'queued'
      and commit_sha is null and completed_at is null and error_message is null and failed_stage is null
      and stored_commit_sha = repeat('a', 40) and parse_metadata->'coverage' = payload->'coverage')
      or not exists (select 1 from public.files where id = original_file)
      or (select count(*) from public.edges where analysis_id = analysis) <> 1 then
      raise exception 'Rerun destroyed the old snapshot or retained current-run state';
    end if;
    if not exists (select 1 from realtime.messages m where m.topic = 'analysis:' || analysis::text and m.private
      and m.event = 'progress' and m.payload - 'id' = jsonb_build_object('stage', 'queued', 'message', 'Waiting to rerun.')) then
      raise exception 'Rerun did not publish the existing minimal progress event';
    end if;
    duplicate := public.rerun_analysis(analysis, org_a, first_run);
    if (duplicate->>'started')::boolean is distinct from false or duplicate->>'runId' is distinct from second_run::text then
      raise exception 'Repeated old action started another run';
    end if;
    duplicate := public.rerun_analysis(analysis, org_a, second_run);
    if (duplicate->>'started')::boolean is distinct from false then raise exception 'Active run was restarted'; end if;
    denied := false;
    begin perform public.rerun_analysis(analysis, org_b, second_run);
    exception when raise_exception then denied := true; end;
    if not denied then raise exception 'Another organization could rerun this analysis'; end if;
    denied := false;
    begin perform public.rerun_analysis(gen_random_uuid(), org_a, second_run);
    exception when raise_exception then denied := true; end;
    if not denied then raise exception 'Missing analysis accepted'; end if;

    update public.analyses set status = 'running', stage = 'storing', commit_sha = repeat('b', 40) where id = analysis;
    denied := false;
    begin perform public.complete_analysis(analysis, org_a, second_run,
      jsonb_set(payload, '{edges,0,target}', '"fixture/missing.ts"'::jsonb));
    exception when raise_exception then denied := true; end;
    if not denied or not exists (select 1 from public.files where id = original_file)
      or (select count(*) from public.edges where analysis_id = analysis) <> 1
      or not exists (select 1 from public.analyses where id = analysis and stored_commit_sha = repeat('a', 40)
        and parse_metadata->'coverage' = payload->'coverage') then
      raise exception 'Failed replacement did not roll back to the previous graph and commit';
    end if;
    update public.analyses set status = 'failed', stage = 'failed', failed_stage = 'storing',
      error_message = 'Fixture failure', completed_at = now() where id = analysis and run_id = second_run;
    restarted := public.rerun_analysis(analysis, org_a, second_run);
    third_run := (restarted->>'runId')::uuid;
    if (restarted->>'started')::boolean is distinct from true or third_run = second_run
      or not exists (select 1 from public.analyses where id = analysis and failed_stage is null and error_message is null) then
      raise exception 'Failed analysis could not rerun cleanly';
    end if;
    update public.analyses set status = 'running', stage = 'storing', commit_sha = repeat('c', 40) where id = analysis;
    -- These are the same generation/status predicates used by the writer's stage/failure PATCH.
    update public.analyses set status = 'failed', stage = 'failed'
      where id = analysis and organization_id = org_a and run_id = second_run and status in ('queued', 'running');
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Old worker could write a failure into its replacement'; end if;
    denied := false;
    begin perform public.complete_analysis(analysis, org_a, second_run, payload);
    exception when raise_exception then denied := true; end;
    if not denied then raise exception 'Old worker could store over its replacement'; end if;

    replacement := jsonb_set(jsonb_set(payload, '{files,0,path}', '"fixture/new.ts"'::jsonb),
      '{edges,0,source}', '"fixture/new.ts"'::jsonb);
    replacement := jsonb_set(replacement, '{coverage,fixture}', '"replacement"'::jsonb);
    perform public.complete_analysis(analysis, org_a, third_run, replacement);
    if (select count(*) from public.files where analysis_id = analysis) <> 2
      or (select count(*) from public.edges where analysis_id = analysis) <> 1
      or exists (select 1 from public.files where id = original_file or (analysis_id = analysis and path = 'fixture/a.ts'))
      or not exists (select 1 from public.analyses where id = analysis and stage = 'completed' and status = 'completed'
        and commit_sha = repeat('c', 40) and stored_commit_sha = repeat('c', 40)
        and parse_metadata->'coverage' = replacement->'coverage') then raise exception 'Successful replacement mixed old and new data'; end if;
    update public.analyses set status = 'failed', stage = 'failed'
      where id = analysis and organization_id = org_a and run_id = third_run and status in ('queued', 'running');
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'A late failure could overwrite committed success'; end if;
    duplicate := public.rerun_analysis(analysis, org_a, second_run);
    if (duplicate->>'started')::boolean is distinct from false then raise exception 'Stale form reran a newer completed snapshot'; end if;

    perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'o', jsonb_build_object('id', org_a))::text, true);
    execute 'reset role';
    execute 'set local role authenticated';
    snapshot := public.read_analysis_map(analysis);
    if snapshot->>'runId' is distinct from third_run::text or snapshot->>'commitSha' is distinct from repeat('c', 40)
      or snapshot->'result'->'edges'->0->>'source' is distinct from 'fixture/new.ts' then
      raise exception 'Explorer read did not expose the exact replacement snapshot'; end if;
    execute 'reset role';
    execute 'set local role service_role';
    restarted := public.rerun_analysis(analysis, org_a, third_run);
    third_run := (restarted->>'runId')::uuid;
    update public.analyses set updated_at = now() - interval '5 minutes' where id = analysis;
    restarted := public.rerun_analysis(analysis, org_a, third_run);
    if (restarted->>'started')::boolean is distinct from true or restarted->>'runId' = third_run::text then
      raise exception 'Stale run could not be safely replaced'; end if;
    if (select count(*) from public.analyses where organization_id = org_a) <> 1
      or (select count(*) from public.projects where organization_id = org_a) <> 1 then
      raise exception 'Reruns created duplicate analyses or projects'; end if;
    execute 'reset role';
    raise sqlstate 'ZX010' using message = 'Rollback rerun fixtures';
  exception when sqlstate 'ZX010' then
    raise notice 'Rerun checks passed: one analysis, deduplication, active/stale runs, generation fencing, atomic replacement, failed preservation, grants/RLS and live queued events; fixtures rolled back.';
  end;
end;
$$;
