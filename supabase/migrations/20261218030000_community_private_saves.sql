-- A member's private edit should survive another author's unrelated save.
-- Keep the regular generation for paging, dependent actions and old clients.
-- Bind the optional second check to the ENTIRE single-page validation input
-- (including conflict markers, signer state, roster and questionnaire setting).
-- Never hash just the edited map or use a partial page to justify a write.
create or replace function public.harmonious_community_workspace(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,
 p_changes jsonb default '[]',p_after jsonb default null,p_limit integer default 1000
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 view_data jsonb;
begin
 view_data:=public.harmonious_community_workspace_base(
   p_actor,p_community,p_membership,p_permission_revision,p_changes,p_after,p_limit
 ) || jsonb_build_object('questionnaireSetting',coalesce((
   select jsonb_build_object('version',q.version,'enabled',
     q.enabled and public.harmonious_questionnaire_offered(q.version),'revision',q.revision)
   from public.harmonious_community_questionnaires q where q.community_id=p_community
 ),'{"version":"us-pilot-v1","enabled":false,"revision":0}'::jsonb));
 if p_after is null and view_data->'next'='null'::jsonb
    and exists(select from jsonb_array_elements(p_changes) x where x->>'kind'='map')
    and not exists(
      select from jsonb_array_elements(p_changes) x
      where coalesce(x->>'kind','') not in ('map','idea')
         or (x->>'kind'='map' and (
              x#>>'{value,visibility}' is distinct from 'private'
              or x#>>'{value,ownerId}' is distinct from p_membership::text
              or x->'value' ?| array['questionnaire','philosophyNodes']
              or exists(select from jsonb_array_elements(
                   case when jsonb_typeof(x#>'{value,nodes}')='array' then x#>'{value,nodes}' else '[]' end
                 ) n where n->>'copiedFrom' is not null or coalesce(n->>'reuseMode','original')<>'original'))))
 then
  view_data:=view_data||jsonb_build_object('privateWitness',
    encode(sha256(convert_to((view_data-'revision')::text,'UTF8')),'hex'));
 end if;
 return view_data;
end $$;

-- Only the Worker receives a witness. In order to reuse its validation,
-- reacquire the standard locks, then reread the same authorized projection.
-- The original transaction still checks each record revision and ownership,
-- rejects mixed audiences and applies the complete batch atomically.
create function public.harmonious_community_save_private(
 p_actor uuid,p_community uuid,p_membership uuid,p_permission_revision bigint,
 p_revision bigint,p_changes jsonb,p_witness text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 fresh jsonb;
 current_version bigint;
begin
 if p_witness is null or p_witness !~ '^[0-9a-f]{64}$' or p_revision is null then
  raise exception using errcode='PT400',message='Invalid save check';
 end if;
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
 current_version:=public.harmonious_community_version(p_actor,p_community);
 if current_version is distinct from p_revision then
  fresh:=public.harmonious_community_workspace(p_actor,p_community,p_membership,
    p_permission_revision,p_changes,null,1000);
  if fresh->>'privateWitness' is distinct from p_witness or
     (fresh->>'revision')::bigint is distinct from current_version then
   raise exception using errcode='PT409',message='snapshot_changed';
  end if;
 end if;
 return public.harmonious_community_save(p_actor,p_community,p_membership,
   p_permission_revision,current_version,p_changes);
end $$;

revoke all on function public.harmonious_community_save_private(uuid,uuid,uuid,bigint,bigint,jsonb,text)
 from public,anon,authenticated;
grant execute on function public.harmonious_community_save_private(uuid,uuid,uuid,bigint,bigint,jsonb,text)
 to service_role;
