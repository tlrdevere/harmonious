import assert from 'node:assert/strict';
import {accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {createOwnedMap,synchronizeIdeas,transferNodes} from '../dist/adoption.mjs';
import {mapWordingHistory} from '../dist/map-history.mjs';
import {MapHistoryUI} from '../dist/map-history-ui.mjs';
import {addNode,alice,bob,edit,memoryStore,seedActor,view} from './accounts.test.mjs';

const store=memoryStore();
for(const actor of [alice,bob])await seedActor(store,actor);
let mapId,nodeId,ideaId;
await edit(store,alice,workspace=>{
  const map=workspace.maps.find(m=>m.ownerId===alice.id);
  const node=addNode(workspace,alice,'First private wording');
  mapId=map.id;
  nodeId=node.id;
  ideaId=node.ideaId;
  addNode(workspace,alice,'No previous version');
});
await edit(store,alice,workspace=>{
  const map=workspace.maps.find(m=>m.id===mapId);
  const node=map.nodes.find(n=>n.id===nodeId);
  node.title='Second wording';
  synchronizeIdeas(workspace,map);
  node.summary='A short description';
  node.sourceUrl='https://example.test';
  synchronizeIdeas(workspace,map);
  map.visibility='shared';
  const other=createOwnedMap(workspace,{name:'Other map',ownerId:alice.id});
  other.visibility='private';
  transferNodes(workspace,{sourceMapId:mapId,targetMapId:other.id,nodeIds:[nodeId],mode:'copy'});
  other.nodes.at(-1).title='Independent change to a copy';
  synchronizeIdeas(workspace,other);
});

function input(data,actorId,id=mapId){
  const {workspace,ownedKeys}=data;
  const baseline=new Map(ownedAccountRecords(workspace,actorId,ownedKeys).map(r=>[accountKey(r.kind,r.id),r.value]));
  return {map:workspace.maps.find(m=>m.id===id),actorId,baseline,ownedKeys};
}

const owner=await view(store,alice),reader=await view(store,bob);
const scope=input(owner,alice.id),history=mapWordingHistory(scope);
assert.equal(history.length,1);
assert.equal(history[0].id,nodeId);
assert.deepEqual(history[0].changes.map(c=>c.version),[3,2]);
assert.deepEqual(history[0].changes[1].fields,[{key:'title',before:'First private wording',after:'Second wording'}]);
assert.equal(history[0].changes[0].fields[0].after,'A short description');
assert.equal(history[0].changes[0].fields[1].after,'https://example.test');
assert.equal(JSON.stringify(reader).includes('First private wording'),false);
assert.deepEqual(mapWordingHistory(input(reader,bob.id)),[]);
const copy=owner.workspace.maps.find(m=>m.id!==mapId);
assert.deepEqual(mapWordingHistory(input(owner,alice.id,copy.id)),[]);
const unsaved=structuredClone(scope);
unsaved.map.nodes.find(n=>n.id===nodeId).title='Unsaved';
assert.deepEqual(mapWordingHistory(unsaved),history);

const key=accountKey('idea',ideaId),mapKey=accountKey('map',mapId);
for(const alter of [
  s=>s.actorId=bob.id,
  s=>s.actorId=null,
  s=>s.map.unavailable=true,
  s=>s.map.deletedAt='2026-01-01',
  s=>s.map.questionnaire={status:'draft'},
  s=>s.map.nodes=s.map.nodes.filter(n=>n.id!==nodeId),
  (s,node)=>node.deletedSource=true,
  (s,node)=>node.copiedFrom={mapId:'hidden'},
  (s,node)=>node.reuseMode='linked',
  (s,node)=>node.ideaVersion=2,
  (s,node)=>node.summary='Mismatched current content',
  (s,node,idea)=>idea.originMapId='other-map',
  (s,node,idea)=>idea.originNodeId='other-node',
  (s,node,idea)=>idea.versions[1].redacted=true,
  (s,node,idea)=>idea.versions[1].version=10,
  (s,node,idea)=>idea.versions.splice(0,1),
  s=>s.ownedKeys=s.ownedKeys.filter(k=>k!==key),
  s=>s.ownedKeys=s.ownedKeys.filter(k=>k!==mapKey),
  s=>s.baseline.delete(key),
  s=>s.baseline.delete(mapKey),
  s=>s.baseline.get(mapKey).ownerId=bob.id
]){
  const changed=structuredClone(scope);
  alter(changed,changed.baseline.get(mapKey).nodes.find(n=>n.id===nodeId),changed.baseline.get(key));
  assert.deepEqual(mapWordingHistory(changed),[],String(alter));
}

// A matching owner in the projected records does not by itself allow
// delegation, offline files or a different membership to open history.
const controller={ready:true,accountMode:true,mode:'individual',activeMap:()=>scope.map,account:{actor:alice}};
const active=(overrides={})=>MapHistoryUI.prototype.active.call({controller:{...controller,...overrides}});
assert.equal(active(),scope.map);
assert.equal(active({accountMode:false}),null);
assert.equal(active({ready:false}),null);
assert.equal(active({mode:'compare'}),null);
const community={id:'local-group',membershipId:alice.id,permissionRevision:3};
assert.equal(active({account:{actor:alice,community}}),scope.map);
for(const overrides of [
  {actor:null},{actor:bob},{blocked:true},{facilitator:{context:{participantId:alice.id}}},
  {community:{...community,membershipId:bob.id}},
  {community,spaces:{leaving:true}},{community,spaces:{retry:{hidden:false}}}
])assert.equal(active({account:{actor:alice,...overrides}}),null);
console.log('Owner-only map history, accepted versions, changed fields and withheld sources passed.');
