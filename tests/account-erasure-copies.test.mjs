import assert from 'node:assert/strict';
import {fixture,alice,bob,outsider} from './facilitation-fixture.mjs';
import {exerciseAdoptionFulfillment} from './adoption-fulfillment.test.mjs';
import {eraseAccount} from './account-erasure-fixture.mjs';
import {accountWorkspace,saveAccountChanges,deleteAccountMap} from '../worker/account-api.mjs';
import {makeDefinition} from '../dist/definitions.mjs';
import {createOwnedMap,transferNodes} from '../dist/adoption.mjs';
import {validateWorkspace} from '../dist/workspace.mjs';

const {db,store,changes}=await fixture();
const save=async(actor,edit)=>saveAccountChanges(store,actor.id,await changes(actor,edit));
try{
  // The adoption includes only an explicitly chosen version. Private
  // revisions, its source identity and the paired receipt must disappear.
  const {a,b,definition}=await exerciseAdoptionFulfillment(store);
  const sourceId=a.nodes.at(-1).id;
  let oldMap;
  await save(bob,ws=>{
    const target=createOwnedMap(ws,{ownerId:bob.id,name:'A copy I later deleted'});
    target.visibility='private';oldMap=target.id;
    transferNodes(ws,{sourceMapId:a.id,nodeIds:[sourceId],targetMapId:oldMap,mode:'linked'});
  });
  await deleteAccountMap(store,bob,{id:oldMap,expectedRevision:1});
  const snapshot=await store.snapshot();
  const getMap=(snap,id)=>snap.records.find(r=>r.kind==='map'&&r.id===id).value;
  const deletedAt=getMap(snapshot,oldMap).deletedAt;
  assert(deletedAt);
  assert(snapshot.records.some(r=>r.kind==='definition'&&r.value.copiedFrom?.authorId===alice.id));

  await eraseAccount(db,alice.id);
  const next=await store.snapshot();
  for(const value of [alice.id,definition.id,a.id,'Private later version','Do not copy this uninvoked wording.']){
    assert(!JSON.stringify(next).includes(value),'Source data left in a saved record: '+value);
  }
  assert.equal(getMap(next,oldMap).deletedAt,deletedAt);
  assert.equal(getMap(next,oldMap).visibility,'private');
  const {workspace}=await accountWorkspace(store,bob);
  validateWorkspace(workspace);
  assert(!workspace.maps.some(m=>m.id===oldMap));
  const kept=workspace.definitions.find(d=>d.deletedSource);
  assert(kept&&!kept.copiedFrom);
  assert.equal(kept.versions[0].body,'This exact meaning was invoked.');
  await save(bob,ws=>{
    ws.definitions=ws.definitions.map(d=>d.id===kept.id?
      makeDefinition(ws,{title:'Personal meaning',body:'My next revision.'},bob.id,d):d);
  });
  const edited=(await accountWorkspace(store,bob)).workspace.definitions.find(d=>d.id===kept.id);
  assert(edited.deletedSource&&edited.versions.length===2);
  const changed=ws=>ws.maps.find(m=>m.id===b.id).nodes.find(n=>n.deletedSource);
  const saved=changed(workspace);
  assert(saved&&!saved.copiedFrom);
  await assert.rejects(()=>save(bob,ws=>{delete changed(ws).deletedSource;}),e=>e.status===403);
  await assert.rejects(()=>save(bob,ws=>{delete ws.definitions.find(d=>d.id===kept.id).deletedSource;}),e=>e.status===403);
  await assert.rejects(()=>save(bob,ws=>{
    ws.maps.find(m=>m.id===b.id).nodes.find(n=>n.parent!==null&&!n.deletedSource).deletedSource=true;
  }),e=>e.status===403);
  // A subsequent copy credits the surviving map as its immediate source.
  await save(outsider,ws=>{
    const own=ws.maps.find(m=>m.ownerId===outsider.id);
    transferNodes(ws,{sourceMapId:b.id,targetMapId:own.id,nodeIds:[saved.id],mode:'copy'});
    const node=own.nodes.at(-1);
    assert.equal(node.copiedFrom.mapId,b.id);assert.equal(node.deletedSource,undefined);
  });
}finally{await db.close();}
console.log('Retired attributions, hidden older copies, independent definitions and subsequent copies passed.');
