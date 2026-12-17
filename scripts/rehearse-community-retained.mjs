// Called by rehearse-community-contacts.mjs on the same disposable database.
// Independent PostgreSQL sessions must serialize deletion with consent checks,
// concurrent erasure, stale reads, and saves by still-active members.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createOwnedMap} from '../dist/adoption.mjs';

const json=value=>"'"+JSON.stringify(value).replaceAll("'","''")+"'::jsonb";
const hold=op=>'set local role service_role; do $$begin perform '+op+';end $$';
const run=op=>'set role service_role; select '+op+';';

export async function rehearseRetained(db,race){
  const group=randomUUID(),[owner,first,second]=['Owner','First','Second'].map(name=>({id:randomUUID(),actor:randomUUID(),name}));
  const people=[owner,first,second];
  await db.sql(`insert into auth.users(id) values ${people.map(p=>"('"+p.actor+"')").join(',')};
    insert into public.harmonious_records(kind,id,owner_id,revision,content)
      select 'profile',id::text,id,1,jsonb_build_object('id',id,'name','Reader') from auth.users
      where id in (${people.map(p=>"'"+p.actor+"'").join(',')});
    insert into public.harmonious_communities(id,name) values ('${group}','Past work');
    insert into public.harmonious_community_memberships(community_id,id,account_id,role) values
      ${people.map(p=>`('${group}','${p.id}','${p.actor}','${p===owner?'owner':'member'}')`).join(',')};
    create function public.test_retained(uuid,text,jsonb) returns text language plpgsql security invoker as $$
    begin
      return public.harmonious_community_retained($1,$2,$3)::text;
    exception when sqlstate 'PT404' or sqlstate 'PT409' then return sqlstate;
    end $$;
    create function public.test_retained_save(uuid,uuid,uuid,bigint,jsonb) returns text language plpgsql security invoker as $$
    begin
      return public.harmonious_community_save($1,$2,$3,1,$4,$5)::text;
    exception when sqlstate 'PT404' or sqlstate 'PT409' then return sqlstate;
    end $$;`);
  const ws={participants:people,maps:[],ideas:[],endorsements:[]};
  const prepare=async p=>{
    const map=createOwnedMap(ws,{name:p.name,ownerId:p.id});
    map.visibility='private';
    const change={kind:'map',id:map.id,expectedRevision:0,value:map};
    const generation=await db.sql(run(`public.harmonious_community_version('${p.actor}','${group}')`));
    return run(`public.test_retained_save('${p.actor}','${group}','${p.id}',${generation},${json([change])})`);
  };
  async function leave(p){
    assert(JSON.parse(await db.sql(await prepare(p))).revision);
    const consent={communityId:group,membershipId:p.id,permissionRevision:1};
    const departure=await db.sql(run(`public.harmonious_community_membership('${p.actor}','leave',${json(consent)})`));
    assert.equal(JSON.parse(departure).ok,true);
    const request=(action,revision)=>`public.test_retained('${p.actor}','${action}',${json({membershipId:p.id,revision})})`;
    const read=run(request('open'));
    const {group:{revision}}=JSON.parse(await db.sql(read));
    return {read,erase:request('delete',revision)};
  }
  const a=await leave(first),b=await leave(second);
  const lock=`do $$begin perform 1 from public.harmonious_communities where id='${group}' for update;end $$`;
  const repeated=await race('same_retained_deletion',lock,[run(a.erase),run(a.erase)]);
  assert.equal(repeated.filter(v=>v==='PT404').length,1);
  assert.equal(JSON.parse(repeated.find(v=>v!=='PT404')).ok,true);
  const stale=await prepare(owner);
  const after=await race('retained_access_after_deletion',hold(b.erase),[b.read,run(b.erase),stale]);
  assert.deepEqual(after,['PT404','PT404','PT409']);
  assert.equal(await db.sql(`select count(*) from public.harmonious_community_records where community_id='${group}';`),'0');
  assert.equal(await db.sql(`select count(*) from public.harmonious_community_audit
    where community_id='${group}' and action='delete-retained';`),'2');
  assert(JSON.parse(await db.sql(await prepare(owner))).revision);
  assert.equal(await db.sql('select deadlocks from pg_stat_database where datname=current_database();'),'0');
  return {simultaneousDeletes:2,committedOnce:1,staleReadsRejected:1,staleDeletesRejected:1,activeSaveRetried:1,deadlocks:0};
}
