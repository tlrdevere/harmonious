-- Worker-only dependency reads. Preserve the old RPCs for existing releases.
-- Display names remain part of the participant chooser and Pods.
create index harmonious_shared_maps on public.harmonious_records(id)
 where kind='map' and content->>'visibility'='shared' and not content ? 'deletedAt';
create index harmonious_thread_members on public.harmonious_records using gin ((content->'participants'))
 where kind='comparison_thread';
create index harmonious_proposal_thread on public.harmonious_records ((content->>'comparisonId'))
 where kind='comparison';
create index harmonious_context_map on public.harmonious_records ((content#>>'{target,mapId}'))
 where kind='discussion' and content->>'kind'='context';
create index harmonious_cosign_source on public.harmonious_records ((content->>'sourceMapId'))
 where kind='endorsement';

-- A private placement can change the health of a visible co-sign. Only the
-- matching node identity and version are needed, never its text or siblings.
-- If a later wording exists, include the newest version known privately to
-- this signer. Shared sources are already checked by the Worker.
create function public.harmonious_signer_state(signer uuid, entry jsonb, idea jsonb)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'target',(
   select jsonb_build_object('id',n->'id','ideaId',n->'ideaId','ideaVersion',n->'ideaVersion')
   from public.harmonious_records m cross join lateral jsonb_array_elements(m.content->'nodes') n
   where m.kind='map' and m.id=entry->>'targetMapId' and m.owner_id=signer and n->>'id'=entry->>'targetNodeId' limit 1
  ),
  'latest',case when jsonb_array_length(idea->'versions')>(entry->>'version')::integer then (
   select max(v) from (
    select jsonb_array_length(idea->'versions') v
     where exists(select 1 from public.harmonious_records m where m.kind='map' and m.id=idea->>'originMapId' and m.owner_id=signer)
    union all
    select (n->>'ideaVersion')::integer
     from public.harmonious_records m cross join lateral jsonb_array_elements(m.content->'nodes') n
     where m.kind='map' and m.owner_id=signer and n->>'ideaId'=entry->>'ideaId'
    union all
    select (n#>>'{copiedFrom,version}')::integer
     from public.harmonious_records m cross join lateral jsonb_array_elements(m.content->'nodes') n
     where m.kind='map' and m.owner_id=signer and n#>>'{copiedFrom,ideaId}'=entry->>'ideaId'
    union all
    select (e->>'version')::integer
     from public.harmonious_records s cross join lateral jsonb_array_elements(s.content->'entries') e
     where s.kind='endorsement' and s.owner_id=signer and e->>'ideaId'=entry->>'ideaId'
   ) visible
  ) end
 )
$$;
revoke all on function public.harmonious_signer_state(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_signer_state(uuid,jsonb,jsonb) to service_role;

-- A single statement sees one committed generation. Internal callers that
-- already hold a consistent snapshot can omit the optional paging parameters.
create function public.harmonious_account_snapshot(p_actor uuid,p_changes jsonb,
 p_after jsonb default null,p_limit integer default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if p_actor is null or not exists(select 1 from auth.users where id=p_actor) then
  raise exception using errcode='PT403',message='Unknown account';
 end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>500
    or p_limit not between 1 and 1000 or p_after is not null and
    (p_limit is null or jsonb_typeof(p_after->'kind') is distinct from 'string' or jsonb_typeof(p_after->'id') is distinct from 'string') then
  raise exception using errcode='PT400',message='Invalid workspace request';
 end if;
 with mine as materialized (
  select * from public.harmonious_records where owner_id=p_actor
 ), maps as materialized (
  select * from mine where kind='map'
  union all
  select * from public.harmonious_records where kind='map' and owner_id<>p_actor
   and content->>'visibility'='shared' and not content ? 'deletedAt'
 ), threads as materialized (
  select * from mine where kind='comparison_thread'
  union all
  select * from public.harmonious_records where kind='comparison_thread' and owner_id<>p_actor
   and (content->'participants') ? p_actor::text
 ), proposals as materialized (
  select * from mine where kind='comparison'
  union all
  select * from public.harmonious_records where kind='comparison' and owner_id<>p_actor
   and content->>'comparisonId'=any(array(select id from threads))
 ), discussions as materialized (
  select * from mine where kind='discussion'
  union all
  select * from public.harmonious_records where kind='discussion' and owner_id<>p_actor and (
    content->>'comparisonId'=any(array(select id from threads))
    or content->>'kind'='context' and content#>>'{target,mapId}'=any(array(select id from maps)))
 ), signs as materialized (
  select * from mine where kind='endorsement'
  union all
  select * from public.harmonious_records where kind='endorsement' and owner_id<>p_actor
   and content->>'sourceMapId'=any(array(select id from maps where content->>'visibility'='shared'))
 ), nodes as materialized (
  select n from maps cross join lateral jsonb_array_elements(content->'nodes') n
 ), entries as materialized (
  select s.id,s.owner_id,e from signs s cross join lateral jsonb_array_elements(s.content->'entries') e
 ), ideas as materialized (
  select * from mine where kind='idea'
  union all
  select * from public.harmonious_records where kind='idea' and owner_id<>p_actor and id=any(array(
   select n->>'ideaId' from nodes where n ? 'ideaId'
   union select n#>>'{copiedFrom,ideaId}' from nodes where n->'copiedFrom' is not null
   union select e->>'ideaId' from entries
  ))
 ), refs as (
  select content->>'aMapId' id from threads
  union select content->>'bMapId' from threads
  union select content->>'sourceMapId' from signs
  union select n#>>'{copiedFrom,mapId}' from nodes where n ? 'copiedFrom'
  union select ref.id from discussions d cross join lateral public.harmonious_map_refs(d.content) ref(id)
  union select ref.id from public.harmonious_map_refs(p_changes) ref(id)
 ), unavailable as materialized (
  select id,owner_id,content->>'mapType' map_type,content ? 'deletedAt' deleted,content ? 'questionnaire' questionnaire
  from public.harmonious_records where kind='map' and owner_id<>p_actor
   and (content->>'visibility' is distinct from 'shared' or content ? 'deletedAt')
   and id=any(array(select id from refs))
 ), selected as (
  select * from maps
  union all select * from threads
  union all select * from proposals
  union all select * from discussions
  union all select * from signs
  union all select * from ideas
  union all select * from mine where kind in ('definition','argument_node','argument_edge')
  -- A large roster can span many pages. Stop at the page boundary in
  -- the primary key index instead of sorting every remaining profile.
  union all (select * from public.harmonious_records where kind='profile'
    and (p_after is null or p_after->>'kind'<='profile')
    and id>case when p_after->>'kind'='profile' then p_after->>'id' else '' end
    order by id limit p_limit+1)
  union all select * from public.harmonious_records where kind in ('argument_node','argument_edge')
   and owner_id<>p_actor and content->>'proposalId'=any(array(select id from proposals))
 ), batch as materialized (
  select * from selected
   where p_after is null or (kind,id)>(p_after->>'kind',p_after->>'id')
   order by kind,id limit p_limit+1
 ), page as materialized (
  select * from batch order by kind,id limit p_limit
 )
 select jsonb_build_object(
   'revision',(select revision from public.harmonious_generation where id),
   'records',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'id',id,'ownerId',owner_id,
     'revision',revision,'value',content) order by kind,id) from page),'[]'),
   'next',case when (select count(*) from batch)>p_limit then
     (select jsonb_build_object('kind',kind,'id',id) from page order by kind desc,id desc limit 1) end
  ) || case when p_after is not null then '{}'::jsonb else jsonb_build_object(
   'unavailableMaps',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'ownerId',owner_id,'mapType',map_type))
     from unavailable u where u.id in (select content->>'aMapId' from threads union select content->>'bMapId' from threads)),'[]'),
   'hiddenQuestionnaireIds',coalesce((select jsonb_agg(id) from unavailable where questionnaire),'[]'),
   'deletedMapIds',coalesce((select jsonb_agg(id) from unavailable where deleted),'[]'),
   -- Check at most 500 exact keys. A hash join here would scan the records
   -- table even for one rename when the planner overestimates the JSON batch.
   'conflicts',coalesce((select jsonb_agg(jsonb_build_object('kind',r.kind,'id',r.id))
     from jsonb_array_elements(p_changes) c cross join lateral (
      select kind,id from public.harmonious_records
      where kind=c->>'kind' and id=c->>'id' and owner_id<>p_actor limit 1
     ) r),'[]'),
   'signerState',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'sourceNodeId',s.e->'sourceNodeId',
     'state',public.harmonious_signer_state(s.owner_id,s.e,i.content)))
     from entries s join ideas i on i.id=s.e->>'ideaId' where s.owner_id<>p_actor
     and (s.e->>'targetMapId' is not null or jsonb_array_length(i.content->'versions')>(s.e->>'version')::integer)),'[]'),
   'facilitationHistory',coalesce((select jsonb_agg(jsonb_build_object('id',a.id::text,'operatorId',a.operator_id,
     'participantId',a.participant_id,'operationId',a.operation_id,'grantVersion',a.grant_version,'method',a.method,
     'enteredBy',a.entered_by,'draftId',a.draft_id,'kind',a.kind,'recordId',a.record_id,'revision',a.revision,
     'nodes',a.nodes,'connections',a.connections,'at',a.at) order by a.id)
     from public.harmonious_facilitation_audit a
     where a.kind='map' and a.record_id=any(array(select id from maps))
        or a.kind='discussion' and a.record_id=any(array(select id from discussions))),'[]')
  ) end into result;
 return result;
end $$;
revoke all on function public.harmonious_account_snapshot(uuid,jsonb,jsonb,integer) from public,anon,authenticated;
grant execute on function public.harmonious_account_snapshot(uuid,jsonb,jsonb,integer) to service_role;
