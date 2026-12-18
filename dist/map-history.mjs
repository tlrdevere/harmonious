import {accountKey} from './account-model.mjs';
import {roots} from './data.mjs';
import {NODE_KINDS} from './model.mjs';
import {outlineMap} from './outline-projection.mjs';

export const wordingFields={
  title:'Title',summary:'Short description',details:'Details',
  sourceTitle:'Source title',sourceUrl:'Source URL',
  timeScope:'Time perspective',frame:'Frame',kind:'Node kind'
};
const fieldKeys=Object.keys(wordingFields);

function originalNode(node){
  return !!node?.parent&&node.reuseMode==='original'&&!!node.ideaId&&
    !node.copiedFrom&&!node.deletedSource&&!node.deletedAt&&!node.redacted;
}

function availableVersion(entry,index){
  const content=entry?.content;
  return entry?.version===index+1&&!entry.redacted&&!entry.deletedAt&&
    content&&!content.redacted&&Object.hasOwn(NODE_KINDS,content.kind)&&roots.includes(content.frame)&&
    fieldKeys.every(key=>typeof content[key]==='string');
}

export function historyMapAvailable(map,actorId){
  return !!actorId&&!!map?.id&&map.ownerId===actorId&&!map.unavailable&&
    !map.deletedAt&&map.questionnaire?.status!=='draft';
}

// Only accepted account records carry an ownership grant. Neither a visible
// placement nor a readable idea version (e.g. a pinned copy) grants history.
// Ignore detached ideas, partial histories and any unsaved local wording.
export function mapWordingHistory({map,actorId,baseline,ownedKeys}){
  if(!historyMapAvailable(map,actorId)||!(baseline instanceof Map)||!Array.isArray(ownedKeys))return [];
  const owned=new Set(ownedKeys);
  function accepted(kind,id){
    const key=accountKey(kind,id);
    return owned.has(key)?baseline.get(key):null;
  }
  const saved=accepted('map',map.id);
  if(!historyMapAvailable(saved,actorId)||saved.id!==map.id)return [];
  const live=new Map(map.nodes.map(n=>[n.id,n])),history=[];
  // Resolve the frame for every saved node in one traversal. Calling
  // frameOf separately would rebuild the full map index for every edit.
  for(const {node,frameId} of outlineMap(saved).allRows){
    const current=live.get(node.id);
    if(!originalNode(node)||!originalNode(current)||current.ideaId!==node.ideaId||node.ideaVersion<2)continue;
    const idea=accepted('idea',node.ideaId);
    if(!idea||idea.id!==node.ideaId||idea.originMapId!==saved.id||idea.originNodeId!==node.id||
      idea.redacted||idea.deletedAt||!Array.isArray(idea.versions)||idea.versions.length!==node.ideaVersion||
      !idea.versions.every(availableVersion))continue;
    const expected={...node,frame:frameId,timeScope:node.timeScope||'present',
      sourceTitle:node.sourceTitle||'',sourceUrl:node.sourceUrl||''};
    if(fieldKeys.some(key=>idea.versions.at(-1).content[key]!==expected[key]))continue;
    const changes=[];
    for(let i=1;i<idea.versions.length;i++){
      const before=idea.versions[i-1],after=idea.versions[i];
      const fields=fieldKeys.filter(key=>before.content[key]!==after.content[key])
        .map(key=>({key,before:before.content[key],after:after.content[key]}));
      if(fields.length)changes.push({version:after.version,fields});
    }
    if(changes.length)history.push({id:node.id,title:node.title,changes:changes.reverse()});
  }
  return history;
}
