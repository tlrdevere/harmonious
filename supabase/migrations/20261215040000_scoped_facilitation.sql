-- The Worker derives the organizer flag from the verified session. Only its
-- database role may request names, review drafts or prepare delegated writes.
create index harmonious_facilitation_grants_operator
 on public.harmonious_facilitation_grants(operator_id,participant_id);
create index harmonious_facilitation_drafts_operator
 on public.harmonious_facilitation_drafts(operator_id,participant_id);

create function public.harmonious_profile_names(p_ids text[]) returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',content->>'name') order by id),'[]')
 from public.harmonious_records where kind='profile' and id=any(p_ids);
$$;

-- A previously shared questionnaire can become private after drafting. Check
-- both the submitted and saved versions, including history and thread sources,
-- without putting the questionnaire answers into a list of drafts.
create function public.harmonious_protected_draft(p_changes jsonb) returns boolean
language sql stable security invoker set search_path='' as $$
 with edits as materialized (
  select c->>'kind' as kind,c->'value' as proposed,r.content as previous
  from jsonb_array_elements(p_changes) c
  left join public.harmonious_records r on r.kind=c->>'kind' and r.id=c->>'id'
 ), payload as (
  select jsonb_agg(jsonb_build_array(proposed,previous)) as data from edits
 ), thread_ids as (
  select distinct ref #>> '{}' as id from payload,
   lateral jsonb_path_query(data,'$.**.comparisonId ? (@.type() == "string")') ref
 ), sources as (
  select data from payload
  union all
  select r.content from thread_ids t join public.harmonious_records r
   on r.kind='comparison_thread' and r.id=t.id
 )
 select exists(select 1 from edits where kind='map' and
   (previous->'questionnaire' is not null or proposed->'questionnaire' is not null))
 or exists(
  select 1 from sources s cross join lateral public.harmonious_map_refs(s.data) ref
  join public.harmonious_records r on r.kind='map' and r.id=ref
  where r.content ? 'questionnaire' and
   (r.content->>'visibility' is distinct from 'shared' or r.content ? 'deletedAt')
 );
$$;

-- A menu needs only its grants, names and current draft review targets.
-- A delegated edit needs the represented participant's validation context,
-- one permission, at most one draft and the exact operation for retry checks.
create function public.harmonious_facilitation_snapshot(
 p_actor uuid,p_manager boolean,p_command text,p_input jsonb
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 participant uuid;
 permission public.harmonious_facilitation_grants%rowtype;
 grants jsonb;
 drafts jsonb;
 operations jsonb:='[]';
 changes jsonb:='[]';
 base jsonb;
begin
 if p_actor is null or not exists(select 1 from auth.users where id=p_actor) then
  raise exception using errcode='PT403',message='Unknown account';
 end if;
 if p_command='list' then
  participant:=null;
 else
  participant:=(p_input->>'participantId')::uuid;
  if participant is null or p_command is null or p_command not in
    ('workspace','record','draft','comparison','approve','decline','withdraw','grant','revoke') then
   raise exception using errcode='PT400',message='Invalid facilitation request';
  end if;
  select * into permission from public.harmonious_facilitation_grants where participant_id=participant;
  if (
   (p_manager is true and p_command='grant') or
   ((p_actor=participant and p_command in ('approve','decline','revoke') or
      p_manager is true and permission.operator_id=p_actor) and
     (p_command='revoke' or permission.active and permission.version::text=p_input->>'grantVersion'))
  ) is not true then
   raise exception using errcode='PT403',message='Facilitation permission ended or changed';
  end if;
 end if;

 select coalesce(jsonb_agg(jsonb_build_object('participantId',participant_id,'operatorId',operator_id,
  'version',version,'active',active,'at',at,'method',method) order by at,participant_id),'[]') into grants
 from public.harmonious_facilitation_grants
 where (participant_id=p_actor or (p_manager and operator_id=p_actor))
   and (participant is null or participant_id=participant);

 with eligible as materialized (
  select d.* from public.harmonious_facilitation_drafts d
  where (d.participant_id=p_actor or (p_manager and d.operator_id=p_actor and exists(
   select 1 from public.harmonious_facilitation_grants g
   where g.participant_id=d.participant_id and g.operator_id=p_actor and g.active
  ))) and (p_command='list' or (p_command in ('approve','decline','withdraw')
            and d.id=p_input->>'draftId' and d.participant_id=participant))
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'participantId',participant_id,
  'operatorId',operator_id,'grantVersion',grant_version,'version',version,
  'changes',case when p_command in ('list','approve') then eligible.changes else '[]'::jsonb end,
  'state',state,'at',at,'endedAt',ended_at,'endedBy',ended_by) order by at,id),'[]') into drafts
 from eligible where p_command<>'list' or not public.harmonious_protected_draft(eligible.changes);

 base:=jsonb_build_object('revision',(select revision from public.harmonious_generation where id),'records','[]'::jsonb);
 if p_command='list' then
  with keys as (
   select 'profile' as kind,p_actor::text as id,p_actor as owner_id
   union
   select 'profile',person,person::uuid from jsonb_array_elements(grants) g,
    lateral (values (g->>'operatorId'),(g->>'participantId')) people(person)
   union
   select c->>'kind',c->>'id',(d->>'participantId')::uuid
   from jsonb_array_elements(drafts) d, lateral jsonb_array_elements(d->'changes') c
   where c->>'kind' in ('map','discussion')
  )
  select base||jsonb_build_object('records',coalesce(jsonb_agg(jsonb_build_object(
    'kind',r.kind,'id',r.id,'ownerId',r.owner_id,'revision',r.revision,'value',r.content
   ) order by r.kind,r.id),'[]')) into base
  -- JSON arrays have estimated cardinalities. Look up each unique key
  -- directly so a small menu cannot cause a hash join over every record.
  from keys k cross join lateral (
   select * from public.harmonious_records r
   where r.kind=k.kind and r.id=k.id and r.owner_id=k.owner_id
   limit 1
  ) r;
 else
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'operatorId',operator_id,
    'request',request)),'[]') into operations
  from public.harmonious_facilitation_operations
  where id=p_input->>'operationId' and operator_id=p_actor
    and request#>>'{input,participantId}'=participant::text;

  if p_command='approve' then
   changes:=coalesce(drafts#>'{0,changes}','[]'::jsonb);
  elsif p_command in ('record','draft') and jsonb_typeof(p_input->'changes')='array' then
   changes:=p_input->'changes';
   if jsonb_array_length(changes)>30 then
    raise exception using errcode='PT400',message='Choose one contribution to record';
   end if;
  end if;
  if p_command='grant' then
   if exists(select 1 from public.harmonious_records where kind='profile' and id=participant::text) then
    base:=base||jsonb_build_object('records',jsonb_build_array(jsonb_build_object('kind','profile','id',participant)));
   elsif p_input->'checkCapacity'='true'::jsonb then
    base:=public.harmonious_account_snapshot(participant,'[]'::jsonb);
   end if;
  elsif p_command in ('workspace','record','draft','approve','comparison') then
   base:=public.harmonious_account_snapshot(participant,changes);
   if changes<>'[]'::jsonb and public.harmonious_protected_draft(changes) then
    base:=base||jsonb_build_object('protectedDraft',true);
   end if;
  end if;
 end if;
 return base||jsonb_build_object('facilitationGrants',grants,'facilitationDrafts',drafts,'facilitationOperations',operations);
end $$;

revoke all on function public.harmonious_profile_names(text[]),public.harmonious_protected_draft(jsonb),
 public.harmonious_facilitation_snapshot(uuid,boolean,text,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_profile_names(text[]),public.harmonious_protected_draft(jsonb),
 public.harmonious_facilitation_snapshot(uuid,boolean,text,jsonb) to service_role;
