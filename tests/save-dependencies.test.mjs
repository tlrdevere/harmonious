import assert from 'node:assert/strict';
import {fixture,alice,bob,organizer} from './facilitation-fixture.mjs';
import {addNode} from './accounts.test.mjs';
import {endorseNodes,transferNodes} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {saveAccountChanges,startAccountComparison} from '../worker/account-api.mjs';

const {db,store,changes}=await fixture();
const own=(ws,actor)=>ws.maps.find(m=>m.ownerId===actor.id);
const save=async(actor,edit)=>saveAccountChanges(store,actor.id,await changes(actor,edit));
const submit=batch=>delayed=>saveAccountChanges(delayed,bob.id,batch);
const hide=()=>save(alice,ws=>{own(ws,alice).visibility='private';});
const share=()=>save(alice,ws=>{own(ws,alice).visibility='shared';});
async function savedState(){
  return {snapshot:await store.snapshot(),events:(await db.query('select count(*) from public.harmonious_activity_events')).rows[0].count};
}

// Pause once between Worker validation and the real SQL transaction. Every
// retry reads from the database after the competing update has landed.
async function expectSingleCommit(pending,competing,error){
  const before=await store.snapshot();
  let committed,afterUpdate;
  const delayed={...store,async commit(...args){
    if(!afterUpdate){
      committed=await competing(store);
      afterUpdate=await savedState();
    }
    return store.commit(...args);
  }};
  if(error)await assert.rejects(()=>pending(delayed),error);
  else{
    const replay=await pending(delayed);
    assert.equal(replay.replayed,true);
    assert.deepEqual(replay.revisions,committed.revisions);
  }
  assert(afterUpdate,'The pending edit must pass initial validation and reach commit');
  assert.equal(afterUpdate.snapshot.revision,before.revision+1);
  assert.deepEqual(await savedState(),afterUpdate,'A conflict or replay must leave no extra records or notifications');
}

try{
  let source,linked,destination;
  await save(alice,ws=>{
    const map=own(ws,alice);
    map.visibility='shared';
    source={mapId:map.id,nodeId:addNode(ws,alice,'Open the library on weekends').id};
  });
  await save(bob,ws=>{
    destination={mapId:own(ws,bob).id,nodeId:addNode(ws,bob,'Extend weekday hours').id};
  });
  await save(organizer,ws=>{
    const map=own(ws,organizer);
    map.visibility='shared';
    const {mapping}=transferNodes(ws,{sourceMapId:source.mapId,targetMapId:map.id,nodeIds:[source.nodeId],mode:'linked'});
    linked={mapId:map.id,nodeId:mapping.get(source.nodeId)};
  });
  const sign=({mapId,nodeId},targetMapId=null)=>changes(bob,ws=>{
    endorseNodes(ws,{participantId:bob.id,sourceMapId:mapId,anchorId:nodeId,nodeIds:[nodeId],targetMapId}).method='authenticated';
  });
  await expectSingleCommit(submit(await sign(source)),()=>save(alice,ws=>{
    own(ws,alice).nodes.find(n=>n.id===source.nodeId).title='Open the library on Sundays';
  }),{status:409,message:/selected wording changed/});
  await expectSingleCommit(submit(await sign(source)),hide,{status:409,message:/no longer available to co-sign/});

  // Only Alice's visibility changes. The linked map, stored wording history
  // and Bob's placement map all retain their original record revisions.
  const placement=await sign(linked,destination.mapId);
  assert.deepEqual(placement.map(c=>c.kind).sort(),['endorsement','map']);
  await expectSingleCommit(submit(placement),share,{status:409,message:/selected wording changed/});

  // This batch writes only Bob's own map and a new idea. The copied node
  // still requires permission to use Alice's version at commit time.
  const copy=await changes(bob,ws=>{
    transferNodes(ws,{sourceMapId:source.mapId,targetMapId:destination.mapId,nodeIds:[source.nodeId],mode:'copy'});
  });
  assert.deepEqual(copy.map(c=>c.kind).sort(),['idea','map']);
  await expectSingleCommit(submit(copy),hide,{status:403,message:/copy source is unavailable/});
  await share();

  const pair={aMapId:destination.mapId,bMapId:source.mapId};
  await expectSingleCommit(delayed=>startAccountComparison(delayed,bob.id,pair),hide,{status:403,message:/another visible map/});
  await share();
  const {comparisonThread}=await startAccountComparison(store,bob.id,pair);
  // The request targets Bob's own node. It still depends on access to the
  // other participant's map through the existing comparison.
  const request=await changes(bob,ws=>{
    ws.discussions.push(makeDiscussion(ws,{comparisonId:comparisonThread.id,kind:'counterpart',action:'counterpart',
      target:{type:'node',...destination}},bob.id));
  });
  await expectSingleCommit(submit(request),hide,{status:403,message:/Both comparison maps must be available/});

  // Put the insertion first so a stale map later in the batch cannot leave
  // an orphaned wording identity, even if the database applies rows in order.
  const draft=ws=>addNode(ws,bob,'Coordinate with local schools');
  const stale=(await changes(bob,draft)).reverse();
  assert.deepEqual(stale.map(c=>c.kind),['idea','map']);
  await expectSingleCommit(submit(stale),()=>save(bob,ws=>{own(ws,bob).name='Library plans';}),
    {status:409,message:/changed in another session/});
  // Both tabs now submit the same complete map and idea. The second must
  // acknowledge the winning revision for each row without writing again.
  const fresh=submit(await changes(bob,draft));
  await expectSingleCommit(fresh,fresh);
}finally{
  await db.close();
}
console.log('Concurrent saves recheck shared wording, map visibility and comparison access, with atomic map edits and safe retries.');
