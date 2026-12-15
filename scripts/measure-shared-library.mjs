// Keep the same 100 people and 1,000 maps while varying the visible share.
// Only the disposable fixture is modified. Publishing is outside the measurement.
import assert from 'node:assert/strict';
import {scaleFixture} from '../tests/scale-fixture.mjs';
import {bob} from '../tests/facilitation-fixture.mjs';
import {snapshotPages} from './measure-snapshot-pages.mjs';
import {accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';

const {db,store}=await scaleFixture(100,1000);
try{
  const initial=await store.snapshot();
  const others=initial.records.filter(r=>r.kind==='map'&&r.ownerId!==bob.id);
  let revision=initial.revision,published=0;
  for(const shared of [0,100,999]){
    const batches=Map.groupBy(others.slice(published,shared),r=>r.ownerId);
    for(const [id,group] of batches){
      const edits=group.map(r=>({kind:'map',id:r.id,expectedRevision:r.revision,value:{...r.value,visibility:'shared'}}));
      ({revision}=await store.commit(id,revision,edits));
    }
    published=shared;
    const {bytes,pages,snapshot}=await snapshotPages(db,bob.id);
    const view=await accountWorkspace(store,bob);
    assert.deepEqual(view,await accountWorkspace({snapshot:store.snapshot},bob));
    assert.equal(view.workspace.maps.length,shared+1);
    console.log(JSON.stringify({shared,records:snapshot.records.length,pages:pages.length,snapshotBytes:bytes,
      replyBytes:Buffer.byteLength(JSON.stringify(view))}));
  }
  const own=initial.records.find(r=>r.kind==='map'&&r.ownerId===bob.id);
  const result=await saveAccountChanges(store,bob.id,[{kind:'map',id:own.id,expectedRevision:own.revision,
    value:{...own.value,name:'A private edit'}}]);
  assert.equal(result.revision,revision+1);
  const saved=(await accountWorkspace(store,bob)).workspace.maps.find(m=>m.id===own.id);
  assert.equal(saved.name,'A private edit');
  assert.equal(saved.visibility,'private');
}finally{
  await db.close();
}
