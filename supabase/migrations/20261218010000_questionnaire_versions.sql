-- Phase 6. Keep every issued version readable. A future release extends
-- known() first. Retire an offering by removing it from offered() only.
-- Never replace the version on an existing map, including a private draft.
-- No maps, settings, grants, memberships or answers are rewritten.
create function public.harmonious_questionnaire_known(p_version text)
 returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(p_version in ('us-pilot-v1','local-participation-v1'),false)
$$;
create function public.harmonious_questionnaire_offered(p_version text)
 returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(p_version in ('us-pilot-v1','local-participation-v1'),false)
$$;
revoke all on function public.harmonious_questionnaire_known(text),
 public.harmonious_questionnaire_offered(text) from public,anon,authenticated;
grant execute on function public.harmonious_questionnaire_known(text),
 public.harmonious_questionnaire_offered(text) to service_role;

alter table public.harmonious_community_questionnaires
 drop constraint harmonious_community_questionnaires_version_check,
 add constraint harmonious_community_questionnaires_version_check
   check (public.harmonious_questionnaire_known(version));

-- Preserve the personal consent trigger and existing privileges. The Worker
-- still validates the full map graph, frame placement and item/answer pairs.
create or replace function public.harmonious_check_questionnaire_consent() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  questionnaire jsonb := new.content->'questionnaire';
  previous jsonb;
  state text := questionnaire->>'status';
  acting_context jsonb;
begin
  if tg_op = 'UPDATE' then previous := old.content->'questionnaire'; end if;
  if questionnaire is null and previous is null then return new; end if;
  acting_context := nullif(current_setting('harmonious.acting_context',true),'')::jsonb;
  if acting_context->>'operatorId' is distinct from acting_context->>'participantId'
     or acting_context->>'draftId' is not null then
    raise exception using errcode='PT403',message='Only the map owner can manage questionnaire answers and sharing';
  end if;
  if not public.harmonious_questionnaire_known(questionnaire->>'version')
     or (previous is not null and previous->>'version' is distinct from questionnaire->>'version')
     or (previous is null and not public.harmonious_questionnaire_offered(questionnaire->>'version'))
     or coalesce(state,'') not in ('draft','submitted')
     or new.content->>'mapType' is distinct from 'personal' then
    raise exception using errcode='PT400',message='Invalid questionnaire identity';
  end if;
  if previous->>'status' = 'submitted' and state <> 'submitted' then
    raise exception using errcode='PT409',message='A completed questionnaire cannot return to draft';
  end if;
  if previous->>'status' is distinct from 'submitted' and new.content->>'visibility' is distinct from 'private' then
    raise exception using errcode='PT400',message='Save the questionnaire privately before sharing it';
  end if;
  if state='draft' then
    if jsonb_typeof(questionnaire->'answers') is distinct from 'object'
       or (questionnaire - array['version','status','answers']) <> '{}'::jsonb then
      raise exception using errcode='PT400',message='Invalid questionnaire draft';
    end if;
  elsif (questionnaire - array['version','status']) <> '{}'::jsonb then
    raise exception using errcode='PT400',message='A completed questionnaire stores its answers on its nodes';
  end if;
  return new;
end;
$$;

-- Include effective availability in the same scoped snapshot. During a
-- release even an older Worker must see a retired offering as paused.
create or replace function public.harmonious_community_workspace(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,
 p_changes jsonb default '[]',p_after jsonb default null,p_limit integer default 1000
) returns jsonb language sql stable security invoker set search_path='' as $$
 select public.harmonious_community_workspace_base(
   p_actor,p_community,p_membership,p_permission_revision,p_changes,p_after,p_limit
 ) || jsonb_build_object('questionnaireSetting',coalesce((
   select jsonb_build_object('version',q.version,'enabled',
     q.enabled and public.harmonious_questionnaire_offered(q.version),'revision',q.revision)
   from public.harmonious_community_questionnaires q where q.community_id=p_community
 ),'{"version":"us-pilot-v1","enabled":false,"revision":0}'::jsonb))
$$;

-- Keep the 5D RPC signature, permission checks and retry digest. Switching
-- versions also increments the revision when enabled stays the same.
create or replace function public.harmonious_community_questionnaire(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,
 p_version text,p_enabled boolean,p_expected_revision bigint
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 caller_role text;
 setting public.harmonious_community_questionnaires;
 request_digest bytea;
begin
 -- Serialize changes with map saves, role changes and the end of a membership.
 perform 1 from public.harmonious_communities c
  where c.id=p_community and c.status='active' for update;
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 select m.role into caller_role from public.harmonious_community_memberships m
  where m.community_id=p_community and m.id=p_membership and m.account_id=p_actor
    and m.ended_at is null and m.permission_revision=p_permission_revision for share;
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 perform 1 from public.harmonious_community_memberships o
  where o.community_id=p_community and o.role='owner' and o.ended_at is null for share;
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 if caller_role not in ('owner','facilitator') then
  raise exception using errcode='PT403',message='Unavailable';
 end if;
 if not public.harmonious_questionnaire_known(p_version)
    or (p_enabled and not public.harmonious_questionnaire_offered(p_version))
    or p_enabled is null
    or p_expected_revision is null or p_expected_revision<0 then
  raise exception using errcode='PT400',message='Invalid questionnaire setting';
 end if;

 -- Retry a lost response only for this same authorized request. The digest
 -- changes on a new admission, a new permission revision or another edit.
 request_digest:=sha256(convert_to(jsonb_build_array(p_actor,p_community,p_membership,
   p_permission_revision,p_version,p_enabled,p_expected_revision)::text,'UTF8'));
 select * into setting from public.harmonious_community_questionnaires
  where community_id=p_community for update;
 if not found then
  setting.version:='us-pilot-v1';
  setting.enabled:=false;
  setting.revision:=0;
 end if;
 if p_expected_revision<>setting.revision then
  if setting.last_request is distinct from request_digest then
   raise exception using errcode='PT409',message='setting_changed';
  end if;
 elsif (setting.enabled,setting.version) is distinct from (p_enabled,p_version) then
  insert into public.harmonious_community_questionnaires(community_id,version,enabled,revision,last_request)
   values(p_community,p_version,p_enabled,setting.revision+1,request_digest)
   on conflict (community_id) do update set version=excluded.version,enabled=excluded.enabled,
    revision=excluded.revision,last_request=excluded.last_request
   returning * into setting;
  -- Invalidate older reads and in-flight starts for this community alone.
  update public.harmonious_communities set revision=revision+1 where id=p_community;
 end if;
 return jsonb_build_object('version',setting.version,'enabled',setting.enabled,'revision',setting.revision);
end $$;

-- Replace the 5E function in place to preserve its grants, lock order and
-- discussion checks. New starts must pass both the current release policy
-- and the group's own choice after the revision check. Existing maps only
-- require their original version, even after a switch or retirement.
create or replace function public.harmonious_community_save(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,
 p_revision bigint,p_changes jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 item jsonb;
 pair_id text;
 own_map jsonb;
 peer_map jsonb;
 peer_id uuid;
 ref jsonb;
 source_map jsonb;
 body jsonb;
 questionnaire jsonb;
 prior_questionnaire jsonb;
 current_record public.harmonious_community_records;
 record_key text;
 next_revision bigint;
 result jsonb:='{}';
 previous_nodes jsonb:='{}';
begin
 -- Same lock order as the membership service. Serialize only writes in this
 -- community. Shared generation lock waits for a concurrent block or rename.
 perform 1 from public.harmonious_communities c
  where c.id=p_community and c.status='active' for update;
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 perform 1 from public.harmonious_community_memberships m
  where m.community_id=p_community and m.id=p_membership and m.account_id=p_actor
    and m.ended_at is null and m.permission_revision=p_permission_revision for share;
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 perform 1 from public.harmonious_community_memberships o
  where o.community_id=p_community and o.role='owner' and o.ended_at is null for share;
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 perform 1 from public.harmonious_generation where id for share;
 if p_revision is distinct from public.harmonious_community_version(p_actor,p_community) then
  raise exception using errcode='PT409',message='snapshot_changed';
 end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 500 then
  raise exception using errcode='PT400',message='Invalid changes';
 end if;

 for item in select value from jsonb_array_elements(p_changes) loop
  body:=item->'value';
  if jsonb_typeof(item) is distinct from 'object' or item-array['kind','id','expectedRevision','value','event']<>'{}'
    or (item ? 'event' and (item->>'kind'<>'discussion' or body->>'comparisonId' is null))
    or coalesce(item->>'kind','') not in ('map','idea','definition','endorsement','discussion','comparison_thread')
    or jsonb_typeof(item->'id') is distinct from 'string' or length(item->>'id') not between 1 and 200
    or jsonb_typeof(body) is distinct from 'object' or body->'id' is distinct from item->'id'
    or jsonb_typeof(item->'expectedRevision') is distinct from 'number' then
   raise exception using errcode='PT400',message='Invalid record';
  end if;
  record_key:='['||(item->'kind')::text||','||(item->'id')::text||']';
  if result ? record_key then raise exception using errcode='PT400',message='Duplicate record'; end if;
  select * into current_record from public.harmonious_community_records r
   where r.community_id=p_community and r.kind=item->>'kind' and r.id=item->>'id' for update;
  if found and current_record.membership_id<>p_membership then
   raise exception using errcode='PT403',message='Unavailable';
  end if;
  if to_jsonb(coalesce(current_record.revision,0)) is distinct from item->'expectedRevision' then
   raise exception using errcode='PT409',message='record_changed';
  end if;
  if item->>'kind'='map' then
   if body->>'ownerId' is distinct from p_membership::text or body ?| array['unavailable','deletedAt']
     or jsonb_typeof(body->'nodes') is distinct from 'array'
     or coalesce(body->>'visibility','') not in ('private','shared') then
    raise exception using errcode='PT403',message='Invalid map';
   end if;
   -- An instrument is pinned on its first save. Only starting requires
   -- current availability. A later pause cannot strand an existing draft
   -- or force a result to be republished or withdrawn.
   questionnaire:=body->'questionnaire';
   prior_questionnaire:=current_record.content->'questionnaire';
   if questionnaire is not null or prior_questionnaire is not null then
    if not public.harmonious_questionnaire_known(questionnaire->>'version')
      or coalesce(questionnaire->>'status','') not in ('draft','submitted')
      or body->>'mapType' is distinct from 'personal' then
     raise exception using errcode='PT403',message='Invalid questionnaire';
    end if;
    if prior_questionnaire is null then
     if not public.harmonious_questionnaire_offered(questionnaire->>'version')
       or not exists(select from public.harmonious_community_questionnaires q
       where q.community_id=p_community and q.enabled and q.version=questionnaire->>'version') then
      raise exception using errcode='PT403',message='Questionnaire unavailable';
     end if;
    elsif prior_questionnaire->>'version' is distinct from questionnaire->>'version'
       or (prior_questionnaire->>'status'='submitted' and questionnaire->>'status'<>'submitted') then
     raise exception using errcode='PT403',message='Invalid questionnaire change';
    end if;
    if prior_questionnaire->>'status' is distinct from 'submitted' and body->>'visibility'<>'private' then
     raise exception using errcode='PT403',message='Save privately before sharing';
    end if;
    if questionnaire->>'status'='draft' then
     if jsonb_typeof(questionnaire->'answers') is distinct from 'object'
       or questionnaire-array['status','version','answers']<>'{}'
       or body ? 'philosophyNodes' or body->'relations' is distinct from '[]'::jsonb
       or exists(select from jsonb_array_elements(body->'nodes') n where n->>'parent' is not null) then
      raise exception using errcode='PT400',message='Invalid questionnaire draft';
     end if;
    elsif questionnaire-array['status','version']<>'{}'
       or jsonb_typeof(body->'philosophyNodes') is distinct from 'array' then
     raise exception using errcode='PT400',message='Invalid questionnaire submission';
    end if;
   end if;
   if current_record.id is null then
    if body->>'visibility'<>'private' then raise exception using errcode='PT403',message='Create privately'; end if;
   else
    if body->>'visibility'<>current_record.content->>'visibility'
     and (jsonb_array_length(p_changes)<>1 or body-'visibility'<>current_record.content-'visibility') then
     raise exception using errcode='PT403',message='Review sharing separately';
    end if;
    previous_nodes:=previous_nodes||jsonb_build_object(current_record.id,(
      select jsonb_object_agg(n->>'id',n) from jsonb_array_elements(current_record.content->'nodes') n));
   end if;
  elsif item->>'kind'='idea' then
   if jsonb_typeof(body->'versions') is distinct from 'array' or
     (current_record.id is not null and (body->>'originMapId' is distinct from current_record.content->>'originMapId'
       or body->>'originNodeId' is distinct from current_record.content->>'originNodeId')) then
    raise exception using errcode='PT403',message='Invalid wording';
   end if;
  elsif item->>'kind'='definition' then
   if body->>'authorId' is distinct from p_membership::text or body ? 'copiedFrom' then
    raise exception using errcode='PT403',message='Invalid author';
   end if;
  elsif item->>'kind'='comparison_thread' then
   if current_record.id is not null or jsonb_array_length(p_changes)<>1
    or body->>'createdBy' is distinct from p_membership::text or body->>'status' is distinct from 'active'
    or jsonb_typeof(body->'aMapId') is distinct from 'string' or jsonb_typeof(body->'bMapId') is distinct from 'string'
    or (body->>'aMapId') collate "C">=(body->>'bMapId') collate "C" then
    raise exception using errcode='PT403',message='Unavailable';
   end if;
  elsif item->>'kind'='discussion' and body->>'comparisonId' is not null then
   if body->>'authorId' is distinct from p_membership::text or coalesce(body->>'kind','context')='context'
    or coalesce(body->>'status','') not in ('active','withdrawn')
    or (current_record.id is null and body->>'status'<>'active')
    or coalesce(body#>>'{target,type}','') not in ('node','edge','entry','inference')
    or (current_record.id is not null and (
      body->>'kind'='counterpart_unlink'
      or current_record.content->>'comparisonId' is distinct from body->>'comparisonId'
      or current_record.content->>'kind' is distinct from body->>'kind'
      or current_record.content->'target' is distinct from body->'target'
      or current_record.content->'other' is distinct from body->'other')) then
    raise exception using errcode='PT403',message='Unavailable';
   end if;
  elsif item->>'kind'='discussion' then
   -- Only owner-pinned Philosophy references can appear outside pairs.
   -- A simultaneous share must invalidate the attachment form and vice
   -- versa. Require the same revision-checked map in both operations.
   if current_record.content->>'comparisonId' is not null or body->>'authorId' is distinct from p_membership::text
    or body->>'kind' is distinct from 'context'
    or body->>'action' is distinct from 'context' or jsonb_typeof(body->'definitionRefs') is distinct from 'array'
    or coalesce(body#>>'{target,type}','') not in ('node','edge') or body->>'comparisonId' is not null
    or body->>'other' is not null or body->>'layer' is not null
    or not exists(select from jsonb_array_elements(p_changes) m
       where m->>'kind'='map' and m->>'id'=body#>>'{target,mapId}')
    or exists(select from jsonb_array_elements(body->'definitionRefs') d
      where d->>'authorId' is distinct from p_membership::text) then
    raise exception using errcode='PT403',message='Invalid attachment';
   end if;
  elsif item->>'kind'='endorsement' then
   if body->>'participantId' is distinct from p_membership::text
     or jsonb_typeof(body->'entries') is distinct from 'array' or jsonb_array_length(body->'entries')=0
     or body->>'method' is distinct from 'authenticated'
     or (current_record.id is null and body->>'status' is distinct from 'active')
     or (current_record.id is not null and
       (coalesce(body->>'status','') not in ('withdrawn','superseded')
        or current_record.content->>'status'<>'active'
        or body-array['status','endedAt']<>current_record.content-array['status','endedAt'])) then
    raise exception using errcode='PT403',message='Invalid signature';
   end if;
  end if;
  next_revision:=coalesce(current_record.revision,0)+1;
  if current_record.id is null then
   -- Do not reuse an existing identity from the beta or another community.
   if exists(select from public.harmonious_records r where r.kind=item->>'kind' and r.id=item->>'id') then
    raise exception using errcode='PT403',message='Unavailable';
   end if;
   insert into public.harmonious_community_records(community_id,membership_id,kind,id,content,revision)
     values(p_community,p_membership,item->>'kind',item->>'id',body,next_revision)
     on conflict do nothing;
   if not found then raise exception using errcode='PT403',message='Unavailable'; end if;
  else
   update public.harmonious_community_records set content=body,revision=next_revision
     where community_id=p_community and membership_id=p_membership and kind=item->>'kind' and id=item->>'id';
  end if;
  result:=result||jsonb_build_object(record_key,next_revision);
 end loop;

 -- Check references against the resulting batch, independent of write order.
 -- Retain established copies when their source is no longer available, but
 -- never accept a new attribution to another space or a withdrawn source.
 if exists (
  with changed as materialized (
   select x->>'kind' kind,x->>'id' id,x->'value' v from jsonb_array_elements(p_changes) x
  ), nodes as materialized (
   select c.id,n,previous_nodes->c.id->(n->>'id') prior
   from changed c cross join lateral jsonb_array_elements(c.v->'nodes') n where c.kind='map'
  ), sources as (
   select n#>>'{copiedFrom,mapId}' map_id,n#>>'{copiedFrom,nodeId}' node_id,
     n#>>'{copiedFrom,ideaId}' idea_id,n#>'{copiedFrom,version}' version
   from nodes where n->>'copiedFrom' is not null and prior->'copiedFrom' is distinct from n->'copiedFrom'
   union all
   select c.v->>'sourceMapId',e->>'sourceNodeId',e->>'ideaId',e->'version'
   from changed c cross join lateral jsonb_array_elements(c.v->'entries') e
   where c.kind='endorsement' and c.v->>'status'='active'
  ), owned_refs as (
   select 'map' kind,v->>'originMapId' id from changed where kind='idea'
   union all select 'map',v#>>'{target,mapId}' from changed where kind='discussion' and v->>'comparisonId' is null
   union all select 'definition',d->>'definitionId'
     from changed cross join lateral jsonb_array_elements(v->'definitionRefs') d where kind='discussion'
   union all select 'map',e->>'targetMapId' from changed cross join lateral jsonb_array_elements(v->'entries') e
     where kind='endorsement' and e->>'targetMapId' is not null
  )
  select 1 from owned_refs a where not exists(
   select from public.harmonious_community_records r where r.community_id=p_community
    and r.kind=a.kind and r.id=a.id and r.membership_id=p_membership)
  union all
  select 1 from nodes a where n->>'ideaId' is not null and not exists(
   select from public.harmonious_community_records i where i.community_id=p_community
    and i.kind='idea' and i.id=n->>'ideaId' and (
     (i.membership_id=p_membership and i.content->>'originMapId'=a.id and i.content->>'originNodeId'=n->>'id')
     or (prior->>'ideaId'=i.id and prior->'ideaVersion'=n->'ideaVersion')
     or (n#>>'{copiedFrom,ideaId}'=i.id and n#>'{copiedFrom,version}'=n->'ideaVersion'
       and n#>>'{copiedFrom,mapId}'<>a.id and prior->'copiedFrom' is distinct from n->'copiedFrom')
    ))
  union all
  select 1 from sources s where not exists(
   select from public.harmonious_community_records r
   join public.harmonious_community_memberships m on m.community_id=r.community_id and m.id=r.membership_id
   where r.community_id=p_community and r.kind='map' and r.id=s.map_id and m.ended_at is null
    and (m.id=p_membership or (r.content->>'visibility'='shared' and not exists(
      select from public.harmonious_blocks b
      where (b.blocker_id=p_actor and b.blocked_id=m.account_id)
         or (b.blocker_id=m.account_id and b.blocked_id=p_actor))))
    and exists(select from jsonb_array_elements(r.content->'nodes') n
      where n->>'id'=s.node_id and n->>'ideaId'=s.idea_id and n->'ideaVersion'=s.version))
 ) then
  raise exception using errcode='PT403',message='Unavailable';
 end if;

 -- Only the owner of a private source can read or contribute on that side.
 -- A shared source never grants a third member access to a conversation.
 for item in select x from jsonb_array_elements(p_changes) x
    where x->>'kind'='comparison_thread' or (x->>'kind'='discussion' and x#>>'{value,comparisonId}' is not null)
 loop
  body:=item->'value';
  pair_id:=case when item->>'kind'='comparison_thread' then item->>'id' else body->>'comparisonId' end;
  select a.content,b.content,b.membership_id into own_map,peer_map,peer_id
   from public.harmonious_community_records t
    join public.harmonious_community_records a on a.community_id=t.community_id and a.kind='map'
      and a.id in (t.content->>'aMapId',t.content->>'bMapId') and a.membership_id=p_membership
    join public.harmonious_community_records b on b.community_id=t.community_id and b.kind='map'
      and b.id in (t.content->>'aMapId',t.content->>'bMapId') and b.membership_id<>p_membership
    join public.harmonious_community_memberships m on m.community_id=b.community_id and m.id=b.membership_id
   where t.community_id=p_community and t.kind='comparison_thread' and t.id=pair_id
    and t.content->>'status'='active' and t.membership_id in (p_membership,b.membership_id)
    and t.content->'participants'=jsonb_build_array(least(p_membership,b.membership_id),greatest(p_membership,b.membership_id))
    and a.content#>>'{questionnaire,status}' is distinct from 'draft'
    and b.content#>>'{questionnaire,status}' is distinct from 'draft' and b.content->>'visibility'='shared'
    and m.ended_at is null and not exists(
      select from public.harmonious_blocks k where
       (k.blocker_id=p_actor and k.blocked_id=m.account_id) or (k.blocker_id=m.account_id and k.blocked_id=p_actor));
  if not found then raise exception using errcode='PT403',message='Unavailable'; end if;
  if item->>'kind'='comparison_thread' then continue; end if;
  if body->>'kind'='interaction' and body#>>'{interaction,recipientId}' is distinct from peer_id::text then
   raise exception using errcode='PT403',message='Unavailable';
  end if;
  -- Standstill decisions may point back to an earlier version of the
  -- same record. The Worker validates the precise version chain.
  if body->>'kind'='standstill' and exists(
   select from (values (body#>>'{standstill,disputeId}'),(body#>>'{standstill,anchor,entryId}'),
    (body#>>'{standstill,previous,entryId}')) refs(entry_id)
   where entry_id is not null and not exists(
    select from public.harmonious_community_records d where d.community_id=p_community
     and d.kind='discussion' and d.id=entry_id and d.content->>'comparisonId'=pair_id
     and d.membership_id in (p_membership,peer_id))) then
   raise exception using errcode='PT403',message='Unavailable';
  end if;
  -- A saved counterpart can outlive a source node. Check the receipt
  -- against the original link, even if the node has since been removed.
  if body->>'kind'='counterpart_unlink' then
   if jsonb_typeof(body->'unlinkedRecordIds') is distinct from 'array'
     or jsonb_array_length(body->'unlinkedRecordIds')=0
     or exists(select from jsonb_array_elements_text(body->'unlinkedRecordIds') link_id where not exists(
       select from public.harmonious_community_records d where d.community_id=p_community
        and d.kind='discussion' and d.id=link_id and d.content->>'comparisonId'=pair_id
        and d.membership_id in (p_membership,peer_id) and d.content->>'status'='active'
        and d.content->>'kind'='correspondence'
        and ((d.content->'target'=body->'target' and d.content->'other'=body->'other')
          or (d.content->'target'=body->'other' and d.content->'other'=body->'target')))) then
    raise exception using errcode='PT403',message='Unavailable';
   end if;
  -- A withdrawal may refer to a node or parent that no longer exists.
  -- Its immutable target and original pair are still enforced above.
  elsif body->>'status'='active' then
   for ref in select v from (values
     (body->'target'),(body->'other'),(body#>'{interaction,reference,target}'),
     (case when body#>>'{interaction,replyTo,entryId}' is not null then
       jsonb_build_object('type','entry','entryId',body#>>'{interaction,replyTo,entryId}') end)
    ) links(v) where v is not null and v<>'null'::jsonb
   loop
    if ref->>'type' in ('entry','inference') then
     if ref->>'entryId'=item->>'id' or not exists(
      select from public.harmonious_community_records d where d.community_id=p_community
       and d.kind='discussion' and d.id=ref->>'entryId' and d.content->>'comparisonId'=pair_id
       and d.membership_id in (p_membership,peer_id)) then
      raise exception using errcode='PT403',message='Unavailable';
     end if;
    else
     source_map:=case ref->>'mapId' when own_map->>'id' then own_map when peer_map->>'id' then peer_map end;
     if source_map is null or not (
       (ref->>'type'='node' and exists(select from jsonb_array_elements(source_map->'nodes') n
         where n->>'id'=ref->>'nodeId'))
       or (ref->>'type'='edge' and (
        exists(select from jsonb_array_elements(source_map->'relations') e where e->>'id'=ref->>'edgeId')
        or exists(select from jsonb_array_elements(source_map->'nodes') n
          where n->>'parent' is not null and 'structure:'||(n->>'id')=ref->>'edgeId')))) then
      raise exception using errcode='PT403',message='Unavailable';
     end if;
    end if;
   end loop;
  end if;
  if item ? 'event' then
   if own_map->>'visibility' is distinct from 'shared' or item#>>'{event,recipientId}' is distinct from peer_id::text then
    raise exception using errcode='PT403',message='Unavailable';
   end if;
   next_revision:=(item->>'expectedRevision')::bigint+1;
   perform public.harmonious_community_notify(p_community,p_membership,item,next_revision);
  end if;
 end loop;
 update public.harmonious_communities set revision=revision+1 where id=p_community;
 return jsonb_build_object('revision',public.harmonious_community_version(p_actor,p_community),'revisions',result);
end $$;
