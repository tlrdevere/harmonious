import assert from 'node:assert/strict';
import {createOwnedMap} from '../dist/adoption.mjs';
import {LOCAL_VERSION,PILOT_VERSION} from '../dist/questionnaire-catalog.mjs';
import {startQuestionnaire,submitQuestionnaire,changeQuestionnaireAnswer,detachQuestionnaire} from '../dist/questionnaire-model.mjs';
import {consensusSources} from '../dist/consensus-sources.mjs';
import {findConsensus} from '../dist/consensus-model.mjs';

const workspace={maps:[],ideas:[],participants:[
  {id:'a',name:'Sam'},{id:'b',name:'Sam'},{id:'c',name:'Ada'}
]};
function answer(id,ownerId,name,ratings,version=LOCAL_VERSION){
  const map=createOwnedMap(workspace,{ownerId,name});
  map.id=id;
  map.visibility='private';
  startQuestionnaire(map,version);
  submitQuestionnaire(map,ratings);
  map.visibility='shared';
  return map;
}
const local=answer('local','a','First map',{1:{rating:3},2:{note:'Hidden note'},4:{rating:1,note:'My own reasoning'}});
const other=answer('other','a','Second map',{1:{rating:3}});
const namesake=answer('namesake','b','First map',{1:{rating:3}});
const pilot=answer('pilot','c','Other version',{1:{rating:2},2:{rating:5}},PILOT_VERSION);
const node=(map,id)=>[...map.nodes,...map.philosophyNodes].find(n=>n.questionnaireItem===id);
node(local,1).summary='A custom description';
const before=structuredClone(workspace),sources=consensusSources(workspace);
assert.deepEqual(workspace,before);
assert.deepEqual(sources.map(m=>m.id),['pilot','local','other','namesake']);
assert.deepEqual(sources[1],{
  id:'local',ownerId:'a',ownerName:'Sam',name:'First map',version:LOCAL_VERSION,
  ratings:{1:3,4:1},nodes:{1:node(local,1).id,4:node(local,4).id},changed:[]
});
assert.deepEqual(consensusSources(workspace,m=>m.id==='other'),[sources[2]]);
assert.deepEqual(consensusSources({...workspace,maps:workspace.maps.toReversed()}),sources);
assert.deepEqual(consensusSources({}),[]);
assert.equal(findConsensus([sources[1],sources[3]].map(m=>({...m,id:m.ownerId})),{items:[1]}).groups.length,1);
assert.throws(()=>findConsensus([sources[0],sources[1]],{items:[1]}),/version/);
assert.throws(()=>findConsensus([sources[1],sources[2]].map(m=>({...m,id:m.ownerId})),{items:[1]}),/one map per person/);

// Map text, private notes, compass points and conversation content have no
// role in the projection. Fail on any attempted read, even of an empty note.
const guarded=structuredClone(workspace);
const fail=()=>{throw Error('Unexpected access to unrelated records');};
for(const key of ['discussions','ideas','endorsements','definitions'])Object.defineProperty(guarded,key,{get:fail});
for(const map of guarded.maps)for(const n of [...map.nodes,...map.philosophyNodes]){
  for(const key of ['summary','details','note','sourceUrl'])Object.defineProperty(n,key,{get:fail});
}
assert.deepEqual(consensusSources(guarded),sources);

// Same wording can appear as a report about the present or a desired goal.
// Follow the actual ancestry, retaining only unaltered statements in scope.
assert.equal(node(pilot,1).title,node(pilot,2).title);
node(pilot,2).parent=node(pilot,1).id;
assert.deepEqual(consensusSources(workspace)[0].ratings,{1:2});
assert.deepEqual(consensusSources(workspace)[0].changed,[2]);
node(local,4).title+=' is important';
const changed=consensusSources(workspace)[1];
assert.deepEqual(changed.changed,[4]);
assert(!Object.hasOwn(changed.nodes,4)&&!Object.hasOwn(changed.ratings,4));
let parent='status';
for(let i=0;i<1700;i++){
  const id='nested'+i;
  local.nodes.push({id,parent});
  parent=id;
}
node(local,1).parent=parent;
assert.deepEqual(consensusSources(workspace)[1].ratings,{1:3});
local.nodes.at(-1).parent=node(local,1).id;
assert.deepEqual(consensusSources(workspace)[1].ratings,{});

const only=(map,participants=workspace.participants)=>consensusSources({maps:[map],participants});
for(const flags of [{unavailable:true},{redacted:true},{deletedAt:new Date().toISOString()}]){
  assert.deepEqual(only({...other,...flags}),[]);
  assert.deepEqual(only(other,[{...workspace.participants[0],...flags}]),[]);
  const hidden=structuredClone(other);
  Object.assign(node(hidden,1),flags);
  assert.deepEqual(only(hidden)[0].ratings,{});
}
for(const flags of [{ownerId:'absent'},{visibility:'private'},{mapType:'reference'},{visibility:undefined},
  {questionnaire:{status:'draft',version:LOCAL_VERSION}},{questionnaire:{status:'submitted',version:'unknown'}}]){
  assert.deepEqual(only({...other,...flags}),[]);
}
assert.deepEqual(only(other,[]),[]);
assert.deepEqual(consensusSources(workspace,()=>false),[]);
assert.deepEqual(only(detachQuestionnaire(structuredClone(other))),[]);
const duplicate=structuredClone(other);
duplicate.nodes.push({...node(duplicate,1),id:'duplicate'});
assert.deepEqual(only(duplicate)[0].ratings,{});
const bad=structuredClone(other);
node(bad,1).questionnaireRating='3';
assert.deepEqual(only(bad)[0].ratings,{});

// Recompute from the supplied projection, even after another member edits
// their answer or withdraws their map. Never substitute a namesake.
changeQuestionnaireAnswer(namesake,1,5);
assert.deepEqual(only(namesake)[0].ratings,{1:5});
namesake.visibility='private';
assert(!consensusSources(workspace).some(m=>m.ownerId==='b'));
assert.equal(sources[3].ratings[1],3);
console.log('Consensus sources passed for projected shared maps, distinct owner identity, versions, frames, hidden text and changes of access.');
