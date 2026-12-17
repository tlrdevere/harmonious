// Optional PostgreSQL 17 proof using the existing, isolated Docker helper.
// No hosted endpoints, real data or backup jobs. Run from the repository root.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {withRecoverySandbox} from './recovery-sandbox.mjs';
import {migrations,prepareDatabase} from './backup-database.mjs';

const group=randomUUID();
const actor=()=>({id:randomUUID(),membership:randomUUID()});
const owner=actor(),member=actor();
const create=name=>({action:'create',name,requestId:randomUUID(),nodes:[{frame:'status',title:'Fictional claim'}]});
const commit=(user,change)=>`set role service_role;
  select public.test_commit('${user.id}','${group}','${user.membership}',1,'${JSON.stringify([change])}'::jsonb);`;
const result=await withRecoverySandbox(async ({source:db})=>{
  const schema=await migrations();
  assert(schema.some(m=>m.name==='community_maps'));
  await db.sql(`create schema auth;
    create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb);
    create table auth.identities(id uuid primary key,user_id uuid references auth.users);`);
  await prepareDatabase(db,schema);
  await db.sql(`insert into auth.users(id) values ('${owner.id}'),('${member.id}');
    insert into public.harmonious_communities(id,name) values ('${group}','Fictional pilot');
    insert into public.harmonious_community_memberships(id,community_id,account_id,role)
      values ('${owner.membership}','${group}','${owner.id}','owner'),
             ('${member.membership}','${group}','${member.id}','member');
    create function public.test_commit(uuid,uuid,uuid,bigint,jsonb) returns text
      language plpgsql security invoker as $$
      begin
        return public.harmonious_community_commit($1,$2,$3,$4,$5)::text;
      exception when sqlstate 'PT404' or sqlstate 'PT409' then return sqlstate;
      end $$;`);
  const version=await db.sql('show server_version;');
  assert.match(version,/^17\./);
  async function race(label,block,attempts){
    const locker=db.spawn(['psql','-XqAt','-v','ON_ERROR_STOP=1']);
    const done=once(locker,'close');
    locker.stderr.resume();
    try{
      locker.stdin.write(`begin; set local idle_in_transaction_session_timeout='25s'; ${block};\n\\echo READY\n`);
      const [out]=await once(locker.stdout,'data',{signal:AbortSignal.timeout(5000)});
      assert.match(out.toString(),/READY/);
      const pending=Promise.allSettled(attempts.map(sql=>db.sql(`set application_name='${label}';
        set statement_timeout='18s'; set lock_timeout='15s'; ${sql}`)));
      // Prove all sessions are in flight, waiting on real PostgreSQL locks.
      for(let i=0;;i++){
        const n=await db.sql(`select count(*) from pg_stat_activity
          where application_name='${label}' and wait_event_type='Lock' and state='active';`);
        if(Number(n)===attempts.length)break;
        if(i>65)assert.fail(label+' lock barrier failed: '+n);
        await wait(40);
      }
      locker.stdin.end('commit;\n');
      assert.equal((await done)[0],0);
      const records=await pending;
      for(const r of records)assert.equal(r.status,'fulfilled',label+' SQL failed');
      return records.map(r=>r.value);
    }finally{
      if(!locker.stdin.writableEnded)locker.stdin.end('rollback;\n');
    }
  }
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
