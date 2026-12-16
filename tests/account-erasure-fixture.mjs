// Disposable PGlite only. This exercises dependencies on a one-column fake
// auth.users table. Production would need a separately verified Auth Admin step.
import {PGlite} from '@electric-sql/pglite';
import {visibleDiscussions} from '../worker/account-policy.mjs';
import {preserveMapContent} from './account-erasure-content.mjs';

// A surviving pair can cite a third person's map. Follow the same reply,
// history and standstill dependencies as the Worker. Treat all remaining maps
// as available here so privacy settings never cause unrelated deletions.
async function retireCitations(db){
  const cited=(await db.query(`select content from harmonious_records where kind='comparison_thread'
    and id not in (select id from retiring_records where kind='comparison_thread')
    and id in (select content->>'comparisonId' from harmonious_records where kind='discussion'
      and exists(select 1 from harmonious_map_refs(content) ref
        where ref in (select id from retiring_records where kind='map')))`)).rows;
  if(!cited.length)return;
  const removed=new Set((await db.query("select id from retiring_records where kind='map'")).rows.map(r=>r.id));
  const maps=(await db.query("select id, 'shared' as visibility from harmonious_records where kind='map'")).rows;
  const ids=new Set(maps.map(m=>m.id));
  for(const {content:thread} of cited){
    const discussions=(await db.query(`select content from harmonious_records
      where kind='discussion' and content->>'comparisonId'=$1`,[thread.id])).rows.map(r=>r.content);
    const full={maps,discussions,comparisonThreads:[thread]};
    const kept=new Set(visibleDiscussions(full,thread.participants[0],[thread],ids,removed).map(r=>r.id));
    const gone=discussions.filter(r=>!kept.has(r.id)).map(r=>r.id);
    await db.query("insert into retiring_records select 'discussion',unnest($1::text[])",[gone]);
  }
}

// Operation replay, old drafts and both sides of an audit entry can contain
// copies of a record even when its author and operator are surviving accounts.
async function removeFacilitation(db,actorId){
  const ids=new Set([actorId,...(await db.query('select id from retiring_records')).rows.map(r=>r.id)]);
  function references(value,key){
    if(typeof value==='string')return /^(id|.*Id|.*Ids|.*_id|ended_by|entered_by)$/.test(key)&&ids.has(value);
    if(Array.isArray(value))return value.some(v=>references(v,key));
    return value&&typeof value==='object'&&Object.entries(value).some(([k,v])=>references(v,k));
  }
  for(const table of ['harmonious_facilitation_drafts','harmonious_facilitation_audit','harmonious_facilitation_operations']){
    const rows=(await db.query(`select * from ${table}`)).rows.filter(r=>references(r));
    if(!rows.length)continue;
    await db.query(`delete from ${table} where id::text=any($1::text[])`,[rows.map(r=>String(r.id))]);
    for(const row of rows)if(row.operation_id||row.changes)ids.add(row.operation_id||row.id);
  }
  await db.query('delete from harmonious_facilitation_grants where $1 in (participant_id,operator_id)',[actorId]);
}

async function removeActivity(db,actorId){
  await db.query(`create temporary table retiring_events on commit drop as
    select id from harmonious_activity_events where $1 in (author_id,recorder_id)
      or (record_kind,record_id) in (select kind,id from retiring_records)
      or comparison_id in (select id from retiring_records where kind='comparison_thread')
      or source_map_id in (select id from retiring_records where kind='map')`,[actorId]);
  await db.query(`delete from harmonious_activity_recipients
    where recipient_id=$1 or event_id in (select id from retiring_events)`,[actorId]);
  await db.exec('delete from harmonious_activity_events where id in (select id from retiring_events)');
  await db.query(`delete from harmonious_activity_mutes where recipient_id=$1
    or comparison_id in (select id from retiring_records where kind='comparison_thread')`,[actorId]);
}

export async function eraseAccount(db,actorId){
  if(!(db instanceof PGlite))throw Error('This rehearsal requires a disposable PGlite fixture.');
  return db.transaction(async tx=>{
    await tx.exec('reset role; select revision from harmonious_generation where id for update');
    if(!(await tx.query('select id from auth.users where id=$1',[actorId])).rows.length){
      await tx.exec('set role service_role');
      return false;
    }
    // Capture dependencies before detaching copies. A peer can own the thread,
    // its proposals and replies, or a co-sign on someone else's linked node.
    await tx.query(`create temporary table retiring_records on commit drop as
      with owned as (select kind,id from harmonious_records where owner_id=$1::uuid),
      pairs as (
        select kind,id from harmonious_records where kind in ('comparison_thread','comparison') and (
          content->'participants' ? $1::text
          or content->>'aMapId' in (select id from owned where kind='map')
          or content->>'bMapId' in (select id from owned where kind='map'))
      )
      select * from owned union select * from pairs union
      select kind,id from harmonious_records where
        (kind in ('discussion','argument_node','argument_edge') and (
          content->>'comparisonId' in (select id from pairs where kind='comparison_thread')
          or content->>'proposalId' in (select id from pairs where kind='comparison')))
        or (kind='endorsement' and (
          content->>'sourceMapId' in (select id from owned where kind='map')
          or exists(select 1 from jsonb_array_elements(content->'entries') entry
            where entry->>'ideaId' in (select id from owned where kind='idea'))))`,[actorId]);
    await retireCitations(tx);
    await preserveMapContent(tx,actorId);
    await removeFacilitation(tx,actorId);
    await removeActivity(tx,actorId);
    await tx.exec(`delete from harmonious_records where (kind,id) in (select kind,id from retiring_records);
      update harmonious_generation set revision=revision+1 where id`);
    await tx.query('delete from auth.users where id=$1',[actorId]);
    await tx.exec('set role service_role');
    return true;
  });
}
