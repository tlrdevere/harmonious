import assert from 'node:assert/strict';
import {fixture,alice,bob,organizer,outsider} from './facilitation-fixture.mjs';
import {addNode} from './accounts.test.mjs';
import {eraseAccount} from './account-erasure-fixture.mjs';
import {accountWorkspace,deleteAccountMap,saveAccountChanges,startAccountComparison} from '../worker/account-api.mjs';
import {handleActivity} from '../worker/activity-api.mjs';
import {createOwnedMap,endorseNodes,transferNodes} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {startQuestionnaire,saveQuestionnaireDraft} from '../dist/questionnaire-model.mjs';
import {recordComparison,validateWorkspace} from '../dist/workspace.mjs';
import {saveArgumentNode,saveArgumentEdge,argumentNodeRef} from '../dist/argument.mjs';

const {db,store,changes,command}=await fixture();
const save=async(actor,edit)=>saveAccountChanges(store,actor.id,await changes(actor,edit));
const own=(ws,actor)=>ws.maps.find(m=>m.ownerId===actor.id);
const read=async actor=>(await accountWorkspace(store,actor)).workspace;
const copy='Kept by the other map',linked='Placed by a co-sign',secret='Uncopied wording',question='What do you mean here?';
const unrelated='How would you evaluate this?',citation='See the third map';
const pending='Unpublished draft',answer='An unfinished answer',privateEdit='Latest private wording';
const sign=(ws,actor,node,targetMapId)=>endorseNodes(ws,{participantId:actor.id,sourceMapId:node.mapId,
  nodeIds:[node.nodeId],anchorId:node.nodeId,targetMapId}).method='authenticated';
const node=(ws,actor,title)=>({type:'node',mapId:own(ws,actor).id,nodeId:addNode(ws,actor,title).id});
let source,placement,privateNode,other,removed;
try{
  const ctx={participantId:alice.id,grantVersion:1};
  await command(organizer,'grant',{participantId:alice.id,expectedVersion:0,attested:true});
  const draft=await command(organizer,'draft',{...ctx,changes:await changes(alice,ws=>{own(ws,alice).nodes[0].summary='Assisted wording';})});
  await command(alice,'approve',{...ctx,draftId:draft.draftId,draftVersion:1});
  await command(organizer,'draft',{...ctx,changes:await changes(alice,ws=>{own(ws,alice).nodes[0].summary=pending;})});
  await save(alice,ws=>{
    own(ws,alice).visibility='shared';
    source=node(ws,alice,copy);placement=node(ws,alice,linked);privateNode=node(ws,alice,secret);
    const m=createOwnedMap(ws,{ownerId:alice.id,name:'Previously deleted'});m.visibility='private';removed=m.id;
    const unfinished=createOwnedMap(ws,{ownerId:alice.id,name:'Questionnaire draft'});unfinished.visibility='private';
    saveQuestionnaireDraft(startQuestionnaire(unfinished),{2:{note:answer}});
  });
  await deleteAccountMap(store,alice,{id:removed,expectedRevision:1});
  await save(bob,ws=>{
    const m=own(ws,bob);m.visibility='shared';other=node(ws,bob,'Surviving idea');
    transferNodes(ws,{sourceMapId:source.mapId,nodeIds:[source.nodeId],targetMapId:m.id,mode:'copy'});
    sign(ws,bob,placement,m.id);
  });
  await save(alice,ws=>sign(ws,alice,other));
  await save(outsider,ws=>{own(ws,outsider).visibility='shared';sign(ws,outsider,other);});
  const pair={aMapId:source.mapId,bMapId:other.mapId};
  const {comparisonThread:thread}=await startAccountComparison(store,bob.id,pair);
  await save(bob,ws=>{
    ws.discussions.push(makeDiscussion(ws,{kind:'interaction',action:'request_explanation',comparisonId:thread.id,
      target:privateNode,body:question,interaction:{mode:'inquiry',options:[]}},bob.id));
    ws.comparisons.push(recordComparison(ws,{...pair,aNodeId:source.nodeId,bNodeId:other.nodeId,
      question:'How should we decide?',questionStatus:'matched',answerStatus:'divergent'},null,bob.id));
  });
  await save(bob,ws=>{
    const p=ws.comparisons[0],context={comparisonId:p.comparisonId,proposalId:p.id,proposalRevision:p.proposalVersions.at(-1).revision};
    const ground=saveArgumentNode(ws,{...context,kind:'ground',title:'Private reasoning'},bob.id);
    ws.argumentNodes.push(ground);
    ws.argumentEdges.push(saveArgumentEdge(ws,{...context,from:argumentNodeRef(ws,ground.id),to:{type:'source',side:'a'},relation:'supports'},bob.id));
  });
  await handleActivity(store,bob,'mute',{comparisonId:thread.id,muted:true});
  assert((await handleActivity(store,alice,'list')).items.some(i=>i.body===question));
  const {comparisonThread:survivor}=await startAccountComparison(store,outsider.id,
    {aMapId:own(await read(outsider),outsider).id,bMapId:other.mapId});
  await save(outsider,ws=>{
    const input={kind:'interaction',comparisonId:survivor.id,target:other};
    ws.discussions.push(makeDiscussion(ws,{...input,action:'request_explanation',body:unrelated,
      interaction:{mode:'inquiry',options:[]}},outsider.id));
    ws.discussions.push(makeDiscussion(ws,{...input,action:'offer_reason',body:citation,
      interaction:{mode:'inquiry',options:[],reference:privateNode}},outsider.id));
  });
  assert((await read(bob)).discussions.some(d=>d.body===citation));
  await save(alice,ws=>{
    const map=ws.maps.find(m=>m.id===source.mapId);
    map.visibility='private';
    map.nodes.find(n=>n.id===placement.nodeId).title=privateEdit;
  });
  const stale=await changes(bob,ws=>{own(ws,bob).name='Pre-erasure edit';});
  const before=await store.snapshot();
  assert(before.facilitationHistory.length&&before.facilitationDrafts.length&&before.facilitationOperations.length);
  for(const value of [answer,pending,privateEdit])assert(JSON.stringify(before).includes(value));
  assert(before.records.find(r=>r.id===removed).value.deletedAt);
  // Fail the very last step and check that every prior deletion, attribution
  // edit and activity change rolled back and the caller retained its role.
  const inbox=await store.activitySnapshot(bob.id);
  await db.exec('reset role; create table fixture_hold (id uuid references auth.users(id))');
  await db.query('insert into fixture_hold values ($1)',[alice.id]);
  await db.exec('set role service_role');
  await assert.rejects(()=>eraseAccount(db,alice.id),e=>e.code==='23503'&&e.table==='fixture_hold');
  assert.equal((await db.query('select current_user')).rows[0].current_user,'service_role');
  assert.deepEqual(await store.snapshot(),before);
  assert.deepEqual(await store.activitySnapshot(bob.id),inbox);
  await db.exec('reset role; drop table fixture_hold; set role service_role');
  assert.equal(await eraseAccount(db,alice.id),true);
  const after=await store.snapshot();
  assert.equal(after.revision,before.revision+1);
  assert(!after.records.some(r=>r.ownerId===alice.id));
  for(const key of ['facilitationHistory','facilitationDrafts','facilitationOperations','facilitationGrants'])assert.deepEqual(after[key],[]);
  assert.equal((await db.query('select id from auth.users where id=$1',[alice.id])).rows.length,0);
  await assert.rejects(()=>accountWorkspace(store,alice),e=>e.status===403);
  await assert.rejects(()=>store.activitySnapshot(alice.id),e=>e.status===403);
  await assert.rejects(()=>saveAccountChanges(store,bob.id,stale),e=>e.status===409);
  for(const actor of [bob,outsider,organizer]){
    const ws=await read(actor);
    validateWorkspace(ws);
    assert.deepEqual(ws.endorsements.map(e=>e.participantId),[outsider.id]);
    for(const key of ['comparisons','argumentNodes','argumentEdges'])assert.deepEqual(ws[key],[]);
    assert.deepEqual(ws.comparisonThreads.map(t=>t.id),actor===organizer?[]:[survivor.id]);
    assert.deepEqual(ws.discussions.map(d=>d.body),actor===organizer?[]:[unrelated]);
    for(const content of [after,await store.accountSnapshot(actor.id),await store.activitySnapshot(actor.id),ws]){
      const text=JSON.stringify(content);
      for(const value of [alice.id,alice.name,source.mapId,removed,thread.id,question,secret,citation,pending,answer,privateEdit,'Private reasoning','Assisted wording'])
        assert(!text.includes(value),'Erased data remained in a snapshot: '+value);
    }
  }
  const activity=await handleActivity(store,bob,'list');
  assert.deepEqual(activity.mutedComparisons,[]);
  assert.equal(activity.items.length,2,'Keep the unrelated question and co-sign notifications');
  await save(bob,ws=>{
    for(const title of [copy,linked]){
      const n=own(ws,bob).nodes.find(n=>n.title===title);
      assert(n.deletedSource&&!n.copiedFrom);
      n.title+=' edited';
    }
  });
  const saved=own(await read(bob),bob);
  for(const title of [copy,linked])assert(saved.nodes.some(n=>n.title===title+' edited'&&n.deletedSource));
  assert.equal(await eraseAccount(db,alice.id),false);
}finally{await db.close();}
console.log('Offline erasure rehearsal passed for Auth, history, both sides of a pair, scoped reads and editable retained copies.');
