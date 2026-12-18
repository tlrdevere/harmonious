import {exampleMap,roots} from './data.mjs';
import {PILOT_VERSION,questionnaireDefinition,questionnaireOffered} from './questionnaire-catalog.mjs';
export {PILOT_VERSION,PILOT_ITEMS,RATING_LABELS} from './questionnaire-catalog.mjs';

const indexes=new WeakMap();
function itemsById(definition){
  if(!indexes.has(definition))indexes.set(definition,new Map(definition.items.map(item=>[item.id,item])));
  return indexes.get(definition);
}

// The only questionnaire metadata on a map is its issued version, status
// and (until submission) draft answers. Never read a key from the map.
function savedDefinition(meta){
  if(!meta||typeof meta!=='object'||Array.isArray(meta)||!['draft','submitted'].includes(meta.status))
    throw Error('Invalid worldview questionnaire version or status.');
  if(!Object.keys(meta).every(key=>key==='version'||key==='status'||(meta.status==='draft'&&key==='answers')))
    throw Error('Unexpected questionnaire data.');
  return questionnaireDefinition(meta.version);
}

const frameDefaults=exampleMap().filter(n=>n.parent===null);
const isRating=(definition,value)=>Number.isInteger(value)&&Object.hasOwn(definition.ratingLabels,value);
export function questionnaireRatingLabel(rating,version=PILOT_VERSION){
  const definition=questionnaireDefinition(version);
  return isRating(definition,rating)?definition.ratingLabels[rating]:'No rating';
}

export function questionnaireNodeSummary(node,version=PILOT_VERSION){
  if(node.questionnaireItem===undefined)return node.summary;
  const label=questionnaireRatingLabel(node.questionnaireRating,version);
  return node.summary&&node.summary!==label?label+' · '+node.summary:label;
}

function normalizeAnswers(definition,answers){
  if(!answers||typeof answers!=='object'||Array.isArray(answers))throw Error('The questionnaire answers are invalid.');
  const result={};
  for(const [key,entry] of Object.entries(answers)){
    const id=Number(key);
    if(!itemsById(definition).has(id)||String(id)!==key||!entry||typeof entry!=='object'||Array.isArray(entry))
      throw Error('Choose an item from this questionnaire.');
    const {rating=null,note=''}=entry;
    if(rating!==null&&!isRating(definition,rating))throw Error('Choose a rating from 1 to 5 or leave it blank.');
    if(typeof note!=='string'||note.length>10000)throw Error('Questionnaire notes can contain up to 10,000 characters.');
    if(rating!==null||note.trim())result[id]={rating,note};
  }
  return result;
}

// Calls without a version are the original pilot API. Saved maps always use their
// own version. A map-only definition cannot contribute a point at the origin.
export function scoreQuestionnaire(answers,version){
  const definition=questionnaireDefinition(arguments.length<2?PILOT_VERSION:version),key=definition.scoring;
  if(key===null)return {x:null,y:null,xCount:0,yCount:0,plottable:false};
  if(key.formula!=='signed-mean-v1')throw Error('Unknown questionnaire scoring formula.');
  function axis({items,minimum}){
    let sum=0,count=0;
    for(const {id,direction} of items){
      const rating=answers?.[id]?.rating;
      if(isRating(definition,rating)){
        sum+=direction*(rating-key.neutral);
        count++;
      }
    }
    return {count,value:count>=minimum?key.multiplier*sum/count:null};
  }
  const x=axis(key.axes.x),y=axis(key.axes.y);
  return {x:x.value,y:y.value,xCount:x.count,yCount:y.count,plottable:x.value!==null&&y.value!==null};
}

// Explain only the issued key and the ratings used for this exact result.
// Keep the coordinates unrounded, including when a rating is neutral.
export function explainQuestionnaireScore(answers,version){
  const definition=questionnaireDefinition(version),key=definition.scoring;
  if(!key)return null;
  const score=scoreQuestionnaire(answers,version);
  function describe({items,minimum},count,value){
    return {minimum,count,value,items:items.map(({id,direction})=>{
      const raw=answers?.[id]?.rating;
      const rating=isRating(definition,raw)?raw:null;
      const contribution=rating===null?null:direction*key.multiplier*(rating-key.neutral)/count||0;
      return {id,direction,rating,contribution};
    })};
  }
  const {x,y}=key.axes;
  return {...score,version,keyVersion:key.version,complete:score.xCount===x.items.length&&score.yCount===y.items.length,
    axes:{x:describe(x,score.xCount,score.x),y:describe(y,score.yCount,score.y)}};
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
export function startQuestionnaire(map,version){
  const definition=questionnaireDefinition(arguments.length<2?PILOT_VERSION:version);
  if(!questionnaireOffered(definition.version))throw Error('This questionnaire is closed to new starts.');
  if(!canStartQuestionnaire(map))throw Error('Start the questionnaire on a new, empty private worldview map.');
  map.visibility='private';
  map.nodes=map.nodes.map(node=>({...node,summary:'',details:''}));
  map.questionnaire={version:definition.version,status:'draft',answers:{}};
  return map;
}
export function saveQuestionnaireDraft(map,answers){
  if(map.questionnaire?.status!=='draft'||map.visibility!=='private')
    throw Error('Open a private questionnaire draft to save answers.');
  map.questionnaire.answers=normalizeAnswers(savedDefinition(map.questionnaire),answers);
  return map;
}
export function questionnaireAnswers(map){
  if(map?.questionnaire===undefined||map.unavailable||map.deletedAt)return {};
  const definition=savedDefinition(map.questionnaire);
  if(map.questionnaire.status==='draft')return normalizeAnswers(definition,map.questionnaire.answers);
  const entries={};
  for(const n of [...map.nodes,...(map.philosophyNodes||[])])
    if(itemsById(definition).has(n.questionnaireItem)&&(isRating(definition,n.questionnaireRating)||n.questionnaireRating===null))
      entries[n.questionnaireItem]={rating:n.questionnaireRating,note:n.details,nodeId:n.id};
  return entries;
}

function appendAnswerNodes(map,definition,normalized,philosophyNodes){
  const nodes=[...map.nodes];
  for(const item of definition.items){
    const answer=normalized[item.id];
    if(!answer)continue;
    const node={id:'node-'+crypto.randomUUID(),parent:item.frame,kind:'position',structuralType:'nesting',timeScope:'present',confidence:null,
      title:item.statement,summary:questionnaireRatingLabel(answer.rating,definition.version),details:answer.note,sourceTitle:'',sourceUrl:'',
      questionnaireItem:item.id,questionnaireRating:answer.rating};
    (item.frame==='philosophy'?philosophyNodes:nodes).push(node);
  }
  const updates={nodes,philosophyNodes,questionnaire:{version:definition.version,status:'submitted'}};
  validateQuestionnaireMap({...map,...updates});
  return Object.assign(map,updates);
}

export function submitQuestionnaire(map,answers){
  const definition=savedDefinition(map.questionnaire);
  const normalized=normalizeAnswers(definition,answers);
  if(map.questionnaire.status==='submitted'){
    const current=questionnaireAnswers(map);
    if(definition.items.every(({id})=>current[id]?.rating===normalized[id]?.rating&&current[id]?.note===normalized[id]?.note))return map;
    throw Error('This questionnaire was already submitted. Open the map to change an answer.');
  }
  if(map.questionnaire.status!=='draft'||map.visibility!=='private'||map.nodes.some(n=>n.parent!==null)||map.relations.length)
    throw Error('Submit the questionnaire from its empty private draft map.');
  const philosophyRoot={...frameDefaults[0],id:'philosophy',title:'Philosophy',summary:'',details:''};
  return appendAnswerNodes(map,definition,normalized,[philosophyRoot]);
}

// Completion is additive. Existing answers may already have custom wording,
// references or connections. Never rebuild the map from questionnaire text.
export function addQuestionnaireAnswers(map,answers){
  if(map?.questionnaire?.status!=='submitted'||map.unavailable||map.deletedAt)
    throw Error('Open a submitted questionnaire to answer skipped questions.');
  const definition=savedDefinition(map.questionnaire);
  const additions=normalizeAnswers(definition,answers),current=questionnaireAnswers(map);
  if(!Object.keys(additions).length)throw Error('Enter a rating or note for at least one skipped question.');
  for(const [id,answer] of Object.entries(additions)){
    if(!current[id])continue;
    if(current[id].rating!==answer.rating||current[id].note!==answer.note)
      throw Error('This question already has an answer. Open the latest results to change it.');
    delete additions[id]; // An exact retry must keep the first node ID.
  }
  if(!Object.keys(additions).length)return map;
  return appendAnswerNodes(map,definition,additions,[...map.philosophyNodes]);
}

export function changeQuestionnaireAnswer(map,itemId,rating,note){
  const definition=savedDefinition(map.questionnaire),item=itemsById(definition).get(itemId);
  if(map.questionnaire.status!=='submitted'||!item)throw Error('Choose an answer on a completed questionnaire map.');
  const collection=item.frame==='philosophy'?map.philosophyNodes:map.nodes;
  const node=collection.find(n=>n.questionnaireItem===itemId);
  if(!node)throw Error('This answer node is no longer on the map.');
  const answer=normalizeAnswers(definition,{[itemId]:{rating,note:note===undefined?node.details:note}})[itemId];
  if(!answer)throw Error('Enter a rating or a note to keep this answer.');
  if(node.summary===questionnaireRatingLabel(node.questionnaireRating,definition.version))
    node.summary=questionnaireRatingLabel(rating,definition.version);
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

// Reserve the questionnaire fields on otherwise extensible maps and nodes.
// Only the original map metadata and the two answer fields can travel with a file.
function checkQuestionnaireFields(record,isMap){
  for(const key of Object.keys(record)){
    if(key.startsWith('questionnaire')){
      if(isMap?key==='questionnaire':key==='questionnaireItem'||key==='questionnaireRating')continue;
      throw Error('Unexpected questionnaire data.');
    }
    if(key==='scoringKey'||key==='scoringVersion'||key==='compassScore'||key==='ratingLabels')
      throw Error('Unexpected questionnaire scoring data.');
  }
}

export function validateQuestionnaireMap(map){
  checkQuestionnaireFields(map,true);
  const meta=map.questionnaire,philosophy=map.philosophyNodes;
  const definition=meta===undefined?null:savedDefinition(meta);
  if(definition){
    if(map.mapType!=='personal')throw Error('Invalid worldview questionnaire version or status.');
    if(meta.status==='draft'){
      if(map.visibility!=='private'||philosophy!==undefined||map.nodes.some(n=>n.parent!==null)||map.relations.length)
        throw Error('A questionnaire draft must be a private empty map.');
      normalizeAnswers(definition,meta.answers);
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
    checkQuestionnaireFields(n,false);
    if(n.questionnaireItem===undefined&&n.questionnaireRating===undefined)continue;
    const item=definition&&itemsById(definition).get(n.questionnaireItem);
    if(meta?.status!=='submitted'||!item||seen.has(item.id)||!(isRating(definition,n.questionnaireRating)||n.questionnaireRating===null)||n.parent===null||
      (item.frame==='philosophy')!==(n.parent==='philosophy'))
      throw Error('Invalid or duplicate questionnaire answer node.');
    seen.add(item.id);
  }
}
