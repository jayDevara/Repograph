begin;

alter table public.analyses
  add column run_id uuid not null default gen_random_uuid(),
  add column stored_commit_sha text check (stored_commit_sha ~ '^[a-f0-9]{40}$');
update public.analyses set stored_commit_sha = commit_sha where status = 'completed';

create or replace function public.reserve_analysis(p_organization_id text, p_repository_url text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  project uuid;
  analysis uuid;
  run uuid;
begin
  if p_repository_url !~ '^https://github\.com/[a-z0-9-]+/[a-z0-9_.-]+$' then
    raise exception 'Expected a canonical GitHub repository URL';
  end if;
  insert into public.organizations (id) values (p_organization_id) on conflict (id) do nothing;
  insert into public.projects (organization_id, repository_url) values (p_organization_id, p_repository_url)
    on conflict (organization_id, repository_url) do nothing;
  select id into strict project from public.projects
    where organization_id = p_organization_id and repository_url = p_repository_url;
  insert into public.analyses (organization_id, project_id) values (p_organization_id, project)
    on conflict (organization_id, project_id) do nothing returning id, run_id into analysis, run;
  if analysis is not null then
    return jsonb_build_object('id', analysis, 'runId', run, 'created', true);
  end if;
  select id, run_id into strict analysis, run from public.analyses
    where organization_id = p_organization_id and project_id = project;
  return jsonb_build_object('id', analysis, 'runId', run, 'created', false);
end;
$$;

create function public.rerun_analysis(p_analysis_id uuid, p_organization_id text, p_expected_run_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  current_run record;
  next_run uuid := gen_random_uuid();
begin
  select id, run_id, stage, updated_at into current_run from public.analyses
    where id = p_analysis_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Analysis unavailable'; end if;
  -- The expected generation also deduplicates a repeated submission after a fast
  -- rerun has already completed. A live worker must go stale before replacement.
  if current_run.run_id is distinct from p_expected_run_id
    or (current_run.stage not in ('completed', 'failed') and current_run.updated_at > now() - interval '5 minutes') then
    return jsonb_build_object('id', current_run.id, 'runId', current_run.run_id, 'started', false);
  end if;
  update public.analyses set run_id = next_run, status = 'queued', stage = 'queued',
    stage_message = 'Waiting to rerun.', updated_at = now(), completed_at = null,
    commit_sha = null, failed_stage = null, error_message = null
    where id = current_run.id;
  -- The previous files, edges, metadata and stored commit remain until a new
  -- graph commits successfully. They are not presented as the current run's map.
  return jsonb_build_object('id', current_run.id, 'runId', next_run, 'started', true);
end;
$$;

drop function public.complete_analysis(uuid, text, jsonb);
create function public.complete_analysis(p_analysis_id uuid, p_organization_id text, p_run_id uuid, p_result jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.analyses where id = p_analysis_id and organization_id = p_organization_id
    and run_id = p_run_id and status = 'running' and stage = 'storing' and commit_sha is not null for update;
  if not found then raise exception 'Analysis run is not ready for storage'; end if;
  if p_result->>'schemaVersion' is distinct from '1' or jsonb_typeof(p_result->'files') is distinct from 'array'
    or jsonb_typeof(p_result->'edges') is distinct from 'array' then
    raise exception 'Invalid parser result';
  end if;
  delete from public.edges where analysis_id = p_analysis_id and organization_id = p_organization_id;
  delete from public.insights where analysis_id = p_analysis_id and organization_id = p_organization_id;
  delete from public.files where analysis_id = p_analysis_id and organization_id = p_organization_id;
  insert into public.files (organization_id, analysis_id, path, module, language, line_count, content_hash, fan_in, fan_out)
    select p_organization_id, p_analysis_id, f->>'path', f->>'module', f->>'language', (f->>'lineCount')::integer,
      f->>'contentHash', (f->>'fanIn')::integer, (f->>'fanOut')::integer
    from jsonb_array_elements(p_result->'files') f;
  if exists (
    select 1 from jsonb_array_elements(p_result->'edges') e
    where not exists (select 1 from public.files where organization_id = p_organization_id and analysis_id = p_analysis_id and path = e->>'source')
       or not exists (select 1 from public.files where organization_id = p_organization_id and analysis_id = p_analysis_id and path = e->>'target')
  ) then raise exception 'Parser edge has an unknown endpoint'; end if;
  insert into public.edges (organization_id, analysis_id, source_file_id, target_file_id, kind)
    select p_organization_id, p_analysis_id, source.id, target.id, e->>'kind'
    from jsonb_array_elements(p_result->'edges') e
    join public.files source on source.organization_id = p_organization_id and source.analysis_id = p_analysis_id and source.path = e->>'source'
    join public.files target on target.organization_id = p_organization_id and target.analysis_id = p_analysis_id and target.path = e->>'target';
  update public.analyses set status = 'completed', stage = 'completed', stage_message = 'Repository analysis completed.',
    updated_at = now(), completed_at = now(), stored_commit_sha = commit_sha, parse_metadata = p_result - 'files' - 'edges'
    where id = p_analysis_id and organization_id = p_organization_id and run_id = p_run_id;
end;
$$;

create or replace function public.read_analysis_map(p_analysis_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'runId', a.run_id,
    'repositoryUrl', p.repository_url,
    'status', a.status, 'stage', a.stage, 'message', a.stage_message,
    'commitSha', a.stored_commit_sha,
    'result', case when a.status = 'completed' and a.stage = 'completed' then
      a.parse_metadata || jsonb_build_object(
        'files', coalesce((
          select jsonb_agg(jsonb_build_object(
            'path', f.path, 'module', f.module, 'language', f.language,
            'lineCount', f.line_count, 'contentHash', f.content_hash,
            'fanIn', f.fan_in, 'fanOut', f.fan_out
          ) order by f.path)
          from public.files f where f.analysis_id = a.id
        ), '[]'::jsonb),
        'edges', coalesce((
          select jsonb_agg(jsonb_build_object('source', source.path, 'target', target.path, 'kind', e.kind)
            order by source.path, target.path, e.kind)
          from public.edges e
          join public.files source on source.id = e.source_file_id and source.analysis_id = e.analysis_id
          join public.files target on target.id = e.target_file_id and target.analysis_id = e.analysis_id
          where e.analysis_id = a.id
        ), '[]'::jsonb)
      ) else null end
  )
  from public.analyses a
  join public.projects p on p.id = a.project_id and p.organization_id = a.organization_id
  where a.id = p_analysis_id;
$$;

revoke all on function public.rerun_analysis(uuid, text, uuid), public.complete_analysis(uuid, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.rerun_analysis(uuid, text, uuid), public.complete_analysis(uuid, text, uuid, jsonb) to service_role;

commit;
