-- Phase 5F. Community safety and the former member’s own retained work.

-- Keep only who reviewed which space, the operation and its timestamp.
-- No search terms, profile labels, inspected member IDs or content.
alter table public.harmonious_community_audit
 drop constraint harmonious_community_audit_action_check,
 add constraint harmonious_community_audit_action_check check (action in (
   'create','invite','attempt','join','decline','revoke','promote','demote','remove','leave',
   'offer','cancel-transfer','accept-transfer','decline-transfer','archive','delete-retained',
   'moderation-list','moderation-shared','moderation-inspect'));

-- The Worker checks the pinned site administrator for every request. The
-- browser cannot invoke this function. Never disable a block in the regular
-- workspace or read a private conversation to construct a moderation result.
create function public.harmonious_community_moderation(p_actor uuid,p_command text,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 cid uuid;
 label text;
 term text;
 skipped bigint;
 result jsonb;
begin
 if p_actor is null or p_command is null or p_command not in ('list','shared','inspect')
    or jsonb_typeof(p_input) is distinct from 'object' then
   raise exception using errcode='PT400',message='Invalid inspection';
 end if;
 if p_command<>'list' then
   if coalesce(p_input->>'communityId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
     raise exception using errcode='PT400',message='Invalid community';
   end if;
   cid:=(p_input->>'communityId')::uuid;
   -- Wait for concurrent withdrawal, departure or archive. Re-read current
   -- eligibility after locking, including when opening a stale search result.
   select name into label from public.harmonious_communities
     where id=cid and status='active' for share;
   if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 end if;
 if p_command='inspect' then
   if p_input-array['communityId','mapId']<>'{}' or jsonb_typeof(p_input->'mapId') is distinct from 'string'
      or length(p_input->>'mapId') not between 1 and 200 then
     raise exception using errcode='PT400',message='Invalid map';
   end if;
 else
   if p_input-array['communityId','query','offset']<>'{}' or (p_command='list' and p_input ? 'communityId')
      or jsonb_typeof(p_input->'query') is distinct from 'string' or length(p_input->>'query')>100
      or jsonb_typeof(p_input->'offset') is distinct from 'number' or (p_input->>'offset') !~ '^[0-9]{1,16}$' then
     raise exception using errcode='PT400',message='Invalid search';
   end if;
   term:=lower(btrim(p_input->>'query'));
   skipped:=(p_input->>'offset')::bigint;
 end if;

 with eligible as not materialized (
   select c.id space_id,c.name space_name,r.id,r.content,r.content->>'name' map_name,
     coalesce(profile.content->>'name','Member') owner_name
   from public.harmonious_communities c
   join public.harmonious_community_records r on r.community_id=c.id
     and r.kind='map' and r.content->>'visibility'='shared'
   join public.harmonious_community_memberships m on m.community_id=c.id and m.id=r.membership_id
     and m.ended_at is null and m.account_id<>p_actor and r.content->>'ownerId'=m.id::text
   left join public.harmonious_records profile on profile.kind='profile' and profile.id=m.account_id::text
   where c.status='active' and (cid is null or c.id=cid)
     and exists(select from public.harmonious_community_memberships o
       where o.community_id=c.id and o.role='owner' and o.ended_at is null)
     and (not (r.content ? 'questionnaire') or r.content#>>'{questionnaire,status}'='submitted')
     and not (r.content ?| array['deletedAt','unavailable'])
 ), matches as (
   select distinct space_name title,space_id::text id,jsonb_build_object('id',space_id,'name',space_name) summary
    from eligible where p_command='list' and strpos(lower(space_name),term)>0
   union all
   select map_name,id,jsonb_build_object('id',id,'name',map_name,'owner',jsonb_build_object('name',owner_name))
    from eligible where p_command='shared' and (strpos(lower(map_name),term)>0 or strpos(lower(owner_name),term)>0)
 ), page as (
   select * from matches order by title,id offset skipped limit 26
 )
 select case
   when p_command='inspect' then (
     select jsonb_build_object('communityId',space_id,'communityName',space_name,
       'id',id,'name',map_name,'owner',jsonb_build_object('name',owner_name),
       'nodes',coalesce((select jsonb_agg(jsonb_build_object(
           'title',n->>'title','summary',coalesce(n->>'summary',''),'details',coalesce(n->>'details',''),
           'sourceTitle',coalesce(n->>'sourceTitle',''),'sourceUrl',coalesce(n->>'sourceUrl','')) order by pos)
          from jsonb_array_elements(content->'nodes'||coalesce(content->'philosophyNodes','[]')) with ordinality as nodes(n,pos)
        ),'[]'::jsonb))
     from eligible where id=p_input->>'mapId')
   when p_command='shared' and not exists(select from eligible) then null
   else jsonb_build_object('items',coalesce((select jsonb_agg(summary order by title,id) from
       (select * from page order by title,id limit 25) first_page),'[]'::jsonb),
       'more',(select count(*)>25 from page)) ||
     case when p_command='list' then '{}'::jsonb else jsonb_build_object('communityId',cid,'name',label) end
   end into result;
 if result is null then raise exception using errcode='PT404',message='Unavailable'; end if;
 insert into public.harmonious_community_audit(actor_id,community_id,action)
   values(p_actor,cid,'moderation-'||p_command);
 return result;
end $$;
revoke all on function public.harmonious_community_moderation(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_community_moderation(uuid,text,jsonb) to service_role;

-- Invitation addresses are keyed digests. At issue time the database cannot
-- associate one with a user and should reveal nothing about registration or
-- blocks. At redemption we know both verified accounts. A directionless
-- cutoff keeps even codes issued during a block unusable after unblocking.
create table public.harmonious_community_cutoffs (
 account_a uuid not null references auth.users(id) on delete cascade,
 account_b uuid not null references auth.users(id) on delete cascade,
 ended_at timestamptz not null,
 primary key(account_a,account_b),
 check (account_a<account_b)
);
create index harmonious_community_cutoffs_expiry on public.harmonious_community_cutoffs(ended_at);
create index harmonious_community_cutoffs_second on public.harmonious_community_cutoffs(account_b);
alter table public.harmonious_community_cutoffs enable row level security;
revoke all on public.harmonious_community_cutoffs from public,anon,authenticated,service_role;
grant select,insert,delete,update(ended_at) on public.harmonious_community_cutoffs to service_role;

-- Harmonious blocks take the generation lock in the personal workspace
-- and in communities. Pending offers end in either direction. On removal,
-- cover blocks already present during the upgrade as well.
create function public.harmonious_community_contact_change() returns trigger
 language plpgsql security invoker set search_path='' as $$
declare
 x uuid;
 y uuid;
begin
 if tg_op='INSERT' then
  x:=new.blocker_id; y:=new.blocked_id;
 else
  x:=old.blocker_id; y:=old.blocked_id;
  -- Clean up after the normal invitation window. Check actual expirations
  -- too, so even a longer-lived older code cannot reopen a contact path.
  delete from public.harmonious_community_cutoffs c
   where c.ended_at<statement_timestamp()-interval '7 days' and not exists(
    select from public.harmonious_community_memberships m
    join public.harmonious_community_invitations i on (i.community_id,i.issuer_id)=(m.community_id,m.id)
    where m.account_id in (c.account_a,c.account_b) and i.status='pending'
      and i.created_at<=c.ended_at and i.expires_at>statement_timestamp());
  -- No need to remember a pair without outstanding codes. Never create
  -- a new reference to a closing account during cascading deletion.
  if exists(select from public.harmonious_community_memberships m
      join public.harmonious_community_invitations i on (i.community_id,i.issuer_id)=(m.community_id,m.id)
      where m.account_id in (x,y) and i.status='pending' and i.expires_at>clock_timestamp())
    and (select count(*) from auth.users where id in (x,y))=2 then
   insert into public.harmonious_community_cutoffs(account_a,account_b,ended_at)
    values(least(x,y),greatest(x,y),clock_timestamp())
    on conflict(account_a,account_b) do update set ended_at=excluded.ended_at;
  end if;
 end if;
 delete from public.harmonious_community_transfers t
  using public.harmonious_community_memberships a,public.harmonious_community_memberships b
  where a.id=t.from_id and b.id=t.to_id and (a.account_id,b.account_id) in ((x,y),(y,x));
 return null;
end $$;
revoke all on function public.harmonious_community_contact_change() from public,anon,authenticated;
grant execute on function public.harmonious_community_contact_change() to service_role;
create trigger harmonious_community_contact_change after insert or delete on public.harmonious_blocks
 for each row execute function public.harmonious_community_contact_change();

-- The browser only knows an active author's local ID. Require a current
-- share, then use the ordinary block operation with its existing safeguards
-- for grants, drafts and Activity. Never return the global account ID.
create function public.harmonious_community_contacts(p_actor uuid,p_command text,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 cid uuid:=(p_input->>'communityId')::uuid;
 peer uuid;
begin
 if p_command is distinct from 'block' then
  raise exception using errcode='PT400',message='Invalid request';
 end if;
 perform 1 from public.harmonious_communities where id=cid and status='active' for share;
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 perform 1 from public.harmonious_generation where id for update;
 select target.account_id into peer from public.harmonious_community_memberships caller
 join public.harmonious_community_memberships target on target.community_id=caller.community_id
 where caller.community_id=cid and caller.id=(p_input->>'membershipId')::uuid
   and caller.account_id=p_actor and caller.ended_at is null
   and caller.permission_revision=(p_input->>'permissionRevision')::bigint
   and target.id=(p_input->>'targetId')::uuid and target.ended_at is null and target.account_id<>p_actor
   and exists(select from public.harmonious_community_memberships o
     where o.community_id=cid and o.role='owner' and o.ended_at is null)
   and exists(select from public.harmonious_community_records r
     where r.community_id=cid and r.membership_id=target.id and r.kind='map'
       and r.content->>'ownerId'=target.id::text and r.content->>'visibility'='shared'
       and not (r.content ?| array['deletedAt','unavailable'])
       and (not (r.content ? 'questionnaire') or r.content#>>'{questionnaire,status}'='submitted'))
   and not exists(select from public.harmonious_blocks b where
    (b.blocker_id,b.blocked_id) in ((p_actor,target.account_id),(target.account_id,p_actor)));
 if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
 return public.harmonious_block(p_actor,peer,true);
end $$;
revoke all on function public.harmonious_community_contacts(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_community_contacts(uuid,text,jsonb) to service_role;

-- Replace the membership RPC itself so earlier clients cannot bypass the
-- new rules. Issuing and redeeming codes serialize with unblocking. Promote
-- and offer only to eligible members. Demotion and removal stay available.
create or replace function public.harmonious_community_membership(p_actor uuid,p_command text,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 space public.harmonious_communities;
 caller public.harmonious_community_memberships;
 target public.harmonious_community_memberships;
 invitation public.harmonious_community_invitations;
 offer public.harmonious_community_transfers;
 cid uuid;
 creation text;
 label text;
 action_name text:=p_command;
 response jsonb:='{"ok":true}';
 unavailable constant jsonb:='{"error":"unavailable"}';
 stale constant jsonb:='{"error":"stale"}';
 denied constant jsonb:='{"error":"forbidden"}';
 limited constant jsonb:='{"error":"limit"}';
 redeem boolean:=p_command in ('preview','join','decline');
begin
 if p_actor is null or p_command is null or jsonb_typeof(p_input) is distinct from 'object' then
  return unavailable;
 end if;
 if p_command='list' then
  return jsonb_build_object('communities',coalesce((
   select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'purpose',c.purpose,'role',m.role,
     'membershipId',m.id,'permissionRevision',m.permission_revision) order by c.name,c.id)
   from public.harmonious_community_memberships m
   join public.harmonious_communities c on c.id=m.community_id
   where m.account_id=p_actor and m.ended_at is null and c.status='active'
     and exists(select from public.harmonious_community_memberships o
       where o.community_id=c.id and o.role='owner' and o.ended_at is null)
  ),'[]'::jsonb));
 end if;

 -- Bound concurrent attempts per verified account, across all communities.
 -- Return refusals as data so failed code attempts survive the transaction.
 if redeem or p_command in ('create','invite') then
  perform pg_advisory_xact_lock(hashtextextended('community:'||p_actor::text,0));
 end if;
 if p_command='create' then
  if p_input->>'requestId' is null or coalesce(length(btrim(p_input->>'name')),0) not between 1 and 100
     or coalesce(length(btrim(p_input->>'purpose')),0) not between 1 and 300 then return denied; end if;
  creation:=encode(sha256(convert_to(p_actor::text||':'||(p_input->>'requestId')::uuid::text,'UTF8')),'hex');
  select c.* into space from public.harmonious_communities c where c.create_key=creation for share;
  if found then
   if space.status<>'active' or space.name<>p_input->>'name' or space.purpose<>p_input->>'purpose'
      or not exists(select from public.harmonious_community_memberships m
       where m.community_id=space.id and m.account_id=p_actor and m.role='owner' and m.ended_at is null)
     then return stale; end if;
   return jsonb_build_object('communityId',space.id);
  end if;
  if (select count(*) from public.harmonious_community_audit a where a.actor_id=p_actor
      and a.action='create' and a.created_at>now()-interval '1 hour')>=10 then return limited; end if;
  insert into public.harmonious_communities(name,purpose,create_key)
    values(p_input->>'name',p_input->>'purpose',creation) returning id into cid;
  insert into public.harmonious_community_memberships(community_id,account_id,role)
    values(cid,p_actor,'owner');
  insert into public.harmonious_community_audit(actor_id,community_id,action) values(p_actor,cid,'create');
  return jsonb_build_object('communityId',cid);
 end if;

 if redeem then
  if (select count(*) from public.harmonious_community_audit a where a.actor_id=p_actor
      and a.action='attempt' and a.created_at>now()-interval '15 minutes')>=30 then return limited; end if;
  insert into public.harmonious_community_audit(actor_id,action) values(p_actor,'attempt');
  select i.community_id into cid from public.harmonious_community_invitations i
    where i.code_hash=p_input->>'codeHash' and i.recipient_hash=p_input->>'recipientHash';
  if not found then return unavailable; end if;
 else
  cid:=(p_input->>'communityId')::uuid;
 end if;

 -- Same order as community map commits. A change to authority waits for
 -- earlier saves. Every waiting command then checks the current admission.
 select c.* into space from public.harmonious_communities c where c.id=cid and c.status='active' for update;
 if not found or not exists(select from public.harmonious_community_memberships o
     where o.community_id=cid and o.role='owner' and o.ended_at is null) then return unavailable; end if;
 if redeem or p_command in ('offer','accept-transfer','detail','invite','role') then
  perform 1 from public.harmonious_generation where id for share;
 end if;

 if redeem then
  select i.* into invitation from public.harmonious_community_invitations i
    where i.community_id=cid and i.status='pending' and i.code_hash=p_input->>'codeHash'
     and i.recipient_hash=p_input->>'recipientHash' and i.expires_at>clock_timestamp()
     and (p_command='preview' or i.id=(p_input->>'invitationId')::uuid);
  if not found or exists(select from public.harmonious_community_memberships m
    where m.community_id=cid and m.account_id=p_actor and (m.ended_at is null or m.ended_at>=invitation.created_at))
    then return unavailable; end if;
  select coalesce(r.content->>'name','Organizer') into label
   from public.harmonious_community_memberships m
   left join public.harmonious_records r on r.kind='profile' and r.id=m.account_id::text
   where m.community_id=cid and m.id=invitation.issuer_id and m.ended_at is null
     and m.role in ('owner','facilitator') and not exists(select from public.harmonious_blocks b
       where (b.blocker_id=p_actor and b.blocked_id=m.account_id)
          or (b.blocker_id=m.account_id and b.blocked_id=p_actor))
     and not exists(select from public.harmonious_community_cutoffs x
       where x.account_a=least(m.account_id,p_actor) and x.account_b=greatest(m.account_id,p_actor)
         and invitation.created_at<=x.ended_at);
  if not found then return unavailable; end if;
  if p_command='preview' then
   return jsonb_build_object('invitationId',invitation.id,'name',space.name,'purpose',space.purpose,
     'inviterName',label,'expiresAt',invitation.expires_at);
  end if;
  update public.harmonious_community_invitations
    set status=case when p_command='join' then 'accepted' else 'declined' end where id=invitation.id;
  if p_command='join' then
   insert into public.harmonious_community_memberships(community_id,account_id) values(cid,p_actor);
   response:=jsonb_build_object('communityId',cid);
  end if;
  insert into public.harmonious_community_audit(actor_id,community_id,action) values(p_actor,cid,p_command);
  return response;
 end if;

 select m.* into caller from public.harmonious_community_memberships m
  where m.community_id=cid and m.account_id=p_actor and m.id=(p_input->>'membershipId')::uuid
    and m.ended_at is null;
 if not found then return unavailable; end if;
 if caller.permission_revision is distinct from (p_input->>'permissionRevision')::bigint then return stale; end if;

 if p_command='detail' then
  return jsonb_build_object('id',cid,'name',space.name,'purpose',space.purpose,'role',caller.role,
   'membershipId',caller.id,'permissionRevision',caller.permission_revision,
   'members',coalesce((
    select jsonb_agg(jsonb_build_object('membershipId',m.id,'name',coalesce(r.content->>'name','Member'),
      'role',m.role,'permissionRevision',m.permission_revision) order by (m.role='owner') desc,r.content->>'name',m.id)
    from public.harmonious_community_memberships m
    left join public.harmonious_records r on r.kind='profile' and r.id=m.account_id::text
    where caller.role='owner' and m.community_id=cid and m.ended_at is null
   ),'[]'::jsonb),
   'invitations',coalesce((
    select jsonb_agg(jsonb_build_object('id',i.id,'issuerName',coalesce(r.content->>'name','Organizer'),
       'expiresAt',i.expires_at) order by i.created_at desc)
    from public.harmonious_community_invitations i
    join public.harmonious_community_memberships m on m.id=i.issuer_id
    left join public.harmonious_records r on r.kind='profile' and r.id=m.account_id::text
    where i.community_id=cid and i.status='pending' and i.expires_at>clock_timestamp()
      and (caller.role='owner' or (caller.role='facilitator' and i.issuer_id=caller.id))
   ),'[]'::jsonb),
   'transfer',(
    select jsonb_build_object('id',t.id,'fromName',coalesce(a.content->>'name','Owner'),
      'toName',coalesce(b.content->>'name','Member'),'incoming',t.to_id=caller.id)
    from public.harmonious_community_transfers t
    join public.harmonious_community_memberships x on x.id=t.from_id
    join public.harmonious_community_memberships y on y.id=t.to_id
    left join public.harmonious_records a on a.kind='profile' and a.id=x.account_id::text
    left join public.harmonious_records b on b.kind='profile' and b.id=y.account_id::text
    where t.community_id=cid and (caller.id=t.from_id or (caller.id=t.to_id and not exists(
      select from public.harmonious_blocks z where (z.blocker_id=x.account_id and z.blocked_id=y.account_id)
         or (z.blocker_id=y.account_id and z.blocked_id=x.account_id))))
   ));
 end if;

 if p_command in ('invite','revoke') then
  if caller.role not in ('owner','facilitator') then return denied; end if;
  if p_command='invite' then
   if (select count(*) from public.harmonious_community_audit a where a.actor_id=p_actor
        and a.action='invite' and a.created_at>now()-interval '1 hour')>=30 then return limited; end if;
   -- One usable code per address. The owner or original issuer may replace
   -- a lost code. Other facilitators cannot cancel it by inviting again.
   update public.harmonious_community_invitations
    set status=case when expires_at<=clock_timestamp() then 'expired' else 'revoked' end
    where community_id=cid and recipient_hash=p_input->>'recipientHash' and status='pending'
      and (caller.role='owner' or issuer_id=caller.id or expires_at<=clock_timestamp());
   if exists(select from public.harmonious_community_invitations i
      where i.community_id=cid and i.recipient_hash=p_input->>'recipientHash' and i.status='pending')
    then return stale; end if;
   insert into public.harmonious_community_invitations(community_id,issuer_id,recipient_hash,code_hash)
    values(cid,caller.id,p_input->>'recipientHash',p_input->>'codeHash') returning * into invitation;
   response:=jsonb_build_object('id',invitation.id,'expiresAt',invitation.expires_at);
  else
   update public.harmonious_community_invitations set status='revoked' where community_id=cid
    and id=(p_input->>'invitationId')::uuid and status='pending' and expires_at>clock_timestamp()
    and (caller.role='owner' or issuer_id=caller.id);
   if not found then return unavailable; end if;
  end if;
 elsif p_command in ('accept-transfer','decline-transfer','cancel-transfer') then
  select t.* into offer from public.harmonious_community_transfers t
    where t.community_id=cid and t.id=(p_input->>'transferId')::uuid
      and (case when p_command='cancel-transfer' then t.from_id else t.to_id end)=caller.id;
  if not found then return unavailable; end if;
  if p_command='accept-transfer' then
   select m.* into target from public.harmonious_community_memberships m
    where m.community_id=cid and m.id=offer.from_id and m.role='owner' and m.ended_at is null;
   if not found or exists(select from public.harmonious_blocks b
      where (b.blocker_id=p_actor and b.blocked_id=target.account_id)
         or (b.blocker_id=target.account_id and b.blocked_id=p_actor)) then return unavailable; end if;
   update public.harmonious_community_memberships set role='member',
     permission_revision=permission_revision+1 where id=target.id;
   update public.harmonious_community_memberships set role='owner',
     permission_revision=permission_revision+1 where id=caller.id;
   update public.harmonious_community_invitations set status='revoked'
     where community_id=cid and issuer_id=target.id and status='pending';
  end if;
  delete from public.harmonious_community_transfers where community_id=cid;
 elsif p_command='archive' then
  if caller.role<>'owner' then return denied; end if;
  delete from public.harmonious_community_transfers where community_id=cid;
  update public.harmonious_community_invitations set status='revoked' where community_id=cid and status='pending';
  update public.harmonious_community_memberships set ended_at=clock_timestamp(),
    permission_revision=permission_revision+1 where community_id=cid and ended_at is null;
  update public.harmonious_communities set status='archived' where id=cid;
 elsif p_command in ('offer','role','remove','leave') then
  if p_command='leave' then
   if caller.role='owner' then return denied; end if;
   target:=caller;
  else
   if caller.role<>'owner' then return denied; end if;
   select m.* into target from public.harmonious_community_memberships m
     where m.community_id=cid and m.id=(p_input->>'targetId')::uuid and m.ended_at is null;
   if not found then return unavailable; end if;
   if target.id=caller.id then return denied; end if;
   if target.permission_revision is distinct from (p_input->>'targetRevision')::bigint then return stale; end if;
  end if;
  if p_command='offer' or (p_command='role' and p_input->>'role'='facilitator') then
   if exists(select from public.harmonious_blocks b
       where (b.blocker_id=p_actor and b.blocked_id=target.account_id)
          or (b.blocker_id=target.account_id and b.blocked_id=p_actor)) then return unavailable; end if;
  end if;
  if p_command='offer' then
   if exists(select from public.harmonious_community_transfers t where t.community_id=cid)
    then return stale; end if;
   insert into public.harmonious_community_transfers(community_id,from_id,to_id)
     values(cid,caller.id,target.id);
  else
   if p_command='role' then
    if coalesce(p_input->>'role','') not in ('member','facilitator') then return denied; end if;
    if target.role=p_input->>'role' then return stale; end if;
    action_name:=case when target.role='member' then 'promote' else 'demote' end;
    update public.harmonious_community_memberships set role=p_input->>'role',
      permission_revision=permission_revision+1 where id=target.id;
   else
    update public.harmonious_community_memberships set ended_at=clock_timestamp(),
      permission_revision=permission_revision+1 where id=target.id;
   end if;
   delete from public.harmonious_community_transfers where community_id=cid and to_id=target.id;
   update public.harmonious_community_invitations set status='revoked'
     where community_id=cid and issuer_id=target.id and status='pending';
  end if;
 else
  return unavailable;
 end if;
 insert into public.harmonious_community_audit(actor_id,community_id,action) values(p_actor,cid,action_name);
 return response;
end $$;

revoke all on function public.harmonious_community_membership(uuid,text,jsonb)
 from public,anon,authenticated;
grant execute on function public.harmonious_community_membership(uuid,text,jsonb) to service_role;

-- Erasing one side of a pair also removes its Activity. Keep the recipient's
-- highest retired number so an old alert can never open a different message.
alter table public.harmonious_community_memberships add column last_deleted_event bigint;
create function public.harmonious_community_fresh_alert()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 new.event_no:=greatest(new.event_no,(select m.last_deleted_event+1
   from public.harmonious_community_memberships m
   where m.community_id=new.community_id and m.id=new.recipient_id));
 return new;
end $$;
revoke all on function public.harmonious_community_fresh_alert() from public,anon,authenticated,service_role;
create trigger harmonious_community_fresh_alert before insert on public.harmonious_community_events
 for each row execute function public.harmonious_community_fresh_alert();

-- Internal only. The retained-work RPC below can retire an ended admission.
-- The account closure rehearsal uses the same rules before removing an account.
-- Neither service clients nor the browser have permission to call this helper.
create function public.harmonious_community_erase_work(
 p_community uuid,p_membership uuid,p_deleted_account boolean
) returns void language plpgsql security invoker set search_path='' as $$
declare
 maps text[];
 ideas text[];
 pairs text[];
 dest public.harmonious_community_records;
 target jsonb;
 n jsonb;
 wording jsonb;
 fork text;
begin
 perform 1 from public.harmonious_communities where id=p_community for update;
 if p_deleted_account is null or not exists(select from public.harmonious_community_memberships m
    where m.community_id=p_community and m.id=p_membership and (p_deleted_account or m.ended_at is not null))
   then raise exception using errcode='PT404',message='Unavailable'; end if;

 select array(select id from public.harmonious_community_records where community_id=p_community
   and membership_id=p_membership and kind='map') into maps;
 select array(select id from public.harmonious_community_records where community_id=p_community
   and membership_id=p_membership and kind='idea') into ideas;
 select array(select id from public.harmonious_community_records where community_id=p_community
   and kind='comparison_thread' and content->'participants' ? p_membership::text) into pairs;

 -- Independent placements retain their own wording. Give each linked
 -- placement the exact pinned version as a new local idea, never the latest
 -- source version or the retired source's history.
 for dest in select * from public.harmonious_community_records r
   where r.community_id=p_community and r.membership_id<>p_membership and r.kind='map'
     and exists(select from jsonb_array_elements(r.content->'nodes') x
       where x->>'ideaId'=any(ideas) or x#>>'{copiedFrom,ideaId}'=any(ideas)
          or x#>>'{copiedFrom,mapId}'=any(maps))
 loop
   target:='[]';
   for n in select value from jsonb_array_elements(dest.content->'nodes') loop
     if n->>'ideaId'=any(ideas) or n#>>'{copiedFrom,ideaId}'=any(ideas) or n#>>'{copiedFrom,mapId}'=any(maps) then
       -- The departing member can be the intermediate source of another
       -- person's wording. Detach that placement as well.
       if n->>'ideaId'=any(ideas) or n->>'reuseMode'='linked' then
         select v->'content' into strict wording from public.harmonious_community_records i
           cross join lateral jsonb_array_elements(i.content->'versions') v
           where i.community_id=p_community
             and i.kind='idea' and i.id=n->>'ideaId' and v->'version'=n->'ideaVersion';
         fork:='idea-'||gen_random_uuid()::text;
         insert into public.harmonious_community_records(community_id,membership_id,kind,id,revision,content)
           values(p_community,dest.membership_id,'idea',fork,1,
             jsonb_build_object('id',fork,'originMapId',dest.id,'originNodeId',n->>'id',
               'versions',jsonb_build_array(jsonb_build_object('version',1,'content',wording,
                 'createdAt',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))));
         n:=n||jsonb_build_object('ideaId',fork,'ideaVersion',1,'reuseMode','adapted');
       end if;
       n:=n-'copiedFrom';
       if p_deleted_account then n:=n||'{"deletedSource":true}'::jsonb; end if;
     end if;
     target:=target||jsonb_build_array(n);
   end loop;
   update public.harmonious_community_records set revision=revision+1,
     content=content||jsonb_build_object('nodes',target,'revision',(content->>'revision')::bigint+1)
     where community_id=p_community and kind='map' and id=dest.id;
 end loop;

 update public.harmonious_community_memberships m
 set last_deleted_event=greatest(m.last_deleted_event,retired.high)
 from (select recipient_id,max(event_no) high from public.harmonious_community_events
    where community_id=p_community and (recipient_id=p_membership or author_id=p_membership or comparison_id=any(pairs))
    group by recipient_id) retired
 where m.community_id=p_community and m.id=retired.recipient_id;
 delete from public.harmonious_community_events where community_id=p_community
    and (recipient_id=p_membership or author_id=p_membership or comparison_id=any(pairs));
 delete from public.harmonious_community_mutes where community_id=p_community
    and (recipient_id=p_membership or comparison_id=any(pairs));
 delete from public.harmonious_community_records r where r.community_id=p_community and (
    r.membership_id=p_membership or (r.kind='comparison_thread' and r.id=any(pairs))
    or (r.kind='discussion' and r.content->>'comparisonId'=any(pairs))
    or (r.kind='endorsement' and (r.content->>'sourceMapId'=any(maps)
      or exists(select from jsonb_array_elements(r.content->'entries') e where e->>'ideaId'=any(ideas)))));
 delete from public.harmonious_community_maps where community_id=p_community and membership_id=p_membership;
 update public.harmonious_communities set revision=revision+1 where id=p_community;
end $$;
revoke all on function public.harmonious_community_erase_work(uuid,uuid,boolean)
 from public,anon,authenticated,service_role;

-- This narrowly scoped owner-authorized function can erase related records
-- without giving the service blanket DELETE rights to community content.
create function public.harmonious_community_retained(p_actor uuid,p_command text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 target uuid;
 cid uuid;
 groups jsonb;
 chosen jsonb;
begin
 if p_actor is null or jsonb_typeof(p_input) is distinct from 'object'
    or p_command is null or p_command not in ('list','open','delete') then
   raise exception using errcode='PT400',message='Invalid request';
 end if;
 if p_command<>'list' then
   target:=(p_input->>'membershipId')::uuid;
   select m.community_id into cid from public.harmonious_community_memberships m
     where m.id=target and m.account_id=p_actor and m.ended_at is not null;
   if not found then raise exception using errcode='PT404',message='Unavailable'; end if;
   -- Serialize against erasure or a change to an incorporated placement.
   if p_command='delete' then
     perform 1 from public.harmonious_communities where id=cid for update;
   else
     perform 1 from public.harmonious_communities where id=cid for share;
   end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('membershipId',m.id,'name',c.name,'endedAt',m.ended_at,
   'mapCount',r.maps,'revision',r.rev) order by m.ended_at desc,m.id),'[]'::jsonb)
 into groups
 from public.harmonious_community_memberships m join public.harmonious_communities c on c.id=m.community_id
 cross join lateral (
   select count(*) filter(where a.kind='map') maps,
     encode(sha256(convert_to(jsonb_agg(jsonb_build_array(a.kind,a.id,a.revision)
       order by a.kind,a.id)::text,'UTF8')),'hex') rev
   from (
     select kind,id,revision from public.harmonious_community_records
       where community_id=m.community_id and membership_id=m.id and kind in ('map','definition')
     union all select 'map',id::text,revision from public.harmonious_community_maps
       where community_id=m.community_id and membership_id=m.id
   ) a
 ) r where m.account_id=p_actor and m.ended_at is not null and (p_command='list' or m.id=target) and r.rev is not null;

 if p_command='list' then return jsonb_build_object('groups',groups); end if;
 chosen:=groups->0;
 if chosen is null then raise exception using errcode='PT404',message='Unavailable'; end if;
 if p_command='delete' then
   if p_input->'revision' is distinct from chosen->'revision' then
     raise exception using errcode='PT409',message='Review retained work again';
   end if;
   perform public.harmonious_community_erase_work(cid,target,false);
   insert into public.harmonious_community_audit(actor_id,community_id,action) values(p_actor,cid,'delete-retained');
   return '{"ok":true}';
 end if;

 -- No workspace, author directory, live source joins, co-signs or pair
 -- records. The Worker projects only the eligible static text and ratings.
 return jsonb_build_object('group',chosen,'records',(
   select jsonb_agg(jsonb_build_object('kind',a.kind,'value',a.content) order by a.kind,a.id)
   from (
     select kind,id,content from public.harmonious_community_records
       where community_id=cid and membership_id=target and kind in ('map','definition')
     union all select 'simple',id::text,content from public.harmonious_community_maps
       where community_id=cid and membership_id=target
   ) a
 ));
end $$;
revoke all on function public.harmonious_community_retained(uuid,text,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.harmonious_community_retained(uuid,text,jsonb) to service_role;
