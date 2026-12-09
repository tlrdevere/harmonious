-- A questionnaire, its answer nodes and consent live in the same map record.
-- AFTER distinguishes a new map from an existing one in the commit RPC's upsert.
create function public.harmonious_check_questionnaire_consent() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  questionnaire jsonb := new.content->'questionnaire';
  previous jsonb;
  state text := questionnaire->>'status';
  acting_context jsonb;
begin
  if tg_op = 'UPDATE' then previous := old.content->'questionnaire'; end if;
  if questionnaire is null and previous is null then return new; end if;
  acting_context := nullif(current_setting('harmonious.acting_context',true),'')::jsonb;
  if acting_context->>'operatorId' is distinct from acting_context->>'participantId'
     or acting_context->>'draftId' is not null then
    raise exception using errcode='PT403',message='Only the map owner can manage questionnaire answers and sharing';
  end if;
  if questionnaire->>'version' is distinct from 'us-pilot-v1'
     or coalesce(state,'') not in ('draft','submitted')
     or new.content->>'mapType' is distinct from 'personal' then
    raise exception using errcode='PT400',message='Invalid questionnaire identity';
  end if;
  if previous->>'status' = 'submitted' and state <> 'submitted' then
    raise exception using errcode='PT409',message='A completed questionnaire cannot return to draft';
  end if;
  if previous->>'status' is distinct from 'submitted' and new.content->>'visibility' is distinct from 'private' then
    raise exception using errcode='PT400',message='Save the questionnaire privately before sharing it';
  end if;
  if state='draft' then
    if jsonb_typeof(questionnaire->'answers') is distinct from 'object'
       or (questionnaire - array['version','status','answers']) <> '{}'::jsonb then
      raise exception using errcode='PT400',message='Invalid questionnaire draft';
    end if;
  elsif (questionnaire - array['version','status']) <> '{}'::jsonb then
    raise exception using errcode='PT400',message='A completed questionnaire stores its answers on its nodes';
  end if;
  return new;
end;
$$;
revoke all on function public.harmonious_check_questionnaire_consent() from public, anon, authenticated;
grant execute on function public.harmonious_check_questionnaire_consent() to service_role;
create trigger harmonious_questionnaire_consent
after insert or update on public.harmonious_records
for each row when (new.kind = 'map')
execute function public.harmonious_check_questionnaire_consent();
