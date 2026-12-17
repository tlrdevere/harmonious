import assert from 'node:assert/strict';
import {communityScope,projectCommunityWorkspace,validateCommunityChanges} from '../worker/community-policy.mjs';
import {projectActivity} from '../worker/activity-api.mjs';
import {accountKey,accountChanges,ownedAccountRecords} from '../dist/account-model.mjs';
import {newId,startComparisonThread} from '../dist/workspace.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {counterpartUnlinkInput,counterpartLinks,counterpartRecords} from '../dist/counterparts.mjs';
import {standstillState,standstillProposalMetadata,standstillEventMetadata} from '../dist/standstill.mjs';

// Deliberately give the Worker all three memberships' records. It must
// enforce the same visibility rules independently of the database filter.
const [a,b,c]=Array.from({length:3},()=>crypto.randomUUID());
const snapshot={records:[a,b,c].map((id,i)=>({kind:'profile',id,ownerId:id,revision:1,value:{id,name:'Reader '+i}}))};
const envelope=actor=>projectCommunityWorkspace(snapshot,actor);
const read=actor=>envelope(actor).workspace;
const row=(kind,id)=>snapshot.records.find(r=>r.kind===kind&&r.id===id);
const update=(kind,value)=>({kind,id:value.id,value,expectedRevision:row(kind,value.id)?.revision||0});
const deny=(actor,batch,options)=>assert.throws(()=>validateCommunityChanges(snapshot,actor,batch,options));
function save(actor,batch,options){
  for(const {kind,id,value,expectedRevision} of validateCommunityChanges(snapshot,actor,batch,options)){
    const old=row(kind,id);
    if(old)Object.assign(old,{value,revision:expectedRevision+1});
    else snapshot.records.push({kind,id,ownerId:actor,value,revision:1});
  }
}
function edit(actor,mutate){
  const {workspace,ownedKeys,revisions}=envelope(actor);
  const mine=()=>ownedAccountRecords(workspace,actor,ownedKeys);
  const baseline=new Map(mine().map(r=>[accountKey(r.kind,r.id),r.value]));
  mutate(workspace);
  return accountChanges(mine(),baseline,revisions);
}
function visibility(actor,target,visibility){
  save(actor,[update('map',{...row('map',target.mapId).value,visibility})],{sharing:true});
}
function node(ws,map,title){
  const n=createChildStatement(map.nodes,'status',newId('node')).node;
  n.title=title;map.nodes.push(n);synchronizeIdeas(ws,map);
  return {type:'node',mapId:map.id,nodeId:n.id};
}
function create(actor,title){
  let target;
  save(actor,edit(actor,ws=>{
    const map=createOwnedMap(ws,{ownerId:actor,name:title});
    map.visibility='private';target=node(ws,map,title);
  }));
  return target;
}
const mine=create(a,'Local food'),theirs=create(b,'Seasonal choices'),third=create(c,'Farming');
const other=create(a,'Another worldview');
for(const [actor,target] of [[b,theirs],[c,third],[a,other]])visibility(actor,target,'shared');
const pair=(actor,x,y)=>update('comparison_thread',startComparisonThread(read(actor),x.mapId,y.mapId,actor));
const opening=pair(a,mine,theirs),thread=opening.value;
deny(a,[opening]);
deny(a,[pair(a,mine,other)],{startThread:true});
deny(c,[pair(c,theirs,other)],{startThread:true});
deny(a,[{...opening,value:{...thread,participants:[a,b,c]}}],{startThread:true});
save(a,[opening],{startThread:true});
const entry=r=>({type:'entry',entryId:r.id});
const record=(ws,actor,input,old)=>makeDiscussion(ws,{comparisonId:thread.id,...input},actor,old);
const post=(actor,input,old)=>{
  const value=record(read(actor),actor,input,old);
  save(actor,[update('discussion',value)]);return value;
};
const inquiry={kind:'interaction',action:'request_explanation',target:theirs,body:'How do you decide?',
  interaction:{mode:'inquiry',options:[]}};
const question=post(a,inquiry);
assert.equal(read(a).discussions.length,1);
assert.deepEqual(read(b).comparisonThreads,[]);
assert(!JSON.stringify(envelope(b)).includes(question.id));
const stale=record(read(a),a,{...inquiry,body:'Another question'});
const publish=update('map',{...row('map',mine.mapId).value,visibility:'shared'});
deny(a,[publish,update('discussion',stale)]);
deny(a,[publish,update('discussion',stale)],{sharing:true});
visibility(a,mine,'shared');
assert.equal(read(b).discussions[0].body,question.body);

// A visible third map, even one owned by the author, cannot be a citation.
for(const target of [third,other]){
  const outside=record(read(a),a,{...inquiry,interaction:{...inquiry.interaction,reference:target}});
  deny(a,[update('discussion',outside)]);
}
const reply={kind:'interaction',action:'respond',target:entry(question),body:'A concrete example.',
  interaction:{mode:'inquiry',options:['answer'],reference:theirs}};
const response=post(b,reply);
const revision=record(read(b),b,{...response,body:'A clearer example.'},response);
deny(b,[update('discussion',{...revision,history:[{...revision.history[0],body:'Forged history'}]})]);
deny(b,[update('discussion',{...revision,reviewedSources:[{...revision.sourceSnapshots[0],wording:{body:'Injected'}}]})]);
deny(a,[update('discussion',revision)]);
save(b,[update('discussion',revision)]);
const another=pair(a,other,theirs);
save(a,[another],{startThread:true});
deny(b,[update('discussion',{...response,id:newId('discussion'),comparisonId:another.id})]);

// Respond with a new node in the same transaction. A third member can read
// the node without even the comparison ID or message revision appearing.
let newNode;
const batch=edit(b,ws=>{
  const map=ws.maps.find(m=>m.id===theirs.mapId);
  newNode=node(ws,map,'An independent public idea');map.revision++;
  ws.discussions.push(record(ws,b,{...reply,interaction:{...reply.interaction,reference:newNode}}));
});
save(b,batch);
assert(read(c).maps.some(m=>m.nodes.some(n=>n.id===newNode.nodeId)));
assert.equal(read(a).discussions.find(d=>d.interaction.reference?.target.nodeId===newNode.nodeId).body,reply.body);
const thirdView=JSON.stringify(envelope(c));
for(const id of [question.id,thread.id,another.id,response.id,response.body])assert(!thirdView.includes(id));

const connection={type:'edge',mapId:theirs.mapId,edgeId:newId('relation')};
save(b,edit(b,ws=>{
  const map=ws.maps.find(m=>m.id===connection.mapId);
  map.relations.push({id:connection.edgeId,type:'cause',from:theirs.nodeId,to:newNode.nodeId,note:'How these fit'});
  map.revision++;
}));
const edgeQuestion=post(a,{...inquiry,target:connection});
const edgeAnswer=post(b,{...reply,target:entry(edgeQuestion)});
const source=read(a).discussions.find(r=>r.id===edgeQuestion.id).sourceSnapshots[0];
assert.deepEqual(source.target,connection);
assert.equal(source.wording.from.title,'Seasonal choices');
assert.equal(source.wording.to.title,'An independent public idea');
assert.equal(edgeAnswer.target.entryId,edgeQuestion.id);

const request=post(a,{kind:'counterpart',action:'counterpart',target:mine,body:'Related?'});
post(b,{kind:'reply',action:'no_position',target:entry(request),layer:'inquiries',body:'Unsure.'});
post(b,{kind:'correspondence',action:'counterpart_link',target:mine,other:theirs});
assert.equal(counterpartLinks(read(a),thread.id).length,1);
post(a,counterpartUnlinkInput(read(a),thread.id,mine,theirs));
assert.equal(counterpartLinks(read(b),thread.id).length,0);

const dispute=post(a,{kind:'interaction',action:'dispute',target:theirs,body:'Which evidence?',
  interaction:{mode:'argument',options:['factual_basis']}});
const answer=post(b,{kind:'interaction',action:'respond',target:entry(dispute),body:'Our measurements.',
  interaction:{mode:'argument',options:['reply'],replyTo:{entryId:dispute.id,version:dispute.version}}});
const targeted=record(read(a),a,{kind:'interaction',action:'respond',target:entry(dispute),body:'Which year?',
  interaction:{mode:'argument',options:['reply'],replyTo:{entryId:answer.id,version:answer.version}}});
const moved=structuredClone(targeted);
moved.interaction.replyTo={entryId:response.id,version:response.version};
deny(a,[update('discussion',moved)]);
save(a,[update('discussion',targeted)]);
assert.deepEqual(read(b).discussions.find(r=>r.id===targeted.id).interaction.replyTo,{entryId:answer.id,version:1});
const proposal=post(a,{kind:'standstill',action:'propose_standstill',target:theirs,body:'Different standards.',
  standstill:standstillProposalMetadata(read(a),thread.id,answer.id)});
post(b,{kind:'standstill',action:'confirm_standstill',target:entry(proposal),standstill:standstillEventMetadata(read(b),proposal)});
assert.equal(standstillState(read(a),proposal.id).state,'confirmed');
assert.deepEqual(read(c).discussions,[]);

visibility(b,theirs,'private');
assert.deepEqual(read(a).comparisonThreads,[]);
for(const id of [thread.id,another.id,question.id,proposal.id,dispute.id])assert(!JSON.stringify(envelope(a)).includes(id));
deny(a,[update('discussion',stale)]);
visibility(b,theirs,'shared');
assert.equal(standstillState(read(a),proposal.id).state,'confirmed');

// Removing an edge or an earlier citation must not leave its cached text
// in results, history, a descendant response, Activity or a revision key.
const cited=post(a,{...inquiry,body:'Which local idea?',interaction:{...inquiry.interaction,reference:newNode}});
post(a,{...inquiry,body:'Updated question'},cited);
const descendant=post(b,{...reply,target:entry(cited)});
const activity=()=>projectActivity({...communityScope(snapshot,b),events:[{id:'1',eventType:'inquiry',
  authorId:a,recipientId:b,recordKind:'discussion',recordId:cited.id}]},b);
assert.equal(activity().items.length,1);
save(b,edit(b,ws=>{
  const map=ws.maps.find(m=>m.id===theirs.mapId);
  map.relations=[];map.revision++;
}));
for(const actor of [a,b]){
  assert(!JSON.stringify(envelope(actor)).includes(edgeQuestion.id));
  assert(!JSON.stringify(envelope(actor)).includes(edgeAnswer.id));
  assert(read(actor).discussions.some(r=>r.id===cited.id));
}
const link=post(b,{kind:'correspondence',action:'counterpart_link',target:newNode,other:mine});
save(b,edit(b,ws=>{
  const map=ws.maps.find(m=>m.id===theirs.mapId);
  map.nodes=map.nodes.filter(n=>n.id!==newNode.nodeId);map.revision++;
}));
assert.equal(activity().items.length,0);
for(const actor of [a,b]){
  const visible=envelope(actor);
  for(const id of [cited.id,descendant.id])assert(!JSON.stringify(visible).includes(id));
  const [remaining]=counterpartRecords(visible.workspace,thread.id);
  assert.equal(remaining.id,link.id);
  assert(!JSON.stringify(remaining).includes('An independent public idea'));
}
post(a,counterpartUnlinkInput(read(a),thread.id,mine,newNode));
assert.deepEqual(counterpartRecords(read(b),thread.id),[]);
assert(row('discussion',link.id).value.sourceSnapshots,'Redaction only affects the projected view');
console.log('Community conversation policy passed for private sources, pair-only replies, counterpart decisions, targeted disputes and standstills.');
