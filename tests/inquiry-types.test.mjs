import {understandingChecks} from '../dist/inquiry-review.mjs';
import assert from 'node:assert/strict';
import {addNode,alice,bob,memoryStore,seedActor,edit,view} from './accounts.test.mjs';
import {startAccountComparison} from '../worker/account-api.mjs';
import {validateAccountChanges} from '../worker/account-policy.mjs';
import {makeDiscussion,discussionHealth,discussionSnapshots,validateDiscussions} from '../dist/discussion.mjs';
import {interactionOptions,optionsForClassification,isUnderstandingCheck} from '../dist/interaction-grammar.mjs';
import {interactionPresentation,nodeAssessment,conversationOverview} from '../dist/interaction-presentation.mjs';
import {interactionApplicationPreview} from '../dist/interaction-application.mjs';

const store=memoryStore(),nodes={};
for(const actor of [alice,bob]){
  await seedActor(store,actor);
  await edit(store,actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);map.visibility='shared';
    const node=addNode(ws,actor,actor===alice?'Allow evening visits':'Keep the library open later on Fridays');
    nodes[actor.name]={type:'node',mapId:map.id,nodeId:node.id};
  });
}
const target=nodes.Bob;
const {comparisonThread:{id:comparisonId}}=await startAccountComparison(store,alice.id,{aMapId:nodes.Alice.mapId,bMapId:target.mapId});
const read=async actor=>(await view(store,actor)).workspace;
const entry=r=>({type:'entry',entryId:r.id});
const send=async(actor,action,options,body='',source=target,old=null,reference=null)=>{
  let next;
  await edit(store,actor,ws=>{
    next=makeDiscussion(ws,{kind:'interaction',comparisonId,action,target:source,body,interaction:{mode:'inquiry',options,reference}},actor.id,old);
    ws.discussions=ws.discussions.filter(r=>r.id!==next.id);ws.discussions.push(next);
  });
  return next;
};
const ids=options=>options.map(o=>o.id);
const before=await read(alice);
assert.deepEqual(ids(interactionOptions(before,target,'request_reason')),['reason','source','assumption','change_mind','other']);
assert.deepEqual(ids(interactionOptions(before,target,'request_explanation')),['term','scope','example','exception','understanding','other']);
assert.deepEqual(ids(optionsForClassification({targetType:'node'},'request_explanation',4)),['term','scope','other']);
assert.deepEqual(ids(optionsForClassification({targetType:'edge',edgeType:'reason'},'request_reason',8)),[]);
assert.equal(optionsForClassification({targetType:'edge',edgeType:'reason'},'dispute',4).find(o=>o.id==='exception').signal,'Logical');

const reason=await send(alice,'request_reason',['change_mind','source','assumption']);
const example=await send(alice,'request_explanation',['exception','term','example']);
for(const r of [reason,example]){
  assert.equal(r.interaction.version,8);
  assert.deepEqual(r.interaction.signals,[]);
  assert.deepEqual(ids(interactionOptions(before,target,r.action)).filter(o=>r.interaction.options.includes(o)),r.interaction.options);
  assert.deepEqual(ids(interactionOptions(await read(bob),entry(r),'respond')),['answer','dont_know','other']);
  await assert.rejects(send(bob,'respond',['accurate'],'',entry(r)),/apply to this source/);
  const answer=await send(bob,'respond',['answer'],'Most visitors work on Fridays.',entry(r));
  assert.equal(answer.interaction.version,4);
  assert.equal(interactionApplicationPreview(await read(bob),answer.id,bob.id).operation,r===reason?'reason':'revise');
}
// Ordinary questions can add or drop the new choices. Existing answers keep
// their original intent and revision, never turning into an accuracy judgment.
const earlier=await send(alice,'request_explanation',['term'],'What counts as later?',target,example);
assert.equal(earlier.interaction.version,4);
assert.equal(earlier.history[0].interaction.version,8);
assert.deepEqual(interactionPresentation(await read(alice),earlier.history[0]).choices,['A word or term','A concrete example','An exception']);
await assert.rejects(send(alice,'request_explanation',['understanding'],'Your view',target,earlier),/separate question|understanding feedback/);

const ask=(body,options=['understanding'])=>send(alice,'request_explanation',options,body);
await assert.rejects(ask('  \n '),/your own words/);
await assert.rejects(ask('Your view',['understanding','example']),/separately/);
await assert.rejects(ask('Your view',['understanding','other']),/separately/);
await assert.rejects(ask('Your view',['understanding','understanding']),/apply to this source/);
await assert.rejects(send(bob,'request_explanation',['understanding'],'My view'),/other person/);
await assert.rejects(send(alice,'request_reason',['understanding'],'Your view'),/apply to this source/);
await assert.rejects(send(alice,'request_explanation',['example'],'',{...target,nodeId:'status'}),/ordinary node/);
const check=await ask('You want extended hours every evening.');
assert(isUnderstandingCheck(check));
assert.equal(check.interaction.recipientId,bob.id);
const presented=interactionPresentation(await read(alice),check);
assert.equal(presented.label,'Check my understanding');
assert.equal(presented.preview,check.body);
assert.deepEqual(ids(interactionOptions(await read(bob),entry(check),'respond')),['accurate','partly_accurate','misunderstood','unsure']);
await assert.rejects(send(alice,'request_explanation',['example'],'',target,check),/separate question/);
await assert.rejects(send(alice,'respond',['accurate'],'',entry(check)),/other person|Only the person/);
const reply=(options,body='')=>send(bob,'respond',options,body,entry(check));
for(const bad of ['answer','dont_know','other','accept','reply'])await assert.rejects(reply([bad],'Explanation'),/apply to this source/);
for(const bad of [[],['accurate','unsure']])await assert.rejects(reply(bad),/one response/);
for(const bad of ['partly_accurate','misunderstood'])await assert.rejects(reply([bad],' \t'),/needs correcting/);
const correction=await send(bob,'respond',['partly_accurate'],'Just Fridays.',entry(check),null,nodes.Bob);
assert.equal(correction.interaction.reference.snapshot.label,'Keep the library open later on Fridays');
assert.equal(correction.interaction.recipientId,alice.id);
assert.equal(correction.interaction.version,8);
assert.equal(interactionPresentation(await read(alice),correction).label,'Partly accurate');
const clarified=await ask('You mean on Friday evenings only.');
const accurate=await send(bob,'respond',['accurate'],'',entry(clarified));
const after=await read(alice);
assert.deepEqual(after.maps,before.maps);
assert.equal(nodeAssessment(after,comparisonId,target,alice.id).state,'unassessed');
const ownerView=await read(bob);
assert.throws(()=>interactionApplicationPreview(ownerView,accurate.id,bob.id),/no map change/);
assert.deepEqual(conversationOverview(after,comparisonId,{query:'captures my view'})[0].threads.map(t=>t.entry.id),[clarified.id]);
assert.equal(discussionHealth(after,correction).state,'current');
const outside=[
  {...check,id:'another-pair',comparisonId:'other'},
  {...check,id:'different-map',target:{...target,mapId:'other'}},
  {...check,id:'different-node',target:{...target,nodeId:'other'}},
  {...check,id:'withdrawn',status:'withdrawn'},
  {...correction,id:'another-author',authorId:'outsider'},
  {...correction,id:'withdrawn-reply',status:'withdrawn'}
];
assert.deepEqual(understandingChecks(after.discussions,check,'outsider'),[]);
for(const actor of [alice,bob]){
  const rows=understandingChecks([...after.discussions,...outside],check,actor.id);
  assert.deepEqual(rows.map(r=>[r.question.id,...r.replies.map(a=>a.id)]),[[check.id,correction.id],[clarified.id,accurate.id]]);
}

// Bypass the composer. A tampered response cannot become an ordinary answer or
// target another question, even in an imported workspace or a batched edit.
const snapshot=await store.snapshot();
for(const mutate of [
  r=>{r.interaction.version=4;r.interaction.options=['answer'];},
  r=>{r.interaction.options=['partly_accurate'];},
  r=>{r.interaction.mode='compare';},
  r=>{r.interaction.signals=[{optionId:'accurate',tag:'Factual'}];},
  r=>{r.target=entry(earlier);r.sourceSnapshots=discussionSnapshots(after,r);}
]){
  const forged=structuredClone(accurate);forged.id=crypto.randomUUID();mutate(forged);
  assert.throws(()=>validateDiscussions({...after,discussions:[...after.discussions,forged]}),/understanding feedback|correcting|metadata|signals/);
  assert.throws(()=>validateAccountChanges(snapshot,bob.id,[{kind:'discussion',id:forged.id,expectedRevision:0,value:forged}]));
}
const edited=await send(alice,'request_explanation',['understanding'],'Only on Friday evenings in winter?',target,clarified);
const revised=await read(bob);
assert.equal(discussionHealth(revised,accurate).state,'changed');
assert.equal(interactionPresentation(revised,accurate).label,'Earlier wording · That captures my view');
assert.equal(accurate.sourceSnapshots[0].wording.body,clarified.body);
const altered=structuredClone(revised);
altered.discussions.find(r=>r.id===edited.id).history[0].interaction.options=['example'];
assert.throws(()=>validateDiscussions(altered),/separate question/);
const redirected=structuredClone(revised);
redirected.discussions.find(r=>r.id===edited.id).history[0].interaction.recipientId='another-person';
assert.throws(()=>validateDiscussions(redirected),/recipient/);
const unsure=await send(bob,'respond',['unsure'],'',entry(edited));
assert.equal(discussionHealth(await read(alice),unsure).state,'current');
assert.equal(interactionPresentation(await read(bob),unsure).label,"I'm not sure");
await edit(store,bob,ws=>{ws.maps.find(m=>m.id===target.mapId).visibility='private';});
assert(!(await read(alice)).discussions.some(r=>r.comparisonId===comparisonId));
console.log('Node inquiries, owner feedback, retained revisions, visibility and unchanged map positions passed.');
