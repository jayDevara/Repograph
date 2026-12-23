-- This entire check, including its broadcasts, is rolled back.
begin;
do $$
declare
  org_a text := 'org_cleanupcheck' || replace(gen_random_uuid()::text, '-', '');
  org_b text := 'org_cleanupcheck' || replace(gen_random_uuid()::text, '-', '');
  reservation jsonb;
  again jsonb;
  outcome jsonb;
  analysis uuid;
  run uuid;
  previous_run uuid;
  project uuid;
  file_a uuid;
  file_b uuid;
  payload jsonb;
  denied boolean := false;
begin
  if has_function_privilege('authenticated', 'public.fail_analysis(uuid,text,uuid,text,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.fail_analysis(uuid,text,uuid,text,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.preview_failed_analyses(text)', 'EXECUTE')
    or exists (select 1 from pg_proc where oid = 'public.fail_analysis(uuid,text,uuid,text,text)'::regprocedure and prosecdef)
    or not exists (select 1 from pg_class where oid = 'public.analysis_history'::regclass and reloptions @> array['security_invoker=true']) then
    raise exception 'Cleanup privileges or dashboard RLS are unsafe';
  end if;
  execute 'set local role service_role';
  reservation := public.reserve_analysis(org_a, 'https://github.com/fixture/cleanup');
  analysis := (reservation->>'id')::uuid; run := (reservation->>'runId')::uuid;
  select project_id into project from public.analyses where id = analysis;
  if (reservation->>'started')::boolean is distinct from true then raise exception 'A new run was not started'; end if;
  again := public.reserve_analysis(org_a, 'https://github.com/fixture/cleanup');
  if (again->>'started')::boolean is distinct from false or again->>'runId' is distinct from run::text then
    raise exception 'Concurrent/repeated submission replaced an active run';
  end if;
  outcome := public.fail_analysis(analysis, org_b, run, 'parsing', 'Foreign request');
  if outcome->>'outcome' <> 'absent' or not exists (select 1 from public.analyses where id = analysis) then raise exception 'Wrong organization deleted a run'; end if;
  outcome := public.fail_analysis(analysis, org_a, gen_random_uuid(), 'parsing', 'Old worker');
  if outcome->>'outcome' <> 'superseded' then raise exception 'Wrong generation was accepted'; end if;

  insert into public.files (organization_id, analysis_id, path) values (org_a, analysis, 'a.ts') returning id into file_a;
  insert into public.files (organization_id, analysis_id, path) values (org_a, analysis, 'b.ts') returning id into file_b;
  insert into public.edges (organization_id, analysis_id, source_file_id, target_file_id, kind) values (org_a, analysis, file_a, file_b, 'import');
  insert into public.routes (organization_id, analysis_id, file_id, method, path) values (org_a, analysis, file_a, 'GET', '/fixture');
  insert into public.file_roles (organization_id, analysis_id, file_id, role) values (org_a, analysis, file_a, 'typescript');
  insert into public.explanations (organization_id, analysis_id, file_id, content) values (org_a, analysis, file_a, 'Fixture');
  insert into public.insights (organization_id, analysis_id, content) values (org_a, analysis, 'Fixture');
  outcome := public.fail_analysis(analysis, org_a, run, 'storing', 'Fixture failure');
  if outcome->>'outcome' <> 'deleted' or exists (select 1 from public.analyses where id = analysis)
    or exists (select 1 from public.projects where id = project)
    or exists (select 1 from public.files where analysis_id = analysis)
    or exists (select 1 from public.edges where analysis_id = analysis)
    or exists (select 1 from public.routes where analysis_id = analysis)
    or exists (select 1 from public.file_roles where analysis_id = analysis)
    or exists (select 1 from public.explanations where analysis_id = analysis)
    or exists (select 1 from public.insights where analysis_id = analysis) then raise exception 'Failed first attempt left data behind'; end if;
  if not exists (select 1 from realtime.messages m where m.topic = 'analysis:' || analysis::text and m.event = 'progress'
    and m.private and m.payload - 'id' = jsonb_build_object('stage', 'failed', 'message', 'Failed while storing: Fixture failure'))
    or not exists (select 1 from realtime.messages m where m.topic = 'organization:' || org_a || ':analyses' and m.event = 'analysis-changed'
    and m.private and m.payload - 'id' = jsonb_build_object('stage', 'failed', 'message', 'A failed analysis was removed.')) then
    raise exception 'Failure/removal broadcasts missing or incorrect';
  end if;
  if public.fail_analysis(analysis, org_a, run, 'storing', 'Duplicate')->>'outcome' <> 'absent' then raise exception 'Duplicate cleanup was not harmless'; end if;
  -- Cleanup wins: a delayed storage request cannot recreate a deleted graph.
  begin
    perform public.complete_analysis(analysis, org_a, run, '{"schemaVersion":1,"files":[],"edges":[],"roles":[],"routes":[]}'::jsonb);
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'Late completion recreated a deleted run'; end if;

  reservation := public.reserve_analysis(org_a, 'https://github.com/fixture/cleanup');
  if reservation->>'id' = analysis::text then raise exception 'Retry reused a deleted analysis'; end if;
  analysis := (reservation->>'id')::uuid; run := (reservation->>'runId')::uuid;
  payload := jsonb_build_object('schemaVersion', 1, 'root', '.', 'adapter', 'generic',
    'files', jsonb_build_array(jsonb_build_object('path','a.ts','module','.','language','typescript','lineCount',1,
      'contentHash',repeat('a',64),'fanIn',0,'fanOut',0)), 'edges','[]'::jsonb,
    'roles',jsonb_build_array(jsonb_build_object('file','a.ts','role','typescript')), 'routes','[]'::jsonb);
  update public.analyses set status = 'running', stage = 'storing', commit_sha = repeat('a',40) where id = analysis;
  perform public.complete_analysis(analysis, org_a, run, payload);
  select id into file_a from public.files where analysis_id = analysis;
  -- Storage wins: a client timeout must not erase the committed result.
  outcome := public.fail_analysis(analysis, org_a, run, 'storing', 'Client timeout');
  if outcome->>'outcome' <> 'completed'
    or not exists (select 1 from public.files where id = file_a) then raise exception 'Late failure erased success'; end if;
  previous_run := run;
  reservation := public.rerun_analysis(analysis, org_a, run);
  run := (reservation->>'runId')::uuid;
  if public.fail_analysis(analysis, org_a, previous_run, 'storing', 'Old failure')->>'outcome' <> 'superseded' then raise exception 'Old worker affected replacement'; end if;
  -- Read state in the statement after mutation, not in the same SQL expression.
  outcome := public.fail_analysis(analysis, org_a, run, 'fetching', 'Rerun failed');
  if outcome->>'outcome' <> 'retained'
    or not exists (select 1 from public.files where id = file_a)
    or not exists (select 1 from public.analyses where id = analysis and status = 'failed' and stored_commit_sha = repeat('a',40))
    or exists (select 1 from public.analysis_history where id = analysis) then raise exception 'Failed rerun was visible or lost its snapshot'; end if;
  if jsonb_array_length(public.preview_failed_analyses(org_a)) <> 1
    or jsonb_array_length(public.preview_failed_analyses(org_b)) <> 0 then raise exception 'Cleanup preview crossed organizations'; end if;
  if public.fail_analysis(analysis, org_a, run, 'fetching', 'Duplicate')->>'outcome' <> 'retained' then raise exception 'Duplicate rerun cleanup was not harmless'; end if;

  reservation := public.reserve_analysis(org_a, 'https://github.com/fixture/cleanup');
  if (reservation->>'started')::boolean is distinct from true or reservation->>'id' <> analysis::text
    or reservation->>'runId' = run::text or not exists (select 1 from public.files where id = file_a)
    or not exists (select 1 from public.analysis_history where id = analysis) then raise exception 'Retry did not preserve snapshot and start a fresh run'; end if;
  again := public.reserve_analysis(org_a, 'https://github.com/fixture/cleanup');
  if (again->>'started')::boolean is distinct from false or again->>'runId' <> reservation->>'runId' then raise exception 'Duplicate retry started another run'; end if;
  perform public.reserve_analysis(org_b, 'https://github.com/fixture/other');
  execute 'reset role';
  perform set_config('request.jwt.claims', jsonb_build_object('role','authenticated','o',jsonb_build_object('id',org_b))::text, true);
  execute 'set local role authenticated';
  if exists (select 1 from public.analysis_history where organization_id = org_a) then raise exception 'Dashboard view bypassed organization RLS'; end if;
  if not exists (select 1 from public.analysis_history where organization_id = org_b) then raise exception 'Dashboard view hid own organization'; end if;
  execute 'reset role';
end;
$$;
rollback;
select 'Failure cleanup assertions passed; all fixtures and broadcasts rolled back.' as result;
