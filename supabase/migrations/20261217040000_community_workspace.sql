-- Phase 5C. Rich workspace records are separate from beta data and the
-- earlier limited map proof. Every owner is one admission to one community.
create table public.harmonious_community_records (
 community_id uuid not null,
 membership_id uuid not null,
 foreign key (community_id,membership_id)
   references public.harmonious_community_memberships(community_id,id) on delete cascade,
 kind text not null check (kind in ('map','idea','definition','endorsement','discussion')),
 id text not null check (length(id) between 1 and 200),
 revision bigint not null check (revision>0),
 content jsonb not null check (jsonb_typeof(content)='object' and content ? 'id'
   and jsonb_typeof(content->'id')='string' and content->>'id'=id),
 primary key (community_id,kind,id),
 unique (kind,id)
);
create index harmonious_community_author on public.harmonious_community_records(community_id,membership_id,kind);
create index harmonious_community_publications on public.harmonious_community_records(community_id,id)
 where kind='map' and content->>'visibility'='shared';
create index harmonious_community_signatures on public.harmonious_community_records(community_id,(content->>'sourceMapId'))
 where kind='endorsement';
create index harmonious_community_contexts on public.harmonious_community_records(community_id,(content#>>'{target,mapId}'))
 where kind='discussion';
alter table public.harmonious_community_records enable row level security;
revoke all on public.harmonious_community_records from public,anon,authenticated,service_role;
grant select,insert,update(content,revision) on public.harmonious_community_records to service_role;

-- The Worker compares this opaque safe integer across pages and presents it
-- at commit. Include active admissions, blocks in both directions and profile
-- changes, without invalidating a read for an unrelated beta or community save.
create function public.harmonious_community_version(p_actor uuid,p_community uuid)
returns bigint language sql stable security invoker set search_path='' as $$
 select 1+('x'||left(encode(sha256(convert_to(jsonb_build_array(c.revision,(
   select jsonb_agg(jsonb_build_array(m.id,m.permission_revision,r.revision) order by m.id)
   from public.harmonious_community_memberships m
   left join public.harmonious_records r on r.kind='profile' and r.id=m.account_id::text
   where m.community_id=c.id and m.ended_at is null and not exists(
     select from public.harmonious_blocks b
     where (b.blocker_id=p_actor and b.blocked_id=m.account_id)
        or (b.blocker_id=m.account_id and b.blocked_id=p_actor))
 ))::text,'UTF8')),'hex'),13))::bit(52)::bigint
 from public.harmonious_communities c where c.id=p_community
$$;

-- A co-sign can refer to a private target. Supply just enough information
-- for the Worker to check its health and hide its placement in the response.
create function public.harmonious_community_signer_state(
 p_community uuid,p_signer uuid,p_entry jsonb,p_idea jsonb
) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'target',(
   select jsonb_build_object('id',n->'id','ideaId',n->'ideaId','ideaVersion',n->'ideaVersion')
    from public.harmonious_community_records r cross join lateral jsonb_array_elements(r.content->'nodes') n
    where r.community_id=p_community and r.membership_id=p_signer and r.kind='map'
      and r.id=p_entry->>'targetMapId' and n->>'id'=p_entry->>'targetNodeId' limit 1
  ),
  'latest',case when jsonb_array_length(p_idea->'versions')>(p_entry->>'version')::integer then (
    select max(v) from (
     select jsonb_array_length(p_idea->'versions') v
      where exists(select from public.harmonious_community_records r where r.community_id=p_community
        and r.kind='idea' and r.id=p_entry->>'ideaId' and r.membership_id=p_signer)
     union all
     select (n->>'ideaVersion')::integer
      from public.harmonious_community_records r cross join lateral jsonb_array_elements(r.content->'nodes') n
      where r.community_id=p_community and r.membership_id=p_signer and r.kind='map'
        and n->>'ideaId'=p_entry->>'ideaId'
     union all
     select (e->>'version')::integer
      from public.harmonious_community_records r cross join lateral jsonb_array_elements(r.content->'entries') e
      where r.community_id=p_community and r.membership_id=p_signer and r.kind='endorsement'
        and e->>'ideaId'=p_entry->>'ideaId'
    ) versions
  ) end
 )
$$;

create function public.harmonious_community_workspace(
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
   where d.membership_id=p_membership or d.content->>'status'='active'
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

-- The Worker validates the complete graph, pinned versions and attribution.
-- Recheck the exact source snapshot, authority, ownership, private creation
-- and reference boundaries in the same transaction as the entire batch.
create function public.harmonious_community_save(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,
 p_revision bigint,p_changes jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 item jsonb;
 body jsonb;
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
   if body->>'ownerId' is distinct from p_membership::text or body ?| array['unavailable','deletedAt','questionnaire']
     or jsonb_typeof(body->'nodes') is distinct from 'array'
     or coalesce(body->>'visibility','') not in ('private','shared') then
    raise exception using errcode='PT403',message='Invalid map';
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

revoke all on function public.harmonious_community_version(uuid,uuid),
 public.harmonious_community_signer_state(uuid,uuid,jsonb,jsonb),
 public.harmonious_community_workspace(uuid,uuid,uuid,bigint,jsonb,jsonb,integer),
 public.harmonious_community_save(uuid,uuid,uuid,bigint,bigint,jsonb)
 from public,anon,authenticated;
grant execute on function public.harmonious_community_version(uuid,uuid),
 public.harmonious_community_signer_state(uuid,uuid,jsonb,jsonb),
 public.harmonious_community_workspace(uuid,uuid,uuid,bigint,jsonb,jsonb,integer),
 public.harmonious_community_save(uuid,uuid,uuid,bigint,bigint,jsonb)
 to service_role;
