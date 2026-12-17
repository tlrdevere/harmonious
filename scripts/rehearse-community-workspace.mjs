// Exercise the workspace RPCs with independent PostgreSQL 17 connections.
// This uses a disposable local database, fictional rows and no mail or backup.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withRecoverySandbox} from './recovery-sandbox.mjs';
import {prepareCommunitySandbox} from './community-sandbox.mjs';
import {readAccountSnapshot} from '../worker/supabase-store.mjs';

const owner=randomUUID(),reader=randomUUID(),oak=randomUUID(),river=randomUUID();
const admission=(actor,group)=>({actor,group,member:randomUUID()});
const author=admission(owner,oak),guest=admission(reader,oak),elsewhere=admission(owner,river);
const args=s=>`'${s.actor}','${s.group}','${s.member}',1`;
const read=s=>`set role service_role; select public.harmonious_community_workspace(${args(s)});`;
const save=(s,snapshot,...changes)=>`set role service_role;
  select public.test_save(${args(s)},${snapshot.revision},'${JSON.stringify(changes)}'::jsonb);`;
const create=(s,name)=>{
  const id='map-'+randomUUID();
  return {kind:'map',id,expectedRevision:0,value:{id,ownerId:s.member,name,person:'Reader',
    visibility:'private',mapType:'personal',revision:1,nodes:[],relations:[]}};
};
const edit=(map,patch)=>({kind:'map',id:map.id,expectedRevision:map.revision,value:{...map.value,...patch}});
const find=(snapshot,id)=>snapshot.records.find(r=>r.kind==='map'&&r.id===id);

const result=await withRecoverySandbox(async({source:db})=>{
  const {version,race,schema}=await prepareCommunitySandbox(db);
  assert(schema.some(m=>m.name==='community_workspace'));
  await db.sql(`insert into auth.users(id) values ('${owner}'),('${reader}');
    insert into public.harmonious_records(kind,id,owner_id,revision,content)
      select 'profile',id::text,id,1,jsonb_build_object('id',id,'name','Reader') from auth.users;
    insert into public.harmonious_communities(id,name) values ('${oak}','Oak'),('${river}','River');
    insert into public.harmonious_community_memberships(community_id,id,account_id,role)
      values ('${oak}','${author.member}','${owner}','owner'),('${oak}','${guest.member}','${reader}','member'),
             ('${river}','${elsewhere.member}','${owner}','owner');
    create function public.test_save(uuid,uuid,uuid,bigint,bigint,jsonb) returns text
      language plpgsql security invoker as $$
      begin
        return public.harmonious_community_save($1,$2,$3,$4,$5,$6)::text;
      exception when sqlstate 'PT404' or sqlstate 'PT409' then return sqlstate;
      end $$;`);
  const view=async s=>{
    const result=JSON.parse(await db.sql(read(s)));
    assert(Number.isSafeInteger(result.revision));
    return result;
  };
  const apply=async(s,...changes)=>JSON.parse(await db.sql(save(s,await view(s),...changes)));

  // Strict revisions are local to one community. Four simultaneous changes
  // in each community should yield one winner and three clean conflicts there.
  const groups=[author,elsewhere];
  const requests=[];
  for(const group of groups){
    const before=await view(group);
    for(let i=0;i<4;i++)requests.push({group,before,change:create(group,'My worldview '+i)});
  }
  const holdBoth=`do $$begin perform 1 from public.harmonious_communities order by id for update; end $$`;
  const attempts=await race('parallel_spaces',holdBoth,requests.map(r=>save(r.group,r.before,r.change)));
  for(const group of groups){
    const answers=attempts.filter((_,i)=>requests[i].group===group);
    assert.equal(answers.filter(a=>a==='PT409').length,3);
    assert.equal((await view(group)).records.filter(r=>r.kind==='map').length,1);
    for(const [i,r] of requests.entries()){
      if(r.group===group&&attempts[i]==='PT409')await apply(group,r.change);
    }
    assert.equal((await view(group)).records.filter(r=>r.kind==='map').length,4);
  }

  // Racing edits of a single map cannot silently replace each other.
  const baseline=await view(author);
  const source=find(baseline,requests[0].change.id);
  assert.equal(source.revision,1);
  const edits=await race('same_map',holdBoth,['North','South'].map(name=>save(author,baseline,edit(source,{name}))));
  assert.equal(edits.filter(a=>a==='PT409').length,1);
  const winner=find(await view(author),source.id);
  assert.equal(winner.revision,2);
  assert(['North','South'].includes(winner.value.name));
  assert(!find(await view(guest),source.id));
  await apply(author,edit(winner,{visibility:'shared'}));
  const privateMap=create(guest,'Reader draft');
  await apply(guest,privateMap);
  const visible=await view(guest);
  assert(find(visible,source.id));
  const mine=find(visible,privateMap.id);
  const pending=snapshot=>save(guest,snapshot,edit(mine,{visibility:'shared'}));
  const hold=expression=>`set local role service_role; do $$begin perform ${expression}; end $$`;

  // A queued save validated before a block or withdrawal has to revalidate
  // against the new, smaller set of sources. No part of it can be published.
  const block=`public.harmonious_block('${owner}','${reader}',true)`;
  assert.deepEqual(await race('member_block',hold(block),[pending(visible)]),['PT409']);
  assert(!find(await view(guest),source.id));
  await db.sql(`set role service_role; select public.harmonious_block('${owner}','${reader}',false);`);
  const shared=await view(author),unblocked=await view(guest);
  assert(find(unblocked,source.id));
  const withdraw=edit(find(shared,source.id),{visibility:'private'});
  const withdrawal=`public.harmonious_community_save(${args(author)},${shared.revision},'${JSON.stringify([withdraw])}'::jsonb)`;
  assert.deepEqual(await race('source_withdrawal',hold(withdrawal),[pending(unblocked)]),['PT409']);
  const withdrawn=await view(guest);
  assert(!find(withdrawn,source.id));
  assert.deepEqual(find(withdrawn,mine.id),mine);

  const target={communityId:oak,membershipId:author.member,permissionRevision:1,targetId:guest.member,targetRevision:1};
  const removal=`public.harmonious_community_membership('${owner}','remove','${JSON.stringify(target)}'::jsonb)`;
  const rejected=await race('workspace_removal',hold(removal),[
    pending(withdrawn),save(guest,withdrawn,edit(mine,{name:'Stale edit'}))
  ]);
  assert.deepEqual(rejected,['PT404','PT404']);
  const rejoined=admission(reader,oak);
  await db.sql(`insert into public.harmonious_community_memberships(community_id,id,account_id)
    values ('${oak}','${rejoined.member}','${reader}');`);
  assert.equal(await db.sql(pending(withdrawn)),'PT404');
  assert(!find(await view(rejoined),mine.id));
  assert.equal(await db.sql(`select count(*) from public.harmonious_community_records
    where id='${mine.id}' and revision=1 and content->>'visibility'='private' and content->>'name'='Reader draft';`),'1');

  // Changing the other space and adding unrelated records cannot change
  // the first page, its revision or any visible map in this space.
  const before=await db.sql(read(author));
  // The Worker also shares the beta's generation lock for block checks.
  // An unrelated beta write must not invalidate a community revision.
  await db.sql('update public.harmonious_generation set revision=revision+1 where id;');
  assert.equal(await db.sql(read(author)),before);
  await apply(elsewhere,create(elsewhere,'Another space'));
  const firstPageMs=async()=>{
    const plan=await db.sql(`set role service_role; explain (analyze,format json)
      select public.harmonious_community_workspace(${args(author)});`);
    return JSON.parse(plan)[0]['Execution Time'];
  };
  const smallReadMs=[];
  for(const [start,end] of [[1,100],[101,100000]]){
    await db.sql(`insert into public.harmonious_community_records(community_id,membership_id,kind,id,revision,content)
      select '${river}','${elsewhere.member}','map',id,1,jsonb_build_object(
        'id',id,'ownerId','${elsewhere.member}','person','Reader','name','Unrelated',
        'mapType','personal','revision',1,'nodes','[]'::jsonb,'relations','[]'::jsonb,'visibility','private')
      from (select 'map-'||gen_random_uuid() as id from generate_series(${start},${end})) m;
      analyze public.harmonious_community_records;`);
    assert.equal(Number(await db.sql(`select count(*) from public.harmonious_community_records
      where community_id='${river}' and kind='map' and content->>'name'='Unrelated';`)),end);
    assert.equal(await db.sql(read(author)),before);
    smallReadMs.push(await firstPageMs());
  }
  // Grow the selected space independently and follow the real store's
  // cursor protocol. These minimal map payloads measure SQL paging only.
  const baselineCount=JSON.parse(before).records.filter(r=>r.kind==='map').length;
  await db.sql(`insert into public.harmonious_community_records(community_id,membership_id,kind,id,revision,content)
    select '${oak}','${author.member}','map',id,1,jsonb_build_object(
      'id',id,'ownerId','${author.member}','person','Reader','name','Selected',
      'mapType','personal','revision',1,'nodes','[]'::jsonb,'relations','[]'::jsonb,'visibility','private')
    from (select 'map-'||gen_random_uuid() as id from generate_series(1,1200)) m;
    analyze public.harmonious_community_records;`);
  const pages=[];
  const expanded=await readAccountSnapshot(async({p_after,p_limit})=>{
    const payload=await db.sql(`set role service_role; select public.harmonious_community_workspace(
      ${args(author)},'[]',${p_after?"'"+JSON.stringify(p_after)+"'::jsonb":'null'},${p_limit});`);
    const page=JSON.parse(payload);
    pages.push({records:page.records.length,bytes:Buffer.byteLength(payload)});
    return page;
  },owner);
  const maps=expanded.records.filter(r=>r.kind==='map');
  assert.equal(maps.length,baselineCount+1200);
  assert.equal(new Set(maps.map(m=>m.id)).size,maps.length);
  assert(maps.every(m=>m.ownerId===author.member));
  assert.equal(pages.length,2);
  assert.equal(pages[0].records,1000);
  assert.equal((await view(rejoined)).records.filter(r=>r.kind==='map').length,0);
  assert.equal(await db.sql('select deadlocks from pg_stat_database where datname=current_database();'),'0');
  return {version,sessions:8,initialSuccesses:2,successfulRetries:6,staleEditConflicts:1,
    rejectedAfterBlock:1,rejectedAfterWithdrawal:1,rejectedAfterRemoval:2,rejectedAfterRejoining:1,
    unrelatedMapsAdded:[100,100000],unchangedResponseBytes:Buffer.byteLength(before),smallReadMs,
    expanded:{maps:maps.length,pages,firstPageMs:await firstPageMs()},deadlocks:0};
});
console.log(JSON.stringify(result));
