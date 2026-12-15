// Isolate Activity history growth from private map and profile counts.
import assert from 'node:assert/strict';
import {scaleFixture,reader} from '../tests/scale-fixture.mjs';
import {bob,edit,addNode,view} from '../tests/accounts.test.mjs';
import {endorseNodes} from '../dist/adoption.mjs';
import {handleActivity} from '../worker/activity-api.mjs';

const bytes=value=>Buffer.byteLength(JSON.stringify(value));
const {db,store}=await scaleFixture(1004,1004);
try{
  let sourceMapId,anchorId;
  await edit(store,bob,ws=>{
    const map=ws.maps[0];
    map.visibility='shared';
    sourceMapId=map.id;
    anchorId=addNode(ws,bob,'Make room for different views').id;
  });
  const {workspace}=await view(store,bob);
  for(const events of [0,50,500,1000]){
    // One co-sign per reader. Seed outside measurements, leaving the actual
    // publication trigger to create event and recipient rows.
    const added=[];
    while(workspace.endorsements.length<events){
      const participantId=reader(workspace.endorsements.length+5).id;
      const sign=endorseNodes(workspace,{participantId,sourceMapId,anchorId,nodeIds:[anchorId]});
      sign.method='authenticated';
      added.push(sign);
    }
    if(added.length)await db.query(`insert into public.harmonious_records(kind,id,owner_id,revision,content)
      select 'endorsement',e->>'id',(e->>'participantId')::uuid,1,e from jsonb_array_elements($1::jsonb) e`,[JSON.stringify(added)]);
    const snapshot=await store.activitySnapshot(bob.id,false);
    const full=await store.activity(bob.id,'snapshot');
    const legacy={activity:store.activity,activitySnapshot:async()=>full};
    assert.equal(snapshot.events.length,events);
    const poll=()=>handleActivity(store,bob,'list');
    const page=await poll(),times=[];
    assert.deepEqual(page,await handleActivity(legacy,bob,'list'));
    assert.equal(page.items.length,Math.min(events,50));
    assert.equal(page.unreadCount,events);
    if(events>50){
      const next=await handleActivity(store,bob,'list',{cursor:page.nextCursor});
      assert.deepEqual(next,await handleActivity(legacy,bob,'list',{cursor:page.nextCursor}));
      assert.equal(new Set([...page.items,...next.items].map(e=>e.id)).size,100);
    }else assert.equal(page.nextCursor,null);
    for(let i=0;i<3;i++){
      const start=performance.now();
      await poll();
      times.push(performance.now()-start);
    }
    console.log(JSON.stringify({events,returned:page.items.length,snapshotBytes:bytes(snapshot),legacyBytes:bytes(full),
      replyBytes:bytes(page),pollMs:Number(times.sort((a,b)=>a-b)[1].toFixed(1))}));
  }
}finally{
  await db.close();
}
