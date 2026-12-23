begin;

-- A single scalar result avoids PostgREST's list row cap and reads the commit,
-- metadata and graph from the same database snapshot. Every source table keeps RLS.
create function public.read_analysis_map(p_analysis_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id,
    'repositoryUrl', p.repository_url,
    'status', a.status,
    'stage', a.stage,
    'message', a.stage_message,
    'commitSha', a.commit_sha,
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

revoke all on function public.read_analysis_map(uuid) from public, anon, service_role;
grant execute on function public.read_analysis_map(uuid) to authenticated;

commit;
