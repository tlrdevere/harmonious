// Optional PostgreSQL 17 proof using the existing, isolated Docker helper.
// No hosted endpoints, real data or backup jobs. Run from the repository root.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withRecoverySandbox} from './recovery-sandbox.mjs';
import {prepareCommunitySandbox} from './community-sandbox.mjs';

const group=randomUUID();
const actor=()=>({id:randomUUID(),membership:randomUUID()});
const owner=actor(),member=actor();
const create=name=>({action:'create',name,requestId:randomUUID(),nodes:[{frame:'status',title:'Fictional claim'}]});
const commit=(user,change)=>`set role service_role;
  select public.test_commit('${user.id}','${group}','${user.membership}',1,'${JSON.stringify([change])}'::jsonb);`;
const result=await withRecoverySandbox(async ({source:db})=>{
  const {version,race}=await prepareCommunitySandbox(db);
  await db.sql(`insert into auth.users(id) values ('${owner.id}'),('${member.id}');
    insert into public.harmonious_communities(id,name) values ('${group}','Fictional pilot');
    insert into public.harmonious_community_memberships(id,community_id,account_id,role)
      values ('${owner.membership}','${group}','${owner.id}','owner'),
             ('${member.membership}','${group}','${member.id}','member');`);
  const holdOwner=`do $$begin perform 1 from harmonious_community_memberships where id='${owner.membership}' for update;end $$`;
  const ownerWrites=await race('eight_owner_saves',holdOwner,
    Array.from({length:8},(_,i)=>commit(owner,create('Fictional map '+i))));
  const ids=ownerWrites.map(s=>JSON.parse(s).changes[0].id);
  assert.equal(new Set(ids).size,8);
  const collision=await race('same_revision',holdOwner,[0,1].map(i=>commit(owner,
    {action:'edit',mapId:ids[0],expectedRevision:1,name:'Edited '+i,nodes:[]})));
  assert.equal(collision.filter(x=>x==='PT409').length,1);
  assert.equal(JSON.parse(collision.find(x=>x!=='PT409')).changes[0].revision,2);
  const repeated=create('Replayed creation');
  const retries=await race('duplicate_create',holdOwner,Array(4).fill(commit(owner,repeated)));
  assert.equal(new Set(retries.map(s=>JSON.parse(s).changes[0].id)).size,1);
  const memberMap=JSON.parse(await db.sql(commit(member,create('Member map')))).changes[0].id;
  const stale=commit(member,{action:'share',mapId:memberMap,expectedRevision:1});
  const denied=await race('end_membership',
    `update public.harmonious_community_memberships set ended_at=now(),permission_revision=permission_revision+1 where id='${member.membership}'`,
    [stale,commit(member,create('Stale tab'))]);
  assert.deepEqual(denied,['PT404','PT404']);
  await db.sql(`insert into public.harmonious_community_memberships(community_id,account_id) values ('${group}','${member.id}');`);
  assert.equal(await db.sql(stale),'PT404');
  assert.equal(await db.sql(`select count(*) from public.harmonious_community_maps where id='${memberMap}' and revision=1 and visibility='private';`),'1');
  assert.equal(await db.sql('select count(*) from public.harmonious_community_maps;'),'10');
  assert.equal(await db.sql('select deadlocks from pg_stat_database where datname=current_database();'),'0');

  // The reader is also a member of a second community. Growth there must
  // leave the entire first response unchanged, including its cursor.
  const other=randomUUID(),otherOwner=randomUUID(),otherMember=randomUUID();
  const read=space=>db.sql(`set role service_role;
    select public.harmonious_community_maps('${owner.id}','${space}',null,null,null);`);
  const before=await read(group);
  assert.equal(JSON.parse(before).maps.length,9);
  await db.sql(`insert into public.harmonious_communities(id,name) values ('${other}','Fictional pilot');
    insert into public.harmonious_community_memberships(id,community_id,account_id,role)
      values ('${otherOwner}','${other}','${member.id}','owner'),
             ('${otherMember}','${other}','${owner.id}','member');`);
  for(const [start,end] of [[1,100],[101,100000]]){
    await db.sql(`insert into public.harmonious_community_maps(community_id,membership_id,visibility,content)
      select '${other}',case when n%2=0 then '${otherOwner}' else '${otherMember}' end::uuid,
        case when n%2=0 then 'shared' else 'private' end,
        jsonb_build_object('name','Other group '||n,'nodes','[]'::jsonb)
      from generate_series(${start},${end}) n;
      analyze public.harmonious_community_maps;`);
    assert.equal(Number(await db.sql(`select count(*) from public.harmonious_community_maps where community_id='${other}'`)),end);
    assert.equal(await read(group),before);
    const second=JSON.parse(await read(other));
    assert.equal(second.maps.length,25);
    assert(second.maps.every(m=>m.name.startsWith('Other group ')));
    assert.equal(second.next,second.maps.at(-1).id);
  }
  return {version,ownerWrites:8,staleEditConflicts:1,retries:4,retryRows:1,blockedAfterWithdrawal:2,
    blockedAfterReadmission:1,deadlocks:0,otherGroupMaps:[100,100000],unchangedResponseBytes:Buffer.byteLength(before)};
});
console.log(JSON.stringify(result));
