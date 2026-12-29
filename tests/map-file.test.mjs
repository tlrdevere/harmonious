/*
The contents of this file are subject to the Common Public Attribution License Version
1.0 (the “License”); you may not use this file except in compliance with the License.
You may obtain a copy of the License at
https://github.com/tlrdevere/harmonious/blob/main/LICENSE.md. The License is based on
the Mozilla Public License Version 1.1 but Sections 14 and 15 have been added to cover
use of software over a computer network and provide for limited attribution for the
Original Developer. In addition, Exhibit A has been modified to be consistent with
Exhibit B.

Software distributed under the License is distributed on an “AS IS” basis, WITHOUT
WARRANTY OF ANY KIND, either express or implied. See the License for the specific
language governing rights and limitations under the License.

The Original Code is Harmonious.

The Original Developer is the Initial Developer.

The Initial Developer of the Original Code is Tyler DeVere. All portions of the code
written by Tyler DeVere are Copyright (c) 2026 Tyler DeVere. All Rights Reserved.

Exhibit B attribution: Based on Harmonious by Tyler DeVere
https://projectharmonious.app/
*/
import assert from 'node:assert/strict';
import {alice,bob,fixture} from './facilitation-fixture.mjs';
import {accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {roots} from '../dist/data.mjs';
import {createGuestTransfer} from '../dist/guest-transfer.mjs';
import {layoutForest} from '../dist/layout.mjs';
import {exportMapFile,importMapFile,prepareMapFile,MAP_FILE_MAX_BYTES} from '../dist/map-file.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {outlineMap,outlineConnections} from '../dist/outline-projection.mjs';
import {LOCAL_VERSION,PILOT_VERSION} from '../dist/questionnaire-catalog.mjs';
import {questionnaireAnswers,scoreQuestionnaire,startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire} from '../dist/questionnaire-model.mjs';
import {initialWorkspace} from '../dist/workspace.mjs';

const blank=()=>createOwnedMap({maps:[],ideas:[],participants:[]},{name:'Night buses',personName:'Fictional owner'});
const pack=map=>exportMapFile(map,map.ownerId);
const roundTrip=map=>{
  const before=structuredClone(map),file=pack(map),result=importMapFile(file);
  assert.deepEqual(map,before);
  assert.equal(pack(result.map),file);
  assert.notEqual(result.map.id,map.id);
  assert.notEqual(result.map.ownerId,map.ownerId);
  assert.equal(result.map.visibility,'private');
  assert.equal(result.workspace.maps.length,1);
  assert.equal(result.workspace.maps[0],result.map);
  assert.equal(result.workspace.participants[0].name,'Guest');
  return result;
};
const empty=roundTrip(blank());
assert.deepEqual(empty.summary,{answers:0,floating:0,links:0,questionnaire:''});
const example=initialWorkspace().maps[0];
assert.equal(roundTrip(example).summary.links,example.relations.length);
const draft=saveQuestionnaireDraft(startQuestionnaire(blank(),LOCAL_VERSION),
  {1:{note:'Not sure yet.'},2:{rating:2},4:{rating:3,note:'Neutral.'}});
const paused=roundTrip(draft);
assert.deepEqual(paused.map.questionnaire,draft.questionnaire);
assert.deepEqual(paused.summary,{answers:3,floating:0,links:0,questionnaire:'Local participation · Draft'});
const local=roundTrip(submitQuestionnaire(draft,questionnaireAnswers(draft)));
assert.equal(local.map.philosophyNodes[1].questionnaireItem,4);
assert.equal(local.map.questionnaire.version,LOCAL_VERSION);
assert.equal(scoreQuestionnaire(questionnaireAnswers(local.map),LOCAL_VERSION).plottable,false);

// IDs keep two identical statements distinct. A handmade reason linked to
// the bus question must not be counted as a second answer, even after edits.
const answers={1:{rating:1},2:{rating:5},4:{rating:4,note:'Fare-free on weekdays.'},
  5:{rating:3},6:{rating:1},7:{note:'Look into this.'},9:{rating:5}};
const source=submitQuestionnaire(startQuestionnaire(blank()),answers);
source.visibility='shared';
synchronizeIdeas({ideas:[]},source);
const original=source.nodes.find(n=>n.questionnaireItem===4);
Object.assign(original,{title:'Should we fund free fares?',parent:'goal',confidence:72.5,sourceTitle:'Transit report',sourceUrl:'https://example.org/report'});
const {node,relation}=createChildStatement(source.nodes,original.id,'my-placement',{reasonId:'my-reason'});
node.title='I need a route that runs after my shift';
node.summary='No late return service';
node.details='Work ends at midnight.';
relation.note='This matters most after 11 pm.';
source.nodes.push(node);
source.relations.push(relation);
source.philosophyNodes[0].details='My principles';
source.important=[4];
source.interactionApplications=[{operation:'revise',interactionId:'Exclude a prior discussion',nodeIds:[original.id]}];
const value=pack(source),file=JSON.parse(value);
for(const privateValue of [source.person,source.ownerId,source.id,original.ideaId,original.id,node.id,relation.id,
  'excluded-source','Exclude a prior discussion','important','copiedFrom','deletedSource','visibility','compassScore']){
  assert(!value.includes(privateValue));
}
assert.equal(file.fileVersion,1);
assert.equal(file.questionnaire.version,PILOT_VERSION);
assert.equal(file.nodes.find(n=>n.title===original.title).questionId,4);
assert(!Object.hasOwn(file.nodes.find(n=>n.title===node.title),'questionId'));
const {map,summary}=roundTrip(source);
assert.deepEqual(prepareMapFile(source,source.ownerId),{text:value,summary});
assert.deepEqual(summary,{answers:7,floating:1,links:1,questionnaire:'U.S. worldview questionnaire'});
const imported=questionnaireAnswers(map);
assert.equal(imported[1].rating,1);
assert.equal(imported[2].rating,5);
assert.equal(imported[7].rating,null);
assert.deepEqual(scoreQuestionnaire(imported,PILOT_VERSION),scoreQuestionnaire(answers,PILOT_VERSION));
assert(scoreQuestionnaire(imported,PILOT_VERSION).plottable);
const replay=importMapFile(value).map;
assert.notEqual(map.id,replay.id);
assert.notEqual(map.relations[0].id,replay.relations[0].id);
assert.notEqual(imported[4].nodeId,questionnaireAnswers(replay)[4].nodeId);
assert.notEqual(map.nodes.at(-1).ideaId,replay.nodes.at(-1).ideaId);
const outline=outlineMap(map),reason=outline.rows.find(row=>row.node.title===node.title);
assert.equal(reason.parentId,imported[4].nodeId);
assert.equal(reason.frameId,'goal');
assert(!Object.hasOwn(reason.node,'questionnaireItem'));
const [edge]=outlineConnections(map,reason.id).filter(e=>!e.structural);
assert.equal(edge.from.id,reason.id);
assert.equal(edge.to.id,imported[4].nodeId);
assert.equal(edge.edge.note,relation.note);
const canvas=layoutForest(map.nodes,roots,new Set(map.nodes.map(n=>n.id)),map.relations);
assert(canvas.positions.has(reason.id)&&canvas.positions.has(imported[4].nodeId));
assert(canvas.edges.some(e=>e.from===imported[4].nodeId&&e.to===reason.id));

assert.throws(()=>exportMapFile(source,bob.id),/your own/);
for(const change of [{mapType:'reference'},{unavailable:true},{deletedAt:new Date().toISOString()}])
  assert.throws(()=>pack({...source,...change}),/your own/);
for(const change of [{copiedFrom:{mapId:'excluded-source'}},{deletedSource:true},{reuseMode:'linked'},{reuseMode:'adapted'}]){
  const copy=structuredClone(source);
  Object.assign(copy.nodes.at(-1),change);
  assert.throws(()=>pack(copy),/attribution/);
}
assert.throws(()=>pack({...source,interactionApplications:[{operation:'copy',nodeIds:[node.id]}]}),/attribution/);
assert.throws(()=>importMapFile('not a map'),/JSON/);
assert.throws(()=>importMapFile('é'.repeat(MAP_FILE_MAX_BYTES/2+1)),/2 MB/);
function reject(edit,pattern=Error,base=file){
  const copy=structuredClone(base);
  edit(copy);
  assert.throws(()=>importMapFile(JSON.stringify(copy)),pattern);
}
const answer=f=>f.nodes.find(n=>n.questionId===4);
const floating=f=>f.nodes.find(n=>n.title===node.title);
reject(f=>f.fileVersion=2,/version/);
reject(f=>f.questionnaire.version='retired',/version/);
reject(f=>f.questionnaire.version=LOCAL_VERSION);
reject(f=>f.name='x'.repeat(101),/name/);
reject(f=>f.nodes.push(f.nodes.at(-1)),/repeated/);
reject(f=>f.nodes[0].parent='status',/parent/);
reject(f=>floating(f).parent='n9999',/parent/);
reject(f=>floating(f).parent=floating(f).id);
reject(f=>floating(f).id='__proto__');
reject(f=>floating(f).kind='constructor');
reject(f=>floating(f).confidence=101);
reject(f=>floating(f).title='\0');
reject(f=>floating(f).details={});
reject(f=>floating(f).sourceUrl='javascript:alert(1)',/source/);
reject(f=>f.nodes.at(-1).sourceUrl='https://name:password@example.org',/sign-in/);
reject(f=>f.links[0].from='n9999',/missing node/);
reject(f=>f.links.push(f.links[0]),/link ID/);
reject(f=>f.links.push({...f.links[0],id:'l2'}),/already exists/);
reject(f=>f.links[0].type='enables');
reject(f=>f.links[0].note=[]);
reject(f=>answer(f).questionId=1,/duplicate/);
reject(f=>answer(f).questionId=0,/answer/);
reject(f=>answer(f).rating=0,/answer/);
reject(f=>answer(f).rating='4',/answer/);
reject(f=>answer(f).parent='philosophy');
reject(f=>{answer(f).rating=null;answer(f).details='';},/rating/);
reject(f=>delete answer(f).rating);
reject(f=>f.questionnaire=null);
reject(f=>f.questionnaire.status='draft');
for(const key of ['ownerId','visibility','compassScore','discussions','deletedAt'])reject(f=>f[key]='injected');
for(const key of ['ideaId','copiedFrom','questionnaireItem','rating'])reject(f=>floating(f)[key]='injected');
const draftFile=JSON.parse(pack(paused.map));
reject(f=>f.questionnaire.answers.push(f.questionnaire.answers[0]),/twice/,draftFile);
reject(f=>f.questionnaire.answers[0].questionId=9,/questionnaire/,draftFile);
reject(f=>f.questionnaire.answers[0].rating=7,/rating/,draftFile);
reject(f=>f.nodes[0].summary='Edited draft frame',/draft/,draftFile);

// Apply the validated preview through the existing private transfer. The
// user confirms one new map even when the second write needs a retry.
const {store,db}=await fixture();
try{
  const read=async(actor=alice)=>(await accountWorkspace(store,actor)).workspace;
  const before=await read(),other=await read(bob);
  let writes=0;
  const account={actor:alice,async commitCandidate(prepare){
    const result=await prepare(await read());
    if(result.changes.length){
      if(++writes===2)throw Error('Interrupted');
      await saveAccountChanges(store,alice.id,result.changes);
    }
    return result;
  }};
  const transfer=createGuestTransfer(map,alice);
  assert.equal(writes,0);
  await assert.rejects(transfer.save(account),/saved privately.*Interrupted/);
  assert.equal((await read()).maps.find(m=>m.id===transfer.mapId).visibility,'private');
  await assert.rejects(transfer.save({...account,actor:bob}),/personal account/);
  await Promise.all([transfer.save(account),transfer.save(account)]);
  assert.equal(writes,3);
  for(const copy of [empty.map,paused.map,local.map]){
    const next=createGuestTransfer(copy,alice);
    await next.save(account);
    const saved=(await read()).maps.find(m=>m.id===next.mapId);
    assert.equal(pack(saved),pack(copy));
    assert.equal(saved.visibility,'private');
  }
  const after=await read(),privateMap=after.maps.find(m=>m.id===transfer.mapId);
  assert.equal(after.maps.length,before.maps.length+4);
  assert.deepEqual(after.maps.find(m=>m.id===before.maps[0].id),before.maps[0]);
  assert.equal(privateMap.ownerId,alice.id);
  assert.equal(privateMap.visibility,'private');
  assert.equal(pack(privateMap),value);
  assert.deepEqual((await read(bob)).maps,other.maps);
}finally{await db.close();}
console.log('Map files passed for edited answers, private drafts, floating nodes, relationships, malformed files, account isolation and retry.');
