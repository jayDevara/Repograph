begin;

-- Visibility is a product rule; organization authorization remains in base RLS.
create view public.analysis_history with (security_invoker = true) as
  select a.id, a.run_id, a.organization_id, a.status, a.stage, a.stage_message,
    a.updated_at, a.failed_stage, a.commit_sha, a.created_at, p.repository_url
  from public.analyses a
  join public.projects p on p.id = a.project_id and p.organization_id = a.organization_id
  where a.status <> 'failed';
revoke all on public.analysis_history from public, anon, authenticated;
grant select on public.analysis_history to authenticated, service_role;

create or replace function public.reserve_analysis(p_organization_id text, p_repository_url text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  project uuid;
  analysis uuid;
  run uuid;
  current_status public.analysis_status;
begin
  if p_organization_id !~ '^org_[A-Za-z0-9]+$' or p_repository_url !~ '^https://github\.com/[a-z0-9-]+/[a-z0-9_.-]+$' then
    raise exception 'Expected an organization and canonical GitHub repository URL';
  end if;
  -- Cleanup uses the same lock before touching a repository's project or run.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id || ':' || p_repository_url, 0));
  insert into public.organizations (id) values (p_organization_id) on conflict (id) do nothing;
  insert into public.projects (organization_id, repository_url) values (p_organization_id, p_repository_url)
    on conflict (organization_id, repository_url) do nothing;
  select id into strict project from public.projects
    where organization_id = p_organization_id and repository_url = p_repository_url;
  insert into public.analyses (organization_id, project_id) values (p_organization_id, project)
    on conflict (organization_id, project_id) do nothing returning id, run_id into analysis, run;
  if analysis is not null then
    return jsonb_build_object('id', analysis, 'runId', run, 'created', true, 'started', true);
  end if;
  select id, run_id, status into strict analysis, run, current_status from public.analyses
    where organization_id = p_organization_id and project_id = project for update;
  if current_status = 'failed' then
    run := gen_random_uuid();
    update public.analyses set run_id = run, status = 'queued', stage = 'queued',
      stage_message = 'Waiting to retry.', updated_at = now(), completed_at = null,
      commit_sha = null, failed_stage = null, error_message = null
      where id = analysis and organization_id = p_organization_id;
    return jsonb_build_object('id', analysis, 'runId', run, 'created', false, 'started', true);
  end if;
  return jsonb_build_object('id', analysis, 'runId', run, 'created', false, 'started', false);
end;
$$;

create function public.fail_analysis(p_analysis_id uuid, p_organization_id text, p_run_id uuid, p_stage text, p_message text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  repository text;
  current_run public.analyses%rowtype;
begin
  if p_stage is null or p_stage not in ('fetching', 'selecting', 'parsing', 'storing') or p_message is null or length(trim(p_message)) = 0 then
    raise exception 'A failure needs a stage and message';
  end if;
  select p.repository_url into repository from public.analyses a
    join public.projects p on p.id = a.project_id and p.organization_id = a.organization_id
    where a.id = p_analysis_id and a.organization_id = p_organization_id;
  if not found then return jsonb_build_object('outcome', 'absent'); end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id || ':' || repository, 0));
  select * into current_run from public.analyses
    where id = p_analysis_id and organization_id = p_organization_id for update;
  if not found then return jsonb_build_object('outcome', 'absent'); end if;
  if current_run.run_id <> p_run_id or p_run_id is null then return jsonb_build_object('outcome', 'superseded'); end if;
  -- A timed-out client may have missed a successful commit. Never undo it.
  if current_run.status = 'completed' then return jsonb_build_object('outcome', 'completed'); end if;
  if current_run.status <> 'failed' then
    update public.analyses set status = 'failed', stage = 'failed', failed_stage = p_stage,
      error_message = p_message, stage_message = 'Failed while ' || p_stage || ': ' || p_message,
      updated_at = now(), completed_at = now()
      where id = current_run.id and organization_id = p_organization_id and run_id = p_run_id;
  end if;
  -- Child rows on a rerun belong to the previous committed snapshot.
  if current_run.stored_commit_sha is not null then return jsonb_build_object('outcome', 'retained'); end if;
  delete from public.analyses where id = current_run.id and organization_id = p_organization_id and run_id = p_run_id;
  delete from public.projects p where p.id = current_run.project_id and p.organization_id = p_organization_id
    and not exists (select 1 from public.analyses a where a.project_id = p.id and a.organization_id = p_organization_id);
  return jsonb_build_object('outcome', 'deleted');
end;
$$;
revoke all on function public.fail_analysis(uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.fail_analysis(uuid, text, uuid, text, text) to service_role;

-- Bounded, organization-scoped inventory for existing failure cleanup.
create function public.preview_failed_analyses(p_organization_id text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(candidate order by candidate->>'createdAt'), '[]'::jsonb) from (
    select jsonb_build_object('id', a.id, 'runId', a.run_id, 'repositoryUrl', p.repository_url,
      'createdAt', a.created_at, 'hasSnapshot', a.stored_commit_sha is not null,
      'stage', coalesce(a.failed_stage, 'fetching'), 'message', coalesce(a.error_message, 'Cleaning an existing failed attempt.'),
      'files', (select count(*) from public.files f where f.analysis_id = a.id and f.organization_id = p_organization_id)) as candidate
    from public.analyses a join public.projects p on p.id = a.project_id and p.organization_id = a.organization_id
    where a.organization_id = p_organization_id and a.status = 'failed'
    order by a.created_at, a.id limit 50
  ) candidates;
$$;
revoke all on function public.preview_failed_analyses(text) from public, anon, authenticated;
grant execute on function public.preview_failed_analyses(text) to service_role;

create or replace function public.publish_analysis_progress()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform realtime.send(jsonb_build_object('stage', 'failed', 'message', 'A failed analysis was removed.'),
      'analysis-changed', 'organization:' || old.organization_id || ':analyses', true);
    return null;
  end if;
  if tg_op = 'INSERT' or new.stage is distinct from old.stage or new.stage_message is distinct from old.stage_message then
    perform realtime.send(jsonb_build_object('stage', new.stage, 'message', new.stage_message),
      'progress', 'analysis:' || new.id::text, true);
  end if;
  if tg_op = 'INSERT' or (new.status = 'failed') is distinct from (old.status = 'failed') then
    perform realtime.send(jsonb_build_object('stage', new.stage, 'message', 'The analysis list changed.'),
      'analysis-changed', 'organization:' || new.organization_id || ':analyses', true);
  end if;
  return null;
end;
$$;
drop trigger analysis_progress_broadcast on public.analyses;
create trigger analysis_progress_broadcast
after insert or update of stage, stage_message, status or delete on public.analyses
for each row execute function public.publish_analysis_progress();

commit;
