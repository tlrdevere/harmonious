-- Reports never enter a workspace, a pair's history, an export or Activity.
-- The Worker verifies membership, reviewer assignment and the exact preview.
create table public.harmonious_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  admin_id uuid not null references auth.users(id) on delete cascade,
  direct_consent boolean not null default false,
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  evidence jsonb not null check (jsonb_typeof(evidence)='object' and octet_length(evidence::text)<=32768),
  created_at timestamptz not null default now(),
  unique(reporter_id,admin_id,fingerprint),
  check (reporter_id<>author_id and admin_id<>reporter_id),
  check (direct_consent=(admin_id=author_id))
);
create index harmonious_reports_created on public.harmonious_reports(created_at);
create index harmonious_reports_inbox on public.harmonious_reports(admin_id,created_at,id);
create index harmonious_reports_author on public.harmonious_reports(author_id);
alter table public.harmonious_reports enable row level security;
revoke all on public.harmonious_reports from public,anon,authenticated,service_role;
grant select,insert,delete on public.harmonious_reports to service_role;

-- A separate, service-only cleanup call can be scheduled by the operator.
-- Never return expired evidence, even when scheduled cleanup has not run.
create function public.harmonious_purge_reports() returns void
language sql volatile security invoker set search_path='' as $$
  delete from public.harmonious_reports where created_at<=now()-interval '30 days';
$$;
revoke all on function public.harmonious_purge_reports() from public,anon,authenticated;
grant execute on function public.harmonious_purge_reports() to service_role;

-- Re-evaluate for each item at preview, submission, review and removal.
-- A member cannot suppress moderation by blocking the admin. Keep a
-- facilitator away from reports about records they helped enter.
create function public.harmonious_can_review(p_reviewer uuid,p_reporter uuid,p_author uuid,p_target jsonb)
returns boolean language sql stable security invoker set search_path='' as $$
  select p_reviewer<>p_reporter
    and exists(select 1 from public.harmonious_records where kind='profile' and id=p_reviewer::text)
    and not exists(select 1 from public.harmonious_facilitation_audit
      where participant_id=p_author and p_reviewer in (operator_id,entered_by)
        and ((kind='map' and record_id=p_target->>'mapId') or
             (kind='discussion' and record_id=p_target->>'id')));
$$;
revoke all on function public.harmonious_can_review(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_can_review(uuid,uuid,uuid,jsonb) to service_role;

create function public.harmonious_report(p_actor uuid,p_command text,p_input jsonb)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare
  author uuid;
  admin uuid;
  generation bigint;
  payload jsonb;
  submitted uuid;
  result jsonb;
begin
  if not exists(select 1 from public.harmonious_records where kind='profile' and owner_id=p_actor) then
    raise exception using errcode='PT403',message='Unknown account';
  end if;
  if p_command<>'available' then perform public.harmonious_purge_reports(); end if;
  if p_command='submit' then
    -- Sharing, blocking or editing may have changed since the Worker read
    -- the selected item. Recheck under the same lock as application writes.
    select revision into generation from public.harmonious_generation where id for update;
    if generation is distinct from (p_input->>'generation')::bigint then
      raise exception using errcode='PT409',message='snapshot_changed';
    end if;
    payload:=p_input->'evidence';
    author:=(payload#>>'{author,id}')::uuid;
    if author is null or author=p_actor or payload#>>'{reporter,id}' is distinct from p_actor::text
       or not exists(select 1 from public.harmonious_records where owner_id=author and
          ((payload#>>'{target,kind}'='node' and kind='map' and id=payload#>>'{target,mapId}') or
           (payload#>>'{target,kind}'='discussion' and kind='discussion' and id=payload#>>'{target,id}'))) then
      raise exception using errcode='PT403',message='Invalid report subject';
    end if;
  elsif p_command='available' then
    author:=(p_input->>'authorId')::uuid;
  end if;
  if p_command in ('available','submit') then
    admin:=(p_input->>'adminId')::uuid;
    -- The admin can still read existing evidence and reports *about* a
    -- blocked member. Someone the admin blocked cannot send new notes.
    if exists(select 1 from public.harmonious_blocks where blocker_id=admin and blocked_id=p_actor)
       or public.harmonious_can_review(admin,p_actor,author,coalesce(payload->'target',p_input->'target')) is not true then
      return jsonb_build_object('available',false);
    end if;
    if p_command='available' then return jsonb_build_object('available',true); end if;
    if (p_input->'sendToAuthor') is distinct from to_jsonb(admin=author) then
      raise exception using errcode='PT403',message='Confirm the report recipient';
    end if;
    select id into submitted from public.harmonious_reports
      where reporter_id=p_actor and admin_id=admin and fingerprint=p_input->>'proof';
    if submitted is null then
      if (select count(*) from public.harmonious_reports
          where reporter_id=p_actor and created_at>now()-interval '1 hour')>=10 then
        return jsonb_build_object('limited',true);
      end if;
      insert into public.harmonious_reports(reporter_id,author_id,admin_id,direct_consent,fingerprint,evidence)
        values(p_actor,author,admin,admin=author,p_input->>'proof',payload) returning id into submitted;
    end if;
    return jsonb_build_object('submitted',true);
  elsif p_command='queue' then
    -- Direct feedback to the reported admin always carries explicit consent.
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'createdAt',created_at,'evidence',evidence,'direct',direct_consent)
      order by created_at,id),'[]'::jsonb) into result from (
        select id,created_at,evidence,direct_consent from public.harmonious_reports
        where admin_id=p_actor and created_at>now()-interval '30 days'
          and (not (p_input ? 'after') or (created_at,id)>
            ((p_input#>>'{after,createdAt}')::timestamptz,(p_input#>>'{after,id}')::uuid))
          and public.harmonious_can_review(p_actor,reporter_id,author_id,evidence->'target')
        order by created_at,id limit 51
      ) pending;
    return jsonb_build_object('items',result);
  elsif p_command in ('resolve','acknowledge') then
    delete from public.harmonious_reports where id=(p_input->>'id')::uuid and admin_id=p_actor
      and direct_consent=(p_command='acknowledge')
      and public.harmonious_can_review(p_actor,reporter_id,author_id,evidence->'target');
    return jsonb_build_object('removed',found);
  end if;
  raise exception using errcode='PT400',message='Unknown report operation';
end $$;
revoke all on function public.harmonious_report(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_report(uuid,text,jsonb) to service_role;
