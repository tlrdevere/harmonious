import assert from 'node:assert/strict';
import {fixture,alice,bob,outsider,organizer,caps} from './facilitation-fixture.mjs';
import {addNode} from './accounts.test.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {endorseNodes} from '../dist/adoption.mjs';
import {handleAccountAPI,saveAccountChanges,startAccountComparison} from '../worker/account-api.mjs';
import {handleActivity,projectActivity} from '../worker/activity-api.mjs';

const f=await fixture(),{store,db,api,command}=f;
const run=async(actor,mutate)=>saveAccountChanges(store,actor.id,await f.changes(actor,mutate));
const block=(a,b,on=true)=>store.block(a.id,b.id,on);
const status=code=>error=>error.status===code;
const list=actor=>handleActivity(store,actor,'list');
const ctx={participantId:alice.id,grantVersion:1};
const permission={participantId:alice.id,expectedVersion:0,attested:true};
const asAlice=async()=>{
  const headers={'X-Harmonious-Capabilities':caps,'X-Harmonious-Participant':alice.id,'X-Harmonious-Grant-Version':'1'};
  return handleAccountAPI(new Request(f.env.APP_ORIGIN+'/api/workspace',{headers}),f.env,{store,auth:f.auth(organizer)});
};
try{
  const points={};
  for(const actor of [alice,bob,outsider])await run(actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);
    map.visibility='shared';
    const node=addNode(ws,actor,actor.name+' shared source');
    points[actor.id]={type:'node',mapId:map.id,nodeId:node.id};
  });
  const source=points[alice.id],peer=points[bob.id];
  const pair={aMapId:source.mapId,bMapId:peer.mapId};
  const {comparisonThread:thread}=await startAccountComparison(store,bob.id,pair);
  const {comparisonThread:other}=await startAccountComparison(store,alice.id,
    {aMapId:source.mapId,bMapId:points[outsider.id].mapId});
  await command(organizer,'grant',permission);
  const dispute='Private challenge from Bob',draftText='Pending reply',unrelated='Unrelated question',citation='A cited question';
  let parent;
  await run(bob,ws=>{
    parent=makeDiscussion(ws,{comparisonId:thread.id,kind:'interaction',action:'dispute',target:source,
      body:dispute,interaction:{mode:'argument',options:['factual_basis']}},bob.id);
    ws.discussions.push(parent);
    endorseNodes(ws,{participantId:bob.id,sourceMapId:source.mapId,nodeIds:[source.nodeId],anchorId:source.nodeId}).method='authenticated';
  });
  await run(outsider,ws=>{
    for(const [body,reference] of [[unrelated,null],[citation,peer]]){
      ws.discussions.push(makeDiscussion(ws,{comparisonId:other.id,kind:'interaction',action:'request_reason',
        target:source,body,interaction:{mode:'inquiry',options:['reason'],reference}},outsider.id));
    }
  });
  const publish={...ctx,operationId:crypto.randomUUID(),method:'directed',attested:true,
    changes:await f.changes(alice,ws=>ws.discussions.push(makeDiscussion(ws,{
      comparisonId:thread.id,kind:'interaction',action:'request_explanation',target:peer,
      body:'An assisted question',interaction:{mode:'inquiry',options:[]}},alice.id)))};
  await api(organizer).command('record',publish);
  const draft={...ctx,operationId:crypto.randomUUID(),changes:await f.changes(alice,ws=>{
    ws.discussions.push(makeDiscussion(ws,{comparisonId:thread.id,kind:'interaction',action:'respond',
      target:{type:'entry',entryId:parent.id},body:draftText,interaction:{mode:'argument',
      options:['reply'],replyTo:{entryId:parent.id,version:1}}},alice.id));
  })};
  const {draftId}=await api(organizer).command('draft',draft);
  const approve={...ctx,draftId,draftVersion:1,attested:true};
  const assisted=(await list(bob)).items.find(item=>item.recorderName===organizer.name);
  assert(assisted);
  assert((await api(organizer).command('record',publish)).replayed);
  assert((await api(organizer).command('draft',draft)).replayed);
  assert((await api(alice).list()).drafts.some(d=>d.id===draftId));
  assert((await api(organizer).list()).drafts.some(d=>d.id===draftId));

  // Only the operator is blocked. Alice still has her ordinary conversations,
  // but no one can approve the organizer's earlier contribution to this pair.
  await block(bob,organizer);
  assert((await list(alice)).items.some(i=>i.body===dispute));
  assert(!(await list(bob)).items.some(i=>i.id===assisted.id));
  await assert.rejects(()=>handleActivity(store,bob,'open',{id:assisted.id}),status(404));
  async function checkDelegation(){
    const response=await asAlice();
    assert.equal(response.status,200);
    const view=await response.json();
    assert(view.workspace.maps.some(m=>m.id===source.mapId));
    assert(!view.workspace.maps.some(m=>m.id===peer.mapId));
    assert(!JSON.stringify(view).includes(dispute));
    for(const actor of [alice,organizer]){
      const result=await api(actor).list();
      assert(!JSON.stringify(result).includes(draftText));
      await assert.rejects(()=>command(actor,'approve',approve),status(403));
    }
    await assert.rejects(()=>api(organizer).command('draft',draft),status(403));
    await assert.rejects(()=>api(organizer).command('record',publish),status(403));
    await assert.rejects(()=>command(organizer,'comparison',{...ctx,...pair}),status(403));
    await assert.rejects(()=>command(organizer,'record',{...publish,operationId:crypto.randomUUID()}),status(403));
  }
  await checkDelegation();
  await block(bob,organizer,false);
  assert((await list(bob)).items.find(i=>i.id===assisted.id)?.suppressed);
  assert((await api(alice).list()).drafts.some(d=>d.id===draftId));

  // The recipient now blocks the participant. A mute action racing the
  // block must recheck access, even though it read an earlier generation.
  const mute={comparisonId:thread.id,muted:true};
  await handleActivity(store,alice,'mute',mute);
  const initial=await list(alice);
  assert.equal(initial.items.length,4);
  assert.deepEqual(initial.mutedComparisons,[thread.id]);
  const racing={...store,activity:async(...args)=>{
    await block(bob,alice);
    return store.activity(...args);
  }};
  await assert.rejects(()=>handleActivity(racing,alice,'mute',{...mute,muted:false}),status(404));
  await checkDelegation();
  const inbox=await list(alice);
  assert.deepEqual(inbox.mutedComparisons,[]);
  assert.equal(inbox.unreadCount,1);
  assert.deepEqual(inbox.items.map(i=>i.body),[unrelated]);
  assert.deepEqual((await list(bob)).items,[]);
  const full=projectActivity(await store.activitySnapshot(alice.id,true),alice.id);
  assert.deepEqual(full.items,inbox.items);
  assert(!JSON.stringify(full.envelope).includes(citation));
  for(const {id,body} of initial.items)if(body!==unrelated){
    await assert.rejects(()=>handleActivity(store,alice,'open',{id}),status(404));
    await assert.rejects(()=>handleActivity(store,alice,'read',{ids:[id],read:true}),status(404));
  }
  await assert.rejects(()=>handleActivity(store,alice,'read',{
    ids:initial.items.map(i=>i.id),read:true,snapshotToken:initial.snapshotToken
  }),status(404));
  // An unrelated member may still cite a source that Alice cannot see.
  // Restoring access must not create a backlog of alerts for such messages.
  const during='A new citation during the block';
  await run(outsider,ws=>ws.discussions.push(makeDiscussion(ws,{
    comparisonId:other.id,kind:'interaction',action:'request_reason',target:source,
    body:during,interaction:{mode:'inquiry',options:['reason'],reference:peer}
  },outsider.id)));
  assert.equal((await list(alice)).unreadCount,1);
  await block(bob,alice,false);
  const restored=await list(alice);
  assert(restored.items.find(i=>i.body===dispute)?.suppressed);
  assert(restored.items.find(i=>i.eventType==='cosigned')?.suppressed);
  assert(restored.items.find(i=>i.body===citation)?.suppressed);
  assert(restored.items.find(i=>i.body===during)?.suppressed);
  assert.equal(restored.unreadCount,1);

  // A block between grant parties ends the grant and withdraws the draft.
  // Unblocking alone cannot restore workspace access or revive the draft.
  await block(alice,organizer);
  assert.equal((await asAlice()).status,403);
  for(const actor of [alice,organizer]){
    const menu=await api(actor).list();
    assert.deepEqual(menu.grants,[]);assert.deepEqual(menu.drafts,[]);
    await assert.rejects(()=>command(actor,'approve',approve),status(403));
  }
  await assert.rejects(()=>command(organizer,'grant',{...permission,expectedVersion:2}),status(403));
  await block(alice,organizer,false);
  const menu=await api(alice).list();
  assert(!menu.grants[0].active);
  assert.equal(menu.drafts.find(d=>d.id===draftId).state,'withdrawn');
  assert.equal((await asAlice()).status,403);
  await command(organizer,'grant',{...permission,expectedVersion:2});
  await assert.rejects(()=>command(alice,'approve',{...approve,grantVersion:3}),status(409));
}finally{await db.close();}
console.log('Block checks passed for compact and full Activity, stale reads, mutes, facilitated sessions, draft approvals, retries and reauthorization.');
