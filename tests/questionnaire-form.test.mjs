import assert from 'node:assert/strict';
import {stableJSON} from '../dist/account-model.mjs';
import {createOwnedMap} from '../dist/adoption.mjs';
import {initialWorkspace} from '../dist/workspace.mjs';
import {startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire} from '../dist/questionnaire-model.mjs';
import {QuestionnaireUI} from '../dist/questionnaire-ui.mjs';

// Exercise the dialog's staged write with an acknowledged commit whose response
// never reaches the client. A retry uses the latest remote map.
function fixture(){
  const ws=initialWorkspace(),actor=ws.participants[0],map=createOwnedMap(ws,{name:'Pilot',ownerId:actor.id});
  startQuestionnaire(map);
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
console.log('Questionnaire form retains inputs on failure, retries without duplicate nodes, and protects concurrent changes.');
