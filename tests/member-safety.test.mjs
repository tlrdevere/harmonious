import assert from 'node:assert/strict';
import {fixture,alice,bob,organizer,outsider,caps} from './facilitation-fixture.mjs';
import {addNode} from './accounts.test.mjs';
import {accountWorkspace,handleAccountAPI,saveAccountChanges,startAccountComparison} from '../worker/account-api.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {eraseAccount} from './account-erasure-fixture.mjs';

const f=await fixture(),{db,env,store}=f;
const save=async(actor,fn)=>saveAccountChanges(store,actor.id,await f.changes(actor,fn));
const inspection={...env,TEST_ACCOUNT_ADMIN_ID:outsider.id,MODERATION_ADMIN_ID:outsider.id};
const config={...inspection,REPORT_ADMIN_ID:outsider.id};
async function call(actor,command,body={},status=200,{headers={},settings=config,storage=store}={}){
  const request=new Request(env.APP_ORIGIN+'/api/safety/'+command,{method:'POST',
    headers:{'content-type':'application/json',origin:env.APP_ORIGIN,'X-Harmonious-Capabilities':caps,...headers},
    body:JSON.stringify({actorId:actor?.id,...body})});
  const response=await handleAccountAPI(request,settings,{auth:f.auth(actor),store:storage});
  assert.equal(response.headers.get('cache-control'),'no-store');
  const data=await response.json();
  assert.equal(response.status,status,command+' '+JSON.stringify(data));
  return data;
}
const countReports=async()=>Number((await db.query('select count(*) from harmonious_reports')).rows[0].count);
const own=(ws,actor)=>ws.maps.find(m=>m.ownerId===actor.id);
try{
  let mapId,nodeId,otherMap,message,privateId;
  await save(alice,ws=>{
    mapId=own(ws,alice).id;
    nodeId=addNode(ws,alice,'One public claim').id;
  });
  const target={kind:'node',mapId,nodeId},input={reason:'Spam',note:'A private report note',target};
  await call(bob,'preview',input,404);
  await save(alice,ws=>{own(ws,alice).visibility='shared';});
  await save(bob,ws=>{otherMap=own(ws,bob).id;own(ws,bob).visibility='shared';});
  const {comparisonThread}=await startAccountComparison(store,bob.id,{aMapId:mapId,bMapId:otherMap});
  const task={kind:'interaction',action:'request_explanation',comparisonId:comparisonThread.id,
    target:{type:'node',mapId,nodeId},interaction:{mode:'inquiry',options:[]}};
  await save(bob,ws=>{
    const entry=makeDiscussion(ws,{...task,body:'Only this message'},bob.id);
    message={kind:'discussion',id:entry.id};
    const sibling=makeDiscussion(ws,{...task,action:'request_reason',body:'Unrelated private message'},bob.id);
    privateId=sibling.id;ws.discussions.push(entry,sibling);
  });
  const conversation={...input,target:message};
  await call(null,'list',{},401);
  await call(alice,'preview',input,403);
  await call(outsider,'preview',conversation,404);
  await call(alice,'preview',{...conversation,target:{...message,authorId:outsider.id}},400);
  await call(bob,'preview',{...input,note:'A'.repeat(501)},400);
  await call(bob,'preview',{...input,reason:'a forged reason'},400);
  await call(bob,'list',{actorId:alice.id},409);
  await call(bob,'block',{targetId:bob.id,blocked:true},400);
  for(const command of ['list','preview','report','queue','block','resolve','acknowledge','shared','inspect']){
    await call(organizer,command,{},403,{headers:{'X-Harmonious-Participant':alice.id}});
  }
  const draft=await call(bob,'preview',input,200,{settings:env});
  assert.equal(draft.enabled,false);
  const submit={...input,proof:(await call(bob,'preview',input)).proof};
  await call(bob,'report',submit,403,{settings:env});
  for(const key of ['55555555-5555-4555-8555-555555555555',outsider.id+',invalid',outsider.id+','+organizer.id]){
    const settings={...env,TEST_ACCOUNT_ADMIN_ID:key,REPORT_ADMIN_ID:key};
    const missing=await call(bob,'preview',input,200,{settings});
    assert.equal(missing.enabled,false);
    await call(bob,'report',{...input,proof:missing.proof},403,{settings});
  }
  await call(bob,'report',submit,403,{settings:{...env,REPORT_ADMIN_ID:outsider.id}});
  const self={settings:{...env,TEST_ACCOUNT_ADMIN_ID:bob.id,REPORT_ADMIN_ID:bob.id}};
  assert.equal((await call(bob,'preview',input,200,self)).enabled,false);
  await call(bob,'report',submit,403,self);
  const direct={settings:{...env,TEST_ACCOUNT_ADMIN_ID:alice.id,REPORT_ADMIN_ID:alice.id}};
  const warned=await call(bob,'preview',input,200,direct);
  assert(warned.direct&&warned.enabled);
  await call(bob,'report',{...submit,sendToAuthor:true},409,direct);
  await call(bob,'report',{...input,proof:warned.proof},409,direct);
  await call(bob,'report',{...input,proof:warned.proof,sendToAuthor:false},400,direct);
  assert.equal(await countReports(),0);
  await call(bob,'report',{...input,proof:warned.proof,sendToAuthor:true},200,direct);
  const [feedback]=(await call(alice,'queue',{},200,direct)).items;
  assert(feedback.direct);
  await call(alice,'resolve',{id:feedback.id},409,direct);
  assert.equal(await countReports(),1);
  await call(alice,'acknowledge',{id:feedback.id},200,direct);
  await call(bob,'report',{...submit,sendToAuthor:true},409);
  await call(bob,'report',{...submit,evidence:draft.evidence},400);
  await call(bob,'report',{...submit,note:'Changed after preview'},409);
  assert.equal(await countReports(),0);
  await save(alice,ws=>{own(ws,alice).nodes.find(n=>n.id===nodeId).title='Edited wording';});
  await call(bob,'report',submit,409);
  const checked=await call(alice,'preview',conversation);
  assert.equal(checked.evidence.text,'Only this message');
  assert(!JSON.stringify(checked).includes(privateId));
  const approved={...conversation,proof:checked.proof};
  await call(alice,'report',approved);
  await call(alice,'report',approved);
  assert.equal(await countReports(),1,'Retry must reuse the same report');
  await call(organizer,'queue',{},403);
  await call({...outsider,testAccount:true},'queue',{},403);
  for(const peer of [alice,bob])await call(peer,'queue',{},403);
  // Reassignment of the administrator must not expose the previous inbox.
  const facilitator={settings:{...env,REPORT_ADMIN_ID:organizer.id}};
  assert.deepEqual((await call(organizer,'queue',{},200,facilitator)).items,[]);
  const {items}=await call(outsider,'queue');
  assert.deepEqual(items.map(r=>r.evidence),[checked.evidence]);
  assert(!JSON.stringify(items).includes('Unrelated private message'));
  await call(alice,'report',approved,409,facilitator);
  // A block closes ordinary access, but cannot hide current shares or
  // reports from the one admin working in the read-only moderation view.
  const search={query:'Alice',offset:0};
  const inspectOnly={settings:inspection};
  assert.deepEqual(await call(outsider,'list',{},200,inspectOnly),{
    blockedMembers:[],reporting:false,reviewer:false,moderation:true,inspector:true
  });
  assert.equal((await call(alice,'list',{},200,inspectOnly)).inspector,false);
  // Neither the old report-only binding nor managing test accounts grants inspection.
  for(const value of [undefined,'',outsider.id+','+organizer.id,[outsider.id],organizer.id]){
    const settings={...config,MODERATION_ADMIN_ID:value};
    const flags=await call(outsider,'list',{},200,{settings});
    assert(flags.reviewer&&!flags.inspector&&!flags.moderation);
    await call(outsider,'shared',search,403,{settings});
    await call(outsider,'inspect',{mapId},403,{settings});
  }
  await call(organizer,'inspect',{mapId},403,{settings:env});
  await call(outsider,'inspect',{mapId},403,{settings:{...inspection,TEST_ACCOUNT_ADMIN_ID:organizer.id}});
  await call(alice,'inspect',{mapId,actorId:outsider.id},409,inspectOnly);
  await call(outsider,'inspect',{mapId,inspector:true},400,inspectOnly);
  for(const command of ['queue','resolve','acknowledge']){
    await call(outsider,command,command==='queue'?{}:{id:items[0].id},403,inspectOnly);
  }
  assert.equal((await call(alice,'preview',conversation,200,inspectOnly)).enabled,false);
  await call(alice,'report',approved,403,inspectOnly);
  assert.equal(await countReports(),1);
  await call(organizer,'shared',search,403);
  await call({...outsider,testAccount:true},'inspect',{mapId},403);
  await call(outsider,'shared',{...search,offset:-1},400);
  const privateMap=own((await accountWorkspace(store,organizer)).workspace,organizer);
  await call(outsider,'inspect',{mapId:privateMap.id},404,inspectOnly);
  for(const [from,to] of [[alice,outsider],[bob,outsider],[outsider,bob],[outsider,alice]]){
    await call(from,'block',{targetId:to.id,blocked:true});
    const peer=from===outsider?to:from;
    const shared=peer===bob?otherMap:mapId;
    assert(!(await accountWorkspace(store,outsider)).workspace.maps.some(m=>m.id===shared));
    await call(peer,'inspect',{mapId:shared},403,inspectOnly);
    const list=await call(outsider,'shared',{query:peer.name,offset:0},200,inspectOnly);
    assert.deepEqual(list.items.map(m=>m.id),[shared]);
    const reading=await call(outsider,'inspect',{mapId:shared},200,inspectOnly);
    assert.deepEqual(Object.keys(reading).sort(),['id','name','nodes','owner']);
    assert(!JSON.stringify(reading).includes('Unrelated private message'));
    if(peer===alice)assert(reading.nodes.some(n=>n.title==='Edited wording'));
    assert(!(await accountWorkspace(store,outsider)).workspace.maps.some(m=>m.id===shared));
    const canSend=!(from===outsider&&to===alice);
    assert.equal((await call(alice,'preview',conversation)).enabled,canSend);
    await call(alice,'report',approved,canSend?200:403);
    assert.deepEqual((await call(outsider,'queue')).items,items);
    assert.equal(await countReports(),1);
    await call(from,'block',{targetId:to.id,blocked:false});
  }
  await save(alice,ws=>{own(ws,alice).visibility='private';});
  await call(outsider,'inspect',{mapId},404,inspectOnly);
  assert.deepEqual((await call(outsider,'shared',search,200,inspectOnly)).items,[]);
  await save(alice,ws=>{own(ws,alice).visibility='shared';});
  // A facilitator cannot handle complaints involving a contribution
  // they entered or approved for someone else.
  await db.query(`insert into harmonious_facilitation_audit
    (operator_id,participant_id,operation_id,method,kind,record_id,revision,nodes,connections)
    values($1,$2,'fixture-entry','direct','discussion',$3,1,'[]','[]')`,[organizer.id,bob.id,message.id]);
  const conflict=await call(alice,'preview',conversation,200,facilitator);
  assert.equal(conflict.enabled,false);
  await call(alice,'report',{...conversation,proof:conflict.proof},403,facilitator);
  assert.deepEqual((await call(organizer,'queue',{},200,facilitator)).items,[]);
  await call(organizer,'resolve',{id:items[0].id},409,facilitator);
  assert.equal(await countReports(),1);
  for(const peer of [alice,bob,outsider]){
    assert(!JSON.stringify(await accountWorkspace(store,peer)).includes(input.note));
    assert(!JSON.stringify(await store.activitySnapshot(peer.id)).includes(input.note));
  }
  await call(alice,'resolve',{id:items[0].id},403);
  await call(bob,'resolve',{id:items[0].id},403);
  assert.equal(await countReports(),1);
  await call(outsider,'acknowledge',{id:items[0].id},409);
  await call(outsider,'resolve',{id:items[0].id});
  assert.equal(await countReports(),0);
  // A busy queue can be read in full without resolving older reports.
  await db.query(`insert into harmonious_reports(reporter_id,author_id,admin_id,fingerprint,evidence)
    select $1,$2,$3,lpad(i::text,64,'0'),$4 from generate_series(1,53) i`,[alice.id,bob.id,outsider.id,checked.evidence]);
  const first=await call(outsider,'queue');
  assert.equal(first.items.length,50);assert(first.more);
  const {id,createdAt}=first.items.at(-1);
  const last=await call(outsider,'queue',{after:{id,createdAt}});
  assert.equal(last.items.length,3);assert(!last.more);
  assert.equal(new Set([...first.items,...last.items].map(t=>t.id)).size,53);
  assert.equal(await countReports(),53);
  await db.exec('delete from harmonious_reports');
  await call(alice,'report',approved);
  await db.exec("reset role; update harmonious_reports set created_at=now()-interval '31 days'; set role service_role");
  assert.equal(await countReports(),1,'Expiry alone does not schedule a database cleanup.');
  assert.deepEqual((await call(outsider,'queue')).items,[]);
  assert.equal(await countReports(),0,'Reading the queue removes expired reports.');
  for(let i=0;i<11;i++){
    const options={...conversation,note:'Case '+i};
    const {proof}=await call(alice,'preview',options);
    await call(alice,'report',{...options,proof},i<10?200:429);
  }
  const stale=await f.changes(bob,ws=>ws.discussions.push(makeDiscussion(ws,{...task,body:'In transit'},bob.id)));
  // A block that lands between verification and persistence invalidates
  // the generation. The Worker rechecks access instead of filing stale text.
  const latest=await call(bob,'preview',input);
  const storage={...store,report:async(...args)=>{
    await call(alice,'block',{targetId:bob.id,blocked:true});
    return store.report(...args);
  }};
  await call(bob,'report',{...input,proof:latest.proof},404,{storage});
  await assert.rejects(()=>saveAccountChanges(store,bob.id,stale),e=>e.status===403);
  await assert.rejects(()=>startAccountComparison(store,bob.id,{aMapId:mapId,bMapId:otherMap}),e=>e.status===403);
  assert.deepEqual((await call(alice,'list')).blockedMembers,[bob]);
  assert.deepEqual((await call(bob,'list')).blockedMembers,[]);
  await call(bob,'preview',input,404);
  await call(alice,'preview',conversation,404);
  await call(bob,'block',{targetId:alice.id,blocked:true});
  await call(alice,'block',{targetId:bob.id,blocked:false});
  await call(bob,'preview',input,404);
  await call(bob,'block',{targetId:alice.id,blocked:false});
  await call(bob,'preview',input);
  assert.equal(await countReports(),10);
  await call(bob,'report',{...input,proof:latest.proof});
  assert.equal(await countReports(),11);
  await call(bob,'block',{targetId:alice.id,blocked:true});
  await eraseAccount(db,bob.id);
  assert.equal(await countReports(),0,'Closing either account deletes both directions of evidence');
  assert.equal((await db.query('select * from harmonious_blocks')).rows.length,0);
}finally{await db.close();}
console.log('Member safety verified through the Worker and migrated database, including consent, scope, expiry, closure and stale writes.');
