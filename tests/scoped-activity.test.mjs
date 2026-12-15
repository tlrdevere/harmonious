import assert from 'node:assert/strict';
import {fixture,alice,bob,outsider} from './facilitation-fixture.mjs';
import {edit,addNode,view} from './accounts.test.mjs';
import {createOwnedMap,synchronizeIdeas,endorseNodes} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {startAccountComparison,saveAccountChanges} from '../worker/account-api.mjs';
import {projectActivity,handleActivity} from '../worker/activity-api.mjs';

const {db,store}=await fixture();
const legacy={snapshot:store.snapshot,commit:store.commit,activity:store.activity};
const scoped={
  activitySnapshot:store.activitySnapshot,
  activity(actor,command,input){
    assert.notEqual(command,'snapshot','Production requests must use scoped Activity');
    return store.activity(actor,command,input);
  }
};
async function compare(actor,command='list',input={}){
  const data=await handleActivity(scoped,actor,command,input);
  assert.deepEqual(data,await handleActivity(legacy,actor,command,input));
  return data;
}
try{
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(()=>db.query('select harmonious_activity_snapshot($1,false)',[bob.id]),e=>e.code==='42501');
  }
  await db.exec('set role service_role');
  await assert.rejects(()=>store.activitySnapshot(crypto.randomUUID()),e=>e.status===403);
  const refs={};
  for(const actor of [alice,bob,outsider]){
    await edit(store,actor,ws=>{
      const map=ws.maps.find(m=>m.ownerId===actor.id);
      map.visibility='shared';
      const node=addNode(ws,actor,actor.name+' shared idea');
      refs[actor.name]={type:'node',mapId:map.id,nodeId:node.id};
    });
  }
  const empty=await store.activitySnapshot(bob.id);
  assert(!empty.records);
  assert(Object.values(empty.inbox).every(rows=>rows.length===0));
  assert.throws(()=>projectActivity(empty,alice.id),e=>e.status===404);
  assert.equal((await compare(bob)).unreadCount,0);

  const {comparisonThread:thread}=await startAccountComparison(legacy,alice.id,
    {aMapId:refs.Alice.mapId,bMapId:refs.Bob.mapId});
  const mute=muted=>handleActivity(scoped,bob,'mute',{comparisonId:thread.id,muted});
  await mute(true);
  assert.deepEqual((await compare(bob)).mutedComparisons,[thread.id]);
  await mute(false);

  // A contribution that once cited an external map must still be hidden if
  // that source is withdrawn, even if its current wording omits the citation.
  let external;
  await edit(store,alice,ws=>{
    const map=createOwnedMap(ws,{ownerId:alice.id,name:'Cited example'});
    map.visibility='shared';
    const source=ws.maps.find(m=>m.id===refs.Alice.mapId).nodes.find(n=>n.id===refs.Alice.nodeId);
    const node={...source,id:crypto.randomUUID(),title:'Cited text'};
    delete node.ideaId;
    map.nodes.push(node);
    synchronizeIdeas(ws,map);
    external={type:'node',mapId:map.id,nodeId:node.id};
  });
  const change=(record,expectedRevision=0)=>({kind:'discussion',id:record.id,value:record,expectedRevision});
  const inquiry=(ws,body,reference=null,old=null)=>makeDiscussion(ws,{kind:'interaction',action:'request_reason',
    comparisonId:thread.id,target:refs.Bob,body,interaction:{mode:'inquiry',options:['reason'],reference}},alice.id,old);
  const request=inquiry((await view(store,alice)).workspace,'Cited question',external);
  await saveAccountChanges(legacy,alice.id,[change(request)]);
  const revised=inquiry((await view(store,alice)).workspace,'Revised question',null,request);
  await saveAccountChanges(legacy,alice.id,[change(revised,1)]);
  const initial=await compare(bob),id=initial.items[0].id;
  assert.equal(initial.items.length,2);
  assert.equal((await compare(bob,'open',{id})).item.body,'Revised question');
  const share=(actor,mapId,visibility)=>edit(store,actor,ws=>{ws.maps.find(m=>m.id===mapId).visibility=visibility;});
  await share(alice,external.mapId,'private');
  assert.equal((await compare(bob)).unreadCount,0);
  for(const command of ['open','read']){
    await assert.rejects(()=>handleActivity(scoped,bob,command,{id,ids:[id],read:true}),e=>e.status===404);
  }
  await share(alice,external.mapId,'shared');
  assert.deepEqual(await compare(bob),initial);

  const ws=(await view(store,alice)).workspace;
  const batch=Array.from({length:51},(_,i)=>change(inquiry(ws,'Another question '+i)));
  await saveAccountChanges(legacy,alice.id,batch);
  const first=await compare(bob);
  assert.equal(first.items.length,50);
  assert.equal(first.items[0].groupCount,53);
  const next=await compare(bob,'list',{cursor:first.nextCursor});
  assert.equal(next.items.length,3);
  assert(!next.items.some(item=>first.items.some(prior=>prior.id===item.id)));
  await handleActivity(scoped,bob,'read',{ids:first.items.map(e=>e.id),read:true,snapshotToken:first.snapshotToken});
  assert.equal((await compare(bob,'list',{filter:'unread'})).unreadCount,3);

  await edit(store,alice,ws=>{
    const sign=endorseNodes(ws,{participantId:alice.id,sourceMapId:refs.Bob.mapId,
      anchorId:refs.Bob.nodeId,nodeIds:[refs.Bob.nodeId]});
    sign.method='authenticated';
  });
  const poll=await store.activitySnapshot(bob.id);
  assert(!JSON.stringify(poll).includes(outsider.id),'Unrelated shared maps and profiles stay out of polling');
  assert(!JSON.stringify(poll.inbox.endorsements).includes('targetMapId'));
  const event=(await compare(bob)).items[0];
  assert.equal(event.eventType,'cosigned');
  await compare(bob,'open',{id:event.id});
  await assert.rejects(()=>handleActivity({...scoped,activitySnapshot:async()=>poll},bob,'open',{id:event.id}),e=>e.status===503);
  await share(alice,refs.Alice.mapId,'private');
  assert.deepEqual((await compare(bob)).items,[event]);
  // Visibility changes between projection and write force a fresh access
  // check. The old page cannot mark a newly hidden event read.
  let attempts=0;
  const racing={...scoped,async activity(actor,command,input){
    if(!attempts++)await share(bob,refs.Bob.mapId,'private');
    return scoped.activity(actor,command,input);
  }};
  await assert.rejects(()=>handleActivity(racing,bob,'read',{ids:[event.id],read:true}),e=>e.status===404);
  assert.equal(attempts,1);
  assert.equal((await compare(bob)).items.length,0);
  await share(bob,refs.Bob.mapId,'shared');
  assert.deepEqual((await compare(bob)).items,[event]);
}finally{
  await db.close();
}
console.log('Scoped Activity passed for recipient isolation, historical visibility, cursor pages, group counts, read state, muting and co-signs.');
