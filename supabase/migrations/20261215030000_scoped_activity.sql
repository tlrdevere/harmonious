-- Read the recipient's events under the same generation lock as the original
-- Activity RPC. Keep read/mute writes and their generation checks unchanged.
create function public.harmonious_activity_snapshot(p_actor uuid,p_open boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 generation bigint;
 activity jsonb;
 inbox jsonb;
begin
 if p_actor is null or not exists(select 1 from auth.users where id=p_actor) then
  raise exception using errcode='PT403',message='Unknown account';
 end if;
 select revision into generation from public.harmonious_generation where id for share;

 -- The Worker needs every recipient event identity for accurate group and
 -- unread counts after applying current visibility, even on later pages.
 select jsonb_build_object(
  'revision',generation,'actorId',p_actor,
  'events',coalesce((
   select jsonb_agg(jsonb_build_object(
    'id',e.id::text,'recordKind',e.record_kind,'recordId',e.record_id,
    'eventType',e.event_type,'authorId',e.author_id,'recorderId',e.recorder_id,
    'comparisonId',e.comparison_id,'sourceMapId',e.source_map_id,
    'createdAt',e.created_at,'read',s.read_at is not null,'suppressed',s.suppressed
   ) order by e.id desc)
   from public.harmonious_activity_recipients s
   join public.harmonious_activity_events e on e.id=s.event_id
   where s.recipient_id=p_actor
  ),'[]'::jsonb),
  'mutes',coalesce((
   select jsonb_agg(comparison_id order by comparison_id)
   from public.harmonious_activity_mutes where recipient_id=p_actor
  ),'[]'::jsonb)
 ) into activity;

 -- Opening a destination returns the complete authorized workspace. Mute
 -- commands can target a comparison with no prior events.
 if p_open then
  return public.harmonious_account_snapshot(p_actor,'[]'::jsonb) || activity;
 end if;
 if activity->'events'='[]'::jsonb and activity->'mutes'='[]'::jsonb then
  return activity || '{"inbox":{"participants":[],"maps":[],"comparisonThreads":[],"discussions":[],"endorsements":[]}}'::jsonb;
 end if;

 -- Polls and read checks need current labels and access dependencies, never
 -- the recipient's entire map library, private placements, or wording history.
 with events as materialized (
  select e from jsonb_array_elements(activity->'events') e
 ), thread_ids as (
  select e->>'comparisonId' id from events where e->>'comparisonId' is not null
  union select jsonb_array_elements_text(activity->'mutes')
 ), threads as materialized (
  select t.id,t.content from public.harmonious_records t
  where t.kind='comparison_thread' and t.id=any(array(select id from thread_ids))
   and t.content->'participants' @> jsonb_build_array(p_actor::text)
 ), source_ids as (
  select content->>'aMapId' id from threads
  union select content->>'bMapId' from threads
  union select e->>'sourceMapId' from events where e->>'recordKind'='endorsement'
 ), sources as materialized (
  select m.id,m.content from public.harmonious_records m
  where m.kind='map' and m.id=any(array(select id from source_ids))
   and not (m.content ? 'deletedAt') and (m.owner_id=p_actor or m.content->>'visibility'='shared')
 ), discussions as materialized (
  -- Include the complete thread for hidden references, assessment groups,
  -- replies and standstill families. An isolated event cannot establish access.
  select d.content from public.harmonious_records d where d.kind='discussion'
   and d.content->>'comparisonId'=any(array(
    select t.id from threads t
    where t.content->>'aMapId' in (select id from sources)
     and t.content->>'bMapId' in (select id from sources)
     and t.id in (select e->>'comparisonId' from events)
   ))
 ), reference_ids as (
  -- The Worker checks these keys recursively, including historical references.
  select distinct ref.id from discussions d cross join lateral public.harmonious_map_refs(d.content) ref(id)
 ), maps as (
  select jsonb_build_object(
   'id',id,'ownerId',content->'ownerId','visibility',content->'visibility','name',content->'name',
   'questionnaireStatus',content#>'{questionnaire,status}',
   'nodes',coalesce((select jsonb_agg(jsonb_build_object('id',n->'id','parent',n->'parent','title',n->'title'))
     from jsonb_array_elements(content->'nodes') n),'[]'),
   'relations',coalesce((select jsonb_agg(jsonb_build_object('id',r->'id','from',r->'from','to',r->'to'))
     from jsonb_array_elements(content->'relations') r),'[]')
  ) as value from sources
  union all
  -- Cited maps outside the thread require only current visibility metadata.
  select jsonb_build_object('id',m.id,'ownerId',m.content->'ownerId','visibility',m.content->'visibility',
   'deletedAt',m.content->'deletedAt','questionnaireStatus',m.content#>'{questionnaire,status}')
  from public.harmonious_records m where m.kind='map' and m.id=any(array(select id from reference_ids))
   and not exists(select 1 from sources s where s.id=m.id)
 ), names as (
  select e->>'authorId' id from events
  union select e->>'recorderId' from events
 ), signs as (
  -- Collect keys once so stale cardinality estimates cannot cause a scan
  -- of all co-signs for each individual event.
  select content from public.harmonious_records where kind='endorsement'
   and id=any(array(select e->>'recordId' from events where e->>'recordKind'='endorsement'))
 )
 select jsonb_build_object(
  'maps',coalesce((select jsonb_agg(value) from maps),'[]'),
  'participants',coalesce((select jsonb_agg(content) from public.harmonious_records
    where kind='profile' and id=any(array(select id from names))),'[]'),
  'comparisonThreads',coalesce((select jsonb_agg(content) from threads),'[]'),
  'discussions',coalesce((select jsonb_agg(content) from discussions),'[]'),
  'endorsements',coalesce((select jsonb_agg(jsonb_build_object('id',content->'id',
    'participantId',content->'participantId','sourceMapId',content->'sourceMapId',
    'anchorId',content->'anchorId','body',content->'body',
    'entries',(select jsonb_agg(jsonb_build_object('sourceNodeId',entry->'sourceNodeId'))
      from jsonb_array_elements(content->'entries') entry))) from signs),'[]')
 ) into inbox;
 return activity || jsonb_build_object('inbox',inbox);
end;
$$;
revoke all on function public.harmonious_activity_snapshot(uuid,boolean) from public,anon,authenticated;
grant execute on function public.harmonious_activity_snapshot(uuid,boolean) to service_role;
