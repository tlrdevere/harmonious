import assert from 'node:assert/strict';
import {projectCommunityWorkspace,validateCommunityChanges} from '../worker/community-policy.mjs';
import {accountKey,accountChanges,ownedAccountRecords} from '../dist/account-model.mjs';
import {newId,validateWorkspace} from '../dist/workspace.mjs';
import {createOwnedMap,endorseNodes,synchronizeIdeas} from '../dist/adoption.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {makeDefinition,definitionReference,definitionReferenceText} from '../dist/definitions.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';

const a=crypto.randomUUID(),b=crypto.randomUUID(),observer=crypto.randomUUID();
const profiles=[a,b,observer].map((id,i)=>({kind:'profile',ownerId:id,id,revision:1,value:{id,name:'Fiction '+i}}));
const snapshot={records:[...profiles]};
const read=actor=>projectCommunityWorkspace(snapshot,actor).workspace;
const validate=(actor,input,options)=>validateCommunityChanges(snapshot,actor,input,options);
const find=(kind,id)=>snapshot.records.find(row=>row.id===id&&row.kind===kind);
const reject=(actor,changes)=>assert.throws(()=>validate(actor,changes));
const mapFor=(ws,id)=>ws.maps.find(m=>m.id===id);
const invisible=(input,...values)=>{for(const value of values)assert(!JSON.stringify(input).includes(value));};
function draft(actor,mutate){
  const {workspace,ownedKeys,revisions}=projectCommunityWorkspace(snapshot,actor);
  const records=()=>ownedAccountRecords(workspace,actor,ownedKeys);
  const before=new Map(records().map(r=>[accountKey(r.kind,r.id),r.value]));
  mutate(workspace);
  return accountChanges(records(),before,revisions);
}
function commit(actor,changes,options){
  for(const {kind,id,value,expectedRevision} of validate(actor,changes,options)){
    const row=find(kind,id);
    if(row)Object.assign(row,{value,revision:expectedRevision+1});
    else snapshot.records.push({kind,id,ownerId:actor,value,revision:1});
  }
}
function publish(actor,id,visibility='shared'){
  const row=find('map',id);
  const update=[{kind:'map',id,expectedRevision:row.revision,value:{...row.value,visibility}}];
  reject(actor,update);
  assert.throws(()=>validate(actor,[{...update[0],value:{...row.value,visibility,name:'Hidden edit'}}],{sharing:true}));
  commit(actor,update,{sharing:true});
}
function attach(ws,target,entry,previous){
  const refs=entry?[definitionReference(entry)]:[];
  return makeDiscussion(ws,{target,kind:'context',action:'context',body:definitionReferenceText(refs),
    status:entry?'active':'withdrawn',definitionRefs:refs},a,previous);
}

let source,node,term,context;
const first=draft(a,ws=>{
  source=createOwnedMap(ws,{ownerId:a,name:'Local ideas'});
  source.visibility='private';
  node=createChildStatement(source.nodes,'status',newId('node')).node;
  node.title='Unpublished writing';
  source.nodes.push(node);synchronizeIdeas(ws,source);
  term=makeDefinition(ws,{type:'principle',title:'Principle',body:'First private definition'},a);
  ws.definitions.push(term);
  context=attach(ws,{type:'node',mapId:source.id,nodeId:node.id},term);
  ws.discussions.push(context);
});
const altered=(batch,kind,edit)=>{
  const forged=structuredClone(batch);
  edit(forged.find(r=>r.kind===kind).value);
  reject(a,forged);
};
altered(first,'discussion',v=>{v.target.mapId=newId('map');});
altered(first,'discussion',v=>{v.sourceSnapshots[0].definitions.push({authorId:b});});
altered(first,'discussion',v=>{v.definitionRefs[0].definitionId=newId('definition');});
altered(first,'discussion',v=>{v.referenceUrl='https://example.test/';});
altered(first,'definition',v=>{v.versions[0].sourceMapId=newId('map');});
altered(first,'idea',v=>{v.versions[0].content.other={mapId:newId('map')};});
altered(first,'idea',v=>{v.originNodeId=newId('node');});
altered(first,'map',v=>{v.philosophyNodes=[{id:'philosophy',kind:'frame',title:'Philosophy',summary:'',details:'',parent:null,definitionRefs:[{authorId:b}]}];});
commit(a,first);
assert.equal(read(b).maps.length,0);

// Private history must not follow a newly published attachment. The reader
// sees the chosen version, never newer versions in the owner's personal bank.
const second=draft(a,ws=>{
  const map=ws.maps[0];map.nodes.at(-1).title='Shared statement';synchronizeIdeas(ws,map);
  term=makeDefinition(ws,{title:'Principle',body:'Chosen passage'},a,term);
  ws.definitions=[term];
  context=attach(ws,context.target,term,context);
  ws.discussions=[context];
});
altered(second,'discussion',v=>{v.history[0].definitionRefs[0].authorId=b;});
altered(second,'discussion',v=>{v.history.push({...v.history[0],version:2,definitionRefs:[]});v.version++;});
commit(a,second);
commit(a,draft(a,ws=>{
  term=makeDefinition(ws,{title:'Principle',body:'Private revision'},a,term);
  ws.definitions=[term];
}));
publish(a,source.id);
const reader=read(b);
validateWorkspace(reader);
assert.equal(reader.discussions[0].definitionRefs[0].body,'Chosen passage');
assert.equal(reader.discussions[0].definitionRefs[0].version,2);
assert.deepEqual(reader.discussions[0].history,[]);
invisible(reader,'First private definition','Unpublished writing','Private revision',observer);
assert.equal(read(a).discussions[0].history.length,1);

let copy,placement,sign;
commit(b,draft(b,ws=>{
  copy=createOwnedMap(ws,{ownerId:b,name:'Independent',fromMapId:source.id,mapType:'reference'});
  placement=createOwnedMap(ws,{ownerId:b,name:'Linked'});
  copy.visibility=placement.visibility='private';
  sign=endorseNodes(ws,{participantId:b,sourceMapId:source.id,nodeIds:[node.id],anchorId:node.id,targetMapId:placement.id});
  sign.method='authenticated';
}));
invisible(read(a),copy.id,placement.id,placement.nodes.at(-1).id);
publish(a,source.id,'private');
const after=read(b);
validateWorkspace(after);
invisible(after,source.id,node.id,context.id,term.id,sign.id,'First private definition','Private revision','Unpublished writing');
assert.equal(mapFor(after,placement.id).nodes.at(-1).title,'Shared statement');
assert(!mapFor(after,placement.id).nodes.at(-1).copiedFrom);
assert(!mapFor(after,copy.id).nodes.at(-1).copiedFrom);
assert.equal(after.ideas.find(i=>i.id===node.ideaId).originMapId,'');
assert.deepEqual(after.endorsements,[]);

// An unmodified placement can be saved or shared without erasing hidden
// provenance. A fresh link, including one copied from stale UI, is denied.
const rename=draft(b,ws=>{mapFor(ws,copy.id).name='Renamed';});
const stale=structuredClone(rename);
stale[0].value.nodes.at(-1).copiedFrom={mapId:source.id,nodeId:node.id,ideaId:node.ideaId,version:2};
reject(b,stale);
commit(b,rename);
assert.equal(find('map',copy.id).value.nodes.at(-1).copiedFrom.mapId,source.id);
publish(b,copy.id);
invisible(read(observer),source.id,node.id,term.id,node.ideaId);
const independent=draft(b,ws=>{
  const map=mapFor(ws,placement.id);
  map.nodes.at(-1).title='My independent revision';
  synchronizeIdeas(ws,map);
});
assert(!Object.hasOwn(independent.find(r=>r.kind==='map').value.nodes.at(-1),'copiedFrom'));
commit(b,independent);
assert.notEqual(mapFor(read(b),placement.id).nodes.at(-1).ideaId,node.ideaId);
invisible(read(b),source.id,node.id);
publish(a,source.id);
const visible=read(observer);
assert.equal(mapFor(visible,copy.id).nodes.at(-1).copiedFrom.mapId,source.id);
invisible(visible,'My independent revision','Private revision');
const detach=draft(a,ws=>{ws.discussions=[attach(ws,context.target,null,context)];});
reject(a,detach);
detach.push({kind:'map',id:source.id,value:mapFor(read(a),source.id),expectedRevision:find('map',source.id).revision});
commit(a,detach);
invisible(read(observer),context.id,'Chosen passage');
assert.equal(read(a).discussions[0].history.length,2);

// Updating a co-sign after a source changes should keep the existing
// placement and require explicit approval of the newly published version.
let secondPlacement,secondSign;
commit(b,draft(b,ws=>{
  secondPlacement=createOwnedMap(ws,{ownerId:b,name:'Another placement'});
  secondPlacement.visibility='private';
  secondSign=endorseNodes(ws,{participantId:b,sourceMapId:source.id,nodeIds:[node.id],anchorId:node.id,
    targetMapId:secondPlacement.id});
  secondSign.method='authenticated';
}));
commit(a,draft(a,ws=>{
  const map=mapFor(ws,source.id);
  map.nodes.at(-1).title='Revised source statement';
  synchronizeIdeas(ws,map);
}));
const updated=draft(b,ws=>{
  const signed=endorseNodes(ws,{participantId:b,sourceMapId:source.id,nodeIds:[node.id],anchorId:node.id,
    targetMapId:secondPlacement.id,replaceId:secondSign.id});
  signed.method='authenticated';
});
const fork=draft(b,ws=>{
  const map=mapFor(ws,secondPlacement.id);
  map.nodes.at(-1).title='Independent from the pinned version';
  synchronizeIdeas(ws,map);
});
validate(b,fork);
const outdated=structuredClone(updated);
outdated.find(c=>c.kind==='map').value.nodes.at(-1).copiedFrom.version--;
reject(b,outdated);
commit(b,updated);
const revised=mapFor(read(b),secondPlacement.id);
assert.equal(revised.nodes.at(-1).id,secondPlacement.nodes.at(-1).id);
assert.equal(revised.nodes.at(-1).title,'Revised source statement');
assert.equal(revised.nodes.at(-1).ideaVersion,3);
assert.equal(revised.nodes.at(-1).copiedFrom.version,3);
console.log('Community map policy passed for private Philosophy history, exact versions, hidden sources and independent edits.');
