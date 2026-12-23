-- Apply atomically: tables are never exposed before their policies exist.
begin;

create table public.organizations (
  id text primary key check (id ~ '^org_[A-Za-z0-9]+$'),
  created_at timestamptz not null default now()
);
alter table public.organizations enable row level security;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  repository_url text not null check (length(trim(repository_url)) > 0),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, repository_url)
);
alter table public.projects enable row level security;

create type public.analysis_status as enum ('queued', 'running', 'completed', 'failed');

create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  project_id uuid not null,
  status public.analysis_status not null default 'queued',
  is_seed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, project_id)
    references public.projects(organization_id, id) on delete cascade
);
alter table public.analyses enable row level security;
create index analyses_dashboard_idx on public.analyses (organization_id, created_at desc, id desc);
create index analyses_project_idx on public.analyses (organization_id, project_id);

create table public.files (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  analysis_id uuid not null,
  path text not null check (length(trim(path)) > 0),
  unique (organization_id, analysis_id, id),
  unique (organization_id, analysis_id, path),
  foreign key (organization_id, analysis_id)
    references public.analyses(organization_id, id) on delete cascade
);
alter table public.files enable row level security;

-- Composite references prevent a row from linking another team or analysis.
create table public.edges (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  analysis_id uuid not null,
  source_file_id uuid not null,
  target_file_id uuid not null,
  foreign key (organization_id, analysis_id)
    references public.analyses(organization_id, id) on delete cascade,
  foreign key (organization_id, analysis_id, source_file_id)
    references public.files(organization_id, analysis_id, id) on delete cascade,
  foreign key (organization_id, analysis_id, target_file_id)
    references public.files(organization_id, analysis_id, id) on delete cascade
);
alter table public.edges enable row level security;
create index edges_source_idx on public.edges (organization_id, analysis_id, source_file_id);
create index edges_target_idx on public.edges (organization_id, analysis_id, target_file_id);

create table public.routes (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  analysis_id uuid not null,
  file_id uuid not null,
  method text not null check (length(trim(method)) > 0),
  path text not null check (path like '/%'),
  foreign key (organization_id, analysis_id)
    references public.analyses(organization_id, id) on delete cascade,
  foreign key (organization_id, analysis_id, file_id)
    references public.files(organization_id, analysis_id, id) on delete cascade
);
alter table public.routes enable row level security;
create index routes_file_idx on public.routes (organization_id, analysis_id, file_id);

create table public.explanations (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  analysis_id uuid not null,
  file_id uuid not null,
  content text not null check (length(trim(content)) > 0),
  foreign key (organization_id, analysis_id)
    references public.analyses(organization_id, id) on delete cascade,
  foreign key (organization_id, analysis_id, file_id)
    references public.files(organization_id, analysis_id, id) on delete cascade
);
alter table public.explanations enable row level security;
create index explanations_file_idx on public.explanations (organization_id, analysis_id, file_id);

create table public.file_roles (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  analysis_id uuid not null,
  file_id uuid not null,
  role text not null check (length(trim(role)) > 0),
  foreign key (organization_id, analysis_id)
    references public.analyses(organization_id, id) on delete cascade,
  foreign key (organization_id, analysis_id, file_id)
    references public.files(organization_id, analysis_id, id) on delete cascade,
  unique (organization_id, analysis_id, file_id)
);
alter table public.file_roles enable row level security;

create table public.insights (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  analysis_id uuid not null,
  content text not null check (length(trim(content)) > 0),
  foreign key (organization_id, analysis_id)
    references public.analyses(organization_id, id) on delete cascade
);
alter table public.insights enable row level security;
create index insights_analysis_idx on public.insights (organization_id, analysis_id);

create policy organization_read on public.organizations
  for select to authenticated
  using (id = (select coalesce(auth.jwt()->'o'->>'id', auth.jwt()->>'org_id')));

-- This phase only reads. No authenticated write policies or write grants exist.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'projects', 'analyses', 'files', 'edges',
    'routes', 'explanations', 'file_roles', 'insights'
  ]
  loop
    execute format(
      'create policy organization_read on public.%I for select to authenticated
       using (organization_id = (select coalesce(auth.jwt()->''o''->>''id'', auth.jwt()->>''org_id'')))',
      table_name
    );
  end loop;
end;
$$;

revoke all on table public.organizations, public.projects, public.analyses,
  public.files, public.edges, public.routes, public.explanations,
  public.file_roles, public.insights from public, anon, authenticated;
grant select on table public.organizations, public.projects, public.analyses,
  public.files, public.edges, public.routes, public.explanations,
  public.file_roles, public.insights to authenticated;
grant all on table public.organizations, public.projects, public.analyses,
  public.files, public.edges, public.routes, public.explanations,
  public.file_roles, public.insights to service_role;

commit;
