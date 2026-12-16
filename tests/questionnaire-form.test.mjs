import assert from 'node:assert/strict';
import {stableJSON} from '../dist/account-model.mjs';
import {createOwnedMap} from '../dist/adoption.mjs';
import {initialWorkspace} from '../dist/workspace.mjs';
import {startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire,addQuestionnaireAnswers} from '../dist/questionnaire-model.mjs';
import {QuestionnaireUI} from '../dist/questionnaire-ui.mjs';

// Exercise the dialog's staged write with an acknowledged commit whose response
// never reaches the client. A retry uses the latest remote map.
function fixture(submitted=false){
  const ws=initialWorkspace(),actor=ws.participants[0],map=createOwnedMap(ws,{name:'Pilot',ownerId:actor.id});
  startQuestionnaire(map);
  if(submitted)submitQuestionnaire(map,{4:{rating:3}});
  let remote=structuredClone(ws),loseResponse=true;
  const controller={accountMode:true,workspace:ws,canEditMap:m=>m?.ownerId===actor.id,
    account:{actor,async commitCandidate(prepare){
      controller.workspace=structuredClone(remote);
      const result=prepare(controller.workspace);
      remote=structuredClone(result.workspace);
      if(loseResponse){loseResponse=false;throw Error('Connection interrupted');}
      controller.workspace=structuredClone(remote);
    }}};
  const ui=Object.assign(Object.create(QuestionnaireUI.prototype),{c:controller,
    session:{mapId:map.id,actor:actor.id,baseline:stableJSON(map),dirty:true},
    dialog:{setAttribute(){},removeAttribute(){}},content:{},actions:{},alert:{},refresh(){}});
  return {ui,remoteMap:()=>remote.maps.find(m=>m.id===map.id)};
}

const {ui,remoteMap}=fixture(),answers={4:{rating:5,note:'a note'},6:{rating:1,note:''}};
let completed=0;
const submit=()=>ui.write(['submit',answers],map=>submitQuestionnaire(map,answers),()=>completed++);
await submit();
assert.equal(ui.alert.textContent,'Connection interrupted');
assert.equal(ui.session.dirty,true);
const saved=structuredClone(remoteMap());
await submit();
assert.equal(completed,1);
assert.deepEqual(remoteMap(),saved,'Retry retains original node IDs and revision');
assert.equal(ui.session.dirty,false);

const changed=fixture();
const draft=entry=>changed.ui.write(['draft',entry],map=>saveQuestionnaireDraft(map,{4:entry}),()=>{});
await draft({rating:4,note:'first text'});
await draft({rating:4,note:'revised after an interrupted save'});
assert.equal(changed.remoteMap().questionnaire.answers[4].note,'revised after an interrupted save');

changed.remoteMap().name='Remote edit';
await draft({rating:2,note:'stale'});
assert.match(changed.ui.alert.textContent,/map changed/);
assert.equal(changed.remoteMap().questionnaire.answers[4].rating,4,'Stale edits cannot overwrite concurrent work.');

const additions={5:{rating:2,note:''},14:{rating:null,note:'A principle'}};
const add=target=>target.ui.write(['add',additions],map=>addQuestionnaireAnswers(map,additions),()=>{});
const late=fixture(true);
await add(late);
assert.equal(late.ui.alert.textContent,'Connection interrupted');
assert.equal(late.ui.session.dirty,true);
const added=structuredClone(late.remoteMap());
assert.equal(added.philosophyNodes.find(n=>n.questionnaireItem===14).details,'A principle');
await add(late);
assert.equal(late.ui.session.dirty,false);
assert.deepEqual(late.remoteMap(),added,'Retrying skipped questions does not add duplicate nodes or revisions');

const sharedElsewhere=fixture(true);
sharedElsewhere.remoteMap().visibility='shared';
await add(sharedElsewhere);
assert.match(sharedElsewhere.ui.alert.textContent,/map changed/);
assert.equal(sharedElsewhere.ui.session.dirty,true);
assert.equal(sharedElsewhere.remoteMap().philosophyNodes.length,1,'A private answer cannot be silently added to a newly shared map');

const local=fixture(true),downloads=[];
Object.assign(local.ui.c,{fileMode:true,accountMode:false,activeMap:()=>null,populateMaps(){},status(){},
  download(){downloads.push(structuredClone(this.workspace));}});
await add(local);
assert.equal(downloads.length,1);
const downloaded=downloads[0].maps.find(m=>m.id===local.ui.session.mapId);
assert.equal(downloaded.philosophyNodes.find(n=>n.questionnaireItem===14).details,'A principle');
assert.equal(downloaded.visibility,'private');
console.log('Questionnaire form retains inputs on failure, retries without duplicate nodes, and protects concurrent changes.');
