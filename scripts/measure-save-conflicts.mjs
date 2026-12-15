// Reproduce worst-case overlaps with real revision checks and disposable SQL.
// PGlite queues database calls. These are controlled races, not throughput tests.
import assert from 'node:assert/strict';
import {scaleFixture} from '../tests/scale-fixture.mjs';
import {saveAccountChanges} from '../worker/account-api.mjs';

const {store,db}=await scaleFixture(10,101);
try{
  for(const [mode,writers] of [['separate',2],['separate',4],['separate',8],['same',2],['identical',2]]){
    const initial=await store.snapshot();
    const maps=new Map();
    for(const r of initial.records)if(r.kind==='map')maps.set(r.ownerId,r);
    const targets=[...maps.values()];
    assert(targets.length>=writers);
    const inputs=Array.from({length:writers},(_,i)=>{
      const r=targets[mode==='separate'?i:0];
      return {kind:'map',id:r.id,expectedRevision:r.revision,
        value:{...r.value,name:'Edit '+mode+' '+writers+' '+(mode==='identical'?0:i)}};
    });
    let attempts=0,retries=0;
    // Align the initial reads. Then let the application perform its own retries.
    const overlapping={
      async commit(...args){
        attempts++;
        try{return await store.commit(...args);}
        catch(error){if(error.snapshotChanged)retries++;throw error;}
      }
    };
    const starts=await Promise.all(inputs.map(change=>store.accountSnapshot(change.value.ownerId,[change])));
    const results=await Promise.allSettled(inputs.map((change,i)=>{
      let first=true;
      const accountSnapshot=async(...args)=>{
        if(!first)return store.accountSnapshot(...args);
        first=false;
        assert.equal(starts[i].revision,initial.revision);
        return starts[i];
      };
      return saveAccountChanges({...overlapping,accountSnapshot},change.value.ownerId,[change]);
    }));
    const final=await store.snapshot();
    const committed=final.revision-initial.revision;
    let conflicts=0,replays=0;
    for(const [i,result] of results.entries()){
      if(result.status==='rejected'){
        assert.equal(result.reason.status,409);
        conflicts++;
      }else{
        if(result.value.replayed)replays++;
        const saved=final.records.find(r=>r.kind==='map'&&r.id===inputs[i].id);
        assert.equal(saved.revision,inputs[i].expectedRevision+1);
        assert.deepEqual(saved.value,inputs[i].value);
      }
    }
    assert.equal(committed+conflicts+replays,writers);
    if(mode!=='separate')assert.equal(committed,1);
    assert.equal(replays,mode==='identical'?1:0);
    console.log(JSON.stringify({mode,writers,attempts,staleGenerations:retries,committed,conflicts,replays}));
  }
}finally{
  await db.close();
}
