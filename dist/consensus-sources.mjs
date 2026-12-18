import {findQuestionnaire} from './questionnaire-catalog.mjs';

const available=row=>row&&typeof row.id==='string'&&row.id.trim()&&!row.unavailable&&
  !row.deletedAt&&!row.deleted&&!row.redacted;

// Only follow present, readable parents. A move within a frame preserves
// the original prompt. A move to another frame can change its meaning even
// if the text is identical. Cache visited paths and stop at broken cycles.
function frameLookup(nodes){
  const byId=new Map(),frames=new Map();
  for(const node of nodes)if(available(node))byId.set(node.id,byId.has(node.id)?null:node);
  return node=>{
    if(node.parent===null||byId.get(node.id)!==node)return null;
    let current=node;
    const path=[];
    while(current&&!frames.has(current.id)){
      if(current.parent===null){frames.set(current.id,current.id);break;}
      frames.set(current.id,null);
      path.push(current.id);
      current=byId.get(current.parent);
    }
    const frame=current?frames.get(current.id):null;
    for(const id of path)frames.set(id,frame);
    return frame;
  };
}

function answers(map,definition){
  const ratings={},nodes={},changed=[],byItem=new Map();
  // Never read notes, user-written summaries, discussions, or earlier
  // versions. A duplicate item has no unambiguous current rating.
  for(const section of [map.nodes,map.philosophyNodes||[]]){
    const frameOf=frameLookup(section);
    for(const node of section){
      if(!available(node)||!Number.isSafeInteger(node.questionnaireItem))continue;
      const id=node.questionnaireItem;
      byItem.set(id,byItem.has(id)?null:{node,frame:frameOf(node)});
    }
  }
  for(const {id,statement,frame} of definition.items){
    const answer=byItem.get(id);
    if(!answer)continue;
    const {node}=answer,rating=node.questionnaireRating;
    if(!Number.isInteger(rating)||!Object.hasOwn(definition.ratingLabels,rating))continue;
    if(answer.frame!==frame||node.title!==statement){
      changed.push(id);
      continue;
    }
    ratings[id]=rating;
    nodes[id]=node.id;
  }
  return {ratings,nodes,changed};
}

// The input is the current authorized workspace, never an installation-wide
// roster. Apply the same extra visibility filter as the map library. Keep
// multiple maps distinct so their owner can be counted at most once later.
export function consensusSources(workspace,include=()=>true){
  const participants=new Map(),result=[];
  for(const person of workspace?.participants||[]){
    if(!available(person)||typeof person.name!=='string'||!person.name.trim())continue;
    participants.set(person.id,participants.has(person.id)?null:person.name);
  }
  for(const map of workspace?.maps||[]){
    if(!available(map)||map.visibility!=='shared'||map.mapType!=='personal'||
      typeof map.name!=='string'||!map.name.trim()||map.questionnaire?.status!=='submitted'||
      !Array.isArray(map.nodes)||!Array.isArray(map.philosophyNodes||[]))continue;
    const ownerName=participants.get(map.ownerId);
    const definition=findQuestionnaire(map.questionnaire.version);
    if(!ownerName||!definition||!include(map))continue;
    result.push({id:map.id,ownerId:map.ownerId,ownerName,name:map.name,version:definition.version,...answers(map,definition)});
  }
  return result.sort((a,b)=>a.ownerName.localeCompare(b.ownerName)||a.ownerId.localeCompare(b.ownerId)||
    a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}
