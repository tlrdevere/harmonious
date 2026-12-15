import assert from 'node:assert/strict';
import {fixture,alice,bob,organizer,caps} from './facilitation-fixture.mjs';
import {accountWorkspace,handleAccountAPI,saveAccountChanges,startAccountComparison,deleteAccountMap} from '../worker/account-api.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {validateWorkspace} from '../dist/workspace.mjs';
import {createOwnedMap,endorseNodes} from '../dist/adoption.mjs';
import {addNode,edit} from './accounts.test.mjs';

const f=await fixture();
const {db,env,store}=f;
const previous=caps+',map-deletion-v1,philosophy-v1,questionnaire-v1';
const current=previous+',large-library-v1';
const request=(actor,{capabilities=current,path='/api/workspace',body,headers={}}={})=>
  handleAccountAPI(new Request(env.APP_ORIGIN+path,{
    method:!body?'GET':path==='/api/workspace'?'PUT':'POST',
    headers:{origin:env.APP_ORIGIN,'content-type':'application/json','X-Harmonious-Capabilities':capabilities,...headers},
    body:JSON.stringify(body)
  }),env,{store,auth:f.auth(actor)});
async function updateRequired(response){
  assert.equal(response.status,409);
  const data=await response.json();
  assert.equal(data.code,'CLIENT_UPDATE_REQUIRED');
  assert.equal(data.requiredCapability,'large-library-v1');
  assert(!data.workspace);
}
const newMap=actor=>initialAccountChanges(actor)[1];
try{
  const newcomers=[{id:crypto.randomUUID(),name:'Riley'},{id:crypto.randomUUID(),name:'Jordan'}];
  await db.exec('reset role');
  await db.query('insert into auth.users values ($1),($2)',newcomers.map(a=>a.id));
  await db.exec('set role service_role');
  // Four starter maps plus 95 more private maps belonging to Alice.
  await saveAccountChanges(store,alice.id,Array.from({length:95},()=>newMap(alice)));
  for(const [i,actor] of newcomers.entries()){
    const before=await store.snapshot();
    assert.equal(before.records.filter(r=>r.kind==='map').length,99+i);
    const response=await request(actor);
    assert.equal(response.status,200,'First workspace opens across the 100-map boundary');
    const {workspace}=await response.json();
    assert.equal(workspace.maps.length,1);
    assert.equal(workspace.maps[0].ownerId,actor.id);
    assert.equal(workspace.maps[0].visibility,'private');
    assert.deepEqual((await accountWorkspace(store,actor)).workspace,workspace);
    const after=await store.snapshot();
    assert.equal(after.revision,before.revision+1,'Reopening never creates a second starter');
    assert.deepEqual(after.records.filter(r=>r.ownerId!==actor.id),before.records);
  }
  // Unrelated private maps never cause an older tab to be locked out.
  assert.equal((await request(bob,{capabilities:previous})).status,200);
  const rename={kind:'profile',id:bob.id,expectedRevision:1,value:{id:bob.id,name:'Bobby'}};
  const save=()=>request(bob,{capabilities:previous,body:{changes:[rename]}});
  assert.equal((await save()).status,200);
  assert.equal((await (await save()).json()).replayed,true);

  await saveAccountChanges(store,alice.id,Array.from({length:4},()=>newMap(alice)));
  const hundred=await request(alice,{capabilities:previous});
  assert.equal(hundred.status,200);
  const {workspace}=await hundred.json();
  assert.equal(workspace.maps.length,100);
  const copy=createOwnedMap(workspace,{ownerId:alice.id,name:'Independent copy',fromMapId:workspace.maps[0].id});
  copy.visibility='private';
  const change={kind:'map',id:copy.id,expectedRevision:0,value:copy};
  const before=await store.snapshot();
  await updateRequired(await request(alice,{capabilities:previous,body:{changes:[change]}}));
  assert.deepEqual(await store.snapshot(),before);
  assert.equal((await request(alice,{body:{changes:[change]}})).status,200);
  await updateRequired(await request(alice,{capabilities:previous}));
  await updateRequired(await request(alice,{capabilities:previous,path:'/api/maps/delete',body:{id:copy.id,expectedRevision:1}}));
  const large=(await (await request(alice)).json()).workspace;
  assert.equal(validateWorkspace(structuredClone(large)).maps.length,101);
  assert.throws(()=>validateWorkspace({...large,maps:[...large.maps,copy]}),/duplicate/);
  assert.throws(()=>validateWorkspace({...large,maps:[...large.maps,{...copy,id:'big',nodes:Array(2001).fill(copy.nodes[0])}]}),/invalid/);
  await assert.rejects(()=>saveAccountChanges(store,bob.id,[{...change,expectedRevision:1}]),e=>e.status===403);
  await assert.rejects(()=>saveAccountChanges(store,alice.id,[{...change,value:{...copy,name:'Stale'}}]),e=>e.status===409);

  // A facilitator works in the participant's projection, never the organizer's.
  await f.command(organizer,'grant',{participantId:alice.id,expectedVersion:0,attested:true});
  const headers={'X-Harmonious-Participant':alice.id,'X-Harmonious-Grant-Version':'1'};
  await updateRequired(await request(organizer,{headers,capabilities:previous}));
  assert.equal((await request(organizer,{headers})).status,200);
  const directed={participantId:alice.id,grantVersion:1,changes:[newMap(alice)],method:'directed',attested:true,operationId:crypto.randomUUID()};
  await updateRequired(await request(organizer,{capabilities:previous,path:'/api/facilitation/record',body:directed}));
  await f.command(organizer,'record',directed);
  assert.equal((await f.api(organizer).workspace(alice.id,1)).workspace.maps.length,102);

  // 100 shared sources plus Bob's own starter. Deletion preserves his comparison
  // placeholder without exposing the source or blocking subsequent creation.
  const shared=workspace.maps.slice(0,100);
  await saveAccountChanges(store,alice.id,shared.map(m=>({kind:'map',id:m.id,expectedRevision:1,value:{...m,visibility:'shared'}})));
  await updateRequired(await request(bob,{capabilities:previous}));
  const late={id:crypto.randomUUID(),name:'Casey'};
  await db.exec('reset role');
  await db.query('insert into auth.users values ($1)',[late.id]);
  await db.exec('set role service_role');
  await updateRequired(await request(late,{capabilities:previous}));
  assert(!(await store.snapshot()).records.some(r=>r.ownerId===late.id),'No partial first save for an obsolete reader');
  assert.equal((await (await request(late)).json()).workspace.maps.length,101);
  const visible=(await accountWorkspace(store,bob)).workspace;
  assert.equal(visible.maps.length,101);
  const own=visible.maps.find(m=>m.ownerId===bob.id);
  await startAccountComparison(store,bob.id,{aMapId:own.id,bMapId:shared[0].id});
  await deleteAccountMap(store,alice,{id:shared[0].id,expectedRevision:2});
  const remaining=(await accountWorkspace(store,bob)).workspace;
  assert.equal(remaining.maps.find(m=>m.id===shared[0].id).unavailable,true);
  assert(!remaining.maps.some(m=>m.id===copy.id));
  const added=createOwnedMap(remaining,{name:'After deletion',ownerId:bob.id});
  added.visibility='private';
  await saveAccountChanges(store,bob.id,[{kind:'map',id:added.id,expectedRevision:0,value:added}]);
  assert.equal((await accountWorkspace(store,bob)).workspace.maps.length,102);

  // Opening Activity also returns a workspace. A failed open must keep it unread.
  let sourceId,nodeId;
  await edit(store,bob,ws=>{
    const map=ws.maps.find(m=>m.ownerId===bob.id);
    map.visibility='shared';sourceId=map.id;
    nodeId=addNode(ws,bob,'A shared example').id;
  });
  await edit(store,alice,ws=>{
    const coSign=endorseNodes(ws,{participantId:alice.id,sourceMapId:sourceId,nodeIds:[nodeId],anchorId:nodeId});
    coSign.method='authenticated';
  });
  const inbox=async()=> (await request(bob,{path:'/api/activity'})).json();
  const open={path:'/api/activity/open',body:{id:(await inbox()).items[0].id}};
  await updateRequired(await request(bob,{...open,capabilities:previous}));
  assert.equal((await inbox()).unreadCount,1);
  assert.equal((await (await request(bob,open)).json()).workspaceEnvelope.workspace.maps.length,102);
}finally{
  await db.close();
}
console.log('Map capacity passed with first access, 101+ private and shared maps, older tabs, copies, facilitation, deletion, ownership and revisions.');
