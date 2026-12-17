-- Phase 5D. A missing row means the pilot is off at revision zero.
-- No existing community, membership, map or answer is changed on upgrade.
create table public.harmonious_community_questionnaires (
 community_id uuid primary key references public.harmonious_communities(id) on delete cascade,
 version text not null check (version='us-pilot-v1'),
 enabled boolean not null,
 revision bigint not null check (revision>0),
 last_request bytea not null check (octet_length(last_request)=32)
);
alter table public.harmonious_community_questionnaires enable row level security;
revoke all on public.harmonious_community_questionnaires from public,anon,authenticated,service_role;
grant select,insert,update(version,enabled,revision,last_request)
 on public.harmonious_community_questionnaires to service_role;

-- The existing paged read checks the viewer's admission and filters all
-- records. Include the setting in that same database snapshot. Only the
-- availability, version and revision are visible even to organizers.
alter function public.harmonious_community_workspace(uuid,uuid,uuid,bigint,jsonb,jsonb,integer)
 rename to harmonious_community_workspace_base;

create function public.harmonious_community_workspace(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,
 p_changes jsonb default '[]',p_after jsonb default null,p_limit integer default 1000
) returns jsonb language sql stable security invoker set search_path='' as $$
 select public.harmonious_community_workspace_base(
   p_actor,p_community,p_membership,p_permission_revision,p_changes,p_after,p_limit
 ) || jsonb_build_object('questionnaireSetting',coalesce((
   select jsonb_build_object('version',q.version,'enabled',q.enabled,'revision',q.revision)
   from public.harmonious_community_questionnaires q where q.community_id=p_community
 ),'{"version":"us-pilot-v1","enabled":false,"revision":0}'::jsonb))
$$;

create function public.harmonious_community_questionnaire(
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
 if p_version is distinct from 'us-pilot-v1' or p_enabled is null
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

revoke all on function public.harmonious_community_workspace(uuid,uuid,uuid,bigint,jsonb,jsonb,integer),
 public.harmonious_community_questionnaire(uuid,uuid,uuid,bigint,text,boolean,bigint)
 from public,anon,authenticated;
grant execute on function public.harmonious_community_workspace(uuid,uuid,uuid,bigint,jsonb,jsonb,integer),
 public.harmonious_community_questionnaire(uuid,uuid,uuid,bigint,text,boolean,bigint)
 to service_role;

-- Replace the 5C save in place, retaining its ownership checks, reference
-- checks and grants. Only the map branch now admits questionnaires. The
-- Worker validates the questionnaire items, scores and full map graph.
create or replace function public.harmonious_community_save(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,
 p_revision bigint,p_changes jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 item jsonb;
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
  if jsonb_typeof(item) is distinct from 'object' or item-array['kind','id','expectedRevision','value']<>'{}'
    or coalesce(item->>'kind','') not in ('map','idea','definition','endorsement','discussion')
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
  elsif item->>'kind'='discussion' then
   -- Only owner-pinned Philosophy references. No messaging or threads.
   -- A simultaneous share must invalidate the attachment form and vice
   -- versa. Require the same revision-checked map in both operations.
   if body->>'authorId' is distinct from p_membership::text or body->>'kind' is distinct from 'context'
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
   union all select 'map',v#>>'{target,mapId}' from changed where kind='discussion'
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
 update public.harmonious_communities set revision=revision+1 where id=p_community;
 return jsonb_build_object('revision',public.harmonious_community_version(p_actor,p_community),'revisions',result);
end $$;
