begin;

create table public.explanation_cache (
  organization_id text not null,
  analysis_id uuid not null,
  model text not null check (length(trim(model)) > 0),
  cache_key text not null check (cache_key ~ '^[a-f0-9]{64}$'),
  target_kind text not null check (target_kind in ('file', 'module')),
  target_path text not null check (length(target_path) > 0),
  content_hash text not null check (content_hash ~ '^[a-f0-9]{64}$'),
  content text not null check (length(trim(content)) between 1 and 16000),
  role text check (role in ('service', 'repository', 'model', 'util', 'config', 'component', 'hook')),
  created_at timestamptz not null default now(),
  primary key (analysis_id, model, cache_key),
  foreign key (organization_id, analysis_id) references public.analyses(organization_id, id) on delete cascade,
  check (target_kind = 'file' or role is null)
);
alter table public.explanation_cache enable row level security;
create policy organization_read on public.explanation_cache for select to authenticated
  using (organization_id = (select coalesce(auth.jwt()->'o'->>'id', auth.jwt()->>'org_id')));
create index explanation_cache_roles_idx on public.explanation_cache (organization_id, analysis_id, model, target_path, created_at desc)
  where role is not null;
revoke all on public.explanation_cache from public, anon, authenticated;
grant select on public.explanation_cache to authenticated;
grant all on public.explanation_cache to service_role;

create function public.save_explanation(
  p_analysis_id uuid, p_run_id uuid, p_organization_id text,
  p_model text, p_cache_key text, p_target_kind text, p_target_path text,
  p_content_hash text, p_content text, p_role text
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.analyses where id = p_analysis_id and organization_id = p_organization_id
    and run_id = p_run_id and status = 'completed' and stage = 'completed' for update;
  if not found then raise exception 'Analysis changed while Explain was running. Reload the map.'; end if;
  if p_target_kind = 'file' then
    perform 1 from public.files where analysis_id = p_analysis_id and organization_id = p_organization_id
      and path = p_target_path and content_hash = p_content_hash;
    if not found then raise exception 'Explained file does not match the stored analysis'; end if;
    if p_role is not null and exists (
      select 1 from public.file_roles r join public.files f on f.id = r.file_id
      where f.analysis_id = p_analysis_id and f.path = p_target_path and r.role not in ('typescript', 'javascript')
    ) then raise exception 'AI cannot replace a convention role'; end if;
  end if;
  insert into public.explanation_cache (organization_id, analysis_id, model, cache_key, target_kind, target_path, content_hash, content, role)
    values (p_organization_id, p_analysis_id, p_model, p_cache_key, p_target_kind, p_target_path, p_content_hash, p_content, p_role)
    on conflict (analysis_id, model, cache_key) do nothing;
end;
$$;

-- One bounded read; only roles for current stored file contents may reappear.
create function public.read_explanation_roles(p_analysis_id uuid, p_model text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('file', chosen.target_path, 'role', chosen.role) order by chosen.target_path), '[]'::jsonb)
  from (
    select distinct on (c.target_path) c.target_path, c.role
    from public.explanation_cache c
    join public.files f on f.analysis_id = c.analysis_id and f.organization_id = c.organization_id
      and f.path = c.target_path and f.content_hash = c.content_hash
    where c.analysis_id = p_analysis_id and c.model = p_model and c.target_kind = 'file' and c.role is not null
    order by c.target_path, c.created_at desc, c.cache_key
    limit 50000
  ) chosen;
$$;

revoke all on function public.save_explanation(uuid, uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_explanation(uuid, uuid, text, text, text, text, text, text, text, text) to service_role;
revoke all on function public.read_explanation_roles(uuid, text) from public, anon, service_role;
grant execute on function public.read_explanation_roles(uuid, text) to authenticated;

commit;
