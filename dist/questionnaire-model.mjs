import {exampleMap,roots} from './data.mjs';

export const PILOT_VERSION='us-pilot-v1';
export const RATING_LABELS=Object.freeze({1:'Strongly disagree',2:'Disagree',3:'Neither agree nor disagree',4:'Agree',5:'Strongly agree'});

export const PILOT_ITEMS=Object.freeze([
  [1,"status","Economy and work","Hourly workers at large companies can turn down a last-minute shift change without losing future shifts."],
  [2,"goal","Economy and work","Hourly workers at large companies can turn down a last-minute shift change without losing future shifts."],
  [3,"status","Public services","In the U.S., most people who work full time can get the health care they need."],
  [4,"action","Public services","We should use local taxes to make city buses free to ride."],
  [5,"goal","Rights and justice","Police can keep license plate camera records for a month without a judge’s approval, even for cars unrelated to an investigation."],
  [6,"philosophy","Rights and justice","Consenting adults have a right to make private choices without government interference, even when most people disapprove."],
  [7,"status","Democracy and power","When most voters and major campaign donors want different policies, Congress usually sides with the donors."],
  [8,"philosophy","Democracy and power","An elected representative should vote according to their own judgment even when most voters in their district disagree."],
  [9,"goal","Environment and energy","Private investors own the utilities that supply electricity."],
  [10,"action","Environment and energy","We should allow peaceful demonstrations about energy projects on public sidewalks without a police permit."],
  [11,"action","Economy and work","We should use taxes on high incomes to fund payments to households with low incomes."],
  [12,"philosophy","International affairs","People’s willingness to help depends more on shared identity than on how urgently help is needed."],
  [13,"action","Economy and work","We should adjust the state minimum wage each year to keep pace with the cost of living."],
  [14,"philosophy","Economy and work","Equal contributions deserve equal pay even when one worker has more bargaining power."],
  [15,"goal","Economy and work","A full-time wage covers basic living costs in the community where the worker lives."],
  [16,"goal","Public services","Patients with the same medical need can pay extra for an earlier appointment."],
  [17,"philosophy","Public services","Fairness in education requires spending more on students who face greater barriers to learning."],
  [18,"action","Public services","Making city buses free to ride would encourage people to drive less."],
  [19,"status","Rights and justice","In the U.S., defendants who can afford more legal help usually get better outcomes than those facing similar evidence on the same charge."],
  [20,"action","Rights and justice","We should use supervised community service in place of short jail terms for first-time, nonviolent property offenses."],
  [21,"philosophy","Rights and justice","People have a right to privacy about their movements even when each trip takes place in public."],
  [22,"goal","Democracy and power","Residents decide by direct vote how to spend five percent of their city’s budget."],
  [23,"action","Democracy and power","We should require eligible citizens to cast a ballot in national elections, with the option to submit it blank."],
  [24,"status","Democracy and power","Residents of my city or county can influence budget decisions before officials finalize them."],
  [25,"status","Environment and energy","The air where I live is cleaner than it was five years ago."],
  [26,"philosophy","Environment and energy","Those who contribute most to pollution have the greatest duty to pay for reducing it."],
  [27,"goal","Environment and energy","Nuclear power supplies a larger share of U.S. electricity than it does today."],
  [28,"status","International affairs","U.S. allies have substantial influence over the foreign policy decisions the U.S. makes today."],
  [29,"goal","International affairs","The U.S. offers permanent refuge to people who would face persecution if they returned to their home country."],
  [30,"action","International affairs","We should offer to mediate when two governments in a dispute stop speaking to each other."]
].map(([id,frame,topic,statement])=>Object.freeze({id,frame,topic,statement,core:id<=12})));

const itemsById=new Map(PILOT_ITEMS.map(item=>[item.id,item]));
const frameDefaults=exampleMap().filter(n=>n.parent===null);
const isRating=value=>Number.isInteger(value)&&value>=1&&value<=5;
export const questionnaireRatingLabel=rating=>RATING_LABELS[rating]||'No rating';

export function questionnaireNodeSummary(node){
  if(node.questionnaireItem===undefined)return node.summary;
  const label=questionnaireRatingLabel(node.questionnaireRating);
  return node.summary&&node.summary!==label?label+' · '+node.summary:label;
}

function normalizeAnswers(answers){
  if(!answers||typeof answers!=='object'||Array.isArray(answers))throw Error('The questionnaire answers are invalid.');
  const result={};
  for(const [key,entry] of Object.entries(answers)){
    const id=Number(key);
    if(!itemsById.has(id)||String(id)!==key||!entry||typeof entry!=='object'||Array.isArray(entry))
      throw Error('Choose an item from the U.S. pilot questionnaire.');
    const {rating=null,note=''}=entry;
    if(rating!==null&&!isRating(rating))throw Error('Choose a rating from 1 to 5 or leave it blank.');
    if(typeof note!=='string'||note.length>10000)throw Error('Questionnaire notes can contain up to 10,000 characters.');
    if(rating!==null||note.trim())result[id]={rating,note};
  }
  return result;
}

export function scoreQuestionnaire(answers){
  // +1 means agreement points right/up, −1 means agreement points left/down.
  function axis(key){
    let sum=0,count=0;
    for(const [id,direction] of key){
      const rating=answers?.[id]?.rating;
      if(isRating(rating)){sum+=direction*(rating-3);count++;}
    }
    return {count,value:count>=2?5*sum/count:null};
  }
  const x=axis([[4,-1],[9,1],[11,-1]]),y=axis([[5,1],[6,-1],[10,-1]]);
  return {x:x.value,y:y.value,xCount:x.count,yCount:y.count,plottable:x.value!==null&&y.value!==null};
}

export function canStartQuestionnaire(map){
  if(!map||map.unavailable||map.deletedAt||map.questionnaire||map.philosophyNodes||map.mapType!=='personal'||map.visibility==='shared')return false;
  if(map.nodes?.length!==roots.length||map.relations?.length!==0)return false;
  return frameDefaults.every(frame=>{
    const node=map.nodes.find(n=>n.id===frame.id);
    return node?.parent===null&&node.title===frame.title&&(!node.summary||node.summary===frame.summary)&&
      !node.details&&!node.sourceTitle&&!node.sourceUrl&&node.confidence==null;
  });
}
export function startQuestionnaire(map){
  if(!canStartQuestionnaire(map))throw Error('Start the questionnaire on a new, empty private worldview map.');
  map.visibility='private';
  map.nodes=map.nodes.map(node=>({...node,summary:'',details:''}));
  map.questionnaire={version:PILOT_VERSION,status:'draft',answers:{}};
  return map;
}
export function saveQuestionnaireDraft(map,answers){
  if(map.questionnaire?.version!==PILOT_VERSION||map.questionnaire.status!=='draft'||map.visibility!=='private')
    throw Error('Open a private questionnaire draft to save answers.');
  map.questionnaire.answers=normalizeAnswers(answers);
  return map;
}
export function questionnaireAnswers(map){
  if(map?.questionnaire?.version!==PILOT_VERSION||map.unavailable||map.deletedAt)return {};
  if(map.questionnaire.status==='draft')return normalizeAnswers(map.questionnaire.answers);
  const entries={};
  for(const n of [...map.nodes,...(map.philosophyNodes||[])])
    if(itemsById.has(n.questionnaireItem)&&(isRating(n.questionnaireRating)||n.questionnaireRating===null))
      entries[n.questionnaireItem]={rating:n.questionnaireRating,note:n.details,nodeId:n.id};
  return entries;
}

function appendAnswerNodes(map,normalized,philosophyNodes){
  const nodes=[...map.nodes];
  for(const item of PILOT_ITEMS){
    const answer=normalized[item.id];
    if(!answer)continue;
    const node={id:'node-'+crypto.randomUUID(),parent:item.frame,kind:'position',structuralType:'nesting',timeScope:'present',confidence:null,
      title:item.statement,summary:questionnaireRatingLabel(answer.rating),details:answer.note,sourceTitle:'',sourceUrl:'',
      questionnaireItem:item.id,questionnaireRating:answer.rating};
    (item.frame==='philosophy'?philosophyNodes:nodes).push(node);
  }
  const updates={nodes,philosophyNodes,questionnaire:{version:PILOT_VERSION,status:'submitted'}};
  validateQuestionnaireMap({...map,...updates});
  return Object.assign(map,updates);
}

export function submitQuestionnaire(map,answers){
  const normalized=normalizeAnswers(answers);
  if(map.questionnaire?.version!==PILOT_VERSION)throw Error('Start the pilot questionnaire first.');
  if(map.questionnaire.status==='submitted'){
    const current=questionnaireAnswers(map);
    if(PILOT_ITEMS.every(({id})=>current[id]?.rating===normalized[id]?.rating&&current[id]?.note===normalized[id]?.note))return map;
    throw Error('This questionnaire was already submitted. Open the map to change an answer.');
  }
  if(map.questionnaire.status!=='draft'||map.visibility!=='private'||map.nodes.some(n=>n.parent!==null)||map.relations.length)
    throw Error('Submit the questionnaire from its empty private draft map.');
  const philosophyRoot={...frameDefaults[0],id:'philosophy',title:'Philosophy',summary:'',details:''};
  return appendAnswerNodes(map,normalized,[philosophyRoot]);
}

// Completion is additive. Existing answers may already have custom wording,
// references or connections. Never rebuild the map from questionnaire text.
export function addQuestionnaireAnswers(map,answers){
  if(map?.questionnaire?.version!==PILOT_VERSION||map.questionnaire.status!=='submitted'||map.unavailable||map.deletedAt)
    throw Error('Open a submitted pilot questionnaire to answer skipped questions.');
  const additions=normalizeAnswers(answers),current=questionnaireAnswers(map);
  if(!Object.keys(additions).length)throw Error('Enter a rating or note for at least one skipped question.');
  for(const [id,answer] of Object.entries(additions)){
    if(!current[id])continue;
    if(current[id].rating!==answer.rating||current[id].note!==answer.note)
      throw Error('This question already has an answer. Open the latest results to change it.');
    delete additions[id]; // An exact retry must keep the first node ID.
  }
  if(!Object.keys(additions).length)return map;
  return appendAnswerNodes(map,additions,[...map.philosophyNodes]);
}

export function changeQuestionnaireAnswer(map,itemId,rating,note){
  if(map.questionnaire?.version!==PILOT_VERSION||map.questionnaire.status!=='submitted'||!itemsById.has(itemId))
    throw Error('Choose an answer on a completed pilot map.');
  const collection=itemsById.get(itemId).frame==='philosophy'?map.philosophyNodes:map.nodes;
  const node=collection.find(n=>n.questionnaireItem===itemId);
  if(!node)throw Error('This answer node is no longer on the map.');
  const answer=normalizeAnswers({[itemId]:{rating,note:note===undefined?node.details:note}})[itemId];
  if(!answer)throw Error('Enter a rating or a note to keep this answer.');
  if(node.summary===questionnaireRatingLabel(node.questionnaireRating))node.summary=questionnaireRatingLabel(rating);
  node.questionnaireRating=rating;node.details=answer.note;
  return map;
}

// Copies retain the authored wording but cannot speak for a different map owner.
export function detachQuestionnaire(map){
  delete map.questionnaire;
  for(const node of [...map.nodes,...(map.philosophyNodes||[])]){
    delete node.questionnaireItem;delete node.questionnaireRating;
  }
  return map;
}

export function validateQuestionnaireMap(map){
  const meta=map.questionnaire,philosophy=map.philosophyNodes;
  if(meta!==undefined){
    if(!meta||typeof meta!=='object'||meta.version!==PILOT_VERSION||!['draft','submitted'].includes(meta.status)||map.mapType!=='personal')
      throw Error('Invalid worldview questionnaire version or status.');
    if(!Object.keys(meta).every(key=>['version','status',...(meta.status==='draft'?['answers']:[])].includes(key)))
      throw Error('Unexpected questionnaire data.');
    if(meta.status==='draft'){
      if(map.visibility!=='private'||philosophy!==undefined||map.nodes.some(n=>n.parent!==null)||map.relations.length)
        throw Error('A questionnaire draft must be a private empty map.');
      normalizeAnswers(meta.answers);
      if(Object.values(meta.answers).some(entry=>Object.keys(entry).some(key=>!['rating','note'].includes(key))))
        throw Error('Unexpected questionnaire draft answer data.');
    }else if(!philosophy)throw Error('A completed questionnaire needs its Philosophy section.');
  }
  if(philosophy!==undefined){
    if(!Array.isArray(philosophy)||!philosophy.length||philosophy.length+map.nodes.length>2000)
      throw Error('Invalid Philosophy section.');
    const ids=new Set(map.nodes.map(n=>n.id));
    for(const n of philosophy){
      if(!n||typeof n.id!=='string'||!n.id||ids.has(n.id)||[n.title,n.summary,n.details].some(value=>typeof value!=='string')||
        (n.id==='philosophy'?n.parent!==null||n.kind!=='frame':n.parent!=='philosophy'||n.kind!=='position'))
        throw Error('The Philosophy section needs a root with its answers directly beneath it.');
      ids.add(n.id);
    }
    if(!philosophy.some(n=>n.id==='philosophy'))throw Error('The Philosophy frame is missing.');
  }
  const seen=new Set();
  for(const n of [...map.nodes,...(philosophy||[])]){
    if(n.questionnaireItem===undefined&&n.questionnaireRating===undefined)continue;
    const item=itemsById.get(n.questionnaireItem);
    if(meta?.status!=='submitted'||!item||seen.has(item.id)||!(isRating(n.questionnaireRating)||n.questionnaireRating===null)||n.parent===null||
      (item.frame==='philosophy')!==(n.parent==='philosophy'))
      throw Error('Invalid or duplicate questionnaire answer node.');
    seen.add(item.id);
  }
}
