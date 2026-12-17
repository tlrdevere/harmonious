// Fictional portable data in the format used before the catalog (8bdbcbf).
// Keep the wire values independent of the live definitions and constructors.
import assert from 'node:assert/strict';
import {resolveObjectURL} from 'node:buffer';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {makeDiscussion,discussionSource} from '../dist/discussion.mjs';
import {startComparisonThread,validateWorkspace} from '../dist/workspace.mjs';
import {WorkspaceController} from '../dist/workspace-ui.mjs';
import {saveQuestionnaireDraft,submitQuestionnaire,addQuestionnaireAnswers,changeQuestionnaireAnswer,
  questionnaireAnswers,scoreQuestionnaire} from '../dist/questionnaire-model.mjs';

const version='us-pilot-v1',when='2026-12-09T18:00:00.000Z';
const frame=(id,title)=>({id,title,parent:null,kind:'frame',structuralType:null,timeScope:'present',
  summary:'',details:'',sourceTitle:'',sourceUrl:'',confidence:null});
const roots=()=>[frame('status','Status Quo'),frame('action','Transformative Action'),frame('goal','Goal State')];
const answer=(id,parent,item,rating,title,summary,details)=>({
  ...frame(id,title),parent,kind:'position',structuralType:'nesting',summary,details,
  questionnaireItem:item,questionnaireRating:rating
});
const base={ownerId:'sam',person:'Sam',mapType:'personal',revision:3,updatedAt:when};
const pending={1:{rating:1,note:'My experience'},2:{rating:5,note:''},12:{rating:null,note:'Only a note'}};
const draft={...base,id:'draft',name:'Starting out',visibility:'private',nodes:roots(),relations:[],
  questionnaire:{version,status:'draft',answers:pending}};
const submitted={...base,id:'shared',name:'Getting around',visibility:'shared',
  questionnaire:{version,status:'submitted'},
  nodes:[...roots(),
    answer('hours','status',1,2,'Schedules change often','A late shift','It happened on Friday.'),
    {...answer('bus','action',4,5,'Run a later bus','My edited wording','Try Fridays first.'),
      sourceTitle:'Sample timetable',sourceUrl:'https://timetable.example/friday',confidence:75},
    answer('power','goal',9,2,'Our local utility','Disagree','')],
  philosophyNodes:[{...frame('philosophy','Philosophy'),summary:'What matters'},
    answer('belief','philosophy',6,5,'My edited principle','Strongly agree','A personal note.')],
  relations:[{id:'edge',from:'hours',to:'bus',type:'addresses',note:'Last shift'}]};
const legacy={schemaVersion:6,participants:[{id:'sam',name:'Sam'},{id:'lee',name:'Lee'}],maps:[draft,submitted],
  ideas:[],endorsements:[],comparisons:[],comparisonThreads:[],argumentNodes:[],argumentEdges:[],discussions:[],definitions:[]};
for(const node of submitted.nodes.filter(n=>n.parent!==null)){
  const {id,kind,title,summary,details,sourceTitle,sourceUrl,timeScope,parent}=node;
  Object.assign(node,{ideaId:'idea-'+id,ideaVersion:1,reuseMode:'original',copiedFrom:null});
  legacy.ideas.push({id:node.ideaId,originMapId:submitted.id,originNodeId:id,versions:[{version:1,createdAt:when,
    content:{kind,title,summary,details,sourceTitle,sourceUrl,timeScope,frame:parent}}]});
}

// Exercise the actual portable file handlers. Capture the download in memory.
async function reopen(data,download=false){
  const previous=globalThis.document;
  let file=new Blob([JSON.stringify(data)],{type:'application/json'});
  const controller={fileMode:true,editor:{hasDraft:()=>false},clearComparison(){},loadMap(){},populateMaps(){},
    status(){},message(text){if(text?.startsWith('File was not opened'))assert.fail(text);},participation:{refresh(){}}};
  try{
    globalThis.document={getElementById:()=>({}),createElement:tag=>{
      assert.equal(tag,'a');
      return {click(){file=resolveObjectURL(this.href);}};
    }};
    if(download){
      file=null;
      WorkspaceController.prototype.download.call({...controller,workspace:data,collectWork:()=>true});
      assert.equal(file.type,'application/json');
    }
    await WorkspaceController.prototype.openFile.call(controller,file);
    return controller.workspace;
  }finally{
    if(previous===undefined)delete globalThis.document;else globalThis.document=previous;
  }
}
const imported=await reopen(legacy),resumed=imported.maps[0];
assert.deepEqual(imported.maps,legacy.maps);
assert.deepEqual(questionnaireAnswers(resumed),pending);
const completed={...pending,4:{rating:3,note:'Consider more routes.'}};
saveQuestionnaireDraft(resumed,completed);
const ws=await reopen(imported,true),[saved,original]=ws.maps;
assert.deepEqual(saved.questionnaire,{version,status:'draft',answers:completed});
submitQuestionnaire(saved,questionnaireAnswers(saved));
const once=structuredClone(saved);
submitQuestionnaire(saved,completed);
assert.deepEqual(saved,once);
assert.deepEqual(saved.questionnaire,{version,status:'submitted'});
assert.equal(saved.visibility,'private');
assert.deepEqual(saved.nodes.slice(3).map(n=>[n.questionnaireItem,n.parent]),[[1,'status'],[2,'goal'],[4,'action']]);
assert.equal(saved.nodes[3].title,saved.nodes[4].title);
assert.equal(saved.philosophyNodes[1].details,pending[12].note);
synchronizeIdeas(ws,saved);

// A second author keeps an independent map. The discussion cites the original.
const copy=createOwnedMap(ws,{name:'Lee’s copy',ownerId:'lee',fromMapId:original.id});
copy.visibility='shared';
const copied=copy.nodes.find(n=>n.copiedFrom?.nodeId==='bus');
const thread=startComparisonThread(ws,original.id,copy.id,'sam');
const citation={type:'node',mapId:original.id,nodeId:'bus'};
const message=makeDiscussion(ws,{kind:'interaction',action:'offer_reason',body:'A later ride would help.',
  comparisonId:thread.id,target:{type:'node',mapId:copy.id,nodeId:copied.id},
  interaction:{mode:'inquiry',options:[],reference:citation}},'sam');
ws.discussions.push(message);
const before=structuredClone(ws);
const additions={5:{rating:4},10:{rating:4},14:{note:'One more principle.'}};
addQuestionnaireAnswers(original,additions);
synchronizeIdeas(ws,original);
const after=structuredClone(ws);
addQuestionnaireAnswers(original,additions);
synchronizeIdeas(ws,original);
assert.deepEqual(ws,after);
const loaded=await reopen(ws,true);
assert.deepEqual(loaded.maps[0],before.maps[0]);
assert.deepEqual(loaded.discussions,before.discussions);
assert.deepEqual(loaded.comparisonThreads,before.comparisonThreads);
const [,updated,independent]=loaded.maps;
assert.deepEqual(updated.nodes.slice(0,submitted.nodes.length),submitted.nodes);
assert.deepEqual(updated.philosophyNodes.slice(0,submitted.philosophyNodes.length),submitted.philosophyNodes);
assert.deepEqual(updated.relations,submitted.relations);
assert.deepEqual(updated.questionnaire,submitted.questionnaire);
assert.equal(updated.visibility,'shared');
assert.deepEqual(scoreQuestionnaire(questionnaireAnswers(updated)),{x:-7.5,y:-10/3,xCount:2,yCount:3,plottable:true});
const ref=loaded.discussions[0].interaction.reference.target;
assert.deepEqual(ref,citation);
const cited=discussionSource(loaded,ref).item;
assert.deepEqual(cited,submitted.nodes[4]);
changeQuestionnaireAnswer(updated,4,3,'Try every night.');
synchronizeIdeas(loaded,updated);
validateWorkspace(loaded);
assert.equal(discussionSource(loaded,ref).item.id,'bus');
assert.equal(cited.summary,'My edited wording');
assert.equal(cited.sourceUrl,'https://timetable.example/friday');
assert.equal(scoreQuestionnaire(questionnaireAnswers(updated)).x,-2.5);
assert.deepEqual(independent,before.maps[2]);
assert.equal(independent.questionnaire,undefined);
assert([...independent.nodes,...independent.philosophyNodes].every(n=>!('questionnaireItem' in n)&&!('questionnaireRating' in n)));
assert.deepEqual(questionnaireAnswers(independent),{});
assert.equal(scoreQuestionnaire(questionnaireAnswers(independent)).plottable,false);
assert.equal(copied.title,'Run a later bus');
assert.equal(copied.details,'Try Fridays first.');
assert.equal(copied.sourceUrl,'https://timetable.example/friday');
assert.notEqual(copied.id,'bus');
assert.notEqual(copied.ideaId,cited.ideaId);
assert.equal(independent.philosophyNodes[1].details,'A personal note.');
assert.equal(independent.relations[0].to,copied.id);
console.log('Pre-catalog draft, submission retries, portability, amended nodes, citations, connections and independent copies passed.');
