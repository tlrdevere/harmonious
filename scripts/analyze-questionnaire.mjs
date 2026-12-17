// Offline U.S. pilot baseline. Count possible inputs, not respondents.
// No files, API calls, participant records or estimated response frequencies.
import assert from 'node:assert/strict';
import {createOwnedMap} from '../dist/adoption.mjs';
import {initialWorkspace} from '../dist/workspace.mjs';
import {PILOT_ITEMS,PILOT_VERSION,addQuestionnaireAnswers,changeQuestionnaireAnswer,
  questionnaireAnswers,scoreQuestionnaire,startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';

assert.equal(PILOT_VERSION,'us-pilot-v1');
const core=PILOT_ITEMS.filter(item=>item.core);
const optional=PILOT_ITEMS.filter(item=>!item.core);
assert.deepEqual([core.length,optional.length],[12,18]);
const rate=(items,rating)=>Object.fromEntries(items.map(({id})=>[id,{rating}]));
const neutral=rate(PILOT_ITEMS,3);

// Find influential items using the same function as the participant results.
const axes={x:[],y:[]};
for(const {id} of PILOT_ITEMS){
  const moved=scoreQuestionnaire({...neutral,[id]:{rating:4}});
  for(const axis of ['x','y'])if(moved[axis]!==0)axes[axis].push(id);
}
assert.deepEqual(axes,{x:[4,9,11],y:[5,6,10]});
const ids=[...axes.x,...axes.y];
assert(ids.every(id=>core.some(item=>item.id===id)));

// Enumerate all six-item patterns. A zero digit means skipped. Other digits
// are the actual ratings 1–5. Group exact points before any display rounding.
const fullPoints=new Set(),allPoints=new Set();
let fullPatterns=0,fullAtCenter=0,plottable=0;
for(let pattern=0;pattern<6**ids.length;pattern++){
  const answers={};
  let code=pattern;
  for(const id of ids){
    const rating=code%6;
    if(rating)answers[id]={rating};
    code=Math.floor(code/6);
  }
  const score=scoreQuestionnaire(answers);
  if(!score.plottable)continue;
  plottable++;
  const key=JSON.stringify([score.x,score.y]);
  allPoints.add(key);
  if(score.xCount===3&&score.yCount===3){
    fullPatterns++;
    fullPoints.add(key);
    if(score.x===0&&score.y===0)fullAtCenter++;
  }
}
assert.deepEqual([fullPatterns,fullPoints.size,fullAtCenter],[15625,169,361]);
assert.deepEqual([plottable,allPoints.size],[40000,289]);

// Submit a real private map, then fill the remaining 18 questions and
// edit a scored node. Keep all generated map and node identifiers local.
const workspace=initialWorkspace();
const map=createOwnedMap(workspace,{name:'Example',ownerId:workspace.participants[0].id});
const result=()=>scoreQuestionnaire(questionnaireAnswers(map));
const count=()=>Object.keys(questionnaireAnswers(map)).length;
submitQuestionnaire(startQuestionnaire(map),rate(core,3));
const original=result(),coreNodes=count();
addQuestionnaireAnswers(map,rate(optional,5));
const expanded=result();
assert.deepEqual(expanded,original);
assert.deepEqual([coreNodes,count()],[12,30]);
map.nodes.find(node=>node.questionnaireItem===4).title='Try a weekend bus service.';
changeQuestionnaireAnswer(map,4,3,'My wording is different.');
const edited=result();
assert.deepEqual(edited,original);
changeQuestionnaireAnswer(map,4,4);
const fullStep=Math.abs(result().x-original.x);
assert.equal(fullStep,5/3);

// With one economic rating, a note creates a node but no second rating.
const sample=createOwnedMap(workspace,{name:'Partial',ownerId:workspace.participants[0].id});
submitQuestionnaire(startQuestionnaire(sample),{4:{rating:3},5:{rating:3},6:{rating:3}});
const partial=()=>scoreQuestionnaire(questionnaireAnswers(sample));
const skipped=partial();
assert.deepEqual(skipped,{x:null,y:0,xCount:1,yCount:2,plottable:false});
addQuestionnaireAnswers(sample,{9:{note:'Still thinking.'}});
assert(questionnaireAnswers(sample)[9].nodeId);
const noteOnly=partial();
assert.deepEqual(noteOnly,skipped);
changeQuestionnaireAnswer(sample,9,3);
const rated=partial();
assert.deepEqual(rated,{x:0,y:0,xCount:2,yCount:2,plottable:true});
changeQuestionnaireAnswer(sample,4,4);
const partialStep=Math.abs(partial().x-rated.x);
assert.equal(partialStep,2.5);

console.log(JSON.stringify({
  version:PILOT_VERSION,axes,full:{patterns:fullPatterns,points:fullPoints.size,atCenter:fullAtCenter},
  allowingSkips:{patterns:6**ids.length,plottable,points:allPoints.size},
  example:{coreNodes,allNodes:count(),points:[original,expanded,edited].map(({x,y})=>[x,y]),
    plotWithSecondEconomicAnswer:{skipped:skipped.plottable,noteOnly:noteOnly.plottable,neutral:rated.plottable},
    oneStepEconomicShift:{twoRatings:partialStep,threeRatings:fullStep}}
}));
