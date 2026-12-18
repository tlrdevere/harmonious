import assert from 'node:assert/strict';
import {alice,bob,fixture} from './facilitation-fixture.mjs';
import {accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';
import {createGuestTransfer} from '../dist/guest-transfer.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {LOCAL_VERSION} from '../dist/questionnaire-catalog.mjs';
import {startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire,questionnaireAnswers,scoreQuestionnaire} from '../dist/questionnaire-model.mjs';

const blank=()=>createOwnedMap({maps:[],participants:[],ideas:[]},{name:'A guest map',personName:'Fictional visitor'});
const responses={4:{rating:3,note:'Check the cost of monthly passes.'},5:{rating:1},6:{rating:4,note:'My principle'},9:{rating:5}};
const pilot=()=>submitQuestionnaire(startQuestionnaire(blank()),responses);
const f=await fixture(),{store}=f;
const read=async(actor=alice)=>(await accountWorkspace(store,actor)).workspace;
const find=async transfer=>(await read()).maps.find(m=>m.id===transfer.mapId);
let writes=0,failBefore=0,loseAfter=0;
// Same fresh workspace preparation and scoped PUT as AccountWorkspace.
const account={actor:alice,async commitCandidate(prepare){
  const result=await prepare(await read());
  if(result.changes.length){
    writes++;
    if(writes===failBefore)throw Error('Offline.');
    await saveAccountChanges(store,alice.id,result.changes);
    if(writes===loseAfter)throw Error('Lost response.');
  }
  return result;
}};
try{
  const starter=(await read()).maps[0];
  const guest=pilot(),before=structuredClone(guest);
  const transfer=createGuestTransfer(guest,alice);
  assert.deepEqual(guest,before);
  assert.notEqual(transfer.mapId,guest.id);
  for(const scope of [{actor:bob},{actor:null},{community:{id:'space'}},{facilitator:{context:{}}},{spaces:{leaving:true}}])
    await assert.rejects(transfer.save({...account,...scope}),/personal account/);
  assert.equal(writes,0);
  loseAfter=1;
  await assert.rejects(transfer.save(account),/Lost response/);
  await Promise.all([transfer.save(account),transfer.save(account)]);
  assert.equal(writes,1);
  const saved=await find(transfer);
  assert.deepEqual(questionnaireAnswers(saved),questionnaireAnswers(guest));
  assert(scoreQuestionnaire(questionnaireAnswers(saved)).plottable);
  assert.equal(saved.ownerId,alice.id);
  assert.equal(saved.person,alice.name);
  assert.equal(saved.visibility,'private');
  assert.equal((await read()).maps.length,2);
  assert.deepEqual((await read()).maps.find(m=>m.id===starter.id),starter);

  // An edited answer can move frames, keep a custom title, and be cited
  // by a hand-authored reason. Only the current map enters the account.
  const changed=pilot(),answer=changed.nodes.find(n=>n.questionnaireItem===4);
  synchronizeIdeas({ideas:[]},changed);
  answer.title='Fare-free buses on weekdays';
  answer.parent='goal';
  answer.confidence=72;
  answer.sourceUrl='https://example.test/fares';
  changed.philosophyNodes[0].details='My guiding principles';
  const {node,relation}=createChildStatement(changed.nodes,answer.id,'reason-node',{reasonId:'because'});
  node.title='Commuters could save money';
  changed.nodes.push(node);
  changed.relations.push(relation);
  changed.important=[4];
  changed.interactionApplications=['local-only'];
  const edited=createGuestTransfer(changed,alice);
  failBefore=writes+2;
  await assert.rejects(edited.save(account),/saved privately.*Offline/);
  const partial=await find(edited);
  assert.equal(partial.visibility,'private');
  assert.equal(partial.nodes.find(n=>n.id===answer.id).parent,'action');
  assert.deepEqual(partial.relations,[]);
  loseAfter=writes+1;
  await assert.rejects(edited.save(account),/saved privately.*Lost response/);
  const count=writes;
  await edited.save(account);
  assert.equal(writes,count);
  const result=await find(edited);
  const row=result.nodes.find(n=>n.id===answer.id);
  assert.equal(row.parent,'goal');
  assert.equal(row.title,answer.title);
  assert.equal(row.confidence,answer.confidence);
  assert.equal(row.sourceUrl,answer.sourceUrl);
  assert.notEqual(row.ideaId,answer.ideaId);
  assert.equal(row.ideaId,partial.nodes.find(n=>n.id===answer.id).ideaId);
  assert.equal(row.ideaVersion,2);
  assert.deepEqual(result.philosophyNodes,changed.philosophyNodes);
  assert.deepEqual(result.relations,changed.relations);
  assert.deepEqual(questionnaireAnswers(result),questionnaireAnswers(changed));
  assert(!result.important&&!result.interactionApplications);
  assert.equal((await read()).maps.length,3);
  assert.equal((await read(bob)).maps.length,1);
  assert(!JSON.stringify(await read(bob)).includes(node.title));

  const contested=createGuestTransfer(changed,alice);
  loseAfter=writes+1;
  await assert.rejects(contested.save(account),/Lost response/);
  await saveAccountChanges(store,alice.id,await f.changes(alice,w=>{
    w.maps.find(m=>m.id===contested.mapId).name='Changed in another tab';
  }));
  await assert.rejects(contested.save(account),/destination map changed/);
  assert.equal((await find(contested)).name,'Changed in another tab');

  const draft=saveQuestionnaireDraft(startQuestionnaire(blank(),LOCAL_VERSION),{2:{note:'Try a community forum'}});
  const privateDraft=createGuestTransfer(draft,alice);
  await privateDraft.save(account);
  assert.deepEqual((await find(privateDraft)).questionnaire,draft.questionnaire);
  const freeform=blank();
  freeform.nodes.push(createChildStatement(freeform.nodes,'status','original').node);
  const free=createGuestTransfer(freeform,alice),prior=writes;
  await Promise.all([free.save(account),free.save(account)]);
  assert.equal(writes,prior+1);
  assert.equal((await find(free)).nodes.at(-1).id,'original');
  const empty=pilot();
  Object.assign(empty.nodes.find(n=>n.questionnaireItem===4),{questionnaireRating:null,details:''});
  assert.throws(()=>createGuestTransfer(empty,alice),/question 4/);
  console.log('Private guest transfer passed for drafts, scored and edited maps, account scope, retries, conflicts and freeform content.');
}finally{await f.db.close();}
