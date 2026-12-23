begin;

create or replace function public.complete_analysis(p_analysis_id uuid, p_organization_id text, p_run_id uuid, p_result jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.analyses where id = p_analysis_id and organization_id = p_organization_id
    and run_id = p_run_id and status = 'running' and stage = 'storing' and commit_sha is not null for update;
  if not found then raise exception 'Analysis run is not ready for storage'; end if;
  if p_result->>'schemaVersion' is distinct from '1' or jsonb_typeof(p_result->'files') is distinct from 'array'
    or jsonb_typeof(p_result->'edges') is distinct from 'array' then
    raise exception 'Invalid parser result';
  end if;
  -- Accept historical generic payloads, but never silently drop new adapter data.
  if (p_result ? 'roles' or p_result ? 'routes' or p_result->>'adapter' is distinct from 'generic') and
    (jsonb_typeof(p_result->'roles') is distinct from 'array' or jsonb_typeof(p_result->'routes') is distinct from 'array') then
    raise exception 'Adapter output requires roles and routes';
  end if;
  delete from public.edges where analysis_id = p_analysis_id and organization_id = p_organization_id;
  delete from public.insights where analysis_id = p_analysis_id and organization_id = p_organization_id;
  -- File cascades replace routes, roles and explanations in the same fenced transaction.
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
  if p_result ? 'roles' then
    if jsonb_array_length(p_result->'roles') <> jsonb_array_length(p_result->'files') or exists (
      select 1 from jsonb_array_elements(p_result->'roles') r
      where not exists (select 1 from public.files where organization_id = p_organization_id and analysis_id = p_analysis_id and path = r->>'file')
    ) then raise exception 'Expected one role per parsed file'; end if;
    insert into public.file_roles (organization_id, analysis_id, file_id, role)
      select p_organization_id, p_analysis_id, f.id, r->>'role'
      from jsonb_array_elements(p_result->'roles') r
      join public.files f on f.organization_id = p_organization_id and f.analysis_id = p_analysis_id and f.path = r->>'file';
    if exists (
      select 1 from jsonb_array_elements(p_result->'routes') r
      where not exists (select 1 from public.files where organization_id = p_organization_id and analysis_id = p_analysis_id and path = r->>'file')
        or r->>'method' is null or r->>'method' not in ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'ALL')
    ) then raise exception 'Invalid route source or method'; end if;
    insert into public.routes (organization_id, analysis_id, file_id, method, path)
      select p_organization_id, p_analysis_id, f.id, r->>'method', r->>'path'
      from jsonb_array_elements(p_result->'routes') r
      join public.files f on f.organization_id = p_organization_id and f.analysis_id = p_analysis_id and f.path = r->>'file';
  end if;
  update public.analyses set status = 'completed', stage = 'completed', stage_message = 'Repository analysis completed.',
    updated_at = now(), completed_at = now(), stored_commit_sha = commit_sha, parse_metadata = p_result - 'files' - 'edges'
    where id = p_analysis_id and organization_id = p_organization_id and run_id = p_run_id;
end;
$$;

create or replace function public.read_analysis_map(p_analysis_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'runId', a.run_id, 'repositoryUrl', p.repository_url,
    'status', a.status, 'stage', a.stage, 'message', a.stage_message, 'commitSha', a.stored_commit_sha,
    'result', case when a.status = 'completed' and a.stage = 'completed' then
      a.parse_metadata || jsonb_build_object(
        'files', coalesce((
          select jsonb_agg(jsonb_build_object(
            'path', f.path, 'module', f.module, 'language', f.language, 'lineCount', f.line_count,
            'contentHash', f.content_hash, 'fanIn', f.fan_in, 'fanOut', f.fan_out
          ) order by f.path) from public.files f where f.analysis_id = a.id
        ), '[]'::jsonb),
        'edges', coalesce((
          select jsonb_agg(jsonb_build_object('source', source.path, 'target', target.path, 'kind', e.kind)
            order by source.path, target.path, e.kind)
          from public.edges e
          join public.files source on source.id = e.source_file_id and source.analysis_id = e.analysis_id
          join public.files target on target.id = e.target_file_id and target.analysis_id = e.analysis_id
          where e.analysis_id = a.id
        ), '[]'::jsonb)
      ) || case when a.parse_metadata ? 'roles' then jsonb_build_object(
        'roles', coalesce((
          select jsonb_agg(jsonb_build_object('file', f.path, 'role', r.role) order by f.path)
          from public.file_roles r join public.files f on f.id = r.file_id and f.analysis_id = r.analysis_id
          where r.analysis_id = a.id
        ), '[]'::jsonb),
        'routes', coalesce((
          select jsonb_agg(jsonb_build_object('file', f.path, 'method', r.method, 'path', r.path) order by r.path, r.method, f.path)
          from public.routes r join public.files f on f.id = r.file_id and f.analysis_id = r.analysis_id
          where r.analysis_id = a.id
        ), '[]'::jsonb)
      ) else '{}'::jsonb end else null end
  )
  from public.analyses a
  join public.projects p on p.id = a.project_id and p.organization_id = a.organization_id
  where a.id = p_analysis_id;
$$;

revoke all on function public.complete_analysis(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.complete_analysis(uuid, text, uuid, jsonb) to service_role;
revoke all on function public.read_analysis_map(uuid) from public, anon, service_role;
grant execute on function public.read_analysis_map(uuid) to authenticated;

commit;
