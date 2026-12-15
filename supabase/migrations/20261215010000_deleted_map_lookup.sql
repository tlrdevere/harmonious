-- Look up only IDs referenced by the incoming record or its saved parents.
-- The partial index excludes all active maps, including private libraries.
create index harmonious_deleted_map_ids on public.harmonious_records (id)
 where kind='map' and content ? 'deletedAt';

-- Lax JSONPath unwraps arrays at both the filter and the equality test in
-- the previous predicate. [*] followed by the type filter preserves that
-- behavior without treating numbers or booleans as string IDs.
create function public.harmonious_map_refs(payload jsonb) returns setof text
language sql immutable strict parallel safe security invoker set search_path='' rows 4 as $$
 select distinct ref #>> '{}'
 from (values
  ('$.**.mapId[*] ? (@.type() == "string")'::jsonpath),
  ('$.**.aMapId[*] ? (@.type() == "string")'),
  ('$.**.bMapId[*] ? (@.type() == "string")'),
  ('$.**.originMapId[*] ? (@.type() == "string")'),
  ('$.**.sourceMapId[*] ? (@.type() == "string")'),
  ('$.**.targetMapId[*] ? (@.type() == "string")')
 ) fields(path)
 cross join lateral jsonb_path_query(payload,fields.path) ref;
$$;
revoke all on function public.harmonious_map_refs(jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_map_refs(jsonb) to service_role;

-- Preserve the existing trigger, grants and owner-only tombstone rules.
create or replace function public.harmonious_check_map_deletion() returns trigger
language plpgsql security invoker set search_path='' as $$
declare previous jsonb; context jsonb; references_json jsonb; parent jsonb; referenced_ids text[];
begin
 if new.kind='map' then
  select content into previous from public.harmonious_records where kind='map' and id=new.id;
  if previous ? 'deletedAt' then raise exception using errcode='PT409',message='This map was deleted'; end if;
  if new.content ? 'deletedAt' then
   context:=nullif(current_setting('harmonious.acting_context',true),'')::jsonb;
   if previous is null or new.content->>'visibility' is distinct from 'private'
      or jsonb_typeof(new.content->'deletedAt') is distinct from 'string'
      or (new.content-array['deletedAt','visibility']) is distinct from (previous-'visibility')
      or context->>'method' is distinct from 'direct'
      or context->>'operatorId' is distinct from new.owner_id::text
      or context->>'participantId' is distinct from new.owner_id::text
      or context->>'draftId' is not null then
    raise exception using errcode='PT403',message='Only the owner can delete a saved map directly';
   end if;
   if not isfinite((new.content->>'deletedAt')::timestamptz) then raise exception using errcode='PT400',message='Invalid deletion date';end if;
  end if;
  return new;
 end if;
 if new.kind in ('profile','definition') or new.kind='endorsement' and new.content->>'status'<>'active' then return new;end if;
 references_json:=new.content;
 if new.content ? 'comparisonId' then
  select content into parent from public.harmonious_records where kind='comparison_thread' and id=new.content->>'comparisonId';
  references_json:=jsonb_build_array(references_json,parent);
 end if;
 if new.content ? 'proposalId' then
  select content into parent from public.harmonious_records where kind='comparison' and id=new.content->>'proposalId';
  references_json:=jsonb_build_array(references_json,parent);
 end if;

 referenced_ids:=array(select public.harmonious_map_refs(references_json));
 if exists(
  select 1 from public.harmonious_records m
  where m.kind='map' and m.content ? 'deletedAt' and m.id=any(referenced_ids)
 ) then raise exception using errcode='PT409',message='A source map was deleted';end if;
 return new;
end $$;
