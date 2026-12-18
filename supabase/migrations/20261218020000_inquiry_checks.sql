-- Optional questions and understanding checks. Preserve all existing rows,
-- v4–7 catalogs, target snapshots, reply placement and invoker privileges.
-- Only v8 introduces restatements and their author's explicit feedback.
create or replace function public.harmonious_argument_options(c jsonb, action_name text, grammar_version jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $$
begin
 if grammar_version='8'::jsonb then
  if c->>'targetType'='node' and action_name='request_reason' then
   return $catalog$[{"id":"reason","label":"A reason","helper":"","group":"Choices"},
     {"id":"source","label":"Evidence or a source","helper":"","group":"Choices"},
     {"id":"assumption","label":"Underlying assumption","helper":"","group":"Choices"},
     {"id":"change_mind","label":"What would change your mind?","helper":"","group":"Choices"},
     {"id":"other","label":"Other","helper":"","group":"Other"}]$catalog$::jsonb;
  elsif c->>'targetType'='node' and action_name='request_explanation' then
   return $catalog$[{"id":"term","label":"A word or term","helper":"","group":"Choices"},
     {"id":"scope","label":"How broadly it applies","helper":"","group":"Choices"},
     {"id":"example","label":"A concrete example","helper":"","group":"Choices"},
     {"id":"exception","label":"An exception","helper":"","group":"Choices"},
     {"id":"understanding","label":"Check my understanding","helper":"","group":"Choices"},
     {"id":"other","label":"Other","helper":"","group":"Other"}]$catalog$::jsonb;
  elsif c->>'targetType'='entry' and c->>'parentAction'='request_explanation' and action_name='respond' then
   return $catalog$[{"id":"accurate","label":"That captures my view","helper":"","group":"Choices"},
     {"id":"partly_accurate","label":"Partly accurate","helper":"","group":"Choices"},
     {"id":"misunderstood","label":"That misses my view","helper":"","group":"Choices"},
     {"id":"unsure","label":"I'm not sure","helper":"","group":"Choices"}]$catalog$::jsonb;
  end if;
  return '[]'::jsonb;
 end if;
 if grammar_version in ('6'::jsonb,'7'::jsonb) then
  if action_name='respond' and c->>'targetType'='entry' and c->>'parentAction'='dispute' then
   return '[{"id":"reply","label":"Reply","helper":"","group":"Choices"}]'::jsonb;
  end if;
  return '[]'::jsonb;
 end if;
 if grammar_version='4'::jsonb then return public.harmonious_interaction_options(c,action_name); end if;
 if grammar_version='5'::jsonb and action_name='dispute' and
   ((c->>'targetType'='node' and c->>'frame' in ('status','action','goal')) or
    (c->>'targetType' in ('edge','inference') and c->>'edgeType' in ('reason','cause','addresses','enables')))
 then return $catalog$[{"id":"factual_basis","label":"Factual basis","helper":"Is the claim accurate and supported by evidence?","group":"What do you dispute?"},{"id":"reasoning","label":"Reasoning","helper":"Does the conclusion follow from the reasons and assumptions?","group":"What do you dispute?"},{"id":"consequences","label":"Consequences","helper":"What results or side effects would follow?","group":"What do you dispute?"},{"id":"feasibility","label":"Feasibility","helper":"Can the proposed action or goal realistically be achieved?","group":"What do you dispute?"}]$catalog$::jsonb; end if;
 return '[]'::jsonb;
end;
$$;

-- A community source must be resolved using membership IDs inside its own
-- space. The community save function still checks the active pair, blocks,
-- visibility and all citations against the final batch. A citation can be
-- created in the same save as the answer that cites it.
create function public.harmonious_community_inquiry_source(
 space_id uuid, r jsonb, previous jsonb, parent jsonb
) returns void language plpgsql stable security invoker set search_path='' as $$
declare
 target_ref jsonb:=r->'target';
 m jsonb:=r->'interaction';
 source_map jsonb;
 source_member uuid;
 node jsonb;
 classification jsonb;
 label text;
 wording jsonb;
 definitions jsonb:='[]';
 fresh jsonb;
begin
 if r->>'action'='respond' then
  if parent->>'status' is distinct from 'active' then
   raise exception using errcode='PT409',message='Conversation target unavailable';
  end if;
  if m->'version' is distinct from '8'::jsonb or target_ref->>'type' is distinct from 'entry'
   or parent->>'comparisonId' is distinct from r->>'comparisonId'
   or parent->>'kind' is distinct from 'interaction' or parent->>'action' is distinct from 'request_explanation'
   or parent#>'{interaction,options}' is distinct from '["understanding"]'::jsonb
   or parent#>>'{interaction,recipientId}' is distinct from r->>'authorId'
   or parent->>'authorId' is distinct from m->>'recipientId' then
   raise exception using errcode='PT400',message='Respond to the original understanding check';
  end if;
  classification:=jsonb_build_object('targetType','entry','frame',null,'edgeType',null,
    'hasSource',false,'parentAction','request_explanation');
  label:='Request explanation';
  wording:=jsonb_build_object('action',parent->>'action','body',parent->>'body','referenceUrl','',
    'version',parent->'version','status',parent->>'status','interaction',parent->'interaction');
 else
  select a.content,a.membership_id,n into source_map,source_member,node from public.harmonious_community_records a
   cross join lateral jsonb_array_elements(a.content->'nodes') n
   where a.community_id=space_id and a.kind='map' and a.id=target_ref->>'mapId'
    and a.membership_id::text=m->>'recipientId' and n->>'id'=target_ref->>'nodeId'
    and n->>'parent' is not null;
  if not found or target_ref->>'type' is distinct from 'node' then
   raise exception using errcode='PT403',message='Select the other person source';
  end if;
  classification:=jsonb_build_object('targetType','node','edgeType',null,'parentAction',null,
    'frame',public.harmonious_node_wording(source_map,node)->>'frame',
    'hasSource',btrim(coalesce(node->>'sourceTitle',''))<>'' or btrim(coalesce(node->>'sourceUrl',''))<>'');
  label:=node->>'title';
  select jsonb_object_agg(field,coalesce(node->>field,'')) into wording
   from unnest(array['title','summary','details','kind','timeScope','sourceTitle','sourceUrl']) field;
  -- Mirror the community reader's projection. The other member sees the
  -- current attachment as version 1, without the map owner's private edits.
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'authorId',content->>'authorId',
    'body',content->>'body','version',1) order by id collate "C"),'[]')
   into definitions from public.harmonious_community_records where community_id=space_id
    and kind='discussion' and content->>'kind'='context' and content->>'status'='active'
    and membership_id=source_member and content->>'authorId'=source_member::text
    and content->'comparisonId'='null'::jsonb
    and content#>>'{target,mapId}'=target_ref->>'mapId' and content->'target'=target_ref;
 end if;
 if m->'classification' is distinct from classification then
  raise exception using errcode='PT409',message='Interaction source classification changed';
 end if;
 fresh:=jsonb_build_array(jsonb_build_object('target',target_ref,'label',label,'wording',wording,'definitions',definitions));
 if previous is null and r->'sourceSnapshots' is distinct from fresh then
  raise exception using errcode='PT409',message='Interaction source wording changed';
 end if;
 if r ? 'reviewedSources' and (previous is null or r->'reviewedSources' is distinct from previous->'reviewedSources')
   and r->'reviewedSources' is distinct from fresh then
  raise exception using errcode='PT409',message='Review current source wording';
 end if;
end;
$$;

create or replace function public.harmonious_check_interaction() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
 community boolean:=tg_table_name='harmonious_community_records';
 writer text;
 r jsonb:=new.content; previous jsonb; metadata jsonb; c jsonb; current_classification jsonb; allowed jsonb; selected jsonb; expected_selected jsonb; expected_signals jsonb; version_record jsonb; thread jsonb; parent jsonb; source_map jsonb; source_node jsonb; recipient text; expected_mode text; ordinal bigint; preserved jsonb; target_ref jsonb; fresh_snapshot jsonb; field text; withdrawal boolean; addressed jsonb; reply_ref jsonb; seen_ids text[]; cursor_record jsonb;
begin
 if new.kind<>'discussion' then return new; end if;
 if r->>'kind' is distinct from 'interaction' then
  if r ? 'interaction' or exists(select 1 from jsonb_array_elements(coalesce(r->'history','[]'::jsonb)) v where v ? 'interaction') then raise exception using errcode='PT400',message='Interaction metadata belongs only to an interaction'; end if;
  return new;
 end if;
 if jsonb_typeof(r->'history') is distinct from 'array' or jsonb_typeof(r->'version') is distinct from 'number' or (r->>'version')::numeric<>jsonb_array_length(r->'history')+1 then raise exception using errcode='PT400',message='Invalid interaction history'; end if;
 if community then
  writer:=new.membership_id::text;
  if tg_op='UPDATE' then previous:=old.content; end if;
  if r->>'action'='respond' then
   select content into parent from public.harmonious_community_records
    where community_id=new.community_id and kind='discussion' and id=r#>>'{target,entryId}';
  end if;
  -- Older community records still use the existing Worker + pair checks.
  -- Include the old row, all versions and replies to a check so a change
  -- of grammar number alone cannot turn feedback into an ordinary answer.
  if coalesce(parent#>'{interaction,options}','[]')<>'["understanding"]'
   and not exists(
    select from jsonb_array_elements(r->'history'||jsonb_build_array(r,previous)) v
    where v#>'{interaction,version}'='8'
     or (v->>'action' in ('request_reason','request_explanation','respond') and
      v#>'{interaction,options}' ?| array['assumption','change_mind','example','exception','understanding',
                                         'accurate','partly_accurate','misunderstood','unsure'])
   ) then return new; end if;
 else
  writer:=new.owner_id::text;
  select content into previous from public.harmonious_records where kind='discussion' and id=new.id;
 end if;
 if previous is null then
  if r->'version'<>'1'::jsonb then raise exception using errcode='PT400',message='New interaction cannot invent history'; end if;
 else
  select coalesce(jsonb_agg(value order by ord),'[]'::jsonb) into preserved from jsonb_array_elements(r->'history') with ordinality v(value,ord) where ord<=(previous->>'version')::bigint;
  if previous->>'kind' is distinct from 'interaction' or previous->>'action' is distinct from r->>'action' or (r->>'version')::numeric<=(previous->>'version')::numeric or preserved is distinct from previous->'history'||jsonb_build_array(previous-'history') or r->'sourceSnapshots' is distinct from previous->'sourceSnapshots' then raise exception using errcode='PT409',message='Earlier interaction history must be preserved'; end if;
 end if;
 for version_record,ordinal in select value,ord from jsonb_array_elements(r->'history'||jsonb_build_array(r)) with ordinality v(value,ord) loop
  if version_record->'version' is distinct from to_jsonb(ordinal) or version_record->>'kind' is distinct from 'interaction' or version_record->>'authorId' is distinct from writer or version_record->'other' is distinct from 'null'::jsonb or version_record ?| array['premise','adoption','reflection','definitionRefs','referenceUrl'] or jsonb_typeof(version_record->'body') is distinct from 'string' or length(version_record->>'body')>10000 or coalesce(version_record->>'status','') not in ('active','withdrawn') then raise exception using errcode='PT400',message='Invalid interaction record'; end if;
  foreach field in array array['id','authorId','comparisonId','kind','target','other','createdAt','layer','action'] loop
   if version_record->field is distinct from r->field then raise exception using errcode='PT409',message='Interaction history preserves identity'; end if;
  end loop;
  metadata:=version_record->'interaction';c:=metadata->'classification';selected:=metadata->'options';
  if jsonb_typeof(metadata) is distinct from 'object' or (select count(*) from jsonb_object_keys(metadata))<>(case when metadata->'version'='7'::jsonb then 9 else 8 end)+(case when metadata ? 'placement' then 1 else 0 end) or not coalesce((metadata->'version'='4'::jsonb or metadata->'version'='8'::jsonb and metadata->>'mode'='inquiry' or metadata->'version'='5'::jsonb and r->>'action'='dispute' or metadata->'version' in ('6'::jsonb,'7'::jsonb) and r->>'action'='respond' and metadata->>'mode'='argument'),false) or coalesce(metadata->>'mode','') not in ('compare','inquiry','argument') or jsonb_typeof(c) is distinct from 'object' or (select count(*) from jsonb_object_keys(c))<>5 or c->>'targetType' is distinct from r->'target'->>'type' or jsonb_typeof(c->'hasSource') is distinct from 'boolean' or jsonb_typeof(selected) is distinct from 'array' then raise exception using errcode='PT400',message='Invalid interaction metadata'; end if;
  if community and metadata->'version' not in ('4'::jsonb,'8'::jsonb) then
   raise exception using errcode='PT400',message='Invalid inquiry version';
  end if;
  -- Questions can gain or lose ordinary choices across edits. A restatement
  -- and the author's feedback on it each retain their original purpose.
  if (metadata->'options'='["understanding"]') is distinct from (r#>'{interaction,options}'='["understanding"]')
   or (r->>'action'='respond' and (metadata->'version'='8') is distinct from (r#>'{interaction,version}'='8')) then
   raise exception using errcode='PT409',message='A check keeps its original type';
  end if;
  if metadata->'version'='8' then
   if not (metadata ?& array['version','mode','options','otherText','reference','recipientId','classification','signals'])
    or not coalesce(
     (r->>'action'='request_reason' and selected ?| array['assumption','change_mind'])
     or (r->>'action'='request_explanation' and selected ?| array['example','exception','understanding'])
     or (r->>'action'='respond' and jsonb_array_length(selected)=1),false)
    or (selected ? 'understanding' and jsonb_array_length(selected)<>1) then
    raise exception using errcode='PT400',message='Invalid inquiry options';
   end if;
   -- Match String.trim() in the client, including non-breaking spaces.
   if selected ?| array['understanding','partly_accurate','misunderstood']
    and btrim(version_record->>'body',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')='' then
    raise exception using errcode='PT400',message='Write the restatement or correction';
   end if;
  end if;
  if metadata ? 'placement' and not coalesce(metadata->'version'='7'::jsonb and jsonb_typeof(metadata->'placement')='string' and metadata->>'placement' in ('right','above','below'),false) then raise exception using errcode='PT400',message='Invalid reply placement'; end if;
  if metadata->'placement' is distinct from r->'interaction'->'placement' then raise exception using errcode='PT409',message='A reply keeps its original placement'; end if;
  if metadata->>'mode' is distinct from r->'interaction'->>'mode' or metadata->>'recipientId' is distinct from r->'interaction'->>'recipientId' or metadata->>'recipientId' is not distinct from writer or metadata->>'recipientId' is null then raise exception using errcode='PT403',message='Interaction recipient and mode cannot change'; end if;
  if (metadata->'version' in ('6'::jsonb,'7'::jsonb) or r->'interaction'->'version' in ('6'::jsonb,'7'::jsonb)) and metadata->'version' is distinct from r->'interaction'->'version' then raise exception using errcode='PT409',message='A reply keeps its original type'; end if;
  if metadata->'version' in ('6'::jsonb,'7'::jsonb) and length(regexp_replace(version_record->>'body','[[:space:]]','','g'))=0 then raise exception using errcode='PT400',message='Write a reply before sending'; end if;
  if metadata->'version'='7'::jsonb then
   reply_ref:=metadata->'replyTo';
   if jsonb_typeof(reply_ref) is distinct from 'object' or (select count(*) from jsonb_object_keys(reply_ref))<>2 or jsonb_typeof(reply_ref->'entryId') is distinct from 'string' or jsonb_typeof(reply_ref->'version') is distinct from 'number' or (reply_ref->>'version')::numeric<1 or (reply_ref->>'version')::numeric<>trunc((reply_ref->>'version')::numeric) or reply_ref->>'entryId'=r->>'id' then raise exception using errcode='PT400',message='Invalid reply target'; end if;
   if reply_ref is distinct from r->'interaction'->'replyTo' then raise exception using errcode='PT409',message='A reply keeps its original target'; end if;
   select content into addressed from public.harmonious_records where kind='discussion' and id=reply_ref->>'entryId';
   if addressed is null or addressed->>'comparisonId' is distinct from r->>'comparisonId' or not coalesce(addressed->>'id'=r->'target'->>'entryId' or addressed->>'kind'='interaction' and addressed->>'action'='respond' and addressed->'target'->>'entryId'=r->'target'->>'entryId',false) or not exists(select 1 from jsonb_array_elements(addressed->'history'||jsonb_build_array(addressed)) v where v->'version'=reply_ref->'version') then raise exception using errcode='PT400',message='Choose a contribution in this dispute'; end if;
   if previous is null and (addressed->>'status' is distinct from 'active' or addressed->'version' is distinct from reply_ref->'version') then raise exception using errcode='PT409',message='The reply target changed or was withdrawn'; end if;
   seen_ids:=array[r->>'id'];cursor_record:=addressed;
   while cursor_record->'interaction'->'version'='7'::jsonb loop
    if cursor_record->>'id'=any(seen_ids) then raise exception using errcode='PT400',message='Reply targets cannot form a cycle'; end if;
    seen_ids:=array_append(seen_ids,cursor_record->>'id');
    select content into cursor_record from public.harmonious_records where kind='discussion' and id=cursor_record->'interaction'->'replyTo'->>'entryId';
   end loop;
  end if;
  expected_mode:=case when r->>'action' in ('endorse','disagree','decline') then 'compare' when r->>'action' in ('request_reason','request_explanation','propose_alternative','offer_reason') then 'inquiry' when r->>'action'='dispute' then 'argument' when r->>'action'='respond' then metadata->>'mode' else null end;
  if expected_mode is null or metadata->>'mode'<>expected_mode then raise exception using errcode='PT400',message='Choose an interaction for this mode'; end if;
  allowed:=public.harmonious_argument_options(c,r->>'action',metadata->'version');
  select coalesce(jsonb_agg(value->'id' order by ord),'[]'::jsonb) into expected_selected from jsonb_array_elements(allowed) with ordinality v(value,ord) where selected @> jsonb_build_array(value->>'id');
  select coalesce(jsonb_agg(jsonb_build_object('optionId',value->>'id','tag',value->>'signal') order by ord),'[]'::jsonb) into expected_signals from jsonb_array_elements(allowed) with ordinality v(value,ord) where selected @> jsonb_build_array(value->>'id') and value ? 'signal';
  if selected is distinct from expected_selected or metadata->'signals' is distinct from expected_signals then raise exception using errcode='PT400',message='Interaction options and signals must match the source'; end if;
  if (r->>'action'='respond' and jsonb_array_length(selected)<>1) or (r->>'action'='dispute' and jsonb_array_length(selected)=0) then raise exception using errcode='PT400',message='Choose a response outcome or dispute option'; end if;
  if jsonb_typeof(metadata->'otherText') is distinct from 'string' or length(metadata->>'otherText')>10000 or (not (selected @> '["other"]'::jsonb) and metadata->>'otherText'<>'') then raise exception using errcode='PT400',message='Invalid Other text'; end if;
 end loop;
 withdrawal:=coalesce(previous->>'status'='active' and r->>'status'='withdrawn' and (r-array['status','version','updatedAt','history'])=(previous-array['status','version','updatedAt','history']) and (r->>'version')::bigint=(previous->>'version')::bigint+1,false);
 if withdrawal then return new; end if;
 if r->>'action'='dispute' and r->'interaction'->'version'='4'::jsonb and exists(select 1 from jsonb_array_elements(r->'history') v where v->'interaction'->'version'='5'::jsonb) then raise exception using errcode='PT409',message='Refresh Harmonious and choose the current dispute categories'; end if;
 metadata:=r->'interaction';target_ref:=r->'target';
 if community then
  perform public.harmonious_community_inquiry_source(new.community_id,r,previous,parent);
  return new;
 end if;
 current_classification:=public.harmonious_interaction_classification(target_ref);
 if metadata->'classification' is distinct from current_classification or current_classification is null then raise exception using errcode='PT409',message='Interaction source classification changed'; end if;
 select content into thread from public.harmonious_records where kind='comparison_thread' and id=r->>'comparisonId';
 if target_ref->>'type' in ('entry','inference') then
  select content into parent from public.harmonious_records where kind='discussion' and id=target_ref->>'entryId';recipient:=parent->>'authorId';
  if r->>'action'='respond' then
   if (metadata->'version'='8') is distinct from coalesce(parent#>'{interaction,options}'='["understanding"]',false)
    or (metadata->'version'='8' and (parent->>'status' is distinct from 'active'
      or parent->>'comparisonId' is distinct from r->>'comparisonId')) then
    raise exception using errcode='PT400',message='Respond to the original understanding check';
   end if;
   if metadata->'version' in ('6'::jsonb,'7'::jsonb) then
    if target_ref->>'type' is distinct from 'entry' or parent->>'kind' is distinct from 'interaction' or parent->>'action' is distinct from 'dispute' or parent->>'status' is distinct from 'active' or parent->'interaction'->>'mode' is distinct from 'argument' or parent->>'comparisonId' is distinct from r->>'comparisonId' or not (writer=parent->>'authorId' or writer=parent->'interaction'->>'recipientId') then raise exception using errcode='PT403',message='Only the two dispute participants can reply to an active dispute'; end if;
    recipient:=case when writer=parent->>'authorId' then parent->'interaction'->>'recipientId' else parent->>'authorId' end;
   else
   if target_ref->>'type'<>'entry' or parent->>'kind' is distinct from 'interaction' or parent->>'action' not in ('request_reason','request_explanation','propose_alternative','offer_reason','dispute') or parent->'interaction'->>'recipientId' is distinct from writer or parent->'interaction'->>'mode' is distinct from metadata->>'mode' then raise exception using errcode='PT403',message='Only the intended recipient can respond in the original mode'; end if;
   end if;
  elsif parent->>'kind' is distinct from 'argument' or parent->>'action' is distinct from 'reason' then raise exception using errcode='PT403',message='Choose a source node or connection'; end if;
 else
  select content into source_map from public.harmonious_records where kind='map' and id=target_ref->>'mapId';recipient:=source_map->>'ownerId';
  if r->>'action'='respond' then raise exception using errcode='PT400',message='Respond to an interaction'; end if;
  if target_ref->>'type'='node' and not exists(select 1 from jsonb_array_elements(source_map->'nodes') n where n->>'id'=target_ref->>'nodeId' and n->>'parent' is not null) then raise exception using errcode='PT400',message='Choose an ordinary node'; end if;
 end if;
 if recipient is null or recipient=writer or metadata->>'recipientId' is distinct from recipient then raise exception using errcode='PT403',message='Select the other person source or response'; end if;
 if metadata->'reference' is distinct from public.harmonious_interaction_reference(metadata->'reference'->'target',thread) then raise exception using errcode='PT409',message='Referenced node snapshot changed'; end if;
 fresh_snapshot:=jsonb_build_array(public.harmonious_interaction_snapshot(target_ref));
 if previous is null and (r->'sourceSnapshots' is distinct from fresh_snapshot or fresh_snapshot @> '[null]'::jsonb) then raise exception using errcode='PT409',message='Interaction source wording changed'; end if;
 if r ? 'reviewedSources' and (previous is null or r->'reviewedSources' is distinct from previous->'reviewedSources') and r->'reviewedSources' is distinct from fresh_snapshot then raise exception using errcode='PT409',message='Review current source wording'; end if;
 return new;
end;
$$;

revoke all on function public.harmonious_check_interaction() from public,anon,authenticated;
grant execute on function public.harmonious_check_interaction() to service_role;

create trigger harmonious_community_inquiry_identity
 before insert or update of content on public.harmonious_community_records
 for each row when (new.kind='discussion' and new.content->>'kind'='interaction')
 execute function public.harmonious_check_interaction();

revoke all on function public.harmonious_argument_options(jsonb,text,jsonb),
 public.harmonious_community_inquiry_source(uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_argument_options(jsonb,text,jsonb),
 public.harmonious_community_inquiry_source(uuid,jsonb,jsonb,jsonb) to service_role;

-- Match the saved reference shape for a participant-directed contribution
-- creating one cited node. Keep the existing grant and draft checks.
create or replace function public.harmonious_facilitation_scope(changes jsonb,is_draft boolean) returns void
language plpgsql security invoker set search_path='' as $$
declare item jsonb; old_map jsonb; changed_count integer; non_deleted integer; node_change record; discussion jsonb; map_change jsonb; new_node text;
begin
 if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) not between 1 and 30 then raise exception using errcode='PT400',message='Choose one contribution'; end if;
 if not exists(select 1 from jsonb_array_elements(changes) c where c->>'kind' in ('map','discussion','comparison_thread')) then raise exception using errcode='PT400',message='Choose a contribution';end if;
 if (select count(*) from jsonb_array_elements(changes) c where c->>'kind'='map')>1 or (select count(*) from jsonb_array_elements(changes) c where c->>'kind'='discussion')>1 then raise exception using errcode='PT400',message='Record contributions separately'; end if;
 for item in select value from jsonb_array_elements(changes) loop
  if item->>'kind' not in ('map','idea','discussion','comparison_thread') then raise exception using errcode='PT403',message='Unsupported facilitated action'; end if;
  if item->>'kind'='comparison_thread' and (is_draft or jsonb_array_length(changes)<>1) then raise exception using errcode='PT400',message='Open a comparison separately'; end if;
  if item->>'kind'='discussion' then
   discussion:=item->'value';
   if discussion->>'kind' not in ('interaction','standstill','correspondence','counterpart','counterpart_unlink','context') then raise exception using errcode='PT400',message='Unsupported contribution type'; end if;
   if is_draft and (discussion->>'kind'<>'interaction' or discussion->>'status'<>'active' or discussion->>'action' not in ('dispute','respond') or discussion->>'action'='respond' and exists(select 1 from jsonb_array_elements_text(discussion#>'{interaction,options}') o where o<>'reply')) then raise exception using errcode='PT400',message='Decisions require participant direction'; end if;
  end if;
  if item->>'kind'='map' then
   map_change:=item->'value';select content into old_map from public.harmonious_records where kind='map' and id=item->>'id';
   if is_draft and (old_map is null or old_map->'name' is distinct from map_change->'name' or old_map->'visibility' is distinct from map_change->'visibility') then raise exception using errcode='PT400',message='Map creation and sharing require direction'; end if;
   changed_count:=0;non_deleted:=0;
   for node_change in select a as before,b as after from jsonb_array_elements(coalesce(old_map->'nodes','[]')) a full join jsonb_array_elements(map_change->'nodes') b on a->>'id'=b->>'id' where (a-array['ideaId','ideaVersion','reuseMode','copiedFrom']) is distinct from (b-array['ideaId','ideaVersion','reuseMode','copiedFrom']) loop
    changed_count:=changed_count+1;if node_change.after is not null then non_deleted:=non_deleted+1;end if;
    if node_change.before is null then new_node:=node_change.after->>'id';end if;
    if is_draft and (node_change.after is null or node_change.before is not null and node_change.before->'confidence' is distinct from node_change.after->'confidence' or node_change.before is null and node_change.after->'confidence' is distinct from 'null'::jsonb) then raise exception using errcode='PT400',message='Confidence and deletion require direction'; end if;
   end loop;
   if old_map is not null and changed_count>1 and non_deleted>0 then raise exception using errcode='PT400',message='Record each node separately';end if;
   if old_map is not null and not (changed_count>1 and non_deleted=0) and (select count(*) from jsonb_array_elements(coalesce(old_map->'relations','[]')) a full join jsonb_array_elements(coalesce(map_change->'relations','[]')) b on a->>'id'=b->>'id' where a is distinct from b)>1 then raise exception using errcode='PT400',message='Record connections separately';end if;
   if is_draft then
    for node_change in select a as before,b as after from jsonb_array_elements(coalesce(old_map->'relations','[]')) a full join jsonb_array_elements(coalesce(map_change->'relations','[]')) b on a->>'id'=b->>'id' where a is distinct from b loop
     if node_change.before is not null or new_node is null or new_node not in (node_change.after->>'from',node_change.after->>'to') then raise exception using errcode='PT400',message='Connections require participant direction';end if;
    end loop;
   end if;
  end if;
 end loop;
 if map_change is not null and discussion is not null and (new_node is null or not exists(select 1 from jsonb_array_elements(jsonb_build_array(discussion->'other',discussion#>'{interaction,reference,target}')) r where r->>'mapId'=map_change->>'id' and r->>'nodeId'=new_node)) then raise exception using errcode='PT400',message='Record unrelated map and conversation changes separately'; end if;
end $$;
