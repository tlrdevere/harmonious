-- Phase 5A. Keep every beta reader and writer (including old Workers)
-- in its original namespace. No membership, grant or map is copied.
create table public.harmonious_communities (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(btrim(name)) between 1 and 100),
 status text not null default 'active' check (status in ('active','archived')),
 revision bigint not null default 1 check (revision>0)
);

-- A new admission gets a new ID. Ending access does not transfer the
-- previous membership's maps to a future admission of the same account.
create table public.harmonious_community_memberships (
 id uuid primary key default gen_random_uuid(),
 community_id uuid not null references public.harmonious_communities(id) on delete cascade,
 account_id uuid not null references auth.users(id) on delete cascade,
 role text not null default 'member' check (role in ('owner','facilitator','member')),
 permission_revision bigint not null default 1 check (permission_revision>0),
 started_at timestamptz not null default now(),
 ended_at timestamptz,
 unique (community_id,id)
);
create unique index harmonious_current_membership
 on public.harmonious_community_memberships(account_id,community_id) where ended_at is null;
create unique index harmonious_current_community_owner
 on public.harmonious_community_memberships(community_id) where role='owner' and ended_at is null;
create index harmonious_membership_account on public.harmonious_community_memberships(account_id);

create table public.harmonious_community_maps (
 id uuid primary key default gen_random_uuid(),
 community_id uuid not null,
 membership_id uuid not null,
 foreign key (community_id,membership_id)
  references public.harmonious_community_memberships(community_id,id) on delete cascade,
 visibility text not null default 'private' check (visibility in ('private','shared')),
 revision bigint not null default 1 check (revision>0),
 content jsonb not null check (jsonb_typeof(content)='object'
   and content ?& array['name','nodes'] and content - array['name','nodes']='{}'
   and jsonb_typeof(content->'name')='string' and jsonb_typeof(content->'nodes')='array'),
 create_key uuid not null default gen_random_uuid(),
 unique(membership_id,create_key)
);
create index harmonious_community_owned on public.harmonious_community_maps(community_id,membership_id,id);
create index harmonious_community_shared on public.harmonious_community_maps(community_id,id)
 where visibility='shared';

alter table public.harmonious_communities enable row level security;
alter table public.harmonious_community_memberships enable row level security;
alter table public.harmonious_community_maps enable row level security;
revoke all on public.harmonious_communities,public.harmonious_community_memberships,
 public.harmonious_community_maps from public,anon,authenticated,service_role;
-- The service needs one UPDATE column to lock an admission FOR SHARE.
-- It cannot enroll people, promote them or change a map's owner.
grant select,update(revision) on public.harmonious_communities to service_role;
grant select,update(permission_revision) on public.harmonious_community_memberships to service_role;
grant select,insert,update(content,visibility,revision) on public.harmonious_community_maps to service_role;

-- Each page has its own authorized snapshot. The cursor must still identify
-- an accessible map in this space, for this exact period of membership.
create function public.harmonious_community_maps(
 p_actor uuid,p_community uuid,p_after uuid,p_membership uuid,p_permission_revision bigint
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 member public.harmonious_community_memberships;
 result jsonb;
begin
 select m.* into member from public.harmonious_community_memberships m
 join public.harmonious_communities c on c.id=m.community_id
 where m.account_id=p_actor and m.community_id=p_community and m.ended_at is null
   and c.status='active' and exists(select from public.harmonious_community_memberships o
     where o.community_id=c.id and o.role='owner' and o.ended_at is null);
 if not found or (p_after is not null and (member.id is distinct from p_membership
   or member.permission_revision is distinct from p_permission_revision)) then
  raise exception using errcode='PT404',message='Unavailable';
 end if;

 with eligible as not materialized (
  select a.id,a.membership_id=member.id as owned,a.revision,a.visibility,a.content
  from public.harmonious_community_maps a
  join public.harmonious_community_memberships author
   on (author.community_id,author.id)=(a.community_id,a.membership_id)
  where a.community_id=p_community and author.ended_at is null
   and (a.membership_id=member.id or (a.visibility='shared' and not exists (
     select from public.harmonious_blocks b
     where (b.blocker_id=p_actor and b.blocked_id=author.account_id)
        or (b.blocker_id=author.account_id and b.blocked_id=p_actor))))
 ), batch as (
  select * from eligible where p_after is null or id>p_after order by id limit 26
 ), page as (
  select * from batch order by id limit 25
 )
 select jsonb_build_object(
  'communityId',p_community,'membershipId',member.id,'permissionRevision',member.permission_revision,
  'maps',coalesce((select jsonb_agg(jsonb_build_object(
    'id',id,'owned',owned,'revision',revision,'visibility',visibility,
    'name',content->'name','nodes',content->'nodes') order by id) from page),'[]'::jsonb),
  'next',case when (select count(*) from batch)>25 then (select id from page order by id desc limit 1) end
 ) into result where p_after is null or exists(select from eligible where id=p_after);
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 return result;
end $$;

-- Narrow map commands only. The creation key is scoped to an admission.
-- Existing records require an exact revision. A failure aborts the batch.
create function public.harmonious_community_commit(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,p_changes jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 change jsonb;
 action text;
 saved public.harmonious_community_maps;
 entry jsonb;
 nodes jsonb;
 node_id uuid;
 answer jsonb := '[]';
begin
 -- Serialize writes to the same member's maps. Group archival, membership
 -- withdrawal and transfer must wait for, or precede, this authorization.
 perform 1 from public.harmonious_communities c
 where c.id=p_community and c.status='active' for share;
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 perform 1 from public.harmonious_community_memberships m
 where m.id=p_membership and m.account_id=p_actor and m.community_id=p_community
  and m.ended_at is null and m.permission_revision=p_permission_revision for no key update;
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 -- Take the writer lock first if the actor is the owner. Two owner
 -- sessions must never both try to upgrade shared locks on the same row.
 perform 1 from public.harmonious_community_memberships o
 where o.community_id=p_community and o.role='owner' and o.ended_at is null for share;
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 25 then
  raise exception using errcode='PT400',message='Invalid changes';
 end if;

 for change in select value from jsonb_array_elements(p_changes) loop
  action:=change->>'action';
  if action='create' then
   if jsonb_array_length(p_changes)<>1 or change->>'requestId' is null
      or change-array['action','requestId','name','nodes']<>'{}' then
    raise exception using errcode='PT400',message='Invalid creation';
   end if;
  elsif action in ('edit','share','withdraw') then
   if (action='edit' and change-array['action','mapId','expectedRevision','name','nodes']<>'{}')
      or (action<>'edit' and change-array['action','mapId','expectedRevision']<>'{}') then
    raise exception using errcode='PT400',message='Invalid change';
   end if;
   select * into saved from public.harmonious_community_maps
    where community_id=p_community and membership_id=p_membership and id=(change->>'mapId')::uuid
    for update;
   if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
   if to_jsonb(saved.revision) is distinct from change->'expectedRevision'
      or answer @> jsonb_build_array(jsonb_build_object('id',saved.id)) then
    raise exception using errcode='PT409',message='Map changed';
   end if;
  else
   raise exception using errcode='PT400',message='Invalid action';
  end if;

  if action in ('create','edit') then
   if jsonb_typeof(change->'name') is distinct from 'string'
      or length(btrim(change->>'name')) not between 1 and 100
      or jsonb_typeof(change->'nodes') is distinct from 'array'
      or jsonb_array_length(change->'nodes')>100 then
    raise exception using errcode='PT400',message='Invalid map';
   end if;
   nodes:='[]';
   for entry in select value from jsonb_array_elements(change->'nodes') loop
    if jsonb_typeof(entry) is distinct from 'object' or entry-array['id','frame','title']<>'{}'
       or coalesce(entry->>'frame','') not in ('status','action','goal')
       or jsonb_typeof(entry->'title') is distinct from 'string'
       or length(btrim(entry->>'title')) not between 1 and 300 then
     raise exception using errcode='PT400',message='Invalid node';
    end if;
    if entry ? 'id' then
     node_id:=(entry->>'id')::uuid;
     if action='create' or node_id is null or not (saved.content->'nodes' @> jsonb_build_array(jsonb_build_object('id',node_id)))
        or nodes @> jsonb_build_array(jsonb_build_object('id',node_id)) then
      raise exception using errcode='PT404',message='Unavailable';
     end if;
    else
     node_id:=gen_random_uuid();
    end if;
    nodes:=nodes||jsonb_build_object('id',node_id,'frame',entry->>'frame','title',entry->>'title');
   end loop;
  end if;

  if action='create' then
   select * into saved from public.harmonious_community_maps
    where membership_id=p_membership and create_key=(change->>'requestId')::uuid;
   if found then
    -- A lost acknowledgment can be retried, never reused for a different
    -- creation or to restore a map that has since changed.
    if saved.revision<>1 or saved.content->>'name'<>change->>'name'
      or (select coalesce(jsonb_agg(n-'id' order by i),'[]'::jsonb)
          from jsonb_array_elements(saved.content->'nodes') with ordinality t(n,i))<>change->'nodes' then
     raise exception using errcode='PT409',message='Creation changed';
    end if;
   else
    insert into public.harmonious_community_maps(community_id,membership_id,create_key,content)
    values (p_community,p_membership,(change->>'requestId')::uuid,jsonb_build_object('name',change->>'name','nodes',nodes))
    returning * into saved;
   end if;
  else
   update public.harmonious_community_maps set revision=revision+1,
    visibility=case action when 'share' then 'shared' when 'withdraw' then 'private' else visibility end,
    content=case when action='edit' then jsonb_build_object('name',change->>'name','nodes',nodes) else content end
   where id=saved.id and community_id=p_community and membership_id=p_membership returning * into saved;
  end if;
  answer:=answer||jsonb_build_object('id',saved.id,'revision',saved.revision);
 end loop;
 return jsonb_build_object('changes',answer);
end $$;

revoke all on function public.harmonious_community_maps(uuid,uuid,uuid,uuid,bigint),
 public.harmonious_community_commit(uuid,uuid,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_community_maps(uuid,uuid,uuid,uuid,bigint),
 public.harmonious_community_commit(uuid,uuid,uuid,bigint,jsonb) to service_role;
