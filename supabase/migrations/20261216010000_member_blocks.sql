-- Direction belongs only to the account maintaining its block list. Either
-- direction closes contact. Deleting either account removes the relationship.
create table public.harmonious_blocks (
 blocker_id uuid not null references auth.users(id) on delete cascade,
 blocked_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(blocker_id,blocked_id),
 check(blocker_id<>blocked_id)
);
create index harmonious_blocks_target on public.harmonious_blocks(blocked_id,blocker_id);
alter table public.harmonious_blocks enable row level security;
revoke all on public.harmonious_blocks from public,anon,authenticated,service_role;
grant select,insert,delete on public.harmonious_blocks to service_role;

-- Follow a draft or a notification back to its sources. A reply may name
-- only the preceding entry. UNION keeps shared or cyclic paths finite.
create function public.harmonious_blocked_source(p_payload jsonb,p_maps jsonb)
returns boolean language sql stable security invoker set search_path='' as $$
 with recursive entries(data) as (
  values(p_payload)
  union
  select d.content from entries x
   cross join (values ('$.**.entryId ? (@.type() == "string")'::jsonpath),
                      ('$.**.disputeId ? (@.type() == "string")')) fields(path)
   cross join lateral jsonb_path_query(x.data,fields.path) ref
   join public.harmonious_records d on d.kind='discussion' and d.id=(ref #>> '{}')
 ), sources as (
  select data from entries
  union all
  select t.content from entries x cross join lateral
   jsonb_path_query(x.data,'$.**.comparisonId ? (@.type() == "string")') ref
   join public.harmonious_records t on t.kind='comparison_thread' and t.id=(ref #>> '{}')
 )
 select exists(select 1 from sources s, lateral public.harmonious_map_refs(s.data) ref
   where p_maps ? ref);
$$;

-- Serialize with canonical saves, delegated writes, Activity reads and page
-- generations. Stale work needs a new authorization check before publication.
create function public.harmonious_block(p_actor uuid,p_target uuid,p_blocked boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p_actor is null or p_target is null or p_actor=p_target or p_blocked is null then
  raise exception using errcode='PT400',message='Choose another member';
 end if;
 perform 1 from public.harmonious_generation where id for update;
 if (select count(*) from public.harmonious_records where kind='profile'
       and id in (p_actor::text,p_target::text) and owner_id::text=id)<>2 then
  raise exception using errcode='PT403',message='Member unavailable';
 end if;
 if p_blocked then
  insert into public.harmonious_blocks(blocker_id,blocked_id) values(p_actor,p_target)
   on conflict do nothing;
 else
  delete from public.harmonious_blocks where blocker_id=p_actor and blocked_id=p_target;
 end if;
 if found then
  if p_blocked then
   -- Existing entries may return to All after unblocking, never as new alerts.
   update public.harmonious_activity_recipients s set suppressed=true
    from public.harmonious_activity_events e
    where e.id=s.event_id and not s.suppressed and
     ((s.recipient_id=p_actor and p_target in (e.author_id,e.recorder_id))
       or (s.recipient_id=p_target and p_actor in (e.author_id,e.recorder_id)));
   -- Unblocking cannot reactivate delegated access or a pending draft.
   update public.harmonious_facilitation_grants set active=false,version=version+1,at=now()
    where active and (operator_id,participant_id) in ((p_actor,p_target),(p_target,p_actor));
   update public.harmonious_facilitation_drafts set state='withdrawn',ended_by=p_actor,ended_at=now()
    where state='pending' and (operator_id,participant_id) in ((p_actor,p_target),(p_target,p_actor));
  else
   -- An unrelated participant could have cited the hidden map while the
   -- block was in effect. Suppress only unread entries that depended on it.
   with hidden as materialized (
    select recipient,to_jsonb(array(select id from public.harmonious_records
     where kind='map' and owner_id=peer)) as maps
    from (values (p_actor,p_target),(p_target,p_actor)) pairs(recipient,peer)
   ), pending as materialized (
    select distinct s.recipient_id,e.record_id
    from public.harmonious_activity_recipients s
    join public.harmonious_activity_events e on e.id=s.event_id
    where s.recipient_id in (p_actor,p_target) and not s.suppressed
      and s.read_at is null and e.record_kind='discussion'
   ), muted as materialized (
    select p.* from pending p join hidden h on p.recipient_id=h.recipient
    join public.harmonious_records d on d.kind='discussion' and d.id=p.record_id
    where public.harmonious_blocked_source(d.content,h.maps)
   )
   update public.harmonious_activity_recipients s set suppressed=true
    from public.harmonious_activity_events e join muted m
     on e.record_kind='discussion' and e.record_id=m.record_id
    where s.event_id=e.id and s.recipient_id=m.recipient_id and s.read_at is null;
  end if;
  update public.harmonious_generation set revision=revision+1 where id;
 end if;
 -- Never report an inbound block, including on a repeated unblock.
 return jsonb_build_object('blocked',p_blocked);
end $$;

-- A later maintenance change or permitted withdrawal during a block must
-- never queue an alert for delivery after the block has ended.
create function public.harmonious_block_delivery() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if exists(
  select 1 from public.harmonious_activity_events e
  join public.harmonious_blocks b on
    (b.blocker_id=new.recipient_id and b.blocked_id in (e.author_id,e.recorder_id))
    or (b.blocked_id=new.recipient_id and b.blocker_id in (e.author_id,e.recorder_id))
  where e.id=new.event_id
 ) then return null; end if;
 return new;
end $$;
create trigger harmonious_check_delivery before insert on public.harmonious_activity_recipients
 for each row execute function public.harmonious_block_delivery();

-- Worker-only policy inputs. Include private and deleted map *keys* so that
-- old references can be identified even if the source isn't currently shared.
-- Only the signed-in member's settings need the outgoing list with names.
create function public.harmonious_block_state(p_actor uuid,p_other uuid,p_settings boolean)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare peers uuid[]; state jsonb; outgoing jsonb;
begin
 select array_agg(peer order by peer) into peers from (
  select blocked_id as peer from public.harmonious_blocks where blocker_id in (p_actor,p_other)
  union
  select blocker_id from public.harmonious_blocks where blocked_id in (p_actor,p_other)
 ) involved;
 if peers is null then return '{}'::jsonb; end if;
 state:=jsonb_build_object('blockedIds',peers,'blockedMapIds',array(
  select id from public.harmonious_records where owner_id=any(peers) and kind='map' order by id
 ));
 if p_settings then
  select jsonb_agg(jsonb_build_object('id',r.id,'name',r.content->>'name') order by r.id)
   into outgoing from public.harmonious_blocks b join public.harmonious_records r
    on r.kind='profile' and r.id=b.blocked_id::text where b.blocker_id=p_actor;
  if outgoing is not null then state:=state||jsonb_build_object('blockedMembers',outgoing); end if;
 end if;
 return state;
end $$;

-- Preserve the existing scoped query plans and their page boundaries. All
-- helpers remain invoker-only and inaccessible to public database roles.
alter function public.harmonious_account_snapshot(uuid,jsonb,jsonb,integer)
 rename to harmonious_account_snapshot_base;
create function public.harmonious_account_snapshot(p_actor uuid,p_changes jsonb,
 p_after jsonb default null,p_limit integer default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 select public.harmonious_account_snapshot_base(p_actor,p_changes,p_after,p_limit) ||
  case when p_after is null then public.harmonious_block_state(p_actor,null,true) else '{}'::jsonb end;
$$;

alter function public.harmonious_activity_snapshot(uuid,boolean)
 rename to harmonious_activity_snapshot_base;
create function public.harmonious_activity_snapshot(p_actor uuid,p_open boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 -- The underlying function acquires the shared generation lock. A full
 -- destination already includes account metadata from the same generation.
 result:=public.harmonious_activity_snapshot_base(p_actor,p_open);
 if p_open then return result-'blockedMembers'; end if;
 return result||public.harmonious_block_state(p_actor,null,false);
end $$;

-- A menu can contain drafts from different participants. Check each against
-- both parties' blocks, including earlier versions and references by thread.
create function public.harmonious_blocked_draft(p_draft jsonb)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare
 participant uuid:=(p_draft->>'participantId')::uuid;
 organizer uuid:=(p_draft->>'operatorId')::uuid;
 policy jsonb:=public.harmonious_block_state(participant,organizer,false);
begin
 if policy='{}'::jsonb then return false; end if;
 if policy->'blockedIds' ? participant::text then return true; end if;
 return (
  select public.harmonious_blocked_source(
    jsonb_agg(jsonb_build_array(c->'value',r.content)),policy->'blockedMapIds')
   from jsonb_array_elements(p_draft->'changes') c
   left join public.harmonious_records r on r.kind=c->>'kind' and r.id=c->>'id'
 );
end $$;

alter function public.harmonious_facilitation_snapshot(uuid,boolean,text,jsonb)
 rename to harmonious_facilitation_snapshot_base;
create function public.harmonious_facilitation_snapshot(
 p_actor uuid,p_manager boolean,p_command text,p_input jsonb
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; participant uuid; organizer uuid; drafts jsonb;
begin
 result:=public.harmonious_facilitation_snapshot_base(p_actor,p_manager,p_command,p_input)
  -'blockedMembers';
 if p_command='list' then
  select coalesce(jsonb_agg(d order by n),'[]'::jsonb) into drafts
   from jsonb_array_elements(result->'facilitationDrafts') with ordinality f(d,n)
   where not public.harmonious_blocked_draft(d);
  return jsonb_set(result,'{facilitationDrafts}',drafts)
   ||public.harmonious_block_state(p_actor,null,false);
 end if;
 participant:=(p_input->>'participantId')::uuid;
 organizer:=case when p_actor<>participant then p_actor
   else (result#>>'{facilitationGrants,0,operatorId}')::uuid end;
 return result||public.harmonious_block_state(participant,organizer,false);
end $$;

revoke all on function public.harmonious_block(uuid,uuid,boolean),
 public.harmonious_blocked_source(jsonb,jsonb),public.harmonious_block_delivery(),public.harmonious_block_state(uuid,uuid,boolean),
 public.harmonious_account_snapshot(uuid,jsonb,jsonb,integer),
 public.harmonious_activity_snapshot(uuid,boolean),public.harmonious_blocked_draft(jsonb),
 public.harmonious_facilitation_snapshot(uuid,boolean,text,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_block(uuid,uuid,boolean),
 public.harmonious_blocked_source(jsonb,jsonb),public.harmonious_block_delivery(),public.harmonious_block_state(uuid,uuid,boolean),
 public.harmonious_account_snapshot(uuid,jsonb,jsonb,integer),
 public.harmonious_activity_snapshot(uuid,boolean),public.harmonious_blocked_draft(jsonb),
 public.harmonious_facilitation_snapshot(uuid,boolean,text,jsonb) to service_role;
