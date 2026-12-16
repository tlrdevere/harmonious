import assert from 'node:assert/strict';
import {fixture,alice,bob,organizer,outsider} from './facilitation-fixture.mjs';
import {addNode,edit} from './accounts.test.mjs';
import {createOwnedMap} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {startAccountComparison} from '../worker/account-api.mjs';
import {eraseAccount} from './account-erasure-fixture.mjs';

const {db,store,command,changes}=await fixture();
const one=async(sql,args=[])=>(await db.query(sql,args)).rows[0]?.data;
const block=(actor,peer,value=true)=>one('select harmonious_block($1,$2,$3) data',[actor.id,peer.id,value]);
const generation=()=>one('select revision data from harmonious_generation where id');
const context={participantId:alice.id,grantVersion:1};
const page=after=>one("select harmonious_account_snapshot($1,'[]',$2,1) data",[alice.id,after]);
const events=async actor=>(await store.activitySnapshot(actor.id)).events;
const refs=new Map();

try{
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    for(const sql of [
      'select * from harmonious_blocks',
      'select harmonious_block(null,null,true)',
      'select harmonious_block_state(null,null,true)',
      "select harmonious_account_snapshot_base(null,'[]')",
      'select harmonious_activity_snapshot_base(null,true)',
      "select harmonious_facilitation_snapshot_base(null,false,'list','{}')"
    ])await assert.rejects(()=>db.query(sql),e=>e.code==='42501');
    await db.exec('reset role');
  }
  await db.exec('set role service_role');
  const start=await generation();
  await assert.rejects(()=>block(alice,alice),e=>e.code==='PT400');
  await assert.rejects(()=>block(alice,bob,null),e=>e.code==='PT400');
  await assert.rejects(()=>block(alice,{id:crypto.randomUUID()}),e=>e.code==='PT403');
  await assert.rejects(()=>block({id:crypto.randomUUID()},bob),e=>e.code==='PT403');
  assert.equal(await generation(),start);

  let privateId;
  for(const person of [alice,bob,outsider]){
    await edit(store,person,ws=>{
      const map=ws.maps.find(m=>m.ownerId===person.id);
      map.visibility='shared';
      refs.set(person,{type:'node',mapId:map.id,nodeId:addNode(ws,person,person.name+' shared idea').id});
      if(person===bob){
        const hidden=createOwnedMap(ws,{name:'Only Bob can see this map',ownerId:bob.id});
        hidden.visibility='private';privateId=hidden.id;
      }
    });
  }
  const thread=async person=>(await startAccountComparison(store,person.id,
    {aMapId:refs.get(person).mapId,bMapId:refs.get(alice).mapId})).comparisonThread.id;
  const pair=await thread(bob),unrelated=await thread(outsider);
  function inquiry(ws,author,recipient,comparisonId,body,reference=null){
    return makeDiscussion(ws,{kind:'interaction',action:'request_reason',comparisonId,
      target:refs.get(recipient),body,interaction:{mode:'inquiry',options:['reason'],reference}},author.id);
  }
  await edit(store,alice,ws=>ws.discussions.push(inquiry(ws,alice,bob,pair,'For Bob')));
  await edit(store,bob,ws=>ws.discussions.push(inquiry(ws,bob,alice,pair,'For Alice')));
  await edit(store,outsider,ws=>ws.discussions.push(inquiry(ws,outsider,alice,unrelated,'Unrelated question')));
  await command(organizer,'grant',{participantId:alice.id,expectedVersion:0,attested:true});
  const pending=await command(organizer,'draft',{...context,changes:await changes(alice,ws=>{
    ws.discussions.push(makeDiscussion(ws,{kind:'interaction',action:'dispute',comparisonId:pair,
      target:refs.get(bob),body:'Waiting for review',interaction:{mode:'argument',options:['feasibility']}},alice.id));
  })});
  const menu=actor=>store.facilitationSnapshot(actor.id,actor===organizer);
  for(const actor of [alice,organizer])assert.equal((await menu(actor)).facilitationDrafts[0].id,pending.draftId);
  const stale=await changes(alice,ws=>ws.discussions.push(inquiry(ws,alice,bob,pair,'Never sent')));
  const before=await generation();
  assert.deepEqual(await block(alice,bob),{blocked:true});
  assert.equal(await generation(),before+1);
  assert.deepEqual(await block(alice,bob),{blocked:true});
  assert.deepEqual(await block(bob,alice,false),{blocked:false});
  assert.equal(await generation(),before+1,'Retries and removing an absent outgoing block do not change the generation');
  await assert.rejects(()=>store.commit(alice.id,before,stale),e=>e.snapshotChanged);
  assert(!JSON.stringify(await store.snapshot()).includes('Never sent'));

  // Direction is private to the owner's settings. Membership is symmetric
  // for the Worker, including previously seen private source IDs.
  const first=await page(null);
  assert.deepEqual(first.blockedMembers,[bob]);
  assert.deepEqual(first.blockedIds,[bob.id]);
  assert.deepEqual(first.blockedMapIds,[refs.get(bob).mapId,privateId].sort());
  assert(first.next);
  const second=await page(first.next);
  for(const key of ['blockedIds','blockedMapIds','blockedMembers'])assert(!Object.hasOwn(second,key));
  const inverse=await store.accountSnapshot(bob.id);
  assert.deepEqual(inverse.blockedIds,[alice.id]);
  assert(!inverse.blockedMembers);
  assert(!(await store.accountSnapshot(outsider.id)).blockedIds);
  for(const actor of [alice,bob]){
    for(const open of [false,true]){
      const snapshot=await store.activitySnapshot(actor.id,open);
      assert.deepEqual(snapshot.blockedIds,[actor===alice?bob.id:alice.id]);
      assert(!snapshot.blockedMembers);
      assert(snapshot.events.find(e=>e.comparisonId===pair).suppressed);
    }
  }
  for(const actor of [alice,organizer])assert.deepEqual((await menu(actor)).facilitationDrafts,[]);
  assert.deepEqual((await store.facilitationSnapshot(organizer.id,true,'workspace',context)).blockedIds,[bob.id]);
  await block(organizer,outsider);
  const approvedView=await store.facilitationSnapshot(alice.id,false,'approve',{...context,draftId:pending.draftId});
  assert.deepEqual(approvedView.blockedIds,[bob.id,outsider.id]);
  assert(!approvedView.blockedMembers);

  // A third party may cite the hidden map without knowing anyone's block
  // status. Its recipients must never get delayed unread alerts on unblock.
  let citation;
  await edit(store,outsider,ws=>{
    citation=inquiry(ws,outsider,alice,unrelated,'Question with a third-party source',refs.get(bob));
    ws.discussions.push(citation);
  });
  const hiddenDraft=changes=>one('select harmonious_blocked_draft($1) data',
    [{participantId:alice.id,operatorId:organizer.id,changes}]);
  for(const value of [{target:{entryId:citation.id}},{history:[{comparisonId:pair}]},
    {history:[{target:{mapId:privateId}}]}]){
    assert(await hiddenDraft([{kind:'discussion',id:'proposed',value}]));
  }
  // The settings pair need not include the author when a blocked person
  // recorded a contribution for a third party.
  const eventID=await one(`insert into harmonious_activity_events
    (record_kind,record_id,revision,event_type,author_id,recorder_id,comparison_id)
    values('discussion',$1,2,'inquiry',$2,$3,$4) returning id data`,[citation.id,outsider.id,bob.id,unrelated]);
  const delivery=await db.query('insert into harmonious_activity_recipients(event_id,recipient_id) values($1,$2)',[eventID,alice.id]);
  assert.equal(delivery.affectedRows,0);
  await block(bob,alice);
  await block(alice,bob,false);
  assert.deepEqual((await store.accountSnapshot(alice.id)).blockedIds,[bob.id]);
  assert(!(await store.accountSnapshot(alice.id)).blockedMembers);
  await block(bob,alice,false);
  const reopened=await events(alice);
  assert(reopened.find(e=>e.recordId===citation.id).suppressed);
  assert.equal(reopened.filter(e=>!e.suppressed).length,1);
  assert(!(await store.accountSnapshot(alice.id)).blockedIds);

  // Direct permission expires with the relationship, independent of which
  // party blocked first. Removing a block never reactivates a prior grant.
  await block(alice,organizer);
  await assert.rejects(()=>store.facilitationSnapshot(organizer.id,true,'workspace',context),e=>e.status===403);
  await block(alice,organizer,false);
  const restored=await menu(alice);
  assert.equal(restored.facilitationGrants[0].active,false);
  assert.equal(restored.facilitationGrants[0].version,2);
  assert.equal(restored.facilitationDrafts[0].state,'withdrawn');
  await block(alice,bob);
  await block(outsider,alice);
  await eraseAccount(db,alice.id);
  assert.equal(await one('select count(*) data from harmonious_blocks where $1 in (blocker_id,blocked_id)',[alice.id]),0);
  assert.deepEqual((await store.accountSnapshot(organizer.id)).blockedMembers,[outsider]);
}finally{await db.close();}
console.log('Member block direction, scoped reads, revocation, generation checks, alert suppression, cascade and permissions passed.');
