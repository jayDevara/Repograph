-- Run as postgres after the realtime migration, with the service reachable.
-- A caught exception rolls back the entire fixture block; unexpected errors fail the check.
do $$
declare
  org_a text := 'org_realtimecheck' || replace(gen_random_uuid()::text, '-', '');
  org_b text := 'org_realtimecheck' || replace(gen_random_uuid()::text, '-', '');
  analysis_a uuid;
  analysis_b uuid;
  probe record;
  claims text;
  topic_name text;
  shape text;
  expected boolean;
  before_count integer;
begin
  begin
    if not exists (select 1 from pg_class where oid = 'realtime.messages'::regclass and relrowsecurity)
      or not exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages' and policyname = 'analysis_progress_read')
      or not exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages' and policyname = 'analysis_list_read') then
      raise exception 'Private topic pattern policies or realtime RLS missing';
    end if;
    if not exists (select 1 from pg_trigger where tgrelid = 'public.analyses'::regclass
      and tgname = 'analysis_progress_broadcast' and not tgisinternal and tgenabled = 'O') then
      raise exception 'Analysis publisher trigger missing';
    end if;
    if exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'realtime' and t.tgfoid = 'public.publish_analysis_progress()'::regprocedure) then
      raise exception 'Application trigger attached to realtime machinery';
    end if;
    execute 'set local role service_role';
    analysis_a := (public.reserve_analysis(org_a, 'https://github.com/fixture/progress')->>'id')::uuid;
    analysis_b := (public.reserve_analysis(org_b, 'https://github.com/fixture/progress')->>'id')::uuid;
    if not exists (select 1 from realtime.messages where topic = 'analysis:' || analysis_a::text and private
      and event = 'progress' and payload - 'id' = jsonb_build_object('stage', 'queued', 'message', 'Waiting to run.'))
      or not exists (select 1 from realtime.messages where topic = 'organization:' || org_a || ':analyses' and private
      and event = 'analysis-changed' and payload - 'id' = jsonb_build_object('stage', 'queued', 'message', 'The analysis list changed.')) then
      raise exception 'Queued progress/list event missing or payload leaked row data';
    end if;
    update public.analyses set status = 'running', stage = 'parsing', stage_message = 'Parsing fixture.', updated_at = now()
      where id = analysis_a;
    if not exists (select 1 from realtime.messages where topic = 'analysis:' || analysis_a::text and private
      and event = 'progress' and payload - 'id' = jsonb_build_object('stage', 'parsing', 'message', 'Parsing fixture.')) then
      raise exception 'Changed stage was not published';
    end if;
    select count(*) into before_count from realtime.messages where topic = 'analysis:' || analysis_a::text;
    update public.analyses set stage = stage, stage_message = stage_message, parse_metadata = '{"fixture":"never broadcast this"}'::jsonb
      where id = analysis_a;
    if (select count(*) from realtime.messages where topic = 'analysis:' || analysis_a::text) <> before_count then
      raise exception 'An unchanged stage published another event';
    end if;
    update public.analyses set stage_message = 'Still parsing fixture.' where id = analysis_a;
    if (select count(*) from realtime.messages where topic = 'analysis:' || analysis_a::text) <> before_count + 1 then
      raise exception 'Changed stage message was not published';
    end if;
    execute 'reset role';
    foreach shape in array array['own-v2', 'own-legacy', 'foreign', 'missing'] loop
      claims := case shape
        when 'own-v2' then jsonb_build_object('role', 'authenticated', 'sub', 'user_realtimecheck', 'o', jsonb_build_object('id', org_a))
        when 'own-legacy' then jsonb_build_object('role', 'authenticated', 'sub', 'user_realtimecheck', 'org_id', org_a)
        when 'foreign' then jsonb_build_object('role', 'authenticated', 'sub', 'user_realtimecheck', 'o', jsonb_build_object('id', org_b))
        else jsonb_build_object('role', 'authenticated', 'sub', 'user_realtimecheck') end::text;
      expected := shape in ('own-v2', 'own-legacy');
      foreach topic_name in array array['analysis:' || analysis_a::text, 'organization:' || org_a || ':analyses'] loop
        select * into probe from realtime.authorize('authenticated', topic_name, claims, 'user_realtimecheck', '{}', array['broadcast'], array['broadcast']);
        if probe.read_allowed[1] is distinct from expected or probe.write_allowed[1] is distinct from false then
          raise exception 'Channel authorization failed: %, %, read %, write %', shape, topic_name, probe.read_allowed, probe.write_allowed;
        end if;
      end loop;
    end loop;
    select * into probe from realtime.authorize('authenticated', 'analysis:invalid', claims, 'user_realtimecheck', '{}', array['broadcast'], '{}');
    if probe.read_allowed[1] is distinct from false then raise exception 'Malformed analysis topic was allowed'; end if;
    raise sqlstate 'ZX008' using message = 'Rollback realtime fixtures';
  exception when sqlstate 'ZX008' then raise notice 'Realtime policy and publisher checks passed; fixtures rolled back.';
  end;
end;
$$;
