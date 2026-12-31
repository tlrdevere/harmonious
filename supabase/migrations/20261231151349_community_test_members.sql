-- Reserved pilot spaces have one real owner and non-login fictional members.
-- No accounts are enrolled here. The separate provisioning step requires a
-- verified operator. The existing owner index prevents a second active owner.
-- For every other space account_id remains mandatory, with its auth FK intact.
set local lock_timeout = '3s';
alter table public.harmonious_community_memberships
 add column fictional_name text,
 alter column account_id drop not null,
 add constraint harmonious_membership_identity check (
   case when community_id in (
     'd914230d-e189-47f1-b903-5c85cbaaf46e'::uuid,
     '9fd035bd-b575-4342-ab23-b8d8e60a69be'::uuid
   ) then
     (role='owner' and account_id is not null and fictional_name is null)
     or (role='member' and account_id is null and fictional_name is not null
         and length(btrim(fictional_name)) between 1 and 100)
   else account_id is not null and fictional_name is null end
 );

-- Preserve the 5E visibility rules and permissions. Resolve a fictional
-- display name only inside its authorized workspace. Never register a
-- personal profile or treat a membership ID as a sign-in identity.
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
  select m.id,m.account_id,m.fictional_name from public.harmonious_community_memberships m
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
    jsonb_build_object('id',m.id,'name',coalesce(r.content->>'name',m.fictional_name,'Member')) content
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
