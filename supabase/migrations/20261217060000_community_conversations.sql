-- Phase 5E. Keep a pair's conversation distinct from public map context.
-- A comparison_thread always belongs to this exact unordered pair of maps.
-- Those maps belong to two particular admissions. A later group discussion
-- needs its own identity and must never widen this audience.
alter table public.harmonious_community_records
 drop constraint harmonious_community_records_kind_check,
 add constraint harmonious_community_records_kind_check
  check (kind in ('map','idea','definition','endorsement','discussion','comparison_thread'));
create unique index harmonious_community_pair on public.harmonious_community_records(
 community_id,least(content->>'aMapId',content->>'bMapId'),greatest(content->>'aMapId',content->>'bMapId')
) where kind='comparison_thread';
create index harmonious_community_messages on public.harmonious_community_records(
 community_id,(content->>'comparisonId'),id
) where kind='discussion' and content->>'comparisonId' is not null;

-- Reuse the paged workspace and 5D settings wrapper. Filter pairs before
-- counting or paging, including when the viewer owns a private source.
create or replace function public.harmonious_community_workspace_base(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,
 p_changes jsonb default '[]',p_after jsonb default null,p_limit integer default 1000
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 label text;
 result jsonb;
begin
 select c.name into label from public.harmonious_communities c
 join public.harmonious_community_memberships m on m.community_id=c.id
 where c.id=p_community and c.status='active' and m.account_id=p_actor and m.id=p_membership
   and m.ended_at is null and m.permission_revision=p_permission_revision
   and exists(select from public.harmonious_community_memberships o
     where o.community_id=c.id and o.role='owner' and o.ended_at is null);
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>500
   or p_limit is null or p_limit not between 1 and 1000
   or p_after is not null and (jsonb_typeof(p_after->'kind') is distinct from 'string'
     or jsonb_typeof(p_after->'id') is distinct from 'string') then
  raise exception using errcode='PT400',message='Invalid workspace request';
 end if;

 with eligible as materialized (
  select m.id,m.account_id from public.harmonious_community_memberships m
   where m.community_id=p_community and m.ended_at is null and not exists(
    select from public.harmonious_blocks b
    where (b.blocker_id=p_actor and b.blocked_id=m.account_id)
       or (b.blocker_id=m.account_id and b.blocked_id=p_actor))
 ), mine as materialized (
  select * from public.harmonious_community_records where community_id=p_community and membership_id=p_membership
 ), maps as materialized (
  select * from mine where kind='map'
  union all
  select r.* from public.harmonious_community_records r join eligible m on m.id=r.membership_id
   where r.community_id=p_community and r.kind='map' and r.membership_id<>p_membership
     and r.content->>'visibility'='shared'
 ), pairs as materialized (
  select t.* from public.harmonious_community_records t
   join maps a on a.id=t.content->>'aMapId'
   join maps b on b.id=t.content->>'bMapId'
   where t.community_id=p_community and t.kind='comparison_thread'
    and t.content->>'status'='active' and t.membership_id in (a.membership_id,b.membership_id)
    and a.membership_id<>b.membership_id and p_membership in (a.membership_id,b.membership_id)
    and t.content->'participants'=jsonb_build_array(least(a.membership_id,b.membership_id),greatest(a.membership_id,b.membership_id))
    and a.content#>>'{questionnaire,status}' is distinct from 'draft'
    and b.content#>>'{questionnaire,status}' is distinct from 'draft'
 ), signs as materialized (
  select s.* from maps a
   join public.harmonious_community_records s on s.community_id=p_community and s.kind='endorsement'
     and s.content->>'sourceMapId'=a.id
   join eligible m on m.id=s.membership_id
   where s.membership_id=p_membership or a.content->>'visibility'='shared'
 ), nodes as materialized (
  select n from maps cross join lateral jsonb_array_elements(content->'nodes') n
 ), entries as materialized (
  select s.id,s.membership_id,e from signs s cross join lateral jsonb_array_elements(s.content->'entries') e
 ), ideas as materialized (
  -- Retained linked nodes need their precise pinned version even if the
  -- original map is withdrawn. The Worker redacts inaccessible provenance
  -- and every unseen version before projecting any workspace to the client.
  select * from mine where kind='idea'
  union all
  select * from public.harmonious_community_records where community_id=p_community and kind='idea'
   and membership_id<>p_membership and id=any(array(
    select n->>'ideaId' from nodes where n ? 'ideaId'
    union select n#>>'{copiedFrom,ideaId}' from nodes join maps a on a.id=n#>>'{copiedFrom,mapId}'
    union select e->>'ideaId' from entries
   ))
 ), people as (
  select p_membership id
  union select membership_id from maps
  union select membership_id from signs
 ), profiles as (
  select 'profile'::text kind,m.id::text id,m.id membership_id,coalesce(r.revision,1) revision,
    jsonb_build_object('id',m.id,'name',coalesce(r.content->>'name','Member')) content
   from people join eligible m on m.id=people.id
    left join public.harmonious_records r on r.kind='profile' and r.id=m.account_id::text
 ), selected as (
  select kind,id,membership_id,revision,content from maps
  union all select kind,id,membership_id,revision,content from signs
  union all select kind,id,membership_id,revision,content from ideas
  union all select kind,id,membership_id,revision,content from mine where kind='definition'
  union all
  select d.kind,d.id,d.membership_id,d.revision,d.content from maps a
   join public.harmonious_community_records d on d.community_id=p_community and d.kind='discussion'
     and d.membership_id=a.membership_id and d.content#>>'{target,mapId}'=a.id
   where d.content->>'kind'='context' and d.content->>'comparisonId' is null
     and (d.membership_id=p_membership or d.content->>'status'='active')
  union all select kind,id,membership_id,revision,content from pairs
  union all
  select d.kind,d.id,d.membership_id,d.revision,d.content from pairs t
   join public.harmonious_community_records d on d.community_id=p_community and d.kind='discussion'
     and d.content->>'comparisonId'=t.id
   where d.content->>'kind'<>'context' and t.content->'participants' ? d.membership_id::text
     and d.content->>'authorId'=d.membership_id::text
  union all select * from profiles
 ), batch as materialized (
  select * from selected where p_after is null or (kind,id)>(p_after->>'kind',p_after->>'id')
    order by kind,id limit p_limit+1
 ), page as materialized (
  select * from batch order by kind,id limit p_limit
 )
 select jsonb_build_object(
   'communityId',p_community,'membershipId',p_membership,'permissionRevision',p_permission_revision,
   'name',label,'revision',public.harmonious_community_version(p_actor,p_community),
   'records',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'id',id,'ownerId',membership_id,
     'revision',revision,'value',content) order by kind,id) from page),'[]'::jsonb),
   'next',case when (select count(*) from batch)>p_limit then
     (select jsonb_build_object('kind',kind,'id',id) from page order by kind desc,id desc limit 1) end
  ) || case when p_after is not null then '{}'::jsonb else jsonb_build_object(
   'conflicts',coalesce((select jsonb_agg(jsonb_build_object('kind',r.kind,'id',r.id))
     from jsonb_array_elements(p_changes) change join public.harmonious_community_records r
       on r.community_id=p_community and r.kind=change->>'kind' and r.id=change->>'id'
       and r.membership_id<>p_membership),'[]'::jsonb),
   'signerState',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'sourceNodeId',s.e->'sourceNodeId',
      'state',public.harmonious_community_signer_state(p_community,s.membership_id,s.e,i.content)))
     from entries s join ideas i on i.id=s.e->>'ideaId' where s.membership_id<>p_membership
       and (s.e->>'targetMapId' is not null or jsonb_array_length(i.content->'versions')>(s.e->>'version')::integer)),
     '[]'::jsonb)
  ) end into result;
 return result;
end $$;

-- Preserve the 5D save contract, ownership checks and lock order.
-- The Worker checks the full versioned graph and classifies notifications.
-- Resolve pair access and links again on the resulting records, so adding
-- a referenced node, answering and queuing an alert succeed or fail together.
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
    if questionnaire is null or questionnaire->>'version' is distinct from 'us-pilot-v1'
      or coalesce(questionnaire->>'status','') not in ('draft','submitted')
      or body->>'mapType' is distinct from 'personal' then
     raise exception using errcode='PT403',message='Invalid questionnaire';
    end if;
    if prior_questionnaire is null then
     if not exists(select from public.harmonious_community_questionnaires q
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

-- Activity is addressed to an admission, not an account. Never persist
-- message text, quoted sources or map names in the inbox.
create table public.harmonious_community_events (
 id bigint generated always as identity primary key,
 community_id uuid not null,
 recipient_id uuid not null,
 author_id uuid not null check (author_id<>recipient_id),
 comparison_id text not null,
 record_id text not null,
 revision bigint not null check (revision>0),
 event_type text not null check (length(event_type) between 1 and 48),
 event_no bigint not null check (event_no>0),
 created_at timestamptz not null default clock_timestamp(),
 suppressed boolean not null default false,
 read_at timestamptz,
 unique(community_id,recipient_id,event_no),
 unique(community_id,record_id,revision),
 foreign key(community_id,recipient_id) references public.harmonious_community_memberships(community_id,id) on delete cascade,
 foreign key(community_id,author_id) references public.harmonious_community_memberships(community_id,id) on delete cascade
);
create index harmonious_community_event_author on public.harmonious_community_events(community_id,author_id);
create table public.harmonious_community_mutes (
 community_id uuid not null,
 recipient_id uuid not null,
 comparison_id text not null,
 primary key(community_id,recipient_id,comparison_id),
 foreign key(community_id,recipient_id) references public.harmonious_community_memberships(community_id,id) on delete cascade
);
alter table public.harmonious_community_events enable row level security;
alter table public.harmonious_community_mutes enable row level security;
revoke all on public.harmonious_community_events,public.harmonious_community_mutes from public,anon,authenticated,service_role;
revoke all on sequence public.harmonious_community_events_id_seq from public,anon,authenticated,service_role;
grant select,insert,update(read_at,suppressed) on public.harmonious_community_events to service_role;
grant select,insert,delete on public.harmonious_community_mutes to service_role;
grant usage,select on sequence public.harmonious_community_events_id_seq to service_role;

-- Use the same block transaction and generation lock as the beta inbox.
-- After an unblock old events may reappear in All, never as new alerts.
create function public.harmonious_community_block_alerts() returns trigger
 language plpgsql security invoker set search_path='' as $$
begin
 update public.harmonious_community_events e set suppressed=true
 from public.harmonious_community_memberships a
 join public.harmonious_community_memberships b on b.community_id=a.community_id
 where e.community_id=a.community_id and e.author_id=a.id and e.recipient_id=b.id
   and not e.suppressed and (a.account_id,b.account_id) in
    ((new.blocker_id,new.blocked_id),(new.blocked_id,new.blocker_id));
 return new;
end $$;
revoke all on function public.harmonious_community_block_alerts() from public,anon,authenticated;
grant execute on function public.harmonious_community_block_alerts() to service_role;
create trigger harmonious_community_block_alerts after insert on public.harmonious_blocks
 for each row execute function public.harmonious_community_block_alerts();

-- Called inside the locked community save, after writing a discussion row.
-- Both map owners must still be active and mutually visible. A later share
-- never creates notifications retroactively for private contributions.
create function public.harmonious_community_notify(
 p_community uuid,p_membership uuid,p_item jsonb,p_revision bigint
) returns void language plpgsql security invoker set search_path='' as $$
declare
 recipient uuid;
 thread text:=p_item#>>'{value,comparisonId}';
begin
 select other.id into recipient
 from public.harmonious_community_records d
 join public.harmonious_community_records t on t.community_id=d.community_id and t.kind='comparison_thread' and t.id=thread
 join public.harmonious_community_memberships me on me.community_id=d.community_id and me.id=p_membership
 join public.harmonious_community_memberships other on other.community_id=d.community_id and other.id<>me.id
   and other.id::text=p_item#>>'{event,recipientId}'
 where d.community_id=p_community and d.kind='discussion' and d.id=p_item->>'id'
   and d.membership_id=me.id and d.revision=p_revision and d.content=p_item->'value'
   and me.ended_at is null and other.ended_at is null
   and t.content->'participants' @> jsonb_build_array(me.id,other.id)
   and not exists(select from public.harmonious_blocks b
     where (b.blocker_id=me.account_id and b.blocked_id=other.account_id)
        or (b.blocker_id=other.account_id and b.blocked_id=me.account_id))
   and 2=(select count(distinct m.membership_id) from public.harmonious_community_records m
     where m.community_id=p_community and m.kind='map' and m.membership_id in (me.id,other.id)
       and m.id in (t.content->>'aMapId',t.content->>'bMapId') and m.content->>'visibility'='shared');
 if recipient is null then raise exception using errcode='PT403',message='Unavailable'; end if;

 -- Only expose consecutive numbers within one inbox. Installation-wide
 -- sequence gaps would disclose activity in other people's conversations.
 insert into public.harmonious_community_events
  (community_id,recipient_id,author_id,comparison_id,record_id,revision,event_type,event_no,suppressed)
 values (p_community,recipient,p_membership,thread,p_item->>'id',p_revision,p_item#>>'{event,eventType}',
   coalesce((select max(event_no)+1 from public.harmonious_community_events
     where community_id=p_community and recipient_id=recipient),
     1+('x'||left(encode(sha256(convert_to(recipient::text,'UTF8')),'hex'),15))::bit(60)::bigint),
   exists(select from public.harmonious_community_mutes where community_id=p_community
     and recipient_id=recipient and comparison_id=thread));
end $$;

create function public.harmonious_community_activity(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,p_command text,p_input jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 result jsonb;
 ids text[];
 thread text;
begin
 if p_command not in ('snapshot','read','mute') or p_command is null or jsonb_typeof(p_input) is distinct from 'object'
   then raise exception using errcode='PT400',message='Invalid action'; end if;
 if p_command<>'snapshot' then
   perform 1 from public.harmonious_communities where id=p_community for update;
   perform 1 from public.harmonious_generation where id for share;
 end if;
 -- Recheck admission, both maps and both directions of a block in the same
 -- statement as the recipient-specific metadata and its workspace version.
 with viewer as (
   select m.id from public.harmonious_community_memberships m
   join public.harmonious_communities c on c.id=m.community_id and c.status='active'
   where c.id=p_community and m.id=p_membership and m.account_id=p_actor and m.ended_at is null
    and m.permission_revision=p_permission_revision
    and exists(select from public.harmonious_community_memberships o
      where o.community_id=c.id and o.role='owner' and o.ended_at is null)
 ), relevant as (
   select comparison_id id from public.harmonious_community_events where community_id=p_community and recipient_id=p_membership
   union select comparison_id from public.harmonious_community_mutes where community_id=p_community and recipient_id=p_membership
   union select p_input->>'comparisonId' where p_command='mute'
 ), pairs as materialized (
   select t.id from relevant r
    join public.harmonious_community_records t on t.community_id=p_community and t.kind='comparison_thread' and t.id=r.id
    join public.harmonious_community_records a on a.community_id=p_community and a.kind='map' and a.id=t.content->>'aMapId'
    join public.harmonious_community_records b on b.community_id=p_community and b.kind='map' and b.id=t.content->>'bMapId'
    join public.harmonious_community_memberships partner on partner.community_id=p_community and partner.ended_at is null
      and partner.id=case when a.membership_id=p_membership then b.membership_id else a.membership_id end
   where p_membership in (a.membership_id,b.membership_id) and partner.id<>p_membership
     and a.content->>'visibility'='shared' and b.content->>'visibility'='shared'
     and t.content->'participants' @> jsonb_build_array(p_membership,partner.id)
     and not exists(select from public.harmonious_blocks z
      where (z.blocker_id=p_actor and z.blocked_id=partner.account_id)
         or (z.blocker_id=partner.account_id and z.blocked_id=p_actor))
 )
 select jsonb_build_object('revision',public.harmonious_community_version(p_actor,p_community),
  'events',coalesce((select jsonb_agg(jsonb_build_object(
    'id',e.event_no::text,'eventType',e.event_type,'recordKind','discussion','recordId',e.record_id,
    'comparisonId',e.comparison_id,'authorId',e.author_id,'recipientId',e.recipient_id,
    'createdAt',e.created_at,'read',e.read_at is not null,'suppressed',e.suppressed))
   from public.harmonious_community_events e join pairs t on t.id=e.comparison_id
   where e.community_id=p_community and e.recipient_id=p_membership
     and (p_command='snapshot' or p_command='read' and p_input->'ids' ? e.event_no::text)),'[]'::jsonb),
  'mutes',coalesce((select jsonb_agg(m.comparison_id) from public.harmonious_community_mutes m join pairs t on t.id=m.comparison_id
   where m.community_id=p_community and m.recipient_id=p_membership),'[]'::jsonb),
  'eligible',exists(select from pairs where id=p_input->>'comparisonId')) into result from viewer;
 if result is null then raise exception using errcode='PT404',message='Unavailable'; end if;
 if p_command='snapshot' then return result-'eligible'; end if;
 if result->'revision' is distinct from p_input->'generation' then
   raise exception using errcode='PT409',message='snapshot_changed';
 end if;
 if p_command='read' then
   if jsonb_typeof(p_input->'read') is distinct from 'boolean' or jsonb_typeof(p_input->'ids') is distinct from 'array'
      or jsonb_array_length(p_input->'ids') not between 1 and 200
      or jsonb_array_length(result->'events')<>jsonb_array_length(p_input->'ids')
    then raise exception using errcode='PT404',message='Unavailable'; end if;
   select array_agg(e->>'id') into ids from jsonb_array_elements(result->'events') e;
   update public.harmonious_community_events set read_at=case when (p_input->>'read')::boolean then coalesce(read_at,now()) end,
     suppressed=case when (p_input->>'read')::boolean then suppressed else false end
    where community_id=p_community and recipient_id=p_membership and event_no=any(ids::bigint[]);
 else
   if result->'eligible' is distinct from 'true'::jsonb or jsonb_typeof(p_input->'muted') is distinct from 'boolean'
     then raise exception using errcode='PT404',message='Unavailable'; end if;
   thread:=p_input->>'comparisonId';
   if (p_input->>'muted')::boolean then
     insert into public.harmonious_community_mutes values (p_community,p_membership,thread) on conflict do nothing;
   else
     delete from public.harmonious_community_mutes where community_id=p_community and recipient_id=p_membership and comparison_id=thread;
   end if;
 end if;
 return jsonb_build_object('updated',true);
end $$;
revoke all on function public.harmonious_community_notify(uuid,uuid,jsonb,bigint),
 public.harmonious_community_activity(uuid,uuid,uuid,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_community_notify(uuid,uuid,jsonb,bigint),
 public.harmonious_community_activity(uuid,uuid,uuid,bigint,text,jsonb) to service_role;
