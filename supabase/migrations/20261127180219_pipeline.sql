begin;

-- Fixtures have no parser output. Real analyses are never deleted to resolve duplicates.
delete from public.analyses where is_seed;
alter table public.analyses add constraint analyses_one_per_project unique (organization_id, project_id);

alter table public.analyses
  add column stage text not null default 'queued'
    check (stage in ('queued', 'fetching', 'selecting', 'parsing', 'storing', 'completed', 'failed')),
  add column stage_message text not null default 'Waiting to run.',
  add column commit_sha text check (commit_sha ~ '^[a-f0-9]{40}$'),
  add column updated_at timestamptz not null default now(),
  add column completed_at timestamptz,
  add column failed_stage text check (failed_stage in ('fetching', 'selecting', 'parsing', 'storing')),
  add column error_message text,
  add column parse_metadata jsonb;

alter table public.files
  add column module text,
  add column language text check (language in ('typescript', 'javascript')),
  add column line_count integer check (line_count >= 0),
  add column content_hash text check (content_hash ~ '^[a-f0-9]{64}$'),
  add column fan_in integer check (fan_in >= 0),
  add column fan_out integer check (fan_out >= 0);
alter table public.edges add column kind text check (kind in ('import', 're-export', 'dynamic-import'));
create unique index edges_unique_import on public.edges (organization_id, analysis_id, source_file_id, target_file_id, kind);

-- Only the trusted pipeline writer can call these functions. Browser reads keep RLS.
create function public.reserve_analysis(p_organization_id text, p_repository_url text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  project uuid;
  analysis uuid;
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
    on conflict (organization_id, project_id) do nothing returning id into analysis;
  if analysis is not null then
    return jsonb_build_object('id', analysis, 'created', true);
  end if;
  select id into strict analysis from public.analyses
    where organization_id = p_organization_id and project_id = project;
  return jsonb_build_object('id', analysis, 'created', false);
end;
$$;

create function public.complete_analysis(p_analysis_id uuid, p_organization_id text, p_result jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  -- The graph and completed state commit together, or none of them do.
  perform 1 from public.analyses where id = p_analysis_id and organization_id = p_organization_id
    and status = 'running' and stage = 'storing' and commit_sha is not null for update;
  if not found then raise exception 'Analysis is not ready for storage'; end if;
  if p_result->>'schemaVersion' is distinct from '1' or jsonb_typeof(p_result->'files') is distinct from 'array'
    or jsonb_typeof(p_result->'edges') is distinct from 'array' then
    raise exception 'Invalid parser result';
  end if;
  insert into public.files (organization_id, analysis_id, path, module, language, line_count, content_hash, fan_in, fan_out)
    select p_organization_id, p_analysis_id, f->>'path', f->>'module', f->>'language', (f->>'lineCount')::integer,
      f->>'contentHash', (f->>'fanIn')::integer, (f->>'fanOut')::integer
    from jsonb_array_elements(p_result->'files') f;
  -- Reject missing endpoints rather than silently dropping an edge in an inner join.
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
    updated_at = now(), completed_at = now(), parse_metadata = p_result - 'files' - 'edges'
    where id = p_analysis_id and organization_id = p_organization_id;
end;
$$;

revoke all on function public.reserve_analysis(text, text), public.complete_analysis(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.reserve_analysis(text, text), public.complete_analysis(uuid, text, jsonb) to service_role;

commit;
