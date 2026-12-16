import assert from 'node:assert/strict';
import {alice,bob,memoryStore,seedActor,addNode} from './accounts.test.mjs';
import {accountWorkspace,saveAccountChanges,startAccountComparison} from '../worker/account-api.mjs';
import {checkBlockChanges,projectAccountWorkspace,validateAccountChanges} from '../worker/account-policy.mjs';
import {accountChanges,accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {endorseNodes,synchronizeIdeas,transferNodes,withdrawEndorsement} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {recordComparison,validateWorkspace} from '../dist/workspace.mjs';
import {saveArgumentNode} from '../dist/argument.mjs';

// A single fixture covers both directions, independent edits, historical
// copies, stale retries and a citation in an otherwise unrelated pair.
const casey={id:'33333333-3333-4333-8333-333333333333',name:'Casey'};
const store=memoryStore();
for(const member of [alice,bob,casey])await seedActor(store,member);
const read=async actor=>(await accountWorkspace(store,actor)).workspace;
const own=(ws,actor)=>ws.maps.find(m=>m.ownerId===actor.id);
async function stage(actor,mutate){
  const {workspace:ws,ownedKeys,revisions}=await accountWorkspace(store,actor);
  const records=()=>ownedAccountRecords(ws,actor.id,ownedKeys);
  const before=new Map(records().map(r=>[accountKey(r.kind,r.id),r.value]));
  mutate(ws);
  for(const m of ws.maps.filter(m=>m.ownerId===actor.id))synchronizeIdeas(ws,m);
  return accountChanges(records(),before,revisions);
}
const save=async(actor,mutate)=>saveAccountChanges(store,actor.id,await stage(actor,mutate));
const ref=(ws,actor,title)=>({type:'node',mapId:own(ws,actor).id,nodeId:addNode(ws,actor,title).id});
const sign=(ws,actor,node,targetMapId)=>{
  const e=endorseNodes(ws,{participantId:actor.id,sourceMapId:node.mapId,anchorId:node.nodeId,nodeIds:[node.nodeId],targetMapId});
  e.method='authenticated';return e;
};
let linked,copy,source,other,cosign;
await save(alice,ws=>{
  own(ws,alice).visibility='shared';
  linked=ref(ws,alice,'Previously linked');copy=ref(ws,alice,'Previously copied');source=ref(ws,alice,'Hidden wording');
});
await save(bob,ws=>{
  own(ws,bob).visibility='shared';
  other=ref(ws,bob,'A different position');
  transferNodes(ws,{sourceMapId:copy.mapId,nodeIds:[copy.nodeId],targetMapId:other.mapId,mode:'copy'});
  cosign=sign(ws,bob,linked,other.mapId);
});
await save(alice,ws=>{sign(ws,alice,other);});
await save(casey,ws=>{own(ws,casey).visibility='shared';sign(ws,casey,other);});
const pair={aMapId:source.mapId,bMapId:other.mapId};
const thread=(await startAccountComparison(store,bob.id,pair)).comparisonThread;
const contact=(ws,actor,target,body)=>makeDiscussion(ws,{kind:'interaction',action:'request_explanation',comparisonId:thread.id,target,
  body,interaction:{mode:'inquiry',options:[]}},actor.id);
const previous=await stage(bob,ws=>{
  ws.discussions.push(contact(ws,bob,source,'A private request'));
  ws.comparisons.push(recordComparison(ws,{...pair,aNodeId:source.nodeId,bNodeId:other.nodeId,
    question:'Hidden question',questionStatus:'matched',answerStatus:'divergent'},null,bob.id));
});
await saveAccountChanges(store,bob.id,previous);
const proposal=previous.find(c=>c.kind==='comparison').value;
const argument=await stage(bob,ws=>{
  const context={comparisonId:proposal.comparisonId,proposalId:proposal.id,proposalRevision:proposal.proposalVersions.at(-1).revision};
  ws.argumentNodes.push(saveArgumentNode(ws,{...context,kind:'ground',title:'Private reasoning'},bob.id));
});
await saveAccountChanges(store,bob.id,argument);
const survivor=(await startAccountComparison(store,casey.id,{aMapId:own(await read(casey),casey).id,bMapId:other.mapId})).comparisonThread;
let cited;
await save(casey,ws=>{
  const input={kind:'interaction',comparisonId:survivor.id,target:other};
  ws.discussions.push(makeDiscussion(ws,{...input,action:'request_explanation',body:'Keep this',interaction:{mode:'inquiry',options:[]}},casey.id));
  cited=makeDiscussion(ws,{...input,action:'offer_reason',body:'Look at this',interaction:{mode:'inquiry',options:[],reference:source}},casey.id);
  ws.discussions.push(cited);
});
const reply=await stage(bob,ws=>{
  ws.discussions.push(makeDiscussion(ws,{kind:'interaction',action:'respond',comparisonId:survivor.id,target:{type:'entry',entryId:cited.id},
    body:'Hidden reply',interaction:{mode:'inquiry',options:['accept']}},bob.id));
});
await saveAccountChanges(store,bob.id,reply);
const pending=[
  [bob,await stage(bob,ws=>{
    own(ws,bob).interactionApplications=[{interactionId:reply[0].id,operation:'copy',nodeIds:[],edgeIds:[],createdAt:new Date().toISOString()}];
  })],
  [bob,await stage(bob,ws=>ws.discussions.push(contact(ws,bob,source,'A later request')))],
  [alice,await stage(alice,ws=>ws.discussions.push(contact(ws,alice,other,'Pending return')))],
  [bob,await stage(bob,ws=>sign(ws,bob,source))],
  [bob,await stage(bob,ws=>transferNodes(ws,{sourceMapId:source.mapId,nodeIds:[source.nodeId],targetMapId:other.mapId,mode:'copy'}))],
  [bob,previous],[bob,argument],[bob,reply]
];
const withdraw=await stage(bob,ws=>withdrawEndorsement(ws,cosign.id,bob.id));
const unchanged=await store.snapshot();
assert.deepEqual(projectAccountWorkspace(unchanged,bob.id),projectAccountWorkspace({...unchanged,blockedIds:[],blockedMapIds:[]},bob.id));
store.accountSnapshot=async id=>{
  const data=await store.snapshot();
  const peer=id===bob.id?alice:id===alice.id?bob:null;
  if(peer)data.blockedIds=[peer.id];
  return data;
};
for(const [actor,peer] of [[alice,bob],[bob,alice]]){
  const snap=await store.accountSnapshot(actor.id);
  const data=projectAccountWorkspace(snap,actor.id);
  const ws=validateWorkspace(data.workspace);
  assert(!ws.maps.some(m=>m.ownerId===peer.id));
  assert(!ws.participants.some(p=>p.id===peer.id));
  assert(!ws.comparisonThreads.some(t=>t.id===thread.id));
  assert(!ws.comparisons.length&&!ws.argumentNodes.length);
  assert(ws.endorsements.every(e=>e.participantId===casey.id));
  assert(!JSON.stringify(data).includes(peer.id));
  for(const value of [thread.id,cosign.id,'A private request','Hidden question','Private reasoning',...previous.map(c=>c.id),argument[0].id])
    assert(!JSON.stringify(data).includes(value),'Found a hidden dependency '+value);
  await assert.rejects(()=>startAccountComparison(store,actor.id,pair),e=>e.status===403);
}
// A private peer map can be absent from an otherwise scoped snapshot.
// Its ID still prevents a saved title or a placeholder from being returned.
const scoped=await store.accountSnapshot(bob.id);
scoped.blockedMapIds=[source.mapId];
scoped.records=scoped.records.filter(r=>r.id!==source.mapId);
scoped.unavailableMaps=[{id:source.mapId,ownerId:alice.id,mapType:'personal'}];
scoped.facilitationHistory=[{operatorId:alice.id,participantId:bob.id,kind:'map',recordId:other.mapId}];
const reduced=projectAccountWorkspace(scoped,bob.id);
assert(!reduced.workspace.facilitationHistory);
assert(!reduced.workspace.maps.some(m=>m.id===source.mapId));
assert(!JSON.stringify(reduced).includes(thread.id));
const bobView=await read(bob);
assert.deepEqual(bobView.discussions.map(d=>d.body),['Keep this']);
const original=own(bobView,bob);
const copied=original.nodes.find(n=>n.title==='Previously copied');
assert(bobView.ideas.find(i=>i.id===copied.copiedFrom.ideaId).versions[0].redacted);
const third=await read(casey);
assert(third.maps.some(m=>m.ownerId===alice.id));
assert(third.discussions.some(d=>d.id===cited.id));
for(const [actor,batch] of pending){
  const snap=await store.accountSnapshot(actor.id);
  assert.throws(()=>checkBlockChanges(snap,actor.id,batch),e=>e.status===403);
  assert.throws(()=>validateAccountChanges(snap,actor.id,batch),e=>e.status===403);
  await assert.rejects(()=>saveAccountChanges(store,actor.id,batch),e=>e.status===403);
}
assert.deepEqual(await store.snapshot(),unchanged);
await saveAccountChanges(store,bob.id,withdraw);
await save(alice,ws=>{
  const map=own(ws,alice);
  map.nodes.find(n=>n.id===linked.nodeId).title='Updated after blocking';
  map.visibility='private';
});
assert(!JSON.stringify(await read(bob)).includes('Updated after blocking'));
await save(bob,ws=>{
  const m=own(ws,bob);
  m.nodes.find(n=>n.title==='Previously linked').title='Locally edited linked idea';
  m.nodes.find(n=>n.title==='Previously copied').title='Locally edited copy';
});
const saved=own(await read(bob),bob);
for(const title of ['Locally edited linked idea','Locally edited copy'])assert(saved.nodes.some(n=>n.title===title));
console.log('Account blocks protect both directions, stale changes, private references, co-signs and unrelated independent work.');
