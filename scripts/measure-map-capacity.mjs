// Run from the repository root. The only store is the test suite's in-memory
// PostgreSQL fixture. It has no credentials, external connections or data files.
import assert from 'node:assert/strict';
import {fixture,bob} from '../tests/facilitation-fixture.mjs';
import {exampleMap} from '../dist/data.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';
import {handleActivity} from '../worker/activity-api.mjs';

function sampleMap(owner,number){
  const change=initialAccountChanges(owner)[1],map=change.value;
  map.name='Community discussion '+number;
  map.nodes=exampleMap().filter(n=>n.parent===null||['s1','s11','a1','g1'].includes(n.id));
  map.relations=[{id:'link',from:'s1',to:'a1',type:'addresses',note:'What might help?'}];
  const workspace={ideas:[]};
  synchronizeIdeas(workspace,map);
  map.nodes.find(n=>n.id==='a1').summary+=' Start with one example.';
  synchronizeIdeas(workspace,map);
  return [change,...workspace.ideas.map(value=>({kind:'idea',id:value.id,expectedRevision:0,value}))];
}

const bytes=value=>Buffer.byteLength(JSON.stringify(value));
async function medianMs(operation){
  await operation(); // Warm up separately for each operation and dataset.
  const times=[];
  for(let i=0;i<5;i++){
    const start=performance.now();
    await operation();
    times.push(performance.now()-start);
  }
  return Number(times.sort((a,b)=>a-b)[2].toFixed(1));
}

const {store,db}=await fixture();
try{
  // Bob always opens and edits just his starter. All growth is private to others.
  const owners=[];
  let {revision}=await store.snapshot(),maps=4,people=4;
  for(const [participants,target] of [[10,10],[10,99],[10,100],[10,101],[100,1000]]){
    const batches=new Map();
    if(people<participants){
      const added=Array.from({length:participants-people},(_,i)=>({id:crypto.randomUUID(),name:'Reader '+(people+i+1)}));
      await db.exec('reset role');
      await db.query('insert into auth.users(id) select unnest($1::uuid[])',[added.map(p=>p.id)]);
      await db.exec('set role service_role');
      for(const owner of added)batches.set(owner,[initialAccountChanges(owner)[0]]);
      owners.push(...added);
      people=participants;
    }
    // Seed in per-owner batches through the database RPC, outside the timings.
    while(maps<target){
      const owner=owners[(maps-4)%owners.length];
      if(!batches.has(owner))batches.set(owner,[]);
      batches.get(owner).push(...sampleMap(owner,++maps));
    }
    for(const [owner,changes] of batches){
      ({revision}=await store.commit(owner.id,revision,changes));
    }
    const snapshot=await store.snapshot(),inbox=await store.activity(bob.id,'snapshot');
    assert.equal(snapshot.records.filter(r=>r.kind==='map').length,target);
    assert.equal(snapshot.records.filter(r=>r.kind==='profile').length,participants);
    const open=()=>accountWorkspace(store,bob),data=await open();
    assert.equal(data.workspace.maps.length,1);
    const record=snapshot.records.find(r=>r.kind==='map'&&r.ownerId===bob.id);
    let expectedRevision=record.revision;
    const save=async()=>{
      const value={...record.value,name:expectedRevision%2?'My example A':'My example B'};
      const saved=await saveAccountChanges(store,bob.id,[{kind:'map',id:value.id,expectedRevision,value}]);
      expectedRevision++;
      revision=saved.revision;
    };
    const activity=()=>handleActivity(store,bob,'list');
    const row={participants,maps,records:snapshot.records.length,
      snapshotBytes:bytes(snapshot),workspaceBytes:bytes(data),activitySnapshotBytes:bytes(inbox),
      activityBytes:bytes(await activity()),openMs:await medianMs(open),
      activityMs:await medianMs(activity),saveMs:await medianMs(save)};
    console.log(JSON.stringify(row));
  }
}finally{
  await db.close();
}
