-- A new wording may compete with an idea-only save, even when its map revision
-- did not change. Count only the affected origins while holding the write lock.
create index harmonious_idea_origin on public.harmonious_records ((content->>'originMapId'))
 where kind='idea';

-- Only the Worker can select this path, after validating the complete batch.
-- All writers still serialize on the same generation row. A newer generation
-- alone need not invalidate an edit with no dependencies outside its own maps.
create function public.harmonious_commit_independent(p_actor uuid,p_generation bigint,p_changes jsonb)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare
 current_generation bigint;
 independent boolean;
begin
 if p_actor is null or not exists(select 1 from auth.users where id=p_actor) then
  raise exception using errcode='PT403', message='Unknown account';
 end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 500 then
  raise exception using errcode='PT400', message='Invalid change batch';
 end if;

 -- Separate statements matter under READ COMMITTED. The dependency checks
 -- need to see any transaction that committed while this lock was waiting.
 select revision into current_generation from public.harmonious_generation where id for update;
 if p_generation is null or p_generation<0 or p_generation>current_generation then
  raise exception using errcode='PT409', message='snapshot_changed';
 end if;
 if p_generation<>current_generation then
  with edits as materialized (
   select c->>'kind' kind,c->>'id' id,c->'value' val,(c->>'expectedRevision')::bigint expected,
          r.revision,r.owner_id,r.content
   from jsonb_array_elements(p_changes) c left join lateral (
    select revision,owner_id,content from public.harmonious_records
    where kind=c->>'kind' and id=c->>'id' limit 1
   ) r on true
  ), maps as materialized (
   select id,val from edits where kind='map'
  ), additions as (
   select val->>'originMapId' origin,count(*) n from edits where kind='idea' and expected=0
   group by val->>'originMapId'
  )
  select not exists(
   select 1 from edits where
    -- A matching retry must return to the Worker for whole-batch replay.
    expected is distinct from coalesce(revision,0) or (revision is not null and owner_id<>p_actor)
    or kind is null or kind not in ('profile','map','idea','definition')
    or kind='profile' and id is distinct from p_actor::text
    or kind='map' and (
     val->>'ownerId' is distinct from p_actor::text
     or val ?| array['deletedAt','questionnaire'] or content ?| array['deletedAt','questionnaire']
     or revision is not null and val->>'visibility' is distinct from content->>'visibility'
    )
    or kind='definition' and (val ? 'copiedFrom' or val->>'authorId' is distinct from p_actor::text)
    or kind='idea' and (
     not exists(select 1 from maps where maps.id=edits.val->>'originMapId')
     or revision is not null and val->>'originMapId' is distinct from content->>'originMapId'
    )
  ) and not exists(
   -- Existing local wording versions are immutable. Every reference must be
   -- local to this map or created in the same batch. Copies and links need
   -- the original visibility and source checks on a fresh account snapshot.
   select 1 from maps m cross join lateral jsonb_array_elements(m.val->'nodes') node
   where node->'parent' is distinct from 'null'::jsonb and (
    node->>'copiedFrom' is not null or (
     not exists(select 1 from edits e where e.kind='idea' and e.id=node->>'ideaId' and e.val->>'originMapId'=m.id)
     and not exists(select 1 from public.harmonious_records i where i.kind='idea' and i.id=node->>'ideaId'
                    and i.owner_id=p_actor and i.content->>'originMapId'=m.id)
    )
   )
  ) and not exists(
   -- Keep these creation limits in sync with adoption.mjs and definitions.mjs.
   select 1 from additions a where a.n+(
    select count(*) from public.harmonious_records where kind='idea' and content->>'originMapId'=a.origin
   )>15000
  ) and case when exists(select 1 from edits where kind='definition' and expected=0) then
   (select count(*) from public.harmonious_records where kind='definition' and owner_id=p_actor)
   +(select count(*) from edits where kind='definition' and expected=0)<=2000
  else true end into independent;

  if independent is not true then
   raise exception using errcode='PT409', message='snapshot_changed';
  end if;
 end if;

 -- Reuse all ownership, revision, atomicity, trigger and audit behavior.
 -- The direct operation ID uses the generation we actually commit against.
 return public.harmonious_commit(p_actor,current_generation,p_changes);
end $$;
revoke all on function public.harmonious_commit_independent(uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.harmonious_commit_independent(uuid,bigint,jsonb) to service_role;
