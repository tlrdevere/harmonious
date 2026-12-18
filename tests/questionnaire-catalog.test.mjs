import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createOwnedMap} from '../dist/adoption.mjs';
import {initialWorkspace} from '../dist/workspace.mjs';
import {questionnaireDefinition,findQuestionnaire} from '../dist/questionnaire-catalog.mjs';
import {PILOT_VERSION,PILOT_ITEMS,RATING_LABELS,startQuestionnaire,saveQuestionnaireDraft,
  submitQuestionnaire,addQuestionnaireAnswers,changeQuestionnaireAnswer,questionnaireAnswers,
  scoreQuestionnaire,validateQuestionnaireMap} from '../dist/questionnaire-model.mjs';

// Recorded directly from 8bdbcbf. Keep the wire vocabulary and answers
// independent of the catalog so an edit to v1 cannot update its own oracle.
const pilot=questionnaireDefinition('us-pilot-v1');
assert.equal(findQuestionnaire(PILOT_VERSION),pilot);
assert.equal(pilot.id,'us-pilot');
assert.equal(pilot.version,PILOT_VERSION);
assert.equal(pilot.items,PILOT_ITEMS);
assert.equal(pilot.ratingLabels,RATING_LABELS);
assert.equal(pilot.scoring.version,'us-compass-v1');
assert.equal(pilot.scoring.formula,'signed-mean-v1');
const {x,y}=pilot.scoring.axes;
assert.deepEqual([x.negative,x.positive,y.negative,y.positive],
  ['Economic left','Economic right','Libertarian','Authoritarian']);
assert.deepEqual(scoreQuestionnaire(),{x:null,y:null,xCount:0,yCount:0,plottable:false});
assert.deepEqual(scoreQuestionnaire({}),scoreQuestionnaire({},pilot.version));
function immutable(value){
  if(value===null||typeof value!=='object')return;
  assert(Object.isFrozen(value));
  for(const child of Object.values(value))immutable(child);
}
immutable(pilot);
assert.throws(()=>{pilot.scoring.axes.x.items[0].direction=1;},TypeError);
assert.equal(createHash('sha256').update(JSON.stringify({PILOT_VERSION,PILOT_ITEMS,RATING_LABELS})).digest('hex'),
  'fb311210c73fff24974266ada09bd70e60fbb9a63b1f9108819796b63a524852');

// Base six digits give one skip or one of the five ratings. Digest all
// unrounded coordinates, coverage counts and eligibility, in the same order.
const digest=createHash('sha256');
for(let pattern=0;pattern<6**6;pattern++){
  const answers={};
  let n=pattern;
  for(const id of [4,5,6,9,10,11]){
    const rating=n%6;
    if(rating)answers[id]={rating};
    n=Math.floor(n/6);
  }
  const {x,y,xCount,yCount,plottable}=scoreQuestionnaire(answers,pilot.version);
  digest.update(JSON.stringify([x,y,xCount,yCount,plottable])+'\n');
}
assert.equal(digest.digest('hex'),'c8d9f4c55a5be781980781bf9db9ffa22a63e7a1efad20ccbcfa1188aa1d2290');

const ws=initialWorkspace(),map=createOwnedMap(ws,{name:'A private map',ownerId:ws.participants[0].id});
const empty=structuredClone(map);
const answers={4:{rating:5},5:{rating:4},6:{note:'A principle'},9:{rating:2}};
for(const bad of [undefined,null,'',false,{},[PILOT_VERSION],'constructor','__proto__','us-pilot-unknown',
    'us-core-v1','local-v1','custom-v1',pilot.id,pilot.scoring.version]){
  assert.equal(findQuestionnaire(bad),null);
  assert.throws(()=>questionnaireDefinition(bad),/version/);
  assert.throws(()=>scoreQuestionnaire(answers,bad),/version/);
  assert.throws(()=>startQuestionnaire(map,bad),/version/);
  assert.deepEqual(map,empty);
}
startQuestionnaire(map,pilot.version);
saveQuestionnaireDraft(map,answers);
const draft=structuredClone(map);
submitQuestionnaire(map,answers);
for(const original of [map,draft]){
  for(const override of [{version:'local-v1'},{version:undefined},{key:'different'},{scoring:pilot.scoring},
      {items:PILOT_ITEMS},{definition:pilot},{score:{x:0,y:0}},{ratingLabels:{1:'Agree'}}]){
    const altered=structuredClone(original);
    Object.assign(altered.questionnaire,override);
    const before=structuredClone(altered);
    assert.throws(()=>validateQuestionnaireMap(altered));
    assert.throws(()=>questionnaireAnswers(altered));
    assert.throws(()=>submitQuestionnaire(altered,answers));
    if(original===draft)assert.throws(()=>saveQuestionnaireDraft(altered,{}));
    else{
      assert.throws(()=>addQuestionnaireAnswers(altered,{10:{rating:5}}));
      assert.throws(()=>changeQuestionnaireAnswer(altered,4,2));
    }
    assert.deepEqual(altered,before);
  }
}
for(const prop of ['questionnaireDefinition','questionnaireVersion','scoringKey','scoringVersion','compassScore','ratingLabels']){
  for(const target of [m=>m,m=>m.nodes.at(-1),m=>m.philosophyNodes.at(-1)]){
    const altered=structuredClone(map);
    target(altered)[prop]='untrusted';
    assert.throws(()=>validateQuestionnaireMap(altered),/questionnaire/);
  }
}
console.log('Catalog matches the original wording, labels and all 46,656 scores. Version and key overrides rejected.');
