-- Phase 5B. Membership is separate from beta profiles, grants and signup.
-- No existing rows are enrolled. A failed delivery cannot recover the code.
alter table public.harmonious_communities
 add column purpose text not null default '' check (length(purpose)<=300),
 add column create_key text unique;

create table public.harmonious_community_invitations (
 id uuid primary key default gen_random_uuid(),
 community_id uuid not null,
 issuer_id uuid not null,
 foreign key (community_id,issuer_id)
  references public.harmonious_community_memberships(community_id,id) on delete cascade,
 recipient_hash text not null check (recipient_hash ~ '^[0-9a-f]{64}$'),
 code_hash text unique not null check (code_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default clock_timestamp()+interval '7 days',
 status text not null default 'pending' check (status in ('pending','accepted','declined','revoked','expired'))
);
create unique index harmonious_pending_community_invite
 on public.harmonious_community_invitations(community_id,recipient_hash) where status='pending';
create index harmonious_community_issuer on public.harmonious_community_invitations(community_id,issuer_id);

-- A single pending offer. Never revive it or outstanding invitations on restore.
create table public.harmonious_community_transfers (
 community_id uuid primary key,
 id uuid unique not null default gen_random_uuid(),
 from_id uuid not null,
 to_id uuid not null check (to_id<>from_id),
 foreign key (community_id,from_id)
  references public.harmonious_community_memberships(community_id,id) on delete cascade,
 foreign key (community_id,to_id)
  references public.harmonious_community_memberships(community_id,id) on delete cascade
);

-- Keep no address, message, code, digest or profile label in this ledger.
-- Unsuccessful attempts have no associated community. Only successes are
-- recorded for administrative commands.
create table public.harmonious_community_audit (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid not null references auth.users(id) on delete cascade,
 community_id uuid references public.harmonious_communities(id) on delete cascade,
 action text not null check (action in (
   'create','invite','attempt','join','decline','revoke','promote','demote','remove','leave',
   'offer','cancel-transfer','accept-transfer','decline-transfer','archive')),
 created_at timestamptz not null default clock_timestamp()
);
create index harmonious_community_limits on public.harmonious_community_audit(actor_id,action,created_at);
create index harmonious_community_history on public.harmonious_community_audit(community_id,created_at);

alter table public.harmonious_community_invitations enable row level security;
alter table public.harmonious_community_transfers enable row level security;
alter table public.harmonious_community_audit enable row level security;
revoke all on public.harmonious_community_invitations,public.harmonious_community_transfers,
 public.harmonious_community_audit from public,anon,authenticated,service_role;
grant select,insert,update(status) on public.harmonious_community_invitations to service_role;
grant select,insert,delete on public.harmonious_community_transfers to service_role;
grant select,insert on public.harmonious_community_audit to service_role;
grant insert,update(status) on public.harmonious_communities to service_role;
grant insert,update(role,ended_at) on public.harmonious_community_memberships to service_role;

-- The Worker supplies the verified actor, checks creation eligibility and
-- computes both digests. Ordinary accounts cannot invoke this RPC directly.
create function public.harmonious_community_membership(p_actor uuid,p_command text,p_input jsonb)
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
 if redeem or p_command in ('offer','accept-transfer','detail') then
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
          or (b.blocker_id=m.account_id and b.blocked_id=p_actor));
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
  if p_command='offer' then
   if exists(select from public.harmonious_blocks b
       where (b.blocker_id=p_actor and b.blocked_id=target.account_id)
          or (b.blocker_id=target.account_id and b.blocked_id=p_actor)) then return unavailable; end if;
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
