// Reproduce worst-case overlaps with real revision checks and disposable SQL.
// PGlite queues database calls. These are controlled races, not throughput tests.
import assert from 'node:assert/strict';
import {accountKey} from '../dist/account-model.mjs';
import {alice} from '../tests/facilitation-fixture.mjs';
import {scaleFixture} from '../tests/scale-fixture.mjs';
import {saveAccountChanges} from '../worker/account-api.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';

const sizes=[2,4,8,16,32];
const maps=snapshot=>new Map(snapshot.records.filter(r=>r.kind==='map').map(r=>[r.id,r]));

async function race(store,mode,ids){
  const writers=ids.length,initial=await store.snapshot(),before=maps(initial);
  const targets=ids.map(id=>before.get(id));
  const independent=mode!=='same'&&mode!=='identical';
  assert.equal(new Set(ids).size,independent?writers:1);
  assert.equal(new Set(targets.map(r=>r.ownerId)).size,mode==='separate'||mode==='shared'?writers:1);
  const inputs=targets.map((r,i)=>{
    assert.equal(r.value.visibility,mode==='shared'?'shared':'private');
    return {kind:'map',id:r.id,expectedRevision:r.revision,
      value:{...r.value,revision:r.value.revision+1,name:'Edit '+mode+' '+writers+' '+(mode==='identical'?0:i)}};
  });
  const attemptsByWriter=Array(writers).fill(0);
  let retries=0;
  // Align the initial reads. Then let the application perform its own retries.
  const starts=await Promise.all(inputs.map(change=>store.accountSnapshot(change.value.ownerId,[change])));
  const results=await Promise.allSettled(inputs.map((change,i)=>{
    async function commit(...args){
      attemptsByWriter[i]++;
      try{return await store.commit(...args);}
      catch(error){if(error.snapshotChanged)retries++;throw error;}
    }
    let first=true;
    const accountSnapshot=async(...args)=>{
      if(!first)return store.accountSnapshot(...args);
      first=false;
      assert.equal(starts[i].revision,initial.revision);
      return starts[i];
    };
    return saveAccountChanges({...store,commit,accountSnapshot},change.value.ownerId,[change]);
  }));
  const final=await store.snapshot(),after=maps(final);
  const attempts=attemptsByWriter.reduce((total,n)=>total+n,0),committed=final.revision-initial.revision;
  let conflicts=0,replays=0;
  for(const [i,result] of results.entries()){
    if(result.status==='rejected'){
      assert.equal(result.reason.status,409,result.reason.message);
      conflicts++;
    }else{
      if(result.value.replayed)replays++;
      const change=inputs[i],saved=after.get(change.id);
      assert.equal(saved.ownerId,targets[i].ownerId);
      assert.equal(saved.revision,change.expectedRevision+1);
      assert.deepEqual(result.value.revisions,{[accountKey('map',change.id)]:saved.revision});
      assert.deepEqual(saved.value,change.value);
    }
  }
  console.log(JSON.stringify({mode,writers,attempts,staleGenerations:retries,committed,conflicts,replays}));
  assert.equal(conflicts,mode==='same'?1:0);
  assert.equal(replays,mode==='identical'?1:0);
  assert.equal(committed,independent?writers:1);
  if(independent){
    assert.deepEqual(attemptsByWriter,Array(writers).fill(1));
    assert.equal(retries,0);
  }
  assert.equal(after.size,before.size);
  for(const [id,r] of before)if(!ids.includes(id))assert.deepEqual(after.get(id),r);
}

const maxWriters=sizes.at(-1);
// Keep the 101-map control. Give Alice enough maps for 32 independent sessions.
const {store,db}=await scaleFixture(maxWriters,101-(maxWriters-1));
try{
  await saveAccountChanges(store,alice.id,Array.from({length:maxWriters-1},()=>initialAccountChanges(alice)[1]));
  const records=[...maps(await store.snapshot()).values()];
  assert.equal(records.length,101);
  records.sort((a,b)=>a.ownerId.localeCompare(b.ownerId)||a.value.name.localeCompare(b.value.name));
  const separate=[...new Map(records.map(r=>[r.ownerId,r.id])).values()];
  const own=records.filter(r=>r.ownerId===alice.id).map(r=>r.id);
  assert.equal(separate.length,maxWriters);
  assert.equal(own.length,maxWriters);
  for(const writers of sizes)await race(store,'separate',separate.slice(0,writers));
  for(const writers of sizes)await race(store,'one-owner',own.slice(0,writers));
  for(const mode of ['same','identical'])await race(store,mode,[own[0],own[0]]);

  // Share one map per owner before starting the overlapping shared-map edits.
  const current=maps(await store.snapshot());
  for(const id of separate){
    const r=current.get(id);
    await saveAccountChanges(store,r.ownerId,[{kind:'map',id,expectedRevision:r.revision,value:{...r.value,revision:r.value.revision+1,visibility:'shared'}}]);
  }
  for(const writers of sizes)await race(store,'shared',separate.slice(0,writers));
}finally{
  await db.close();
}
