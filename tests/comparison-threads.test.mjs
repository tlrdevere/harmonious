import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {initialWorkspace,startComparisonThread,recordComparison,validateWorkspace} from '../dist/workspace.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {interactionApplicationPreview,applyInteractionToMap} from '../dist/interaction-application.mjs';
import {startAccountComparison} from '../worker/account-api.mjs';
import {handleActivity} from '../worker/activity-api.mjs';
import {projectAccountWorkspace,validateAccountChanges} from '../worker/account-policy.mjs';
import {alice,bob,seedActor,edit,view,memoryStore,addNode} from './accounts.test.mjs';

export async function exerciseComparisonThreads(store){
  let a,b;
  await edit(store,alice,w=>{a=createOwnedMap(w,{name:'New Alice worldview',ownerId:alice.id,mapType:'personal'});a.visibility='shared';});
  await edit(store,bob,w=>{b=createOwnedMap(w,{name:'New Bob worldview',ownerId:bob.id,mapType:'personal'});b.visibility='shared';});
  // Both calls read the same initial generation; the losing commit must retry
  // and open the winner's parent, including when map order is reversed.
  const [first,second]=await Promise.all([startAccountComparison(store,alice.id,{aMapId:a.id,bMapId:b.id}),startAccountComparison(store,bob.id,{aMapId:b.id,bMapId:a.id})]);
  assert.equal(first.comparisonThread.id,second.comparisonThread.id);
  const id=first.comparisonThread.id;
  for(const actor of [alice,bob]){
    const saved=await view(store,actor);
    assert(saved.workspace.comparisonThreads.some(thread=>thread.id===id));
    assert.equal(saved.workspace.comparisons.filter(proposal=>proposal.comparisonId===id).length,0);
  }
  const snapshot=await store.snapshot();
  const forged={...first.comparisonThread,id:'forged-parent',participants:[alice.id]};
  assert.throws(()=>validateAccountChanges(snapshot,alice.id,[{kind:'comparison_thread',id:forged.id,value:forged,expectedRevision:0}]),/already exists/);
  await assert.rejects(()=>startAccountComparison(store,'unrelated-account',{aMapId:a.id,bMapId:b.id}),e=>e.status===403);
  await edit(store,bob,w=>{w.maps.find(map=>map.id===b.id).visibility='private';});
  await assert.rejects(()=>startAccountComparison(store,alice.id,{aMapId:a.id,bMapId:b.id}),e=>e.status===403);
  const retained=await view(store,alice);
  assert(!retained.workspace.maps.find(map=>map.id===b.id)||retained.workspace.maps.find(map=>map.id===b.id).unavailable);
  return {thread:first.comparisonThread,a,b};
}

async function checkConversationPrivacy(){
  const store=memoryStore(),casey={id:'33333333-3333-4333-8333-333333333333',name:'Casey'};
  for(const actor of [alice,bob,casey])await seedActor(store,actor);
  let target,question,reply,receipt;
  await edit(store,bob,w=>{
    const map=w.maps.find(m=>m.ownerId===bob.id);map.visibility='shared';
    const node=addNode(w,bob,'Bob’s original wording');node.kind='position';node.parent='status';synchronizeIdeas(w,map);
    target={type:'node',mapId:map.id,nodeId:node.id};
  });
  const aMapId=(await view(store,alice)).workspace.maps.find(m=>m.ownerId===alice.id).id;
  const {comparisonThread:thread}=await startAccountComparison(store,alice.id,{aMapId,bMapId:target.mapId});
  await edit(store,alice,w=>{
    question=makeDiscussion(w,{kind:'interaction',action:'request_explanation',comparisonId:thread.id,target,body:'Alice’s private question',interaction:{mode:'inquiry',options:[]}},alice.id);
    w.discussions.push(question);
  });
  assert.equal((await view(store,bob)).workspace.discussions.length,0);
  await edit(store,alice,w=>{w.maps.find(m=>m.id===aMapId).visibility='shared';});
  await edit(store,bob,w=>{
    assert(w.discussions.some(d=>d.id===question.id));
    reply=makeDiscussion(w,{kind:'interaction',action:'respond',comparisonId:thread.id,target:{type:'entry',entryId:question.id},body:'Bob’s private answer',interaction:{mode:'inquiry',options:['answer']}},bob.id);
    w.discussions.push(reply);
  });
  const originalReply=reply;
  await edit(store,bob,w=>{
    reply=makeDiscussion(w,{...originalReply,body:'An updated private answer'},bob.id,originalReply);
    w.discussions=w.discussions.map(d=>d.id===reply.id?reply:d);
  });
  await edit(store,bob,w=>{
    const {reviewed}=interactionApplicationPreview(w,reply.id,bob.id);
    const change=applyInteractionToMap(w,{recordId:reply.id,operationId:'application-reviewed',reviewed,title:'Bob’s published wording',summary:'',details:''},bob.id);
    receipt=change.receipt;Object.assign(w,change.workspace);
  });
  const snapshot=await store.snapshot(),original=structuredClone(snapshot);
  const bobMap=w=>w.maps.find(m=>m.id===target.mapId);
  const peer=projectAccountWorkspace(snapshot,casey.id),serialized=JSON.stringify(peer);
  assert(peer.workspace.maps.some(m=>m.id===aMapId&&!m.unavailable));
  assert.equal(bobMap(peer.workspace).nodes.find(n=>n.id===target.nodeId).title,'Bob’s published wording');
  for(const secret of [thread.id,question.id,reply.id,question.body,originalReply.body,reply.body])assert(!serialized.includes(secret),'Private conversation data reached a third account');
  assert.deepEqual(bobMap(projectAccountWorkspace(snapshot,bob.id).workspace).interactionApplications,[receipt]);
  assert.deepEqual(snapshot,original,'Projecting the same snapshot for multiple readers must preserve owner data');
  const widerThread={...thread,participants:[...thread.participants,casey.id]};
  assert.throws(()=>validateAccountChanges(snapshot,alice.id,[{kind:'comparison_thread',id:thread.id,value:widerThread,expectedRevision:1}]),/identity cannot be changed/);

  const item=(await handleActivity(store,alice,'list')).items.find(i=>i.route.entry===reply.id);
  assert(item);
  const {workspaceEnvelope}=await handleActivity(store,alice,'open',{id:item.id});
  assert.deepEqual(workspaceEnvelope.workspace.discussions.find(d=>d.id===reply.id),reply);
  assert(!Object.hasOwn(bobMap(workspaceEnvelope.workspace),'interactionApplications'));
  assert.equal((await handleActivity(store,casey,'list')).items.length,0);
  await assert.rejects(()=>handleActivity(store,casey,'open',{id:item.id}),e=>e.status===404);
  await edit(store,bob,w=>{bobMap(w).visibility='private';});
  await assert.rejects(()=>handleActivity(store,alice,'open',{id:item.id}),e=>e.status===404);
  await edit(store,bob,w=>{bobMap(w).visibility='shared';});
  assert((await view(store,alice)).workspace.discussions.some(d=>d.id===reply.id));
  assert.equal((await view(store,casey)).workspace.discussions.length,0);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const w=initialWorkspace(),[a,b]=w.maps,thread=startComparisonThread(w,a.id,b.id,a.ownerId);
  assert.equal(startComparisonThread(w,b.id,a.id,b.ownerId).id,thread.id);
  assert.equal(validateWorkspace(structuredClone(w)).comparisonThreads.length,1,'Empty comparisons survive a portable round trip');
  const proposal=recordComparison(w,{aMapId:a.id,bMapId:b.id,aNodeId:'a1',bNodeId:'a1',questionStatus:'matched',question:'Which starting point?',answerStatus:'partial'});
  assert.equal(proposal.comparisonId,thread.id);w.comparisons.push(proposal);
  const legacy=structuredClone(w);delete legacy.comparisonThreads;delete legacy.comparisons[0].comparisonId;
  const upgraded=validateWorkspace(legacy);assert.equal(upgraded.comparisonThreads[0].id,proposal.id);
  assert.equal(upgraded.comparisons[0].id,proposal.id);assert.deepEqual(upgraded.comparisons[0].judgments,proposal.judgments);
  const invalid=structuredClone(w);invalid.comparisons[0].comparisonId='unrelated-parent';
  assert.throws(()=>validateWorkspace(invalid),/overall comparison/);
  const store=memoryStore();await seedActor(store,alice);await seedActor(store,bob);await exerciseComparisonThreads(store);
  await checkConversationPrivacy();
  console.log('Empty shared comparisons, reversed concurrent creation, conversation privacy, parent references and portable upgrade passed.');
}
