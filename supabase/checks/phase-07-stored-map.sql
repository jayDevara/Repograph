-- Run as postgres after the stored-map migration. All synthetic fixtures roll back.
do $$
declare
  org_a text := 'org_storedmapcheck' || replace(gen_random_uuid()::text, '-', '');
  org_b text := 'org_storedmapcheck' || replace(gen_random_uuid()::text, '-', '');
  project_a uuid := gen_random_uuid();
  project_b uuid := gen_random_uuid();
  analysis_a uuid := gen_random_uuid();
  analysis_b uuid := gen_random_uuid();
  snapshot jsonb;
  shape text;
begin
  begin
    if exists (select 1 from pg_proc where oid = 'public.read_analysis_map(uuid)'::regprocedure and (prosecdef or provolatile <> 's')) then
      raise exception 'Stored map function must be stable and security invoker';
    end if;
    if has_function_privilege('anon', 'public.read_analysis_map(uuid)', 'EXECUTE')
      or not has_function_privilege('authenticated', 'public.read_analysis_map(uuid)', 'EXECUTE') then
      raise exception 'Stored map function has incorrect execution grants';
    end if;
    insert into public.organizations (id) values (org_a), (org_b);
    insert into public.projects (id, organization_id, repository_url) values
      (project_a, org_a, 'https://github.com/fixture/map-a'), (project_b, org_b, 'https://github.com/fixture/map-b');
    insert into public.analyses (id, organization_id, project_id, status, stage, commit_sha, stored_commit_sha, parse_metadata) values
      (analysis_a, org_a, project_a, 'completed', 'completed', repeat('a', 40), repeat('a', 40), '{"schemaVersion":1,"root":".","adapter":"generic","fixture":"metadata preserved"}'),
      (analysis_b, org_b, project_b, 'running', 'parsing', null, null, null);
    -- More than the Data API's default 1,000-row list cap, including isolated files.
    insert into public.files (organization_id, analysis_id, path, module, language, line_count, content_hash, fan_in, fan_out)
      select org_a, analysis_a, 'fixture/' || lpad(n::text, 4, '0') || '.ts', 'fixture', 'typescript', 1, repeat('a', 64),
        case when n = 2 then 1 else 0 end, case when n = 1 then 1 else 0 end
      from generate_series(1, 1001) n;
    insert into public.edges (organization_id, analysis_id, source_file_id, target_file_id, kind)
      select org_a, analysis_a, source.id, target.id, 're-export'
      from public.files source join public.files target on target.analysis_id = source.analysis_id
      where source.analysis_id = analysis_a and source.path = 'fixture/0001.ts' and target.path = 'fixture/0002.ts';
    foreach shape in array array['v2', 'legacy'] loop
      perform set_config('request.jwt.claims', case shape
        when 'v2' then jsonb_build_object('role', 'authenticated', 'o', jsonb_build_object('id', org_a))
        else jsonb_build_object('role', 'authenticated', 'org_id', org_a) end::text, true);
      execute 'set local role authenticated';
      snapshot := public.read_analysis_map(analysis_a);
      if snapshot->>'id' is distinct from analysis_a::text or snapshot->>'repositoryUrl' is distinct from 'https://github.com/fixture/map-a'
        or snapshot->>'commitSha' is distinct from repeat('a', 40) or snapshot->'result'->>'fixture' is distinct from 'metadata preserved'
        or jsonb_array_length(snapshot->'result'->'files') is distinct from 1001 or jsonb_array_length(snapshot->'result'->'edges') is distinct from 1
        or snapshot->'result'->'edges'->0 is distinct from '{"source":"fixture/0001.ts","target":"fixture/0002.ts","kind":"re-export"}'::jsonb
        or snapshot->'result'->'files'->0->>'contentHash' is distinct from repeat('a', 64) then
        raise exception 'Stored map read lost graph rows, metadata, commit or exact edge endpoints';
      end if;
      if public.read_analysis_map(analysis_b) is not null or public.read_analysis_map(gen_random_uuid()) is not null then
        raise exception 'Foreign or missing analysis was exposed';
      end if;
      execute 'reset role';
    end loop;
    perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'o', jsonb_build_object('id', org_b))::text, true);
    execute 'set local role authenticated';
    snapshot := public.read_analysis_map(analysis_b);
    if snapshot->>'stage' is distinct from 'parsing' or snapshot->'result' is distinct from 'null'::jsonb or public.read_analysis_map(analysis_a) is not null then
      raise exception 'Unfinished analysis returned graph data or bypassed organization isolation';
    end if;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
    execute 'set local role authenticated';
    if public.read_analysis_map(analysis_a) is not null then raise exception 'Missing organization could read a map'; end if;
    execute 'reset role';
    raise sqlstate 'ZX009' using message = 'Rollback stored-map fixtures';
  exception when sqlstate 'ZX009' then raise notice 'Stored-map RLS and graph reconstruction checks passed; fixtures rolled back.';
  end;
end;
$$;
