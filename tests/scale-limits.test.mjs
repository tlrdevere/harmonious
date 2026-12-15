import assert from 'node:assert/strict';
import {scaleFixture,reader} from './scale-fixture.mjs';
import {alice,bob,organizer,caps} from './facilitation-fixture.mjs';
import {accountBody} from '../worker/account-auth.mjs';
import {handleAccountAPI,saveAccountChanges} from '../worker/account-api.mjs';
import {initialAccountChanges,validateAccountChanges} from '../worker/account-policy.mjs';
import {initialWorkspace,validateWorkspace,recordComparison,startComparisonThread} from '../dist/workspace.mjs';
import {endorseNodes,validateAdoptionData} from '../dist/adoption.mjs';
import {validateDefinitions} from '../dist/definitions.mjs';
import {makeDiscussion,validateDiscussions} from '../dist/discussion.mjs';
import {saveArgumentNode,saveArgumentEdge,argumentNodeRef,validateArguments} from '../dist/argument.mjs';

// A group at capacity must leave room for records from other groups.
const ws=initialWorkspace(),[a,b,,reference]=ws.maps;
function boundary(key,limit,record,validate,error,...others){
  const original=ws[key];
  ws[key]=Array.from({length:limit},(_,i)=>({...record,id:'example-'+i}));
  validate(ws);
  ws[key].push({...record,id:'one-more'});
  assert.throws(()=>validate(ws),error);
  ws[key].pop();
  ws[key].push(...others.map((r,i)=>({...r,id:'other-'+i})));
  validate(ws);
  ws[key].push({...record,id:'one-more'});
  assert.throws(()=>validate(ws),error);
  ws[key]=original;
}
const sign=endorseNodes(ws,{participantId:b.ownerId,sourceMapId:a.id,nodeIds:['s1'],anchorId:'s1'});
boundary('endorsements',10000,sign,validateAdoptionData,/Invalid shared-node workspace/,{...sign,participantId:a.ownerId});
// Existing node references must keep their original wording identities.
const ideas=ws.ideas,fromFirst=ideas.filter(i=>i.originMapId===ideas[0].originMapId);
ws.ideas=ideas.concat(Array.from({length:15000-fromFirst.length},(_,i)=>({...ideas[0],id:'old-'+i})));
assert(ws.ideas.length>15000);
validateAdoptionData(ws);
ws.ideas.push({...ideas[0],id:'extra'});
assert.throws(()=>validateAdoptionData(ws),/Invalid shared-node workspace/);
ws.ideas=ideas;
const definition={authorId:a.ownerId,type:'definition',status:'active',
  versions:[{version:1,title:'Access',body:'The ability to take part.',createdAt:a.updatedAt}]};
boundary('definitions',2000,definition,validateDefinitions,/Invalid definitions library/,{...definition,authorId:b.ownerId});

// A comparison and a map may even have the same ID in portable workspaces.
a.visibility='shared';
startComparisonThread(ws,a.id,b.id,a.ownerId,{id:a.id});
const proposals=[b,reference].map(other=>recordComparison(ws,{aMapId:a.id,bMapId:other.id,
  aNodeId:'s1',bNodeId:other.nodes.find(n=>n.parent!==null).id,
  question:'How do we begin?',questionStatus:'matched',answerStatus:'divergent'},null,a.ownerId));
ws.comparisons.push(...proposals);
const note=map=>makeDiscussion(ws,{kind:'context',action:'context',target:{type:'node',mapId:map.id,nodeId:'s1'},body:'Consider who can take part.'},map.ownerId);
const [question,otherQuestion]=proposals.map(({comparisonId})=>makeDiscussion(ws,{comparisonId,kind:'inquiry',action:'question',
  target:{type:'node',mapId:a.id,nodeId:'s1'},body:'Who can take part?'},b.ownerId));
boundary('discussions',10000,note(a),validateDiscussions,/Invalid comparison conversations/,note(b),question);
boundary('discussions',10000,question,validateDiscussions,/Invalid comparison conversations/,otherQuestion);

const contexts=proposals.map(p=>({comparisonId:p.comparisonId,proposalId:p.id,proposalRevision:1}));
const reasons=contexts.map(context=>saveArgumentNode(ws,{...context,kind:'ground',title:'Start with access.'},a.ownerId));
boundary('argumentNodes',2000,reasons[0],validateArguments,/Invalid argument map/,reasons[1]);
ws.argumentNodes.push(...reasons);
const links=contexts.map((context,i)=>saveArgumentEdge(ws,{...context,from:argumentNodeRef(ws,reasons[i].id),to:{type:'source',side:'a'},relation:'supports',status:'withdrawn'},a.ownerId));
boundary('argumentEdges',5000,links[0],validateArguments,/Invalid argument map/,links[1]);

const map=initialAccountChanges(alice)[1].value;
const node=a.nodes.find(n=>n.id==='s1');
for(let i=3;i<2000;i++)map.nodes.push({...node,id:'copy-'+i});
const offline={...initialWorkspace(),maps:[map],participants:[alice],ideas};
validateWorkspace(offline);
map.nodes.push({...node,id:'last'});
assert.throws(()=>validateWorkspace(offline),/invalid or duplicate details/);
const body=JSON.stringify({note:'é'}),request=size=>new Request('https://harmonious.example/',{
  method:'PUT',body:body+' '.repeat(size-Buffer.byteLength(body))
});
assert.deepEqual(await accountBody(request(2_000_000)),{note:'é'});
await assert.rejects(()=>accountBody(request(2_000_001)),e=>e.status===413);

const f=await scaleFixture(499,499),{db,store,env}=f;
const old=caps+',map-deletion-v1,philosophy-v1,questionnaire-v1,large-library-v1';
const current=old+',large-roster-v1';
const send=(actor,capabilities=current,{path='/api/workspace',body,headers}={})=>
  handleAccountAPI(new Request(env.APP_ORIGIN+path,{
    method:!body?'GET':path==='/api/workspace'?'PUT':'POST',
    headers:{origin:env.APP_ORIGIN,'content-type':'application/json','X-Harmonious-Capabilities':capabilities,...headers},
    body:JSON.stringify(body)
  }),env,{store,auth:f.auth(actor)});
async function outdated(response){
  assert.equal(response.status,409);
  const data=await response.json();
  assert.equal(data.code,'CLIENT_UPDATE_REQUIRED');
  assert.equal(data.requiredCapability,'large-roster-v1');
  assert(!data.workspace);
}
try{
  const next=reader(501);
  await db.exec('reset role');
  await db.query('insert into auth.users values ($1),($2)',[reader(500).id,next.id]);
  await db.exec('set role service_role');
  assert.equal((await send(reader(500),old)).status,200);
  const before=await store.snapshot();
  await outdated(await send(next,old));
  // The organizer can also initiate a test participant's first workspace.
  f.users.push({...f.users[0],id:next.id,user_metadata:{display_name:next.name}});
  await outdated(await send(organizer,old,{path:'/api/facilitation/grant',body:{
    participantId:next.id,expectedVersion:0,attested:true,operationId:crypto.randomUUID()
  }}));
  assert.deepEqual(await store.snapshot(),before,'No partial account on an old tab');
  const first=await send(next);
  assert.equal(first.status,200);
  const {workspace}=await first.json();
  assert.equal(workspace.participants.length,501);
  assert.equal(workspace.maps.length,1);
  assert.equal(workspace.maps[0].ownerId,next.id);
  assert.equal(workspace.ideas.length,0);
  validateWorkspace(workspace);
  for(const invalid of [workspace.participants[0],{id:'empty',name:' '}]){
    assert.throws(()=>validateWorkspace({...workspace,participants:[...workspace.participants,invalid]}),/Invalid or duplicate participant/);
  }
  const saved=await store.snapshot();
  const own=saved.records.find(r=>r.kind==='map'&&r.ownerId===alice.id);
  const change={kind:'map',id:own.id,expectedRevision:1,value:{...own.value,name:'A new heading'}};
  await outdated(await send(alice,old));
  await outdated(await send(alice,old,{body:{changes:[change]}}));
  await outdated(await send(alice,old,{path:'/api/maps/delete',body:{id:own.id,expectedRevision:1}}));
  assert.equal((await send(bob,current,{body:{changes:[change]}})).status,403);
  assert.deepEqual(await store.snapshot(),saved);
  assert.equal((await send(alice,current,{body:{changes:[change]}})).status,200);
  assert.equal((await saveAccountChanges(store,alice.id,[change])).replayed,true);
  await f.command(organizer,'grant',{participantId:alice.id,expectedVersion:0,attested:true});
  const headers={'X-Harmonious-Participant':alice.id,'X-Harmonious-Grant-Version':'1'};
  await outdated(await send(organizer,old,{headers}));
  assert.equal((await send(organizer,current,{headers})).status,200);

  const batch=Array.from({length:500},()=>initialAccountChanges(bob)[1]);
  const state=await store.snapshot(),tooMany=[...batch,initialAccountChanges(bob)[1]];
  assert.throws(()=>validateAccountChanges(state,bob.id,tooMany),/1 and 500/);
  await assert.rejects(()=>store.commit(bob.id,state.revision,tooMany),/Invalid change batch/);
  assert.equal(Object.keys((await saveAccountChanges(store,bob.id,batch)).revisions).length,500);
}finally{
  await db.close();
}
console.log('Capacity checks passed for participant 501, reader compatibility, privacy, per-group limits, map size, request bytes and save batches.');
