begin;

-- Declare both private topic patterns before enabling their publisher. Existing
-- analyses RLS decides which analysis IDs the subscriber may see.
create policy analysis_progress_read on realtime.messages for select to authenticated
using (
  extension = 'broadcast'
  and topic = (select realtime.topic())
  and (select realtime.topic()) ~ '^analysis:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and exists (
    select 1 from public.analyses
    where id = case
      when (select realtime.topic()) ~ '^analysis:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then split_part((select realtime.topic()), ':', 2)::uuid else null end
  )
);

create policy analysis_list_read on realtime.messages for select to authenticated
using (
  extension = 'broadcast'
  and topic = (select realtime.topic())
  and (select realtime.topic()) = 'organization:' ||
    (select coalesce(auth.jwt()->'o'->>'id', auth.jwt()->>'org_id')) || ':analyses'
);

create function public.publish_analysis_progress()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage or new.stage_message is distinct from old.stage_message then
    perform realtime.send(
      jsonb_build_object('stage', new.stage, 'message', new.stage_message),
      'progress', 'analysis:' || new.id::text, true
    );
  end if;
  if tg_op = 'INSERT' then
    -- This notification lets an already-open dashboard discover a newly queued run.
    perform realtime.send(
      jsonb_build_object('stage', new.stage, 'message', 'A repository analysis was queued.'),
      'analysis-created', 'organization:' || new.organization_id || ':analyses', true
    );
  end if;
  return null;
end;
$$;

revoke all on function public.publish_analysis_progress() from public, anon, authenticated;
grant execute on function public.publish_analysis_progress() to service_role;

create trigger analysis_progress_broadcast
after insert or update of stage, stage_message on public.analyses
for each row execute function public.publish_analysis_progress();

commit;
