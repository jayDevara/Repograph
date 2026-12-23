-- Development organizations for this Clerk instance. Analyses now come from real runs.
begin;

insert into public.organizations (id) values
  ('org_3MbdJGKAodQSIMnucKO7slYxgsz'), -- jay's Organization
  ('org_3MbEHDhu4BzguvPWfkSXLfzS20L') -- jj
on conflict (id) do nothing;

commit;
